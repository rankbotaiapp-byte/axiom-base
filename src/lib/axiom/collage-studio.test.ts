import assert from "node:assert/strict";
import test from "node:test";
import {
  appendFunnelLinkToCaption,
  collageAttributionFromFunnelUrl,
  collageAttributionToIntakeAnswers,
  collageFunnelUrl,
  linkSafeSocialCaption,
} from "./collage-studio.ts";

test("collageFunnelUrl keeps UTMs and adds optional service + post_id", () => {
  const url = collageFunnelUrl("https://www.rankbotapp.com", {
    target: { kind: "tenant", slug: "miller-plumbing", label: "Miller" },
    sheetId: "plumbing2",
    tileId: "plumbing2_r0_c2",
    postHash: "hash_abc1234567",
    bookPath: "miller-plumbing/book",
    service: "drain-cleaning",
    postId: "soc_post_1",
  });
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get("utm_source"), "collage_autopilot");
  assert.equal(parsed.searchParams.get("utm_medium"), "social");
  assert.equal(parsed.searchParams.get("utm_campaign"), "plumbing2");
  assert.equal(parsed.searchParams.get("tile_id"), "plumbing2_r0_c2");
  assert.equal(parsed.searchParams.get("collage_hash"), "hash_abc1234567");
  assert.equal(parsed.searchParams.get("service"), "drain-cleaning");
  assert.equal(parsed.searchParams.get("post_id"), "soc_post_1");
});

test("linkSafeSocialCaption preserves collage_hash query when caption is long", () => {
  const funnel =
    "https://www.rankbotapp.com/t/miller-plumbing?utm_source=collage_autopilot&utm_medium=social&utm_campaign=plumbing2&tile_id=plumbing2_r0_c2&collage_hash=hash_abc1234567890";
  const body = `${"Tankless swap with proof details. ".repeat(12)}Text CHECK to 541-555-0199 for booking.`;
  const out = linkSafeSocialCaption(body, funnel, 420);
  assert.ok(out.length <= 420);
  assert.ok(out.endsWith(funnel) || out.includes("collage_hash=hash_abc1234567890"));
  assert.ok(!out.includes("541-555-0199"));
});

test("linkSafeSocialCaption keeps service and post_id query params when trimming", () => {
  const funnel =
    "https://www.rankbotapp.com/t/miller-plumbing?utm_source=collage_autopilot&utm_medium=social&utm_campaign=plumbing2&tile_id=plumbing2_r0_c2&collage_hash=hash_abc1234567890&service=drain-cleaning&post_id=soc_post_88";
  const body = `${"Proof line with extra detail for the feed. ".repeat(14)}Call 541-555-0111.`;
  const out = linkSafeSocialCaption(body, funnel, 420);
  assert.ok(out.length <= 420);
  assert.match(out, /service=drain-cleaning/);
  assert.match(out, /post_id=soc_post_88/);
  assert.match(out, /collage_hash=hash_abc1234567890/);
});

test("appendFunnelLinkToCaption delegates to link-safe trimmer", () => {
  const funnel =
    "https://example.com/t/x?utm_source=collage_autopilot&collage_hash=abc1234567890";
  const caption = appendFunnelLinkToCaption("Short proof caption.", funnel);
  assert.equal(caption, `Short proof caption. ${funnel}`);
});

test("collage attribution round-trips into intake answers", () => {
  const funnel = collageFunnelUrl("https://www.rankbotapp.com", {
    target: { kind: "tenant", slug: "miller-plumbing", label: "Miller" },
    sheetId: "plumbing2",
    tileId: "plumbing2_r0_c2",
    postHash: "hash_abc",
    service: "emergency",
    postId: "post_99",
  });
  const attr = collageAttributionFromFunnelUrl(funnel);
  const answers = collageAttributionToIntakeAnswers(attr);
  assert.equal(answers.utm_source, "collage_autopilot");
  assert.equal(answers.tile_id, "plumbing2_r0_c2");
  assert.equal(answers.collage_hash, "hash_abc");
  assert.equal(answers.service, "emergency");
  assert.equal(answers.post_id, "post_99");
});