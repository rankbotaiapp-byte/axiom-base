/** Personalized outreach walkthrough — email embed + landing player. */
export const OUTREACH_INTRO_VIDEO_PATH = "/media/axiom-intro-outreach.mp4";
export const OUTREACH_INTRO_POSTER_PATH = "/media/axiom-intro-outreach-poster.jpg";

/** Seconds after start where the native track pauses for the spoken business name. */
export const OUTREACH_NAME_INLAY_TIMESTAMP_SEC = 0.65;

/** Video volume while the name clip plays (0–1). */
export const OUTREACH_NAME_INLAY_DUCK_VOLUME = 0.15;

export function outreachIntroPosterUrl(origin: string): string {
  const base = origin.trim().replace(/\/$/, "");
  return base ? `${base}${OUTREACH_INTRO_POSTER_PATH}` : OUTREACH_INTRO_POSTER_PATH;
}