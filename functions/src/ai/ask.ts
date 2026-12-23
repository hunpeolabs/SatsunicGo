import { approvedKnowledgeAnswer } from "./approved-knowledge";
import { askImageSchema } from "../../../packages/domain/ask-images";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { z } from "zod";
import { requireVerifiedGoogle } from "../auth/guards";
import { riskTransport } from "../security/risk-admission";
import { assertSafeTelemetryEnvironment } from "./telemetry-policy";
import { modelPausedError } from "./model-pause";

assertSafeTelemetryEnvironment(process.env);
const input = z
  .object({
    images: z.array(askImageSchema).max(3).default([]),
    conversationId: z.string().uuid().optional(),
    question: z.string().trim().min(1).max(1000),
    sessionId: z.string().uuid(),
    language: z.enum(["vi", "en"]),
    history: z.array(z.string().trim().min(1).max(1000)).max(6).default([]),
    orderId: z
      .string()
      .regex(/^[a-zA-Z0-9-]{1,80}$/)
      .optional(),
  })
  .strict();
export const ask = onCall(
  {
    region: "asia-southeast1",
    maxInstances: 2,
    concurrency: 4,
    timeoutSeconds: 30,
    enforceAppCheck: process.env.FUNCTIONS_EMULATOR !== "true",
  },
  async (req, response) => {
    const transport = riskTransport(req.data);
    const p = input.safeParse(transport.business);
    if (!p.success)
      throw new HttpsError("invalid-argument", "Câu hỏi không hợp lệ.");
    const uid = requireVerifiedGoogle(req.auth);
    const evidence = await approvedKnowledgeAnswer(
      uid,
      p.data,
      response?.signal,
    );
    if (evidence) {
      await response?.sendChunk({ type: "answer", answer: evidence });
      return evidence;
    }
    throw modelPausedError();
  },
);
