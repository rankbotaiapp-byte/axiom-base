import { getSql, isHostedDatabaseDeferred, withTransaction } from "@/lib/db";
import { newId } from "@/lib/utils";
import { preferLiveStripe, resolveStripeKeys } from "@/lib/stripe/keys";
import { fetchTwilioBalanceUsd } from "@/lib/axiom/master-copilot-permission.server";
import { AutopilotError } from "@/lib/axiom/autopilot.server";
import { assertMasterDesk } from "@/lib/axiom/business-lookup.server";
import {
  VENDOR_BILLING,
  VENDOR_RUNWAY_IDS,
  classifyVendorRunway,
  daysUntilRenewal,
  recommendedTopUpUsd,
  type VendorRunwayId,
  type VendorRunwayInput,
} from "@/lib/axiom/master-vendor-runway";
import type {
  MasterTreasuryPayload,
  TreasuryHealth,
  TreasuryHealthCard,
  TreasuryLedgerEntry,
  VendorRunwayCard,
  VendorRunwayPayload,
} from "@/lib/axiom/master-treasury.types";

export type { MasterTreasuryPayload, TreasuryLedgerEntry, VendorRunwayCard, VendorRunwayPayload };

type StripeList<T> = { data?: T[] };

type StripeBalance = {
  available?: Array<{ amount?: number; currency?: string }>;
  pending?: Array<{ amount?: number; currency?: string }>;
};

type StripeBalanceTransaction = {
  id?: string;
  amount?: number;
  net?: number;
  currency?: string;
  created?: number;
  type?: string;
  description?: string;
};

type StripeCharge = {
  id?: string;
  amount?: number;
  currency?: string;
  created?: number;
  description?: string | null;
  metadata?: Record<string, string> | null;
  paid?: boolean;
};

async function stripeSecret(): Promise<string> {
  try {
    return resolveStripeKeys().secret;
  } catch {
    const key = process.env.STRIPE_SECRET_KEY?.trim();
    if (!key) throw new AutopilotError(503, "Stripe is not configured");
    return key;
  }
}

async function stripeGet<T>(path: string, secret?: string, signal?: AbortSignal): Promise<T> {
  const key = secret ?? await stripeSecret();
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    headers: { Authorization: `Bearer ${key}` },
    cache: "no-store",
    signal,
  });
  const json = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) {
    throw new AutopilotError(res.status === 401 ? 503 : 502, json.error?.message || "Stripe request failed");
  }
  return json;
}

function usdFromStripeCents(amount: number | undefined): number {
  const n = Number(amount);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n) / 100;
}

function pickUsdBalance(rows: Array<{ amount?: number; currency?: string }> | undefined): number {
  const usd = rows?.find((row) => (row.currency || "usd").toLowerCase() === "usd");
  return usdFromStripeCents(usd?.amount);
}

export async function readStripeBalancesUsd(): Promise<{ available: number; pending: number }> {
  try {
    const balance = await stripeGet<StripeBalance>("balance");
    return {
      available: pickUsdBalance(balance.available),
      pending: pickUsdBalance(balance.pending),
    };
  } catch {
    return { available: 0, pending: 0 };
  }
}

function categorizeStripeInflow(meta: Record<string, string>, amountUsd: number, description: string): string {
  const plan = (meta.plan || meta.billing_plan || "").toLowerCase();
  const product = (meta.product || meta.price_kind || "").toLowerCase();
  if (/lifetime|1500/.test(plan + product + description)) return "lifetime_1500";
  if (/axiom_pro|150|mrr|subscription/.test(plan + product + description)) return "mrr_150";
  if (/trial|unlock|\$1|100/.test(plan + product + description) || amountUsd <= 1.25) return "trial_1";
  if (meta.gear_guardian_bps || meta.gear_guardian_cents) return "connect_fee_1_5";
  return "stripe_inflow";
}

