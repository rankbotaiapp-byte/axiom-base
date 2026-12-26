import { sniffHeroAsset } from "./hero-brand.ts";
import { MEDIA_FILE_MAX_BYTES } from "./media-slots.ts";

export function isHeicBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 12) return false;
  if (bytes[4] !== 0x66 || bytes[5] !== 0x74 || bytes[6] !== 0x79 || bytes[7] !== 0x70) return false;
  const brand = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
  return /^(heic|heix|hevc|hevx|mif1|msf1)$/i.test(brand);
}

export function sniffProofPhotoKind(bytes: Uint8Array): "jpeg" | "png" | "webp" | "heic" | null {
  const kind = sniffHeroAsset(bytes);
  if (kind === "jpeg" || kind === "png" || kind === "webp") return kind;
  if (isHeicBytes(bytes)) return "heic";
  return null;
}

export function assertProofPhotoBytes(bytes: Uint8Array): "jpeg" | "png" | "webp" | "heic" {
  if (bytes.byteLength > MEDIA_FILE_MAX_BYTES) {
    throw new Error("Use a photo 8 MB or smaller");
  }
  const kind = sniffProofPhotoKind(bytes);
  if (!kind) {
    throw new Error("Upload a JPEG, PNG, WebP, or HEIC photo");
  }
  return kind;
}
