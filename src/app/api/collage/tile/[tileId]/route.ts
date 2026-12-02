import { sheetTileById } from "@/config/niche-sheets";
import { sliceTileById } from "@/lib/axiom/collage-slice.server";

export const runtime = "nodejs";

/**
 * GET /api/collage/tile/{tileId} → the exact 4x4 grid cell as WebP, cropped on demand
 * from the niche sheet in /public/media/sheets. Only manifest tile ids are accepted.
 */
export async function GET(request: Request, ctx: { params: Promise<{ tileId: string }> }) {
  const { tileId } = await ctx.params;
  const id = decodeURIComponent(tileId || "").replace(/\.webp$/i, "");
  if (!/^[a-z0-9_]{1,60}$/i.test(id) || !sheetTileById(id)) {
    return Response.json({ error: "Unknown tile" }, { status: 404 });
  }
  try {
    const tile = await sliceTileById(id, { origin: new URL(request.url).origin });
    return new Response(new Uint8Array(tile.bytes), {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "public, max-age=86400, s-maxage=31536000, immutable",
        "X-Tile-Bounds": `${tile.bounds.left},${tile.bounds.top},${tile.bounds.width},${tile.bounds.height}`,
      },
    });
  } catch (err) {
    console.warn("[collage] slice failed", id, err instanceof Error ? err.message.slice(0, 160) : err);
    return Response.json({ error: "Tile unavailable" }, { status: 503 });
  }
}
