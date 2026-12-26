import { MEDIA_FILE_MAX_BYTES, parseMediaSlot, clipMediaPurpose, assetIdFromMediaPath, type MediaAssetView } from "./media-slots";

function statusFor(message: string) {
  if (message === "Unauthorized") return 401;
  if (message === "Forbidden" || message === "Showcase shops are read-only") return 403;
  if (message === "Shop not found" || message === "That still was not found") return 404;
  if (message === "AI is not available in this environment") return 503;
  return 400;
}

export async function handleShopMediaGet(request: Request): Promise<Response> {
  const assetId = assetIdFromMediaPath(new URL(request.url).pathname);
  if (!assetId) return new Response("Not found", { status: 404 });
  const { readShopMediaBytes, mediaResponse } = await import("./media-pipeline.server");
  const found = await readShopMediaBytes(assetId);
  if (!found) return new Response("Not found", { status: 404 });
  return mediaResponse(found.bytes, found.mime);
}

async function authorizeShopUpload(request: Request, shopId: string): Promise<{ userId: string; slug: string }> {
  const { shopById } = await import("./proof-portfolio.server");
  const shop = await shopById(shopId);
  if (!shop) throw new Error("Shop not found");
  try {
    const { userIdFromUpload } = await import("./hero-video.server");
    const userId = await userIdFromUpload(request);
    return { userId, slug: shop.slug };
  } catch {
    const { tenantAdminSessionValid } = await import("./tenant-admin-session.server");
    if (await tenantAdminSessionValid(shop.slug)) {
      return { userId: `tenant-admin:${shop.slug}`, slug: shop.slug };
    }
    throw new Error("Unauthorized");
  }
}

export async function handleShopMediaUpload(request: Request): Promise<Response> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MEDIA_FILE_MAX_BYTES + 256 * 1024) {
    return Response.json({ error: "Use a photo 8 MB or smaller" }, { status: 413 });
  }
  try {
    const form = await request.formData();
    const shopId = String(form.get("shopId") ?? "");
    if (!/^shop_[a-zA-Z0-9]+$/.test(shopId)) {
      return Response.json({ error: "Shop not found" }, { status: 404 });
    }
    const file = form.get("image") ?? form.get("file");
    if (!(file instanceof File)) return Response.json({ error: "Choose a photo" }, { status: 400 });
    if (file.size > MEDIA_FILE_MAX_BYTES) {
      return Response.json({ error: "Use a photo 8 MB or smaller" }, { status: 413 });
    }
    const { storeShopMedia } = await import("./media-pipeline.server");
    const auth = await authorizeShopUpload(request, shopId);
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    const { assertProofPhotoBytes } = await import("./proof-bytes");
    try {
      assertProofPhotoBytes(rawBytes);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload a JPEG, PNG, WebP, or HEIC photo";
      return Response.json({ error: message }, { status: 400 });
    }
    const { normalizeProofPhotoBytes } = await import("./proof-upload.server");
    const bytes = await normalizeProofPhotoBytes(rawBytes);
    const slot = parseMediaSlot(form.get("slot"), "gallery");
    let caption = clipMediaPurpose(form.get("caption"));
    const scheduledFor = form.get("scheduledFor") ?? form.get("day") ?? "today";
    let portfolioUrl = "";
    if (slot === "gallery") {
      try {
        const { finalizeOwnerProofCaption } = await import("./owner-proof-caption.server");
        const userNote = caption || clipMediaPurpose(form.get("purpose")) || "On the job";
        const enriched = await finalizeOwnerProofCaption({
          shopId,
          userNote,
        });
        caption = enriched;
        const { assertOwnerProofCaptionGrounded } = await import("./owner-proof-grounding.server");
        await assertOwnerProofCaptionGrounded({ bytes, caption: enriched, ownerNote: userNote });
        const { persistPortfolioProof } = await import("./proof-portfolio.server");
        const item = await persistPortfolioProof({
          shopId,
          slug: auth.slug,
          bytes,
          caption: enriched,
          scheduledFor,
        });
        portfolioUrl = item.imageUrl;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Proof could not be queued";
        if (/grounded|caption claims|photo/i.test(message)) throw err;
        portfolioUrl = "";
      }
    }
    let saved: MediaAssetView | null = null;
    try {
      saved = await storeShopMedia(auth.userId, shopId, bytes, {
        slot,
        purpose: clipMediaPurpose(form.get("purpose")),
        caption,
        isHero: form.get("isHero") === "1" || form.get("isHero") === "true",
      });
    } catch (err) {
      if (!portfolioUrl) throw err;
    }
    const url = portfolioUrl || saved?.url || "";
    if (!url) throw new Error("That photo could not be saved");
    const { revalidateShopStorefront } = await import("./revalidate-storefront.server");
    await revalidateShopStorefront(auth.slug);
    return Response.json({
      ok: true,
      asset: saved ? { ...saved, url } : { id: "", shopId, slot, purpose: "", caption, url, isHero: false, createdAt: new Date().toISOString() },
      queuedFor: String(scheduledFor),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "That photo could not be saved";
    return Response.json({ error: message }, { status: statusFor(message) });
  }
}
