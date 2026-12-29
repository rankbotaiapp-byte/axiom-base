import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { classifyLeadOutreachChannel } from "./outreach-routing";

describe("classifyLeadOutreachChannel", () => {
  test("skips when quarantined or no contact", () => {
    assert.equal(classifyLeadOutreachChannel({ quarantined: true, email: "a@b.com" }).channel, "skip");
    assert.equal(classifyLeadOutreachChannel({ email: "", phone: "" }).channel, "skip");
  });

  test("prefers email when both channels exist", () => {
    const row = classifyLeadOutreachChannel({
      email: "owner@realshop.com",
      phone: "5415550102",
      phoneLine: "mobile",
    });
    assert.equal(row.channel, "email");
  });

  test("sms when mobile only", () => {
    assert.equal(
      classifyLeadOutreachChannel({ email: "", phone: "5415550102", phoneLine: "mobile" }).channel,
      "sms",
    );
  });
});