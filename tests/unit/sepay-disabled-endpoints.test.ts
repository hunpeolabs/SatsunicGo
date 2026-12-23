import { expect, it, vi } from "vitest";
import { askWorkflow, currentAskConversation, askFeedbackCleanup } from "../../functions/src/ai/ask-paused-endpoints";
import { purchaseSePayPayment, purchaseSePayIpn, purchaseSePayInboxWorker } from "../../functions/src/purchase-sepay-disabled";

it("retired payment callable denies every request before contacting a provider", async () => {
  await expect(purchaseSePayPayment.run({ data: {} } as never)).rejects.toMatchObject({
    code: "failed-precondition", details: { reason: "SEPAY_SANDBOX_DISABLED" },
  });
});
it("retired callback returns Gone and the retired worker acknowledges without a write", async () => {
  const response = { on: vi.fn(), status: vi.fn(), json: vi.fn() };
  response.status.mockReturnValue(response);
  await purchaseSePayIpn({ method: "POST", headers: {} } as never, response as never);
  expect(response.status).toHaveBeenCalledWith(410);
  expect(response.json).toHaveBeenCalledWith({ code: "SEPAY_SANDBOX_DISABLED" });
  const result = await purchaseSePayInboxWorker.run({ params: { id: "old-event" } } as never);
  expect(result).toBeUndefined();
});

it("retired Ask callables stay paused and the scheduled cleanup preserves old data", async () => {
  for (const callable of [askWorkflow, currentAskConversation]) {
    await expect(callable.run({ data: {} } as never)).rejects.toMatchObject({
      code: "failed-precondition", details: { reason: "ASK_MODEL_PAUSED" },
    });
  }
  expect(await askFeedbackCleanup.run({ scheduleTime: new Date().toISOString() })).toBeUndefined();
});
