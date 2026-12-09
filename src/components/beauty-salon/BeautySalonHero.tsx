"use client";

import { useState } from "react";
import {
  BEAUTY_SALON_HERO_LOOP_FALLBACK,
  BEAUTY_SALON_HERO_POSTER_FALLBACK,
  liveCallHref,
  type BeautySalonHeroConfig,
} from "@/lib/axiom/beauty-salon-outreach";
import "./beauty-salon-default-hero.css";

type BeautySalonHeroProps = BeautySalonHeroConfig & {
  onBook?: () => void;
};

export function BeautySalonHero(props: BeautySalonHeroProps) {
  const [videoSrc, setVideoSrc] = useState(props.videoSrc);
  const [poster, setPoster] = useState(props.poster);
  const [showVideo, setShowVideo] = useState(Boolean(props.videoSrc));
  const [videoReady, setVideoReady] = useState(false);
  const tel = liveCallHref(props.phone);
  const bookHref = props.secondaryCta.href || "#book";

  return (
    <section className="bs-hero" id="top" style={{ background: props.bg }}>
      <div className="bs-stage" aria-hidden="true">
        <img
          className="bs-poster"
          src={poster}
          alt=""
          onError={() => {
            if (poster !== BEAUTY_SALON_HERO_POSTER_FALLBACK) setPoster(BEAUTY_SALON_HERO_POSTER_FALLBACK);
          }}
        />
        {showVideo ? (
          <video
            className={`bs-loop${videoReady ? " is-ready" : ""}`}
            src={videoSrc}
            poster={poster}
            muted
            loop
            playsInline
            autoPlay
            preload="metadata"
            onCanPlay={() => setVideoReady(true)}
            onError={() => {
              if (BEAUTY_SALON_HERO_LOOP_FALLBACK && videoSrc !== BEAUTY_SALON_HERO_LOOP_FALLBACK) {
                setVideoSrc(BEAUTY_SALON_HERO_LOOP_FALLBACK);
                setVideoReady(false);
                return;
              }
              setShowVideo(false);
              setVideoReady(false);
            }}
          />
        ) : null}
        <div className="bs-fade" />
        <div className="bs-corners">
          <span className="a" />
          <span className="b" />
          <span className="c" />
          <span className="d" />
        </div>
      </div>
      <div className="bs-hero-copy">
        <p className="bs-pill">
          <i />
          {props.tagline}
        </p>
        <h1 className="bs-big">{props.businessName}</h1>
      </div>
      <div className="bs-cta-row bs-hero-ctas">
        {tel ? (
          <a className="bs-btn bs-btn-call" href={tel}>
            {props.primaryCta.label}
          </a>
        ) : (
          <a className="bs-btn bs-btn-call" href={bookHref} onClick={props.onBook}>
            {props.primaryCta.label}
          </a>
        )}
        {props.onBook ? (
          <button type="button" className="bs-btn bs-btn-book" onClick={props.onBook}>
            {props.secondaryCta.label}
          </button>
        ) : (
          <a className="bs-btn bs-btn-book" href={bookHref}>
            {props.secondaryCta.label}
          </a>
        )}
      </div>
    </section>
  );
}

export default BeautySalonHero;