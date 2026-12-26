"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  OUTREACH_INTRO_POSTER_PATH,
  OUTREACH_INTRO_VIDEO_PATH,
  OUTREACH_NAME_INLAY_DUCK_VOLUME,
  OUTREACH_NAME_INLAY_TIMESTAMP_SEC,
} from "@/lib/axiom/outreach-intro-media";

export type AxiomIntroPlayerProps = {
  businessName?: string;
  leadId?: string;
  /** When true, attempt muted autoplay then offer unmute pill if blocked. */
  autoplayIntro?: boolean;
  className?: string;
  onFinished?: () => void;
};

export function AxiomIntroPlayer({
  businessName = "",
  leadId = "",
  autoplayIntro = false,
  className = "",
  onFinished,
}: AxiomIntroPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const nameAudioRef = useRef<HTMLAudioElement | null>(null);
  const inlayPlayedRef = useRef(false);
  const userSoundRef = useRef(false);
  const [needsUnmuteTap, setNeedsUnmuteTap] = useState(false);
  const [showBadge, setShowBadge] = useState(false);
  const [nameAudioUrl, setNameAudioUrl] = useState("");

  const displayName = businessName.replace(/\s+/g, " ").trim();

  useEffect(() => {
    inlayPlayedRef.current = false;
    if (!leadId && !displayName) return;
    const params = new URLSearchParams();
    if (leadId) params.set("leadId", leadId);
    else if (displayName) params.set("businessName", displayName);
    let cancelled = false;
    void fetch(`/api/outreach/name-audio?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { url?: string } | null) => {
        if (!cancelled && j?.url) setNameAudioUrl(j.url);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [leadId, displayName]);

  const runNameInlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || inlayPlayedRef.current || !nameAudioUrl) return;
    inlayPlayedRef.current = true;
    setShowBadge(true);
    const priorVolume = video.volume;
    video.volume = OUTREACH_NAME_INLAY_DUCK_VOLUME;
    const clip = new Audio(nameAudioUrl);
    nameAudioRef.current = clip;
    const restore = () => {
      video.volume = priorVolume;
      setShowBadge(false);
      nameAudioRef.current = null;
    };
    clip.addEventListener("ended", restore, { once: true });
    clip.addEventListener("error", restore, { once: true });
    void clip.play().catch(() => {
      inlayPlayedRef.current = false;
      restore();
    });
  }, [nameAudioUrl]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onTime = () => {
      if (
        !inlayPlayedRef.current &&
        nameAudioUrl &&
        displayName &&
        video.currentTime >= OUTREACH_NAME_INLAY_TIMESTAMP_SEC &&
        !video.paused
      ) {
        runNameInlay();
      }
    };

    const onEnded = () => {
      setShowBadge(false);
      onFinished?.();
    };

    video.addEventListener("timeupdate", onTime);
    video.addEventListener("ended", onEnded);
    return () => {
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("ended", onEnded);
    };
  }, [displayName, nameAudioUrl, onFinished, runNameInlay]);

  const startWithSound = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    userSoundRef.current = true;
    setNeedsUnmuteTap(false);
    inlayPlayedRef.current = false;
    video.muted = false;
    video.volume = 1;
    video.currentTime = 0;
    void video.play().catch(() => setNeedsUnmuteTap(true));
  }, []);

  useEffect(() => {
    if (!autoplayIntro) return;
    const video = videoRef.current;
    if (!video) return;
    video.muted = true;
    void video.play().then(() => {
      if (!userSoundRef.current) setNeedsUnmuteTap(true);
    }).catch(() => setNeedsUnmuteTap(true));
  }, [autoplayIntro]);

  return (
    <div className={`relative mx-auto w-full max-w-[440px] ${className}`.trim()}>
      <div className="ax-video-card relative overflow-hidden rounded-[22px] border border-[#00ffcc]/25 bg-[#050507] shadow-[0_0_40px_rgba(0,255,204,0.12)]">
        <video
          ref={videoRef}
          src={OUTREACH_INTRO_VIDEO_PATH}
          poster={OUTREACH_INTRO_POSTER_PATH}
          playsInline
          preload="auto"
          loop={false}
          controls={userSoundRef.current}
          className="block aspect-[1080/1328] w-full object-cover"
          aria-label={displayName ? `Personal walkthrough for ${displayName}` : "Axiom outreach walkthrough"}
        />

        {showBadge && displayName ? (
          <div
            className="pointer-events-none absolute inset-x-3 bottom-3 rounded-xl border border-[#00ffcc]/30 bg-[#050507]/78 px-4 py-2.5 text-center text-sm font-medium text-white backdrop-blur-md"
            aria-live="polite"
          >
            <span className="text-[#00ffcc]">Prepared exclusively for </span>
            {displayName}
          </div>
        ) : null}

        {needsUnmuteTap ? (
          <button
            type="button"
            onClick={startWithSound}
            className="absolute inset-0 flex items-center justify-center bg-black/45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#00ffcc]"
            aria-label="Tap to unmute personal message"
          >
            <span className="rounded-full border border-[#00ffcc] bg-[#050507]/90 px-5 py-3 text-sm font-semibold tracking-wide text-[#00ffcc] shadow-[0_0_24px_rgba(0,255,204,0.35)]">
              Tap to Unmute Personal Message
            </span>
          </button>
        ) : null}
      </div>
    </div>
  );
}