/**
 * Autopilot still selection from niche grid sheets + strict channel permission gate.
 * Pure module: no DB, no network. Server wiring lives in autopilot-publish.server.ts.
 */

import {
  sheetTileById,
  sheetTileUrl,
  sheetsForNiche,
  tilesForNiche,
  type SheetTile,
} from "../../config/niche-sheets.ts";
import { tileMatchesTravelDate, tileSeasonProfile, type TravelDateContext } from "./collage-season-lock.ts";
import { assetPublishKey, pickUnusedAssetUrl } from "./autopilot-caption.ts";
import { rankOwnerProofPhotos, type ProofScheduleItem } from "./proof-schedule.ts";
import {
  buildTenantPublishBundle,
  createSimulationSocialAdapter,
  runPublishPlan,
  SOCIAL_PUBLISH_TARGETS,
  type SocialPublishReceipt,
  type SocialPublishTarget,
  type TenantPublishBundle,
} from "./autopilot-publish.ts";

/* ------------------------------------------------------------------ */
/* Tile rotation                                                       */
/* ------------------------------------------------------------------ */

export type TilePick = { tile: SheetTile; url: string; reason: "unused" | "least_recent" };

/**
 * Pick the next sheet tile for a tenant.
 * - `recentTileIds` is most-recent-first.
 * - Never-recently-used tiles win; once every tile is used, the least-recently-used tile wins.
 * - With several sheets, the previous post's sheet is skipped when another sheet has a candidate,
 *   so neither sheet repeats back-to-back.
 */
export function selectSheetTile(input: {
  niche: string | null | undefined;
  recentTileIds?: readonly string[];
  daySeed?: number;
  /** Prefer tiles from this sheet when AreaStatusBrief routes mild weeks to plumbing3, etc. */
  preferredSheetId?: string;
  /** When set, only tiles in this collage category are eligible. */
  collageCategory?: SheetTile["category"];
  /** Hard block list (e.g. tiles used in the last 21 days). */
  excludeTileIds?: readonly string[];
  /** When set, drop tiles that fight the post date season/holiday window. */
  seasonTravel?: TravelDateContext;
}): TilePick | null {
  const sheets = sheetsForNiche(input.niche);
  let tiles = tilesForNiche(input.niche);
  if (!tiles.length || !sheets[0]) return null;
  const blocked = new Set((input.excludeTileIds ?? []).filter(Boolean));
  if (blocked.size) tiles = tiles.filter((tile) => !blocked.has(tile.id));
  if (input.collageCategory) tiles = tiles.filter((tile) => tile.category === input.collageCategory);
  if (input.seasonTravel) {
    tiles = tiles.filter((tile) => tileMatchesTravelDate(tileSeasonProfile(tile), input.seasonTravel!).ok);
  }
  if (!tiles.length) return null;
  const niche = sheets[0].niche;
  const recent = (input.recentTileIds ?? []).filter((id) => Boolean(sheetTileById(id)) && !blocked.has(id));
  const age = new Map<string, number>();
  recent.forEach((id, index) => {
    if (!age.has(id)) age.set(id, index);
  });
  const lastSheet = recent[0] ? sheetTileById(recent[0])?.tile.sheetId : undefined;
  const avoidSheet = (pool: SheetTile[]) => {
    if (sheets.length < 2 || !lastSheet) return pool;
    const other = pool.filter((tile) => tile.sheetId !== lastSheet);
    return other.length ? other : pool;
  };
  const preferSheet = (pool: SheetTile[]) => {
    const key = (input.preferredSheetId ?? "").trim();
    if (!key) return pool;
    const narrowed = pool.filter((tile) => tile.sheetId === key);
    return narrowed.length ? narrowed : pool;
  };

  const unused = avoidSheet(preferSheet(tiles.filter((tile) => !age.has(tile.id))));
  if (unused.length) {
    const seed = Math.abs(Math.floor(input.daySeed ?? 0));
    const tile = unused[seed % unused.length]!;
    return { tile, url: sheetTileUrl(tile, niche), reason: "unused" };
  }
  const oldestFirst = avoidSheet(preferSheet([...tiles])).sort((a, b) => (age.get(b.id) ?? 0) - (age.get(a.id) ?? 0));
  const tile = oldestFirst[0]!;
  return { tile, url: sheetTileUrl(tile, niche), reason: "least_recent" };
}

