import { expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { SiteFooter } from "../../src/app/SiteChrome";
import { readFileSync } from "node:fs";
import ts from "typescript";

it("public routes do not mount the paused model composer and retain seller contact", () => {
  const app = ts.createSourceFile("App.tsx", readFileSync(new URL("../../src/app/App.tsx", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const tags: string[] = [];
  function visit(node: ts.Node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) tags.push(node.tagName.getText(app));
    ts.forEachChild(node, visit);
  }
  visit(app);
  expect(tags).not.toContain("Ask");
  expect(tags).toContain("SiteFooter");
  const footer = readFileSync(new URL("../../src/app/SiteChrome.tsx", import.meta.url), "utf8");
  expect(footer).toContain("Chat với người mua hộ");
  expect(footer).toContain("messengerUrl");
  expect(footer).toContain("zaloUrl");
});

const purchase = vi.hoisted(() => ({
  config: null as { messengerUrl: string; zaloUrl: string } | null,
  loading: false,
}));
vi.mock("../../src/shared/purchase-config", () => ({
  usePurchaseConfig: () => ({ config: purchase.config, loading: purchase.loading }),
}));
function floatingChatLink(messengerUrl = "", zaloUrl = "") {
  purchase.config = { messengerUrl, zaloUrl };
  purchase.loading = false;
  const html = renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(SiteFooter)),
  );
  expect(html).not.toContain("<details");
  const link = html.match(/<a[^>]*class="purchaseSupportChat"[^>]*>.*?<\/a>/);
  expect(link).not.toBeNull();
  return link![0];
}
it("opens the configured Messenger connection directly with its icon", () => {
  const link = floatingChatLink(
    "https://m.me/example-page",
    "https://zalo.me/example",
  );
  expect(link).toContain('href="https://m.me/example-page"');
  expect(link).toContain('target="_blank"');
  expect(link).toContain('rel="noopener noreferrer"');
  expect(link).toContain('data-icon="messenger"');
  expect(link).toContain("Chat với người mua hộ qua Messenger");
  expect(link).not.toContain("zalo.me");
});
it("preserves configured Zalo and support fallback without a Messenger connection", () => {
  const zalo = floatingChatLink("", "https://zalo.me/example");
  expect(zalo).toContain('href="https://zalo.me/example"');
  expect(zalo).toContain("Chat với người mua hộ qua Zalo");
  expect(zalo).not.toContain('data-icon="messenger"');
  const missing = floatingChatLink();
  expect(missing).toContain('href="/support"');
  expect(missing).toContain('data-icon="messenger"');
  expect(missing).toContain("Messenger chưa được cấu hình");
});

it("waits for the CRM contact configuration before allowing the first click", () => {
  purchase.config = null;
  purchase.loading = true;
  const html = renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(SiteFooter)),
  );
  const button = html.match(/<button[^>]*class="purchaseSupportChat"[^>]*>/);
  expect(button?.[0]).toContain("disabled");
  expect(button?.[0]).toContain("Đang tải thông tin liên hệ");
  expect(html).not.toMatch(/<a[^>]*class="purchaseSupportChat"/);
});
