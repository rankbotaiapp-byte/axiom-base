import assert from "node:assert/strict";
import test from "node:test";
import {
  applyDeterministicSpintax,
  renderEmergencyPlumbingEmail,
  renderEmergencyPlumbingSms,
} from "./emergency-plumbing-outreach.ts";

const url = "https://rankbotapp.com/t/acme-plumbing?greet=1";

test("spintax is deterministic per lead id and varies across leads", () => {
  const tpl = "{Hi|Hey|Howdy} {{first_name}}, {built|made|set up} for {{company_name}}.";
  const a = applyDeterministicSpintax(tpl, "lead_abc");
  const b = applyDeterministicSpintax(tpl, "lead_abc");
  const c = applyDeterministicSpintax(tpl, "lead_def");
  const d = applyDeterministicSpintax(tpl, "lead_xyz");
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(c, d);
});

test("email 1 uses a city subject and includes the personalized preview", () => {
  const { subject, text } = renderEmergencyPlumbingEmail(1, {
    businessName: "Rogue Valley Plumbing",
    firstName: "Mike",
    city: "Medford",
    previewUrl: url,
    leadId: "lead_1",
  });
  assert.match(subject, /Quick preview for Rogue Valley Plumbing in Medford/);
  assert.match(text, /https:\/\/rankbotapp\.com\/t\/acme-plumbing/);
  assert.match(text, /40-second walkthrough/);
  assert.match(text, /\$1 for 2 weeks/);
  assert.match(text, /Hey Mike,/);
});

test("email 2 and 3 include preview url and closing subjects", () => {
  const e2 = renderEmergencyPlumbingEmail(2, {
    businessName: "Rogue Valley Plumbing",
    firstName: "Mike",
    previewUrl: url,
    leadId: "lead_2",
  });
  assert.match(e2.subject, /^re: Rogue Valley Plumbing website$/);
  assert.match(e2.text, /\$1 for 2 weeks/);
  assert.ok(e2.text.includes(url));

  const e3 = renderEmergencyPlumbingEmail(3, {
    businessName: "Rogue Valley Plumbing",
    firstName: "Mike",
    previewUrl: url,
    leadId: "lead_3",
  });
  assert.match(e3.subject, /closing Rogue Valley Plumbing preview/);
  assert.match(e3.text, /48 hours/);
  assert.ok(e3.text.includes(url));
});

test("SMS matches the proof-first offer without a raw URL", () => {
  const sms = renderEmergencyPlumbingSms({
    businessName: "Rogue Valley Plumbing",
    firstName: "Mike",
    city: "Medford",
    previewUrl: url,
    leadId: "lead_sms",
  });
  assert.match(sms, /Mike/);
  assert.match(sms, /\$1 for 2 weeks or until it proves itself/);
  assert.match(sms, /Medford plumbing shops/);
  assert.doesNotMatch(sms, /https:\/\//);
});