"use client";

import { useSearchParams } from "next/navigation";
import { OutreachIntroLayer } from "@/components/axiom/OutreachIntroLayer";
import { parseLandingLeadQuery } from "@/lib/axiom/landing-preview";

function decodeLeadName(raw: string): string {
  if (!raw) return "";
  try {
    return decodeURIComponent(raw.replace(/\+/g, " ")).trim();
  } catch {
    return raw.trim();
  }
}

/** Reads `greet` / `autoplay_intro` from the URL and mounts the personalized intro overlay. */
export function OutreachIntroFromQuery() {
  const params = useSearchParams();
  const autoplayIntro = params.get("autoplay_intro") === "1" || params.get("autoplay_intro") === "true";
  const greet = params.get("greet") === "1" || params.get("greet") === "true";
  if (!autoplayIntro && !greet) return null;

  const source: Record<string, unknown> = {};
  params.forEach((value, key) => {
    source[key] = value;
  });
  const { leadId } = parseLandingLeadQuery(source);
  const businessName = decodeLeadName(
    params.get("biz") || params.get("b") || params.get("business") || params.get("businessName") || "",
  );
  if (!leadId && !businessName) return null;

  return (
    <OutreachIntroLayer
      businessName={businessName}
      leadId={leadId || params.get("b") || ""}
      autoplayIntro={autoplayIntro || greet}
    />
  );
}