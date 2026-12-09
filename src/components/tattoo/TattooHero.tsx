"use client";

import { useState } from "react";
import {
  TATTOO_DEFAULT_HERO_LOOP_FALLBACK,
  TATTOO_DEFAULT_HERO_POSTER_FALLBACK,
  liveCallHref,
  type TattooDefaultHeroConfig,
} from "@/lib/axiom/tattoo-outreach";
import "./tattoo-default-hero.css";

type TattooHeroProps = TattooDefaultHeroConfig & {
  onBook?: () => void;
};

export function TattooHero(props: TattooHeroProps) {
  const [videoSrc, setVideoSrc] = useState(props.videoSrc);
  const [poster, setPoster] = useState(props.poster);
  const [showVideo, setShowVideo] = useState(Boolean(props.videoSrc));
  const [videoReady, setVideoReady] = useState(false);
  const tel = liveCallHref(props.phone);
  const bookHref = props.secondaryCta.href || "#book";
  const showPlaque = Boolean(props.plaqueBusinessLine?.trim() || props.plaquePhoneLine?.trim());

  return (
    <section className="tt-hero" id="top" style={{ background: props.bg }}>
      <div className="tt-stage" aria-hidden="true">
        <img
          className="tt-poster"
          src={poster}
          alt=""
          onError={() => {
            if (poster !== TATTOO_DEFAULT_HERO_POSTER_FALLBACK) setPoster(TATTOO_DEFAULT_HERO_POSTER_FALLBACK);
          }}
        />
        {showVideo ? (
          <video
            className={`tt-loop${videoReady ? " is-ready" : ""}`}
            src={videoSrc}
            poster={poster}
            muted
            loop
            playsInline
            autoPlay
            preload="metadata"
            onCanPlay={() => setVideoReady(true)}
            onError={() => {
              if (TATTOO_DEFAULT_HERO_LOOP_FALLBACK && videoSrc !== TATTOO_DEFAULT_HERO_LOOP_FALLBACK) {
                setVideoSrc(TATTOO_DEFAULT_HERO_LOOP_FALLBACK);
                setVideoReady(false);
                return;
              }
              setShowVideo(false);
              setVideoReady(false);
            }}
          />
        ) : null}
        <div className="tt-fade" />
        <div className="tt-corners">
          <span className="a" />
          <span className="b" />
          <span className="c" />
          <span className="d" />
        </div>
        {showPlaque ? (
          <div className="tt-plaque" style={props.plaqueOverlayStyle} aria-hidden="true">
            {props.plaqueBusinessLine?.trim() ? (
              <span className="tt-plaque-business">{props.plaqueBusinessLine.trim()}</span>
            ) : null}
            {props.plaquePhoneLine?.trim() ? (
              <span className="tt-plaque-phone">{props.plaquePhoneLine.trim()}</span>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="tt-hero-copy">
        <p className="tt-pill">
          <i />
          {props.tagline}
        </p>
        <h1 className="tt-big">{props.businessName}</h1>
      </div>
      <div className="tt-cta-row tt-hero-ctas">
        {tel ? (
          <a className="tt-btn tt-btn-call" href={tel}>
            {props.primaryCta.label}
          </a>
        ) : (
          <a className="tt-btn tt-btn-call" href={bookHref} onClick={props.onBook}>
            {props.primaryCta.label}
          </a>
        )}
        {props.onBook ? (
          <button type="button" className="tt-btn tt-btn-book" onClick={props.onBook}>
            {props.secondaryCta.label}
          </button>
        ) : (
          <a className="tt-btn tt-btn-book" href={bookHref}>
            {props.secondaryCta.label}
          </a>
        )}
      </div>
    </section>
  );
}

export default TattooHero;