function labelForCategory(category: string): string {
  switch (category) {
    case "trial_1":
      return "$1 trial unlock";
    case "mrr_150":
      return "$150/mo plan";
    case "lifetime_1500":
      return "$1,500 lifetime";
    case "connect_fee_1_5":
      return "1.5% quote / Connect fee";
    case "operating_deposit":
      return "Operating account deposit";
    case "vendor_top_up":
      return "Vendor top-up";
    case "vendor_mark_paid":
      return "Vendor invoice marked paid";
    default:
      return "Treasury movement";
  }
}

async function readOperatingBalanceCents(onError = 0): Promise<number> {
  try {
    const sql = await getSql();
    const rows = await sql<{ cents: number }>`
      select gear_guardian_operating_balance_cents::int as cents
      from gear_guardian_treasury where id = ${"platform"} limit 1
    `;
    return Number(rows[0]?.cents ?? 0);
  } catch {
    return onError;
  }
}

async function readVendorRows(): Promise<
  Array<{
    vendor_id: string;
    credit_balance_usd: number;
    monthly_minimum_usd: number;
    next_renewal_date: string | null;
  }>
> {
  try {
    const sql = await getSql();
    return await sql<{
      vendor_id: string;
      credit_balance_usd: number;
      monthly_minimum_usd: number;
      next_renewal_date: string | null;
    }>`
      select vendor_id, credit_balance_usd::float8 as credit_balance_usd,
             monthly_minimum_usd::float8 as monthly_minimum_usd,
             next_renewal_date::text as next_renewal_date
      from vendor_runway_accounts
    `;
  } catch {
    return [];
  }
}

type HealthVendor = TreasuryHealthCard["vendorId"];
type Reading = { usd: number; detail: string } | { display: string; detail: string };
const HEALTH_VENDORS: HealthVendor[] = ["zernio", "twilio", "replicate", "stripe", "supabase"];
const VENDOR_CHECK_MS = 6000;
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function numeric(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function zernioUsd(data: Record<string, unknown>): number {
  const balance = typeof data.balance === "object" && data.balance !== null
    ? data.balance as Record<string, unknown> : data;
  const cents = numeric(data.availableCents ?? data.balanceCents ?? balance.availableCents ?? balance.amountCents);
  const usd = cents == null
    ? numeric(data.balanceUsd ?? balance.available ?? balance.amount ?? data.balance)
    : cents / 100;
  if (usd == null || String(data.currency ?? balance.currency ?? "USD").toUpperCase() !== "USD") {
    throw new Error("No USD balance");
  }
  return usd;
}

async function bounded<T>(work: Promise<T>, fallback: T, ms = VENDOR_CHECK_MS): Promise<T> {
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        AbortSignal.timeout(ms).addEventListener("abort", () => reject(new Error("timeout")), { once: true });
      }),
    ]);
  } catch {
    return fallback;
  }
}

function vendorCard(
  id: HealthVendor,
  patch: Omit<TreasuryHealthCard, "vendorId" | "label">,
): TreasuryHealthCard {
  return { vendorId: id, label: VENDOR_BILLING[id].label, ...patch };
}

export function fallbackTreasuryHealth(detail = "Account health unavailable."): TreasuryHealth {
  return {
    checkedAt: new Date().toISOString(),
    totalLiquidUsd: null,
    monthlyMinimumUsd: VENDOR_RUNWAY_IDS.reduce((sum, id) => sum + VENDOR_BILLING[id].defaultMinimumUsd, 0),
    vendors: HEALTH_VENDORS.map((id) =>
      vendorCard(id, {
        ok: false,
        status: "error",
        balanceDisplay: "—",
        detail,
        latencyMs: 0,
      }),
    ),
  };
}

