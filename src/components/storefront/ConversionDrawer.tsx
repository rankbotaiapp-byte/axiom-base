"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import type { IntakeQuestion, TenantStorefrontConfig } from "@/lib/schemas/tenant";
import type { Employee } from "@/lib/axiom/types";
import { SmsConsentField } from "@/components/legal/SmsConsentField";
import { JOB_LEAD_TIME_WINDOWS } from "@/lib/axiom/storefront-job-lead";
import { compressImageFileToDataUrl } from "@/lib/axiom/client-image-compress";

export type LeadIntakePayload = {
  tenantId: string;
  slug: string;
  mode: TenantStorefrontConfig["conversion"]["mode"];
  contact: { name: string; phone: string };
  answers: Record<string, string>;
  sourceRoute: string;
  isSimulated?: boolean;
  /** Unchecked-by-default SMS opt-in; never required to book. */
  smsConsent?: boolean;
};

type DrawerStatus = "idle" | "sending" | "sent" | "error";
type FunnelStep = 1 | 2;

type ConversionDrawerProps = {
  open: boolean;
  onClose: () => void;
  config: TenantStorefrontConfig;
  serviceId?: string | null;
  urgency?: boolean;
  preferredEmployeeId?: string | null;
  teamEmployees?: Employee[];
  attributionAnswers?: Record<string, string>;
};

const FALLBACK_URGENCY = ["Right now", "Today", "This week"];

function telHref(phone: string): string {
  const compact = phone.replace(/[^\d+]/g, "");
  return `tel:${compact}`;
}

function optionsFor(question: IntakeQuestion): string[] {
  if (question.options && question.options.length > 0) return question.options;
  if (question.kind === "urgency") return FALLBACK_URGENCY;
  return [];
}

function seedAnswers(
  config: TenantStorefrontConfig,
  serviceId: string | null,
  urgency: boolean,
  preferredEmployeeId: string | null,
  teamEmployees: Employee[],
  attributionAnswers: Record<string, string> = {},
): Record<string, string> {
  const answers: Record<string, string> = { ...attributionAnswers };
  const service = config.services.find((item) => item.id === serviceId) ?? null;
  for (const question of config.conversion.intakeQuestions) {
    if (question.kind === "select" && service) {
      const match = optionsFor(question).find((option) => option.toLowerCase() === service.title.toLowerCase());
      if (match) answers[question.id] = match;
    }
    if (question.kind === "urgency" && (urgency || service?.isEmergencyEligible)) {
      const choices = optionsFor(question);
      if (choices[0]) answers[question.id] = choices[0];
    }
  }
  if (service) answers.serviceId = service.id;
  if (preferredEmployeeId) {
    answers.preferred_employee_id = preferredEmployeeId;
    const emp = teamEmployees.find((e) => e.id === preferredEmployeeId);
    if (emp) answers.preferred_employee_name = emp.displayName;
  }
  return answers;
}

