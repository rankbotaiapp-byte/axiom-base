import "server-only";

import { getSql } from "@/lib/db";
import { SOCIAL_PUBLISH_TARGETS, type SocialPublishTarget } from "./autopilot-publish.ts";
import {
  gateAutopilotChannels,
  socialPermissionsFromAccounts,
  webPermissionFromProfile,
  type ChannelPermission,
} from "./sheet-tiles.ts";

function publishTargetForChannel(channel: string): SocialPublishTarget | null {
  const key = channel.toLowerCase().trim();
  if (key === "gbp") return "google_business";
  if (key === "web" || key === "web_storefront") return "web_storefront";
  if (key === "facebook" || key === "instagram") return key;
  return null;
}

function parseProfile(raw: string | null): Record<string, unknown> {
  try {
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    /* ignore */
  }
  return {};
}

function parsePostChannels(raw: string | null | undefined): string[] {
  try {
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return ["facebook", "instagram", "gbp"];
    return parsed.map((row) => String(row).toLowerCase()).filter(Boolean);
  } catch {
    return ["facebook", "instagram", "gbp"];
  }
}

export type OwnerProofQueuePost = {
  id: string;
  caption: string;
  status: string;
  stillUrl: string | null;
  createdAt: string;
  channels: string[];
  channelReady: string[];
  channelBlocked: string[];
};

export type OwnerProofChannelDesk = {
  allowed: string[];
  blocked: Array<{ target: string; reason: string }>;
  posts: OwnerProofQueuePost[];
};

export async function loadOwnerProofChannelDesk(
  shopId: string,
  tradeProfile: string | null,
): Promise<OwnerProofChannelDesk> {
  const sql = await getSql();
  const { loadShopSocialAccounts } = await import("./social-publish.server");
  const accounts = await loadShopSocialAccounts(shopId).catch(() => []);
  const profile = parseProfile(tradeProfile);
  const permissions: ChannelPermission[] = [
    ...[webPermissionFromProfile(profile)].filter((row): row is ChannelPermission => Boolean(row)),
    ...socialPermissionsFromAccounts(accounts),
  ];
  const gate = gateAutopilotChannels(SOCIAL_PUBLISH_TARGETS, permissions);
  const rows = await sql<{
    id: string;
    caption: string;
    status: string;
    asset_id: string | null;
    channels: string | null;
    created_at: string;
  }>`
    select id, caption, status, asset_id, channels::text as channels, created_at::text
    from shop_social_posts
    where shop_id = ${shopId} and status in ('pending_approval', 'approved', 'queued', 'simulated')
    order by created_at desc
    limit 24
  `.catch(() => []);

  const posts: OwnerProofQueuePost[] = rows.map((row) => {
    const channels = parsePostChannels(row.channels);
    const channelReady: string[] = [];
    const channelBlocked: string[] = [];
    for (const channel of channels) {
      const target = publishTargetForChannel(channel);
      if (target && gate.allowed.includes(target)) channelReady.push(channel);
      else channelBlocked.push(channel);
    }
    return {
      id: row.id,
      caption: row.caption,
      status: row.status,
      stillUrl: row.asset_id,
      createdAt: row.created_at,
      channels,
      channelReady,
      channelBlocked,
    };
  });

  return { allowed: gate.allowed, blocked: gate.blocked, posts };
}