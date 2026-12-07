"use client";

import { useState } from "react";
import {
  helperAnswerAction,
  type FunnelContext,
  type HelperAnswer,
  type IntentConfigInput,
  type InterventionAction,
} from "@/lib/axiom/intent-timeline";
import { INTENT_CARD_ATTR, useIntentTimeline, type IntentSignal } from "./useIntentTimeline";
import "./intent-assist.css";

export type IntentAssistProps = {
  /** Ledger scope (shop slug) — caps and cooldowns are per shop, per browser session. */
  scope: string;
  shopName: string;
  phone?: string;
  niche?: string;
  /** Pin a funnel context; omit to resolve from urgency, behavior and season. */
  context?: FunnelContext | null;
  urgent?: boolean;
  /** True while the booking drawer / HELP panel is open. */
  blocked?: boolean;
  config?: IntentConfigInput;
  /** Shows the live state/reasons panel (use `?intent_debug=1`). */
  debug?: boolean;
  onBook: () => void;
  onEmergency: () => void;
  /** Opens the booking drawer for a call-back request (the drawer carries SMS consent). */
  onCallback: () => void;
  /** Opens the HELP assistant for "is this the right fix?". */
  onHelp: () => void;
  onSignal?: (signal: IntentSignal) => void;
};

function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

export function IntentAssist(props: IntentAssistProps) {
  const { active, dismiss, act, debug } = useIntentTimeline({
    scope: props.scope,
    shop: { name: props.shopName, phone: props.phone, niche: props.niche },
    context: props.context,
    urgent: props.urgent,
    blocked: props.blocked,
    config: props.config,
    debug: props.debug,
    onSignal: props.onSignal,
  });
  const [ack, setAck] = useState<string | null>(null);

  async function saveLink() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: props.shopName, url });
        act("save");
        return;
      }
      await navigator.clipboard.writeText(url);
      setAck("Link copied");
      window.setTimeout(() => {
        setAck(null);
        act("save");
      }, 1_400);
    } catch {
      act("save"); // share sheet cancelled or clipboard blocked — just get out of the way
    }
  }

  function run(action: InterventionAction) {
    switch (action.kind) {
      case "book":
        act("book");
        props.onBook();
        return;
      case "emergency":
        act("emergency");
        props.onEmergency();
        return;
      case "callback":
        act("callback");
        props.onCallback();
        return;
      case "call":
        // Let the <a href="tel:"> activate before the card unmounts (a detached link won't dial).
        window.setTimeout(() => act("call", { converted: true }), 0);
        return;
      case "save":
        void saveLink();
        return;
      case "answer": {
        const next = helperAnswerAction(action.id as HelperAnswer, active?.context ?? "proof");
        if (next === "stop") {
          act(`answer_${action.id}`, { optedOut: true });
          return;
        }
        act(`answer_${action.id}`);
        if (next === "help") props.onHelp();
        else if (next === "emergency") props.onEmergency();
        else props.onBook();
        return;
      }
    }
  }

  const isHelper = active?.state === "confused_or_stalled";

  return (
    <>
      {active ? (
        <div className="axiom-intent-wrap">
          <section
            {...{ [INTENT_CARD_ATTR]: "" }}
            role="region"
            aria-live="polite"
            aria-label={`Suggestion from ${props.shopName}`}
            data-intent-state={active.state}
            data-funnel-context={active.context}
            className="axiom-intent-card rounded-2xl border border-white/12 bg-[#0B0D12]/95 p-4 text-[#f4f7fb] shadow-2xl backdrop-blur-md"
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold leading-snug">{active.title}</p>
                <p className="mt-1 text-sm leading-snug text-white/70">{active.question ?? active.body}</p>
              </div>
              <button
                type="button"
                onClick={dismiss}
                aria-label="Dismiss"
                className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-lg text-white/60 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--primaryAccent,#22d3ee)]"
              >
                ×
              </button>
            </div>

            {ack ? (
              <p className="mt-3 text-sm font-medium text-[var(--primaryAccent,#22d3ee)]" role="status">
                {ack}
              </p>
            ) : (
              <div className={isHelper ? "mt-3 grid grid-cols-2 gap-2" : "mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap"}>
                {active.actions.map((action) => {
                  const base =
                    "inline-flex min-h-11 items-center justify-center rounded-full px-4 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primaryAccent,#22d3ee)]";
                  const look = action.primary
                    ? "bg-[var(--primaryAccent,#22d3ee)] text-[#050507]"
                    : isHelper
                      ? "border border-white/15 bg-white/[0.04] text-white/90 text-[13px] leading-tight py-2"
                      : "border border-white/20 text-white/90";
                  if (action.kind === "call" && props.phone) {
                    return (
                      <a key={action.id} href={telHref(props.phone)} onClick={() => run(action)} className={`${base} ${look}`}>
                        {action.label}
                      </a>
                    );
                  }
                  return (
                    <button key={action.id} type="button" onClick={() => run(action)} className={`${base} ${look}`}>
                      {action.label}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {props.debug && debug ? (
        <aside
          {...{ [INTENT_CARD_ATTR]: "" }}
          className="pointer-events-none fixed left-2 top-2 z-[80] max-w-[18rem] rounded-lg bg-black/80 p-2 font-mono text-[10px] leading-tight text-emerald-300"
          aria-hidden="true"
        >
          <div>state: {debug.reading.state ?? "—"}</div>
          <div>why: {debug.reading.reasons.join("; ") || "—"}</div>
          <div>
            context: {debug.context} ({debug.contextReason})
          </div>
          <div>policy: {debug.policy}</div>
          <div>
            depth {debug.depth}% · events {debug.events}
          </div>
        </aside>
      ) : null}
    </>
  );
}
