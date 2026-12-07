"use client";

import { useState } from "react";
import {
  FISHING_GUIDE_HERO_LOOP_FALLBACK,
  FISHING_GUIDE_HERO_POSTER_FALLBACK,
  liveCallHref,
  type FishingGuideHeroConfig,
} from "@/lib/axiom/fishing-guide-outreach";
import "./fishing-guide-outreach.css";

type FishingGuideHeroProps = FishingGuideHeroConfig & {
  onBook?: () => void;
};

export function FishingGuideHero(props: FishingGuideHeroProps) {
  const [videoSrc, setVideoSrc] = useState(props.videoSrc);
  const [poster, setPoster] = useState(props.poster);
  const [showVideo, setShowVideo] = useState(Boolean(props.videoSrc));
  const tel = liveCallHref(props.phone);
  const bookHref = props.secondaryCta.href || "#book";
  const showHull = Boolean(props.hullBusinessLine?.trim() || props.hullPhoneLine?.trim());

  return (
    <section className="fg-hero" id="top" style={{ background: props.bg }}>
      <div className="fg-stage" aria-hidden="true">
        <img
          className="fg-poster"
          src={poster}
          alt=""
          onError={() => {
            if (poster !== FISHING_GUIDE_HERO_POSTER_FALLBACK) setPoster(FISHING_GUIDE_HERO_POSTER_FALLBACK);
          }}
        />
        {showVideo ? (
          <video
            className="fg-loop"
            src={videoSrc}
            poster={poster}
            muted
            loop
            playsInline
            autoPlay
            onError={() => {
              if (FISHING_GUIDE_HERO_LOOP_FALLBACK && videoSrc !== FISHING_GUIDE_HERO_LOOP_FALLBACK) {
                setVideoSrc(FISHING_GUIDE_HERO_LOOP_FALLBACK);
                return;
              }
              setShowVideo(false);
            }}
          />
        ) : null}
        <div className="fg-fade" />
        <div className="fg-corners">
          <span className="a" />
          <span className="b" />
          <span className="c" />
          <span className="d" />
        </div>
        {showHull ? (
          <div className="fg-hull" style={props.hullOverlayStyle} aria-hidden="true">
            {props.hullBusinessLine?.trim() ? (
              <span className="fg-hull-business">{props.hullBusinessLine.trim()}</span>
            ) : null}
            {props.hullPhoneLine?.trim() ? (
              <span className="fg-hull-phone">{props.hullPhoneLine.trim()}</span>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="fg-hero-copy">
        <p className="fg-pill">
          <i />
          {props.tagline}
        </p>
        <h1 className="fg-big">{props.businessName}</h1>
      </div>
      <div className="fg-cta-row fg-hero-ctas">
        {tel ? (
          <a className="fg-btn fg-btn-call" href={tel}>
            {props.primaryCta.label}
          </a>
        ) : (
          <a className="fg-btn fg-btn-call" href={bookHref} onClick={props.onBook}>
            {props.primaryCta.label}
          </a>
        )}
        {props.onBook ? (
          <button type="button" className="fg-btn fg-btn-book" onClick={props.onBook}>
            {props.secondaryCta.label}
          </button>
        ) : (
          <a className="fg-btn fg-btn-book" href={bookHref}>
            {props.secondaryCta.label}
          </a>
        )}
      </div>
    </section>
  );
}

export default FishingGuideHero;