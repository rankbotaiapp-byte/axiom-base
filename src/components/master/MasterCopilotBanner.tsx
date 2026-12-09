"use client";

import { useCallback, useEffect, useState } from "react";
import {
  evaluateMasterCopilotQueue,
  masterCopilotTabToSection,
  type MasterCopilotQueueItem,
  type MasterCopilotStateInput,
} from "@/lib/axiom/master-copilot";
import type { CopilotPermissionActionId } from "@/lib/axiom/master-copilot";
import { masterDeskFetch } from "@/lib/axiom/master-desk-client";
import { guideCaptionForTarget } from "@/lib/axiom/master-copilot-guide";
import { useVisibleInterval } from "@/hooks/use-visible-interval";
import { bumpMasterTreasuryRefresh, spotlightVendorPay } from "@/lib/axiom/master-treasury-ui";

type VerifyResult = {
  ranAt: string;
  overallStatus: "pass" | "warn" | "fail";
  checks: Array<{
    id: string;
    label: string;
    status: "pass" | "warn" | "fail";
    detail: string;
    fixActionId?: CopilotPermissionActionId;
  }>;
};

const HUMAN_CHECKLIST_KEY = "axiom_master_human_checklist_v1";

const HUMAN_EYE_ITEMS = [
  {
    id: "vendor_billing",
    label: "Vendor billing & invoices",
    links: [
      { href: "https://supabase.com/dashboard/project/fmltkdpeqgunkrcaphjz/settings/billing", text: "Supabase Billing" },
      { href: "https://console.twilio.com/us1/billing/manage-billing/billing-overview", text: "Twilio Billing" },
      { href: "https://zernio.com/dashboard/settings/billing", text: "Zernio Billing" },
      { href: "https://replicate.com/account/billing", text: "Replicate Billing" },
    ],
  },
  {
    id: "hero_qa",
    label: "Custom hero visual QA",
    hint: "Inspect new contractor hero loops at 390px and 1440px before trickle outreach.",
  },
  {
    id: "call_forward",
    label: "New client call-forwarding test",
    hint: "Confirm funded contractors forwarded their line and received the test booking SMS.",
  },
] as const;

function statusPill(status: "pass" | "warn" | "fail"): string {
  if (status === "pass") return "border-emerald-400/40 text-emerald-300 bg-emerald-400/10";
  if (status === "warn") return "border-[#FFE500]/40 text-[#FFE500] bg-[#FFE500]/10";
  return "border-[#ff2a3d]/40 text-[#ff8a95] bg-[#ff2a3d]/10";
}

