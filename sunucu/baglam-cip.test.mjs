// Telefonda bağlam çipi: sunucu alan saklama/iletimi (POST /gecmis/oturumlar baglam), çip renk eşlemesi, önbellek işareti ve
// /compact eylemi (mevcut telefon → oturum mesaj yolu, 3 sn geri al). D1 yerine bellekte Node SQLite, ağ yok.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const SHIM = new URL('../mac-sunucu/cf-shim.mjs', import.meta.url).href;
registerHooks({ resolve: (s, b, sonraki) => (s === 'cloudflare:workers' ? { url: SHIM, shortCircuit: true } : sonraki(s, b)) });
const { D1 } = await import('../mac-sunucu/d1.mjs');
const { makineYonlendir, baglamAlanlari } = await import('./src/makine.js');
const { olayEki } = await import('./src/yayin.js');
const m = await import('./public/baglam-mantik.js');
const { kotaRenk } = await import('./public/kota-renk.js');

const ID = '11111111-2222-3333-4444-555555555555';
function ortam() {
  const DB = new D1(':memory:');
  DB.db.exec(fs.readFileSync(new URL('./sema.sql', import.meta.url), 'utf8'));
  const env = { DB }, ctx = { waitUntil() {} };
  const cagir = async (yol, govde, cihaz = 'Mac') => {
    const r = await makineYonlendir({ method: 'POST' }, env, ctx, new URL(`https://x${yol}`), async () => ({ cihaz, ...govde }));
    return { kod: r.status, veri: await r.json(), ek: olayEki(r) };
  };
  const satir = () => DB.db.prepare('SELECT * FROM oturumlar WHERE id = ?').get(ID);
  return { DB, cagir, satir };
}
const kayit = ek => ({ id: ID, token: 182000, renk: 'turuncu', onbellek: 'sicak', kalanDk: 40, ...ek });

test('baglam alanları oturum satırında saklanır (token, renk, bitiş) ve telefona giden satırda gelir', async () => {
  const t = ortam();
  await t.cagir('/olay', { oturum: ID, olay: 'istem', metin: 'x' });
  const once = Date.now();
  const r = await t.cagir('/gecmis/oturumlar', { oturumlar: [], baglam: [kayit()] });
  assert.equal(r.kod, 200);
  const s = t.satir();
  assert.equal(s.baglam_token, 182000);
  assert.equal(s.baglam_renk, 'turuncu');
  assert.ok(s.baglam_bitis >= once + 40 * 60000 - 1000 && s.baglam_bitis <= Date.now() + 40 * 60000);
  assert.ok(s.baglam_zaman >= once); // /t/durum (SELECT *) satırı taşır; baglam_zaman > since ile artımlı çekim yeni ölçümü alır
});

test('canlı haber: bağlam değişince "baglam" haberi gider, değişmediyse (ya da önbellek dakikası kayınca) hiç gitmez', async () => {
  const t = ortam();
  await t.cagir('/olay', { oturum: ID, olay: 'istem', metin: 'x' });
  const bagla = ek => t.cagir('/gecmis/oturumlar', { oturumlar: [], baglam: [kayit(ek)] });
  assert.deepEqual((await bagla()).ek, { kaynak: 'baglam', cihaz: 'Mac' });
  assert.equal((await bagla()).ek.yok, true);
  assert.equal((await bagla({ kalanDk: 39 })).ek.yok, true); // 1 dk yuvarlama payı
  assert.equal((await bagla({ kalanDk: 10, onbellek: 'bitiyor' })).ek.kaynak, 'baglam');
  assert.equal((await bagla({ token: 190000 })).ek.kaynak, 'baglam');
  assert.equal((await bagla({ token: 190000, onbellek: 'bitti', kalanDk: 0 })).ek.kaynak, 'baglam');
  assert.equal((await t.cagir('/gecmis/oturumlar', { oturumlar: [], baglam: [kayit({ renk: 'mor' })] })).ek.yok, true);
});

test('önbellek bitti: bitiş 0; geçersiz renk/token ve bilinmeyen oturum yok sayılır', async () => {
  const t = ortam();
  await t.cagir('/olay', { oturum: ID, olay: 'istem', metin: 'x' });
  await t.cagir('/gecmis/oturumlar', { oturumlar: [], baglam: [kayit({ onbellek: 'bitti', kalanDk: 0 })] });
  assert.equal(t.satir().baglam_bitis, 0);
  await t.cagir('/gecmis/oturumlar', { oturumlar: [], baglam: [kayit({ renk: 'mor', token: 9 }), kayit({ token: -5 }), kayit({ id: 'baska-oturum' })] });
  assert.equal(t.satir().baglam_token, 182000);
  assert.equal(t.DB.db.prepare("SELECT COUNT(*) AS n FROM oturumlar WHERE id = 'baska-oturum'").get().n, 0);
  assert.equal(baglamAlanlari(kayit({ renk: 'mor' })), null);
});

test('başka makinenin yuvası oturumun bağlamını değiştiremez; aynı makinenin öbür yuvası değiştirir', async () => {
  const t = ortam();
  const { DB } = t;
  DB.db.prepare("INSERT INTO cihazlar (ad, makine, son) VALUES ('Mac', 'macbook', 0), ('Mac-2', 'macbook', 0), ('Win', 'pc', 0)").run();
  await t.cagir('/olay', { oturum: ID, olay: 'istem', metin: 'x' });
  await t.cagir('/gecmis/oturumlar', { oturumlar: [], baglam: [kayit({ token: 100000 })] }, 'Win');
  assert.equal(t.satir().baglam_token, null);
  await t.cagir('/gecmis/oturumlar', { oturumlar: [], baglam: [kayit({ token: 100000 })] }, 'Mac-2');
  assert.equal(t.satir().baglam_token, 100000);
});