// A missing credential is distinct from a rejected request, and neither means $0.
async function readVendorHealth(id: HealthVendor, signal: AbortSignal): Promise<Reading | null> {
  const options = { cache: "no-store" as const, redirect: "error" as const, signal };
  if (id === "twilio") {
    if (!process.env.TWILIO_ACCOUNT_SID?.trim() || !process.env.TWILIO_AUTH_TOKEN?.trim()) return null;
    const usd = await fetchTwilioBalanceUsd(signal);
    if (usd == null) throw new Error("No Twilio balance");
    return { usd, detail: "Account balance" };
  }
  if (id === "stripe") {
    const live = preferLiveStripe();
    const modeKey = live ? process.env.STRIPE_SECRET_KEY_LIVE : process.env.STRIPE_SECRET_KEY_TEST;
    if (!modeKey?.trim() && !process.env.STRIPE_SECRET_KEY?.trim()) return null;
    const { secret, mode } = resolveStripeKeys();
    if (live && mode !== "live") throw new Error("Stripe production key required");
    const data = await stripeGet<StripeBalance>("balance", secret, signal);
    const cents = numeric(data.available?.find((entry) => entry.currency?.toLowerCase() === "usd")?.amount);
    if (cents == null) throw new Error("No available USD amount");
    return { usd: cents / 100, detail: mode === "test" ? "Test balance only" : "Available for payout" };
  }
  if (id === "supabase") {
    const url = process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.SUPABASE_SERVICE_KEY?.trim();
    if (!url || !key) return null;
    const res = await fetch(new URL("/rest/v1/tenants?select=id&limit=1", url), {
      ...options, method: "HEAD", headers: { apikey: key, prefer: "count=exact" },
    });
    if (!res.ok) throw new Error("Data API unavailable");
    const count = res.headers.get("content-range")?.match(/\/(\d+)$/)?.[1];
    return { display: count ? `${count} tenants` : "Connected", detail: "Database access · not billing" };
  }
  const key = id === "zernio" ? process.env.ZERNIO_API_KEY?.trim() : process.env.REPLICATE_API_TOKEN?.trim();
  if (!key) return null;
  const url = id === "zernio" ? "https://zernio.com/api/v1/balance" : "https://api.replicate.com/v1/account";
  const res = await fetch(url, { ...options, headers: { Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error("Account request failed");
  const data = (await res.json()) as Record<string, unknown>;
  if (id === "zernio") return { usd: zernioUsd(data), detail: "Available credit" };
  if (!data.username && !data.type) throw new Error("No account returned");
  return { display: "Connected", detail: "Account verified · no balance API" };
}

async function probeVendor(
  id: HealthVendor,
  minimumUsd: number,
): Promise<{ card: TreasuryHealthCard; stripeUsd?: number }> {
  const started = Date.now();
  const latencyMs = () => Date.now() - started;
  try {
    const signal = AbortSignal.timeout(VENDOR_CHECK_MS);
    const reading = await readVendorHealth(id, signal);
    if (!reading) {
      return {
        card: vendorCard(id, {
          ok: false,
          status: "missing_key",
          balanceDisplay: "—",
          detail: "Server credentials missing.",
          latencyMs: latencyMs(),
        }),
      };
    }
    if ("display" in reading) {
      return {
        card: vendorCard(id, {
          ok: true,
          status: "connected",
          balanceDisplay: reading.display,
          detail: reading.detail,
          latencyMs: latencyMs(),
        }),
      };
    }
    const low = reading.usd < minimumUsd;
    return {
      stripeUsd: id === "stripe" ? reading.usd : undefined,
      card: vendorCard(id, {
        ok: true,
        status: low ? "low" : "healthy",
        balanceDisplay: dollars.format(reading.usd),
        detail: low ? `${reading.detail} · below ${dollars.format(minimumUsd)}` : reading.detail,
        latencyMs: latencyMs(),
      }),
    };
  } catch {
    return {
      card: vendorCard(id, {
        ok: false,
        status: "error",
        balanceDisplay: "—",
        detail: "Timed out or vendor unavailable. Retry this card.",
        latencyMs: latencyMs(),
      }),
    };
  }
}

export async function readTreasuryHealth(): Promise<TreasuryHealth> {
  const [stored, operating] = await Promise.all([
    bounded(readVendorRows(), []),
    bounded(readOperatingBalanceCents(Number.NaN), Number.NaN),
  ]);
  function minimum(id: VendorRunwayId): number {
    const amount = Number(stored.find((row) => row.vendor_id === id)?.monthly_minimum_usd);
    return amount > 0 ? amount : VENDOR_BILLING[id].defaultMinimumUsd;
  }
  const probed = await Promise.all(HEALTH_VENDORS.map((id) => probeVendor(id, minimum(id))));
  const stripeUsd = probed.find((row) => row.card.vendorId === "stripe")?.stripeUsd;
  const totalLiquidUsd =
    stripeUsd != null && Number.isFinite(operating) && !isHostedDatabaseDeferred()
      ? operating / 100 + stripeUsd
      : null;
  return {
    checkedAt: new Date().toISOString(),
    vendors: probed.map((row) => row.card),
    totalLiquidUsd,
    monthlyMinimumUsd: VENDOR_RUNWAY_IDS.reduce((sum, id) => sum + minimum(id), 0),
  };
}

async function readDbLedger(limit: number): Promise<TreasuryLedgerEntry[]> {
  try {
    const sql = await getSql();
    const rows = await sql<{
      id: string;
      direction: "in" | "out";
      amount_cents: number;
      category: string;
      label: string;
      vendor_id: string | null;
      stripe_ref: string;
      created_at: unknown;
    }>`
      select id, direction, amount_cents, category, label, vendor_id, stripe_ref, created_at
      from treasury_ledger
      order by created_at desc
      limit ${limit}
    `;
    return rows.map((row) => ({
      id: row.id,
      direction: row.direction,
      amountUsd: Number(row.amount_cents) / 100,
      category: row.category,
      label: row.label || labelForCategory(row.category),
      vendorId: row.vendor_id,
      stripeRef: row.stripe_ref,
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at ?? ""),
    }));
  } catch {
    return [];
  }
}

async function mergeStripeLedger(limit: number): Promise<TreasuryLedgerEntry[]> {
  const combined: TreasuryLedgerEntry[] = [];
  try {
    const sql = await getSql();
    const fees = await sql<{
      id: string;
      amount_cents: number;
      stripe_ref: string;
      created_at: unknown;
    }>`
      select id, amount_cents, stripe_ref, created_at
      from platform_fees
      order by created_at desc
      limit ${limit}
    `;
    for (const row of fees) {
      combined.push({
        id: `fee-${row.id}`,
        direction: "in",
        amountUsd: Number(row.amount_cents) / 100,
        category: "connect_fee_1_5",
        label: labelForCategory("connect_fee_1_5"),
        vendorId: null,
        stripeRef: row.stripe_ref || "",
        createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at ?? ""),
      });
    }
  } catch {
    /* optional table */
  }

  try {
    const charges = await stripeGet<StripeList<StripeCharge>>("charges?limit=10");
    for (const charge of charges.data ?? []) {
      if (charge.paid === false) continue;
      const amountUsd = usdFromStripeCents(charge.amount);
      const meta = charge.metadata ?? {};
      const category = categorizeStripeInflow(meta, amountUsd, charge.description || "");
      combined.push({
        id: `ch-${charge.id}`,
        direction: "in",
        amountUsd,
        category,
        label: labelForCategory(category),
        vendorId: null,
        stripeRef: charge.id || "",
        createdAt: charge.created ? new Date(charge.created * 1000).toISOString() : new Date().toISOString(),
      });
    }
  } catch {
    /* stripe offline */
  }

  try {
    const tx = await stripeGet<StripeList<StripeBalanceTransaction>>("balance_transactions?limit=10");
    for (const row of tx.data ?? []) {
      const net = Number(row.net ?? row.amount ?? 0);
      if (!net) continue;
      combined.push({
        id: `btx-${row.id}`,
        direction: net >= 0 ? "in" : "out",
        amountUsd: Math.abs(net) / 100,
        category: net >= 0 ? "stripe_inflow" : "stripe_payout",
        label: row.description?.trim() || (net >= 0 ? "Stripe inflow" : "Stripe payout"),
        vendorId: null,
        stripeRef: row.id || "",
        createdAt: row.created ? new Date(row.created * 1000).toISOString() : new Date().toISOString(),
      });
    }
  } catch {
    /* optional */
  }

  return combined;
}

export async function readMasterTreasury(_request: Request): Promise<MasterTreasuryPayload> {
  const [stripe, operatingCents, dbLedger, stripeLedger] = await Promise.all([
    readStripeBalancesUsd(),
    readOperatingBalanceCents(),
    readDbLedger(10),
    mergeStripeLedger(10),
  ]);

  const ledger = [...dbLedger, ...stripeLedger]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 10);

  const operatingAccountUsd = operatingCents / 100;
  const totalLiquidUsd = operatingAccountUsd + stripe.available;

  return {
    stripeAvailableUsd: stripe.available,
    stripePendingUsd: stripe.pending,
    operatingAccountUsd,
    totalLiquidUsd,
    ledger,
    fetchedAt: new Date().toISOString(),
  };
}

