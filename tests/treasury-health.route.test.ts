import { beforeEach, describe, expect, it, vi } from "vitest";
import { BusinessLookupError } from "@/lib/axiom/business-lookup.server";
import type { TreasuryHealth } from "@/lib/axiom/master-treasury.types";

vi.mock("@/lib/db", () => ({
  dbSource: "neon",
  getSql: vi.fn(async () => Object.assign(async () => [], { query: async () => [] })),
  isHostedDatabaseDeferred: () => false,
  withTransaction: vi.fn(async (fn: (sql: unknown) => Promise<unknown>) => fn(async () => [])),
  ensureDbReady: vi.fn(async () => undefined),
}));

vi.mock("@/lib/axiom/business-lookup.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/axiom/business-lookup.server")>();
  return {
    ...actual,
    assertMasterDesk: vi.fn(),
  };
});

vi.mock("@/lib/axiom/master-treasury.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/axiom/master-treasury.server")>();
  return {
    ...actual,
    readTreasuryHealth: vi.fn(actual.readTreasuryHealth),
  };
});

import { assertMasterDesk } from "@/lib/axiom/business-lookup.server";
import { fallbackTreasuryHealth, readTreasuryHealth } from "@/lib/axiom/master-treasury.server";
import { GET } from "@/app/api/master/treasury-health/route";

const desk = vi.mocked(assertMasterDesk);
const readHealth = vi.mocked(readTreasuryHealth);

function payload(): TreasuryHealth {
  return {
    checkedAt: "2026-12-20T00:00:00.000Z",
    totalLiquidUsd: 12.5,
    monthlyMinimumUsd: 165,
    vendors: [
      {
        vendorId: "zernio",
        label: "Zernio",
        ok: true,
        status: "healthy",
        balanceDisplay: "$35.21",
        detail: "Available credit",
        latencyMs: 41,
      },
      {
        vendorId: "twilio",
        label: "Twilio",
        ok: false,
        status: "error",
        balanceDisplay: "—",
        detail: "Timed out or vendor unavailable. Retry this card.",
        latencyMs: 6001,
      },
    ],
  };
}

describe("GET /api/master/treasury-health", () => {
  beforeEach(() => {
    desk.mockReset();
    readHealth.mockReset();
    desk.mockResolvedValue(undefined);
    readHealth.mockResolvedValue(payload());
  });

  it("returns JSON with Cache-Control: no-store and per-vendor latency", async () => {
    const res = await GET(new Request("http://127.0.0.1:3000/api/master/treasury-health"));
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.status).toBe(200);
    const body = (await res.json()) as TreasuryHealth;
    expect(Array.isArray(body.vendors)).toBe(true);
    expect(body.vendors[0]?.latencyMs).toBe(41);
    expect(body.vendors[1]?.status).toBe("error");
  });

  it("never hangs when a vendor aggregator throws — fallback cards still JSON", async () => {
    readHealth.mockRejectedValue(new Error("Zernio hung"));
    const res = await GET(new Request("http://127.0.0.1:3000/api/master/treasury-health"));
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as TreasuryHealth;
    expect(body.vendors.length).toBe(5);
    expect(body.vendors.every((row) => row.status === "error")).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(/hung|Bearer|api[_-]?key/i);
  });

  it("returns JSON 401 with no-store when the master desk is locked", async () => {
    desk.mockRejectedValue(new BusinessLookupError(401, "Unauthorized"));
    const res = await GET(new Request("http://127.0.0.1:3000/api/master/treasury-health"));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { error?: string };
    expect(body.error).toBeTruthy();
    expect(readHealth).not.toHaveBeenCalled();
  });
});

describe("fallbackTreasuryHealth", () => {
  it("covers every vendor with error status and latency", () => {
    const body = fallbackTreasuryHealth();
    expect(body.vendors.map((row) => row.vendorId)).toEqual([
      "zernio",
      "twilio",
      "replicate",
      "stripe",
      "supabase",
    ]);
    for (const row of body.vendors) {
      expect(row.status).toBe("error");
      expect(typeof row.latencyMs).toBe("number");
    }
  });
});
