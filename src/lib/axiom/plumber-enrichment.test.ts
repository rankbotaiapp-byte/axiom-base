import assert from "node:assert/strict";
import test from "node:test";
import { outreachStatusSources } from "./lead-hero-routing.ts";
import { mergeOutreachEmailHtml } from "./outreach-email-html.ts";
import {
  assessPhotoQuality,
  DEFAULT_PLUMBER_HERO_STILL,
  ENRICH_BATCH_DEFAULT,
  ENRICH_BATCH_MAX,
  isPlumbingLead,
  orderPhotoCandidates,
  parseEnrichLimit,
  parseEnrichSlug,
  placeNameMatches,
  plumberEmailHeroUrl,
  rankPlacesPhotos,
  type PhotoMetrics,
} from "./plumber-enrichment.ts";

const truckPhoto: PhotoMetrics = {
  width: 1920,
  height: 1080,
  bytes: 136_091,
  mime: "image/jpeg",
  entropy: 7.01,
  sharpness: 0.63,
  opaque: true,
};

test("a sharp landscape truck photo passes the quality gate", () => {
  assert.deepEqual(assessPhotoQuality(truckPhoto), { ok: true });
});

test("blurry, flat, small, portrait and transparent images fall back", () => {
  const cases: Array<[Partial<PhotoMetrics>, RegExp]> = [
    [{ sharpness: 0.31 }, /blurry/],
    [{ entropy: 0.65 }, /flat graphic/],
    [{ entropy: 6.32 }, /flat graphic/],
    [{ width: 640, height: 360 }, /too small/],
    [{ width: 1343, height: 1424 }, /not landscape/],
    [{ opaque: false }, /transparent/],
    [{ mime: "image/svg+xml" }, /unsupported type/],
    [{ bytes: 4_000 }, /file too small/],
  ];
  for (const [patch, reason] of cases) {
    const verdict = assessPhotoQuality({ ...truckPhoto, ...patch });
    assert.equal(verdict.ok, false, JSON.stringify(patch));
    if (!verdict.ok) assert.match(verdict.reason, reason);
  }
});

test("enrichment limit defaults to 20 and caps at 50", () => {
  assert.equal(parseEnrichLimit(undefined), ENRICH_BATCH_DEFAULT);
  assert.equal(parseEnrichLimit("abc"), ENRICH_BATCH_DEFAULT);
  assert.equal(parseEnrichLimit("0"), ENRICH_BATCH_DEFAULT);
  assert.equal(parseEnrichLimit("5"), 5);
  assert.equal(parseEnrichLimit(500), ENRICH_BATCH_MAX);
});

test("enrichment slug scopes a canary to one lead_slug", () => {
  assert.equal(parseEnrichSlug("stedfast-plumbing-drain"), "stedfast-plumbing-drain");
  assert.equal(parseEnrichSlug("/t/Stedfast-Plumbing-Drain?greet=1"), "stedfast-plumbing-drain");
  assert.equal(parseEnrichSlug(" not a slug! "), "notaslug");
  assert.equal(parseEnrichSlug(undefined), "");
});

test("plumbing leads are matched by niche or trade type", () => {
  assert.equal(isPlumbingLead("plumbing"), true);
  assert.equal(isPlumbingLead("", "Emergency Plumber"), true);
  assert.equal(isPlumbingLead("hvac", "electrical"), false);
});

test("photo candidates keep dataset first, https only, deduped and capped", () => {
  const out = orderPhotoCandidates(
    {
      dataset: ["https://cdn.example.net/truck.jpg", "http://insecure.example.net/a.jpg"],
      website: ["https://cdn.example.net/truck.jpg", "https://site.example.net/shop.jpg"],
    },
    5,
  );
  assert.deepEqual(out, ["https://cdn.example.net/truck.jpg", "https://site.example.net/shop.jpg"]);
});

test("Places photos: large landscape only, biggest first", () => {
  const ranked = rankPlacesPhotos([
    { name: "places/a/photos/small", widthPx: 400, heightPx: 300 },
    { name: "places/a/photos/portrait", widthPx: 1200, heightPx: 1600 },
    { name: "places/a/photos/big", widthPx: 4032, heightPx: 3024 },
    { name: "places/a/photos/mid", widthPx: 1600, heightPx: 900 },
  ]);
  assert.deepEqual(
    ranked.map((p) => p.name),
    ["places/a/photos/big", "places/a/photos/mid"],
  );
});

test("Places match requires the lead's distinctive name words", () => {
  assert.equal(placeNameMatches("Brooks Plumbing LLC", "Brooks Plumbing & Drain"), true);
  assert.equal(placeNameMatches("Eagle Rock Plumbing", "Eagle Rock Plumbing Co."), true);
  assert.equal(placeNameMatches("Brooks Plumbing LLC", "Roto-Rooter Plumbing & Water Cleanup"), false);
  assert.equal(placeNameMatches("Plumbing Services LLC", "Plumbing Services Inc"), false);
});

test("email hero: upgraded hero for custom, default axio-plumber-hero otherwise", () => {
  const origin = "https://rankbotapp.com";
  assert.deepEqual(
    plumberEmailHeroUrl({ heroMode: "custom", upgradedHeroUrl: "https://cdn.supabase.co/hero.webp", origin }),
    { mode: "custom", url: "https://cdn.supabase.co/hero.webp" },
  );
  assert.deepEqual(plumberEmailHeroUrl({ heroMode: "custom", upgradedHeroUrl: "", origin }), {
    mode: "default",
    url: `${origin}${DEFAULT_PLUMBER_HERO_STILL}`,
  });
  assert.deepEqual(plumberEmailHeroUrl({ heroMode: "default", upgradedHeroUrl: null, origin: "http://localhost:3000" }), {
    mode: "default",
    url: "",
  });
});

test("email card uses the per-lead hero and still links to the live demo", () => {
  const html = mergeOutreachEmailHtml({
    body: "Hey Brooks Plumbing team,\n\nYour preview: https://rankbotapp.com/t/brooks-plumbing?niche=plumbing",
    businessName: "Brooks Plumbing",
    previewUrl: "https://rankbotapp.com/t/brooks-plumbing?niche=plumbing",
    origin: "https://rankbotapp.com",
    posterUrl: "https://cdn.supabase.co/storage/v1/object/public/media/leads-brooks/hero.webp",
  });
  assert.match(html, /leads-brooks\/hero\.webp/);
  assert.doesNotMatch(html, /axiom-intro-outreach-poster\.jpg/);
  assert.match(html, /href="https:\/\/rankbotapp\.com\/t\/brooks-plumbing\?[^"]*autoplay_intro=1/);
});

test("email card falls back to the intro poster without an https hero", () => {
  const html = mergeOutreachEmailHtml({
    body: "Preview: https://rankbotapp.com/t/acme?niche=plumbing",
    businessName: "Acme Plumbing",
    previewUrl: "https://rankbotapp.com/t/acme?niche=plumbing",
    origin: "https://rankbotapp.com",
    posterUrl: "",
  });
  assert.match(html, /axiom-intro-outreach-poster\.jpg/);
});

test("outreach status only moves forward; suppressed is terminal", () => {
  assert.ok(outreachStatusSources("sent").includes("queued"));
  assert.ok(!outreachStatusSources("sent").includes("replied"));
  assert.ok(outreachStatusSources("replied").includes("sent"));
  assert.ok(outreachStatusSources("suppressed").includes("replied"));
  for (const target of ["queued", "sent", "replied", "suppressed"] as const) {
    assert.ok(!outreachStatusSources(target).includes("suppressed"), target);
  }
});
