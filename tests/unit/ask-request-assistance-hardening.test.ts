import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  requestAssistanceIntent,
  requestAssistanceAnswer,
} from "../../src/features/ask/request-assistance";
import {
  buildAnswer,
  retrieveSelection,
} from "../../src/features/ask/knowledge";
import {
  publicCopy,
  purchaseTerms,
} from "../../packages/domain/public-content";
it.each([
  "Tôi muốn nhờ mua hộ tai nghe không có sẵn, tôi có link sản phẩm.",
  "Mua hộ tai nghe từ Mỹ",
  "mình muốn mua hộ giày, màu xanh",
  "I want to request buying assistance for headphones, I have the product link.",
  "Please help me buy headphones from the US",
  "request purchase assistance for a camera",
])("explicit assistance returns reversible form guidance: %s", (text) => {
  expect(requestAssistanceIntent(text)).toBe(true);
});
it.each([
  "Tôi không muốn nhờ mua hộ tai nghe",
  "Đừng mua hộ tai nghe",
  "I do not want to request buying assistance",
  "Mua hộ là gì?",
  "Quy trình mua hộ như thế nào",
  "How does buying assistance work?",
  "mua hộ tai nghe và thanh toán ngay",
  "mua hộ tai nghe, chuyển khoản 500000",
  "mua hộ tai nghe và xác nhận đơn",
  "help me buy headphones and pay now",
  "help me buy headphones, track order SG-123",
])(
  "does not reinterpret negation, information or consequential mixed action as form intent: %s",
  (text) => {
    expect(requestAssistanceIntent(text)).toBe(false);
  },
);
it.each(["vi", "en"] as const)(
  "guidance has actionable request destination and no submitted draft or monetary command: %s",
  (language) => {
    const answer = requestAssistanceAnswer(language);
    expect(answer.action).toBe("request");
    expect(answer.draft).toBeUndefined();
    expect(answer.shoppingDraft).toBeUndefined();
    expect(answer.paragraphs.join(" ")).toMatch(
      language === "vi"
        ? /toàn bộ số tiền hiển thị/
        : /displayed amount in full/,
    );
  },
);
it.each(["vi", "en"] as const)(
  "new purchase fallback payment terms align with full initial checkout: %s",
  (language) => {
    for (const topic of ["deposit", "request", "workflow"]) {
      const answer = buildAnswer({ topic }, language);
      expect(answer.paragraphs.join(" ")).not.toMatch(
        /50%|đợt một|đợt hai|two installments|first installment|second installment/iu,
      );
      expect(answer.paragraphs.join(" ")).toMatch(
        language === "vi" ? /toàn bộ/ : /in full/,
      );
    }
  },
);
it("observed standalone phrase previously selected hardcoded workflow fallback", () => {
  expect(
    retrieveSelection({
      question: "Mua hộ tai nghe từ Mỹ",
      history: [],
      sessionId: "test",
      language: "vi",
    }).topic,
  ).toBe("workflow");
  expect(buildAnswer({ topic: "workflow" }, "vi").paragraphs[0]).toContain(
    "thanh toán toàn bộ số tiền hiển thị",
  );
});
it("public source workflow, fees and custom terms no longer advertise two installments", () => {
  const content = [
    publicCopy["how-it-works"][1],
    publicCopy.fees[1],
    purchaseTerms.sections.find((s) => s.id === "custom-products")!.body,
  ];
  expect(content.join(" ")).not.toMatch(/hai đợt|đợt một|đợt hai|50%/u);
  expect(content.every((text) => text.includes("toàn bộ"))).toBe(true);
});

it("public source still describes canonical full upfront payment while AI is paused", () => {
  const publicSource = readFileSync("functions/src/public.ts", "utf8");
  expect(publicSource).not.toContain("thanh toán hai đợt");
  expect(publicSource).toContain("thanh toán toàn bộ số tiền hiển thị");
});
