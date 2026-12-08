import assert from "node:assert/strict";
import test from "node:test";
import { gbpStorefrontBookingUrl } from "./day1-launch.ts";

test("GBP booking link uses rankbotapp UTM tags", () => {
  const url = gbpStorefrontBookingUrl("stedfast-plumbing-drain");
  assert.equal(
    url,
    "https://www.rankbotapp.com/t/stedfast-plumbing-drain?utm_source=gbp&utm_medium=booking",
  );
});