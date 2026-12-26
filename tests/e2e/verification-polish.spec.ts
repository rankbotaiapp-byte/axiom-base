import { expect, test } from "playwright/test";

test.describe("verification polish", () => {
  test.describe.configure({ timeout: 45_000 });
  test.use({
    baseURL: process.env.E2E_BASE_URL ?? process.env.APP_URL ?? "http://127.0.0.1:3000",
  });

  test("master switches report simulation and safe channel defaults", async ({ request }) => {
    const res = await request.get("/api/master/switches").catch(() => null);
    test.skip(!res, "Dev server is not reachable — leave npm run dev up or set E2E_BASE_URL");
    expect(res!.ok()).toBeTruthy();
    const body = (await res!.json()) as {
      outreachMode?: string;
      simulation?: boolean;
      channelPermissionDefaults?: { owner_granted?: boolean; autopilot_enabled?: boolean };
    };
    expect(body.outreachMode).toBe("simulation");
    expect(body.simulation).toBe(true);
    expect(body.channelPermissionDefaults).toEqual({ owner_granted: false, autopilot_enabled: false });
  });

  test("admin proof upload rejects a missing shop and never mentions live social hosts", async ({ request }) => {
    const upload = await request.post("/api/admin/media/upload", { multipart: {} }).catch(() => null);
    test.skip(!upload, "Dev server is not reachable — leave npm run dev up or set E2E_BASE_URL");
    expect([400, 401, 404]).toContain(upload!.status());
    expect((await upload!.text()).toLowerCase()).not.toMatch(/zernio\.com|graph\.facebook/);
  });

  test("tenant admin asks for a PIN on a fresh visit", async ({ page }) => {
    const res = await page.goto("/t/stedfast-plumbing-drain/admin", {
      waitUntil: "domcontentloaded",
      timeout: 20_000,
    }).catch(() => null);
    test.skip(!res, "Dev server is not reachable — leave npm run dev up or set E2E_BASE_URL");
    await expect(page.getByText(/Storefront not found/i)).toHaveCount(0);
    const pin = page.getByRole("heading", { name: /4-digit PIN|admin password|PIN/i });
    await expect(pin).toBeVisible();
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /4-digit PIN|admin password|PIN/i })).toBeVisible();
  });

  test("storefront stays inside a narrow phone viewport", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const res = await page.goto("/t/stedfast-plumbing-drain", {
      waitUntil: "domcontentloaded",
      timeout: 20_000,
    }).catch(() => null);
    test.skip(!res, "Dev server is not reachable — leave npm run dev up or set E2E_BASE_URL");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(2);
  });

  test("Twilio voice webhook rejects unsigned missed-call payloads", async ({ request }) => {
    const res = await request.post("/api/webhooks/twilio/voice", {
      form: { CallSid: "CAtest", CallStatus: "no-answer", From: "+15555550100" },
    }).catch(() => null);
    test.skip(!res, "Dev server is not reachable — leave npm run dev up or set E2E_BASE_URL");
    expect(res!.status()).toBe(401);
  });
});
