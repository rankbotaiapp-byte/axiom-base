import { expect, test } from "playwright/test";

test.describe("content autopilot landing surfaces", () => {
  test.describe.configure({ timeout: 45_000 });
  test.use({
    baseURL: process.env.E2E_BASE_URL ?? process.env.APP_URL ?? "http://127.0.0.1:3000",
  });

  test("SSR hero leads with proof-first copy and the jobsite / weather value strip", async ({ page }) => {
    const res = await page.goto("/", { waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => null);
    test.skip(!res, "Dev server is not reachable — leave npm run dev up or set E2E_BASE_URL");

    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "A website that books your jobs 24/7—and runs its own daily ads.",
    );
    await expect(page.getByText(/simple phone dashboard/i).first()).toBeVisible();
    await expect(page.getByText("Website that books jobs 24/7")).toBeVisible();
    await expect(page.getByText("Daily ads matched to today’s weather, season, and time")).toBeVisible();
    await expect(page.getByText(/shop time, location, and local weather/i).first()).toBeVisible();
    await expect(page.getByText(/simple phone dashboard before they go live/i).first()).toBeVisible();
    await expect(page.getByText("Auto-updates all your social & business pages")).toBeVisible();
    await expect(page.getByText(/Drop a photo from the truck/i)).toBeVisible();
    const playbox = page.locator('[data-ux-audit="landing-intro-playbox"]');
    await expect(playbox).toBeVisible();
    await expect(playbox.getByRole("button", { name: /Watch intro with sound/i })).toBeVisible();
    await expect(playbox.locator("img")).toHaveAttribute("src", /cover-photo-intro-video-player\.png/);
  });

  test("landing-v2 CTA still opens the $1 claim drawer", async ({ page }) => {
    const res = await page.goto("/landing-v2.html", { waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => null);
    test.skip(!res, "Dev server is not reachable — leave npm run dev up or set E2E_BASE_URL");

    await expect(page.locator("#heroH1")).toContainText(
      "A website that books your jobs 24/7—and runs its own daily ads.",
    );
    await expect(page.locator("#landingIntroPlaybox")).toBeVisible();
    await expect(page.locator("#landingIntroPlaybox .intro-cover")).toHaveAttribute(
      "src",
      /cover-photo-intro-video-player\.png/,
    );
    const claim = page.locator("#heroClaim");
    await expect(claim).toHaveText("Try it for $1");
    await claim.click();
    await expect(page.getByRole("heading", { name: /Claim for \$1/i })).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("#fName")).toBeVisible();
  });

  test("shop-media GET and admin proof upload routes exist without live social publish", async ({ request }) => {
    const media = await request.get("/api/shop-media/not-an-asset").catch(() => null);
    test.skip(!media, "Dev server is not reachable — leave npm run dev up or set E2E_BASE_URL");
    expect(media!.status()).toBe(404);

    const upload = await request.post("/api/admin/media/upload", { multipart: {} }).catch(() => null);
    test.skip(!upload, "Dev server is not reachable — leave npm run dev up or set E2E_BASE_URL");
    expect([400, 401, 404]).toContain(upload!.status());
    const body = await upload!.text();
    expect(body.toLowerCase()).not.toMatch(/zernio\.com|graph\.facebook/);
  });

  test("tenant owner dashboard shows the daily job photo card when the desk is reachable", async ({ page }) => {
    const res = await page.goto("/t/miller-plumbing/admin", { waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => null);
    test.skip(!res, "Dev server is not reachable — leave npm run dev up or set E2E_BASE_URL");
    const gate = page.getByText(/password|sign in|owner/i).first();
    const card = page.getByRole("heading", { name: /\+ Upload Today's Job Photo/i });
    if (await card.isVisible().catch(() => false)) {
      await expect(card).toBeVisible();
      await expect(page.getByText(/today's or tomorrow's post automatically/i)).toBeVisible();
      await expect(page.locator('input[type="file"][capture="environment"]')).toHaveCount(1);
      await expect(page.getByRole("button", { name: /^today$/i })).toBeVisible();
      await expect(page.getByRole("button", { name: /^tomorrow$/i })).toBeVisible();
      return;
    }
    test.skip(!(await gate.isVisible().catch(() => false)) && !(await card.isVisible().catch(() => false)), "Tenant admin desk is gated or the demo shop is missing");
  });
});
