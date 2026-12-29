import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  renderMorningOutreachEmail,
  renderMorningOutreachSms,
  resolveMorningOutreachCity,
  resolveMorningOutreachFirstName,
} from "./morning-outreach-copy";

describe("morning-outreach-copy", () => {
  test("firstName and city fallbacks", () => {
    assert.equal(resolveMorningOutreachFirstName("Ace Plumbing"), "Ace Plumbing team");
    assert.equal(resolveMorningOutreachFirstName("Ace Plumbing", "Jordan Hale"), "Jordan");
    assert.equal(resolveMorningOutreachCity(""), "your area");
    assert.equal(resolveMorningOutreachCity("Medford"), "Medford");
  });

  test("email and sms contain no raw placeholders", () => {
    const email = renderMorningOutreachEmail({
      businessName: "Ace Plumbing",
      leadSlug: "ace-plumbing",
      city: "",
      contactName: "",
    });
    assert.match(email.subject, /Ace Plumbing/);
    assert.doesNotMatch(email.text, /\{\{/);
    assert.match(email.text, /your area/);
    assert.match(email.text, /Ace Plumbing team/);

    const sms = renderMorningOutreachSms({
      businessName: "Ace Plumbing",
      leadSlug: "ace-plumbing",
    });
    assert.doesNotMatch(sms, /\{\{/);
    assert.match(sms, /\$1 for 14 days—or until Axiom books your first job/);
  });
});