"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { FISH_SPLASH_AT, haptic, vibrateSplash } from "@/lib/axiom/haptics";

interface SyncedHeroPlayerProps {
  videoSrc: string;
  posterSrc?: string;
  /** Copy and actions that sit under the video, never on top of it. */
  children: ReactNode;
  /** Fired when the hero video paints its first frame (for live caustic tint). */
  onTintSample?: (rgb: [number, number, number]) => void;
  /** Landing phone carousel iframes: keep hero playing without IntersectionObserver. */
  alwaysVisible?: boolean;
}

const OBSIDIAN = "#050507";

export default function SyncedHeroPlayer({
  videoSrc,
  posterSrc,
  children,
  onTintSample,
  alwaysVisible = false,
}: SyncedHeroPlayerProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const ambiRef = useRef<HTMLCanvasElement>(null);
  const reflectRef = useRef<HTMLCanvasElement>(null);
  const probeRef = useRef<HTMLCanvasElement>(null);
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

    let lastTime = 0;
    let splashed = false;
    let visible = true;
    let frame = 0;
    let reflectFrame = 0;

    const play = () => {
      if (userPaused.current || !visible) return;
      video.muted = true;
      const attempt = video.play();
      if (attempt) attempt.catch(() => {});
    };

    const onTime = () => {
      const time = video.currentTime;
      if (lastTime > time + 0.4) splashed = false;
      if (!splashed && lastTime < FISH_SPLASH_AT && time >= FISH_SPLASH_AT) {
        splashed = true;
        vibrateSplash();
      }
      lastTime = time;
      if (barRef.current && video.duration) {
        barRef.current.style.transform = `scaleX(${time / video.duration})`;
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

    let lastTintAt = 0;
    const sampleAmbi = () => {
      const ambi = ambiRef.current;
      const probe = probeRef.current;
      if (!ambi || !probe || video.readyState < 2) return;
      const aw = ambi.width;
      const ah = ambi.height;
      const pw = probe.width;
      const ph = probe.height;
      if (aw < 1 || ah < 1) return;
      const pctx = probe.getContext("2d", { willReadFrequently: true });
      const actx = ambi.getContext("2d", { willReadFrequently: true });
      if (!pctx || !actx) return;
      try {
        pctx.drawImage(video, 0, 0, pw, ph);
        actx.drawImage(probe, 0, 0, aw, ah);
        actx.filter = "blur(18px)";
        actx.drawImage(ambi, 0, 0, aw, ah);
        actx.filter = "none";
        const data = pctx.getImageData(Math.floor(pw * 0.35), Math.floor(ph * 0.4), 1, 1).data;
        const r = data[0] / 255;
        const g = data[1] / 255;
        const b = data[2] / 255;
        const now = performance.now();
        if (onTintSample && now - lastTintAt > 600) {
          lastTintAt = now;
          onTintSample([r * 0.35, g * 0.45, b * 0.5]);
        }
      } catch {
        /* cross-origin or tainted canvas — ignore */
      }
    };

    const paintReflect = () => {
      const reflect = reflectRef.current;
      if (!reflect || video.readyState < 2) return;
      const w = reflect.width;
      const h = reflect.height;
      if (w < 1 || h < 1) return;
      const ctx = reflect.getContext("2d");
      if (!ctx) return;
      const srcH = Math.max(8, (video.videoHeight || 720) * 0.18);
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.scale(1, -1);
      ctx.translate(0, -h);
      try {
        ctx.drawImage(video, 0, video.videoHeight - srcH, video.videoWidth, srcH, 0, 0, w, h);
      } catch {
        ctx.restore();
        return;
      }
      ctx.restore();
      ctx.globalAlpha = 0.55;
      const t = performance.now() * 0.002;
      ctx.fillStyle = `rgba(0, 40, 48, ${0.06 + Math.sin(t) * 0.02})`;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "rgba(5,5,7,0.1)");
      grad.addColorStop(0.55, "rgba(5,5,7,0.65)");
      grad.addColorStop(1, OBSIDIAN);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    };

    const ambiLoop = () => {
      sampleAmbi();
      paintReflect();
      reflectFrame = requestAnimationFrame(ambiLoop);
    };

    video.addEventListener("timeupdate", onTime);
    video.addEventListener("loadeddata", play);
    video.addEventListener("canplay", play);
    observer?.observe(section);
    play();
    frame = requestAnimationFrame(tick);
    reflectFrame = requestAnimationFrame(ambiLoop);

    return () => {
      video.removeEventListener("timeupdate", onTime);
      video.removeEventListener("loadeddata", play);
      video.removeEventListener("canplay", play);
      observer?.disconnect();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(reflectFrame);
    };
  }, [videoSrc, onTintSample, alwaysVisible]);

  const togglePlayback = () => {
    haptic("tap");
    userPaused.current = !userPaused.current;
    setIsPaused(userPaused.current);
    syncPlayback.current();
  };

  const onSplashClick = () => {
    vibrateSplash();
  };

  return (
    <section ref={sectionRef} className="relative w-full overflow-hidden bg-[#050507] pt-20">
      <canvas
        ref={probeRef}
        width={48}
        height={27}
        className="pointer-events-none absolute opacity-0"
        aria-hidden
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-28 bg-gradient-to-b from-[#050507] to-transparent" aria-hidden />
      <canvas
        ref={ambiRef}
        width={48}
        height={27}
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-24 z-0 h-[min(52vw,420px)] w-full max-w-6xl -translate-x-1/2 scale-125 opacity-50 blur-3xl saturate-150"
      />
      <div className="relative z-[1] w-full">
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
          aria-label="Fish release"
          onClick={onSplashClick}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            onSplashClick();
          }}
          className="relative z-[1] block h-auto w-full cursor-pointer bg-[#050507] object-contain"
          style={{ objectFit: "contain" }}
        >
          <source src={videoSrc} type="video/mp4" />
        </video>
        <canvas
          ref={reflectRef}
          aria-hidden
          className="pointer-events-none relative z-0 -mt-1 block h-16 w-full bg-[#050507] opacity-80 sm:h-20"
          width={1280}
          height={120}
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 z-[2] h-24 bg-gradient-to-t from-[#050507] via-[#050507]/80 to-transparent"
        />
      </div>

      <div className="relative z-[1] flex items-center gap-3 px-5 pt-3 sm:px-8">
        <div aria-hidden className="h-px flex-1 overflow-hidden bg-white/10">
          <div ref={barRef} className="h-full w-full origin-left scale-x-0 bg-amber-300/70" />
        </div>
        <button
          type="button"
          onClick={togglePlayback}
          aria-label={isPaused ? "Play fish release" : "Pause fish release"}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/15 bg-black/30 text-white/80 backdrop-blur-md transition hover:bg-black/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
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