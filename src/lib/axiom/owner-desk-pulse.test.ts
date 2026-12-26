import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildConnectionPills,
  connectionPillForAccount,
  parseOwnerDeskMode,
  parsePulseKind,
  rollupOwnerDeskPulse,
} from "./owner-desk-pulse.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

test("parseOwnerDeskMode defaults to overview", () => {
  assert.equal(parseOwnerDeskMode(null), "overview");
  assert.equal(parseOwnerDeskMode("hero"), "hero");
  assert.equal(parseOwnerDeskMode("nope"), "overview");
});

test("parsePulseKind accepts view tap_call service_select", () => {
  assert.equal(parsePulseKind("view"), "view");
  assert.equal(parsePulseKind("tap_call"), "tap_call");
  assert.equal(parsePulseKind("service_select"), "service_select");
  assert.equal(parsePulseKind("sms"), null);
});

test("connection pills map connected reconnect paused without tokens", () => {
  assert.equal(connectionPillForAccount({ platform: "facebook", status: "active" }).state, "connected");
  assert.equal(connectionPillForAccount({ platform: "instagram", status: "needs_reauth" }).state, "reconnect");
  assert.equal(connectionPillForAccount({ platform: "gbp", status: "revoked" }).state, "reconnect");
  assert.equal(connectionPillForAccount({ platform: "facebook", status: "active", socialPaused: true }).state, "paused");
  const pills = buildConnectionPills({
    accounts: [{ platform: "facebook", status: "active" }],
    socialPaused: false,
  });
  assert.equal(pills.length, 3);
  assert.equal(pills[0]?.state, "connected");
  assert.equal(pills[1]?.state, "paused");
  assert.doesNotMatch(JSON.stringify(pills), /token|page_id|oauth/i);
});

test("rollupOwnerDeskPulse counts live events and attributed bookings", () => {
  const now = new Date().toISOString();
  const earlier = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000).toISOString();
  const pulse = rollupOwnerDeskPulse({
    events: [
      { kind: "view", tileId: "plumbing2_r0_c2", utmCampaign: "plumbing2", postId: "soc_1", createdAt: now },
      { kind: "view", tileId: "plumbing2_r0_c2", utmCampaign: "plumbing2", postId: "soc_1", createdAt: earlier },
      { kind: "tap_call", createdAt: now },
      {
        kind: "service_select",
        service: "drain",
        tileId: "plumbing2_r0_c2",
        utmCampaign: "plumbing2",
        postId: "soc_1",
        createdAt: now,
      },
      { kind: "view", isSimulated: true, createdAt: now },
    ],
    leads: [
      {
        isSimulated: false,
        createdAt: now,
        jobLeadStatus: "slot_locked",
        answers: {
          job_lead_status: "slot_locked",
          tile_id: "plumbing2_r0_c2",
          utm_campaign: "plumbing2",
          post_id: "soc_1",
          service: "drain",
        },
      },
      {
        isSimulated: true,
        createdAt: "2026-12-25T18:01:00.000Z",
        jobLeadStatus: "slot_locked",
        answers: { job_lead_status: "slot_locked", post_id: "sim" },
      },
    ],
    appointments: [
      {
        id: "apt_1",
        shopId: "shop_1",
        employeeId: "",
        employeeName: "",
        serviceId: "svc_drain",
        serviceName: "",
        customerName: "",
        customerPhone: "",
        startsAt: now,
        status: "pending",
        paymentStatus: "unpaid",
        paymentCents: 15000,
        paymentRef: null,
        attributionJson: {
          post_id: "soc_1",
          tile_id: "plumbing2_r0_c2",
          utm_campaign: "plumbing2",
          service_id: "svc_drain",
        },
      },
    ],
    services: [],
    billing: null,
    accounts: [{ platform: "facebook", status: "active" }],
    socialPaused: false,
  });
  assert.equal(pulse.views, 2);
  assert.equal(pulse.tapToCall, 1);
  assert.equal(pulse.serviceSelections, 1);
  assert.equal(pulse.bookingCompletions, 1);
  assert.equal(pulse.viewsToday, 1);
  assert.equal(pulse.tapToCallToday, 1);
  assert.equal(pulse.serviceSelectionsToday, 1);
  assert.equal(pulse.bookingCompletionsToday, 1);
  assert.equal(pulse.byTile[0]?.key, "plumbing2_r0_c2");
  assert.equal(pulse.byTile[0]?.clicks, 3);
  assert.equal(pulse.byTile[0]?.bookings, 2);
  assert.equal(pulse.byPost[0]?.key, "soc_1");
  assert.equal(pulse.byPost[0]?.revenueCents, 15000);
  assert.equal(pulse.byService.find((row) => row.key === "drain")?.clicks, 1);
  assert.equal(pulse.byService.find((row) => row.key === "svc_drain")?.bookings, 1);
  assert.equal(pulse.feed[0]?.source, "soc_1");
});

test("owner overview source stays free of editing forms", () => {
  const shell = readFileSync(join(root, "src/components/admin/AdminShell.tsx"), "utf8");
  const overview = readFileSync(join(root, "src/components/admin/OwnerDeskOverview.tsx"), "utf8");
  assert.match(shell, /OwnerDeskNav/);
  assert.match(shell, /OwnerDeskOverview/);
  assert.match(shell, /mode === "overview"/);
  assert.match(shell, /searchParams\.set\("desk"/);
  assert.doesNotMatch(shell, /PriceBookCard|StorefrontStudio|OwnerProofUploadCard|StripeConnectDashboard|AutopilotDashboard/);
  assert.doesNotMatch(overview, /PriceBookCard|StorefrontStudio|OwnerProofUploadCard/);
  const pulseRoute = readFileSync(join(root, "src/app/api/tenant/owner-pulse/route.ts"), "utf8");
  assert.match(pulseRoute, /ownerDeskAuthorized/);
});
