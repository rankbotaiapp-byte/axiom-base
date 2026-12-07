import "server-only";
import { createOpenAI } from "@ai-sdk/openai";
import { generateObject } from "ai";
import { z } from "zod";
import {
  normalizePhotoTriagePayload,
  offlinePhotoTriage,
  photoTriageJsonSchema,
  triageBookUrl,
  TRIAGE_SESSION_PREFIX,
  type PhotoTriageResult,
} from "./photo-triage";
export { photoTriagePublicJson } from "./photo-triage";
import { newId } from "@/lib/utils";

export type PhotoTriageRunInput = {
  slug: string;
  niche?: string;
  imageDataUrl: string;
  note?: string;
};

export type PhotoTriageRunResult = {
  ref: string;
  sessionKey: string;
  triage: PhotoTriageResult;
  bookUrl: string;
};

export async function runPhotoTriage(input: PhotoTriageRunInput): Promise<PhotoTriageRunResult> {
  const slug = (input.slug || "demo").replace(/^\/+/, "").split("/")[0] || "demo";
  const ref = newId("tri");
  const apiKey = process.env.XAI_API_KEY?.trim() ?? "";
  let triage = offlinePhotoTriage(input.niche);

  if (apiKey && input.imageDataUrl.startsWith("data:image/")) {
    try {
      const xai = createOpenAI({
        apiKey,
        baseURL: "https://api.x.ai/v1",
        name: "xai",
      });
      const schema = photoTriageJsonSchema();
      const { object } = await generateObject({
        model: xai.chat("grok-2-vision-1212"),
        schema: z.object({
          identification: z.string(),
          safety_steps: z.array(z.string()),
          shutoff_warnings: z.array(z.string()),
          danger: z.boolean(),
          diagnostic: z.enum(["leak", "no_water", "no_heat", "electrical", "cosmetic", "unknown"]),
          niche_hint: z.string(),
        }),
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `You are a trade emergency photo triage desk for local homeowners. Identify what is visible, give safe immediate steps, and flag gas/fire/flood-electrical danger. Never invent credentials or prices. Visitor note: ${input.note || "none"}. Niche context: ${input.niche || "general trades"}.`,
              },
              { type: "image", image: input.imageDataUrl },
            ],
          },
        ],
      });
      void schema;
      const normalized = normalizePhotoTriagePayload(object);
      if (normalized) triage = normalized;
    } catch {
      triage = offlinePhotoTriage(input.niche);
    }
  }

  const summary = [triage.identification, ...triage.safetySteps].join(" ").slice(0, 400);
  const bookUrl = triageBookUrl(slug, ref, summary, { diagnostic: triage.diagnostic });

  return {
    ref,
    sessionKey: `${TRIAGE_SESSION_PREFIX}${ref}`,
    triage,
    bookUrl,
  };
}
