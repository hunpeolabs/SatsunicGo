import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePublicConfig } from '../../scripts/release/public-config.mjs';
const base = { VITE_FIREBASE_API_KEY: 'public-test-key', VITE_FIREBASE_PROJECT_ID: 'satsunicgo', VITE_FIREBASE_APP_ID: '1:278913913091:web:e40355cd8ad5abe00f9936', VITE_FIREBASE_AUTH_DOMAIN: 'satsunicgo.firebaseapp.com', VITE_FIREBASE_STORAGE_BUCKET: 'satsunicgo.firebasestorage.app', VITE_FIREBASE_REGION: 'asia-southeast1', VITE_RECAPTCHA_ENTERPRISE_SITE_KEY: 'appcheck_public_key_1234567890' };
test('adaptive risk defaults off and requires a distinct well-formed key when enabled', () => {
  assert.equal(validatePublicConfig(base).ok, true);
  assert.equal(validatePublicConfig({ ...base, VITE_RISK_ADMISSION_ENABLED: 'false' }).ok, true);
  assert.equal(validatePublicConfig({ ...base, VITE_RISK_ADMISSION_ENABLED: 'true' }).ok, false);
  assert.equal(validatePublicConfig({ ...base, VITE_RISK_ADMISSION_ENABLED: 'true', VITE_RISK_SCORE_SITE_KEY: base.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY }).ok, false);
  assert.equal(validatePublicConfig({ ...base, VITE_RISK_ADMISSION_ENABLED: 'true', VITE_RISK_SCORE_SITE_KEY: 'dedicated_public_key_1234567890' }).ok, true);
  assert.equal(validatePublicConfig({ ...base, VITE_RISK_ADMISSION_ENABLED: 'yes' }).ok, false);
});
