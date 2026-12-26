import assert from "node:assert/strict";
import test from "node:test";
import {
  CONVERSION_NICHES,
  FOLLOW_UP_MAX_WORDS,
  SMS_SEGMENT_CHARS,
  TOUCH1_MAX_WORDS,
  buildOutreachFollowUp,
  buildOutreachFollowUpSms,
  buildOutreachTouch1,
  buildOutreachTouch1Sms,
  buildTenantMissedCallSms,
  buildTenantReactivationSms,
  buildTenantSocialProofCaption,
  daysSinceJob,
  formatCaptionPhone,
  isGsmAscii,
  isReactivationDue,
  normalizeConversionNiche,
  toGsmAscii,
  wordCount,
} from "./conversion-copy.ts";

const LONG_NAME = "Cascade Emergency Plumbing — Drain & Rooter Specialists of the Greater Portland Metro Area LLC";

test("toGsmAscii strips emoji, curly quotes, em dashes, and extension chars", () => {
  const out = toGsmAscii("Bob’s “Best” Pipes — 24/7 \u{1F6BF} [fast] ~ ok…");
  assert.equal(out, `Bob's "Best" Pipes - 24/7 fast ok...`);
  assert.ok(isGsmAscii(out));
});

test("niche normalization covers every hook family", () => {
  assert.equal(normalizeConversionNiche("Emergency Plumbing"), "plumbing");
  assert.equal(normalizeConversionNiche("electrician"), "electrical");
  assert.equal(normalizeConversionNiche("barber shop"), "barber");
  assert.equal(normalizeConversionNiche("Auto repair"), "auto");
  assert.equal(normalizeConversionNiche("Tattoo studio"), "tattoo");
  assert.equal(normalizeConversionNiche("landscaping"), "default");
});

test("Touch 1 is plain ASCII, proof-first, and low-link", () => {
  for (const niche of CONVERSION_NICHES) {
    const touch = buildOutreachTouch1({
      businessName: LONG_NAME,
      firstName: "Dana Smith",
      city: "Portland",
      niche,
      demoUrl: "https://rankbotapp.com/t/cascade-plumbing?preview=true",
      leadId: "lead_test",
    });
    assert.ok(wordCount(touch.text) <= TOUCH1_MAX_WORDS, `${niche}: ${wordCount(touch.text)} words`);
    assert.ok(isGsmAscii(touch.text), niche);
    assert.ok(isGsmAscii(touch.subject), niche);
    assert.doesNotMatch(touch.text, /<[a-z]/i);
    assert.match(touch.text, /^Hey Dana,/);
    assert.match(touch.text, /40-second walkthrough/);
    assert.match(touch.text, /https:\/\/rankbotapp\.com\/t\/cascade-plumbing/);
    assert.match(touch.subject, /Quick preview for .+ in Portland/);
  }
});

test("Follow-up is <= 70 words with ROI framing and preview link", () => {
  for (const niche of CONVERSION_NICHES) {
    const touch = buildOutreachFollowUp({
      businessName: LONG_NAME,
      firstName: "",
      niche,
      demoUrl: "https://rankbotapp.com/t/cascade-plumbing",
      leadId: "lead_test",
    });
    assert.ok(wordCount(touch.text) <= FOLLOW_UP_MAX_WORDS, `${niche}: ${wordCount(touch.text)} words`);
    assert.ok(isGsmAscii(touch.text));
    if (niche === "plumbing") assert.match(touch.text, /\$1 for 2 weeks/);
    else assert.match(touch.text, /full year/);
    assert.match(touch.text, /\/t\/cascade-plumbing/);
  }
});

