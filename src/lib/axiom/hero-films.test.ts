import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { CATALOG, catalogFilmUrl, tradeLoopUrl } from "../../config/catalog.ts";
import { heroLibraryItems } from "./hero-library.ts";
import { AUTO_HERO_SRC, AUTO_REPAIR_SRC, swapMissingAutoHero } from "./auto-sequence.ts";
import { PHOTO_REELS, resolveHeroMedia } from "./media.ts";
import {
  ANIMATION_MP4_FILES,
  BROWSER_LOG_ORDER,
  HERO_MP4_FILES,
  UNIVERSAL_FALLBACK,
  abyssalTelemetry,
  applyBrowserFilmOverride,
  catalogChoices,
  filmMatchingText,
  heroStem,
  heroTelemetryOrder,
  heroVideoList,
  isCatalogHeroUrl,
  isOtterHeroFilm,
  isSharkHeroFilm,
  nextReelIndex,
  resolveNicheFilm,
} from "./hero-films.ts";

describe("hero film directory", () => {
  it("lists only *-hero-animation.mp4 files matching the catalog", () => {
    const dir = fileURLToPath(new URL("../../../public/media", import.meta.url));
    const onDisk = readdirSync(dir)
      .filter((file) => /^[a-z0-9]+(?:-[a-z0-9]+)*-hero-animation\.mp4$/i.test(file))
      .sort();
    assert.deepEqual([...ANIMATION_MP4_FILES].sort(), onDisk);
    assert.deepEqual([...HERO_MP4_FILES].sort(), onDisk);
    assert.equal(CATALOG.length, 23);
    assert.equal(onDisk.includes("otter-hero-animation.mp4"), false);
    assert.equal(onDisk.includes("shark-hero-animation.mp4"), false);
    assert.equal(isOtterHeroFilm("/media/otter-hero-animation.mp4"), true);
    assert.equal(isSharkHeroFilm("/media/shark-hero-animation.mp4?v=2"), true);
    assert.equal(isSharkHeroFilm("/media/abyssal-hero-loop.mp4"), true);
    assert.equal(isSharkHeroFilm("/media/otter-hero-animation.mp4"), false);
    assert.deepEqual(abyssalTelemetry(42.4318, -123.1709).slice(0, 2), ["DEPTH 1,243 m", "WATER TEMP 4.2 °C"]);
    assert.match(abyssalTelemetry()[2] ?? "", /COORDS/);
    assert.equal(
      catalogChoices("auto").some((row) => row.url.endsWith("/otter-hero-animation.mp4")),
      false,
    );
    assert.equal(isCatalogHeroUrl("/media/heroes/auto-repair.mp4"), false);
    assert.equal(isCatalogHeroUrl("/media/master-defaults/otter-loop.mp4"), true);
    assert.equal(isCatalogHeroUrl("/media/infrastructure-hero-animation.mp4"), true);
    assert.equal(isCatalogHeroUrl("/media/auto/hero-animation.mp4"), true);
    assert.equal(heroStem("infrastructure-hero-animation.mp4"), "infrastructure hero animation");
  });

  it("keeps the named animations on their niches", () => {
    assert.equal(resolveNicheFilm("electrical"), tradeLoopUrl("electrical"));
    assert.equal(resolveNicheFilm("auto"), tradeLoopUrl("auto"));
    assert.equal(resolveNicheFilm("barber"), tradeLoopUrl("barber"));
    assert.equal(filmMatchingText("Main Street Plumbing"), tradeLoopUrl("plumbing"));
    assert.equal(catalogChoices("auto")[0]?.url, tradeLoopUrl("auto"));
    assert.ok(catalogChoices("barber").length > 0);
    assert.equal(UNIVERSAL_FALLBACK, catalogFilmUrl("contractor"));
  });

  it("lets a shop upload or a tenant pin beat the niche film and a browser override", () => {
    const upload = "/api/hero-video/shop_1?v=2";
    const pin = "/media/plumbers-hero-animation.mp4";
    const nicheFilm = "/media/infrastructure-hero-animation.mp4";
    const browserPick = "/media/infrastructure-hero-animation.mp4";
    assert.equal(resolveHeroMedia({ niche: "electrical", heroImageUrl: "", heroVideoUrl: upload }).videoUrl, upload);
    assert.equal(resolveHeroMedia({ niche: "electrical", heroImageUrl: "", heroVideoUrl: pin }).videoUrl, pin);
    assert.equal(applyBrowserFilmOverride(upload, nicheFilm, browserPick), upload);
    assert.equal(applyBrowserFilmOverride(pin, nicheFilm, browserPick), pin);
    assert.equal(applyBrowserFilmOverride(nicheFilm, nicheFilm, browserPick), browserPick);
  });

  it("plays saved lines, then GPU, frame rate, link, and engine", () => {
    assert.deepEqual(heroTelemetryOrder(["  Lane open  ", "", "Second"]), ["Lane open", "Second", ...BROWSER_LOG_ORDER]);
  });

  it("keeps the timed auto reel on auto-hero-animation", () => {
    const missing = {
      dataset: {} as DOMStringMap,
      currentSrc: "",
      src: "/media/infrastructure-hero-animation.mp4",
      play() {
        return Promise.resolve();
      },
    };
    swapMissingAutoHero(missing as unknown as HTMLVideoElement);
    assert.equal(missing.src, AUTO_REPAIR_SRC);
    assert.equal(AUTO_HERO_SRC, AUTO_REPAIR_SRC);
  });

  it("accepts one film or a rotation and advances on ended", () => {
    assert.deepEqual(heroVideoList(PHOTO_REELS[0]), [PHOTO_REELS[0]]);
    assert.equal(nextReelIndex(0, 3), 1);
    assert.equal(nextReelIndex(2, 3), 0);
  });

  it("offers every active animation in the admin dropdown", () => {
    const choices = catalogChoices("electrical").map((row) => row.url);
    assert.equal(choices[0], tradeLoopUrl("electrical"));
    assert.equal(choices.length, heroLibraryItems().length);
  });
});
