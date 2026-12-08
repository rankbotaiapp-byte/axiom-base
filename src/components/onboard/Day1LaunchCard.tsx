"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { formatAxiomPhoneDisplay, type AxiomBusinessNumberView } from "@/lib/axiom/axiom-business-number";
import { carrierForwardingCodes, type LaunchCarrier } from "@/lib/axiom/call-forwarding";
import { gbpStorefrontBookingUrl } from "@/lib/axiom/day1-launch";

type Day1LaunchCardProps = {
  slug: string;
  businessName: string;
  niche?: string;
  initialOwnerPhone?: string;
  initialNumber?: AxiomBusinessNumberView | null;
  className?: string;
};

const CARRIERS: ReadonlyArray<{ id: LaunchCarrier; label: string }> = [
  { id: "att", label: "AT&T" },
  { id: "verizon", label: "Verizon" },
  { id: "tmobile", label: "T-Mobile" },
  { id: "other", label: "Other" },
];

export function Day1LaunchCard({
  slug,
  businessName,
  niche = "",
  initialOwnerPhone = "",
  initialNumber = null,
  className = "",
}: Day1LaunchCardProps) {
  const [record, setRecord] = useState<AxiomBusinessNumberView | null>(initialNumber);
  const [carrier, setCarrier] = useState<LaunchCarrier>("att");
  const [copyState, setCopyState] = useState("");
  const [ownerPhone, setOwnerPhone] = useState(initialOwnerPhone);
  const [testBusy, setTestBusy] = useState(false);
  const [testError, setTestError] = useState("");
  const [testSent, setTestSent] = useState(false);
  const [testSimulated, setTestSimulated] = useState(true);

  useEffect(() => {
    let stop = false;
    let tries = 0;
    let found = Boolean(initialNumber?.e164);
    const load = () => {
      void fetch(`/api/storefront/business-number?slug=${encodeURIComponent(slug)}`)
        .then(async (response) => {
          if (!response.ok) return null;
          return (await response.json()) as AxiomBusinessNumberView;
        })
        .then((next) => {
          if (stop || !next) return;
          setRecord(next);
          if (next.e164) found = true;
        })
        .catch(() => undefined);
    };
    load();
    const timer = window.setInterval(() => {
      tries += 1;
      if (tries > 8 || found) {
        window.clearInterval(timer);
        return;
      }
      load();
    }, 2000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [slug, initialNumber?.e164]);

  const e164 = record?.e164 || "";
  const display = e164 ? formatAxiomPhoneDisplay(e164) : "Provisioning…";
  const bookingUrl = useMemo(() => gbpStorefrontBookingUrl(slug), [slug]);
  const forwardingRows = e164 ? carrierForwardingCodes(e164, carrier) : [];

  const copy = useCallback(async (key: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopyState(key);
      window.setTimeout(() => setCopyState(""), 2000);
    } catch {
      /* ignore */
    }
  }, []);

  async function onTestMissedCall(event: FormEvent) {
    event.preventDefault();
    if (testBusy) return;
    setTestBusy(true);
    setTestError("");
    try {
      const res = await fetch(`/api/t/${encodeURIComponent(slug)}/test-drive`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: ownerPhone.trim(), niche }),
      });
      const body = (await res.json()) as { ok?: boolean; error?: string; simulated?: boolean };
      if (!res.ok || !body.ok) {
        setTestError(body.error || "Could not send the test text.");
        return;
      }
      setTestSent(true);
      setTestSimulated(body.simulated !== false);
    } catch {
      setTestError("Check your connection and try again.");
    } finally {
      setTestBusy(false);
    }
  }

  return (
    <section
      className={`rounded-2xl border border-[#00f2fe]/25 bg-[#050507] p-5 shadow-[0_0_40px_rgba(0,242,254,0.06)] ${className}`}
      data-testid="day-1-launch-card"
      aria-label="Day-1 launch card"
    >
      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#00f2fe]">Day-1 launch card</p>
      <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">Hook up missed-call text-back &amp; Google</h2>
      <p className="mt-2 text-sm leading-relaxed text-white/65">
        Under three minutes for {businessName}: copy your Axiom line, tap a carrier forwarding code, paste your booking
        link into Google Business Profile.
      </p>

      <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.04] p-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#00ffcc]">Your Axiom dispatch number</p>
        <p className="mt-2 font-mono text-2xl font-bold tracking-wide text-[#ffe500] sm:text-3xl">{display}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <ActionButton disabled={!e164} onClick={() => void copy("number", e164)}>
            {copyState === "number" ? "Copied" : "Copy Number"}
          </ActionButton>
          {e164 ? (
            <a href={`tel:${e164}`} className={actionLinkClass}>
              Call line
            </a>
          ) : null}
        </div>
      </div>

      <div
        className="mt-5 rounded-xl border border-white/10 bg-white/[0.03] p-4"
        data-testid="call-forwarding-setup"
      >
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#00ffcc]">Missed-call forwarding</p>
        <p className="mt-1 text-sm text-white/65">
          On the cell number already on your truck, dial the code below — unanswered calls roll to Axiom for SMS
          text-back.
        </p>

        <fieldset className="mt-4 flex flex-wrap gap-2">
          {CARRIERS.map((row) => (
            <label
              key={row.id}
              className={`flex min-h-11 cursor-pointer items-center rounded-full border px-3 py-2 text-sm font-medium transition-colors ${
                carrier === row.id
                  ? "border-[#00f2fe] bg-[#00f2fe]/15 text-[#00f2fe]"
                  : "border-white/15 text-white/70 hover:border-white/30"
              }`}
            >
              <input
                type="radio"
                name={`carrier-${slug}`}
                className="sr-only"
                checked={carrier === row.id}
                onChange={() => setCarrier(row.id)}
              />
              {row.label}
            </label>
          ))}
        </fieldset>

        <ul className="mt-4 grid gap-3">
          {forwardingRows.map((row) => (
            <li key={row.id} className="rounded-xl border border-white/10 bg-[#050507]/90 p-3">
              <p className="font-semibold text-white">{row.label}</p>
              <p className="mt-0.5 text-xs text-white/55">{row.when}</p>
              <code className="mt-2 block break-all font-mono text-sm text-[#00ffcc]">{row.dial}</code>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={`tel:${encodeURIComponent(row.dial)}`}
                  className={actionLinkClass}
                >
                  Tap to dial
                </a>
                <ActionButton onClick={() => void copy(row.id, row.dial)}>
                  {copyState === row.id ? "Copied" : "Copy code"}
                </ActionButton>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <form className="mt-5 rounded-xl border border-white/10 bg-white/[0.03] p-4" onSubmit={(e) => void onTestMissedCall(e)}>
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#ffe500]">Test my missed call</p>
        <p className="mt-1 text-sm text-white/65">
          After you dial forwarding, we text your phone a sample emergency lead — reply <strong>1</strong> or{" "}
          <strong>2</strong>. No billing change.
        </p>
        <label className="mt-3 block text-sm">
          <span className="text-white/60">Your mobile</span>
          <input
            required
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            data-testid="test-drive-phone"
            value={ownerPhone}
            onChange={(event) => setOwnerPhone(event.target.value)}
            placeholder="(555) 123-4567"
            className="mt-1 w-full rounded-xl border border-white/15 bg-[#050507]/80 px-3 py-3 text-base text-white outline-none focus:border-[#00f2fe]"
          />
        </label>
        <ActionButton
          type="submit"
          className="mt-3 w-full"
          disabled={testBusy}
          data-testid="test-drive-submit"
        >
          {testBusy ? "Sending…" : "Test My Missed Call"}
        </ActionButton>
        {testSent ? (
          <p className="mt-3 rounded-lg border border-[#00ffcc]/30 bg-[#00ffcc]/10 px-3 py-2 text-sm text-[#00ffcc]">
            Test SMS {testSimulated ? "simulated" : "sent"}. Check Messages on this phone.
          </p>
        ) : null}
        {testError ? <p className="mt-2 text-sm text-[#ff2a3d]">{testError}</p> : null}
      </form>

      <div className="mt-5 rounded-xl border border-white/10 bg-white/[0.03] p-4">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#00ffcc]">Google Business Profile booking</p>
        <code className="mt-2 block break-all rounded-lg border border-white/10 bg-[#050507]/80 px-3 py-2 font-mono text-xs text-white/85 sm:text-sm">
          {bookingUrl}
        </code>
        <ActionButton className="mt-3" onClick={() => void copy("booking", bookingUrl)}>
          {copyState === "booking" ? "Copied" : "Copy Booking Link"}
        </ActionButton>
        <ol className="mt-4 grid gap-2 text-sm text-white/75">
          <li>
            <span className="font-mono text-[10px] text-[#ffe500]">1</span> Open Google Business Profile →{" "}
            <strong>Edit profile</strong>.
          </li>
          <li>
            <span className="font-mono text-[10px] text-[#ffe500]">2</span> Go to <strong>Contact</strong> → paste the
            link into <strong>Website</strong>.
          </li>
          <li>
            <span className="font-mono text-[10px] text-[#ffe500]">3</span> Under <strong>Bookings</strong> /{" "}
            <strong>Appointment links</strong>, add the same URL so Book taps your Axiom storefront.
          </li>
        </ol>
      </div>
    </section>
  );
}

const actionLinkClass =
  "inline-flex min-h-11 items-center justify-center rounded-full border border-[#00f2fe]/40 px-4 py-2 text-sm font-semibold text-[#00f2fe] hover:bg-[#00f2fe]/10";

function ActionButton({
  children,
  className = "",
  disabled,
  type = "button",
  onClick,
  "data-testid": testId,
}: {
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  type?: "button" | "submit";
  onClick?: () => void;
  "data-testid"?: string;
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      className={`inline-flex min-h-11 items-center justify-center rounded-full bg-[#00ffcc] px-4 py-2 text-sm font-semibold text-[#050507] disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}