test('çip rengi: sunucu rengi geçerliyse o, değilse token eşiklerinden; renkler kota-renk.js ile aynı beş ad', () => {
  assert.deepEqual(m.BAGLAM_RENKLERI, ['koyu-yesil', 'acik-yesil', 'sari', 'turuncu', 'kirmizi']);
  assert.deepEqual(m.BAGLAM_RENKLERI, [90, 70, 50, 30, 0].map(kotaRenk));
  assert.equal(m.renkBul(10, 'kirmizi'), 'kirmizi');
  for (const [n, r] of [[74999, 'koyu-yesil'], [75000, 'acik-yesil'], [150000, 'sari'], [250000, 'turuncu'], [400000, 'kirmizi']]) assert.equal(m.renkBul(n, null), r, String(n));
  assert.equal(m.tokenMetni(182000), '182k');
  assert.equal(m.tokenMetni(1200000), '1.2m');
  assert.equal(m.tokenMetni(900), '900');
});

test('çip yalnız ölçümlü ve kapanmamış oturumda; önbellek bittiyse gri işaret', () => {
  const simdi = 1000000;
  const o = { id: 'a', durum: 'bosta', baglam_token: 182000, baglam_renk: 'turuncu', baglam_bitis: simdi + 40 * 60000 };
  assert.deepEqual(m.cipDurumu(o, simdi), { metin: '182k', kalan: null, renk: 'turuncu', soguk: false });
  assert.equal(m.cipDurumu({ ...o, baglam_bitis: simdi - 1 }, simdi).soguk, true);
  assert.equal(m.cipDurumu({ ...o, baglam_bitis: 0 }, simdi).soguk, true);
  assert.equal(m.cipDurumu({ ...o, baglam_bitis: null }, simdi).soguk, false);
  assert.equal(m.cipDurumu({ ...o, durum: 'kapandi' }, simdi), null);
  assert.equal(m.cipDurumu({ id: 'a', durum: 'bosta' }, simdi), null);
  const g = { esc: s => String(s), t: k => k };
  assert.match(m.cipHtml(o, { ...g, simdi }), /class="baglam-cip turuncu" data-baglam="a"[^>]*>182k</);
  assert.doesNotMatch(m.cipHtml(o, { ...g, simdi }), /baglam-soguk/);
  assert.match(m.cipHtml({ ...o, baglam_bitis: 0 }, { ...g, simdi }), /baglam-soguk/);
});

test('önbellek bitiyorsa çipte kalan dakika görünür (182k · 6 dk), pencere dışında ve bittiyse görünmez', () => {
  const simdi = 1000000, o = { id: 'a', durum: 'bosta', baglam_token: 182000, baglam_renk: 'turuncu' };
  const dk = (n, ek = 0) => m.cipDurumu({ ...o, baglam_bitis: simdi + n * 60000 + ek }, simdi).kalan;
  assert.equal(dk(6), 6);
  assert.equal(dk(5, 1), 6); // yukarı yuvarlanır
  assert.equal(dk(10), 10);
  assert.equal(dk(11), null);
  assert.equal(dk(0), null);
  assert.equal(m.cipDurumu({ ...o, baglam_bitis: 0 }, simdi).kalan, null);
  const g = { esc: s => String(s), t: (k, d) => `${k}:${d?.dk ?? ''}` };
  assert.match(m.cipHtml({ ...o, baglam_bitis: simdi + 6 * 60000 }, { ...g, simdi }), />182k · baglam\.kalan_dk:6</);
  assert.doesNotMatch(m.cipHtml({ ...o, baglam_bitis: simdi + 30 * 60000 }, { ...g, simdi }), /kalan_dk/);
});

test('/compact mevcut imzalı telefon → oturum mesaj yolunu kullanır', async () => {
  const cagrilar = [];
  await m.compactGonder(ID, (...a) => { cagrilar.push(a); return Promise.resolve({}); });
  assert.deepEqual(cagrilar, [[`/t/oturum/${ID}/mesaj`, { metin: '/compact', ekler: [] }, { tur: 'mesaj', oturum: ID, metin: '/compact', ekler: [] }]]);
});

test('/compact 3 sn sonra gider; süre içinde geri alınırsa hiç gitmez', async () => {
  const bekleyen = [];
  const sahte = { zamanla: (f, ms) => { bekleyen.push({ f, ms }); return bekleyen.length - 1; }, iptalEt: i => { bekleyen[i] = null; } };
  const gidenler = [];
  const is = m.compactBaslat(ID, { gonder: async i => { gidenler.push(i); }, ...sahte });
  assert.equal(bekleyen[0].ms, 3000);
  assert.equal(is.geriAl(), true);
  assert.equal(bekleyen[0], null);
  assert.deepEqual(gidenler, []);
  let sonuc = 'bekle';
  m.compactBaslat(ID, { gonder: async i => { gidenler.push(i); }, bitti: h => { sonuc = h; }, ...sahte });
  await bekleyen[1].f();
  assert.deepEqual(gidenler, [ID]);
  assert.equal(sonuc, null);
  const hatali = m.compactBaslat(ID, { gonder: async () => { throw new Error('reddedildi'); }, bitti: h => { sonuc = h; }, ...sahte });
  await bekleyen[2].f();
  assert.equal(sonuc.message, 'reddedildi');
  assert.equal(hatali.geriAl(), false); // gönderildikten sonra geri alınamaz
});
