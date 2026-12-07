import assert from "node:assert/strict";
import test from "node:test";
import { isRenderableHeroUrl, resolveLeadHero } from "./lead-hero.ts";
import { sheetTileById } from "../../config/niche-sheets.ts";

const HOSTED = "https://example.supabase.co/storage/v1/object/public/media/leads-accurate-plumbing/studio/hero.jpg";

test("approved custom hero from /master wins", () => {
  const hero = resolveLeadHero({
    leadSlug: "accurate-plumbing",
    niche: "plumbing",
    visualMode: "custom_hero",
    visualStatus: "approved",
    heroImageUrl: HOSTED,
    heroVideoUrl: "https://example.supabase.co/storage/v1/object/public/media/x/loop.mp4",
  });
  assert.equal(hero.source, "custom");
  assert.equal(hero.stillUrl, HOSTED);
  assert.match(hero.videoUrl, /loop\.mp4$/);
});

test("unapproved, sample-loop or data: heroes fall back to a stable plumbing tile", () => {
  for (const input of [
    { visualMode: "custom_hero", visualStatus: "unverified", heroImageUrl: HOSTED },
    { visualMode: "sample_loop", visualStatus: "approved", heroImageUrl: HOSTED },
    { visualMode: "custom_hero", visualStatus: "approved", heroImageUrl: "data:image/png;base64,AAAA" },
    {},
  ]) {
    const hero = resolveLeadHero({ leadSlug: "accurate-plumbing", niche: "plumbing", ...input });
    assert.equal(hero.source, "sheet_tile");
    assert.ok(hero.tileId && sheetTileById(hero.tileId));
    assert.match(hero.stillUrl, /^\/media\/sheets\/plumbing\/plumbing2?_r\d_c\d\.webp$/);
  }
  const a = resolveLeadHero({ leadSlug: "accurate-plumbing" });
  const b = resolveLeadHero({ leadSlug: "accurate-plumbing" });
  assert.equal(a.tileId, b.tileId);
});

test("leads spread across all 48 plumbing collage tiles", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 2000; i++) seen.add(resolveLeadHero({ leadSlug: `lead-${i}`, niche: "plumbing" }).tileId ?? "");
  assert.equal(seen.size, 48);
});

test("renderable hero URLs", () => {
  assert.ok(isRenderableHeroUrl(HOSTED));
  assert.ok(isRenderableHeroUrl("/media/sheets/plumbing/plumbing_r0_c0.webp"));
  assert.ok(!isRenderableHeroUrl("data:image/png;base64,AAAA"));
  assert.ok(!isRenderableHeroUrl("http://insecure.example/x.jpg"));
  assert.ok(!isRenderableHeroUrl("/media/../.env"));
  assert.ok(!isRenderableHeroUrl("javascript:alert(1)"));
});