function statusLabel(status: ReturnType<typeof classifyVendorRunway>): string {
  if (status === "green") return "OK";
  if (status === "yellow") return "LOW / DUE SOON";
  return "PAY NOW";
}

export async function readVendorRunway(_request: Request): Promise<VendorRunwayPayload> {
  const [stored, twilioLive, stripeBal, operatingCents] = await Promise.all([
    readVendorRows(),
    fetchTwilioBalanceUsd(),
    readStripeBalancesUsd(),
    readOperatingBalanceCents(),
  ]);

  const byId = new Map(stored.map((row) => [row.vendor_id, row]));

  const vendors: VendorRunwayCard[] = VENDOR_RUNWAY_IDS.map((vendorId) => {
    const meta = VENDOR_BILLING[vendorId];
    const row = byId.get(vendorId);
    const monthlyMinimumUsd = Number(row?.monthly_minimum_usd ?? meta.defaultMinimumUsd);
    const trackedCreditUsd = Number(row?.credit_balance_usd ?? 0);
    const nextRenewalDate = row?.next_renewal_date ?? null;
    const renewalDueDays = daysUntilRenewal(nextRenewalDate);
    let liveBalanceUsd: number | null = null;
    if (vendorId === "twilio") liveBalanceUsd = twilioLive;
    if (vendorId === "stripe") liveBalanceUsd = stripeBal.available;

    const input: VendorRunwayInput = {
      vendorId,
      liveBalanceUsd,
      trackedCreditUsd,
      monthlyMinimumUsd,
      nextRenewalDate,
      renewalDueDays,
    };
    const status = classifyVendorRunway(input);
    return {
      ...input,
      label: meta.label,
      billingUrl: meta.billingUrl,
      status,
      statusLabel: statusLabel(status),
      recommendedTopUpUsd: recommendedTopUpUsd(input, status),
    };
  }).sort((a, b) => {
    const rank = { red: 0, yellow: 1, green: 2 };
    return rank[a.status] - rank[b.status] || a.label.localeCompare(b.label);
  });

  return {
    vendors,
    operatingAccountUsd: operatingCents / 100,
    fetchedAt: new Date().toISOString(),
  };
}

