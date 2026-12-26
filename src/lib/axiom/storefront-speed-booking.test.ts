import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  isOwnerJobAcceptReply,
  mergeJobLeadAnswers,
  parseJobLeadMeta,
  contractorNewJobSms,
} from "./storefront-job-lead.ts";
import { photoTriagePublicJson } from "./photo-triage.ts";
import { offlinePhotoTriage } from "./photo-triage.ts";

const root = join(dirname(fileURLToPath(import.meta.url)));

test("step 1 micro-commit persists pending_slot before step 2", () => {
  const answers = mergeJobLeadAnswers(
    {},
    {
      job_lead_status: "pending_slot",
      issue_summary: "Active leak under kitchen sink",
      zip_or_city: "97501",
      claim_token: "job_test123",
      claim_deadline_iso: "2026-12-04T12:00:00.000Z",
    },
  );
  assert.equal(answers.job_lead_status, "pending_slot");
  assert.equal(answers.issue_summary, "Active leak under kitchen sink");
  const microRoute = readFileSync(join(root, "../../app/api/leads/micro-commit/route.ts"), "utf8");
  assert.match(microRoute, /persistMicroCommitStep1/);
  assert.match(microRoute, /pending_slot/);
  assert.match(microRoute, /storefrontAttributionToIntakeAnswers/);
  assert.match(microRoute, /attributionAnswers/);
});

test("owner replying 1 marks ACCEPTED path is wired in Twilio inbound", () => {
  assert.equal(isOwnerJobAcceptReply("1"), true);
  assert.equal(isOwnerJobAcceptReply("1 — on my way"), true);
  assert.equal(isOwnerJobAcceptReply("BOOK"), false);
  const twilio = readFileSync(join(root, "twilio-booking.server.ts"), "utf8");
  assert.match(twilio, /handleOwnerJobLeadAccept/);
  const job = readFileSync(join(root, "storefront-job-lead.server.ts"), "utf8");
  assert.match(job, /job_lead_status: "ACCEPTED"/);
  assert.match(job, /homeownerAcceptedSms/);
});

test("storefront photo triage API response omits imageDataUrl echo", () => {
  const payload = photoTriagePublicJson({
    ref: "tri_test",
    sessionKey: "axiom_triage_tri_test",
    bookUrl: "https://example.com/book",
    triage: offlinePhotoTriage("plumbing"),
  });
  const json = JSON.stringify(payload);
  assert.doesNotMatch(json, /imageDataUrl/);
  assert.equal(payload.ref, "tri_test");
  const route = readFileSync(join(root, "../../app/api/storefront/photo-triage/route.ts"), "utf8");
  assert.match(route, /photoTriagePublicJson/);
});

test("parseJobLeadMeta reads slot_locked and ACCEPTED", () => {
  const pending = parseJobLeadMeta({
    answers: { job_lead_status: "pending_slot", issue_summary: "No heat" },
  });
  assert.equal(pending.job_lead_status, "pending_slot");
  const locked = parseJobLeadMeta({
    answers: { job_lead_status: "slot_locked", time_window: "Today Afternoon" },
  });
  assert.equal(locked.job_lead_status, "slot_locked");
  assert.match(
    contractorNewJobSms({
      businessName: "Ridge Plumbing",
      customerLabel: "+15415550199",
      city: "Medford",
      issueSummary: "Leak",
      timeWindow: "Today Afternoon",
      magicLink: "https://example.com/t/ridge?job=abc",
    }),
    /\[NEW JOB -/,
  );
  const jobServer = readFileSync(join(root, "storefront-job-lead.server.ts"), "utf8");
  assert.match(jobServer, /destinationSuppressed/);
});