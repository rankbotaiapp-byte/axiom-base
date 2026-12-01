import type { ReactNode } from "react";
import { LEGAL_BUSINESS } from "@/lib/axiom/legal-notices";

/**
 * Server-rendered legal shell. The root layout paints the obsidian base and the
 * AxiomStarfieldBackground warp field; this column stays narrow and translucent
 * so the meteors stream past on both sides of the readable glass blocks.
 */
export function LegalDocument({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className="relative z-10 mx-auto w-full max-w-3xl px-4 py-14 text-white/90 sm:py-20">
      <header className="rounded-3xl border border-white/10 bg-[#050507]/70 px-5 py-7 shadow-[0_0_60px_rgba(0,242,254,0.06)] backdrop-blur-xl sm:px-8">
        <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-cyan-300/90">
          {LEGAL_BUSINESS.entity} · DBA {LEGAL_BUSINESS.dba}
        </p>
        <h1 className="mt-3 font-display text-3xl text-white sm:text-4xl">{title}</h1>
        <p className="mt-3 text-sm text-white/60">
          Effective date: <time dateTime="2026-12-01">{LEGAL_BUSINESS.effectiveDate}</time>
        </p>
        {intro ? <div className="mt-4 text-sm leading-relaxed text-white/75">{intro}</div> : null}
      </header>

      <div className="mt-5 grid gap-5">{children}</div>

      <LegalSection title="Contact us">
        <address className="not-italic">
          {LEGAL_BUSINESS.entityLong}
          <br />
          {LEGAL_BUSINESS.addressLine1}
          <br />
          {LEGAL_BUSINESS.addressLine2}
          <br />
          Email:{" "}
          <a className="text-cyan-300 underline" href={`mailto:${LEGAL_BUSINESS.email}`}>
            {LEGAL_BUSINESS.email}
          </a>
          <br />
          Phone:{" "}
          <a className="text-cyan-300 underline" href={LEGAL_BUSINESS.phoneHref}>
            {LEGAL_BUSINESS.phone}
          </a>
          <br />
          Website:{" "}
          <a className="text-cyan-300 underline" href={LEGAL_BUSINESS.website}>
            {LEGAL_BUSINESS.websiteLabel}
          </a>
        </address>
      </LegalSection>

      <nav
        className="mt-5 flex flex-wrap justify-center gap-x-6 gap-y-1 rounded-2xl border border-white/10 bg-[#050507]/70 px-5 py-3 backdrop-blur-xl"
        aria-label="Legal"
      >
        <a href="/privacy" className="inline-flex min-h-11 items-center text-sm text-cyan-300 underline-offset-4 hover:underline">
          Privacy Policy
        </a>
        <a href="/terms" className="inline-flex min-h-11 items-center text-sm text-cyan-300 underline-offset-4 hover:underline">
          Terms &amp; Conditions
        </a>
        <a href="/" className="inline-flex min-h-11 items-center text-sm text-white/60 underline-offset-4 hover:underline">
          Back to Axiom
        </a>
      </nav>
    </main>
  );
}

export function LegalSection({
  id,
  title,
  body,
  children,
}: {
  id?: string;
  title: string;
  body?: string;
  children?: ReactNode;
}) {
  return (
    <section
      id={id}
      className="scroll-mt-6 rounded-3xl border border-white/10 bg-[#050507]/70 px-5 py-6 backdrop-blur-xl sm:px-8"
    >
      <h2 className="font-display text-xl text-white">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-white/75 [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-white">
        {body ? <p>{body}</p> : null}
        {children}
      </div>
    </section>
  );
}

/** Highlighted callout for carrier-required verbatim clauses. */
export function LegalCallout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside
      role="note"
      className="rounded-3xl border border-cyan-300/50 bg-cyan-400/10 px-5 py-6 shadow-[0_0_40px_rgba(0,242,254,0.12)] backdrop-blur-xl sm:px-8"
    >
      <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-cyan-300">{title}</p>
      <div className="mt-3 text-base font-medium leading-relaxed text-white">{children}</div>
    </aside>
  );
}
