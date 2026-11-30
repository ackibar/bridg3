import test from 'node:test';
import assert from 'node:assert/strict';
import { modelAdi } from './public/isci-mantik.js';

test('modelAdi: Claude ve Gemini model kimliklerini okunur ada çevirir', () => {
  assert.equal(modelAdi('opus'), 'Opus');
  assert.equal(modelAdi('sonnet'), 'Sonnet');
  assert.equal(modelAdi('haiku'), 'Haiku');
  assert.equal(modelAdi('fable'), 'Fable');
  assert.equal(modelAdi('claude-opus-5-5-20261001'), 'Opus');
  assert.equal(modelAdi('claude-sonnet-4-5'), 'Sonnet');
  assert.equal(modelAdi('gemini-4-argon-medium'), 'Argon Medium');
  assert.equal(modelAdi('gemini-2.5-pro'), 'Pro');
  assert.equal(modelAdi('gemini-4-argon-medium[1m]'), 'Argon Medium');
  assert.equal(modelAdi(''), '');
  assert.equal(modelAdi(null), '');
});
