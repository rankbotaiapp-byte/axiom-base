"use client";

import { useState } from "react";
import {
  BARBER_DEFAULT_HERO_LOOP_FALLBACK,
  BARBER_DEFAULT_HERO_POSTER,
  BARBER_DEFAULT_HERO_POSTER_FALLBACK,
  liveCallHref,
  type BarberDefaultHeroConfig,
} from "@/lib/axiom/barber-outreach";
import "./barber-default-hero.css";

type BarberHeroProps = BarberDefaultHeroConfig & {
  onBook?: () => void;
};

export function BarberHero(props: BarberHeroProps) {
  const [videoSrc, setVideoSrc] = useState(props.videoSrc);
  const [poster, setPoster] = useState(props.poster);
  const [showVideo, setShowVideo] = useState(Boolean(props.videoSrc));
  const tel = liveCallHref(props.phone);
  const bookHref = props.secondaryCta.href || "#book";
  const showPlaque = Boolean(props.plaqueBusinessLine?.trim() || props.plaquePhoneLine?.trim());

  return (
    <section className="bb-hero" id="top" style={{ background: props.bg }}>
      <div className="bb-stage" aria-hidden="true">
        <img
          className="bb-poster"
          src={poster}
          alt=""
          onError={() => {
            const fb = BARBER_DEFAULT_HERO_POSTER_FALLBACK;
            if (poster === BARBER_DEFAULT_HERO_POSTER && fb) setPoster(fb);
            else if (poster !== BARBER_DEFAULT_HERO_POSTER) setPoster(BARBER_DEFAULT_HERO_POSTER);
          }}
        />
        {showVideo ? (
          <video
            className="bb-loop"
            src={videoSrc}
            poster={poster}
            muted
            loop
            playsInline
            autoPlay
            onError={() => {
              if (BARBER_DEFAULT_HERO_LOOP_FALLBACK && videoSrc !== BARBER_DEFAULT_HERO_LOOP_FALLBACK) {
                setVideoSrc(BARBER_DEFAULT_HERO_LOOP_FALLBACK);
                return;
              }
              setShowVideo(false);
            }}
          />
        ) : null}
        <div className="bb-fade" />
        <div className="bb-corners">
          <span className="a" />
          <span className="b" />
          <span className="c" />
          <span className="d" />
        </div>
        {showPlaque ? (
          <div className="bb-plaque" style={props.plaqueOverlayStyle} aria-hidden="true">
            {props.plaqueBusinessLine?.trim() ? (
              <span className="bb-plaque-business">{props.plaqueBusinessLine.trim()}</span>
            ) : null}
            {props.plaquePhoneLine?.trim() ? (
              <span className="bb-plaque-phone">{props.plaquePhoneLine.trim()}</span>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="bb-hero-copy">
        <p className="bb-pill">
          <i />
          {props.tagline}
        </p>
        <h1 className="bb-big">{props.businessName}</h1>
      </div>
      <div className="bb-cta-row bb-hero-ctas">
        {tel ? (
          <a className="bb-btn bb-btn-call" href={tel}>
            {props.primaryCta.label}
          </a>
        ) : (
          <a className="bb-btn bb-btn-call" href={bookHref} onClick={props.onBook}>
            {props.primaryCta.label}
          </a>
        )}
        {props.onBook ? (
          <button type="button" className="bb-btn bb-btn-book" onClick={props.onBook}>
            {props.secondaryCta.label}
          </button>
        ) : (
          <a className="bb-btn bb-btn-book" href={bookHref}>
            {props.secondaryCta.label}
          </a>
        )}
      </div>
    </section>
  );
}

export default BarberHero;