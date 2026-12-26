import { outreachIntroPosterUrl } from "./outreach-intro-media";
import { extractOutreachPreviewUrl, withOutreachIntroAutoplay } from "./outreach-intro-url";
import { businessNameOnFile } from "./outreach-addressing";

const escHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type OutreachIntroVideoCardInput = {
  businessName: string;
  /** Absolute https watch URL (already carries autoplay_intro). */
  watchUrl: string;
  posterUrl: string;
};

/** Clickable thumbnail + play affordance for Gmail / Outlook / Apple Mail. */
export function renderOutreachIntroVideoCardHtml(input: OutreachIntroVideoCardInput): string {
  const name = businessNameOnFile(input.businessName) || "your shop";
  const caption = `Built for ${name} — Watch your 40s custom walkthrough`;
  const watch = input.watchUrl.trim();
  const poster = input.posterUrl.trim();
  if (!watch || !/^https:\/\//i.test(watch) || !poster) return "";

  const play = `<div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:64px;height:64px;border-radius:50%;background:rgba(5,5,7,0.72);border:2px solid #00ffcc;box-shadow:0 0 24px rgba(0,255,204,0.35)"><div style="width:0;height:0;border-top:11px solid transparent;border-bottom:11px solid transparent;border-left:18px solid #00ffcc;margin:19px 0 0 26px"></div></div>`;

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto 20px"><tr><td>
<a href="${escHtml(watch)}" style="text-decoration:none;display:block">
<div style="position:relative;max-width:600px;border-radius:14px;overflow:hidden;border:1px solid rgba(0,255,204,0.35)">
<img src="${escHtml(poster)}" width="600" alt="${escHtml(caption)}" style="display:block;width:100%;max-width:600px;height:auto;border:0">
${play}
</div>
<p style="margin:10px 0 0;font:600 13px/1.4 Arial,sans-serif;color:#00ffcc;letter-spacing:0.02em">${escHtml(caption)}</p>
</a>
</td></tr></table>`;
}

function emphasizeBusinessName(escapedBody: string, businessName?: string): string {
  if (escapedBody.includes("<strong>")) return escapedBody;
  const name = escHtml((businessName ?? "").trim());
  if (!name) return escapedBody;
  const needle = `pre-built website for ${name}`;
  return escapedBody.replace(needle, `pre-built website for <strong>${name}</strong>`);
}

function plainBodyHtml(body: string, businessName?: string): string {
  const placeholders: string[] = [];
  const marked = body.replace(/\*\*([^*]+)\*\*/g, (_, inner: string) => {
    const i = placeholders.length;
    placeholders.push(escHtml(inner));
    return `\u0000BOLD${i}\u0000`;
  });
  let esc = escHtml(marked);
  for (let i = 0; i < placeholders.length; i++) {
    esc = esc.replace(`\u0000BOLD${i}\u0000`, `<strong>${placeholders[i]}</strong>`);
  }
  esc = emphasizeBusinessName(esc, businessName);
  const linked = esc.replace(/https:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#00ffcc">${u}</a>`);
  return `<div style="white-space:pre-wrap;font:15px/1.55 Arial,sans-serif;color:#e8edf2;margin-top:8px">${linked}</div>`;
}

/** Prepends the intro card when missing; leaves Daily Cockpit shells intact. */
export function mergeOutreachEmailHtml(input: {
  body: string;
  businessName?: string;
  previewUrl?: string;
  origin: string;
  existingHtml?: string;
  /** Per-lead https card image (upgraded or niche default hero); falls back to the intro poster. */
  posterUrl?: string;
}): string {
  const origin = input.origin.trim().replace(/\/$/, "");
  const previewRaw = (input.previewUrl ?? "").trim() || extractOutreachPreviewUrl(input.body);
  const absolutePreview = /^https:\/\//i.test(previewRaw)
    ? previewRaw
    : previewRaw.startsWith("/") && origin
      ? `${origin}${previewRaw}`
      : previewRaw;
  const watchUrl = absolutePreview ? withOutreachIntroAutoplay(absolutePreview) : "";
  const businessName = businessNameOnFile(input.businessName) || "";
  const card = watchUrl
    ? renderOutreachIntroVideoCardHtml({
        businessName: businessName || "your shop",
        watchUrl,
        posterUrl: /^https:\/\//i.test(input.posterUrl ?? "")
          ? String(input.posterUrl)
          : outreachIntroPosterUrl(origin || "https://rankbotapp.com"),
      })
    : "";

  const existing = (input.existingHtml ?? "").trim();
  if (!card) return existing;

  if (existing.includes("axiom-intro-outreach-poster") || existing.includes("custom walkthrough")) {
    return existing;
  }

  if (existing) {
    return `${card}${existing}`;
  }

  return `<!doctype html><html><body style="margin:0;padding:0;background:#050507">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#050507"><tr><td align="center" style="padding:20px 12px">
${card}
${plainBodyHtml(input.body, input.businessName)}
</td></tr></table></body></html>`;
}