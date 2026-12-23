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
function assertCompiledDisabledBindings(compiled, names, source, errorPrefix) {
  if (!names.size) return names;
  const ast = ts.createSourceFile('index.js', compiled, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  if (ast.parseDiagnostics.length) throw Error(`${errorPrefix}_COMPILED_SHAPE`);
  const declarations = ast.statements.filter(ts.isVariableStatement).flatMap(node => node.declarationList.declarations);
  const imports = declarations.filter(node => node.initializer && ts.isCallExpression(node.initializer) && ts.isIdentifier(node.initializer.expression) && node.initializer.expression.text === 'require' && node.initializer.arguments.length === 1 && ts.isStringLiteral(node.initializer.arguments[0]) && node.initializer.arguments[0].text === source);
  const binding = imports[0];
  if (imports.length !== 1 || !ts.isIdentifier(binding.name) || !(binding.parent.flags & ts.NodeFlags.Const) || binding.parent.declarations.length !== 1) throw Error(`${errorPrefix}_COMPILED_BINDING`);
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
    if (ts.isIdentifier(node) && (names.has(node.text) || node.text === alias) && !allowed.has(node)) throw Error(`${errorPrefix}_BINDING_ESCAPES`);
    if (ts.isStringLiteralLike(node) && names.has(node.text)) throw Error(`${errorPrefix}_BINDING_ESCAPES`);
    ts.forEachChild(node, verify);
  }
  verify(ast);
  if (seen.size !== names.size) throw Error(`${errorPrefix}_COMPILED_SHAPE`);
  return names;
}

export function assertCompiledDisabledSePayExports(compiled, inventory = []) {
  return assertCompiledDisabledBindings(compiled, disabledSePayMetadata(inventory), './purchase-sepay-disabled', 'DISABLED_SEPAY');
}

export function assertDisabledSePayModule(root, inventory) {
  if (!disabledSePayMetadata(inventory).size) return;
  const file = join(root, 'lib/functions/src/purchase-sepay-disabled.js');
  const digest = createHash('sha256').update(readFileSync(file)).digest('hex');
  if (digest !== 'f44352cd7c34aec1b1ee4fa9e09d5247233beeecc75aad870425a6dcaacd9327') throw Error('DISABLED_SEPAY_COMPILED_MODULE');
}

const PAUSED_ASK_SOURCE = 'functions/src/ai/ask-paused-endpoints.ts';
const PAUSED_ASK_SOURCE_SHA256 = '614d1e6b78deeb0d9216c408bc2d6b76ff1af8f00567d7482e19a12aeeb6dab1';
const pausedAskKinds = new Map([['askWorkflow','onCall'], ['currentAskConversation','onCall'], ['askFeedbackCleanup','onSchedule']]);
function pausedAskMetadata(inventory = []) {
  const rows = inventory.filter(row => row.source === PAUSED_ASK_SOURCE);
  if (!rows.length) return new Set();
  const names = new Set();
  for (const row of rows) {
    if (Object.keys(row).sort().join(',') !== 'kind,name,region,source' || row.region !== 'asia-southeast1' || pausedAskKinds.get(row.name) !== row.kind || names.has(row.name)) throw Error('PAUSED_ASK_METADATA');
    names.add(row.name);
  }
  if (names.size !== pausedAskKinds.size) throw Error('PAUSED_ASK_SET_INCOMPLETE');
  return names;
}

export function assertPausedAskArtifact(root, compiled, inventory) {
  const names = pausedAskMetadata(inventory);
  if (!names.size) {
    if (disabledSePayMetadata(inventory).size) throw Error("PAUSED_ASK_SET_INCOMPLETE");
    return;
  }
  assertCompiledDisabledBindings(compiled, names, './ai/ask-paused-endpoints', 'PAUSED_ASK');
  const file = join(root, 'lib/functions/src/ai/ask-paused-endpoints.js');
  if (createHash('sha256').update(readFileSync(file)).digest('hex') !== '14aa42606a553102915bbf79f50de3cbef72581dfefb437c72e5426f3ac8c7aa') throw Error('PAUSED_ASK_COMPILED_MODULE');
}

/** Run after the existing holds have stripped the original Ask workflow/cleanup exports. */
export function retainPausedAskEndpoints(root, deploymentFunctions, promotion) {
  if (createHash('sha256').update(readFileSync(join(root, PAUSED_ASK_SOURCE))).digest('hex') !== PAUSED_ASK_SOURCE_SHA256) throw Error('PAUSED_ASK_SOURCE_UNREVIEWED');
  const rows = [...pausedAskKinds].map(([name, kind]) => ({ name, kind, region: 'asia-southeast1', source: PAUSED_ASK_SOURCE }));
  if (rows.some(row => !promotion.heldExports.includes(row.name) || promotion.inventory.some(item => item.name === row.name))) throw Error('PAUSED_ASK_ORIGINAL_HOLD_REQUIRED');
  const compiled = promotion.compiled + '\nconst paused_ask_endpoints = require("./ai/ask-paused-endpoints");\n' + rows.map(row => `exports.${row.name} = paused_ask_endpoints.${row.name};`).join('\n') + '\n';
  const inventory = [...promotion.inventory, ...rows];
  assertPausedAskArtifact(deploymentFunctions, compiled, inventory);
  return { compiled, inventory, heldExports: promotion.heldExports.filter(name => !pausedAskKinds.has(name)) };
}
