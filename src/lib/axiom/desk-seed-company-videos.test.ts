import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { findCustomLeadHero } from "./custom-lead-heroes.ts";
import { resolveLeadHero } from "./lead-hero.ts";
import {
  DESK_SEED_SLUGS,
  deskSeedPhoneOk,
  parseDeskSeedCompanyVideosCsv,
} from "./desk-seed-company-videos.ts";
import { featuredCommandRank } from "./lead-verification.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");

test("desk-seed CSV defines the two-shop batch with real phones", () => {
  const csv = readFileSync(join(root, "docs/desk-seed-company-videos.csv"), "utf8");
  const rows = parseDeskSeedCompanyVideosCsv(csv);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.leadSlug), [...DESK_SEED_SLUGS]);
  assert.equal(rows[0]?.businessName, "STEDFAST PLUMBING & DRAIN");
  assert.equal(rows[1]?.businessName, "Grants Pass Electric");
  for (const row of rows) {
    assert.equal(deskSeedPhoneOk(row.contactPhone), true);
    assert.equal(row.visualMode, "custom_hero");
    assert.equal(row.visualStatus, "approved");
    assert.ok(row.heroImageUrl.startsWith("/media/"));
  }
});

test("custom heroes resolve for both batch shops (no blank tile fallback)", () => {
  const stedfast = resolveLeadHero({
    leadSlug: "stedfast-plumbing-drain",
    niche: "plumbing",
    businessName: "STEDFAST PLUMBING & DRAIN",
    phone: "5416603545",
    visualMode: "custom_hero",
    visualStatus: "approved",
    heroImageUrl: "/media/stedfast-plumbing-drain.png",
  });
  assert.equal(stedfast.source, "custom");
  assert.match(stedfast.stillUrl, /stedfast-plumbing-drain/);
  const electric = findCustomLeadHero({ businessName: "Grants Pass Electric", phone: "5416596375" });
  assert.ok(electric?.stillUrl.includes("grants-pass-electric"));
  assert.equal(featuredCommandRank("STEDFAST PLUMBING & DRAIN"), 0);
  assert.equal(featuredCommandRank("Grants Pass Electric"), 1);
});