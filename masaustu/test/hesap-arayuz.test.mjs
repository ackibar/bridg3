import { test } from 'node:test';
import assert from 'node:assert/strict';
import { yerelHesapNo, yerelHesapHedef } from '../arayuz/bilesen/hesap-secim.js';

test('hesap seçimi: yerel yuvadaki adlandırılmış hesap canlı sohbet hesabına çevrilir', () => {
  const hesaplar = [{ id: 'claude-teams-id', ad: 'Claude Teams' }];
  const cihazlar = [{ ad: 'Mac-2', makine: 'Mac', hesap: 'Claude Teams' }];
  const yereller = [{ no: 1, cihaz: 'Mac' }, { no: 2, cihaz: 'Mac-2' }];
  assert.equal(yerelHesapNo('claude-teams-id', hesaplar, cihazlar, yereller), 2);
});

test('hesap seçimi: canlı sohbetten yerel başka hesaba geçiş görev hedefini bulur', () => {
  assert.equal(yerelHesapHedef(2, [{ id: 'claude-teams-id', ad: 'Claude Teams' }],
    [{ ad: 'Mac-2', makine: 'Mac', hesap: 'Claude Teams' }], [{ no: 2, cihaz: 'Mac-2' }]), 'claude-teams-id');
});

test('hesap seçimi: başka cihazdaki hesap görev olarak kalır', () => {
  assert.equal(yerelHesapNo('remote', [{ id: 'remote', ad: 'Claude Teams' }],
    [{ ad: 'Win', makine: 'PC', hesap: 'Claude Teams' }], [{ no: 2, cihaz: 'Mac-2' }]), null);
});

test('hesap seçimi: aynı makinedeki Claude dışı işçi yerel hesaba çevrilmez', () => {
  const hesaplar = [{ id: 'codex', ad: 'Codex' }, { id: 'max', ad: 'Claude Max' }];
  const cihazlar = [{ ad: 'Mac-CX', makine: 'Mac', hesap: 'Codex' }, { ad: 'Mac', makine: 'Mac', hesap: 'Claude Max' }];
  const yereller = [{ no: 1, cihaz: 'Mac' }, { no: 2, cihaz: 'Mac-2' }];
  assert.equal(yerelHesapNo('codex', hesaplar, cihazlar, yereller), null);
  assert.equal(yerelHesapNo('max', hesaplar, cihazlar, yereller), 1);
});

test('hesap seçimi: Gemini CLI (Mac-GM) yerel Claude hesabına eşlenmez', () => {
  const hesaplar = [{ id: 'gemini', ad: 'Gemini' }, { id: 'max', ad: 'Claude Max' }];
  const cihazlar = [{ ad: 'Mac-GM', makine: 'Mac', hesap: 'Gemini' }, { ad: 'Mac', makine: 'Mac', hesap: 'Claude Max' }];
  const yereller = [{ no: 1, cihaz: 'Mac' }, { no: 2, cihaz: 'Mac-2' }];
  assert.equal(yerelHesapNo('gemini', hesaplar, cihazlar, yereller), null);
  assert.equal(yerelHesapNo('max', hesaplar, cihazlar, yereller), 1);
});
