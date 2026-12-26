import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { CUSTOM_LEAD_HEROES, findCustomLeadHero, heroNameKey, publicHeroUrl } from "./custom-lead-heroes.ts";
import { resolveLeadHero } from "./lead-hero.ts";

const cases: [string, string, string][] = [
  ["Eagar Plumbing, LLC", "(541) 773-6696", "/media/eagar-plumbing.png"],
  ["Eagle Plumbing NW", "(541) 778-3454", "/media/eagle-plumbing.png"],
  ["Brooks Plumbing", "(541) 531-0664", "/media/brooks-plumbing.png"],
  ["Hukill's Inc.", "(541) 734-9000", "/media/hukills-plumbing.png"],
  ["Tankersley Plumbing LLC", "(541) 879-3777", "/media/tankersley-plumbing.png"],
  ["HD Plumbing", "(541) 646-0407", "/media/hd-business.png"],
];

test("each assigned plumber resolves by phone and by name", () => {
  for (const [name, phone, still] of cases) {
    assert.equal(findCustomLeadHero({ phone })?.stillUrl, still, phone);
    assert.equal(findCustomLeadHero({ businessName: name })?.stillUrl, still, name);
    assert.equal(findCustomLeadHero({ phone: `+1${phone.replace(/\D/g, "")}` })?.stillUrl, still);
  }
  assert.equal(findCustomLeadHero({ phone: "541-323-3000" })?.key, "hukills-plumbing");
  assert.equal(findCustomLeadHero({ businessName: "Hukills" })?.key, "hukills-plumbing");
});

test("every ready hero ships as a real PNG under public/media", () => {
  for (const entry of CUSTOM_LEAD_HEROES.filter((e) => e.ready)) {
    assert.ok(existsSync(join(process.cwd(), "public", entry.stillUrl)), entry.stillUrl);
  }
});

test("Southern Oregon Plumbing slot is reserved but stays off until its file lands", () => {
  const slot = CUSTOM_LEAD_HEROES.find((e) => e.key === "southern-oregon-plumbing");
  assert.ok(slot);
  assert.equal(slot.ready, false);
  assert.equal(slot.stillUrl, "/media/southern-oregon-plumbing.png");
  assert.equal(findCustomLeadHero({ businessName: "Southern Oregon Plumbing", phone: "(541) 499-5565" }), null);
});

test("unlisted plumbers and near-miss names fall through to the lit-van default", () => {
  assert.equal(findCustomLeadHero({ businessName: "Ace Plumbing", phone: "(541) 555-0100" }), null);
  assert.equal(findCustomLeadHero({ businessName: "Eagle Plumbing" }), null);
  assert.equal(findCustomLeadHero({}), null);
  const hero = resolveLeadHero({ leadSlug: "ace-plumbing", niche: "plumbing", businessName: "Ace Plumbing" });
  assert.notEqual(hero.source, "custom");
});

test("resolveLeadHero returns the assigned still as a custom hero", () => {
  const hero = resolveLeadHero({ leadSlug: "brooks-plumbing", niche: "plumbing", businessName: "Brooks Plumbing", phone: "5415310664" });
  assert.equal(hero.source, "custom");
  assert.equal(hero.stillUrl, "/media/brooks-plumbing.png");
  assert.equal(hero.overlay, true);
});

test("name keys drop punctuation and entity suffixes", () => {
  assert.equal(heroNameKey("Eagar Plumbing, LLC"), "eagar plumbing");
  assert.equal(heroNameKey("Hukill’s Inc."), "hukills");
});

test("hero URLs only go out from a public https origin", () => {
  assert.equal(publicHeroUrl("https://rankbotapp.com/", "/media/hd-business.png"), "https://rankbotapp.com/media/hd-business.png");
  assert.equal(publicHeroUrl("http://localhost:3000", "/media/hd-business.png"), "");
  assert.equal(publicHeroUrl("https://localhost:3000", "/media/hd-business.png"), "");
});
