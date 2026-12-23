// Regenerate only tariff-derived preview data and affected contract fields.
import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

const path = "packages/domain/shipping-rates.ts";
const source = readFileSync(path, "utf8");
const transpiled = ts
  .transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  })
  .outputText.replace(
    'from "zod"',
    `from ${JSON.stringify(import.meta.resolve("zod"))}`,
  );
const { satsunicgoReferenceRates } = await import(
  `data:text/javascript;base64,${Buffer.from(transpiled).toString("base64")}`
);
const json = JSON.stringify(satsunicgoReferenceRates);
writeFileSync("docs/previews/shipping-rates030/reference.json", json + "\n");

const previewPath = "docs/previews/shipping-rates030/index.html";
let preview = readFileSync(previewPath, "utf8");
const start = preview.indexOf("<script>") + "<script>".length;
const script = preview.slice(start, preview.lastIndexOf("</script>"));
const js = ts.createSourceFile(
  "preview.js",
  script,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.JS,
);
let initializer;
const visitPreview = (node) => {
  if (ts.isVariableDeclaration(node) && node.name.getText(js) === "config")
    initializer = node.initializer;
  ts.forEachChild(node, visitPreview);
};
visitPreview(js);
if (!initializer || !ts.isObjectLiteralExpression(initializer))
  throw Error("PREVIEW_CONFIG_NOT_FOUND");
preview =
  preview.slice(0, start + initializer.getStart(js)) +
  json +
  preview.slice(start + initializer.end);
writeFileSync(previewPath, preview);

const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
const contractPath =
  "docs/enterprise/2026-10-10/review/CONTRACT-REFERENCES.json";
const contracts = JSON.parse(readFileSync(contractPath, "utf8"));
const chapterPath = "docs/enterprise/2026-10-10/38-data-dictionary.md";
let chapter = readFileSync(chapterPath, "utf8");
let updated = 0;
const visit = (node) => {
  if (ts.isVariableDeclaration(node) && node.initializer) {
    const name = node.name.getText(ast);
    const record = contracts[path].schemas.find((item) => item.name === name);
    if (record) {
      let object;
      const findObject = (n) => {
        if (
          !object &&
          ts.isCallExpression(n) &&
          ts.isPropertyAccessExpression(n.expression) &&
          n.expression.name.text === "object" &&
          ts.isObjectLiteralExpression(n.arguments[0])
        )
          object = n.arguments[0];
        ts.forEachChild(n, findObject);
      };
      findObject(node.initializer);
      if (!object) throw Error(`SCHEMA_OBJECT_NOT_FOUND:${name}`);
      record.line =
        ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
      for (const field of record.fields) {
        const property = object.properties.find(
          (p) => p.name?.getText(ast) === field.name,
        );
        if (!property || !ts.isPropertyAssignment(property))
          throw Error(`SCHEMA_FIELD_NOT_FOUND:${name}.${field.name}`);
        field.constraint = property.initializer
          .getText(ast)
          .replace(/\s+/g, " ");
        field.line =
          ast.getLineAndCharacterOfPosition(property.getStart(ast)).line + 1;
      }
      const heading = `### ${name} — kiểm tra dữ liệu`;
      const begin = chapter.indexOf(heading);
      if (begin === -1) throw Error(`CHAPTER_SECTION_NOT_FOUND:${name}`);
      const next = chapter.indexOf("\n### ", begin + heading.length);
      const end = next === -1 ? chapter.length : next;
      let section = chapter.slice(begin, end);
      for (const field of record.fields) {
        const constraint = field.constraint
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;")
          .replaceAll("|", "\\|");
        section = section.replace(
          new RegExp(`^\\| \`${field.name}\` \\| .*? \\| (.*?) \\|$`, "m"),
          `| \`${field.name}\` | \`${constraint}\` | $1 |`,
        );
      }
      chapter = chapter.slice(0, begin) + section + chapter.slice(end);
      updated++;
    }
  }
  ts.forEachChild(node, visit);
};
visit(ast);
if (updated !== 3) throw Error("UNEXPECTED_TARIFF_SCHEMA_COUNT");
writeFileSync(contractPath, JSON.stringify(contracts, null, 2) + "\n");
writeFileSync(chapterPath, chapter);
console.log(
  JSON.stringify({
    preview: "regenerated from current tariff",
    tariffSchemasUpdated: updated,
    scope:
      "Tariff fields only; other enterprise documentation remains its original source snapshot.",
  }),
);
