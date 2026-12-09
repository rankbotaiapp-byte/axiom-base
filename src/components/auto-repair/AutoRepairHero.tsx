"use client";

import { useState } from "react";
import {
  AUTO_REPAIR_HERO_LOOP_FALLBACK,
  AUTO_REPAIR_HERO_POSTER_FALLBACK,
  liveCallHref,
  type AutoRepairHeroConfig,
} from "@/lib/axiom/auto-repair-outreach";
import "./auto-repair-outreach.css";

type AutoRepairHeroProps = AutoRepairHeroConfig & {
  onBook?: () => void;
};

export function AutoRepairHero(props: AutoRepairHeroProps) {
  const [videoSrc, setVideoSrc] = useState(props.videoSrc);
  const [poster, setPoster] = useState(props.poster);
  const [showVideo, setShowVideo] = useState(Boolean(props.videoSrc));
  const [videoReady, setVideoReady] = useState(false);
  const tel = liveCallHref(props.phone);
  const bookHref = props.secondaryCta.href || "#book";

  return (
    <section className="ar-hero" id="top" style={{ background: props.bg }}>
      <div className="ar-stage" aria-hidden="true">
        <img
          className="ar-poster"
          src={poster}
          alt=""
          onError={() => {
            if (poster !== AUTO_REPAIR_HERO_POSTER_FALLBACK) setPoster(AUTO_REPAIR_HERO_POSTER_FALLBACK);
          }}
        />
        {showVideo ? (
          <video
            className={`ar-loop${videoReady ? " is-ready" : ""}`}
            src={videoSrc}
            poster={poster}
            muted
            loop
            playsInline
            autoPlay
            preload="metadata"
            onCanPlay={() => setVideoReady(true)}
            onError={() => {
              if (AUTO_REPAIR_HERO_LOOP_FALLBACK && videoSrc !== AUTO_REPAIR_HERO_LOOP_FALLBACK) {
                setVideoSrc(AUTO_REPAIR_HERO_LOOP_FALLBACK);
                setVideoReady(false);
                return;
              }
              setShowVideo(false);
              setVideoReady(false);
            }}
          />
        ) : null}
        <div className="ar-fade" />
        <div className="ar-corners">
          <span className="a" />
          <span className="b" />
          <span className="c" />
          <span className="d" />
        </div>
        {props.signText?.trim() ? (
          <div className="ar-sign" style={props.signOverlayStyle} aria-hidden="true">
            <span className="ar-sign-text">{props.signText.trim()}</span>
          </div>
        ) : null}
      </div>
      <div className="ar-hero-copy">
        <p className="ar-pill">
          <i />
          {props.tagline}
        </p>
        <h1 className="ar-big">{props.businessName}</h1>
      </div>
      <div className="ar-cta-row ar-hero-ctas">
        {tel ? (
          <a className="ar-btn ar-btn-call" href={tel}>
            {props.primaryCta.label}
          </a>
        ) : (
          <a className="ar-btn ar-btn-call" href={bookHref} onClick={props.onBook}>
            {props.primaryCta.label}
          </a>
        )}
        {props.onBook ? (
          <button type="button" className="ar-btn ar-btn-book" onClick={props.onBook}>
            {props.secondaryCta.label}
          </button>
        ) : (
          <a className="ar-btn ar-btn-book" href={bookHref}>
            {props.secondaryCta.label}
          </a>
        )}
      </div>
    </section>
  );
}

export default AutoRepairHero;