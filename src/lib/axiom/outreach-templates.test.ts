import assert from "node:assert/strict";
import test from "node:test";
import {
  PLUMBING_EMERGENCY_HERO,
  PLUMBING_OUTREACH_TEMPLATES,
  outreachTemplatesForNiche,
  plumbingCampaignTokens,
  renderPlumbingOutreach,
} from "./outreach-templates.ts";

test("plumbing templates pin the emergency cinematic and proof-first copy", () => {
  const draft = outreachTemplatesForNiche("plumbing");
  assert.equal(draft, PLUMBING_OUTREACH_TEMPLATES);
  assert.match(draft.text, /\$1 for 2 weeks or until it proves itself/);
  assert.match(draft.emailSubject, /Quick preview for \{business_name\} in \{city\}/);
  assert.match(draft.emailBody, /40-second walkthrough/);
  assert.match(draft.emailBody, /\{niche_weather_example\}/);
  assert.match(draft.emailBody, /\{gap_hook\}/);
  assert.match(draft.emailBody, /\{preview_url\}/);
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
  assert.equal(tokens.preview_url, "https://axiom.example/t/rogue-rapid-plumbing-medford");
  const sms = renderPlumbingOutreach("sms", tokens);
  assert.match(sms.body, /Rogue Rapid Plumbing/);
  assert.match(sms.body, /Medford/);
  assert.match(sms.body, /\$1 for 2 weeks or until it proves itself/);
  const email = renderPlumbingOutreach("email", tokens);
  assert.match(email.subject, /Quick preview for Rogue Rapid Plumbing in Medford/);
  assert.match(email.body, /40-second walkthrough/);
  assert.match(email.body, /pre-built website for Rogue Rapid Plumbing/);
  assert.doesNotMatch(email.body, /\*\*/);
  assert.match(email.body, /https:\/\/axiom\.example\/t\/rogue-rapid-plumbing-medford/);
  assert.match(email.body, /frozen-pipe warnings|spring leak checks|sewer backups|freeze-prep/);
});

test("plumbing campaign tokens rewrite trycloudflare preview hosts to rankbotapp.com", () => {
  const tokens = plumbingCampaignTokens({
    origin: "https://eng-seconds-sufficient-activity.trycloudflare.com",
    businessName: "Accurate Plumbing",
    leadSlug: "accurate-plumbing",
    city: "Medford",
  });
  assert.equal(tokens.preview_url, "https://rankbotapp.com/t/accurate-plumbing");
});
