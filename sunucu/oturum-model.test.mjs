// Oturum modeli: Mac servisi oturum dökümündeki message.model'i bildirir, sunucu saklar, telefon kısa adı gösterir.
// node --test sunucu/oturum-model.test.mjs — D1 yerine bellekte Node SQLite (mac-sunucu/d1.mjs), ağ yok.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';

const SHIM = new URL('../mac-sunucu/cf-shim.mjs', import.meta.url).href;
registerHooks({ resolve: (s, b, sonraki) => (s === 'cloudflare:workers' ? { url: SHIM, shortCircuit: true } : sonraki(s, b)) });
const { D1 } = await import('../mac-sunucu/d1.mjs');
const { makineYonlendir, oturumModeli } = await import('./src/makine.js');
const izleyici = createRequire(import.meta.url)('../yerel/izleyici.js');

const ID = '11111111-2222-3333-4444-555555555555';
function ortam() {
  const DB = new D1(':memory:');
  DB.db.exec(fs.readFileSync(new URL('./sema.sql', import.meta.url), 'utf8'));
  const env = { DB };
  const ctx = { waitUntil() {} };
  const cagir = async (yol, govde) => {
    const url = new URL(`https://x${yol}?cihaz=Mac`);
    const r = await makineYonlendir({ method: 'POST' }, env, ctx, url, async () => govde);
    return { kod: r.status, veri: await r.json() };
  };
  const oturum = id => DB.prepare('SELECT * FROM oturumlar WHERE id = ?').bind(id).first();
  return { env, cagir, oturum };
}

test('olay=model: oturumun modeli saklanır ve güncellenir; geçersiz kimlik reddedilir', async () => {
  const t = ortam();
  await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'istem', metin: 'merhaba', cwd: '/x/proje' });
  assert.equal((await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'model', metin: 'claude-opus-5-5' })).kod, 200);
  let o = await t.oturum(ID);
  assert.equal(o.model, 'claude-opus-5-5');
  assert.equal(o.cwd, '/x/proje'); // başka alanlara dokunulmaz
  assert.equal(o.durum, 'calisiyor');
  await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'model', metin: 'claude-sonnet-5-5[1m]' });
  assert.equal((await t.oturum(ID)).model, 'claude-sonnet-5-5[1m]');
  assert.equal((await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'model', metin: '<synthetic>' })).kod, 400);
  assert.equal(oturumModeli('a b'), null);
  assert.equal(oturumModeli(42), null);
});

test('geçmiş oturumlar: model yeni ve bilinen oturumda yazılır', async () => {
  const t = ortam();
  const ID2 = '11111111-2222-3333-4444-666666666666';
  await t.cagir('/olay', { cihaz: 'Mac', oturum: ID, olay: 'istem', metin: 'x' });
  const r = await t.cagir('/gecmis/oturumlar', { cihaz: 'Mac', oturumlar: [
    { id: ID, baslik: 'a', model: 'claude-haiku-4-5' },
    { id: ID2, baslik: 'b', cwd: '/y', model: 'claude-fable-5-1', olusma: 1, guncel: 2 },
  ] });
  assert.equal(r.veri.n, 2);
  assert.equal((await t.oturum(ID)).model, 'claude-haiku-4-5');
  assert.equal((await t.oturum(ID2)).model, 'claude-fable-5-1');
});

test('izleyici: döküm satırından model; alt ajan ve yapay satırlar sayılmaz; geçmiş listesinde son model', () => {
  assert.equal(izleyici.satirModeli({ type: 'assistant', message: { model: 'claude-opus-5-5' } }), 'claude-opus-5-5');
  assert.equal(izleyici.satirModeli({ type: 'assistant', isSidechain: true, message: { model: 'claude-haiku-4-5' } }), null);
  assert.equal(izleyici.satirModeli({ type: 'assistant', message: { model: '<synthetic>' } }), null);
  assert.equal(izleyici.satirModeli({ type: 'user', message: { model: 'x' } }), null);
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-claude-'));
  fs.mkdirSync(path.join(kok, 'projects', '-x-proje'), { recursive: true });
  const satir = o => JSON.stringify({ timestamp: new Date().toISOString(), cwd: '/x/proje', sessionId: ID, ...o });
  fs.writeFileSync(path.join(kok, 'projects', '-x-proje', `${ID}.jsonl`), [
    satir({ type: 'user', message: { content: 'merhaba' } }),
    satir({ type: 'assistant', message: { model: 'claude-sonnet-5-5', content: [{ type: 'text', text: 'selam' }] } }),
    satir({ type: 'assistant', isSidechain: true, message: { model: 'claude-haiku-4-5', content: [] } }),
    satir({ type: 'assistant', message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: 'tamam' }] } }),
  ].join('\n') + '\n');
  const [o] = izleyici.gecmisOturumlar({ claude_dizin: kok });
  assert.equal(o.id, ID);
  assert.equal(o.model, 'claude-opus-5-5');
});

test('telefon: kısa ad (Opus, Sonnet, Haiku, Fable) oturumun bildirdiği modelden', async () => {
  const kaynak = fs.readFileSync(new URL('./public/ekranlar.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  // modelAdi tarayıcı modülünde; yalnız işlevi çıkarıp denenir (localStorage yok).
  const govde = /const MODEL_AD = [^\n]+\nfunction modelAdi[\s\S]*?\n}\n/.exec(kaynak)[0];
  const modelAdi = new Function(`${govde}; return modelAdi;`)();
  for (const [m, ad] of [['claude-opus-5-5', 'Opus'], ['claude-sonnet-5-5[1m]', 'Sonnet'], ['claude-haiku-4-5', 'Haiku'], ['claude-fable-5-1', 'Fable'], [null, '']]) { // bilinmeyen model başlıkta hiç yazılmaz
    assert.equal(modelAdi({ id: ID, model: m }, {}), ad, String(m));
  }
});
