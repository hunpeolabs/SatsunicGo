import ts from 'typescript';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const DISABLED_SEPAY_SOURCE = 'functions/src/purchase-sepay-disabled.ts';
export const DISABLED_SEPAY_SOURCE_SHA256 = '9716333ad134b83401ef8fb2f57dca463bf08e670a77ee8923a4a6d35046c919';
export const LIVE_PURCHASE_ENVIRONMENT = Object.freeze({ PURCHASE_PRODUCTION_TEST_ARTIFACT: 'disabled', PURCHASE_SEPAY_SANDBOX_ENABLED: 'false' });
export const LIVE_PURCHASE_ENV_BYTES = 'PURCHASE_PRODUCTION_TEST_ARTIFACT=disabled\nPURCHASE_SEPAY_SANDBOX_ENABLED=false\n';
const kinds = new Map([['purchaseSePayPayment','onCall'], ['purchaseSePayIpn','onRequest'], ['purchaseSePayInboxWorker','onDocumentCreated']]);

export function disabledSePayMetadata(inventory = []) {
  const rows = inventory.filter(row => row.source === DISABLED_SEPAY_SOURCE);
  if (!rows.length) return new Set();
  const names = new Set();
  for (const row of rows) {
    if (Object.keys(row).sort().join(',') !== 'kind,name,region,source' || row.region !== 'asia-southeast1' || kinds.get(row.name) !== row.kind || names.has(row.name)) throw Error('DISABLED_SEPAY_METADATA');
    names.add(row.name);
  }
  if (names.size !== kinds.size) throw Error('DISABLED_SEPAY_SET_INCOMPLETE');
  return names;
}

/** The normal production artifact retains only the exact disabled endpoint bindings. */
export function assertCompiledDisabledSePayExports(compiled, inventory = []) {
  const names = disabledSePayMetadata(inventory);
  if (!names.size) return names;
  const ast = ts.createSourceFile('index.js', compiled, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (ast.parseDiagnostics.length) throw Error('DISABLED_SEPAY_COMPILED_SHAPE');
  const declarations = ast.statements.filter(ts.isVariableStatement).flatMap(node => node.declarationList.declarations);
  const imports = declarations.filter(node => node.initializer && ts.isCallExpression(node.initializer) && ts.isIdentifier(node.initializer.expression) && node.initializer.expression.text === 'require' && node.initializer.arguments.length === 1 && ts.isStringLiteral(node.initializer.arguments[0]) && node.initializer.arguments[0].text === './purchase-sepay-disabled');
  const binding = imports[0];
  if (imports.length !== 1 || !ts.isIdentifier(binding.name) || !(binding.parent.flags & ts.NodeFlags.Const) || binding.parent.declarations.length !== 1) throw Error('DISABLED_SEPAY_COMPILED_BINDING');
  const alias = binding.name.text, allowed = new Set([binding.name]), seen = new Set();
  function visit(node) {
    if (ts.isIdentifier(node) && names.has(node.text)) {
      const member = node.parent, assignment = member.parent;
      if (ts.isPropertyAccessExpression(member) && member.name === node && ts.isIdentifier(member.expression) && member.expression.text === 'exports' && ts.isBinaryExpression(assignment) && assignment.left === member && assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        let value = assignment.right;
        while (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.EqualsToken) value = value.right;
        if (ts.isVoidExpression(value) && ts.isNumericLiteral(value.expression) && value.expression.text === '0') allowed.add(node);
        else if (!seen.has(node.text) && ts.isExpressionStatement(assignment.parent) && assignment.parent.parent === ast && ts.isPropertyAccessExpression(value) && !value.questionDotToken && ts.isIdentifier(value.expression) && value.expression.text === alias && value.name.text === node.text && value === assignment.right) {
          seen.add(node.text); allowed.add(node); allowed.add(value.expression); allowed.add(value.name);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  function verify(node) {
    if (ts.isIdentifier(node) && (names.has(node.text) || node.text === alias) && !allowed.has(node)) throw Error('DISABLED_SEPAY_BINDING_ESCAPES');
    if (ts.isStringLiteralLike(node) && names.has(node.text)) throw Error('DISABLED_SEPAY_BINDING_ESCAPES');
    ts.forEachChild(node, verify);
  }
  verify(ast);
  if (seen.size !== names.size) throw Error('DISABLED_SEPAY_COMPILED_SHAPE');
  return names;
}

export function assertDisabledSePayModule(root, inventory) {
  if (!disabledSePayMetadata(inventory).size) return;
  const file = join(root, 'lib/functions/src/purchase-sepay-disabled.js');
  const digest = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (digest !== 'f44352cd7c34aec1b1ee4fa9e09d5247233beeecc75aad870425a6dcaacd9327') throw Error('DISABLED_SEPAY_COMPILED_MODULE');
}
