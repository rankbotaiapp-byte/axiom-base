import "server-only";

import { createOpenAI } from "@ai-sdk/openai";
import { generateObject } from "ai";
import { z } from "zod";
import { env } from "@/lib/env.server";
import {
  evaluateCaptionAgainstVisibleWork,
  groundingFailureMessage,
  offlineProofCaptionGrounding,
  parseVisionGroundingVerdict,
} from "./owner-proof-grounding";

const VISION_TIMEOUT_MS = 28_000;
const DEFAULT_VISION_MODEL = "grok-4.5";

const groundingSchema = z.object({
  visible_work: z.array(z.string()).max(12),
  caption_supported: z.boolean(),
  unsupported_claims: z.array(z.string()).max(8),
});

async function downscaleForVision(bytes: Uint8Array): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  return sharp(bytes, { failOn: "none" })
    .rotate()
    .resize({ width: 1024, withoutEnlargement: true })
    .jpeg({ quality: 82 })
    .toBuffer();
}

async function visionGroundCaption(input: {
  bytes: Uint8Array;
  caption: string;
  tradeLabel: string;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const apiKey = env("XAI_API_KEY");
  if (!apiKey) return { ok: false, reason: "vision_unavailable" };
  const preview = await downscaleForVision(input.bytes);
  const xai = createOpenAI({ apiKey, baseURL: "https://api.x.ai/v1", name: "xai" });
  const { object } = await generateObject({
    model: xai.chat(env("XAI_VISION_MODEL") || DEFAULT_VISION_MODEL),
    schema: groundingSchema,
    maxRetries: 1,
    abortSignal: AbortSignal.timeout(VISION_TIMEOUT_MS),
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: [
              `You verify ${input.tradeLabel} proof photos for a local contractor social post.`,
              "List only trade work visibly shown in the image (equipment, repair, installation, damage, tools on-site).",
              "Then decide if the caption claims completed work that is NOT visible.",
              `Caption: ${input.caption.slice(0, 400)}`,
              "Set caption_supported=false when the caption describes work absent from the image.",
              "Put short phrases in unsupported_claims when caption_supported is false.",
            ].join("\n"),
          },
          { type: "image", image: `data:image/jpeg;base64,${preview.toString("base64")}` },
        ],
      },
    ],
  });
  const verdict = parseVisionGroundingVerdict(object);
  if (!verdict) return { ok: false, reason: "vision_parse_failed" };
  if (!verdict.caption_supported && verdict.unsupported_claims.length) {
    return { ok: false, reason: groundingFailureMessage(verdict.unsupported_claims) };
  }
  const evaluated = evaluateCaptionAgainstVisibleWork(input.caption, verdict.visible_work);
  if (!evaluated.ok) {
    return { ok: false, reason: groundingFailureMessage(evaluated.unsupported) };
  }
  return { ok: true };
}

/** Throws when caption is not grounded in the uploaded still (blocks queue). */
export async function assertOwnerProofCaptionGrounded(input: {
  bytes: Uint8Array;
  caption: string;
  ownerNote: string;
  tradeLabel?: string;
}): Promise<void> {
  const caption = String(input.caption ?? "").trim();
  const ownerNote = String(input.ownerNote ?? "").trim();
  if (!caption || !input.bytes?.byteLength) {
    throw new Error("Photo and caption are required before queuing.");
  }
  const tradeLabel = String(input.tradeLabel ?? "trade").trim() || "trade";
  const vision = await visionGroundCaption({ bytes: input.bytes, caption, tradeLabel }).catch(() => ({
    ok: false as const,
    reason: "vision_failed",
  }));
  if (vision.ok) return;
  if (vision.reason !== "vision_unavailable" && vision.reason !== "vision_failed") {
    throw new Error(vision.reason);
  }
  const offline = offlineProofCaptionGrounding(caption, ownerNote || caption);
  if (!offline.ok) throw new Error(groundingFailureMessage([offline.reason]));
}