"use client";

/** Taps the iframe hero unlock control — same origin `/landing-v2.html`. */
export function openLandingUnlock() {
  const frame = document.querySelector('iframe[title="AXIOM"]') as HTMLIFrameElement | null;
  const unlock = (frame?.contentWindow as { __axiomThumbUnlock?: () => void } | null)?.__axiomThumbUnlock;
  if (typeof unlock === "function") {
    unlock();
    return;
  }
  const doc = frame?.contentDocument;
  const targets = ["heroClaim", "stickyClaim", "cmpClaim"];
  for (const id of targets) {
    const el = doc?.getElementById(id);
    if (el instanceof HTMLElement) {
      el.click();
      return;
    }
  }
}

export function LandingCriticalHeroCta({ label }: { label: string }) {
  return (
    <button
      type="button"
      data-ux-audit="landing-hero-cta"
      className="mx-auto mt-3 inline-flex min-h-11 items-center justify-center rounded-full bg-[#FFE500] px-6 py-2.5 text-sm font-extrabold tracking-tight text-[#050507] shadow-[0_10px_32px_rgba(255,229,0,0.28)] transition-transform hover:scale-[1.02] active:scale-[0.98] sm:text-base"
      onClick={openLandingUnlock}
    >
      {label}
    </button>
  );
}

export function LandingCriticalThumbCta({ label }: { label: string }) {
  return (
    <button
      type="button"
      data-ux-audit="landing-thumb-cta"
      className="fixed inset-x-0 bottom-0 z-[100] flex min-h-14 items-center justify-center border-t border-[#00ffcc]/35 bg-[#050507]/95 px-4 py-3 text-base font-extrabold tracking-tight text-[#050507] shadow-[0_-12px_40px_rgba(0,0,0,0.65)] backdrop-blur-md md:hidden"
      style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
      onClick={openLandingUnlock}
    >
      <span className="w-full max-w-md rounded-full bg-[#FFE500] px-5 py-3.5 text-center shadow-[0_10px_40px_rgba(255,229,0,0.35)]">
        {label}
      </span>
    </button>
  );
}