"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { haptic } from "@/lib/axiom/haptics";

interface HuntingHeroPlayerProps {
  videoSrc: string;
  posterSrc?: string;
  plaqueName: string;
  plaqueField?: Record<string, string>;
  children: ReactNode;
  /** Landing phone carousel iframes: keep hero playing without IntersectionObserver. */
  alwaysVisible?: boolean;
}

const OBSIDIAN = "#050507";

export default function HuntingHeroPlayer({
  videoSrc,
  posterSrc,
  plaqueName,
  plaqueField,
  children,
  alwaysVisible = false,
}: HuntingHeroPlayerProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const userPaused = useRef(false);
  const syncPlayback = useRef<() => void>(() => {});

  const [isPaused, setIsPaused] = useState(false);

  useEffect(() => {
    const section = sectionRef.current;
    const video = videoRef.current;
    if (!section || !video) return;

    video.muted = true;
    video.defaultMuted = true;
    video.loop = true;
    video.autoplay = true;
    video.playsInline = true;

    let visible = true;
    let frame = 0;

    const play = () => {
      if (userPaused.current || !visible) return;
      video.muted = true;
      const attempt = video.play();
      if (attempt) attempt.catch(() => {});
    };

    const onTime = () => {
      if (barRef.current && video.duration) {
        barRef.current.style.transform = `scaleX(${video.currentTime / video.duration})`;
      }
    };

    syncPlayback.current = () => {
      if (userPaused.current) video.pause();
      else play();
    };

    const tick = () => {
      onTime();
      frame = requestAnimationFrame(tick);
    };

    let observer: IntersectionObserver | null = null;
    if (alwaysVisible) {
      visible = true;
    } else {
      observer = new IntersectionObserver(
        ([entry]) => {
          visible = entry.isIntersecting;
          if (visible) play();
          else if (!userPaused.current) video.pause();
        },
        { threshold: 0.15 },
      );
    }

    video.addEventListener("timeupdate", onTime);
    video.addEventListener("loadeddata", play);
    video.addEventListener("canplay", play);
    observer?.observe(section);
    play();
    frame = requestAnimationFrame(tick);

    return () => {
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("loadeddata", play);
      video.removeEventListener("canplay", play);
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [videoSrc, alwaysVisible]);

  const togglePlayback = () => {
    haptic("tap");
    userPaused.current = !userPaused.current;
    setIsPaused(userPaused.current);
    syncPlayback.current();
  };

  return (
    <section ref={sectionRef} className="relative w-full overflow-hidden bg-[#050507] pt-20">
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-28 bg-gradient-to-b from-[#050507] to-transparent" aria-hidden />

      <div className="relative z-[1] w-full">
        <div className="relative">
          <video
            key={videoSrc}
            ref={videoRef}
            poster={posterSrc}
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            tabIndex={0}
            aria-label="Bugling bull elk, crossed rifles, and a metal nameplate"
            className="relative z-[1] block h-auto w-full bg-[#050507] object-contain"
            style={{ objectFit: "contain" }}
          >
            <source src={videoSrc} type="video/mp4" />
          </video>

          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-[2]"
            style={{
              background: `linear-gradient(to right, ${OBSIDIAN} 0%, rgba(5,5,7,0) 7%, rgba(5,5,7,0) 93%, ${OBSIDIAN} 100%), linear-gradient(to bottom, rgba(5,5,7,0) 45%, ${OBSIDIAN} 100%)`,
            }}
          />

          <div
            className="pointer-events-none absolute z-[3] flex items-center justify-center"
            style={{ top: "80.2%", left: "29%", width: "42%", height: "12%" }}
          >
            <span
              id="brand"
              {...plaqueField}
              className="text-center font-[family-name:var(--font-display)] text-[clamp(0.7rem,3.6vw,2rem)] font-semibold uppercase leading-[0.95] tracking-[0.04em] text-[#140f0b]"
              style={{
                textShadow: "0 1px 0 rgba(255,255,255,.45), 0 -1px 0 rgba(0,0,0,.45)",
              }}
            >
              {plaqueName}
            </span>
          </div>
        </div>

        <div
          aria-hidden
          className="pointer-events-none relative z-0 -mt-px block h-20 w-full bg-gradient-to-b from-transparent to-[#050507] sm:h-24"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-24 bg-gradient-to-t from-[#050507] via-[#050507]/80 to-transparent"
        />
      </div>

      <div className="relative z-[1] flex items-center gap-3 px-5 pt-3 sm:px-8">
        <div aria-hidden className="h-px flex-1 overflow-hidden bg-white/10">
          <div ref={barRef} className="h-full w-full origin-left scale-x-0 bg-[#FFE500]/70" />
        </div>
        <button
          type="button"
          onClick={togglePlayback}
          aria-label={isPaused ? "Play hero loop" : "Pause hero loop"}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/15 bg-black/30 text-white/80 backdrop-blur-md transition hover:bg-black/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00ffcc]"
        >
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 fill-current" aria-hidden>
            {isPaused ? <path d="M4 2.5v11l9-5.5z" /> : <path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" />}
          </svg>
        </button>
      </div>

      <div className="relative z-[1] w-full">{children}</div>
    </section>
  );
}