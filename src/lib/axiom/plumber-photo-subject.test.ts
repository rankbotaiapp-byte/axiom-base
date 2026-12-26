import assert from "node:assert/strict";
import test from "node:test";
import {
  parsePhotoSubject,
  runPhotoEnrichment,
  stockUrlPenalty,
  type CandidatePhoto,
  type EnrichmentSteps,
  type SubjectClassification,
} from "./plumber-photo-subject.ts";

const vanPhoto: CandidatePhoto = { url: "https://stedfastplumbing.com/wp-content/uploads/stedfast-van-2024.jpg", source: "website" };

function spySteps(classify: () => Promise<SubjectClassification>) {
  const calls = { classify: 0, upgrade: 0 };
  const steps: EnrichmentSteps<CandidatePhoto> = {
    classify: async () => {
      calls.classify += 1;
      return classify();
    },
    upgrade: async (photo) => {
      calls.upgrade += 1;
      return { sourceImageUrl: `${photo.url}?hosted`, upgradedHeroUrl: "https://cdn.example.com/upgraded.jpg" };
    },
  };
  return { calls, steps };
}

test("URL heuristic flags stock agencies, markers and generic trade filenames", () => {
  assert.match(stockUrlPenalty("https://cowboyplumbingllc.com/assets/hero-plumbing.webp") ?? "", /generic filename "hero-plumbing"/);
  assert.match(stockUrlPenalty("https://acme.com/wp-content/uploads/plumber-banner-1920x1080.jpg") ?? "", /generic filename/);
  assert.match(stockUrlPenalty("https://media.istockphoto.com/id/123/photo/plumber.jpg") ?? "", /stock agency host istockphoto\.com/);
  assert.match(stockUrlPenalty("https://images.unsplash.com/photo-1585704032915") ?? "", /unsplash\.com/);
  assert.match(stockUrlPenalty("https://acme.com/uploads/shutterstock_1234567.jpg") ?? "", /shutterstock/);
  assert.match(stockUrlPenalty("https://acme.com/img/stock-photo-wrench.jpg") ?? "", /"stock" marker/);
});

test("URL heuristic leaves real business photos for the vision check", () => {
  assert.equal(stockUrlPenalty(vanPhoto.url), null);
  assert.equal(stockUrlPenalty("https://grantspassplumbing.com/Grants-Pass-Plumbing-004-1920w-12-1536x1152.jpg"), null);
  assert.equal(stockUrlPenalty("https://acme.com/uploads/IMG_4821.jpg"), null);
  assert.equal(stockUrlPenalty("https://woodstockplumbing.com/uploads/our-team.jpg"), null);
  assert.equal(stockUrlPenalty("https://lh3.googleusercontent.com/p/AF1QipNx8abc=s1600"), null);
  assert.equal(stockUrlPenalty("not a url"), null);
});

test("vision answers parse to the five subjects or null", () => {
  assert.equal(parsePhotoSubject("Truck"), "truck");
  assert.equal(parsePhotoSubject(" van "), "truck");
  assert.equal(parsePhotoSubject("crew"), "team");
  assert.equal(parsePhotoSubject("STOCK"), "stock");
  assert.equal(parsePhotoSubject("landscape"), null);
});

