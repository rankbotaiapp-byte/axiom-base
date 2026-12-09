import assert from "node:assert/strict";
import test from "node:test";
import {
  businessNameOnFile,
  outreachBusinessDisplay,
  outreachCopyHasUnresolvedPlaceholders,
  outreachEmailOpeningLine,
  scrubUnresolvedOutreachPlaceholders,
} from "./outreach-addressing.ts";

test("businessNameOnFile preserves casing and trims only", () => {
  assert.equal(businessNameOnFile("  Rogue Valley Plumbing  "), "Rogue Valley Plumbing");
  assert.equal(businessNameOnFile(""), "");
});

test("outreachBusinessDisplay falls back to trade phrase then your shop", () => {
  assert.equal(outreachBusinessDisplay("Acme HVAC"), "Acme HVAC");
  assert.equal(outreachBusinessDisplay("", "HVAC shop"), "HVAC shop");
  assert.equal(outreachBusinessDisplay("   ", ""), "your shop");
});

test("outreach email opening uses business name on file", () => {
  assert.equal(outreachEmailOpeningLine("Stedfast Plumbing & Drain"), "Hey Stedfast Plumbing & Drain team,");
  assert.equal(
    outreachEmailOpeningLine("Cascade Emergency Plumbing - Drain & Rooter Specialists LLC"),
    "Hey Cascade Emergency Plumbing team,",
  );
  assert.equal(outreachEmailOpeningLine("", "plumbing crew"), "Hey plumbing crew,");
});

test("scrub removes unresolved template tokens and bad literals", () => {
  const raw = "Hey {{businessName}}, link {{preview_link}} ok {owner} [Business Name] undefined";
  const out = scrubUnresolvedOutreachPlaceholders(raw);
  assert.equal(out, "Hey , link ok");
  assert.equal(outreachCopyHasUnresolvedPlaceholders(out), false);
  assert.equal(outreachCopyHasUnresolvedPlaceholders("Hi {{company_name}}"), true);
});