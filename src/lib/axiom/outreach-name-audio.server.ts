import "server-only";

import { createClient } from "@supabase/supabase-js";
import { getSql } from "@/lib/db";
import { env } from "@/lib/env.server";
import { spokenBusinessName } from "./outreach-business-speech";

const CACHE_PREFIX = "outreach-name-audio";
const BUCKETS = ["outreach-name-audio", "app-uploads", "media"] as const;

function supabaseAdmin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

function cachePath(leadId: string): string {
  const safe = leadId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || "lead";
  return `${CACHE_PREFIX}/${safe}.mp3`;
}

async function readCachedPublicUrl(path: string): Promise<string | null> {
  const db = supabaseAdmin();
  if (!db) return null;
  for (const bucket of BUCKETS) {
    const { data, error } = await db.storage.from(bucket).createSignedUrl(path, 60 * 60 * 24 * 7);
    if (!error && data?.signedUrl) return data.signedUrl;
    const { data: pub } = db.storage.from(bucket).getPublicUrl(path);
    if (pub.publicUrl) {
      const head = await fetch(pub.publicUrl, { method: "HEAD" }).catch(() => null);
      if (head?.ok) return pub.publicUrl;
    }
  }
  return null;
}

async function uploadMp3(path: string, bytes: Uint8Array): Promise<string | null> {
  const db = supabaseAdmin();
  if (!db) return null;
  let lastError = "upload failed";
  for (const bucket of BUCKETS) {
    const { error } = await db.storage.from(bucket).upload(path, bytes, {
      contentType: "audio/mpeg",
      upsert: true,
    });
    if (!error) {
      const { data } = db.storage.from(bucket).getPublicUrl(path);
      return data.publicUrl || null;
    }
    lastError = error.message;
  }
  console.warn("[outreach-name-audio] upload:", lastError.slice(0, 120));
  return null;
}

async function synthesizeSpeech(text: string): Promise<Uint8Array | null> {
  const key = env("OUTREACH_TTS_API_KEY");
  const voiceId = env("OUTREACH_VOICE_ID");
  if (!key || !voiceId || !text.trim()) return null;

  const eleven = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
    method: "POST",
    headers: {
      "xi-api-key": key,
      "Content-Type": "application/json",
      Accept: "audio/mpeg",
    },
    body: JSON.stringify({
      text: text.slice(0, 200),
      model_id: "eleven_multilingual_v2",
    }),
    signal: AbortSignal.timeout(12_000),
  }).catch(() => null);

  if (eleven?.ok) {
    const buf = await eleven.arrayBuffer();
    if (buf.byteLength > 200) return new Uint8Array(buf);
  }

  const openai = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "tts-1",
      input: text.slice(0, 200),
      voice: "onyx",
      response_format: "mp3",
    }),
    signal: AbortSignal.timeout(12_000),
  }).catch(() => null);

  if (!openai?.ok) return null;
  const buf = await openai.arrayBuffer();
  return buf.byteLength > 200 ? new Uint8Array(buf) : null;
}

export type NameAudioResult =
  | { ok: true; url: string; cached: boolean; spokenName: string }
  | { ok: false; reason: "missing" | "not_found" | "tts_unavailable" };

export async function resolveOutreachNameAudio(input: {
  leadId?: string;
  businessName?: string;
}): Promise<NameAudioResult> {
  const leadId = String(input.leadId ?? "").trim().slice(0, 80);
  let businessName = spokenBusinessName(input.businessName);

  if (!businessName && leadId) {
    try {
      const sql = await getSql();
      const rows = await sql<{ business_name: string }>`
        select business_name from preloaded_leads
        where id = ${leadId} or lead_slug = ${leadId}
        limit 1
      `;
      businessName = spokenBusinessName(rows[0]?.business_name);
    } catch {
      /* table may be absent in local snapshots */
    }
  }

  if (!businessName) {
    return { ok: false, reason: leadId || input.businessName ? "not_found" : "missing" };
  }

  const cacheKey = leadId || businessName.replace(/\s+/g, "-").slice(0, 40);
  const path = cachePath(cacheKey);

  const cached = await readCachedPublicUrl(path);
  if (cached) return { ok: true, url: cached, cached: true, spokenName: businessName };

  const audio = await synthesizeSpeech(businessName);
  if (!audio) return { ok: false, reason: "tts_unavailable" };

  const uploaded = await uploadMp3(path, audio);
  if (uploaded) return { ok: true, url: uploaded, cached: false, spokenName: businessName };

  return { ok: false, reason: "tts_unavailable" };
}