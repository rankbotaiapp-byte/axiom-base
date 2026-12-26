"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

export const LANDING_INTRO_VIDEO_SRC = "/media/landing-page-intro.mp4";
export const LANDING_INTRO_POSTER_SRC = "/media/cover-photo-intro-video-player.png";

/** Landscape cover idle preview (1344×756) vs portrait playback (720×1280). */
const LANDSCAPE_IDLE_MAX_W = "max-w-[420px]";
const PORTRAIT_EXPANDED_MAX_W = "max-w-[410px]";

/**
 * Compact click-to-play intro rectangle; expands inline for sound + native controls.
 * Does not touch iframe hero (`#heroBgVid`) or carousel loops.
 */
export function LandingIntroPlaybox() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [expanded, setExpanded] = useState(false);

  const shrink = useCallback(() => {
    const video = videoRef.current;
    if (video) {
      video.pause();
    }
    setExpanded(false);
  }, []);

  const playExpanded = useCallback(() => {
    setExpanded(true);
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    video.volume = 1;
  }, []);

  useEffect(() => {
    if (!expanded) return;
    const video = videoRef.current;
    if (!video) return;
    void video.play().catch(() => undefined);
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") shrink();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expanded, shrink]);

  return (
    <div
      data-ux-audit="landing-intro-playbox"
      className={[
        "mx-auto w-full px-0 transition-[max-width] duration-300 ease-out",
        expanded
          ? `relative z-[110] ${PORTRAIT_EXPANDED_MAX_W} max-h-[75vh]`
          : LANDSCAPE_IDLE_MAX_W,
      ].join(" ")}
    >
      <div
        className={[
          "relative max-h-[75vh] overflow-hidden rounded-xl border border-[#00ffcc]/45 bg-[#050507]",
          "shadow-[0_12px_48px_rgba(0,0,0,0.55),inset_0_0_0_1px_rgba(255,229,0,0.12)]",
          "transition-[aspect-ratio] duration-300 ease-out",
          expanded ? "aspect-[9/16]" : "aspect-video",
        ].join(" ")}
      >
        <video
          ref={videoRef}
          src={LANDING_INTRO_VIDEO_SRC}
          playsInline
          preload="metadata"
          controls={expanded}
          muted
          className={[
            "block w-full bg-[#050507]",
            expanded
              ? "aspect-[9/16] max-h-[75vh] object-contain"
              : "pointer-events-none absolute inset-0 h-full w-full opacity-0",
          ].join(" ")}
          aria-label="Watch Axiom intro"
          aria-hidden={!expanded}
        >
          <source src={LANDING_INTRO_VIDEO_SRC} type="video/mp4" />
        </video>

        {!expanded ? (
          <img
            src={LANDING_INTRO_POSTER_SRC}
            alt=""
            decoding="async"
            className="absolute inset-0 h-full w-full object-cover"
            draggable={false}
          />
        ) : null}

        {expanded ? (
          <button
            type="button"
            onClick={shrink}
            className="absolute right-2 top-2 z-10 flex items-center gap-1.5 rounded-md border border-white/20 bg-[#050507]/90 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-white/90 backdrop-blur-sm transition-colors hover:border-[#00ffcc]/50 hover:text-[#00ffcc] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00ffcc]"
            aria-label="Shrink intro video"
          >
            <X className="size-3.5 shrink-0" aria-hidden />
            Shrink
          </button>
        ) : (
          <button
            type="button"
            onClick={playExpanded}
            className="group absolute inset-0 z-[1] flex flex-col items-center justify-center gap-2 bg-gradient-to-t from-[#050507]/85 via-[#050507]/35 to-[#050507]/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00ffcc]"
            aria-label="Watch intro with sound"
          >
            <span className="flex size-14 items-center justify-center rounded-full border border-[#00ffcc]/55 bg-[#050507]/80 text-[#00ffcc] shadow-[0_0_32px_rgba(0,255,204,0.25)] transition-transform group-hover:scale-105 group-active:scale-95">
              <span className="ml-1 text-2xl leading-none" aria-hidden>
                ▶
              </span>
            </span>
            <span className="font-mono text-[11px] font-extrabold uppercase tracking-[0.18em] text-white/90">
              Watch Intro
            </span>
          </button>
        )}
      </div>
    </div>
  );
}