import assert from "node:assert/strict";
import test from "node:test";
import {
  HERO_TWIST_MAX,
  axiomUpgradePrompt,
  sanitizeHeroTwist,
  cockpitPreviewUrl,
  effectiveDailyCap,
  executiveHeadline,
  extractImageCandidates,
  isPublicWebUrl,
  isValidLeadEmail,
  nextRecommendedAction,
  normalizeWebsite,
  parseContentDraftAction,
  parseWarmupBatchSize,
  phoneTail,
  pickContentDrafts,
  renderCockpitEmail,
  smsAllowed,
  type CockpitStats,
} from "./daily-cockpit";

test("warm-up batch sizes are 10, 15 or 20 and the daily cap never exceeds 20", () => {
  assert.equal(parseWarmupBatchSize(15), 15);
  assert.equal(parseWarmupBatchSize("20"), 20);
  assert.equal(parseWarmupBatchSize(50), 10);
  assert.equal(effectiveDailyCap(35), 20);
  assert.equal(effectiveDailyCap(12), 12);
  assert.equal(effectiveDailyCap(-3), 0);
});

test("lead email validity rejects placeholders", () => {
  assert.equal(isValidLeadEmail("owner@acme-plumbing.com"), true);
  assert.equal(isValidLeadEmail("owner@example.com"), false);
  assert.equal(isValidLeadEmail("nope"), false);
  assert.equal(isValidLeadEmail(""), false);
});

test("CTA points at rankbotapp.com/t/{slug}?niche=&greet=1", () => {
  assert.equal(
    cockpitPreviewUrl("brooks-plumbing", "Emergency Plumbing"),
    "https://rankbotapp.com/t/brooks-plumbing?niche=plumbing&greet=1",
  );
});

test("email carries the exact subject, opening, CTA, hero, address and unsubscribe", () => {
  const email = renderCockpitEmail({
    businessName: "Brooks Plumbing",
    slug: "brooks-plumbing",
    niche: "plumbing",
    heroUrl: "https://cdn.test/hero.webp",
    unsubscribeUrl: "https://www.rankbotapp.com/api/unsubscribe?email=a%40b.co&token=x",
  });
  assert.equal(email.subject, "Check out your 24/7 emergency booking preview for Brooks Plumbing");
  assert.ok(
    email.text.startsWith(
      "Check out your 24/7 emergency booking preview for Brooks Plumbing—complete with an upgraded twilight hero showcase of your rig.",
    ),
  );
  assert.equal(email.ctaLabel, "Check Out Your 24/7 Emergency Booking Preview for Brooks Plumbing");
  assert.ok(email.html.includes('href="https://rankbotapp.com/t/brooks-plumbing?niche=plumbing&amp;greet=1"'));
  assert.ok(email.html.includes('src="https://cdn.test/hero.webp"'));
  assert.ok(email.html.includes("8777 West Evans Creek Rd"));
  assert.ok(email.html.includes("Gear Guardian LLC"));
  assert.ok(email.html.includes("Unsubscribe in one click"));
  assert.ok(email.text.includes("Unsubscribe (one click): https://www.rankbotapp.com/api/unsubscribe"));
});

test("email escapes the business name and drops non-https heroes", () => {
  const email = renderCockpitEmail({
    businessName: "<b>Bad</b> & Co",
    slug: "bad-co",
    heroUrl: "http://insecure.test/x.jpg",
    unsubscribeUrl: "",
  });
  assert.ok(!email.html.includes("<b>Bad</b>"));
  assert.ok(email.html.includes("&lt;b&gt;Bad&lt;/b&gt; &amp; Co"));
  assert.ok(!email.html.includes("<img"));
  assert.ok(email.text.includes('Reply "unsubscribe"'));
});

test("upgrade prompt locks preservation and the Axiom lighting", () => {
  const prompt = axiomUpgradePrompt({ businessName: "Eagle Plumbing", niche: "plumbing" });
  for (const phrase of ["Preserve every real person", "Do not add or invent mountains, forests", "#00ffcc", "#FFE500", "neon underglow", "light smoke", "twilight", "legible"]) {
    assert.ok(prompt.includes(phrase), phrase);
  }
});

