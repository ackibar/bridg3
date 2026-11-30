// Sunucu (sunucu/src/erisim.js) denemeleri, Node'un SQLite'ı üzerinde: node --test mac-sunucu/erisim.test.mjs
// Gerçek sunucuya ve D1'e dokunulmaz: bellekte boş veritabanı (sema.sql).

import { registerHooks } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { D1 } from './d1.mjs';

const SHIM = new URL('./cf-shim.mjs', import.meta.url).href;
registerHooks({ resolve: (s, b, sonraki) => s === 'cloudflare:workers' ? { url: SHIM, shortCircuit: true } : sonraki(s, b) });
const { makineGruplari, cihazAt, erisimDurumu } = await import('../sunucu/src/erisim.js');

const simdi = Date.now();
const MAC_ERISIM = JSON.stringify({
  acik: false, bitis: 0, hangileri: [], ssh_yonet: false,
  makine_adlari: { '100.64.50.20': 'PC1' }, ev_cihazlari: ['Mac', 'Mac-2', 'Mac-GM'],
});
const CIHAZLAR = [
  { ad: 'Mac', platform: 'darwin', son: simdi, tailscale: '100.64.50.10', erisim: MAC_ERISIM },
  { ad: 'Mac-2', platform: 'darwin', son: simdi, tailscale: '100.64.50.10', erisim: null },
  { ad: 'Win', platform: 'win32', son: simdi, tailscale: '100.64.50.20', erisim: null },
  { ad: 'Win-2', platform: 'win32', son: simdi, tailscale: '100.64.50.20', erisim: null },
  { ad: 'Win-GM', platform: 'win32', son: simdi - 3600e3, tailscale: null, erisim: null },
  { ad: 'Laptop', platform: 'win32', son: simdi, tailscale: '100.70.0.5', erisim: null },
];

test('makine gruplama: aynı Tailscale adresi Mac\'in verdiği adla birleşir; elle eşleme adressizi ekler; ev sahibi listede yok', () => {
  const g = makineGruplari(CIHAZLAR, new Set(['Win', 'Laptop']), simdi);
  assert.deepEqual(g.map(x => [x.ad, x.cihazlar]), [['Laptop', ['Laptop']], ['PC1', ['Win', 'Win-2']], ['Win-GM', ['Win-GM']]]);
  assert.equal(g.find(x => x.ad === 'Win-GM').anahtarli, false);
  const elle = CIHAZLAR.map(c => c.ad === 'Mac' ? { ...c, erisim: JSON.stringify({ ...JSON.parse(MAC_ERISIM), makine_cihazlari: { PC1: ['Win', 'Win-2', 'Win-GM', 'Mac-2'] } }) } : c);
  const g2 = makineGruplari(elle, null, simdi);
  assert.deepEqual(g2.find(x => x.ad === 'PC1').cihazlar, ['Win', 'Win-2', 'Win-GM'], 'ev sahibi kimliği (Mac-2) elle eşlemeyle de eklenmez');
  assert.ok(!g2.some(x => x.cihazlar.includes('Mac') || x.cihazlar.includes('Mac-2')));
});

test('erisimDurumu: süresiz açık (bitis null) açık görünür, süre dolmaz', () => {
  const d = erisimDurumu(JSON.stringify({ acik: true, bitis: null, hangileri: ['rustdesk', 'ssh'] }), simdi + 365 * 864e5);
  assert.equal(d.acik, true);
  assert.equal(d.bitis, null);
  assert.deepEqual(d.hangileri, ['rustdesk'], 'SSH hizmet değil');
  assert.equal(erisimDurumu(JSON.stringify({ acik: true, bitis: simdi - 1, hangileri: ['rustdesk'] }), simdi).acik, false);
});

