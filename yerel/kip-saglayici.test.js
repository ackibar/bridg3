'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// Madde 3 (sabit adlar kalkar), Kural A (kendi kipinde tek hesap) ve Kural C (giriş dosyası okunmaz): yan etkisiz denetimler.
// Takım BRIDG3_KIP=bizim ile çalışır; kendi kipi { kendi: true } parametresiyle ya da kısa süreli BRIDG3_KIP değişimiyle denenir.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const R = require('../ortak/roller.cjs');
const KIMLIK = require('../ortak/kimlik.cjs');
const esler = require('./esler');

const ANA = 'Studyo';
const EV_KOK = path.join(__dirname, '..', '..', 'bridg3-tanitim', 'gelistirme', 'ev');
const geciciEv = ad => {
  const kok = fs.existsSync(EV_KOK) ? EV_KOK : path.join(__dirname, '.ev-deneme');
  const d = path.join(kok, ad);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  return d;
};
// Kısa süreli kendi kipi: KIMLIK önbelleği sıfırlanır, iş bitince eski kip geri gelir.
function kendiKipinde(fn) {
  const eski = process.env.BRIDG3_KIP;
  process.env.BRIDG3_KIP = 'kendi'; KIMLIK.sifirla();
  try { return fn(); } finally { if (eski === undefined) delete process.env.BRIDG3_KIP; else process.env.BRIDG3_KIP = eski; KIMLIK.sifirla(); }
}
const BOS_AYAR = { roller: [], baglantilar: [] };

test('saglayicisi: <ana cihaz>-CX/-GM/-OC/-API/-GA adlarıyla doğru sağlayıcı (kendi kipi, bağlantısız)', () => {
  const o = { ayar: BOS_AYAR, kendi: true };
  assert.equal(R.saglayicisi(`${ANA}-CX`, o), 'codex');
  assert.equal(R.saglayicisi(`${ANA}-GM`, o), 'gemini');
  assert.equal(R.saglayicisi(`${ANA}-OC`, o), 'opencode');
  assert.equal(R.saglayicisi(`${ANA}-OR`, o), 'openrouter');
  assert.equal(R.saglayicisi(`${ANA}-Yerel`, o), 'yerel');
  assert.equal(R.saglayicisi(`${ANA}-API`, o), 'claude-api');
  assert.equal(R.saglayicisi(`${ANA}-GA`, o), 'gemini-api');
  assert.equal(R.saglayicisi(ANA, o), null);
});

test('saglayicisi: bağlantı saglayici taşıyorsa o kazanır; yuvalar ve havuz.yuvalar da eşleşir', () => {
  const ayar = { roller: [], baglantilar: [
    { id: 'Kod', saglayici: 'codex', yuvalar: ['Kod', 'Diz-Kod'] },
    { id: `${ANA}-OC`, saglayici: 'openrouter', havuz: { yuvalar: ['Uzak-OC'] } },
  ] };
  assert.equal(R.saglayicisi('Kod', { ayar, kendi: true }), 'codex');
  assert.equal(R.saglayicisi('Diz-Kod', { ayar, kendi: true }), 'codex');
  assert.equal(R.saglayicisi(`${ANA}-OC`, { ayar, kendi: true }), 'openrouter');
  assert.equal(R.saglayicisi('Uzak-OC', { ayar, kendi: true }), 'openrouter');
});

test('saglayicisi: bizim kipinde eski eşleme aynen (gömülü düzen ve bağlantısız eski ad tablosu)', () => {
  const beklenen = { 'Mac-2': 'claude', 'Mac-CX': 'codex', 'Mac-GM': 'gemini', 'Mac-OC': 'opencode', 'Mac-OC2': 'opencode',
    'Mac-Yerel': 'yerel', 'Mac-API': 'claude-api', 'Mac-GA': 'gemini-api' };
  for (const [ad, s] of Object.entries(beklenen)) {
    assert.equal(R.saglayicisi(ad, { ayar: BOS_AYAR, kendi: false }), s, ad);
    assert.equal(R.saglayicisi(ad, { kendi: false }), s, `${ad} (gömülü)`);
  }
  assert.equal(R.saglayicisi('Mac-OR', { ayar: BOS_AYAR, kendi: false }), 'opencode');
  assert.equal(R.saglayicisi('Mac-OR', { kendi: false }), 'openrouter', 'bağlantı saglayici taşıyor');
});