export type StillPick =
  | { source: "owner"; url: string; tile?: undefined }
  | { source: "sheet_tile"; url: string; tile: SheetTile; reason: TilePick["reason"] }
  | { source: "none"; url: ""; tile?: undefined };

/** Owner-uploaded / proof-of-work photos first, then the niche grid tiles. */
export function selectAutopilotStill(input: {
  shopId: string;
  niche: string | null | undefined;
  ownerPhotos: readonly string[];
  usedKeys: ReadonlySet<string>;
  recentTileIds?: readonly string[];
  daySeed?: number;
  preferredSheetId?: string;
  collageCategory?: SheetTile["category"];
  /** Skip owner photos — force a sheet tile (seasonal lock / collage QA). */
  sheetTilesOnly?: boolean;
  forcedTileId?: string;
  /** When set, today/tomorrow + 24–48h unused proofs win before the raw owner list. */
  proofItems?: readonly ProofScheduleItem[];
  targetDay?: string;
  now?: number;
}): StillPick {
  if (input.forcedTileId) {
    const found = sheetTileById(input.forcedTileId);
    if (found) {
      return {
        source: "sheet_tile",
        url: sheetTileUrl(found.tile, input.niche ?? found.sheet.niche),
        tile: found.tile,
        reason: "unused",
      };
    }
  }
  const ranked =
    input.proofItems && input.targetDay
      ? rankOwnerProofPhotos(input.proofItems, input.targetDay, input.now)
      : [];
  const owned = [...ranked, ...input.ownerPhotos].filter((url) => url && !isSheetTileUrl(url));
  const owner = input.sheetTilesOnly ? null : pickUnusedAssetUrl(owned, input.usedKeys as Set<string>, input.shopId);
  if (owner) return { source: "owner", url: owner };
  const pick = selectSheetTile({
    niche: input.niche,
    recentTileIds: input.recentTileIds,
    daySeed: input.daySeed,
    preferredSheetId: input.preferredSheetId,
    collageCategory: input.collageCategory,
  });
  if (pick) return { source: "sheet_tile", url: pick.url, tile: pick.tile, reason: pick.reason };
  return { source: "none", url: "" };
}

export function isSheetTileUrl(url: string | null | undefined): boolean {
  return /^\/media\/sheets\/[a-z0-9-]+\/[a-z0-9_]+\.webp$/i.test((url ?? "").split("?")[0] ?? "");
}

/** Tile ids from published still URLs (most-recent-first in, most-recent-first out). */
/** Emergency / proof hooks in captions should not pair with unrelated sheet tiles. */
export function inferCollageCategoryFromCaption(caption: string): SheetTile["category"] | undefined {
  const text = caption.toLowerCase();
  if (/slab leak|burst pipe|frozen|freeze|storm|emergency|after-hours|after hours|midnight/.test(text)) {
    return "emergency";
  }
  if (/tankless|install|permit|inspection|before.and.after|reroute/.test(text)) {
    return "before_after";
  }
  if (/booking race|competitor|reviews|trust|social proof/.test(text)) {
    return "social_proof";
  }
  if (/maintenance|filter|drain cleaning|checkup/.test(text)) {
    return "maintenance";
  }
  return undefined;
}

export function recentTileIdsFromUrls(urls: readonly string[]): string[] {
  const out: string[] = [];
  for (const url of urls) {
    const match = /\/([a-z0-9_]+)\.webp$/i.exec((url ?? "").split("?")[0] ?? "");
    if (match && sheetTileById(match[1]!)) out.push(match[1]!);
  }
  return out;
}

