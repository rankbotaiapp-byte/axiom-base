import { getSql, withTransaction } from "@/lib/db";
import { newId } from "@/lib/utils";
import { resolveStripeKeys } from "@/lib/stripe/keys";
import { fetchTwilioBalanceUsd } from "@/lib/axiom/master-copilot-permission.server";
import { assertAutopilotDesk, AutopilotError } from "@/lib/axiom/autopilot.server";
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

async function stripeGet<T>(path: string): Promise<T> {
  const key = await stripeSecret();
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    headers: { Authorization: `Bearer ${key}` },
    cache: "no-store",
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

async function readOperatingBalanceCents(): Promise<number> {
  try {
    const sql = await getSql();
    const rows = await sql<{ cents: number }>`
      select gear_guardian_operating_balance_cents::int as cents
      from gear_guardian_treasury where id = ${"platform"} limit 1
    `;
    return Number(rows[0]?.cents ?? 0);
  } catch {
    return 0;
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
  await assertAutopilotDesk(request);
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