test("SMS outreach variants keep follow-ups within one segment before the link", () => {
  const url = "https://rankbotapp.com/t/x";
  for (const niche of CONVERSION_NICHES) {
    const a = buildOutreachTouch1Sms({
      businessName: LONG_NAME,
      firstName: "Dana",
      city: "Portland",
      niche,
      demoUrl: url,
      leadId: "lead_test",
    });
    const b = buildOutreachFollowUpSms({ businessName: LONG_NAME, firstName: "Dana", niche, demoUrl: url, leadId: "lead_test" });
    assert.ok(isGsmAscii(a));
    assert.match(a, /\$1 for 2 weeks or until it proves itself/);
    assert.doesNotMatch(a, /https:\/\//);
    assert.ok(isGsmAscii(b));
    assert.ok(b.endsWith(url), b);
    assert.ok(b.length - url.length <= SMS_SEGMENT_CHARS, `${niche}: ${b.length - url.length}`);
  }
});

test("missed-call rescue SMS matches the script and fits 160 chars", () => {
  // Canonical script is 156 chars before the name, so only a tiny name keeps it verbatim.
  assert.equal(
    buildTenantMissedCallSms({ tenantName: "Ace" }),
    "Hey, sorry we missed your call at Ace - we're on a job site right now. Need urgent help today or want a quick quote? Reply 1 for today or 2 for next available.",
  );
  const short = buildTenantMissedCallSms({ tenantName: "Cascade Electric" });
  assert.match(short, /at Cascade Electric - we're on a job site/);
  const long = buildTenantMissedCallSms({ tenantName: `${LONG_NAME} \u{1F527}` });
  for (const text of [short, long]) {
    assert.ok(text.length <= SMS_SEGMENT_CHARS, `${text.length}: ${text}`);
    assert.ok(isGsmAscii(text));
    assert.match(text, /^(Hey, s|S)orry we missed your call at /);
    assert.match(text, /Reply 1 for today or 2 for next available\.$/);
  }
});

test("reactivation SMS fits 160 chars for long inputs", () => {
  const text = buildTenantReactivationSms({
    customerFirst: "Jordan Lee",
    ownerName: "Marisol",
    tenantName: LONG_NAME,
    lastService: "tankless water heater install and descale",
  });
  assert.ok(text.length <= SMS_SEGMENT_CHARS, `${text.length}: ${text}`);
  assert.ok(isGsmAscii(text));
  assert.match(text, /^Hi Jordan/);
  assert.match(text, /Reply YES/);
  const bare = buildTenantReactivationSms({ tenantName: "Fade Lab", niche: "barber" });
  assert.match(bare, /cut/);
});

test("social proof caption has hook -> proof -> CHECK CTA", () => {
  const caption = buildTenantSocialProofCaption({
    tenantName: "Cascade Plumbing",
    city: "Salem",
    niche: "plumbing",
    tenantPhone: formatCaptionPhone("+15035550100"),
    proofSummary: "Swapped a failed 50-gal water heater in 3 hours.",
    bookUrl: "https://rankbotapp.com/t/cascade-plumbing",
  });
  const parts = caption.split("\n\n");
  assert.match(parts[0], /^Salem homeowners: /);
  assert.match(parts[1], /^Proof of work: Swapped a failed 50-gal water heater in 3 hours - done by Cascade Plumbing\.$/);
  assert.match(parts[2], /^Text CHECK to 503-555-0100 /);
  assert.ok(caption.length <= 420);
  assert.ok(isGsmAscii(caption));
});

test("reactivation due at >= 180 days", () => {
  const now = new Date("2026-11-28T12:00:00Z");
  assert.equal(isReactivationDue("2026-06-01T12:00:00Z", now), true);
  assert.equal(isReactivationDue("2026-10-01T12:00:00Z", now), false);
  assert.equal(daysSinceJob("not a date", now), -1);
  assert.equal(isReactivationDue(null, now), false);
});

test("shortBusinessName drops taglines and legal suffixes", async () => {
  const { shortBusinessName } = await import("./conversion-copy.ts");
  assert.equal(shortBusinessName(LONG_NAME), "Cascade Emergency Plumbing");
  assert.equal(shortBusinessName("Fade Lab, LLC"), "Fade Lab");
  assert.equal(shortBusinessName("Rivera Electric LLC"), "Rivera Electric");
});

test("every cold touch hits loss, already-built proof, and the $1 / flat-price wedge", async () => {
  const cc = await import("./conversion-copy.ts");
  const url = "https://rankbotapp.com/t/cascade-plumbing";
  for (const niche of CONVERSION_NICHES) {
    const args = { businessName: LONG_NAME, firstName: "Dana", city: "Salem", niche, demoUrl: url, leadId: "lead_test" };
    const t1 = cc.buildOutreachTouch1(args);
    const t2 = cc.buildOutreachFollowUp(args);
    const t3 = cc.buildOutreachTouch3(args);
    if (niche === "plumbing") {
      assert.match(t1.text, /\$1 for 2 weeks/);
      assert.match(t2.text, /\$1 for 2 weeks/);
      assert.match(t3.text, /48 hours/);
      assert.match(t1.text, /https:\/\/rankbotapp\.com\/t\/cascade-plumbing/);
    } else {
      assert.match(t1.text, /\$1 for 2 weeks/, niche);
      assert.match(t1.text, /today's weather, season, and time/, niche);
      assert.match(t2.text, /full year/);
      assert.match(t3.text, /about \$[\d,]+ per /);
    }
    assert.match(t2.text, /\$150\/mo flat/);
    assert.ok(wordCount(t3.text) <= FOLLOW_UP_MAX_WORDS, `${niche} t3: ${wordCount(t3.text)}`);
    for (const t of [t2, t3]) {
      assert.ok(isGsmAscii(t.text) && isGsmAscii(t.subject));
      assert.ok(t.text.includes(url), `${niche}: link missing`);
    }
    const sms1 = cc.buildOutreachTouch1Sms(args);
    assert.ok(isGsmAscii(sms1));
    assert.doesNotMatch(sms1, /https:\/\//);
    assert.match(sms1, /\$1 for 2 weeks/);
    for (const sms of [cc.buildOutreachFollowUpSms(args), cc.buildOutreachTouch3Sms(args)]) {
      assert.ok(isGsmAscii(sms));
      assert.ok(sms.endsWith(url), sms);
      assert.ok(sms.length - url.length <= SMS_SEGMENT_CHARS, `${niche}: ${sms.length - url.length}`);
    }
  }
  assert.equal(cc.weeklyLoss({ jobValue: 450 }), "$1,350");
});

test("Touch 1 email greets first name or team and fills business tokens", () => {
  const touch = buildOutreachTouch1({
    businessName: "Rogue Valley Plumbing",
    firstName: "Mike",
    city: "Medford",
    niche: "electrical",
    demoUrl: "https://rankbotapp.com/t/rogue",
    leadId: "lead_1",
  });
  assert.match(touch.text, /^Hey Mike,/);
  assert.match(touch.text, /Rogue Valley Plumbing/);
  assert.doesNotMatch(touch.text, /\{businessName\}|\{owner\}|undefined/);
  const empty = buildOutreachTouch1({
    businessName: "  ",
    firstName: "Mike",
    niche: "electrical",
    demoUrl: "https://rankbotapp.com/t/x",
    leadId: "lead_2",
  });
  assert.match(empty.text, /^Hey Mike,/);
});

test("outbound SMS keeps the STOP compliance footer after conversion copy", async () => {
  const { finalizeOutreachBody, SMS_TCPA_FOOTER } = await import("./legal-notices.ts");
  const cc = await import("./conversion-copy.ts");
  const args = { businessName: LONG_NAME, firstName: "Dana", niche: "plumbing", demoUrl: "https://rankbotapp.com/t/x" };
  for (const body of [cc.buildOutreachTouch1Sms(args), cc.buildOutreachFollowUpSms(args), cc.buildOutreachTouch3Sms(args)]) {
    const sent = finalizeOutreachBody(body, "sms");
    assert.ok(sent.endsWith(SMS_TCPA_FOOTER), sent);
    assert.match(sent, /Reply STOP to opt out/);
  }
});