export function usedKeyForTile(shopId: string, tile: SheetTile, niche: string): string {
  return assetPublishKey(shopId, sheetTileUrl(tile, niche));
}

/* ------------------------------------------------------------------ */
/* Permission gate                                                     */
/* ------------------------------------------------------------------ */

export type ChannelCredential = {
  status: "active" | "needs_reauth" | "revoked" | string;
  hasAccessToken: boolean;
  hasRefreshToken: boolean;
  expiresAt: string | Date | null;
};

export type ChannelPermission = {
  target: SocialPublishTarget;
  owner_granted?: unknown;
  autopilot_enabled?: unknown;
  /** Required for social networks; ignored for web_storefront. */
  credential?: ChannelCredential | null;
};

export type ChannelBlockReason =
  | "no_permission_record"
  | "owner_not_granted"
  | "autopilot_disabled"
  | "credentials_missing"
  | "credentials_expired";

export type ChannelGate = {
  allowed: SocialPublishTarget[];
  blocked: { target: SocialPublishTarget; reason: ChannelBlockReason }[];
};

function credentialProblem(credential: ChannelCredential | null | undefined, now: number): ChannelBlockReason | null {
  if (!credential || !credential.hasAccessToken) return "credentials_missing";
  if (credential.status !== "active") return "credentials_expired";
  if (credential.expiresAt) {
    const when =
      credential.expiresAt instanceof Date ? credential.expiresAt.getTime() : Date.parse(String(credential.expiresAt));
    if (!Number.isFinite(when)) return "credentials_expired";
    if (when <= now && !credential.hasRefreshToken) return "credentials_expired";
  }
  return null;
}

/**
 * Strict: a channel is allowed only when `owner_granted === true`, `autopilot_enabled === true`,
 * and (for social networks) a live, unexpired credential exists. Anything else is blocked.
 */
export function gateAutopilotChannels(
  targets: readonly SocialPublishTarget[],
  permissions: readonly ChannelPermission[],
  now = Date.now(),
): ChannelGate {
  const gate: ChannelGate = { allowed: [], blocked: [] };
  for (const target of targets) {
    const perm = permissions.find((row) => row.target === target);
    let reason: ChannelBlockReason | null = null;
    if (!perm) reason = "no_permission_record";
    else if (perm.owner_granted !== true) reason = "owner_not_granted";
    else if (perm.autopilot_enabled !== true) reason = "autopilot_disabled";
    else if (target !== "web_storefront") reason = credentialProblem(perm.credential, now);
    if (reason) gate.blocked.push({ target, reason });
    else gate.allowed.push(target);
  }
  return gate;
}

type PermissionFlags = { owner_granted?: unknown; autopilot_enabled?: unknown };

function flagsFrom(value: unknown): PermissionFlags {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as PermissionFlags) : {};
}

/** Web presence permission lives on the shop profile: `trade_profile.autopilotPermissions.web_storefront`. */
export function webPermissionFromProfile(profile: Record<string, unknown>): ChannelPermission | null {
  const bag = flagsFrom(profile.autopilotPermissions) as Record<string, unknown>;
  if (!("web_storefront" in bag)) return null;
  const flags = flagsFrom(bag.web_storefront);
  return { target: "web_storefront", owner_granted: flags.owner_granted, autopilot_enabled: flags.autopilot_enabled };
}

export type SocialAccountLike = {
  platform: string;
  status: string;
  access_token: string;
  refresh_token: string;
  token_expires_at: string | Date | null;
  meta?: unknown;
};

