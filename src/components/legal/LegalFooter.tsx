import { LEGAL_BUSINESS } from "@/lib/axiom/legal-notices";

/** Server-rendered legal footer: entity, contact, and plain links to /privacy and /terms. */
export function LegalFooter({ className = "" }: { className?: string }) {
  return (
    <footer
      className={`relative z-10 border-t border-white/10 bg-[#050507]/90 px-4 py-6 text-center text-xs leading-relaxed text-white/55 ${className}`}
    >
      <nav aria-label="Legal" className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1">
        <a href="/privacy" className="inline-flex min-h-11 items-center text-white/80 underline-offset-4 hover:underline">
          Privacy Policy
        </a>
        <a href="/terms" className="inline-flex min-h-11 items-center text-white/80 underline-offset-4 hover:underline">
          Terms &amp; Conditions
        </a>
      </nav>
      <p>
        © {new Date().getFullYear()} {LEGAL_BUSINESS.entity} (DBA {LEGAL_BUSINESS.dba}) · {LEGAL_BUSINESS.addressLine1},{" "}
        {LEGAL_BUSINESS.addressLine2} · {LEGAL_BUSINESS.email} · {LEGAL_BUSINESS.phone}
      </p>
      <p className="mt-1">SMS: Msg &amp; data rates may apply. Reply STOP to opt out, HELP for help.</p>
    </footer>
  );
}