export async function assertMasterTreasuryDesk(request: Request): Promise<void> {
  await assertMasterDesk(request);
}

export async function depositOperatingAccount(request: Request, amountUsd: number): Promise<MasterTreasuryPayload> {
  await assertMasterTreasuryDesk(request);
  const cents = Math.round(amountUsd * 100);
  if (cents <= 0) throw new AutopilotError(400, "Deposit amount must be positive");

  const sql = await getSql();
  await sql`
    insert into gear_guardian_treasury (id, gear_guardian_operating_balance_cents)
    values (${"platform"}, ${cents})
    on conflict (id) do update set
      gear_guardian_operating_balance_cents = gear_guardian_treasury.gear_guardian_operating_balance_cents + excluded.gear_guardian_operating_balance_cents,
      updated_at = now()
  `;
  await sql`
    insert into treasury_ledger (id, direction, amount_cents, category, label, meta)
    values (
      ${newId("tl")},
      ${"in"},
      ${cents},
      ${"operating_deposit"},
      ${labelForCategory("operating_deposit")},
      ${JSON.stringify({ source: "master_desk" })}::jsonb
    )
  `;
  return readMasterTreasury(request);
}

export async function applyVendorRunwayAction(
  request: Request,
  body: { vendorId?: string; amountUsd?: number; action?: string; nextRenewalDate?: string },
): Promise<{ treasury: MasterTreasuryPayload; runway: VendorRunwayPayload }> {
  await assertMasterTreasuryDesk(request);
  const vendorId = String(body.vendorId || "").trim() as VendorRunwayId;
  if (!VENDOR_RUNWAY_IDS.includes(vendorId)) {
    throw new AutopilotError(400, "Unknown vendor");
  }
  const action = body.action === "mark_paid" ? "mark_paid" : "top_up";
  const amountUsd = Number(body.amountUsd);
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new AutopilotError(400, "amountUsd must be a positive number");
  }
  const cents = Math.round(amountUsd * 100);

  const sql = await getSql();
  const operating = await sql<{ cents: number }>`
    select gear_guardian_operating_balance_cents::int as cents
    from gear_guardian_treasury where id = ${"platform"} limit 1
  `;
  const current = Number(operating[0]?.cents ?? 0);
  if (current < cents) {
    throw new AutopilotError(409, "Operating account balance is too low for this top-up");
  }

  const nextRenewal = body.nextRenewalDate?.trim() || null;
  await withTransaction(async (tx) => {
    await tx`
      update gear_guardian_treasury
      set gear_guardian_operating_balance_cents = gear_guardian_operating_balance_cents - ${cents},
          updated_at = now()
      where id = ${"platform"}
    `;
    if (action === "top_up") {
      await tx`
        insert into vendor_runway_accounts (vendor_id, credit_balance_usd, monthly_minimum_usd)
        values (${vendorId}, ${amountUsd}, ${VENDOR_BILLING[vendorId].defaultMinimumUsd})
        on conflict (vendor_id) do update set
          credit_balance_usd = vendor_runway_accounts.credit_balance_usd + ${amountUsd},
          updated_at = now()
      `;
    } else {
      await tx`
        insert into vendor_runway_accounts (vendor_id, credit_balance_usd, monthly_minimum_usd, last_invoice_paid_at, next_renewal_date)
        values (${vendorId}, ${amountUsd}, ${VENDOR_BILLING[vendorId].defaultMinimumUsd}, now(), ${nextRenewal})
        on conflict (vendor_id) do update set
          credit_balance_usd = vendor_runway_accounts.credit_balance_usd + ${amountUsd},
          last_invoice_paid_at = now(),
          next_renewal_date = coalesce(${nextRenewal}, vendor_runway_accounts.next_renewal_date),
          updated_at = now()
      `;
    }
    await tx`
      insert into treasury_ledger (id, direction, amount_cents, category, label, vendor_id, meta)
      values (
        ${newId("tl")},
        ${"out"},
        ${cents},
        ${action === "top_up" ? "vendor_top_up" : "vendor_mark_paid"},
        ${`${VENDOR_BILLING[vendorId].label} ${action === "top_up" ? "top-up" : "invoice"}`},
        ${vendorId},
        ${JSON.stringify({ action, amountUsd })}::jsonb
      )
    `;
  });

  const [treasury, runway] = await Promise.all([readMasterTreasury(request), readVendorRunway(request)]);
  return { treasury, runway };
}