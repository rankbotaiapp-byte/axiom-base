"use client";

import { useCallback, useState, type SyntheticEvent } from "react";
import {
  HVAC_HERO_LOOP_FALLBACK,
  HVAC_HERO_POSTER,
  HVAC_HERO_POSTER_FALLBACK,
  liveCallHref,
  type HvacHeroConfig,
} from "@/lib/axiom/hvac-outreach";
import { HVAC_OVERLAY_ILLUMINATE_SEC } from "@/lib/axiom/niche-default-heroes";
import "./hvac-outreach.css";

type HvacHeroProps = HvacHeroConfig & { onBook?: () => void };

export function HvacHero(props: HvacHeroProps) {
  const [videoSrc, setVideoSrc] = useState(props.videoSrc);
  const [poster, setPoster] = useState(props.poster || HVAC_HERO_POSTER);
  const [showVideo, setShowVideo] = useState(Boolean(props.videoSrc?.trim()));
  const [illuminated, setIlluminated] = useState(!props.videoSrc?.trim());

  const tel = liveCallHref(props.phone);
  const bookHref = props.secondaryCta.href || "#book";

  const onTimeUpdate = useCallback((event: SyntheticEvent<HTMLVideoElement>) => {
    const t = event.currentTarget.currentTime;
    setIlluminated(t >= HVAC_OVERLAY_ILLUMINATE_SEC);
  }, []);

  const litClass = illuminated ? "ho-overlay--lit" : "ho-overlay--dim";

  return (
    <section className="ho-hero" id="top" style={{ background: props.bg }}>
      <div className="ho-stage" aria-hidden="true">
        <img
          className="ho-poster"
          src={poster}
          alt=""
          onError={() => {
            const fb = HVAC_HERO_POSTER_FALLBACK;
            if (poster === HVAC_HERO_POSTER && fb) setPoster(fb);
            else if (poster !== HVAC_HERO_POSTER) setPoster(HVAC_HERO_POSTER);
          }}
        />
        {showVideo ? (
          <video
            className="ho-loop"
            src={videoSrc}
            poster={poster}
            muted
            loop
            playsInline
            autoPlay
            onTimeUpdate={onTimeUpdate}
            onError={() => {
              if (HVAC_HERO_LOOP_FALLBACK && videoSrc !== HVAC_HERO_LOOP_FALLBACK) {
                setVideoSrc(HVAC_HERO_LOOP_FALLBACK);
                return;
              }
              setShowVideo(false);
              setIlluminated(true);
            }}
          />
        ) : null}
        <div className="ho-fade" />
        {props.billboardText?.trim() ? (
          <div
            className={`ho-billboard-overlay ${litClass}`}
            style={props.billboardOverlayStyle}
            aria-hidden="true"
          >
            <span className="ho-overlay-text">{props.billboardText.trim()}</span>
          </div>
        ) : null}
        {props.vanPanelText?.trim() ? (
          <div
            className={`ho-van-overlay ${litClass}`}
            style={props.vanOverlayStyle}
            aria-hidden="true"
          >
            <span className="ho-overlay-text">{props.vanPanelText.trim()}</span>
          </div>
        ) : null}
      </div>
      <div className="ho-hero-copy">
        <p className="ho-pill">
          <i />
          {props.tagline}
        </p>
        <h1 className="ho-big">{props.businessName}</h1>
      </div>
      <div className="ho-cta-row ho-hero-ctas">
        {tel ? (
          <a className="ho-btn ho-btn-call" href={tel}>
            {props.primaryCta.label}
          </a>
        ) : (
          <a className="ho-btn ho-btn-call" href={bookHref} onClick={props.onBook}>
            {props.primaryCta.label}
          </a>
        )}
        {props.onBook ? (
          <button type="button" className="ho-btn ho-btn-book" onClick={props.onBook}>
            {props.secondaryCta.label}
          </button>
        ) : (
          <a className="ho-btn ho-btn-book" href={bookHref}>
            {props.secondaryCta.label}
          </a>
        )}
      </div>
    </section>
  );
}

export default HvacHero;