"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AxiomSpaceOrbitCanvas } from "@/components/axiom/AxiomSpaceOrbitCanvas";
import { PageVisibilityMediaGuard } from "@/components/PageVisibilityMediaGuard";
import type {
  FounderInboxCard,
  FounderMoneyMetrics,
  SmokeCohortSnapshot,
  RevenueDistributionSnapshot,
} from "@/lib/axiom/founder-cockpit";
import { firstLeadBillingAlert, type MasterTenant } from "@/lib/axiom/master-dashboard";
import type { TreasuryHealth } from "@/lib/axiom/master-treasury.types";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import { clearMasterSession } from "@/lib/axiom/master-session-client";
import { MorningOutreachCard } from "@/components/master/MorningOutreachCard";

type TriMode = "off" | "test" | "real";

type CockpitPayload = {
  ok?: boolean;
  money?: FounderMoneyMetrics;
  inbox?: FounderInboxCard[];
  smokeCohort?: SmokeCohortSnapshot | null;
  revenueLoop?: RevenueDistributionSnapshot | null;
  lights?: { database: "green" | "yellow" | "red"; autoTasks: "green" | "yellow" | "red" };
};

function pctRate(rate: number | null | undefined): string {
  if (rate == null || Number.isNaN(rate)) return "—";
  return `${Math.round(rate * 1000) / 10}%`;
}

function hoursLabel(h: number | null | undefined): string {
  if (h == null || Number.isNaN(h)) return "—";
  if (h < 48) return `${Math.round(h * 10) / 10}h`;
  return `${Math.round((h / 24) * 10) / 10}d`;
}

type SwitchPayload = {
  outreachMode?: "live" | "simulation";
  socialPublishMode?: "live" | "simulation";
  switches?: { axiom_brand_autopilot?: boolean };
};

