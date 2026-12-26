import { describe, expect, it } from "vitest";
import { LANDING_PROOF_PILLARS } from "@/lib/axiom/landing-critical-offer";
import { parseOutreachMode } from "@/lib/axiom/outreach-queue";
import { parseSocialPublishMode } from "@/lib/axiom/social-publish-mode";
import { gateAutopilotChannels } from "@/lib/axiom/sheet-tiles";
import { stripeEventClaimed } from "@/lib/axiom/stripe-event-claim";
import { stripeEventIsDuplicate } from "@/lib/axiom/stripe-webhook-crypto";
import { stageWeeklyPosts } from "@/lib/axiom/demand-radar";
import { assertProofPhotoBytes } from "@/lib/axiom/proof-bytes";
import {
  isAcceptedAdminSecret,
  isFourDigitPin,
  nextPinFailure,
  pinLockState,
} from "@/lib/axiom/tenant-admin-pin";
import type { AreaStatusBrief } from "@/lib/axiom/area-intelligence";

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]);

function weatherBrief(): AreaStatusBrief {
  return {
    generatedAt: "2026-12-22T16:00:00.000Z",
    city: "Medford",
    state: "OR",
    county: "Jackson",
    niche: "plumbing",
    coords: { lat: 42.3, lng: -122.8 },
    weather: {
      days: [
        {
          date: "2026-12-23",
          tempMinF: 24,
          tempMaxF: 38,
          precipitationIn: 0.2,
          windGustMph: 18,
        },
      ],
      freezeRiskDays: ["2026-12-23"],
      heatSpikeDays: [],
      heavyPrecipDays: [],
      highWindDays: [],
      headline: "Hard freeze overnight in 97501",
      summary: "Pipe-freeze risk for Medford plumbing crews.",
    },
    holidays: { withinDays: 14, items: [], tradeMilestones: [], headline: "", summary: "" },
    competitors: {
      city: "Medford",
      county: "Jackson",
      state: "OR",
      niche: "plumbing",
      count: 4,
      avgReviewScore: 4.4,
      withoutOnlineBooking: 2,
      gaps: [],
      headline: "",
      summary: "",
    },
    hooks: ["Hard freeze overnight in 97501"],
    contractorSummary: "Freeze week in Medford.",
  };
}

describe("verification polish", () => {
  it("aligns weather card copy with dashboard-controlled drafts", () => {
    const weather = LANDING_PROOF_PILLARS.find(
      (row) => row.title === "Daily ads matched to today’s weather, season, and time",
    );
    expect(weather?.body).toMatch(/shop time, location, and local weather/i);
    expect(weather?.body).toMatch(/simple phone dashboard/i);
    expect(weather?.body.toLowerCase()).not.toMatch(/hero image/);
  });

  it("keeps outreach and social publish in simulation unless env is live", () => {
    expect(parseOutreachMode("simulation")).toBe("simulation");
    expect(parseOutreachMode("SIMULATION")).toBe("simulation");
    expect(parseOutreachMode(undefined)).toBe("simulation");
    expect(parseSocialPublishMode("simulation")).toBe("simulation");
    expect(parseSocialPublishMode(undefined)).toBe("simulation");
  });

  it("defaults channel permission gates to blocked", () => {
    const missing = gateAutopilotChannels(["facebook", "web_storefront"], []);
    expect(missing.allowed).toEqual([]);
    expect(missing.blocked.map((row) => row.reason)).toEqual(["no_permission_record", "no_permission_record"]);
    const partial = gateAutopilotChannels(
      ["facebook"],
      [{ target: "facebook", owner_granted: true, autopilot_enabled: false }],
    );
    expect(partial.allowed).toEqual([]);
    expect(partial.blocked[0]?.reason).toBe("autopilot_disabled");
  });

  it("treats a replayed Stripe event id as a duplicate claim", () => {
    expect(stripeEventClaimed([{ id: "evt_1" }], "evt_1")).toBe(true);
    expect(stripeEventClaimed([], "evt_1")).toBe(false);
    const seen = new Map<string, number>();
    expect(stripeEventIsDuplicate(seen, "evt_replay")).toBe(false);
    seen.set("evt_replay", Date.now());
    expect(stripeEventIsDuplicate(seen, "evt_replay")).toBe(true);
  });

  it("accepts a 4-digit PIN, hashes conceptually via secret rules, and locks after five failures", () => {
    expect(isFourDigitPin("2468")).toBe(true);
    expect(isAcceptedAdminSecret("2468")).toBe(true);
    expect(isAcceptedAdminSecret("legacy-pass")).toBe(true);
    expect(isAcceptedAdminSecret("12")).toBe(false);
    const fifth = nextPinFailure(4, Date.parse("2026-12-22T18:00:00.000Z"));
    expect(fifth.failCount).toBe(5);
    expect(fifth.lockedUntil).toBeTruthy();
    expect(
      pinLockState({
        failCount: 5,
        lockedUntil: fifth.lockedUntil,
        now: Date.parse("2026-12-22T18:01:00.000Z"),
      }).locked,
    ).toBe(true);
  });

  it("rejects oversized or non-image proof bytes and accepts JPEG/PNG", () => {
    expect(assertProofPhotoBytes(JPEG)).toBe("jpeg");
    expect(assertProofPhotoBytes(PNG)).toBe("png");
    expect(() => assertProofPhotoBytes(new Uint8Array(12))).toThrow(/JPEG, PNG, WebP, or HEIC/);
    expect(() => assertProofPhotoBytes(new Uint8Array(8 * 1024 * 1024 + 1))).toThrow(/8 MB/);
  });

  it("stages timezone/ZIP/weather drafts and drops repeated hashes", () => {
    const brief = weatherBrief();
    const first = stageWeeklyPosts({
      shopId: "shop_miller01",
      shopName: "Miller Plumbing",
      slug: "miller-plumbing",
      city: "Medford",
      state: "OR",
      niche: "plumbing",
      zipCode: "97501",
      origin: "https://rankbotapp.com",
      now: new Date("2026-12-22T18:00:00.000Z"),
      signals: [],
      areaBrief: brief,
    });
    expect(first.length).toBeGreaterThan(0);
    expect(first[0]?.caption).toMatch(/Miller Plumbing|Medford|97501|freeze|plumb/i);
    const second = stageWeeklyPosts({
      shopId: "shop_miller01",
      shopName: "Miller Plumbing",
      slug: "miller-plumbing",
      city: "Medford",
      state: "OR",
      niche: "plumbing",
      zipCode: "97501",
      origin: "https://rankbotapp.com",
      now: new Date("2026-12-22T18:00:00.000Z"),
      signals: [],
      areaBrief: brief,
      existingHashes: first.map((row) => row.sourceVideoHash),
    });
    expect(second).toEqual([]);
  });
});
