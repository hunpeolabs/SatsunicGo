import { randomUUID } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import type { CallableRequest } from "firebase-functions/v2/https";
import { ask } from "../../functions/src/ai/ask";
import { askWebDiscovery } from "../../functions/src/ai/research-live";
import { approvedKnowledgeAnswer } from "../../functions/src/ai/approved-knowledge";

vi.mock("../../functions/src/ai/approved-knowledge", () => ({
  approvedKnowledgeAnswer: vi.fn().mockResolvedValue(null),
}));
const auth = {
  uid: "customer",
  token: { email_verified: true, firebase: { sign_in_provider: "google.com" } },
};
const question = {
  sessionId: randomUUID(),
  language: "vi",
  question: "Tìm sản phẩm ở Mỹ",
};
const discovery = {
  conversationId: randomUUID(),
  expectedVersion: 0,
  query: "Shoes",
  market: "US",
};
const request = (data: unknown) => ({ auth, data }) as CallableRequest;
const paused = {
  code: "failed-precondition",
  details: { reason: "ASK_MODEL_PAUSED" },
};
afterEach(() => vi.unstubAllGlobals());

it("both model-backed callable entry points are disabled before provider or paid admission", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  await expect(ask.run(request(question))).rejects.toMatchObject(paused);
  await expect(askWebDiscovery.run(request(discovery))).rejects.toMatchObject(
    paused,
  );
  expect(fetch).not.toHaveBeenCalled();
});
it("paused endpoints preserve verified Google and bounded input checks", async () => {
  await expect(
    ask.run({ data: question } as CallableRequest),
  ).rejects.toMatchObject({ code: "unauthenticated" });
  await expect(
    askWebDiscovery.run({ data: discovery } as CallableRequest),
  ).rejects.toMatchObject({ code: "unauthenticated" });
  await expect(
    ask.run(request({ ...question, question: "" })),
  ).rejects.toMatchObject({ code: "invalid-argument" });
  await expect(
    askWebDiscovery.run(request({ ...discovery, query: "" })),
  ).rejects.toMatchObject({ code: "invalid-argument" });
});
it("deterministic approved evidence remains accessible to the verified customer", async () => {
  const evidence = {
    title: "Thông tin",
    paragraphs: ["Hướng dẫn mua hộ Mỹ."],
    bullets: [],
    sourceIds: [],
    language: "vi",
    action: "workflow",
  } as const;
  vi.mocked(approvedKnowledgeAnswer).mockResolvedValueOnce({
    ...evidence,
    paragraphs: [...evidence.paragraphs],
    bullets: [],
    sourceIds: [],
  });
  await expect(ask.run(request(question))).resolves.toEqual(evidence);
});