function vt() {
  const db = new D1(':memory:');
  for (const s of fs.readFileSync(new URL('../sunucu/sema.sql', import.meta.url), 'utf8').split(';')) { try { db.db.exec(s); } catch {} }
  const ekle = (sql, ...d) => db.db.prepare(sql).run(...d);
  for (const c of CIHAZLAR) ekle('INSERT INTO cihazlar (ad, platform, son, tailscale, erisim) VALUES (?, ?, ?, ?, ?)', c.ad, c.platform, c.son, c.tailscale, c.erisim);
  for (const [i, c] of ['Mac', 'Win', 'Win-2', 'Laptop'].entries()) ekle('INSERT INTO makineler (cihaz, ozet, olusma) VALUES (?, ?, ?)', c, `ozet${i}`, simdi);
  ekle('INSERT INTO telefonlar (id, ad, ozet, olusma) VALUES (?, ?, ?, ?)', 'tel1', 'Redmi', 'o1', simdi);
  ekle('INSERT INTO telefonlar (id, ad, ozet, olusma) VALUES (?, ?, ?, ?)', 'tel2', 'Eski', 'o2', simdi);
  ekle("INSERT INTO erisim_istekleri (id, kimden, hedef, ne, durum, olusma, guncel) VALUES ('i1', 'Win-2', 'Mac', 'ekran', 'bekliyor', ?, ?)", simdi, simdi);
  return db;
}
const ctx = () => { const l = []; return { waitUntil: p => l.push(p), bitir: () => Promise.all(l) }; };

test('cihazı at (makine): kimlikler silinir, istekler reddedilir, ev sahibine cihaz_at komutu gider; değişen listede durur', async () => {
  const DB = vt(), env = { DB }, c = ctx();
  const komutlar = [];
  const komutEkle = async (_e, _t, k) => { komutlar.push(k); return Response.json({ id: 'k1' }); };
  const t = { id: 'tel1', imzali: { niyet: { tur: 'cihaz_at', makine: 'PC1', cihazlar: ['Win-2', 'Win'], cihaz: 'Mac' } } };
  const eski = await cihazAt(env, { ...t, imzali: { niyet: { ...t.imzali.niyet, cihazlar: ['Win'] } } }, {}, c, komutEkle, async () => {});
  assert.equal(eski.status, 409);
  const r = await (await cihazAt(env, t, {}, c, komutEkle, async () => {})).json();
  await c.bitir();
  assert.deepEqual(r, { ok: true, tur: 'makine', makine: 'PC1', cihazlar: ['Win', 'Win-2'], komut: 'k1', ev: 'Mac', tailscale: 'https://login.tailscale.com/admin/machines' });
  assert.deepEqual((await DB.prepare('SELECT cihaz FROM makineler ORDER BY cihaz').all()).results.map(x => x.cihaz), ['Laptop', 'Mac']);
  assert.equal((await DB.prepare("SELECT durum FROM erisim_istekleri WHERE id = 'i1'").first()).durum, 'reddedildi');
  assert.deepEqual(komutlar, [{ cihaz: 'Mac', tur: 'cihaz_at', metin: JSON.stringify({ makine: 'PC1', cihazlar: ['Win', 'Win-2'] }) }]);
  // İmzasız istek reddedilir.
  assert.equal((await cihazAt(env, { id: 'tel1' }, {}, c, komutEkle, async () => {})).status, 400);
});

test('cihazı at (telefon): öbür telefon iptal edilir; telefon kendini atamaz', async () => {
  const DB = vt(), env = { DB }, c = ctx();
  const temizlenen = [];
  const r = await (await cihazAt(env, { id: 'tel1', imzali: { niyet: { tur: 'cihaz_at', hedef_telefon: 'tel2' } } }, {}, c, null, async (_e, id) => temizlenen.push(id))).json();
  await c.bitir();
  assert.deepEqual(r, { ok: true, ad: 'Eski', tur: 'telefon' });
  assert.equal((await DB.prepare("SELECT iptal FROM telefonlar WHERE id = 'tel2'").first()).iptal, 1);
  assert.deepEqual(temizlenen, ['tel2']);
  assert.equal((await cihazAt(env, { id: 'tel1', imzali: { niyet: { hedef_telefon: 'tel1' } } }, {}, c, null, async () => {})).status, 400);
});