test("upgrade twist is optional, sanitized, capped and comes after the preservation rules", () => {
  const plain = axiomUpgradePrompt({ businessName: "Eagle Plumbing", niche: "plumbing" });
  assert.ok(!plain.includes("styling note"));
  assert.equal(axiomUpgradePrompt({ businessName: "Eagle Plumbing", niche: "plumbing", twist: "   " }), plain);

  const twisted = axiomUpgradePrompt({ businessName: "Eagle Plumbing", niche: "plumbing", twist: "snowy evening,\n holiday lights" });
  assert.ok(twisted.includes("styling note (apply only if it does not break the rules above): snowy evening, holiday lights."));
  assert.ok(twisted.indexOf("Preserve every real person") < twisted.indexOf("styling note"));
  assert.ok(twisted.endsWith("no text overlays, no watermarks."));

  assert.equal(sanitizeHeroTwist('<script>"x"</script>`'), "script x /script");
  assert.equal(sanitizeHeroTwist(42), "");
  assert.equal(sanitizeHeroTwist("a".repeat(400)).length, HERO_TWIST_MAX);
});

test("image candidates: og:image first, skips logos, icons and tiny images", () => {
  const html = `
    <meta property="og:image" content="/img/truck.jpg">
    <img src="/assets/logo.png"><img src="https://cdn.site.com/shop-front.webp" width="1200">
    <img src="/tiny.jpg" width="40"><img src="data:image/png;base64,AAA"><img src="/x.svg">
    <img srcset="/a-400.jpg 400w, /a-1600.jpg 1600w" src="/a-400.jpg">`;
  assert.deepEqual(extractImageCandidates(html, "http://acme.com/about"), [
    "https://acme.com/img/truck.jpg",
    "https://cdn.site.com/shop-front.webp",
    "https://acme.com/a-1600.jpg",
  ]);
});

test("server fetches only public web hosts", () => {
  assert.equal(isPublicWebUrl("https://acme.com"), true);
  assert.equal(isPublicWebUrl("http://localhost:3000"), false);
  assert.equal(isPublicWebUrl("http://169.254.169.254/latest"), false);
  assert.equal(isPublicWebUrl("file:///etc/passwd"), false);
  assert.equal(normalizeWebsite("acme.com"), "https://acme.com");
  assert.equal(normalizeWebsite("10.0.0.1"), "");
});

test("SMS is hard-blocked without a live opt-in", () => {
  assert.equal(smsAllowed(null), false);
  assert.equal(smsAllowed({ revokedAt: "2026-12-01T00:00:00Z" }), false);
  assert.equal(smsAllowed({ revokedAt: null }), true);
  assert.equal(phoneTail("+1 (541) 890-8126"), "5418908126");
  assert.equal(phoneTail("123"), "");
});

const stats = (over: Partial<CockpitStats> = {}): CockpitStats => ({
  live: false,
  sentToday: 0,
  dailyCap: 20,
  emailsSent7d: 0,
  previewsOpened7d: 0,
  trialsStarted7d: 0,
  batchToday: 0,
  heroesReady: 0,
  approvedWaiting: 0,
  queuedPending: 0,
  ...over,
});

test("next action walks the four steps in order", () => {
  assert.match(nextRecommendedAction(stats()), /^Step 1/);
  assert.match(nextRecommendedAction(stats({ batchToday: 10, heroesReady: 4 })), /^Step 2: .*6 leads/);
  assert.match(nextRecommendedAction(stats({ batchToday: 10, heroesReady: 10 })), /^Step 3/);
  assert.match(nextRecommendedAction(stats({ batchToday: 10, heroesReady: 10, approvedWaiting: 8 })), /Flip to Live/);
  assert.match(nextRecommendedAction(stats({ queuedPending: 3 })), /3 emails are queued/);
  assert.match(nextRecommendedAction(stats({ sentToday: 20 })), /20 warm-up emails are out/);
  assert.match(executiveHeadline(stats({ sentToday: 4 })), /^4 \/ 20 sent today · mode: Simulation/);
});

test("content drafts stage up to 5, skip duplicates, and only publish/reject are actions", () => {
  assert.equal(pickContentDrafts([], 0).length, 5);
  assert.equal(pickContentDrafts([], 2).length, 3);
  assert.equal(pickContentDrafts([], 5).length, 0);
  const titles = pickContentDrafts([], 0).map((d) => d.title);
  assert.ok(!pickContentDrafts([titles[0]!], 0).some((d) => d.title === titles[0]));
  assert.equal(parseContentDraftAction("publish"), "publish");
  assert.equal(parseContentDraftAction("approve_all"), null);
});
