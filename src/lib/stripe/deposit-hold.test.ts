import assert from "node:assert/strict";
import test from "node:test";
import {
  JOB_LEAD_DEPOSIT_HOLD_CENTS,
  buildDepositHoldCheckoutParams,
  isStripeCheckoutUrl,
} from "./deposit-hold.ts";

test("deposit hold checkout uses manual capture and deposit_hold metadata", () => {
  const params = buildDepositHoldCheckoutParams({
    destination: "acct_shop_express",
    amountCents: JOB_LEAD_DEPOSIT_HOLD_CENTS,
    feeCents: 75,
    serviceName: "Priority dispatch deposit hold",
    shopId: "shop_1",
    appointmentId: "apt_1",
    leadId: "lead-uuid",
    shopSlug: "ridge-plumbing",
    successUrl: "https://example.com/ok",
    cancelUrl: "https://example.com/cancel",
  });
  assert.equal(params.get("payment_intent_data[capture_method]"), "manual");
  assert.equal(params.get("metadata[kind]"), "deposit_hold");
  assert.equal(params.get("payment_intent_data[metadata][lead_id]"), "lead-uuid");
  assert.equal(params.get("payment_intent_data[application_fee_amount]"), "75");
  assert.equal(params.get("payment_intent_data[transfer_data][destination]"), "acct_shop_express");
});

test("isStripeCheckoutUrl accepts hosted checkout links", () => {
  assert.equal(isStripeCheckoutUrl("https://checkout.stripe.com/c/pay/cs_test_abc"), true);
  assert.equal(isStripeCheckoutUrl("https://example.com/pay"), false);
});