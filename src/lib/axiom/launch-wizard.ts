import { isCheckoutSessionId } from "./onboard-success.ts";

export const LAUNCH_WIZARD_STEPS = ["phone", "gbp", "social"] as const;
export type LaunchWizardStep = (typeof LAUNCH_WIZARD_STEPS)[number];

export function shopLaunchWizardHref(
  slug: string,
  opts?: { sessionId?: string; claimToken?: string; phone?: string; step?: LaunchWizardStep },
): string {
  const path = `/t/${encodeURIComponent(slug.trim())}/launch`;
  const qs = new URLSearchParams();
  const session = (opts?.sessionId ?? "").trim();
  if (isCheckoutSessionId(session)) qs.set("session_id", session);
  const token = (opts?.claimToken ?? "").trim();
  if (token) qs.set("claim", token);
  const phone = (opts?.phone ?? "").trim();
  if (phone) qs.set("phone", phone);
  if (opts?.step) qs.set("step", opts.step);
  const query = qs.toString();
  return query ? `${path}?${query}` : path;
}

export function onboardLaunchRedirectHref(sessionId: string): string {
  const id = sessionId.trim();
  return `/onboard/launch?session_id=${encodeURIComponent(id)}`;
}