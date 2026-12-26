import "server-only";

import { getSql } from "@/lib/db";
import {
  composeProofCaption,
  buildProofCaptionContextLine,
  proofCaptionLocalTimeLabel,
  type ProofCaptionLocalContext,
} from "./autopilot-caption.ts";
import { generateProofCaption } from "./autopilot-caption.server.ts";

const TZ = "America/Los_Angeles";

async function shopCaptionContext(
  shopId: string,
): Promise<{ shopName: string; city: string; tradeLabel: string; localContext: ProofCaptionLocalContext }> {
  const sql = await getSql();
  const rows = await sql<{ name: string; slug: string; niche: string | null; address: string | null }>`
    select name, slug, niche, address from shops where id = ${shopId} limit 1
  `.catch(() => []);
  const row = rows[0];
  const shopName = String(row?.name ?? "Local trade shop").trim();
  const { shopCity } = await import("./avatar.ts");
  const city = shopCity(String(row?.address ?? "")).trim() || "your area";
  const tradeLabel = String(row?.niche ?? "plumbing").replace(/_/g, " ").trim() || "plumbing";
  const now = new Date();
  const localContext: ProofCaptionLocalContext = {
    localTimeLabel: proofCaptionLocalTimeLabel(now, TZ),
  };
  const slug = String(row?.slug ?? "").trim();
  if (slug) {
    try {
      const { buildAreaStatusBriefForShop } = await import("./area-intelligence.server.ts");
      const brief = await buildAreaStatusBriefForShop(slug);
      if (brief?.weather?.headline) localContext.weatherHeadline = brief.weather.headline.slice(0, 80);
      const holiday = brief?.holidays?.items?.[0]?.name;
      if (holiday) localContext.holidayName = holiday.slice(0, 40);
    } catch {
      /* NOAA / coords optional */
    }
  }
  return { shopName, city, tradeLabel, localContext };
}

/** Owner-upload note → social caption with optional weather/time/holiday (safe without XAI). */
export async function finalizeOwnerProofCaption(input: {
  shopId: string;
  userNote: string;
}): Promise<string> {
  const proofAtom = String(input.userNote ?? "").trim() || "On the job";
  const ctx = await shopCaptionContext(input.shopId);
  const contextLine = buildProofCaptionContextLine(ctx.localContext);
  const baseNote =
    contextLine && proofAtom.length < 120 ? `${proofAtom} — ${contextLine}` : proofAtom;
  const generated = await generateProofCaption(
    {
      shopName: ctx.shopName,
      city: ctx.city,
      tradeLabel: ctx.tradeLabel,
      proofAtom: baseNote,
      localContext: ctx.localContext,
    },
    [],
  );
  if (generated.ok) return generated.caption;
  const fallback = composeProofCaption({
    shopName: ctx.shopName,
    city: ctx.city,
    tradeLabel: ctx.tradeLabel,
    proofAtom: baseNote,
    localContext: ctx.localContext,
  });
  if (fallback.ok) return fallback.caption;
  return baseNote.slice(0, 280);
}