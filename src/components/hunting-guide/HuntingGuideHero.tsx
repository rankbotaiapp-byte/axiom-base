"use client";

import { useState } from "react";
import {
  HUNTING_GUIDE_HERO_LOOP_FALLBACK,
  HUNTING_GUIDE_HERO_POSTER_FALLBACK,
  liveCallHref,
  type HuntingGuideHeroConfig,
} from "@/lib/axiom/hunting-guide-outreach";
import "./hunting-guide-outreach.css";

type HuntingGuideHeroProps = HuntingGuideHeroConfig & {
  onBook?: () => void;
};

export function HuntingGuideHero(props: HuntingGuideHeroProps) {
  const [videoSrc, setVideoSrc] = useState(props.videoSrc);
  const [poster, setPoster] = useState(props.poster);
  const [showVideo, setShowVideo] = useState(Boolean(props.videoSrc));
  const tel = liveCallHref(props.phone);
  const bookHref = props.secondaryCta.href || "#book";
  const showCrest = Boolean(props.crestBusinessLine?.trim() || props.crestPhoneLine?.trim());

  return (
    <section className="hg-hero" id="top" style={{ background: props.bg }}>
      <div className="hg-stage" aria-hidden="true">
        <img
          className="hg-poster"
          src={poster}
          alt=""
          onError={() => {
            if (poster !== HUNTING_GUIDE_HERO_POSTER_FALLBACK) setPoster(HUNTING_GUIDE_HERO_POSTER_FALLBACK);
          }}
        />
        {showVideo ? (
          <video
            className="hg-loop"
            src={videoSrc}
            poster={poster}
            muted
            loop
            playsInline
            autoPlay
            onError={() => {
              if (HUNTING_GUIDE_HERO_LOOP_FALLBACK && videoSrc !== HUNTING_GUIDE_HERO_LOOP_FALLBACK) {
                setVideoSrc(HUNTING_GUIDE_HERO_LOOP_FALLBACK);
                return;
              }
              setShowVideo(false);
            }}
          />
        ) : null}
        <div className="hg-fade" />
        <div className="hg-corners">
          <span className="a" />
          <span className="b" />
          <span className="c" />
          <span className="d" />
        </div>
        {showCrest ? (
          <div className="hg-crest" style={props.crestOverlayStyle} aria-hidden="true">
            {props.crestBusinessLine?.trim() ? (
              <span className="hg-crest-business">{props.crestBusinessLine.trim()}</span>
            ) : null}
            {props.crestPhoneLine?.trim() ? (
              <span className="hg-crest-phone">{props.crestPhoneLine.trim()}</span>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="hg-hero-copy">
        <p className="hg-pill">
          <i />
          {props.tagline}
        </p>
        <h1 className="hg-big">{props.businessName}</h1>
      </div>
      <div className="hg-cta-row hg-hero-ctas">
        {tel ? (
          <a className="hg-btn hg-btn-call" href={tel}>
            {props.primaryCta.label}
          </a>
        ) : (
          <a className="hg-btn hg-btn-call" href={bookHref} onClick={props.onBook}>
            {props.primaryCta.label}
          </a>
        )}
        {props.onBook ? (
          <button type="button" className="hg-btn hg-btn-book" onClick={props.onBook}>
            {props.secondaryCta.label}
          </button>
        ) : (
          <a className="hg-btn hg-btn-book" href={bookHref}>
            {props.secondaryCta.label}
          </a>
        )}
      </div>
    </section>
  );
}

export default HuntingGuideHero;