import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
const config = JSON.parse(readFileSync(new URL('../../firebase.json', import.meta.url), 'utf8'));
const rules = config.hosting.headers;
const value = (rule, key) => rule.headers.find(header => header.key === key)?.value;
test('owned verification document alone permits same-origin framing and remains uncached/unindexed', () => {
  const main = rules.find(rule => rule.source === '**'), child = rules.find(rule => rule.source === '/risk-verification.html');
  assert.equal(value(main, 'X-Frame-Options'), 'DENY'); assert.match(value(main, 'Content-Security-Policy'), /frame-ancestors 'none'/);
  assert.ok(rules.indexOf(child) > rules.indexOf(main)); assert.equal(value(child, 'X-Frame-Options'), 'SAMEORIGIN');
  assert.equal(value(child, 'Cache-Control'), 'no-store'); assert.equal(value(child, 'X-Robots-Tag'), 'noindex, nofollow');
  const csp = value(child, 'Content-Security-Policy'); assert.match(csp, /frame-ancestors 'self'/); assert.match(csp, /default-src 'none'/); assert.ok(!csp.includes('unsafe-eval')); assert.ok(!csp.includes('*'));
  const html = readFileSync(new URL('../../public/risk-verification.html', import.meta.url), 'utf8');
  const meta = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1];
  assert.equal(meta, csp.replace("frame-ancestors 'self'; ", ''));
});
