import { beforeEach, describe, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import {
  applyOwnerMmsMenu,
  lastMmsIsFresh,
  OWNER_MMS_MENU,
  ownerMmsCaptionSeed,
  parseOwnerMmsKeyword,
  parseOwnerMmsMenuReply,
} from "@/lib/axiom/owner-mms";
import { mmsSenderMayUpdateProof } from "@/lib/axiom/mms-owner-gate";
import { addProofDays, parseProofScheduleDay, rankOwnerProofPhotos } from "@/lib/axiom/proof-schedule";
import { isOwnerProofAsset, masterProofImageUrl } from "@/lib/axiom/proof-asset-url";
import { selectAutopilotStill } from "@/lib/axiom/sheet-tiles";
import { assetPublishKey } from "@/lib/axiom/autopilot-caption";
import { buildZernioAdapterDryRunPayload, gateLiveSocialPublishMedia } from "@/lib/axiom/zernio-publish-adapter";
import { assertProofPhotoBytes, isHeicBytes } from "@/lib/axiom/proof-bytes";

vi.mock("@/lib/axiom/studio-fx/server", () => ({
  uploadStudioBytes: vi.fn(async () => "/media/studio/proof-test.webp"),
}));

import { POST as studioUpload } from "@/app/api/studio/upload/route";
import { uploadStudioBytes } from "@/lib/axiom/studio-fx/server";
import { GET as shopMediaGet } from "@/app/api/shop-media/[assetId]/route";
import { POST as adminMediaUpload } from "@/app/api/admin/media/upload/route";

const upload = vi.mocked(uploadStudioBytes);

describe("proof upload", () => {
  beforeEach(() => {
    upload.mockClear();
    upload.mockResolvedValue("/media/studio/proof-test.webp");
  });

  it("routes MMS keywords to proof / hero / before slots and queues Autopilot copy", () => {
    expect(parseOwnerMmsKeyword("PROOF drain")).toBe("proof");
    expect(parseOwnerMmsKeyword("camera scoped the main line")).toBe("proof");
    expect(parseOwnerMmsKeyword("HERO van wrap")).toBe("hero");
    expect(parseOwnerMmsKeyword("BEFORE kitchen")).toBe("before");
    expect(ownerMmsCaptionSeed("PROOF drain camera")).toBe("drain camera");
    expect(OWNER_MMS_MENU).toMatch(/queued for Autopilot/i);
    expect(parseOwnerMmsMenuReply("1")).toBe("hero");
    expect(parseOwnerMmsMenuReply("2")).toBe("before");
    expect(parseOwnerMmsMenuReply("3")).toBe("undo");
  });

  it("only lets the owner notify line place MMS proofs, not a random shop number", () => {
    expect(mmsSenderMayUpdateProof("+15415550148", ["5415550148"])).toBe(true);
    expect(mmsSenderMayUpdateProof("+15415550999", ["5415550148"])).toBe(false);
    const pointer = {
      url: "https://cdn.example.com/mms.webp",
      prevHeroUrl: "https://cdn.example.com/old.webp",
      portfolioId: "pf_1",
      slot: "proof" as const,
      uploadedAt: new Date().toISOString(),
    };
    expect(lastMmsIsFresh(pointer)).toBe(true);
    expect(applyOwnerMmsMenu(pointer, "hero").heroUrl).toBe(pointer.url);
    expect(applyOwnerMmsMenu(pointer, "undo").slot).toBe("removed");
  });

  it("rejects studio proof uploads without a file or over 12MB", async () => {
    const missing = await studioUpload(
      new Request("http://127.0.0.1/api/studio/upload", {
        method: "POST",
        body: new FormData(),
      }) as never,
    );
    expect(missing.status).toBe(400);

    const huge = new File([new Uint8Array(12 * 1024 * 1024 + 1)], "job.jpg", { type: "image/jpeg" });
    const form = new FormData();
    form.set("file", huge);
    form.set("slug", "miller-plumbing");
    const tooBig = await studioUpload(
      new Request("http://127.0.0.1/api/studio/upload", { method: "POST", body: form }) as never,
    );
    expect(tooBig.status).toBe(413);
    expect(upload).not.toHaveBeenCalled();
  });

  it("stores a jobsite still and returns a media URL", async () => {
    const file = new File([new Uint8Array([255, 216, 255, 224])], "jobsite.jpg", { type: "image/jpeg" });
    const form = new FormData();
    form.set("file", file);
    form.set("slug", "miller-plumbing");
    const res = await studioUpload(
      new Request("http://127.0.0.1/api/studio/upload", { method: "POST", body: form }) as never,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "/media/studio/proof-test.webp" });
    expect(upload).toHaveBeenCalledOnce();
    expect(upload.mock.calls[0]?.[0]).toBe("miller-plumbing");
  });

  it("accepts HEIC sniffing while keeping Graph JPEG gate on publish URLs", () => {
    const heicHeader = new Uint8Array([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0x00, 0x00, 0x00, 0x00,
    ]);
    expect(isHeicBytes(heicHeader)).toBe(true);
    expect(assertProofPhotoBytes(heicHeader)).toBe("heic");
    const prodOrigin = "https://www.rankbotapp.com";
    const webpGate = gateLiveSocialPublishMedia(prodOrigin, `${prodOrigin}/media/sheets/plumbing/x.webp`);
    const jpegGate = gateLiveSocialPublishMedia(prodOrigin, `${prodOrigin}/layout/miller/stamp.jpg`);
    expect(webpGate.ok).toBe(false);
    expect(jpegGate.ok).toBe(true);
  });

  it("exposes the App Router media upload and shop-media GET handlers", async () => {
    const missing = await adminMediaUpload(
      new Request("http://127.0.0.1/api/admin/media/upload", { method: "POST", body: new FormData() }),
    );
    expect(missing.status).toBe(404);

    const notFound = await shopMediaGet(new Request("http://127.0.0.1/api/shop-media/not-an-asset"));
    expect(notFound.status).toBe(404);
  });

  it("ranks unused today/tomorrow proofs ahead of 24-48h leftovers, then sheet tiles", () => {
    const today = "2026-12-21";
    const tomorrow = addProofDays(today, 1);
    expect(parseProofScheduleDay("tomorrow", today)).toBe(tomorrow);
    const now = Date.parse("2026-12-21T18:00:00.000Z");
    const todayUrl = "https://example.supabase.co/storage/v1/object/public/axiom-media/layout/miller/proof-today.webp";
    const tomorrowUrl = "https://example.supabase.co/storage/v1/object/public/axiom-media/layout/miller/proof-tomorrow.webp";
    const freshUrl = "https://example.supabase.co/storage/v1/object/public/axiom-media/layout/miller/proof-fresh.webp";
    const staleUrl = "https://example.supabase.co/storage/v1/object/public/axiom-media/layout/miller/proof-stale.webp";
    const rankedToday = rankOwnerProofPhotos(
      [
        { url: tomorrowUrl, scheduledFor: tomorrow, takenAt: "2026-12-21T10:00:00.000Z" },
        { url: todayUrl, scheduledFor: today, takenAt: "2026-12-21T09:00:00.000Z" },
        { url: freshUrl, scheduledFor: null, takenAt: "2026-12-20T20:00:00.000Z" },
        { url: staleUrl, scheduledFor: null, takenAt: "2026-12-18T20:00:00.000Z" },
      ],
      today,
      now,
    );
    expect(rankedToday[0]).toBe(todayUrl);
    expect(rankedToday).toContain(freshUrl);
    expect(rankedToday).not.toContain(tomorrowUrl);
    expect(rankedToday).not.toContain(staleUrl);

    const rankedTomorrow = rankOwnerProofPhotos(
      [
        { url: tomorrowUrl, scheduledFor: tomorrow, takenAt: "2026-12-21T10:00:00.000Z" },
        { url: todayUrl, scheduledFor: today, takenAt: "2026-12-21T09:00:00.000Z", usedAt: "2026-12-21T12:00:00.000Z" },
      ],
      tomorrow,
      now,
    );
    expect(rankedTomorrow[0]).toBe(tomorrowUrl);

    const pick = selectAutopilotStill({
      shopId: "shop_1",
      niche: "plumbing",
      ownerPhotos: rankedToday,
      usedKeys: new Set(),
      proofItems: [{ url: todayUrl, scheduledFor: today, takenAt: "2026-12-21T09:00:00.000Z" }],
      targetDay: today,
      now,
    });
    expect(pick.source).toBe("owner");
    expect(pick.url).toBe(todayUrl);

    const used = selectAutopilotStill({
      shopId: "shop_1",
      niche: "plumbing",
      ownerPhotos: [todayUrl],
      usedKeys: new Set([assetPublishKey("shop_1", todayUrl)]),
    });
    expect(used.source).toBe("sheet_tile");
  });

  it("lets /master keep Supabase proof HTTPS URLs and pass the niche-pool check for owner photos", () => {
    const proof = "https://xyzcompany.supabase.co/storage/v1/object/public/axiom-media/layout/miller-plumbing/proof-1.webp";
    expect(isOwnerProofAsset(proof)).toBe(true);
    expect(masterProofImageUrl(proof, "https://rankbotapp.com")).toBe(proof);
    expect(masterProofImageUrl("/media/sheets/plumbing/plumbing2_r0_c2.webp", "https://rankbotapp.com")).toBe(
      "/media/sheets/plumbing/plumbing2_r0_c2.webp",
    );
    expect(isOwnerProofAsset("/media/sheets/plumbing/plumbing2_r0_c2.webp")).toBe(false);
  });

  it("attaches the proof imageUrl on the Zernio dry-run createPost payload", () => {
    const still = "https://xyzcompany.supabase.co/storage/v1/object/public/axiom-media/layout/miller-plumbing/proof-1.webp";
    const payload = buildZernioAdapterDryRunPayload({
      caption: "Water heater swap in Medford. Book at /t/miller-plumbing",
      stillUrl: still,
      funnelUrl: "https://rankbotapp.com/t/miller-plumbing",
      bookUrl: "https://rankbotapp.com/t/miller-plumbing/book",
      origin: "https://rankbotapp.com",
      scheduledFor: "2026-12-21T17:00:00.000Z",
      channels: ["facebook", "instagram"],
    });
    expect(payload.zernioCreatePost.mediaItems).toEqual([{ type: "image", url: still }]);
    expect(payload.mode).toBe("dry_run");
  });

  it("persists portfolio_items, picks today's unused proof, and queues a simulated shop_social_posts row", async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        create table shops (id text primary key, slug text);
        create table portfolio_items (
          id text primary key,
          shop_id text,
          employee_id text,
          image_url text,
          caption text,
          created_at timestamptz default now(),
          taken_at timestamptz,
          scheduled_for date,
          used_at timestamptz
        );
        create table shop_social_posts (
          id text primary key,
          shop_id text,
          asset_id text,
          caption text,
          channels text,
          status text,
          last_error text,
          created_at timestamptz default now()
        );
        insert into shops values ('shop_miller01', 'miller-plumbing');
      `);
      const today = "2026-12-21";
      const tomorrow = "2026-12-22";
      const todayUrl = "https://xyzcompany.supabase.co/storage/v1/object/public/axiom-media/layout/miller-plumbing/proof-today.webp";
      const tomorrowUrl = "https://xyzcompany.supabase.co/storage/v1/object/public/axiom-media/layout/miller-plumbing/proof-tomorrow.webp";
      await db.query(
        `insert into portfolio_items (id, shop_id, image_url, caption, taken_at, scheduled_for)
         values ($1,$2,$3,$4,$5,$6), ($7,$2,$8,$9,$5,$10)`,
        [
          "pf_today",
          "shop_miller01",
          todayUrl,
          "Tankless swap",
          "2026-12-21T16:00:00.000Z",
          today,
          "pf_tomorrow",
          tomorrowUrl,
          "Drain camera",
          tomorrow,
        ],
      );
      const rows = await db.query<{
        image_url: string;
        scheduled_for: string;
        taken_at: string;
        used_at: string | null;
      }>(`select image_url, scheduled_for::text, taken_at::text, used_at from portfolio_items where shop_id = $1`, [
        "shop_miller01",
      ]);
      const ranked = rankOwnerProofPhotos(
        rows.rows.map((row) => ({
          url: row.image_url,
          scheduledFor: row.scheduled_for,
          takenAt: row.taken_at,
          usedAt: row.used_at,
        })),
        today,
        Date.parse("2026-12-21T18:00:00.000Z"),
      );
      expect(ranked[0]).toBe(todayUrl);
      const pick = selectAutopilotStill({
        shopId: "shop_miller01",
        niche: "plumbing",
        ownerPhotos: ranked,
        usedKeys: new Set(),
      });
      expect(pick).toMatchObject({ source: "owner", url: todayUrl });

      await db.query(
        `insert into shop_social_posts (id, shop_id, asset_id, caption, channels, status, last_error)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        [
          "soc_sim_1",
          "shop_miller01",
          pick.url,
          "Tankless swap in Medford.",
          JSON.stringify(["facebook", "instagram", "gbp"]),
          "pending_approval",
          "awaiting_owner_approval",
        ],
      );
      const queued = await db.query<{ asset_id: string; last_error: string; status: string }>(
        `select asset_id, last_error, status from shop_social_posts where id = $1`,
        ["soc_sim_1"],
      );
      expect(queued.rows[0]).toMatchObject({
        asset_id: todayUrl,
        last_error: "awaiting_owner_approval",
        status: "pending_approval",
      });
      const used = await db.query<{ used_at: string | null }>(`select used_at from portfolio_items where id = $1`, [
        "pf_today",
      ]);
      expect(used.rows[0]?.used_at).toBeFalsy();
    } finally {
      await db.close();
    }
  });
});
