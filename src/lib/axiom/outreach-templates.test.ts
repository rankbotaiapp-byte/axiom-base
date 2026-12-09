import assert from "node:assert/strict";
import test from "node:test";
import {
  PLUMBING_EMERGENCY_HERO,
  PLUMBING_OUTREACH_TEMPLATES,
  outreachTemplatesForNiche,
  plumbingCampaignTokens,
  renderPlumbingOutreach,
} from "./outreach-templates.ts";

test("plumbing templates pin the emergency cinematic and storefront copy", () => {
  const draft = outreachTemplatesForNiche("plumbing");
  assert.equal(draft, PLUMBING_OUTREACH_TEMPLATES);
  assert.match(draft.text, /it's Eric|24\/7/);
  assert.match(draft.emailSubject, /\{business\} website/);
  assert.match(draft.emailBody, /Want me to send the link over\?/);
  assert.match(draft.emailBody, /missed calls/);
  assert.ok(draft.text.includes("{url}"));
});

test("plumbing campaign tokens resolve demo URL + greet + hero", () => {
  const tokens = plumbingCampaignTokens({
    origin: "https://axiom.example",
    businessName: "Rogue Rapid Plumbing",
    leadSlug: "rogue-rapid-plumbing-medford",
    city: "Medford",
    county: "Jackson County",
  });
  assert.equal(tokens.heroPath, PLUMBING_EMERGENCY_HERO);
  assert.equal(tokens.video, `https://axiom.example${PLUMBING_EMERGENCY_HERO}`);
  assert.match(tokens.url, /^https:\/\/axiom\.example\/\?/);
  assert.match(tokens.url, /niche=plumbing/);
  assert.match(tokens.url, /b=rogue-rapid-plumbing-medford/);
  assert.match(tokens.url, /greet=1/);
  assert.match(tokens.url, /hero=%2Fmedia%2Faxio-plumber-hero\.mp4/);
  const sms = renderPlumbingOutreach("sms", tokens);
  assert.match(sms.body, /Rogue Rapid Plumbing/);
  assert.match(sms.body, /Eric here/);
  assert.match(sms.body, /15-sec look/);
});