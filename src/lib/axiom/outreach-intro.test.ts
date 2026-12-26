import assert from "node:assert/strict";
import test from "node:test";
import { spokenBusinessName } from "./outreach-business-speech.ts";
import { mergeOutreachEmailHtml, renderOutreachIntroVideoCardHtml } from "./outreach-email-html.ts";
import { extractOutreachPreviewUrl, withOutreachIntroAutoplay } from "./outreach-intro-url.ts";

test("spokenBusinessName strips LLC suffix", () => {
  assert.equal(spokenBusinessName("Apex Plumbing LLC"), "Apex Plumbing");
});

test("withOutreachIntroAutoplay adds greet and autoplay_intro", () => {
  const out = withOutreachIntroAutoplay("https://rankbotapp.com/t/acme?niche=plumbing");
  const url = new URL(out);
  assert.equal(url.searchParams.get("autoplay_intro"), "1");
  assert.equal(url.searchParams.get("greet"), "1");
});

test("extractOutreachPreviewUrl finds tenant preview link in body", () => {
  const body = "P.S. https://rankbotapp.com/t/acme-plumbing?niche=plumbing";
  assert.match(extractOutreachPreviewUrl(body), /acme-plumbing/);
});

test("intro video card html uses anchor thumbnail not video tag", () => {
  const html = renderOutreachIntroVideoCardHtml({
    businessName: "Apex Plumbing",
    watchUrl: "https://rankbotapp.com/t/acme?autoplay_intro=1",
    posterUrl: "https://rankbotapp.com/media/axiom-intro-outreach-poster.jpg",
  });
  assert.match(html, /<a href=/);
  assert.match(html, /Built for Apex Plumbing/);
  assert.doesNotMatch(html, /<video/);
});

test("Touch 1 HTML card still wires the intro player when the plain-text body is low-link", () => {
  const html = mergeOutreachEmailHtml({
    body: "Hey Dana,\n\nQuick test for Apex Plumbing in Medford: $1 for 2 weeks — or until Axiom proves itself.\n\nWant me to pull up your plumbing preview link?\n\n— Eric\nAxiom by Gear Guardian | rankbotapp.com\n8777 West Evans Creek Rd, Rogue River, OR 97537",
    businessName: "Apex Plumbing",
    previewUrl: "https://rankbotapp.com/?niche=plumbing&biz=Apex+Plumbing",
    origin: "https://rankbotapp.com",
  });
  assert.match(html, /axiom-intro-outreach-poster\.jpg/);
  assert.match(html, /autoplay_intro=1/);
  assert.match(html, /\$1 for 2 weeks/);
  assert.doesNotMatch(html, /<video/);
});