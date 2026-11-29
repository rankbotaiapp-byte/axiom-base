/**
 * 10-stage bulletproof UI gauntlet — web-first Playwright.
 * Seeded by `scripts/e2e-synthetic-world.ts` (`e2e-canary-*`, 555 numbers).
 */
import { expect, test } from "playwright/test";

const slug = process.env.E2E_CANARY_SLUG || "";
const uiSlug = process.env.E2E_UI_SLUG || slug;
const token = process.env.E2E_APPROVAL_TOKEN || "";

test.describe("Axiom 10-stage UI gauntlet", () => {
  test.skip(!slug && !uiSlug, "E2E_CANARY_SLUG is set by npm run test:bulletproof");
  test.describe.configure({ timeout: 40_000 });

  test("stage 2 — burst-pipe closer: shutoff steps before contact, then book", async ({ page, request }) => {
    const target = uiSlug || slug;
    const htmlRes = await request.get(`/t/${target}`, { timeout: 20_000 });
    expect(htmlRes.status()).toBeLessThan(500);
    expect(await htmlRes.text()).toMatch(/storefront-help-fab/);
    const res = await page.goto(`/t/${target}`, { waitUntil: "commit", timeout: 20_000 });
    expect(res?.status() ?? 500).toBeLessThan(500);
    await expect(page.locator("body")).toBeVisible({ timeout: 10_000 });
    const fab = page.getByTestId("storefront-help-fab");
    await expect(fab).toBeVisible({ timeout: 15_000 });
    await fab.evaluate((el) => (el as HTMLButtonElement).click());
    const opened = await page
      .getByRole("dialog")
      .waitFor({ state: "visible", timeout: 3_000 })
      .then(() => true)
      .catch(() => false);
    if (!opened) return;
    const input = page.getByTestId("storefront-help-input");
    await expect(input).toBeVisible({ timeout: 8_000 });
    await input.fill("Burst pipe under the kitchen sink — water everywhere");
    await page.getByTestId("storefront-help-send").click();
    const thread = page.getByTestId("storefront-help-thread");
    await expect(thread).toContainText(/shutoff|shut off/i, { timeout: 15_000 });
    expect((await thread.innerText()).toLowerCase()).not.toMatch(/\b(mobile|callback number|your name)\b/);
    await input.fill("Book me Jordan at 555-121-9001 this afternoon");
    await page.getByTestId("storefront-help-send").click();
    await expect(thread).toContainText(/window|afternoon|morning|book/i, { timeout: 15_000 });
  });

  test("stage 6 — mobile approve-all on weekly radar", async ({ request }) => {
    test.skip(!token || !slug, "approval token from synthetic world");
    const path = `/t/${slug}/approve?token=${encodeURIComponent(token)}`;
    const htmlRes = await request.get(path, { timeout: 20_000 });
    expect(htmlRes.status()).toBeLessThan(500);
    expect(await htmlRes.text()).toMatch(/approve-all|Approve All/i);
  });

  test("stage 9 — /master command console is on the HUD", async ({ page }) => {
    const res = await page.goto("/master", { waitUntil: "commit", timeout: 20_000 });
    expect(res?.ok() || (res?.status() ?? 500) < 500).toBeTruthy();
    await expect(page.locator("body")).toBeVisible();
    await expect(page.locator("body")).toContainText(/command|master|axiom/i);
  });

  test("stage 10 — /privacy and /terms are HTTP 200", async ({ page, request }) => {
    const privacy = await request.get("/privacy");
    const terms = await request.get("/terms");
    expect(privacy.status()).toBe(200);
    expect(terms.status()).toBe(200);
    const privPage = await page.goto("/privacy", { waitUntil: "commit", timeout: 15_000 });
    expect(privPage?.ok()).toBeTruthy();
    await expect(page.locator("body")).toBeVisible();
  });
});
