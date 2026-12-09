"use client";

/** Opens the in-iframe AXIOM HELP demo drawer — no duplicate bottom-corner FABs. */
export function LandingCriticalAskDemo() {
  return (
    <button
      type="button"
      data-ux-audit="landing-ask-axiom"
      className="shrink-0 rounded-full border border-[#00f2fe]/45 bg-[#050507]/90 px-4 py-2 font-mono text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#00f2fe] shadow-[0_0_22px_rgba(0,242,254,0.16)] backdrop-blur-sm transition-[box-shadow,transform] hover:shadow-[0_0_28px_rgba(0,242,254,0.28)] active:scale-[0.98] sm:text-[11px]"
      onClick={() => {
        const frame = document.querySelector('iframe[title="AXIOM"]') as HTMLIFrameElement | null;
        const origin = window.location.origin;
        frame?.contentWindow?.postMessage({ type: "axiom:open-ask-demo" }, origin);
        const open = (frame?.contentWindow as { __axiomOpenAskDemo?: () => void } | null)?.__axiomOpenAskDemo;
        if (typeof open === "function") open();
      }}
    >
      ASK AXIOM · $1 DEMO
    </button>
  );
}