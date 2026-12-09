import assert from "node:assert/strict";
import test from "node:test";
import { isProspectAutoReply, isProspectHumanReply } from "./outreach-reply-classify.ts";

test("auto-replies do not count as human engagement", () => {
  assert.equal(isProspectAutoReply("I am out of office until Monday."), true);
  assert.equal(isProspectAutoReply("This is an automatic reply."), true);
  assert.equal(isProspectHumanReply("I am out of office until Monday."), false);
  assert.equal(isProspectHumanReply("Yes send the link"), true);
  assert.equal(isProspectHumanReply(""), false);
});