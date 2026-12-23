import { describe, expect, it } from "vitest";
import {
  SEPAY_MERCHANT,
  sepayInvoice,
  sepayNeedsExpiryRecovery,
  verifySePayReadback,
  type SePayIntent,
} from "../../packages/domain/purchase-sepay";
import type { PurchaseCheckout } from "../../packages/domain/purchase-checkout";
const now = Date.UTC(2026, 9, 9, 10, 0);
const id = "00000000-0000-4000-8000-000000000001";
const intent: SePayIntent = {
  checkoutId: id,
  ownerId: "expiry-fixture",
  invoice: sepayInvoice(id),
  merchant: SEPAY_MERCHANT,
  provider: "sepay_sandbox",
  amount: 125000,
  currency: "VND",
  paymentMethod: "BANK_TRANSFER",
  checkoutHash: "a".repeat(64),
  createdAt: now - 600000,
  expiresAt: now - 1000,
  providerOrderId: "SEPAY-123",
  providerInternalId: "123",
};
const raw = (status: string) => ({
  data: {
    id: "123",
    order_id: "SEPAY-123",
    order_invoice_number: intent.invoice,
    order_status: status,
    order_amount: "125000.00",
    order_currency: "VND",
    transactions: [
      {
        id: "456",
        payment_method: "BANK_TRANSFER",
        transaction_type: "PAYMENT",
        transaction_status: "APPROVED",
        transaction_amount: "125000.00",
        transaction_currency: "VND",
        transaction_date: "2026-10-09 17:00:00",
      },
    ],
  },
});
describe("sandbox expiry is a recovery hint, never terminal unpaid proof", () => {
  it.each(["pending", "unknown"] as const)(
    "offers recovery for expired %s without changing state",
    (state) => {
      const checkout = {
        state,
        provider: "sepay_sandbox" as const,
        expiresAt: now,
      };
      expect(sepayNeedsExpiryRecovery(checkout, now)).toBe(true);
      expect(checkout.state).toBe(state);
      expect(
        sepayNeedsExpiryRecovery({ ...checkout, expiresAt: now + 1 }, now),
      ).toBe(false);
    },
  );
  it.each(["paid", "cancelled", "review_required"] as const)(
    "never overrides authoritative %s",
    (state) => {
      expect(
        sepayNeedsExpiryRecovery(
          { state, provider: "sepay_sandbox", expiresAt: now - 1 },
          now,
        ),
      ).toBe(false);
    },
  );
  it.each(["demo", "payos_unavailable"] as PurchaseCheckout["provider"][])(
    "does not impose sandbox recovery on %s",
    (provider) => {
      expect(
        sepayNeedsExpiryRecovery(
          { provider, state: "pending", expiresAt: now - 1 },
          now,
        ),
      ).toBe(false);
    },
  );
  it.each(["EXPIRED", "CANCELLED", "VOIDED", "FAILED", "UNKNOWN"])(
    "%s readback is no money proof and no cancellation instruction",
    (status) => {
      expect(
        verifySePayReadback(raw(status), intent, undefined, now),
      ).toBeNull();
      expect(intent.expiresAt).toBe(now - 1000);
    },
  );
  it("still verifies an exact late paid transaction after expiry", () => {
    const proof = verifySePayReadback(raw("CAPTURED"), intent, undefined, now);
    expect(proof?.state).toBe("verified");
    expect(proof?.paidAt).toBeGreaterThan(intent.expiresAt);
    expect(proof?.checkoutId).toBe(id);
  });
  it("expired foreign readback still fails exact binding", () => {
    const foreign = raw("EXPIRED");
    foreign.data.order_id = "FOREIGN";
    expect(() => verifySePayReadback(foreign, intent, undefined, now)).toThrow(
      "SEPAY_BINDING_MISMATCH",
    );
  });
});
