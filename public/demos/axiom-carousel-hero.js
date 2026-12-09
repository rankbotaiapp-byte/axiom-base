/**
 * Landing carousel → in-phone demo: apply ?heroPoster= & ?heroVideo= & ?heroFocal=
 * Poster-first crossfade; ?play=1 or ?carousel=1 autoplays loop inside the phone.
 */
(function () {
  "use strict";
  const qs = new URLSearchParams(location.search);
  const poster = (qs.get("heroPoster") || "").trim();
  const video = (qs.get("heroVideo") || "").trim();
  const focal = (qs.get("heroFocal") || "center center").trim();
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const isCarouselEmbed = qs.get("carousel") === "1";
  const isPhoneEmbed = isCarouselEmbed || qs.get("play") === "1";
  const shouldPlay = isPhoneEmbed && !reduce && !!video;

  if (!poster && !video) return;

  /** @type {HTMLVideoElement[]} */
  let activeVideos = [];
  let heroScrollBound = false;
  const HERO_FADE_RANGE = 340;

  function applyFocal(el) {
    if (el && focal) el.style.objectPosition = focal;
  }

  function prepVideo(vid, posterUrl) {
    if (!vid) return;
    vid.defaultMuted = true;
    vid.muted = true;
    vid.loop = true;
    vid.playsInline = true;
    vid.setAttribute("muted", "");
    vid.setAttribute("loop", "");
    vid.setAttribute("playsinline", "");
    vid.setAttribute("preload", "metadata");
    if (shouldPlay) vid.setAttribute("autoplay", "");
    else vid.removeAttribute("autoplay");
    vid.autoplay = shouldPlay;
    vid.preload = "metadata";
    applyFocal(vid);
    if (posterUrl) vid.poster = posterUrl;
    vid.onended = function () {
      if (vid.loop) vid.play().catch(function () {});
    };
    if (!activeVideos.includes(vid)) activeVideos.push(vid);
  }

  function crossfadePlay(vid) {
    if (!vid || !shouldPlay) return;
    vid.style.transition = vid.style.transition || "opacity .45s ease";
    vid.style.opacity = "0";
    const ready = function () {
      vid.classList.add("is-ready", "ready");
      vid.style.opacity = "1";
      vid.dataset.axBaseOpacity = "1";
      vid.defaultMuted = true;
      vid.muted = true;
      vid.play().catch(function () {});
      applyHeroScrollFadeNow();
    };
    vid.addEventListener("loadeddata", ready, { once: true });
    vid.addEventListener("canplay", ready, { once: true });
    if (vid.readyState >= 2) {
      ready();
      return;
    }
    vid.load();
    vid.defaultMuted = true;
    vid.muted = true;
    vid.play().catch(function () {});
  }

  function injectEmbedStyles() {
    if (!isPhoneEmbed || document.getElementById("ax-embed-scroll-css")) return;
    if (isCarouselEmbed) document.documentElement.classList.add("ax-carousel-embed");
    else document.documentElement.classList.add("ax-viewer-embed");
    const style = document.createElement("style");
    style.id = "ax-embed-scroll-css";
    style.textContent =
      "html.ax-carousel-embed,html.ax-carousel-embed body,html.ax-viewer-embed,html.ax-viewer-embed body{height:auto!important;min-height:100%!important;overflow-x:hidden!important;overflow-y:auto!important;-webkit-overflow-scrolling:touch;overscroll-behavior-y:contain}" +
      "html.ax-carousel-embed body,html.ax-viewer-embed body{padding-bottom:max(120px,env(safe-area-inset-bottom))!important}" +
      "html.ax-carousel-embed .hero,html.ax-viewer-embed .hero{position:relative}" +
      "html.ax-carousel-embed .hero::after,html.ax-viewer-embed .hero::after{content:\"\";position:absolute;inset:0;z-index:5;pointer-events:none;background:#050507;opacity:calc(var(--ax-hero-dark,0)*0.94);transition:opacity .1s linear}" +
      "html.ax-carousel-embed .hero video,html.ax-carousel-embed .hero .hero-poster,html.ax-carousel-embed .hero .stage img,html.ax-viewer-embed .hero video{object-fit:cover!important}" +
      "html.ax-carousel-embed .hero-copy,html.ax-viewer-embed .hero-copy{padding-left:16px!important;padding-right:72px!important}" +
      "html.ax-carousel-embed .hero-copy .big,html.ax-viewer-embed .hero-copy .big{line-height:1.12!important;word-wrap:break-word}" +
      "html.ax-carousel-embed .dock,html.ax-viewer-embed .dock{padding-left:max(12px,env(safe-area-inset-left))!important;padding-right:max(12px,env(safe-area-inset-right))!important;box-sizing:border-box}" +
      "html.ax-carousel-embed .dock a,html.ax-viewer-embed .dock a{min-width:0}" +
      "html.ax-carousel-embed .bot,html.ax-viewer-embed .bot,html.ax-carousel-embed #ax-help,html.ax-viewer-embed #ax-help{bottom:132px!important;right:12px!important}";
    document.head.appendChild(style);
  }

  function heroMediaEls() {
    return [
      ...document.querySelectorAll(
        ".hero video, .hero .hero-poster, .hero .stage > img, section.hero > img, [data-axiom-carousel-hero] video, [data-axiom-carousel-hero] img"
      ),
    ];
  }

  function applyHeroScrollFadeNow() {
    if (!isPhoneEmbed) return;
    const y = Math.max(0, window.scrollY || document.documentElement.scrollTop || 0);
    const t = Math.min(1, y / HERO_FADE_RANGE);
    const mediaOp = Math.max(0, 1 - t * 0.96);
    const bright = Math.max(0.1, 1 - t * 0.9);
    document.documentElement.style.setProperty("--ax-hero-dark", String(t));
    heroMediaEls().forEach(function (el) {
      if (el.tagName === "VIDEO") {
        const ready = el.classList.contains("is-ready") || el.classList.contains("ready");
        el.style.opacity = ready ? String(mediaOp) : "0";
      } else {
        el.style.opacity = String(mediaOp);
      }
      el.style.filter = "brightness(" + bright + ")";
    });
    try {
      parent.postMessage({ type: "axiom:landing-scroll", scrollY: y }, location.origin);
    } catch (e) {}
  }

  function bindHeroScrollFade() {
    if (!isPhoneEmbed || heroScrollBound) return;
    heroScrollBound = true;
    window.addEventListener("scroll", applyHeroScrollFadeNow, { passive: true });
    applyHeroScrollFadeNow();
  }

  function mountPlumbingOverlay() {
    const hl = document.querySelector(".hl");
    if (!hl || !poster) return false;
    if (hl.querySelector("[data-axiom-carousel-hero]")) return true;
    const wrap = document.createElement("div");
    wrap.setAttribute("data-axiom-carousel-hero", "1");
    wrap.style.cssText =
      "position:absolute;inset:0;z-index:2;overflow:hidden;pointer-events:none;-webkit-mask-image:linear-gradient(to bottom,#000 72%,transparent 100%);mask-image:linear-gradient(to bottom,#000 72%,transparent 100%)";
    const img = document.createElement("img");
    img.alt = "";
    img.decoding = "async";
    img.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0;display:block";
    img.src = poster;
    applyFocal(img);
    wrap.appendChild(img);
    if (video) {
      const vid = document.createElement("video");
      vid.setAttribute("aria-hidden", "true");
      vid.style.cssText =
        "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1;opacity:0;pointer-events:none";
      vid.src = video;
      prepVideo(vid, poster);
      wrap.appendChild(vid);
      crossfadePlay(vid);
    }
    const shade = document.createElement("div");
    shade.style.cssText =
      "position:absolute;inset:0;z-index:2;pointer-events:none;background:linear-gradient(180deg,rgba(5,5,7,.35),transparent 40%,rgba(5,5,7,.92) 88%)";
    wrap.appendChild(shade);
    hl.appendChild(wrap);
    hl.setAttribute("data-power", "on");
    return true;
  }

  function mountStageHero() {
    const stage = document.getElementById("stage") || document.querySelector(".hero .stage");
    if (!stage) return false;
    const img =
      document.getElementById("heroPoster") ||
      stage.querySelector("img:not(canvas)") ||
      stage.querySelector("img");
    if (poster && img) {
      if (!img.id) img.id = "heroPoster";
      img.src = poster;
      applyFocal(img);
    }
    let vid = document.getElementById("heroVid");
    if (!vid && video) {
      vid = document.createElement("video");
      vid.id = "heroVid";
      vid.setAttribute("aria-hidden", "true");
      vid.style.cssText =
        "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1;opacity:0;pointer-events:none";
      const canvas = stage.querySelector("canvas");
      if (canvas) stage.insertBefore(vid, canvas);
      else stage.appendChild(vid);
    }
    if (vid && video) {
      vid.src = video;
      prepVideo(vid, poster || (img && img.src) || "");
      crossfadePlay(vid);
    }
    return true;
  }

  function mountSimpleHero() {
    const hero = document.querySelector("section.hero, .hero");
    if (!hero) return false;
    let img = hero.querySelector(".hero-poster") || hero.querySelector("img");
    let vid = hero.querySelector("video");
    if (poster && img) {
      img.classList.add("hero-poster");
      img.src = poster;
      applyFocal(img);
    }
    if (vid) {
      vid.removeAttribute("hidden");
      vid.hidden = false;
      if (video) vid.src = video;
      prepVideo(vid, poster || (img && img.getAttribute("src")) || "");
      crossfadePlay(vid);
    }
    return !!(img || vid);
  }

  function pauseAll() {
    activeVideos.forEach(function (v) {
      try {
        v.pause();
      } catch (e) {}
    });
  }

  function resumeAll() {
    if (!shouldPlay) return;
    activeVideos.forEach(function (v) {
      v.defaultMuted = true;
      v.muted = true;
      v.loop = true;
      const play = () => v.play().catch(function () {});
      if (v.readyState >= 2) play();
      else {
        v.addEventListener("loadeddata", play, { once: true });
        v.addEventListener("canplay", play, { once: true });
      }
    });
    applyHeroScrollFadeNow();
  }

  function boot() {
    injectEmbedStyles();
    if (mountPlumbingOverlay()) {
      bindHeroScrollFade();
      return;
    }
    if (mountStageHero()) {
      bindHeroScrollFade();
      return;
    }
    mountSimpleHero();
    bindHeroScrollFade();
  }

  window.__axiomCarouselHero = { pause: pauseAll, resume: resumeAll };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
  window.addEventListener("pagehide", pauseAll);
  if (shouldPlay) {
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible") resumeAll();
    });
    window.addEventListener("focus", resumeAll);
  }
})();