function moneyUsd(cents: number): string {
  return `$${(cents / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

function lightClass(tone: "green" | "yellow" | "red"): string {
  if (tone === "green") return "border-emerald-400/50 bg-emerald-400/15 text-emerald-100";
  if (tone === "yellow") return "border-[#FFE500]/50 bg-[#FFE500]/12 text-[#FFE500]";
  return "border-[#ff2a3d]/50 bg-[#ff2a3d]/12 text-[#ff8a95]";
}

function looksLikeTestShop(slug: string, name: string): boolean {
  const s = `${slug} ${name}`.toLowerCase();
  return s.includes("canary") || s.includes("test_run") || s.includes("verifier") || s.includes("shop_canary");
}

function SmokeShopFlags({
  shop,
  busy,
  onToggle,
}: {
  shop: SmokeCohortSnapshot["shops"][number];
  busy: string | null;
  onToggle: (action: "smoke_media_qa" | "smoke_outreach_approved", leadSlug: string, on: boolean) => void;
}) {
  const disabled = busy !== null;
  return (
    <div className="flex flex-col gap-2 sm:items-end">
      <label className="flex cursor-pointer items-center gap-2 text-[11px] text-white/60">
        <input
          type="checkbox"
          checked={shop.mediaQaPassed}
          disabled={disabled}
          onChange={(e) => void onToggle("smoke_media_qa", shop.leadSlug, e.target.checked)}
          className="h-4 w-4 rounded border-white/30"
        />
        Media QA passed
      </label>
      <label className="flex cursor-pointer items-center gap-2 text-[11px] text-white/60">
        <input
          type="checkbox"
          checked={shop.outreachApproved}
          disabled={disabled}
          onChange={(e) => void onToggle("smoke_outreach_approved", shop.leadSlug, e.target.checked)}
          className="h-4 w-4 rounded border-white/30"
        />
        Outreach approved
      </label>
      <p className="text-[10px] text-white/35">
        Preview {shop.storefrontPreviewOk ? "OK" : "fail"} · Plan {shop.convertedPlan}
      </p>
    </div>
  );
}

function HelpTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-label="Explain"
        onClick={() => setOpen((v) => !v)}
        className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/20 text-[10px] text-white/55 hover:border-[#00ffcc]/40"
      >
        ?
      </button>
      {open ? (
        <span
          role="tooltip"
          className="absolute bottom-full left-1/2 z-30 mb-2 w-56 -translate-x-1/2 rounded-lg border border-white/15 bg-[#0a0c12] px-3 py-2 text-left text-[11px] leading-snug text-white/75 shadow-lg"
        >
          {text}
        </span>
      ) : null}
    </span>
  );
}

function ActionRow({
  label,
  subtitle,
  help,
  onClick,
  href,
  external,
  disabled,
  variant = "default",
}: {
  label: string;
  subtitle: string;
  help: string;
  onClick?: () => void;
  href?: string;
  external?: boolean;
  disabled?: boolean;
  variant?: "default" | "danger";
}) {
  const base =
    variant === "danger"
      ? "border-[#ff2a3d]/45 bg-[#ff2a3d]/10 hover:bg-[#ff2a3d]/20"
      : "border-white/12 bg-white/[0.04] hover:border-[#00ffcc]/35";
  const body = (
    <div className={`flex w-full flex-col rounded-xl border px-4 py-3 text-left transition ${base} disabled:opacity-45`}>
      <span className="flex items-center text-sm font-medium text-white/92">
        {label}
        <HelpTip text={help} />
      </span>
      <span className="mt-1 text-xs text-white/45">{subtitle}</span>
    </div>
  );
  if (href) {
    return (
      <a href={href} target={external ? "_blank" : undefined} rel={external ? "noreferrer" : undefined} className="block">
        {body}
      </a>
    );
  }
  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      onClick={disabled ? undefined : onClick}
      onKeyDown={(e) => {
        if (disabled || !onClick) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onClick();
        }
      }}
      className={`block w-full cursor-pointer ${disabled ? "opacity-45" : ""}`}
    >
      {body}
    </div>
  );
}

function TriToggle({
  label,
  help,
  value,
  onChange,
  disabled,
}: {
  label: string;
  help: string;
  value: TriMode;
  onChange: (next: TriMode) => void;
  disabled?: boolean;
}) {
  const opts: TriMode[] = ["off", "test", "real"];
  const labels: Record<TriMode, string> = { off: "OFF", test: "FAKE TEST", real: "REAL" };
  return (
    <div className="rounded-xl border border-white/10 bg-black/30 p-4">
      <p className="flex items-center text-sm font-semibold text-white/90">
        {label}
        <HelpTip text={help} />
      </p>
      <div className="mt-3 grid grid-cols-3 gap-1 rounded-lg border border-white/10 bg-black/40 p-1">
        {opts.map((opt) => (
          <button
            key={opt}
            type="button"
            disabled={disabled}
            onClick={() => onChange(opt)}
            className={`min-h-11 rounded-md px-2 text-[11px] font-semibold uppercase tracking-wide transition disabled:opacity-40 ${
              value === opt ? "bg-[#00ffcc]/20 text-[#00ffcc]" : "text-white/45 hover:text-white/70"
            }`}
          >
            {labels[opt]}
          </button>
        ))}
      </div>
    </div>
  );
}

export function FounderCockpit() {
  const router = useRouter();
  const [realOnly, setRealOnly] = useState(true);
  const [cockpit, setCockpit] = useState<CockpitPayload | null>(null);
  const [treasury, setTreasury] = useState<TreasuryHealth | null>(null);
  const [tenants, setTenants] = useState<MasterTenant[]>([]);
  const [sendMode, setSendMode] = useState<TriMode>("test");
  const [socialMode, setSocialMode] = useState<TriMode>("test");
  const [hostOutreachLive, setHostOutreachLive] = useState(false);
  const [hostSocialLive, setHostSocialLive] = useState(false);
  const [shopFilter, setShopFilter] = useState<"all" | "help" | "trial" | "paying">("all");
  const [drawerSlug, setDrawerSlug] = useState<string | null>(null);
  const [csvText, setCsvText] = useState("");
  const [importNote, setImportNote] = useState("");
  const [previewLines, setPreviewLines] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [dismissedVendor, setDismissedVendor] = useState<Set<string>>(() => new Set());
  const [detailPost, setDetailPost] = useState<FounderInboxCard | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const qs = realOnly ? "?realOnly=1" : "?realOnly=0";
    const [cockpitRes, healthRes, tenantsRes, switchRes, autopilotRes] = await Promise.all([
      masterDeskFetch(`/api/master/founder-cockpit${qs}`),
      masterDeskFetch("/api/master/treasury-health"),
      masterDeskFetch("/api/master/tenants"),
      fetch("/api/master/switches", { cache: "no-store" }),
      masterDeskFetch("/api/master/autopilot"),
    ]);
    if (cockpitRes.status === 401) {
      await clearMasterSession().catch(() => undefined);
      router.refresh();
      return;
    }
    if (cockpitRes.ok) setCockpit((await cockpitRes.json()) as CockpitPayload);
    if (healthRes.ok) setTreasury((await healthRes.json()) as TreasuryHealth);
    if (tenantsRes.ok) {
      const body = (await tenantsRes.json()) as { tenants?: MasterTenant[] };
      setTenants(Array.isArray(body.tenants) ? body.tenants : []);
    }
    if (switchRes.ok) {
      const sw = (await switchRes.json()) as SwitchPayload;
      setHostOutreachLive(sw.outreachMode === "live");
      setHostSocialLive(sw.socialPublishMode === "live");
      const brandOn = sw.switches?.axiom_brand_autopilot !== false;
      setSocialMode(sw.socialPublishMode === "live" && brandOn ? "real" : brandOn ? "test" : "off");
    }
    if (autopilotRes.ok) {
      const ap = (await autopilotRes.json()) as { engine?: { paused?: boolean }; mode?: string };
      const paused = Boolean(ap.engine?.paused);
      if (paused) setSendMode("off");
      else if (ap.mode === "live" && hostOutreachLive) setSendMode("real");
      else setSendMode("test");
    }
  }, [hostOutreachLive, realOnly, router]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const inbox = useMemo(() => {
    const raw = cockpit?.inbox ?? [];
    return raw.filter((card) => !(card.kind === "vendor" && card.vendorId && dismissedVendor.has(card.vendorId)));
  }, [cockpit?.inbox, dismissedVendor]);

  const filteredShops = useMemo(() => {
    let rows = tenants;
    if (realOnly) rows = rows.filter((t) => !looksLikeTestShop(t.slug, t.name));
    return rows.filter((t) => {
      if (shopFilter === "trial") return t.subscriptionStatus === "trialing";
      if (shopFilter === "paying") return t.subscriptionStatus === "active" && !t.plan.toLowerCase().includes("lifetime");
      if (shopFilter === "help") {
        return (
          t.subscriptionStatus === "past_due" ||
          firstLeadBillingAlert(t.firstLeadActivationReason) ||
          inbox.some((c) => c.shopSlug === t.slug)
        );
      }
      return true;
    });
  }, [tenants, realOnly, shopFilter, inbox]);

  const drawerShop = drawerSlug ? tenants.find((t) => t.slug === drawerSlug) : null;

  const twilioVendor = treasury?.vendors.find((v) => v.vendorId === "twilio");
  const replicateVendor = treasury?.vendors.find((v) => v.vendorId === "replicate");

  async function applySendMode(next: TriMode) {
    setBusy("send");
    setNote("");
    try {
      if (next === "off") {
        await masterDeskFetch("/api/master/autopilot", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "pause" }),
        });
        await masterDeskFetch("/api/master/outreach/mode", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ live: false }),
        });
      } else if (next === "test") {
        await masterDeskFetch("/api/master/autopilot", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "start" }),
        });
        await masterDeskFetch("/api/master/outreach/mode", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ live: false }),
        });
      } else {
        if (!hostOutreachLive) {
          setNote("Your hosting is still in safe test mode — flip the live outreach flag on the server before REAL sends.");
        }
        await masterDeskFetch("/api/master/autopilot", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "start" }),
        });
        await masterDeskFetch("/api/master/outreach/mode", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ live: true }),
        });
      }
      setSendMode(next);
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  async function applySocialMode(next: TriMode) {
    setBusy("social");
    setNote("");
    try {
      const enabled = next !== "off";
      await masterDeskFetch("/api/master/switches", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: "axiom_brand_autopilot", enabled }),
      });
      if (next === "real" && !hostSocialLive) {
        setNote("Social posting still needs the live publish flag on the server — until then posts stay in practice mode.");
      }
      setSocialMode(next);
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  async function pauseEverything() {
    setBusy("pause");
    await applySendMode("off");
    await applySocialMode("off");
    setBusy(null);
    setNote("Everything paused — no outbound emails, texts, or social posts will run.");
  }

  async function inboxAction(card: FounderInboxCard, which: "primary" | "secondary") {
    if (card.kind === "vendor" && which === "secondary" && card.vendorId) {
      setDismissedVendor((prev) => new Set(prev).add(card.vendorId!));
      return;
    }
    if (card.kind === "pulse" && which === "secondary" && card.incidentId) {
      await masterDeskFetch("/api/master/founder-cockpit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "mark_pulse_fixed", incidentId: card.incidentId }),
      });
      void refresh();
      return;
    }
    if (card.kind === "billing") {
      if (which === "primary" && card.shopSlug) {
        await masterDeskFetch("/api/master/founder-cockpit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "retry_billing", shopSlug: card.shopSlug }),
        });
        void refresh();
      }
      if (which === "secondary" && card.shopSlug) {
        await masterDeskFetch("/api/master/founder-cockpit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "pause_shop_site", shopSlug: card.shopSlug }),
        });
        void refresh();
      }
      return;
    }
    if (card.kind === "approval") {
      setDetailPost(card);
    }
    if (card.kind === "pulse" && which === "primary") {
      setDetailPost(card);
    }
  }

  async function onCsvFile(file: File | null) {
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
  }

  async function runImport() {
    setBusy("import");
    setImportNote("");
    try {
      const res = await masterDeskFetch("/api/master/bulk-import", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ csv: csvText }),
      });
      const body = (await res.json()) as {
        ok?: boolean;
        result?: { inserted?: number; invalidCount?: number; leads?: { leadSlug: string }[] };
        error?: string;
      };
      if (!res.ok || !body.ok) {
        setImportNote(body.error || "Import failed.");
        return;
      }
      const r = body.result;
      setImportNote(
        `Added ${r?.inserted ?? 0} businesses. ${r?.invalidCount ? `${r.invalidCount} rows skipped (bad phone, duplicate, or opt-out).` : ""}`,
      );
      const slugs = (r?.leads ?? []).slice(0, 3).map((row) => row.leadSlug);
      if (slugs.length) await loadEmailPreviews(slugs);
    } finally {
      setBusy(null);
    }
  }

  async function loadEmailPreviews(slugs: string[]) {
    const lines: string[] = [];
    for (const slug of slugs) {
      const res = await masterDeskFetch("/api/master/cockpit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "preview", slug }),
      });
      if (!res.ok) continue;
      const body = (await res.json()) as { email?: { subject?: string; text?: string } };
      lines.push(`— ${slug} —\n${body.email?.subject || ""}\n${(body.email?.text || "").slice(0, 280)}…`);
    }
    setPreviewLines(lines);
  }

  async function smokeDeskAction(action: "smoke_media_qa" | "smoke_outreach_approved", leadSlug: string, on: boolean) {
    setBusy(`smoke-${leadSlug}`);
    setNote("");
    try {
      const body =
        action === "smoke_media_qa"
          ? { action, leadSlug, passed: on }
          : { action, leadSlug, approved: on };
      const res = await masterDeskFetch("/api/master/founder-cockpit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        setNote(errBody.error || "Smoke cohort action failed.");
      } else {
        setNote(on ? "Smoke cohort flags updated." : "Smoke cohort flag cleared.");
      }
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  async function startSendingSlowly() {
    setBusy("trickle");
    setImportNote("");
    try {
      const res = await masterDeskFetch("/api/master/autopilot", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "automate" }),
      });
      const body = (await res.json()) as { error?: string };
      setImportNote(res.ok ? "Slow send queued — caps, quiet hours, and opt-outs still apply." : body.error || "Could not start queue.");
    } finally {
      setBusy(null);
    }
  }

  const money = cockpit?.money;
  const smoke = cockpit?.smokeCohort ?? null;
  const revenue = cockpit?.revenueLoop ?? null;

  return (
    <div className="axiom-master-desk relative min-h-dvh bg-[#050507] text-white">
      <PageVisibilityMediaGuard />
      <AxiomSpaceOrbitCanvas anchor={null} />
      <div className="relative z-10 mx-auto max-w-3xl px-4 py-6 pb-28 sm:px-6">
        <header className="mb-8">
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-[#00ffcc]">Axiom</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Founder cockpit</h1>
          <p className="mt-1 text-sm text-white/50">Plain words. Big buttons. Nothing leaves this page unless it says so.</p>
        </header>

        {note ? <p className="mb-4 text-sm text-[#FFE500]/90">{note}</p> : null}

        <MorningOutreachCard />

        {/* 1 — Switches & lights */}
        <section className="mb-8 space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
          <h2 className="text-base font-semibold text-white/90">Master switches & lights</h2>
          <TriToggle
            label="Sending Emails & Texts"
            help="Controls cold outreach and follow-up messages. FAKE TEST never bills a real stranger. REAL only works when your server is configured for live sending."
            value={sendMode}
            disabled={busy !== null}
            onChange={(m) => void applySendMode(m)}
          />
          <TriToggle
            label="Posting to Social Media"
            help="Turns Axiom’s own brand posts and connected business pages on or off. FAKE TEST drafts and simulates. REAL posts to the internet when live mode is enabled on the server."
            value={socialMode}
            disabled={busy !== null}
            onChange={(m) => void applySocialMode(m)}
          />
          <ActionRow
            variant="danger"
            label="Pause everything now"
            subtitle="Stops emails, texts, and social posts immediately · stays on this page"
            help="One big red stop — same as turning both switches to OFF."
            disabled={busy !== null}
            onClick={() => void pauseEverything()}
          />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                { label: "Database", tone: cockpit?.lights?.database ?? "yellow" },
                { label: "Auto-tasks", tone: cockpit?.lights?.autoTasks ?? "yellow" },
                {
                  label: "Texting credits (Twilio)",
                  tone: twilioVendor?.ok ? (twilioVendor.status === "low" ? "yellow" : "green") : "red",
                },
                {
                  label: "AI credits (Replicate)",
                  tone: replicateVendor?.ok ? (replicateVendor.status === "low" ? "yellow" : "green") : "red",
                },
              ] as const
            ).map((pill) => (
              <span
                key={pill.label}
                className={`rounded-full border px-2 py-2 text-center text-[10px] font-semibold leading-tight sm:text-[11px] ${lightClass(pill.tone)}`}
              >
                {pill.label}
              </span>
            ))}
          </div>
        </section>

        {/* 2 — Inbox */}
        <section className="mb-8 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
          <h2 className="text-base font-semibold text-white/90">Stuff that needs you right now</h2>
          {inbox.length === 0 ? (
            <p className="mt-4 text-sm text-white/50">All good — nothing needs you right now.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {inbox.map((card) => (
                <li key={card.id} className="rounded-xl border border-white/10 bg-black/35 p-3">
                  <p className="text-sm font-medium text-white/90">{card.title}</p>
                  <p className="mt-1 text-xs text-white/50">{card.body}</p>
                  <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                    {card.externalHref && card.kind === "vendor" ? (
                      <ActionRow
                        label={card.primaryLabel}
                        subtitle="Opens billing in a new browser tab"
                        help="Top up the vendor account linked to texts or AI images."
                        href={card.externalHref}
                        external
                      />
                    ) : (
                      <ActionRow
                        label={card.primaryLabel}
                        subtitle="Stays on this page"
                        help="Runs the safe master action for this alert."
                        onClick={() => void inboxAction(card, "primary")}
                      />
                    )}
                    {card.secondaryLabel ? (
                      <ActionRow
                        label={card.secondaryLabel}
                        subtitle="Stays on this page"
                        help="Secondary action — dismiss, pause, or mark handled."
                        onClick={() => void inboxAction(card, "secondary")}
                      />
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 3 — Real money */}
        <section className="mb-8 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-white/90">Real money (no fake test data)</h2>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-white/60">
              <input
                type="checkbox"
                checked={realOnly}
                onChange={(e) => setRealOnly(e.target.checked)}
                className="h-4 w-4 rounded border-white/30"
              />
              Show real businesses only
              <HelpTip text="Hides verifier, canary, and other internal test shops from counts and lists." />
            </label>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              { label: "Free / $1 trials active", value: String(money?.trialsActive ?? "—") },
              { label: "Paying $150/mo shops", value: String(money?.payingMonthly ?? "—") },
              { label: "Real jobs booked (30 days)", value: String(money?.jobsBooked30Days ?? "—") },
              {
                label: "Est. cash made for clients",
                value: money ? moneyUsd(money.estimatedClientCashCents) : "—",
              },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-xl border border-white/10 bg-black/30 p-4">
                <p className="text-[11px] uppercase tracking-wide text-white/45">{kpi.label}</p>
                <p className="mt-2 text-2xl font-semibold text-[#00ffcc]">{kpi.value}</p>
              </div>
            ))}
          </div>
        </section>

        {smoke ? (
          <section className="mb-8 rounded-2xl border border-[#00ffcc]/25 bg-[#00ffcc]/[0.04] p-4 sm:p-5">
            <h2 className="text-base font-semibold text-white/90">5-shop smoke cohort proof</h2>
            <p className="mt-1 text-xs text-white/45">
              Batch <span className="font-mono text-white/65">{smoke.batchId}</span> · live SMS/voice stays in{" "}
              <span className="text-[#FFE500]">draft</span> until media QA, outreach approval, and storefront preview pass.
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {[
                {
                  label: "Link → trial",
                  value: pctRate(smoke.metrics.linkToTrialRate),
                  help: "Trials started divided by outreach-approved shops in this batch.",
                },
                {
                  label: "Time to first value (median)",
                  value: hoursLabel(smoke.metrics.timeToFirstValueHoursMedian),
                  help: "Hours from trial start to first real value signal in the batch.",
                },
                {
                  label: "Trial → paid",
                  value: pctRate(smoke.metrics.trialToPaidRate),
                  help: "Shops on $150/mo or lifetime vs trials started.",
                },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-xl border border-white/10 bg-black/30 p-4">
                  <p className="flex items-center text-[11px] uppercase tracking-wide text-white/45">
                    {kpi.label}
                    <HelpTip text={kpi.help} />
                  </p>
                  <p className="mt-2 text-2xl font-semibold text-[#00ffcc]">{kpi.value}</p>
                </div>
              ))}
            </div>
            <ul className="mt-5 space-y-3">
              {smoke.shops.map((shop) => (
                <li
                  key={shop.leadSlug}
                  className={`rounded-xl border px-3 py-3 ${shop.blockers.length ? "border-[#ff2a3d]/40 bg-[#ff2a3d]/10" : "border-white/10 bg-black/25"}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-white/90">{shop.businessName}</p>
                      <p className="text-[11px] text-white/45">
                        {shop.tradeType || "trade"} ·{" "}
                        <a
                          href={`/t/${encodeURIComponent(shop.leadSlug)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#00ffcc] hover:underline"
                        >
                          /t/{shop.leadSlug}
                        </a>
                      </p>
                      {shop.blockers.length ? (
                        <p className="mt-1 text-xs text-[#ff8a95]">Blockers: {shop.blockers.join(" · ")}</p>
                      ) : (
                        <p className="mt-1 text-xs text-emerald-200/80">Ready for dispatch gates</p>
                      )}
                    </div>
                    <SmokeShopFlags shop={shop} busy={busy} onToggle={smokeDeskAction} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {revenue ? (
          <section className="mb-8 rounded-2xl border border-[#FFE500]/30 bg-[#FFE500]/[0.05] p-4 sm:p-5">
            <h2 className="text-base font-semibold text-white/90">Revenue & distribution loop</h2>
            <p className="mt-1 text-xs text-white/45">Creative → click → booked job → collected payout (30-day, real jobs only).</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { label: "Storefront views", value: String(revenue.metrics.creativeImpressions) },
                { label: "Clicks / intents", value: String(revenue.metrics.creativeClicks) },
                { label: "Attributed bookings", value: String(revenue.metrics.bookingsAttributed) },
                {
                  label: "Collected payout",
                  value: moneyUsd(revenue.metrics.payoutCentsCollected),
                },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-xl border border-white/10 bg-black/30 p-4">
                  <p className="text-[11px] uppercase tracking-wide text-white/45">{kpi.label}</p>
                  <p className="mt-2 text-xl font-semibold text-[#FFE500]">{kpi.value}</p>
                </div>
              ))}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-black/25 p-3 text-xs text-white/55">
                Click → book: <span className="text-[#00ffcc]">{pctRate(revenue.metrics.clickToBookRate)}</span>
              </div>
              <div className="rounded-xl border border-white/10 bg-black/25 p-3 text-xs text-white/55">
                Post-job review triggers (7d):{" "}
                <span className="text-[#00ffcc]">{revenue.postJobReviewTriggers}</span>
              </div>
            </div>
            {revenue.publishingQueue.length ? (
              <ul className="mt-4 space-y-2">
                {revenue.publishingQueue.slice(0, 6).map((row) => (
                  <li key={`${row.shopSlug}-${row.campaignId}-${row.situationTag}`} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs">
                    <span className="font-medium text-white/85">{row.businessName}</span>
                    <span className="text-white/45">
                      {" "}
                      · {row.situationTag || "situation"} · {row.approvalState}
                      {row.blockers.length ? ` · ${row.blockers.join(" · ")}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ) : null}

        {/* 4 — Upload & shops */}
        <section className="space-y-6 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
          <h2 className="text-base font-semibold text-white/90">Upload a list + your shops</h2>
          <div
            className="rounded-xl border border-dashed border-white/20 bg-black/25 px-4 py-8 text-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files[0];
              void onCsvFile(file ?? null);
            }}
          >
            <p className="text-sm text-white/70">Drop a spreadsheet (.csv) here</p>
            <p className="mt-1 text-xs text-white/40">We skip 555 numbers, duplicates, and anyone who opted out.</p>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void onCsvFile(e.target.files?.[0] ?? null)} />
            <button
              type="button"
              className="mt-4 rounded-full border border-white/20 px-4 py-2 text-xs hover:border-[#00ffcc]/40"
              onClick={() => fileRef.current?.click()}
            >
              Choose file
            </button>
            {csvText ? <p className="mt-2 text-[11px] text-white/45">{csvText.split(/\r?\n/).length} lines ready</p> : null}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <ActionRow
              label="Import list safely"
              subtitle="Loads rows into the outreach pool · stays on this page"
              help="We dedupe, honor STOP opt-outs, and reject fake 555 phone rows."
              disabled={!csvText || busy !== null}
              onClick={() => void runImport()}
            />
            <ActionRow
              label="See 3 sample emails first"
              subtitle="Shows subject lines on this page · does not send"
              help="A CSV is a comma-separated spreadsheet — like exporting from Excel or Google Sheets."
              disabled={busy !== null}
              onClick={async () => {
                if (csvText.trim()) await runImport();
                else setImportNote("Add a spreadsheet first, then preview sample emails.");
              }}
            />
            <ActionRow
              label="Start sending slowly"
              subtitle="Queues outreach with daily caps · stays on this page"
              help="Uses the existing slow drip — never blasts the whole list at once."
              disabled={busy !== null}
              onClick={() => void startSendingSlowly()}
            />
          </div>
          {importNote ? <p className="text-xs text-white/55">{importNote}</p> : null}
          {previewLines.length ? (
            <pre className="max-h-48 overflow-auto rounded-lg border border-white/10 bg-black/40 p-3 text-[11px] text-white/65 whitespace-pre-wrap">
              {previewLines.join("\n\n")}
            </pre>
          ) : null}

          <div>
            <p className="text-sm font-medium text-white/80">Your shops</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {(
                [
                  ["all", "All"],
                  ["help", "Needs help"],
                  ["trial", "On $1 trial"],
                  ["paying", "Paying"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setShopFilter(id)}
                  className={`rounded-full border px-3 py-1.5 text-xs ${
                    shopFilter === id ? "border-[#00ffcc]/50 bg-[#00ffcc]/15 text-[#00ffcc]" : "border-white/15 text-white/50"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <ul className="mt-3 divide-y divide-white/10 rounded-xl border border-white/10">
              {filteredShops.slice(0, 40).map((shop) => (
                <li key={shop.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-white/[0.03]"
                    onClick={() => setDrawerSlug(shop.slug)}
                  >
                    <span>
                      <span className="block text-sm font-medium">{shop.name}</span>
                      <span className="text-xs text-white/45">{shop.slug} · {shop.subscriptionStatus}</span>
                    </span>
                    <span className="text-xs text-[#00ffcc]">Rescue →</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>

      {/* Rescue drawer */}
      {drawerShop ? (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60" role="presentation" onClick={() => setDrawerSlug(null)}>
          <div
            className="h-full w-full max-w-md border-l border-white/15 bg-[#07080d] p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold">{drawerShop.name}</h3>
            <p className="mt-1 text-sm text-white/50">{drawerShop.slug}</p>
            <div className="mt-6 space-y-3">
              <ActionRow
                label="Open their live page ↗"
                subtitle="Opens their customer-facing site in a new tab"
                help="What a homeowner sees when they click the shop link."
                href={`/t/${drawerShop.slug}`}
                external
              />
              <ActionRow
                label="Send new unlock code"
                subtitle="Texts their owner the $1 unlock instructions · stays here"
                help="Resends the welcome text with how to test dispatch on their phone."
                onClick={async () => {
                  await masterDeskFetch("/api/master/founder-cockpit", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ action: "resend_unlock_sms", shopSlug: drawerShop.slug }),
                  });
                }}
              />
              <ActionRow
                label="Send a test text"
                subtitle="Uses the shop test-text flow · may open their storefront test"
                help="Sends a labeled test message — not a live customer lead."
                href={`/t/${drawerShop.slug}?greet=1`}
                external
              />
              <ActionRow
                label="Pause this shop's auto-posting"
                subtitle="Stops daily posts for this shop only · stays here"
                help="Social posts and growth reminders pause until the owner turns them back on in their desk."
                onClick={async () => {
                  await masterDeskFetch("/api/master/founder-cockpit", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ action: "pause_shop_autopilot", shopSlug: drawerShop.slug }),
                  });
                }}
              />
            </div>
            <button type="button" className="mt-8 text-sm text-white/45 underline" onClick={() => setDrawerSlug(null)}>
              Close
            </button>
          </div>
        </div>
      ) : null}

      {detailPost ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setDetailPost(null)}>
          <div className="max-h-[80vh] w-full max-w-lg overflow-auto rounded-xl border border-white/15 bg-[#0a0c12] p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold">{detailPost.title}</h3>
            <p className="mt-3 whitespace-pre-wrap text-sm text-white/70">{detailPost.body}</p>
            <button type="button" className="mt-6 text-sm text-[#00ffcc]" onClick={() => setDetailPost(null)}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}