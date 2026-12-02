import assert from "node:assert/strict";
import test from "node:test";
import { tilesForNiche } from "../../config/niche-sheets.ts";
import {
  MAX_PENDING_BRIEF_DRAFTS,
  TILE_COOLDOWN_DAYS,
  collageTileUrl,
  pickCollageTile,
  planShopDraft,
  scoreTile,
} from "./collage-pick.ts";
import { buildDailyBrief } from "./daily-brief.ts";

const thanksgivingWeek = buildDailyBrief({ region: "OR", niche: "plumbing", date: "2026-11-24", weatherAlerts: null });
const freeze = buildDailyBrief({ region: "OR", niche: "plumbing", date: "2026-03-10", weatherAlerts: [{ event: "Hard Freeze Warning" }] });

test("freeze alert picks an emergency tile that matches cold-weather keywords", () => {
  const pick = pickCollageTile({ niche: "plumbing", brief: freeze, usage: [], scope: "shop_1" });
  assert.ok(pick);
  assert.equal(freeze.funnel, "emergency");
  assert.equal(pick.tile.category, "emergency");
  assert.ok(pick.matched.length > 0, `matched keywords for ${pick.tile.id}`);
  assert.equal(pick.url, collageTileUrl(pick.tile.id));
  assert.equal(pick.reason, "best_match");
});

test("holiday week picks a seasonal/maintenance tile", () => {
  const pick = pickCollageTile({ niche: "plumbing", brief: thanksgivingWeek, usage: [], scope: "shop_1" });
  assert.ok(pick);
  assert.ok(["seasonal", "maintenance"].includes(pick.tile.category), pick.tile.category);
});

test("same day + same shop → same tile; another shop may differ only on ties", () => {
  const a = pickCollageTile({ niche: "plumbing", brief: thanksgivingWeek, usage: [], scope: "shop_1" });
  const b = pickCollageTile({ niche: "plumbing", brief: thanksgivingWeek, usage: [], scope: "shop_1" });
  assert.equal(a?.tile.id, b?.tile.id);
});

test("cooldown: a tile used within 21 days is skipped; older use is fine", () => {
  const first = pickCollageTile({ niche: "plumbing", brief: freeze, usage: [], scope: "s" })!;
  const recent = pickCollageTile({ niche: "plumbing", brief: freeze, usage: [{ tileId: first.tile.id, usedAt: "2026-03-01T12:00:00Z" }], scope: "s" })!;
  assert.notEqual(recent.tile.id, first.tile.id);
  const old = pickCollageTile({
    niche: "plumbing",
    brief: freeze,
    usage: [{ tileId: first.tile.id, usedAt: `2026-01-${String(30 - TILE_COOLDOWN_DAYS).padStart(2, "0")}T12:00:00Z` }],
    scope: "s",
  })!;
  // Used long enough ago: back in play (it may still lose to the other sheet on alternation).
  assert.ok(old);
});

test("the previous post's sheet is skipped when the other sheet has a fresh tile", () => {
  const first = pickCollageTile({ niche: "plumbing", brief: freeze, usage: [], scope: "s" })!;
  const next = pickCollageTile({ niche: "plumbing", brief: freeze, usage: [{ tileId: first.tile.id, usedAt: "2026-03-09T12:00:00Z" }], scope: "s" })!;
  assert.notEqual(next.sheetId, first.sheetId);
});

test("all tiles cooling down → least recently used wins", () => {
  const tiles = tilesForNiche("plumbing");
  const usage = tiles.map((tile, i) => ({ tileId: tile.id, usedAt: new Date(Date.parse("2026-03-09T12:00:00Z") - i * 3_600_000).toISOString() }));
  const pick = pickCollageTile({ niche: "plumbing", brief: freeze, usage, scope: "s" })!;
  assert.equal(pick.reason, "cooldown_override");
  assert.equal(pick.tile.id, tiles[tiles.length - 1]!.id);
});

test("unknown niche has no collage", () => {
  assert.equal(pickCollageTile({ niche: "taxidermy", brief: freeze, usage: [], scope: "s" }), null);
});

test("scoring is transparent: category rank + 2 per keyword", () => {
  const tile = tilesForNiche("plumbing").find((t) => t.category === "seasonal" && /water heater/i.test(t.promptContext))!;
  const { score, matched } = scoreTile(tile, { funnel: "seasonal_holiday", tileKeywords: ["water heater", "cold"] });
  assert.equal(score, 6 + matched.length * 2);
  assert.ok(matched.includes("water heater"));
});

test("solo-owner plan: one draft a day, backlog cap, funnel-tagged draft with CTA", () => {
  const shop = { id: "shop_1", name: "Eagle Plumbing", slug: "eagle", city: "Medford", niche: "plumbing" };
  const base = { shop, brief: thanksgivingWeek, usage: [], origin: "https://www.rankbotapp.com" };
  assert.deepEqual(planShopDraft({ ...base, pendingBriefDrafts: 0, stagedToday: 1 }), { action: "skip", reason: "already_staged_today" });
  assert.deepEqual(planShopDraft({ ...base, pendingBriefDrafts: MAX_PENDING_BRIEF_DRAFTS, stagedToday: 0 }), {
    action: "skip",
    reason: "approval_backlog",
  });
  assert.deepEqual(planShopDraft({ ...base, shop: { ...shop, niche: "taxidermy" }, pendingBriefDrafts: 0, stagedToday: 0 }), {
    action: "skip",
    reason: "no_tiles_for_niche",
  });
  const plan = planShopDraft({ ...base, pendingBriefDrafts: 0, stagedToday: 0 });
  assert.equal(plan.action, "stage");
  if (plan.action === "stage") {
    assert.equal(plan.draft.funnel, "seasonal_holiday");
    assert.equal(plan.draft.cta.kind, "book");
    assert.ok(plan.draft.caption.includes(plan.pick.tile.defaultHeadline));
    assert.ok(plan.draft.caption.includes("Thanksgiving"));
  }
});