test('Kural A: kendi kipinde ikinci hesap adları (-2, -OC2) sağlayıcısızdır; bizimde claude/opencode', () => {
  for (const ad of [`${ANA}-2`, `${ANA}-OC2`, 'Mac-2', 'Mac-OC2']) assert.equal(R.saglayicisi(ad, { ayar: BOS_AYAR, kendi: true }), null, ad);
  assert.equal(R.saglayicisi(`${ANA}-2`, { ayar: BOS_AYAR, kendi: false }), 'claude');
  assert.equal(R.yuvaSaglayicisi({ cihaz: `${ANA}-OC2`, tur: 'opencode' }, { ayar: BOS_AYAR, kendi: true }), null);
  assert.equal(R.ikinciHesapAcikMi(true), false);
  assert.equal(R.ikinciHesapAcikMi(false), true);
  const ev = path.join(path.sep, 'ev', 'x');
  assert.deepEqual(R.claudeDizinleri(ev, true), [path.join(ev, '.claude')]);
  assert.deepEqual(R.claudeDizinleri(ev, false), [path.join(ev, '.claude'), path.join(ev, '.claude-ikinci')]);
});

test('yuvaSaglayicisi: yuva ayarındaki tur ve cihazdan', () => {
  const o = { ayar: BOS_AYAR, kendi: true };
  assert.equal(R.yuvaSaglayicisi({ cihaz: ANA }, o), 'claude');
  assert.equal(R.yuvaSaglayicisi({ cihaz: 'Herhangi', tur: 'codex' }, o), 'codex');
  assert.equal(R.yuvaSaglayicisi({ cihaz: 'Herhangi', tur: 'gemini' }, o), 'gemini');
  assert.equal(R.yuvaSaglayicisi({ cihaz: 'Herhangi', tur: 'api' }, o), 'claude-api');
  assert.equal(R.yuvaSaglayicisi({ cihaz: 'Herhangi', tur: 'gemini-api' }, o), 'gemini-api');
  assert.equal(R.yuvaSaglayicisi({ cihaz: `${ANA}-OR`, tur: 'opencode' }, o), 'openrouter');
  assert.equal(R.yuvaSaglayicisi({ cihaz: `${ANA}-Yerel`, tur: 'opencode' }, o), 'yerel');
  assert.equal(R.yuvaSaglayicisi({ cihaz: 'Herhangi', tur: 'opencode' }, o), 'opencode');
});

test('isciListesi / sinirTablosu: kendi kipinde yuva ayarlarından (KIMLIK.kopruDizini(ek)/ayar.json tur, cihaz) türetilir', () => {
  const ev = geciciEv('madde3-liste');
  try {
    const yaz = (ek, a) => { const d = ek ? KIMLIK.kopruDizini(ek, ev) : KIMLIK.veriKoku(ev); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'ayar.json'), JSON.stringify(a)); };
    yaz('', { cihaz: ANA });
    yaz('cx', { cihaz: `${ANA}-CX`, tur: 'codex' });
    yaz('gm', { cihaz: `${ANA}-GM`, tur: 'gemini' });
    yaz('oc', { cihaz: `${ANA}-OC`, tur: 'opencode' });
    yaz('api', { cihaz: `${ANA}-API`, tur: 'api' });
    yaz('ga', { cihaz: `${ANA}-GA`, tur: 'gemini-api' });
    yaz('2', { cihaz: `${ANA}-2` });
    yaz('oc2', { cihaz: `${ANA}-OC2`, tur: 'opencode' });
    const liste = R.isciListesi({ ayar: BOS_AYAR, ev, kendi: true });
    assert.deepEqual(liste.map(x => [x.ad, x.saglayici, x.yonetici]), [
      [ANA, 'claude', true], [`${ANA}-GM`, 'gemini', false], [`${ANA}-CX`, 'codex', false], [`${ANA}-OC`, 'opencode', false],
      [`${ANA}-API`, 'claude-api', false], [`${ANA}-GA`, 'gemini-api', false],
    ]);
    const t = R.sinirTablosu({ claude: 3, codex: 2, gemini: 4, opencode: ad => (ad.endsWith('-OC') ? 5 : 0), 'claude-api': 1, 'gemini-api': 1 }, liste);
    assert.deepEqual(t, { [`${ANA}-GM`]: 4, [`${ANA}-CX`]: 2, [`${ANA}-OC`]: 5, [`${ANA}-API`]: 1, [`${ANA}-GA`]: 1 });
  } finally { fs.rmSync(ev, { recursive: true, force: true }); }
});

