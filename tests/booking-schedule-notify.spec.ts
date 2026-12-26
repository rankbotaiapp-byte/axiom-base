/**
 * Storefront + API booking for `npm run verify:booking-loop`.
 * Skips unless VERIFY_BOOKING_SLUG is set by the orchestrator.
 * Booking POSTs are stamped `isSimulated=true` with the master bypass so we never
 * fire live contractor SMS or first-lead billing.
 */
import { expect, test } from "playwright/test";

const slug = (process.env.VERIFY_BOOKING_SLUG || "").trim();
const phone = (process.env.VERIFY_BOOKING_PHONE || "+15551219901").trim();
const masterKey = (process.env.VERIFY_BOOKING_MASTER_KEY || "").trim();
const idempotencyKey = (process.env.VERIFY_BOOKING_IDEMPOTENCY || `canary+pw-${slug}`).trim();

test.describe.configure({ mode: "serial" });

test.beforeEach(() => {
  test.skip(!slug, "VERIFY_BOOKING_SLUG not set — run via npm run verify:booking-loop");
});

test("test tenant storefront shows the book drawer and simulated intake persists", async ({ page, request }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  const res = await page.goto(`/t/${slug}?urgent=1&niche=plumbing`, {
    waitUntil: "domcontentloaded",
    timeout: 45_000,
  });
  expect(res?.ok()).toBeTruthy();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByPlaceholder(/leak under sink/i)).toBeVisible();
  await expect(dialog.getByRole("button", { name: /save my spot/i })).toBeVisible();

  const headers: Record<string, string> = {
    "content-type": "application/json",
    "idempotency-key": idempotencyKey,
  };
  if (masterKey) headers["x-master-key"] = masterKey;

  const micro = await request.post("/api/leads/micro-commit", {
    headers,
    data: {
      slug,
      tenantId: slug,
      phone,
      issue: "canary+ leak under kitchen sink",
      zipOrCity: "Medford",
      mode: "hybrid-dispatch",
      isSimulated: true,
    },
  });
  expect(micro.ok(), `micro-commit HTTP ${micro.status()}`).toBeTruthy();
  const microJson = (await micro.json()) as { leadId?: string; is_simulated?: boolean };
  expect(microJson.leadId).toBeTruthy();
  expect(microJson.is_simulated).toBe(true);

  const slot = await request.post("/api/leads/slot-lock", {
    headers,
    data: {
      slug,
      leadId: microJson.leadId,
      timeWindow: "Today Afternoon",
      isSimulated: true,
    },
  });
  expect(slot.ok(), `slot-lock HTTP ${slot.status()}`).toBeTruthy();
  const slotJson = (await slot.json()) as { job_lead_status?: string };
  expect(slotJson.job_lead_status).toBe("slot_locked");

  const fatal = pageErrors.filter((m) => !/hydration|ResizeObserver|Loading chunk/i.test(m));
  expect(fatal).toEqual([]);
});
