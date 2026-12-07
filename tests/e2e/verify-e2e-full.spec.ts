/**
 * Mobile storefront + owner test-drive UI for scripts/verify-e2e-full.ts
 * Requires VERIFY_E2E_SLUG and E2E_BASE_URL from the orchestrator.
 */
import { expect, test } from "playwright/test";

const slug = (process.env.VERIFY_E2E_SLUG || "").trim();
const businessName = (process.env.VERIFY_E2E_BUSINESS || "Rogue Valley Plumbing").trim();
const ownerPhone = (process.env.VERIFY_E2E_OWNER_PHONE || "+15551229003").trim();
const welcomeQuery = (process.env.VERIFY_E2E_WELCOME_QUERY || "setup=1&unlocked=1&niche=plumbing").trim();

test.describe.configure({ mode: "serial" });

test.use({
  viewport: { width: 390, height: 844 },
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
});

test.beforeEach(() => {
  test.skip(!slug, "VERIFY_E2E_SLUG not set — run via npm run verify:e2e-full");
});

test("mobile StorefrontCriticalHero: poster, name, Call + Book CTAs, no page errors", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  const res = await page.goto(`/t/${slug}?niche=plumbing`, { waitUntil: "domcontentloaded", timeout: 45_000 });
  expect(res?.ok()).toBeTruthy();

  const hero = page.locator("[data-axiom-critical-hero]").first();
  await expect(hero).toBeVisible();
  await expect(hero.locator("img").first()).toBeVisible();
  await expect(hero.getByRole("heading", { level: 1, name: businessName }).first()).toBeVisible();
  await expect(page.locator("#axiom-book-cta").first()).toBeVisible();
  await expect(hero.getByRole("link", { name: "Call" }).first()).toBeVisible();

  const fatal = pageErrors.filter((m) => !/hydration|ResizeObserver|Loading chunk/i.test(m));
  expect(fatal).toEqual([]);
});

test("owner test-drive + CallForwardingSetupCard on welcome", async ({ page }) => {
  const welcomePath = `/t/${slug}/welcome?${welcomeQuery}`;
  const welcomeRes = await page.goto(welcomePath, { waitUntil: "domcontentloaded", timeout: 45_000 });
  expect(welcomeRes?.ok()).toBeTruthy();
  await expect(page).toHaveURL(new RegExp(`/t/${slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/welcome`));

  await expect(page.getByRole("heading", { name: /test-drive your dispatch line/i }).first()).toBeVisible({
    timeout: 25_000,
  });

  const panel = page
    .getByRole("main")
    .getByTestId("test-drive-dispatch-panel")
    .filter({ has: page.getByTestId("test-drive-submit") })
    .first();
  await expect(panel).toBeVisible();
  const phoneInput = panel.getByTestId("test-drive-phone");
  await expect(phoneInput).toBeVisible();
  await phoneInput.fill(ownerPhone.replace(/^\+1/, "").slice(-10));

  const submit = panel.getByTestId("test-drive-submit");
  await expect(submit).toBeEnabled();
  await submit.click();

  await expect(page.getByText(/test sms simulated|test sms sent/i)).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByTestId("call-forwarding-setup")).toBeVisible();
});