export function MasterCopilotBanner({
  attached,
  guideMode,
  onNavigate,
  onSpotlight,
  onRefreshed,
  onUnlockMasterSession,
  refreshToken,
  attentionOnly = false,
}: {
  attached: boolean;
  guideMode: boolean;
  onNavigate: (section: string, targetControlId: string) => void;
  onSpotlight: (targetControlId: string | null) => void;
  onRefreshed?: () => void;
  onUnlockMasterSession?: () => void;
  refreshToken?: number;
  /** When true, only show action cards (or healthy banner) — no machine / human checklists. */
  attentionOnly?: boolean;
}) {
  const [queue, setQueue] = useState<MasterCopilotQueueItem[]>([]);
  const [verify, setVerify] = useState<VerifyResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [humanChecks, setHumanChecks] = useState<Record<string, boolean>>({});

  const loadQueue = useCallback(async () => {
    const res = await fetch("/api/master/copilot-queue", { cache: "no-store" });
    if (!res.ok) return;
    const body = (await res.json()) as { state?: MasterCopilotStateInput; queue?: MasterCopilotQueueItem[] };
    if (body.queue) setQueue(body.queue);
    else if (body.state) setQueue(evaluateMasterCopilotQueue(body.state));
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue, attached, refreshToken]);

  useVisibleInterval(() => {
    void loadQueue();
  }, 60_000);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(HUMAN_CHECKLIST_KEY);
      if (raw) setHumanChecks(JSON.parse(raw) as Record<string, boolean>);
    } catch {
      /* ignore */
    }
  }, []);

  function toggleHuman(id: string) {
    setHumanChecks((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      localStorage.setItem(HUMAN_CHECKLIST_KEY, JSON.stringify(next));
      return next;
    });
  }

  async function runVerify() {
    if (!attached) {
      setNote("Attach master session to run live checks.");
      return;
    }
    setBusy("verify");
    setNote("");
    const res = await masterDeskFetch("/api/master/verify-live", { method: "POST" });
    const body = (await res.json()) as VerifyResult & { ok?: boolean; error?: string };
    setBusy(null);
    if (!res.ok) {
      setNote(body.error || "Verify failed.");
      return;
    }
    setVerify(body);
    void loadQueue();
  }

  async function execute(actionId: CopilotPermissionActionId) {
    if (!attached) {
      setNote("Attach master session first.");
      return;
    }
    setBusy(actionId);
    setNote("");
    const res = await masterDeskFetch("/api/master/copilot-execute", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ actionId }),
    });
    const body = (await res.json()) as { ok?: boolean; message?: string; error?: string };
    setBusy(null);
    if (!res.ok) {
      setNote(body.error || "Permission action failed.");
      return;
    }
    setNote(body.message || "Done.");
    void loadQueue();
    bumpMasterTreasuryRefresh();
    onRefreshed?.();
  }

  function showWhere(item: MasterCopilotQueueItem) {
    onNavigate(masterCopilotTabToSection(item.targetTab), item.targetControlId);
    onSpotlight(item.targetControlId);
    window.setTimeout(() => {
      const el = document.querySelector(`[data-copilot-target="${item.targetControlId}"]`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 120);
  }

  function spotlightAndPay(item: MasterCopilotQueueItem) {
    const vendorId = item.targetControlId.replace(/^vendor-/, "");
    if (vendorId) spotlightVendorPay(vendorId);
    showWhere(item);
    onSpotlight(item.targetControlId);
  }

  const issues = queue.filter((row) => row.severity !== "healthy");
  const top = attentionOnly ? issues : issues.slice(0, 3);

  return (
    <div className={attentionOnly ? "space-y-4" : "mb-6 space-y-4"} data-copilot-target="master-copilot-banner">
      {!attentionOnly ? (
        <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#00ffcc]">Master co-pilot</p>
      ) : (
        <h2 className="text-sm font-semibold text-white/90">Needs your attention</h2>
      )}

      {top.length === 0 ? (
        <article
          className={`rounded-2xl border p-4 ${
            attentionOnly ? "border-emerald-400/40 bg-emerald-400/10" : "border-[#00ffcc]/30 bg-[#050507]/95"
          }`}
        >
          {attentionOnly ? (
            <p className="text-sm font-medium text-emerald-200">All 7 accounts healthy • Nothing needs attention</p>
          ) : (
            <>
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#00ffcc]">Spotlight</p>
              <h2 className="mt-1 text-lg font-semibold text-white">All systems nominal</h2>
              <p className="mt-2 text-sm text-white/55">Guardrails and billing locks look good.</p>
            </>
          )}
        </article>
      ) : (
        top.map((item) => (
          <article
            key={item.id}
            className={`rounded-2xl border bg-[#050507]/95 p-4 ${
              item.severity === "urgent_permission"
                ? "border-[#FFE500]/55 shadow-[0_0_32px_rgba(255,229,0,0.12)]"
                : "border-[#00f2fe]/25"
            }`}
          >
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#ff8a95]">
              {item.severity === "urgent_permission" ? "Urgent permission" : "Action needed"}
            </p>
            <h2 className="mt-1 text-lg font-semibold text-white">{item.title}</h2>
            <p className="mt-2 text-sm text-white/65">{item.why}</p>
            {item.whatWillHappen ? (
              <p className="mt-2 text-sm text-[#FFE500]/90">
                <strong className="text-[#FFE500]">What will happen:</strong> {item.whatWillHappen}
              </p>
            ) : null}
            {guideMode && guideCaptionForTarget(item.targetControlId) ? (
              <p className="mt-2 text-xs text-white/45">{guideCaptionForTarget(item.targetControlId)}</p>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              {item.actionId && item.approveLabel ? (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void execute(item.actionId!)}
                  className="rounded-full bg-[#FFE500] px-4 py-2 text-sm font-bold text-[#050507] disabled:opacity-50"
                >
                  {busy === item.actionId ? "Running…" : "Approve & Run Now"}
                </button>
              ) : null}
              {item.spotlightPayLabel ? (
                <button
                  type="button"
                  onClick={() => spotlightAndPay(item)}
                  className="rounded-full border border-[#FFE500]/55 bg-[#FFE500]/15 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#FFE500]"
                >
                  {item.spotlightPayLabel}
                  {item.recommendedTopUpUsd ? ` · $${item.recommendedTopUpUsd}` : ""}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => showWhere(item)}
                className="rounded-full border border-[#00ffcc]/45 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#00ffcc]"
              >
                Show Me Where
              </button>
            </div>
          </article>
        ))
      )}

      {attentionOnly ? null : (
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-white/10 bg-black/40 p-4">
          <MachineChecksHeader
            purpose="Machine Checks"
            action={attached ? () => void runVerify() : undefined}
            busy={busy === "verify"}
            secondaryAction={
              !attached && onUnlockMasterSession
                ? { label: "Unlock Master Session", onClick: onUnlockMasterSession }
                : undefined
            }
          />
          {verify ? (
            <ul className="mt-3 space-y-2">
              {verify.checks.map((check) => (
                <li key={check.id} className="rounded-xl border border-white/10 bg-[#050507]/80 px-3 py-2 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-white/85">{check.label}</span>
                    <span className={`rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase ${statusPill(check.status)}`}>
                      {check.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-white/50">{check.detail}</p>
                  {check.fixActionId ? (
                    <button
                      type="button"
                      className="mt-2 font-mono text-[10px] uppercase tracking-[0.12em] text-[#FFE500]"
                      onClick={() => void execute(check.fixActionId!)}
                    >
                      Auto-Fix
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-white/45">Run checks to probe guardrails, Zernio logic, env secrets, Twilio runway, and outreach columns.</p>
          )}
        </div>

        <div className="rounded-2xl border border-white/10 bg-black/40 p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#FFE500]">Human-eye checklist</p>
          <ul className="mt-3 space-y-3">
            {HUMAN_EYE_ITEMS.map((row) => (
              <li key={row.id} className="rounded-xl border border-white/10 px-3 py-2">
                <label className="flex cursor-pointer items-start gap-2 text-sm text-white/80">
                  <input type="checkbox" checked={Boolean(humanChecks[row.id])} onChange={() => toggleHuman(row.id)} className="mt-1" />
                  <span>
                    <strong className="block text-white">{row.label}</strong>
                    {"links" in row ? (
                      <span className="mt-1 flex flex-wrap gap-2 text-xs">
                        {row.links.map((link) => (
                          <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" className="text-[#00ffcc] underline">
                            {link.text}
                          </a>
                        ))}
                      </span>
                    ) : (
                      <span className="text-xs text-white/50">{row.hint}</span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      </section>
      )}

      {note ? <p className="font-mono text-[11px] text-white/50">{note}</p> : null}
    </div>
  );
}

function MachineChecksHeader({
  purpose,
  action,
  busy,
  secondaryAction,
}: {
  purpose: string;
  action?: () => void;
  busy?: boolean;
  secondaryAction?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00ffcc]">{purpose}</p>
      <div className="flex flex-wrap gap-2">
        {secondaryAction ? (
          <button
            type="button"
            onClick={secondaryAction.onClick}
            className="rounded-full border border-[#FFE500]/55 bg-[#FFE500]/15 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#FFE500]"
          >
            {secondaryAction.label}
          </button>
        ) : null}
        {action ? (
          <button
            type="button"
            disabled={busy}
            onClick={action}
            className="rounded-full border border-[#00ffcc]/40 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[#00ffcc] disabled:opacity-50"
          >
            {busy ? "Running…" : "Run Checks Now"}
          </button>
        ) : null}
      </div>
    </div>
  );
}