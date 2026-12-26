import { describe, expect, it } from "vitest";
import { composeProofCaption } from "@/lib/axiom/autopilot-caption";
import {
  composeBrandedStock,
  composeSocialPublishJob,
  curatedStockImage,
  daySeedFromDate,
  emergencySearchPhrase,
  pickTradeKeyword,
  tradeHashtags,
  tradeKeywordsForNiche,
} from "@/lib/axiom/autopilot-content";
import { mapNoaaFeaturesToSignals, parseNoaaAlertEvent } from "@/lib/axiom/demand-radar";

describe("content generation", () => {
  it("picks trade-specific stock keywords and a stable day seed", () => {
    const keys = tradeKeywordsForNiche("plumbing");
    expect(keys.some((k) => /plumb/i.test(k))).toBe(true);
    expect(pickTradeKeyword("hvac", 0)).toMatch(/hvac|air|furnace/i);
    expect(daySeedFromDate(new Date("2026-12-21T18:00:00.000Z"))).toBe(
      daySeedFromDate(new Date("2026-12-21T08:00:00.000Z")),
    );
  });

  it("stamps branded stock with shop, city, HUD cyan, and no purple/gold AI chrome", () => {
    const base = curatedStockImage("plumbing", 0);
    const composed = composeBrandedStock({
      base,
      shopName: "Miller Plumbing",
      city: "Medford",
      bookUrl: "https://rankbotapp.com/t/miller-plumbing",
      niche: "plumbing",
      accent: "#00f2fe",
      stampedAt: "2026-12-21T00:00:00.000Z",
    });
    expect(composed.caption).toMatch(/Miller Plumbing/);
    expect(composed.caption).toMatch(/Medford/);
    expect(composed.caption).toMatch(/24\/7 emergency plumber in Medford/i);
    expect(composed.overlay.accent.toUpperCase()).toBe("#00F2FE");
    expect(composed.posterSvg).toContain("#00F2FE");
    expect(composed.posterSvg).toContain("Miller Plumbing");
    expect(composed.posterSvg).not.toMatch(/#a855f7|#7c3aed|#ffd700/i);
    expect(composed.metadata.provider).toBeTruthy();
    expect(emergencySearchPhrase("plumbing", "Medford")).toBe("24/7 emergency plumber in Medford");
    expect(tradeHashtags({ niche: "plumbing", city: "Medford", shopName: "Miller Plumbing" })).toContain(
      "#EmergencyPlumber",
    );
  });

  it("builds Facebook / Instagram / GBP payloads from a proof caption", () => {
    const proof = composeProofCaption({
      shopName: "Miller Plumbing",
      city: "Medford",
      tradeLabel: "plumbing",
      proofAtom: "Camera-scoped a kitchen drain and pulled the clog the same afternoon",
      bookUrl: "https://rankbotapp.com/t/miller-plumbing",
    });
    expect(proof.ok).toBe(true);
    if (!proof.ok) return;
    const job = composeSocialPublishJob({
      caption: proof.caption,
      storefrontUrl: "https://rankbotapp.com/t/miller-plumbing",
      imageUrl: "https://cdn.example.com/proof.webp",
      pageId: "fb_page",
      igUserId: "ig_user",
      gbpAccountId: "gbp_acct",
      gbpLocationId: "gbp_loc",
    });
    expect(job.facebook.body.message).toContain("Miller Plumbing");
    expect(job.instagram.caption).toContain("kitchen drain");
    expect(job.gbp.body.summary).toBeTruthy();
  });

  it("maps freeze weather into plumbing/hvac demand signals", () => {
    expect(parseNoaaAlertEvent("Winter Storm Warning").niches).toEqual(["plumbing", "hvac"]);
    const signals = mapNoaaFeaturesToSignals(
      [
        {
          id: "nws_1",
          properties: {
            event: "Winter Storm Warning",
            headline: "Freeze overnight in 97501",
            geocode: { ZIP: ["97501"] },
          },
        },
      ],
      "97501",
      "plumbing",
    );
    expect(signals.some((row) => row.signalType === "weather")).toBe(true);
  });
});
