/**
 * Pick today's 4x4 collage tile from the daily brief. Pure: no fs, no DB.
 *
 * Score = funnel category fit (best category 6, next 4, then 2) + 2 per brief keyword
 * found in the tile's prompt/headline. Tiles used within `cooldownDays` are excluded;
 * the previous post's sheet is skipped when another sheet has a candidate. Ties break
 * on a stable hash of (date, scope, tile) so the same day always gives the same pick.
 * If every tile is cooling down, the least-recently-used tile wins (`cooldown_override`).
 */

import { sheetTileById, sheetsForNiche, tilesForNiche, type SheetTile } from "../../config/niche-sheets.ts";
import { FUNNEL_TILE_CATEGORIES, buildBriefDraft, stableHash, type BriefDraft, type DailyBrief } from "./daily-brief.ts";

/* Solo-owner defaults: one brief draft a day, never more than a week waiting. */
export const BRIEF_DRAFTS_PER_DAY = 1;
export const MAX_PENDING_BRIEF_DRAFTS = 7;

export type ShopDraftPlan =
  | { action: "skip"; reason: "already_staged_today" | "approval_backlog" | "no_tiles_for_niche" }
  | { action: "stage"; draft: BriefDraft; pick: CollagePick };

/** Decide what (if anything) to stage for one shop today. Pure. */
export function planShopDraft(input: {
  shop: { id: string; name: string; slug: string; city?: string; niche: string };
  brief: DailyBrief;
  usage: readonly TileUsage[];
  pendingBriefDrafts: number;
  stagedToday: number;
  origin: string;
}): ShopDraftPlan {
  if (input.stagedToday >= BRIEF_DRAFTS_PER_DAY) return { action: "skip", reason: "already_staged_today" };
  if (input.pendingBriefDrafts >= MAX_PENDING_BRIEF_DRAFTS) return { action: "skip", reason: "approval_backlog" };
  const pick = pickCollageTile({ niche: input.shop.niche, brief: input.brief, usage: input.usage, scope: input.shop.id });
  if (!pick) return { action: "skip", reason: "no_tiles_for_niche" };
  const draft = buildBriefDraft({
    brief: input.brief,
    shopName: input.shop.name,
    city: input.shop.city,
    slug: input.shop.slug,
    origin: input.origin,
    tileHeadline: pick.tile.defaultHeadline,
  });
  return { action: "stage", draft, pick };
}

export const TILE_COOLDOWN_DAYS = 21;

export type TileUsage = { tileId: string; usedAt: string };

export type CollagePick = {
  tile: SheetTile;
  sheetId: string;
  /** Programmatic crop endpoint (sliced on demand from the sheet). */
  url: string;
  score: number;
  matched: string[];
  reason: "best_match" | "cooldown_override";
};

export function collageTileUrl(tileId: string): string {
  return `/api/collage/tile/${encodeURIComponent(tileId)}`;
}

export function scoreTile(tile: SheetTile, brief: Pick<DailyBrief, "funnel" | "tileKeywords">): { score: number; matched: string[] } {
  const cats = FUNNEL_TILE_CATEGORIES[brief.funnel];
  const rank = cats.indexOf(tile.category);
  let score = rank === 0 ? 6 : rank === 1 ? 4 : rank >= 2 ? 2 : 0;
  const text = `${tile.promptContext} ${tile.defaultHeadline}`.toLowerCase();
  const matched = brief.tileKeywords.filter((word) => text.includes(word.toLowerCase()));
  score += matched.length * 2;
  return { score, matched };
}

export function pickCollageTile(input: {
  niche: string;
  brief: Pick<DailyBrief, "funnel" | "tileKeywords" | "key">;
  /** Usage for this shop/scope, any order. */
  usage: readonly TileUsage[];
  scope: string;
  cooldownDays?: number;
}): CollagePick | null {
  const tiles = tilesForNiche(input.niche);
  const sheets = sheetsForNiche(input.niche);
  if (!tiles.length) return null;
  const cooldownMs = (input.cooldownDays ?? TILE_COOLDOWN_DAYS) * 86_400_000;
  const today = Date.parse(`${input.brief.key.date}T12:00:00Z`);

  const lastUsed = new Map<string, number>();
  for (const row of input.usage) {
    const t = Date.parse(row.usedAt);
    if (!Number.isFinite(t) || !sheetTileById(row.tileId)) continue;
    lastUsed.set(row.tileId, Math.max(lastUsed.get(row.tileId) ?? 0, t));
  }
  const newest = [...lastUsed.entries()].sort((a, b) => b[1] - a[1])[0];
  const lastSheet = newest ? sheetTileById(newest[0])?.tile.sheetId : undefined;

  const scored = tiles.map((tile) => {
    const { score, matched } = scoreTile(tile, input.brief);
    const tie = stableHash(`${input.brief.key.date}|${input.scope}|${tile.id}`);
    return { tile, score, matched, tie };
  });
  const byScore = (a: (typeof scored)[number], b: (typeof scored)[number]) => b.score - a.score || a.tie - b.tie;

  const fresh = scored.filter((row) => {
    const used = lastUsed.get(row.tile.id);
    return used === undefined || today - used >= cooldownMs;
  });
  let pool = fresh;
  if (sheets.length > 1 && lastSheet) {
    const otherSheet = fresh.filter((row) => row.tile.sheetId !== lastSheet);
    if (otherSheet.length) pool = otherSheet;
  }
  if (pool.length) {
    const best = [...pool].sort(byScore)[0]!;
    return {
      tile: best.tile,
      sheetId: best.tile.sheetId,
      url: collageTileUrl(best.tile.id),
      score: best.score,
      matched: best.matched,
      reason: "best_match",
    };
  }
  // Everything is cooling down: least recently used, then best score.
  const oldest = [...scored].sort((a, b) => (lastUsed.get(a.tile.id) ?? 0) - (lastUsed.get(b.tile.id) ?? 0) || byScore(a, b))[0]!;
  return {
    tile: oldest.tile,
    sheetId: oldest.tile.sheetId,
    url: collageTileUrl(oldest.tile.id),
    score: oldest.score,
    matched: oldest.matched,
    reason: "cooldown_override",
  };
}