test('Kural A: ESLER kendi kipinde ikinci Claude (profil 2, .claude-ikinci) ve oc2 (~/.opencode-2) yuvası içermez; bizimde içerir', () => {
  const ev = path.join(path.sep, 'ev', 'x');
  const k = esler.eslerKur({ ev, kendi: true });
  assert.equal(k.some(e => e.profil === 2 || /claude-ikinci/.test(e.claude || '')), false);
  assert.equal(k.some(e => /opencode-2/.test(e.ocVeri || '')), false);
  const b = esler.eslerKur({ ev, kendi: false });
  assert.ok(b.some(e => e.profil === 2 && e.claude === path.join(ev, '.claude-ikinci')));
  assert.ok(b.some(e => e.ocVeri === path.join(ev, '.opencode-2', 'data')));
  assert.equal(b.length, k.length + 2);
});

test('Kural A: katil kendi kipinde -2 / -OC2 son eklerini reddeder; bizimde eşler; diğer ekler doğru yuvaya', () => {
  const ev = path.join(path.sep, 'ev', 'x');
  const k = esler.eslerKur({ ev, kendi: true });
  for (const ad of [`${ANA}-2`, `${ANA}-OC2`]) assert.match(esler.katilYeri(ad, k, { claude: 0 }, { kendi: true }).hata, /ikinci hesap/);
  const sayac = { claude: 0 };
  assert.equal(esler.katilYeri(ANA, k, sayac, { kendi: true }).e.varsayilan, true);
  assert.match(esler.katilYeri('Baska', k, sayac, { kendi: true }).hata, /yer yok/, 'tek Claude yuvası var');
  assert.equal(esler.katilYeri(`${ANA}-CX`, k, sayac, { kendi: true }).e.tur, 'codex');
  assert.equal(esler.katilYeri(`${ANA}-GM`, k, sayac, { kendi: true }).e.tur, 'gemini');
  assert.equal(esler.katilYeri(`${ANA}-API`, k, sayac, { kendi: true }).e.tur, 'api');
  assert.equal(esler.katilYeri(`${ANA}-GA`, k, sayac, { kendi: true }).e.tur, 'gemini-api');
  const okYuva = esler.katilYeri(`${ANA}-OC`, k, sayac, { kendi: true }).e;
  assert.equal(okYuva.tur, 'opencode'); assert.equal(okYuva.isci, undefined);
  const b = esler.eslerKur({ ev, kendi: false });
  const bs = { claude: 0 };
  assert.equal(esler.katilYeri('Win', b, bs, { kendi: false }).e.varsayilan, true);
  assert.equal(esler.katilYeri('Win-2', b, bs, { kendi: false }).e.profil, 2);
  assert.equal(esler.katilYeri('Win-OC2', b, bs, { kendi: false }).e.ocVeri, path.join(ev, '.opencode-2', 'data'));
});

