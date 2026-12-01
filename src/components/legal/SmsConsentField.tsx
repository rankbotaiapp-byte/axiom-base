import { SMS_CONSENT_LABEL } from "@/lib/axiom/legal-notices";

/**
 * TCPA / A2P 10DLC consent checkbox. Always unchecked by default and never required:
 * consent is not a condition of booking. Place directly above the submit button.
 */
export function SmsConsentField({
  checked,
  onChange,
  name = "smsConsent",
  className = "",
  tone = "dark",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  name?: string;
  className?: string;
  tone?: "dark" | "light";
}) {
  const text = tone === "light" ? "text-neutral-600" : "text-white/65";
  const link = tone === "light" ? "text-neutral-900 underline" : "text-white underline";
  return (
    <label
      className={`flex items-start gap-3 text-xs leading-relaxed ${text} ${className}`}
      // Host forms often style `label`/`input` globally; pin the consent box's own metrics.
      style={{ display: "flex", fontSize: 12, fontWeight: 400, letterSpacing: "normal", textTransform: "none" }}
    >
      <input
        type="checkbox"
        name={name}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="shrink-0 accent-[var(--primaryAccent,#00f2fe)]"
        style={{ width: 20, height: 20, minWidth: 20, padding: 0, margin: "2px 0 0", flex: "none" }}
      />
      <span>
        {SMS_CONSENT_LABEL} View our{" "}
        <a href="/privacy" target="_blank" rel="noopener" className={link}>
          Privacy Policy
        </a>{" "}
        and{" "}
        <a href="/terms" target="_blank" rel="noopener" className={link}>
          Terms &amp; Conditions
        </a>
        .
      </span>
    </label>
  );
}