test("vision stock verdict falls back to the default hero without calling Replicate", async () => {
  const { calls, steps } = spySteps(async () => ({ subject: "stock", reason: "staged model, studio lighting" }));
  const out = await runPhotoEnrichment({ photo: vanPhoto, noPhotoReason: "", dryRun: false }, steps);
  assert.equal(calls.classify, 1);
  assert.equal(calls.upgrade, 0);
  assert.equal(out.status, "fallback");
  assert.equal(out.heroMode, "default");
  assert.equal(out.photoSubject, "stock");
  assert.equal(out.subjectSource, "vision");
  assert.equal(out.upgradedHeroUrl, "");
  assert.match(out.detail, /stock photo \(vision: staged model/);
});

test("URL-heuristic stock skips both the vision call and Replicate", async () => {
  const { calls, steps } = spySteps(async () => ({ subject: "truck", reason: "" }));
  const stockUrl = { url: "https://cowboyplumbingllc.com/assets/hero-plumbing.webp", source: "website" as const };
  const picked = await runPhotoEnrichment({ photo: stockUrl, noPhotoReason: "", dryRun: false }, steps);
  const skipped = await runPhotoEnrichment(
    { photo: null, noPhotoReason: "no usable photo found", stockSkipped: { ...stockUrl, reason: 'generic filename "hero-plumbing"' }, dryRun: false },
    steps,
  );
  assert.deepEqual(calls, { classify: 0, upgrade: 0 });
  for (const out of [picked, skipped]) {
    assert.equal(out.status, "fallback");
    assert.equal(out.heroMode, "default");
    assert.equal(out.photoSubject, "stock");
    assert.equal(out.subjectSource, "url");
    assert.match(out.detail, /URL heuristic: generic filename/);
  }
});

test("dryRun reports the would-be outcome without vision or Replicate calls", async () => {
  const { calls, steps } = spySteps(async () => ({ subject: "truck", reason: "" }));
  const usable = await runPhotoEnrichment({ photo: vanPhoto, noPhotoReason: "", dryRun: true }, steps);
  assert.equal(usable.status, "enriched");
  assert.equal(usable.heroMode, "custom");
  assert.equal(usable.photoSubject, null);
  assert.equal(usable.subjectSource, "dry_run");
  assert.equal(usable.sourceImageUrl, vanPhoto.url);
  assert.match(usable.detail, /vision classification and upgrade skipped/);

  const stock = await runPhotoEnrichment(
    { photo: { url: "https://images.pexels.com/photos/1/plumber.jpg", source: "website" }, noPhotoReason: "", dryRun: true },
    steps,
  );
  assert.equal(stock.photoSubject, "stock");
  assert.equal(stock.subjectSource, "url");
  assert.equal(stock.heroMode, "default");
  assert.deepEqual(calls, { classify: 0, upgrade: 0 });
});

test("vision errors fall back to the default hero without calling Replicate", async () => {
  const { calls, steps } = spySteps(async () => {
    throw new Error("xAI 503 upstream unavailable");
  });
  const out = await runPhotoEnrichment({ photo: vanPhoto, noPhotoReason: "", dryRun: false }, steps);
  assert.equal(calls.upgrade, 0);
  assert.equal(out.status, "failed");
  assert.equal(out.heroMode, "default");
  assert.equal(out.photoSubject, null);
  assert.equal(out.upgradedHeroUrl, "");
  assert.match(out.detail, /^vision check failed: xAI 503/);
});

test("a vision timeout falls back to the default hero without calling Replicate", async () => {
  const { calls, steps } = spySteps(() => new Promise<SubjectClassification>(() => undefined));
  const out = await runPhotoEnrichment({ photo: vanPhoto, noPhotoReason: "", dryRun: false, visionTimeoutMs: 20 }, steps);
  assert.equal(calls.upgrade, 0);
  assert.equal(out.status, "failed");
  assert.equal(out.heroMode, "default");
  assert.match(out.detail, /vision check failed: timed out/);
});

test("a real truck verdict is upgraded and recorded with its subject", async () => {
  const { calls, steps } = spySteps(async () => ({ subject: "truck", reason: "branded van in driveway" }));
  const out = await runPhotoEnrichment({ photo: vanPhoto, noPhotoReason: "", dryRun: false }, steps);
  assert.deepEqual(calls, { classify: 1, upgrade: 1 });
  assert.equal(out.status, "enriched");
  assert.equal(out.heroMode, "custom");
  assert.equal(out.photoSubject, "truck");
  assert.equal(out.upgradedHeroUrl, "https://cdn.example.com/upgraded.jpg");
  assert.equal(out.sourceImageUrl, `${vanPhoto.url}?hosted`);
  assert.match(out.detail, /^upgraded truck photo from website/);
});

test("no photo keeps the original fallback reason", async () => {
  const { calls, steps } = spySteps(async () => ({ subject: "truck", reason: "" }));
  const out = await runPhotoEnrichment({ photo: null, noPhotoReason: "no usable photo: file too small", dryRun: false }, steps);
  assert.deepEqual(calls, { classify: 0, upgrade: 0 });
  assert.equal(out.status, "fallback");
  assert.equal(out.photoSubject, null);
  assert.equal(out.detail, "no usable photo: file too small");
});
