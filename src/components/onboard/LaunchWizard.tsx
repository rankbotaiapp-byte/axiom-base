"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Day1LaunchCard } from "@/components/onboard/Day1LaunchCard";
import { gbpStorefrontBookingUrl } from "@/lib/axiom/day1-launch";
import type { LaunchWizardStep } from "@/lib/axiom/launch-wizard";

const STEPS: ReadonlyArray<{ id: LaunchWizardStep; title: string; subtitle: string }> = [
  { id: "phone", title: "Verify mobile + missed-call forwarding", subtitle: "Under 60 seconds on your phone." },
  { id: "gbp", title: "Google Business Profile booking link", subtitle: "Paste once — Book taps your storefront." },
  { id: "social", title: "Social autopilot connect", subtitle: "Preview during trial · live slots unlock at $150/mo." },
];

export function LaunchWizard({
  slug,
  businessName,
  niche,
  initialPhone = "",
  adminHref,
  socialHref,
  trialLocked = true,
  initialStep = "phone",
}: {
  slug: string;
  businessName: string;
  niche?: string;
  initialPhone?: string;
  adminHref: string;
  socialHref: string;
  trialLocked?: boolean;
  initialStep?: LaunchWizardStep;
}) {
  const [step, setStep] = useState<LaunchWizardStep>(initialStep);
  const [finishing, setFinishing] = useState(false);
  const stepIndex = STEPS.findIndex((row) => row.id === step);
  const bookingUrl = useMemo(() => gbpStorefrontBookingUrl(slug), [slug]);

  async function completeWizard() {
    if (finishing) return;
    setFinishing(true);
    try {
      await fetch("/api/onboarding/launch-wizard/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug }),
      });
      window.location.assign(adminHref);
    } catch {
      setFinishing(false);
    }
  }

  return (
    <div className="mx-auto grid max-w-2xl gap-6" data-testid="launch-wizard">
      <header>
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00f2fe]">3-step launch wizard</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">{businessName}</h1>
        <p className="mt-2 text-sm text-white/65">
          Step {stepIndex + 1} of {STEPS.length}: {STEPS[stepIndex]?.subtitle}
        </p>
        <ol className="mt-4 flex gap-2">
          {STEPS.map((row, index) => (
            <li
              key={row.id}
              className={`h-1.5 flex-1 rounded-full ${index <= stepIndex ? "bg-[#00ffcc]" : "bg-white/15"}`}
              aria-hidden
            />
          ))}
        </ol>
      </header>

      {step === "phone" ? (
        <Day1LaunchCard slug={slug} businessName={businessName} niche={niche} initialOwnerPhone={initialPhone} />
      ) : null}

      {step === "gbp" ? (
        <section className="rounded-2xl border border-[#00f2fe]/25 bg-[#050507] p-5">
          <h2 className="text-xl font-semibold text-white">{STEPS[1]!.title}</h2>
          <code className="mt-3 block break-all rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-[#00ffcc]">
            {bookingUrl}
          </code>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="min-h-11 rounded-full bg-[#00ffcc] px-4 py-2 text-sm font-semibold text-[#050507]"
              onClick={() => void navigator.clipboard.writeText(bookingUrl)}
            >
              Copy Booking Link
            </button>
            <a
              href="https://business.google.com/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center rounded-full border border-[#00f2fe]/40 px-4 py-2 text-sm font-semibold text-[#00f2fe]"
            >
              Open business.google.com
            </a>
          </div>
          <ol className="mt-4 grid gap-2 text-sm text-white/75">
            <li>
              <strong>Edit profile</strong> → <strong>Contact</strong> → paste into <strong>Website</strong>.
            </li>
            <li>
              Add the same URL under <strong>Bookings</strong> / <strong>Appointment links</strong>.
            </li>
            <li>Save — Google usually refreshes within a few minutes.</li>
          </ol>
        </section>
      ) : null}

      {step === "social" ? (
        <section className="rounded-2xl border border-[#00f2fe]/25 bg-[#050507] p-5">
          <h2 className="text-xl font-semibold text-white">{STEPS[2]!.title}</h2>
          <p className="mt-2 text-sm text-white/65">
            {trialLocked
              ? "During your $1 trial, Autopilot stages posts for preview. Live Zernio publishing unlocks automatically when billing converts to $150/mo or lifetime."
              : "Connect Facebook, Instagram, and Google Business — Autopilot publishes season-locked posts for you."}
          </p>
          <Link
            href={socialHref}
            className="mt-4 inline-flex min-h-11 items-center rounded-full bg-[#00ffcc] px-5 py-2 text-sm font-semibold text-[#050507]"
          >
            {trialLocked ? "Preview social autopilot" : "Connect social accounts"}
          </Link>
        </section>
      ) : null}

      <div className="flex flex-wrap gap-3">
        {stepIndex > 0 ? (
          <button
            type="button"
            className="min-h-11 rounded-full border border-white/20 px-4 py-2 text-sm text-white"
            onClick={() => setStep(STEPS[stepIndex - 1]!.id)}
          >
            Back
          </button>
        ) : null}
        {stepIndex < STEPS.length - 1 ? (
          <button
            type="button"
            className="min-h-11 flex-1 rounded-full bg-[#00f2fe] px-4 py-2 text-sm font-semibold text-[#050507]"
            onClick={() => setStep(STEPS[stepIndex + 1]!.id)}
          >
            Continue
          </button>
        ) : (
          <button
            type="button"
            disabled={finishing}
            className="min-h-11 flex-1 rounded-full bg-[#00ffcc] px-4 py-2 text-sm font-semibold text-[#050507] disabled:opacity-60"
            onClick={() => void completeWizard()}
          >
            {finishing ? "Opening desk…" : "Finish & open dashboard"}
          </button>
        )}
        <button
          type="button"
          data-testid="launch-skip-connect"
          className="min-h-11 rounded-full border border-white/20 px-4 py-2 text-sm text-white/80"
          onClick={() => {
            if (stepIndex < STEPS.length - 1) setStep(STEPS[stepIndex + 1]!.id);
            else void completeWizard();
          }}
        >
          Skip / connect later
        </button>
      </div>
    </div>
  );
}