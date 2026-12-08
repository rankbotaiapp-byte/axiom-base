"use client";

import { useEffect } from "react";

function syncHeroVideos(hidden: boolean) {
  const videos = document.querySelectorAll<HTMLVideoElement>("video[data-axiom-pause-when-hidden], video[muted][loop]");
  for (const video of videos) {
    if (hidden) {
      if (!video.paused) video.dataset.axiomWasPlaying = "1";
      video.pause();
      continue;
    }
    const shouldResume =
      video.dataset.axiomWasPlaying === "1" ||
      video.hasAttribute("data-axiom-pause-when-hidden") ||
      (video.autoplay && video.muted);
    if (shouldResume) {
      delete video.dataset.axiomWasPlaying;
      void video.play().catch(() => undefined);
    }
  }
}

/** Pauses muted/hero videos while the tab is in the background. */
export function PageVisibilityMediaGuard() {
  useEffect(() => {
    const onChange = () => syncHeroVideos(document.hidden);
    onChange();
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return null;
}