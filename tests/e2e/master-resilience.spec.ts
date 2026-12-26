import { expect, test } from "playwright/test";
import { MASTER_KEY_MIN } from "../../src/lib/axiom/master-owner";

test.describe("master treasury resilience", () => {
  test.describe.configure({ timeout: 45_000 });

  test("Account health & attention leave Checking… and expose retry", async ({ page }) => {
    await page.goto("/master", { waitUntil: "domcontentloaded", timeout: 30_000 });

    const gate = page.getByTestId("master-gate");
    if (await gate.isVisible().catch(() => false)) {
      const key = (process.env.MASTER_ADMIN_BYPASS_KEY || "").trim();
      test.skip(key.length < MASTER_KEY_MIN, "Set MASTER_ADMIN_BYPASS_KEY to unlock /master for this spec");
      await page.locator("#axiom-master-password").fill(key);
      await page.getByRole("button", { name: /unlock desk/i }).click();
      await expect(page.locator(".axiom-master-desk")).toBeVisible({ timeout: 20_000 });
    }

    const health = page.getByTestId("account-health-money");
    await expect(health).toBeVisible({ timeout: 20_000 });
    await expect(health.getByRole("button", { name: /refresh balances/i })).toBeVisible();
    await expect(health).not.toContainText("Checking…", { timeout: 12_000 });
    await expect(health.getByText("Zernio")).toBeVisible();
    await expect(health.getByText("Twilio")).toBeVisible();
    await expect(health.getByText(/healthy|connected|low|missing key|error|loading/i).first()).toBeVisible({
      timeout: 12_000,
    });

    const attention = page.getByTestId("needs-your-attention");
    await expect(attention).toBeVisible();
    await expect(attention).not.toContainText("Checking for issues", { timeout: 12_000 });
    await expect(attention).not.toContainText("Checking…", { timeout: 5_000 });
  });
});