export function ConversionDrawer({
  open,
  onClose,
  config,
  serviceId = null,
  urgency = false,
  preferredEmployeeId = null,
  teamEmployees = [],
  attributionAnswers = {},
}: ConversionDrawerProps) {
  const titleId = useId();
  const { conversion } = config;
  const useSpeedFunnel = true;
  const [step, setStep] = useState<FunnelStep>(1);
  const [leadId, setLeadId] = useState("");
  const [issue, setIssue] = useState("");
  const [phone, setPhone] = useState("");
  const [zipOrCity, setZipOrCity] = useState("");
  const [timeWindow, setTimeWindow] = useState<(typeof JOB_LEAD_TIME_WINDOWS)[number]>(JOB_LEAD_TIME_WINDOWS[0]);
  const [triageRef, setTriageRef] = useState("");
  const [depositUrl, setDepositUrl] = useState<string | null>(null);
  const photoRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [smsConsent, setSmsConsent] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [bookEmployeeId, setBookEmployeeId] = useState<string | null>(preferredEmployeeId);
  const [status, setStatus] = useState<DrawerStatus>("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setLeadId("");
    setIssue("");
    setPhone("");
    setZipOrCity(conversion.serviceCities[0] || "");
    setTimeWindow(urgency ? JOB_LEAD_TIME_WINDOWS[0] : JOB_LEAD_TIME_WINDOWS[1]);
    setTriageRef("");
    setBookEmployeeId(preferredEmployeeId);
    setAnswers(seedAnswers(config, serviceId, urgency, preferredEmployeeId, teamEmployees, attributionAnswers));
    setName("");
    setSmsConsent(false);
    setStatus("idle");
    setError("");
  }, [open, config, serviceId, urgency, preferredEmployeeId, teamEmployees, conversion.serviceCities, attributionAnswers]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const modeCopy = useMemo(() => {
    if (step === 1) return "Step 1 of 2 — we'll save your number so dispatch can call back even if you close this page.";
    return "Step 2 — lock a window. Photo optional for a faster estimate.";
  }, [step]);

  if (!open) return null;

  async function onPhotoPick(file: File | null) {
    if (!file) return;
    setStatus("sending");
    setError("");
    try {
      const imageDataUrl = await compressImageFileToDataUrl(file);
      const res = await fetch("/api/storefront/photo-triage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: config.slug,
          niche: config.licenseBadge,
          imageDataUrl,
        }),
      });
      const body = (await res.json()) as { ok?: boolean; ref?: string; error?: string };
      if (!res.ok || !body.ok || !body.ref) {
        setStatus("error");
        setError(body.error || "Photo upload failed.");
        return;
      }
      setTriageRef(body.ref);
      setStatus("idle");
    } catch {
      setStatus("error");
      setError("Photo upload failed. You can still lock a time window.");
    }
  }

  async function onSubmitStep1(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (issue.trim().length < 3) {
      setStatus("error");
      setError("Describe the issue in a few words.");
      return;
    }
    if (phone.replace(/\D/g, "").length < 7) {
      setStatus("error");
      setError("Add a mobile number.");
      return;
    }
    if (zipOrCity.trim().length < 2) {
      setStatus("error");
      setError("Add ZIP or city.");
      return;
    }
    setStatus("sending");
    setError("");
    try {
      const response = await fetch("/api/leads/micro-commit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: config.slug,
          tenantId: config.tenantId,
          mode: conversion.mode,
          phone: phone.trim(),
          issue: issue.trim(),
          zipOrCity: zipOrCity.trim(),
          isSimulated: false,
          preferredEmployeeId: bookEmployeeId || undefined,
          preferredEmployeeName: teamEmployees.find((e) => e.id === bookEmployeeId)?.displayName,
          attribution: {
            ...attributionAnswers,
            ...(serviceId || answers.serviceId
              ? { service_id: (serviceId || answers.serviceId || "").slice(0, 80) }
              : {}),
          },
        }),
      });
      const body = (await response.json().catch(() => null)) as {
        ok?: boolean;
        leadId?: string;
        error?: string;
      } | null;
      if (!response.ok || !body?.ok || !body.leadId) {
        setStatus("error");
        setError(body?.error || "Could not save your request.");
        return;
      }
      setLeadId(body.leadId);
      setStep(2);
      setStatus("idle");
    } catch {
      setStatus("error");
      setError("Check your connection and try again.");
    }
  }

  async function onSubmitStep2(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!leadId) {
      setStep(1);
      return;
    }
    setStatus("sending");
    setError("");
    try {
      const response = await fetch("/api/leads/slot-lock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: config.slug,
          leadId,
          timeWindow,
          triageRef: triageRef || undefined,
          isSimulated: false,
        }),
      });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!response.ok || !body?.ok) {
        setStatus("error");
        setError(body?.error || "Could not lock that window.");
        return;
      }
      const depositRaw = await fetch("/api/leads/deposit-hold", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slug: config.slug, leadId, isSimulated: false }),
      })
        .then((res) => res.json() as Promise<{ available?: boolean; checkoutUrl?: string }>)
        .catch(() => null);
      const checkoutUrl = depositRaw?.available && depositRaw.checkoutUrl ? depositRaw.checkoutUrl : null;
      if (checkoutUrl) setDepositUrl(checkoutUrl);
      setStatus("sent");
    } catch {
      setStatus("error");
      setError("Check your connection and try again.");
    }
  }

  async function onSubmitLegacy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length < 2) {
      setStatus("error");
      setError("Add your name.");
      return;
    }
    if (phone.replace(/\D/g, "").length < 7) {
      setStatus("error");
      setError("Add a phone number we can call.");
      return;
    }
    for (const question of conversion.intakeQuestions) {
      if (question.required && !answers[question.id]?.trim()) {
        setStatus("error");
        setError(`Answer “${question.label}”.`);
        return;
      }
    }
    const intakeAnswers = { ...answers };
    if (bookEmployeeId) {
      intakeAnswers.preferred_employee_id = bookEmployeeId;
      const emp = teamEmployees.find((e) => e.id === bookEmployeeId);
      if (emp) intakeAnswers.preferred_employee_name = emp.displayName;
    }
    const payload: LeadIntakePayload = {
      tenantId: config.tenantId,
      slug: config.slug,
      mode: conversion.mode,
      contact: { name: name.trim(), phone: phone.trim() },
      answers: intakeAnswers,
      sourceRoute: `/t/${config.slug}`,
      isSimulated: false,
      smsConsent,
    };
    setStatus("sending");
    setError("");
    try {
      const response = await fetch("/api/leads/intake", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await response.json().catch(() => null)) as { error?: string; ok?: boolean } | null;
      if (!response.ok || !body?.ok) {
        setStatus("error");
        setError(body?.error || "The desk didn't take that. Try again.");
        return;
      }
      setStatus("sent");
    } catch {
      setStatus("error");
      setError("The desk didn't take that. Check your connection and try again.");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="Close request"
        className="absolute inset-0 bg-black/70"
        onClick={onClose}
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 max-h-[92dvh] w-full overflow-y-auto border border-white/10 bg-[#0B0D12] px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 text-[#f4f7fb] shadow-2xl sm:max-w-md sm:rounded-2xl sm:px-5"
        style={{ borderColor: "color-mix(in srgb, var(--primaryAccent) 35%, transparent)" }}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20 sm:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--primaryAccent)]">
              {urgency ? "Emergency" : conversion.mode.replace("-", " ")}
            </p>
            <h2 id={titleId} className="mt-1 text-xl font-semibold tracking-tight">
              {step === 1
                ? urgency
                  ? conversion.emergencyCtaLabel
                  : conversion.primaryCtaLabel
                : "Lock your time window"}
            </h2>
            <p className="mt-1 text-sm text-white/70">{useSpeedFunnel ? modeCopy : "Tell us how to reach you."}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full border border-white/15 px-3 py-1 text-sm">
            Close
          </button>
        </div>

        <a href={telHref(conversion.displayPhone)} className="mt-4 flex items-center justify-between rounded-xl border border-white/10 bg-[#050507] px-3 py-3">
          <span className="text-xs uppercase tracking-[0.16em] text-white/55">Call the desk</span>
          <span className="font-semibold text-[var(--primaryAccent)]">{conversion.displayPhone}</span>
        </a>

        {status === "sent" ? (
          <div className="mt-5 rounded-xl border border-[var(--primaryAccent)]/40 bg-[#050507] p-4">
            <p className="text-lg font-semibold">You&apos;re on the board.</p>
            <p className="mt-1 text-sm text-white/70">
              {config.businessName} is reviewing your {timeWindow || "request"}. Call {conversion.displayPhone} if this
              is urgent.
            </p>
            {depositUrl ? (
              <a
                href={depositUrl}
                className="mt-3 block w-full rounded-full border border-[var(--primaryAccent)] px-4 py-3 text-center text-sm font-semibold text-[var(--primaryAccent)]"
              >
                Optional: deposit hold to jump the line
              </a>
            ) : null}
            <button type="button" onClick={onClose} className="mt-4 w-full rounded-full bg-[var(--primaryAccent)] px-4 py-3 font-semibold text-[#050507]">
              Done
            </button>
          </div>
        ) : useSpeedFunnel ? (
          step === 1 ? (
            <form className="mt-5 space-y-3" onSubmit={onSubmitStep1}>
              {teamEmployees.length > 0 ? (
                <fieldset className="text-sm">
                  <legend className="mb-2 text-white/70">Preferred pro (optional)</legend>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setBookEmployeeId(null)}
                      className={`rounded-full border px-3 py-1 text-xs ${
                        !bookEmployeeId ? "border-[var(--primaryAccent)] text-[var(--primaryAccent)]" : "border-white/15 text-white/50"
                      }`}
                    >
                      Anyone
                    </button>
                    {teamEmployees.map((emp) => (
                      <button
                        key={emp.id}
                        type="button"
                        onClick={() => setBookEmployeeId(emp.id)}
                        className={`rounded-full border px-3 py-1 text-xs ${
                          bookEmployeeId === emp.id
                            ? "border-[var(--primaryAccent)] text-[var(--primaryAccent)]"
                            : "border-white/15 text-white/50"
                        }`}
                      >
                        {emp.displayName}
                      </button>
                    ))}
                  </div>
                </fieldset>
              ) : null}
              <label className="block text-sm">
                <span className="mb-1 block text-white/70">What do you need?</span>
                <textarea
                  required
                  value={issue}
                  rows={3}
                  onChange={(event) => setIssue(event.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#050507] px-3 py-3 outline-none focus:border-[var(--primaryAccent)]"
                  placeholder="Leak under sink, no heat, breaker keeps tripping…"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-white/70">Mobile</span>
                <input
                  required
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  autoComplete="tel"
                  inputMode="tel"
                  type="tel"
                  className="w-full rounded-xl border border-white/10 bg-[#050507] px-3 py-3 outline-none focus:border-[var(--primaryAccent)]"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-white/70">ZIP or city</span>
                <input
                  required
                  value={zipOrCity}
                  onChange={(event) => setZipOrCity(event.target.value)}
                  autoComplete="postal-code"
                  className="w-full rounded-xl border border-white/10 bg-[#050507] px-3 py-3 outline-none focus:border-[var(--primaryAccent)]"
                />
              </label>
              {status === "error" ? (
                <p role="alert" className="rounded-xl border border-[var(--secondaryAccent)]/50 bg-[#050507] px-3 py-2 text-sm text-[var(--secondaryAccent)]">
                  {error}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={status === "sending"}
                className="w-full rounded-full bg-[var(--primaryAccent)] px-4 py-3 font-semibold text-[#050507] disabled:opacity-60"
              >
                {status === "sending" ? "Saving…" : "Continue — save my spot"}
              </button>
            </form>
          ) : (
            <form className="mt-5 space-y-3" onSubmit={onSubmitStep2}>
              <fieldset className="text-sm">
                <legend className="mb-2 text-white/70">Pick a window</legend>
                <div className="grid gap-2">
                  {JOB_LEAD_TIME_WINDOWS.map((option) => (
                    <label
                      key={option}
                      className="flex cursor-pointer items-center justify-between rounded-xl border px-3 py-3"
                      style={{
                        borderColor: timeWindow === option ? "var(--primaryAccent)" : "rgba(255,255,255,0.1)",
                        background: timeWindow === option ? "color-mix(in srgb, var(--primaryAccent) 12%, #050507)" : "#050507",
                      }}
                    >
                      <span>{option}</span>
                      <input
                        type="radio"
                        name="timeWindow"
                        checked={timeWindow === option}
                        onChange={() => setTimeWindow(option)}
                      />
                    </label>
                  ))}
                </div>
              </fieldset>
              <div>
                <input
                  ref={photoRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(event) => void onPhotoPick(event.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  onClick={() => photoRef.current?.click()}
                  className="w-full rounded-xl border border-dashed border-white/20 px-3 py-3 text-sm text-white/80"
                >
                  {triageRef ? "Photo attached for estimate" : "Snap a photo for instant estimate (optional)"}
                </button>
              </div>
              <SmsConsentField checked={smsConsent} onChange={setSmsConsent} />
              {status === "error" ? (
                <p role="alert" className="rounded-xl border border-[var(--secondaryAccent)]/50 bg-[#050507] px-3 py-2 text-sm text-[var(--secondaryAccent)]">
                  {error}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={status === "sending"}
                className="w-full rounded-full bg-[var(--primaryAccent)] px-4 py-3 font-semibold text-[#050507] disabled:opacity-60"
              >
                {status === "sending" ? "Locking…" : "Lock this window"}
              </button>
            </form>
          )
        ) : (
          <form className="mt-5 space-y-3" onSubmit={onSubmitLegacy}>
            <label className="block text-sm">
              <span className="mb-1 block text-white/70">Name</span>
              <input
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                className="w-full rounded-xl border border-white/10 bg-[#050507] px-3 py-3 outline-none focus:border-[var(--primaryAccent)]"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-white/70">Phone</span>
              <input
                required
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                autoComplete="tel"
                inputMode="tel"
                className="w-full rounded-xl border border-white/10 bg-[#050507] px-3 py-3 outline-none focus:border-[var(--primaryAccent)]"
              />
            </label>
            {conversion.intakeQuestions.map((question) => (
              <QuestionField
                key={question.id}
                question={question}
                value={answers[question.id] ?? ""}
                onChange={(value) => setAnswers((current) => ({ ...current, [question.id]: value }))}
              />
            ))}
            <SmsConsentField checked={smsConsent} onChange={setSmsConsent} />
            {status === "error" ? (
              <p role="alert" className="rounded-xl border border-[var(--secondaryAccent)]/50 bg-[#050507] px-3 py-2 text-sm text-[var(--secondaryAccent)]">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={status === "sending"}
              className="w-full rounded-full bg-[var(--primaryAccent)] px-4 py-3 font-semibold text-[#050507] disabled:opacity-60"
            >
              {status === "sending" ? "Sending…" : urgency ? conversion.emergencyCtaLabel : conversion.primaryCtaLabel}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}

function QuestionField({
  question,
  value,
  onChange,
}: {
  question: IntakeQuestion;
  value: string;
  onChange: (value: string) => void;
}) {
  const choices = optionsFor(question);
  if (question.kind === "text" || choices.length === 0) {
    return (
      <label className="block text-sm">
        <span className="mb-1 block text-white/70">
          {question.label}
          {question.required ? " *" : ""}
        </span>
        <textarea
          required={question.required}
          value={value}
          rows={3}
          onChange={(event) => onChange(event.target.value)}
          className="w-full rounded-xl border border-white/10 bg-[#050507] px-3 py-3 outline-none focus:border-[var(--primaryAccent)]"
        />
      </label>
    );
  }

  return (
    <fieldset className="text-sm">
      <legend className="mb-1 text-white/70">
        {question.label}
        {question.required ? " *" : ""}
      </legend>
      <div className="grid grid-cols-1 gap-2">
        {choices.map((option) => {
          const selected = value === option;
          return (
            <label
              key={option}
              className="flex cursor-pointer items-center justify-between rounded-xl border px-3 py-3"
              style={{
                borderColor: selected ? "var(--primaryAccent)" : "rgba(255,255,255,0.1)",
                background: selected ? "color-mix(in srgb, var(--primaryAccent) 12%, #050507)" : "#050507",
              }}
            >
              <span>{option}</span>
              <input
                type="radio"
                name={question.id}
                required={question.required}
                checked={selected}
                onChange={() => onChange(option)}
              />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}