test('dagitici.isciAdi: kendi kipinde yuvanın kendi adı; bizimde eski sabit eşleme', () => {
  const d = require('./dagitici');
  assert.equal(d.isciAdi({ cihaz: 'Mac-GM', tur: 'gemini' }), 'Mac-GM');
  assert.equal(d.isciAdi({ cihaz: 'Win-GM', tur: 'gemini' }), 'Mac-GM');
  assert.equal(d.isciAdi({ cihaz: 'Mac-2' }), 'Mac-2');
  kendiKipinde(() => {
    assert.equal(d.isciAdi({ cihaz: `${ANA}-GM`, tur: 'gemini' }), `${ANA}-GM`);
    assert.equal(d.isciAdi({ cihaz: `${ANA}-CX`, tur: 'codex' }), `${ANA}-CX`);
    assert.equal(d.isciAdi({ cihaz: `${ANA}-OC`, tur: 'opencode' }), `${ANA}-OC`);
    assert.equal(d.isciAdi({ cihaz: `${ANA}-API`, tur: 'api' }), `${ANA}-API`);
    assert.equal(d.isciAdi({ cihaz: `${ANA}-GA`, tur: 'gemini-api' }), `${ANA}-GA`);
    assert.equal(d.isciAdi({ cihaz: `${ANA}-OC2`, tur: 'opencode' }), null, 'Kural A');
    assert.equal(d.isciAdi({ cihaz: ANA }), null, 'Claude ana yuvası yöneticidir');
    assert.equal(d.opencodeIscisiMi(`${ANA}-OC`), true);
  });
});

test('opencode-arka: kendi kipinde ikinci hesap yok; OpenRouter / yerel yuva eki ile tanınır', () => {
  const oa = require('./opencode-arka');
  assert.equal(oa.ikinciHesapMi({ cihaz: 'Win-OC' }), true, 'bizim');
  kendiKipinde(() => {
    assert.equal(oa.ikinciHesapMi({ cihaz: 'Win-OC' }), false);
    assert.equal(oa.ikinciHesapMi({ havuz_isci: 'Mac-OC2' }), false);
    assert.equal(oa.openrouterHesabiMi({ cihaz: `${ANA}-OR` }), true);
    assert.equal(oa.openrouterHesabiMi({ cihaz: `${ANA}-OC` }), false);
  });
});

test('kota-oku: kendi kipinde tek Claude hesabı, ikinci OpenCode yuvası yok', () => {
  const ko = require('./kota-oku');
  const ev = path.join(path.sep, 'ev', 'x');
  const fsBos = { existsSync: () => false, readFileSync: () => { throw new Error('yok'); } };
  const k = ko.varsayilanHesaplar({ ev, ortam: {}, platform: 'darwin', fs: fsBos, kendi: true });
  assert.equal(k.claude.length, 1);
  assert.equal(k.opencode.some(x => /OC2/.test(x.hesap)), false);
  const b = ko.varsayilanHesaplar({ ev, ortam: {}, platform: 'darwin', fs: fsBos, kendi: false });
  assert.equal(b.claude.length, 2);
});

test('Kural C: kendi kipinde opencode auth.json okunmaz, anahtar dışarı gönderilmez; bizimde okunur', async () => {
  const kr = require('./opencode-kredi');
  const ev = geciciEv('kural-c');
  const auth = path.join(ev, 'auth.json');
  fs.writeFileSync(auth, JSON.stringify({ openrouter: { key: 'sahte-anahtar' } }));
  const cagrilar = [];
  const fetchFn = async (url, o) => { cagrilar.push(o.headers.Authorization); return { ok: true, json: async () => ({ data: { total_credits: 5, total_usage: 1 } }) }; };
  const okunan = [];
  const eskiOku = fs.readFileSync;
  fs.readFileSync = function (f, ...r) { if (String(f) === auth) okunan.push(f); return eskiOku.call(this, f, ...r); };
  try {
    kr.onbellekTemizle?.();
    const k = await kr.krediOku({ kendi: true, authYolu: auth, ev, fetchFn, onbellekMs: 0 });
    assert.equal(k.durum, 'okunamadi');
    assert.equal(cagrilar.length, 0);
    assert.equal(okunan.length, 0);
    const b = await kr.krediOku({ kendi: false, authYolu: auth, ev, fetchFn, onbellekMs: 0 });
    assert.equal(b.durum, 'tamam');
    assert.deepEqual(cagrilar, ['Bearer sahte-anahtar']);
  } finally { fs.readFileSync = eskiOku; fs.rmSync(ev, { recursive: true, force: true }); }
});
