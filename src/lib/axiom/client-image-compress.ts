/** Resize/compress homeowner photos before upload (max longest edge, JPEG ~0.8). */

export type CompressImageOptions = {
  maxEdge?: number;
  quality?: number;
  mime?: "image/jpeg" | "image/webp";
};

export async function compressImageFileToDataUrl(
  file: File,
  options: CompressImageOptions = {},
): Promise<string> {
  const maxEdge = options.maxEdge ?? 1280;
  const quality = options.quality ?? 0.8;
  const mime = options.mime ?? "image/jpeg";
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error("Canvas is unavailable");
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas.toDataURL(mime, quality);
}