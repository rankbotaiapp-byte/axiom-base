import { assertProofPhotoBytes } from "./proof-bytes.ts";

/** Normalize mobile HEIC/HEIF to JPEG for storage; raster formats pass through unchanged. */
export async function normalizeProofPhotoBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const kind = assertProofPhotoBytes(bytes);
  if (kind !== "heic") return bytes;
  const sharp = (await import("sharp")).default;
  const jpeg = await sharp(Buffer.from(bytes), { failOn: "none" })
    .rotate()
    .jpeg({ quality: 90, mozjpeg: true })
    .toBuffer();
  return new Uint8Array(jpeg);
}