/** Social permission lives on `shop_social_accounts.meta` ({ owner_granted, autopilot_enabled }). */
export function socialPermissionsFromAccounts(accounts: readonly SocialAccountLike[]): ChannelPermission[] {
  return accounts.map((row) => {
    let meta: unknown = row.meta;
    if (typeof meta === "string") {
      try {
        meta = JSON.parse(meta);
      } catch {
        meta = {};
      }
    }
    const flags = flagsFrom(meta);
    const target: SocialPublishTarget = row.platform === "gbp" ? "google_business" : (row.platform as SocialPublishTarget);
    return {
      target,
      owner_granted: flags.owner_granted,
      autopilot_enabled: flags.autopilot_enabled,
      credential: {
        status: row.status,
        hasAccessToken: Boolean((row.access_token ?? "").trim()),
        hasRefreshToken: Boolean((row.refresh_token ?? "").trim()),
        expiresAt: row.token_expires_at,
      },
    };
  });
}

/* ------------------------------------------------------------------ */
/* Dry-run preview                                                     */
/* ------------------------------------------------------------------ */

export type SheetDryRunTenant = {
  shopId: string;
  slug: string;
  shopName: string;
  niche: string;
  city: string;
  proofAtom?: string;
  ownerPhotos?: string[];
  recentTileIds?: string[];
  usedKeys?: Set<string>;
  permissions: ChannelPermission[];
};

export type SheetDryRunPreview = {
  mode: "simulation";
  outreachUrl: string;
  still: StillPick;
  caption: string;
  captionSource: "shop_proof" | "tile_headline" | "none";
  gate: ChannelGate;
  /** null when every channel is blocked (nothing generated). */
  bundle: TenantPublishBundle | null;
  receipts: SocialPublishReceipt[];
};

/** Builds the post a tenant would get and runs it through the simulation adapter only. */
export type SheetDryRunOptions = {
  now?: Date;
  daySeed?: number;
  preferredSheetId?: string;
  collageCategory?: SheetTile["category"];
  forcedTileId?: string;
  sheetTilesOnly?: boolean;
};

export async function buildSheetDryRunPreview(
  tenant: SheetDryRunTenant,
  opts: SheetDryRunOptions = {},
): Promise<SheetDryRunPreview> {
  const now = opts.now ?? new Date();
  const gate = gateAutopilotChannels(SOCIAL_PUBLISH_TARGETS, tenant.permissions, now.getTime());
  const outreachUrl = `/t/${encodeURIComponent(tenant.slug)}?niche=${encodeURIComponent(tenant.niche)}`;
  if (!gate.allowed.length) {
    // Mirrors the server path: no permission -> nothing is generated.
    return { mode: "simulation", outreachUrl, still: { source: "none", url: "" }, caption: "", captionSource: "none", gate, bundle: null, receipts: [] };
  }
  const still = selectAutopilotStill({
    shopId: tenant.shopId,
    niche: tenant.niche,
    ownerPhotos: tenant.ownerPhotos ?? [],
    usedKeys: tenant.usedKeys ?? new Set(),
    recentTileIds: tenant.recentTileIds,
    daySeed: opts.daySeed,
    preferredSheetId: opts.preferredSheetId,
    collageCategory: opts.collageCategory,
    forcedTileId: opts.forcedTileId,
    sheetTilesOnly: opts.sheetTilesOnly ?? Boolean(opts.collageCategory ?? opts.forcedTileId),
  });
  const shopProof = (tenant.proofAtom ?? "").trim();
  const proofAtom = shopProof || still.tile?.defaultHeadline || "";
  const bundle = buildTenantPublishBundle({
    shopId: tenant.shopId,
    slug: tenant.slug,
    shopName: tenant.shopName,
    niche: tenant.niche,
    city: tenant.city,
    stillUrl: still.url,
    proofAtom,
    targets: gate.allowed,
    now,
  });
  const plan = await runPublishPlan({
    bundle,
    adapter: createSimulationSocialAdapter(),
    branding: { shopName: tenant.shopName },
    now,
  });
  return {
    mode: "simulation",
    outreachUrl,
    still,
    caption: bundle.copy.caption,
    captionSource: !bundle.copy.caption ? "none" : shopProof ? "shop_proof" : "tile_headline",
    gate,
    bundle,
    receipts: plan.receipts,
  };
}
