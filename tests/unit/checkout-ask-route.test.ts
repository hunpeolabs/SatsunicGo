import { expect, it } from "vitest";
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
