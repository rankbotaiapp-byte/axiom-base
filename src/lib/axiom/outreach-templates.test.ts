import assert from "node:assert/strict";
import test from "node:test";
import {
  PLUMBING_EMERGENCY_HERO,
  PLUMBING_OFFER_HOOK,
  PLUMBING_OUTREACH_TEMPLATES,
  outreachTemplatesForNiche,
  plumbingCampaignTokens,
  renderPlumbingOutreach,
} from "./outreach-templates.ts";

test("plumbing templates pin the emergency cinematic and storefront copy", () => {
  const draft = outreachTemplatesForNiche("plumbing");
  assert.equal(draft, PLUMBING_OUTREACH_TEMPLATES);
  assert.match(draft.text, /24\/7 AI booking/);
  // Risk reversal on every touch: $1 until a real booked job, then monthly or lifetime.
  assert.ok(draft.text.includes(PLUMBING_OFFER_HOOK));
  assert.match(draft.emailBody, /\$1 for 14 days, or until Axiom books you a real job/);
  assert.match(draft.emailBody, /\$150\/month flat, or \$1,500 once to own it forever/);
  assert.match(draft.emailBody, /1-tap approval/);
  // Touch 1 leads with the personalized preview link.
  assert.ok(draft.text.indexOf("{url}") < draft.text.indexOf("$1"));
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
  assert.match(tokens.url, /trade=plumbing/);
  assert.match(tokens.url, /b=Rogue\+Rapid\+Plumbing/);
  assert.match(tokens.url, /greet=1/);
  assert.match(tokens.url, /hero=%2Fmedia%2Faxio-plumber-hero\.mp4/);
  const sms = renderPlumbingOutreach("sms", tokens);
  assert.match(sms.body, /Rogue Rapid Plumbing/);
  assert.match(sms.body, /axio-plumber-hero\.mp4/);
  assert.match(sms.body, /24\/7/);
  assert.match(sms.body, /\$1 for 14 days or until it books you a real job/);
});
