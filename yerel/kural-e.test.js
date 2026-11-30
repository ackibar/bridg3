'use strict';
// Kural E1–E4 ve madde 4 (elle sınır) için yan etkisiz denetimler (yerel/kural-e.js). Sayaç ve bekleme dosyaları geçici
// klasöre yazılır (gelistirme/ev/kural-e-*); gerçek köprü klasörüne dokunulmaz, model çağrısı yok.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const G = require('./kural-e');
const KIMLIK = require('../ortak/kimlik.cjs');

const EV_KOK = path.join(__dirname, '..', '..', 'bridg3-tanitim', 'gelistirme', 'ev');
const geciciKok = ad => {
  const kok = fs.existsSync(EV_KOK) ? EV_KOK : path.join(__dirname, '.ev-deneme');
  const d = path.join(kok, ad);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  return d;
};
function kipte(kip, fn) {
  const eski = process.env.BRIDG3_KIP;
  process.env.BRIDG3_KIP = kip; KIMLIK.sifirla();
  try { return fn(); } finally { if (eski === undefined) delete process.env.BRIDG3_KIP; else process.env.BRIDG3_KIP = eski; KIMLIK.sifirla(); }
}
const SIMDI = 1_800_000_000_000, SA = 3600000;
const CX = 'Studyo-CX', GM = 'Studyo-GM', API = 'Studyo-API';

test('E1: abonelik CLI eşzamanlı sınırı 1, ayardan 2, üstü yok', () => {
  assert.equal(G.eszamanliSiniri({}), 1);
  assert.equal(G.eszamanliSiniri({ abonelik_eszamanli: 2 }), 2);
  assert.equal(G.eszamanliSiniri({ abonelik_eszamanli: 5 }), 2);
  assert.equal(G.eszamanliSiniri({ abonelik_eszamanli: 0 }), 1);
  assert.equal(G.eszamanliSiniri({ abonelik_eszamanli: 'x' }), 1);
});

test('abonelik ayrımı: Claude Code, Codex, Gemini CLI abonelik; API işçileri değil', () => {
  assert.equal(G.abonelikMi(CX), true);
  assert.equal(G.abonelikMi(GM), true);
  assert.equal(G.abonelikMi(API), false);
  assert.equal(G.abonelikMi('Studyo-GA'), false);
  assert.equal(G.yuvaAbonelikMi({ cihaz: 'Studyo' }), true); // ana Claude yuvası
  assert.equal(G.yuvaAbonelikMi({ cihaz: 'Studyo-API', tur: 'api' }), false);
  assert.equal(G.yuvaAbonelikMi({ cihaz: 'Studyo-GA', tur: 'gemini-api' }), false);
});

test('E1: kararlarda abonelik işçisinin eşzamanlısı en çok 1 (ayarla 2); API işçisi sınırsız kalır', () => {
  const olc = [{ hesap: CX, pencere: '5s', yuzde: 10, sifirlanma: SIMDI + SA }, { hesap: API, pencere: 'gun', yuzde: 10, sifirlanma: SIMDI + SA }];
  const k = G.kararlar(olc, {}, { sayac: {}, bekleme: {}, simdi: SIMDI });
  assert.ok(k.find(x => x.hesap === CX).eszamanli <= 1);
  const k2 = G.kararlar(olc, { abonelik_eszamanli: 2 }, { sayac: {}, bekleme: {}, simdi: SIMDI });
  assert.ok(k2.find(x => x.hesap === CX).eszamanli <= 2);
  const api = k.find(x => x.hesap === API);
  assert.ok(!api || api.vites !== 'dur');
});

test('E2: kotası %80i geçen abonelik işçisi durur; %79 durmaz', () => {
  const k = G.kararlar([{ hesap: CX, pencere: 'hafta', yuzde: 81, sifirlanma: SIMDI + SA }], {}, { sayac: {}, bekleme: {}, simdi: SIMDI });
  assert.equal(k.find(x => x.hesap === CX).vites, 'dur');
  const k2 = G.kararlar([{ hesap: CX, pencere: 'hafta', yuzde: 79, sifirlanma: SIMDI + SA }], {}, { sayac: {}, bekleme: {}, simdi: SIMDI });
  assert.notEqual(k2.find(x => x.hesap === CX).vites, 'dur');
});

test('E2: kota bilinmiyorsa saatlik iş sınırı (varsayılan 20, ayarlanabilir)', () => {
  assert.equal(G.saatlikSinir({}), 20);
  assert.equal(G.saatlikSinir({ saatlik_is_siniri: 5 }), 5);
  const zamanlar = n => Array.from({ length: n }, (_, i) => SIMDI - (i + 1) * 60000);
  const gm = [{ hesap: GM, durum: 'okunamadi', hata: 'okunamadı', yuzde: null }];
  const k19 = G.kararlar(gm, {}, { sayac: { [GM]: zamanlar(19) }, bekleme: {}, simdi: SIMDI, isciler: [GM] }).find(x => x.hesap === GM);
  assert.notEqual(k19.vites, 'dur');
  assert.equal(k19.kotaBilinmiyor, true);
  const k20 = G.kararlar(gm, {}, { sayac: { [GM]: zamanlar(20) }, bekleme: {}, simdi: SIMDI, isciler: [GM] }).find(x => x.hesap === GM);
  assert.equal(k20.vites, 'dur');
  const k5 = G.kararlar(gm, { saatlik_is_siniri: 5 }, { sayac: { [GM]: zamanlar(5) }, bekleme: {}, simdi: SIMDI, isciler: [GM] }).find(x => x.hesap === GM);
  assert.equal(k5.vites, 'dur');
  // Bir saatten eski işler sayılmaz.
  const eski = Array.from({ length: 30 }, () => SIMDI - 2 * SA);
  assert.notEqual(G.kararlar(gm, {}, { sayac: { [GM]: eski }, bekleme: {}, simdi: SIMDI, isciler: [GM] }).find(x => x.hesap === GM).vites, 'dur');
});

test('Madde 4: elle sınır (isci_sinirlari) günlük/haftalık iş sayısı ve yüzde eşiği', () => {
  assert.deepEqual(G.elleSinir({ isci_sinirlari: { [GM]: { gunluk: 3, haftalik: '10', yuzde: 95 } } }, GM), { gunluk: 3, haftalik: 10, yuzde: 80 });
  assert.equal(G.elleSinir({ isci_sinirlari: { [GM]: { gunluk: -1 } } }, GM), null);
  const ayar = { isci_sinirlari: { [GM]: { gunluk: 3 } } };
  const sayac = { [GM]: [SIMDI - 1000, SIMDI - 2000, SIMDI - 3000] };
  const k = G.kararlar([], ayar, { sayac, bekleme: {}, simdi: SIMDI, isciler: [GM] }).find(x => x.hesap === GM);
  assert.equal(k.vites, 'dur');
  assert.match(k.gerekce, /Elle/);
  // Yüzde eşiği: 50 verilirse %60 kota durdurur.
  const k2 = G.kararlar([{ hesap: CX, pencere: 'hafta', yuzde: 60, sifirlanma: SIMDI + SA }], { isci_sinirlari: { [CX]: { yuzde: 50 } } },
    { sayac: {}, bekleme: {}, simdi: SIMDI }).find(x => x.hesap === CX);
  assert.equal(k2.vites, 'dur');
});

test('E3: dağıtım puanı sıfırlanmaya kalan süreye göre boş kotayı öne alır, bilinmeyen en sonda', () => {
  const az = { bos: 50, kalanMs: 1 * SA }, cok = { bos: 50, kalanMs: 48 * SA }, bilinmez = { bos: null, kalanMs: null };
  assert.ok(G.puan(az) > G.puan(cok));
  assert.ok(G.puan(cok) > G.puan(bilinmez));
});

test('E3: rutin görevi Ayarlar\'da açılmadıkça reddedilir; açıksa abonelik işçisinde en sık 30 dakikada bir', () => {
  const kok = geciciKok('kural-e-rutin');
  const g = { id: 'r1', rutin: '{"id":"x"}' };
  const ret = G.kapi({ g, isci: CX, kok, simdi: SIMDI });
  assert.equal(ret.ret, true);
  assert.equal(G.kapi({ g, isci: CX, ana: { rutinler_acik: true }, kok, simdi: SIMDI }), null);
  G.basladi(CX, g, kok, SIMDI);
  const e = G.kapi({ g, isci: CX, ana: { rutinler_acik: true }, kok, simdi: SIMDI + 10 * 60000 });
  assert.ok(e && !e.ret && e.ms >= 60000 && e.ms <= 20 * 60000);
  assert.equal(G.kapi({ g, isci: CX, ana: { rutinler_acik: true }, kok, simdi: SIMDI + 31 * 60000 }), null);
  // API işçisinde 30 dk sınırı yok (yalnız açık/kapalı).
  assert.equal(G.kapi({ g, isci: API, ana: { rutinler_acik: true }, kok, simdi: SIMDI + 60000 }), null);
  assert.equal(G.RUTIN_ENKISA_MS, 30 * 60000);
});

test('E3: rutin doğrulaması 30 dakikadan sık zamanı reddeder (mcp/rutin-ortak.js)', async () => {
  const R = await import('../mcp/rutin-ortak.js');
  assert.equal(R.ENKISA_ARALIK_DK, 30);
  for (const tur of Object.keys({ saatlik: 1, gunluk: 1, haftalik: 1 })) assert.ok(R.aralikDk({ tur }) >= 30);
  assert.equal(R.aralikDk({ tur: 'dakikalik' }), null);
});

test('E1 kapı: çalışan iş sınırdaysa yeni iş ertelenir; ayarla 2', () => {
  const kok = geciciKok('kural-e-e1');
  const olcumler = [{ hesap: CX, pencere: '5s', yuzde: 10, sifirlanma: SIMDI + SA }];
  assert.equal(G.kapi({ g: { id: 'a' }, isci: CX, calisan: 0, olcumler, kok, simdi: SIMDI }), null);
  const e = G.kapi({ g: { id: 'b' }, isci: CX, calisan: 1, olcumler, kok, simdi: SIMDI });
  assert.ok(e && !e.ret && e.ms > 0);
  assert.equal(G.kapi({ g: { id: 'b' }, isci: CX, ayar: { abonelik_eszamanli: 2 }, calisan: 1, olcumler, kok, simdi: SIMDI }), null);
  assert.ok(G.kapi({ g: { id: 'c' }, isci: CX, ayar: { abonelik_eszamanli: 3 }, calisan: 2, olcumler, kok, simdi: SIMDI }));
  // API işçisinde sınır yok.
  assert.equal(G.kapi({ g: { id: 'd' }, isci: API, calisan: 9, kok, simdi: SIMDI }), null);
  // Ana Claude yuvası: adı sağlayıcıya eşlenmese de yuva türünden abonelik sayılır.
  assert.ok(G.kapi({ g: { id: 'e' }, isci: 'Studyo', calisan: 1, olcumler: [], kok, simdi: SIMDI, abonelik: true }));
  assert.equal(G.kapi({ g: { id: 'e' }, isci: 'Studyo', calisan: 1, olcumler: [], kok, simdi: SIMDI, abonelik: false }), null);
});

test('E2 kapı: %80 üstü kota yeni işi erteler (ana yuva dahil)', () => {
  const kok = geciciKok('kural-e-e2');
  const e = G.kapi({ g: { id: 'a' }, isci: 'Studyo', abonelik: true, olcumler: [{ hesap: 'Studyo', pencere: '5s', yuzde: 85, sifirlanma: SIMDI + SA }], kok, simdi: SIMDI });
  assert.ok(e && !e.ret);
  assert.match(e.neden, /%80/);
});

test('E4: 429 / hız sınırı metni tanınır; bekleme sıfırlanmaya kadar, bilinmiyorsa 1 saat', () => {
  for (const m of ['HTTP 429', 'Too Many Requests', 'rate_limit_error', "You've hit your usage limit", 'RESOURCE_EXHAUSTED', 'insufficient_quota']) assert.equal(G.sinirHatasiMi(m), true, m);
  assert.equal(G.sinirHatasiMi('dosya bulunamadı'), false);
  const kok = geciciKok('kural-e-e4');
  const b1 = G.beklemeKaydet(CX, null, '429', kok, SIMDI);
  assert.equal(b1.bitis, SIMDI + G.BEKLEME_VARSAYILAN_MS);
  assert.equal(G.BEKLEME_VARSAYILAN_MS, 3600000);
  const b2 = G.beklemeKaydet(GM, SIMDI + 3 * SA, 'rate limit', kok, SIMDI);
  assert.equal(b2.bitis, SIMDI + 3 * SA);
  const bek = G.beklemeOku(kok, SIMDI + 1000);
  assert.deepEqual(Object.keys(bek).sort(), [CX, GM].sort());
  // Bekleyen işçiye iş gitmez (kapı erteler, ms = kalan süre; tekrar deneme döngüsü yok, tek erteleme).
  const e = G.kapi({ g: { id: 'x' }, isci: CX, olcumler: [], kok, simdi: SIMDI + 1000 });
  assert.ok(e && !e.ret);
  assert.ok(Math.abs(e.ms - (G.BEKLEME_VARSAYILAN_MS - 1000)) < 5);
  // Süre dolunca bekleme kalkar.
  assert.deepEqual(Object.keys(G.beklemeOku(kok, SIMDI + 4 * SA)), []);
  const k = G.kararlar([], {}, { sayac: {}, bekleme: G.beklemeOku(kok, SIMDI + 1000), simdi: SIMDI + 1000, isciler: [GM] }).find(x => x.hesap === GM);
  assert.equal(k.vites, 'dur');
});

test('basladi: yalnız abonelik işçisinde sayaç yazar', () => {
  const kok = geciciKok('kural-e-sayac');
  G.basladi(API, { id: 'a' }, kok, SIMDI);
  assert.deepEqual(G.sayacOku(kok), {});
  G.basladi(CX, { id: 'b' }, kok, SIMDI);
  G.basladi('Studyo', { id: 'c' }, kok, SIMDI, true);
  assert.equal(G.sayi(G.sayacOku(kok), CX, SA, SIMDI + 1), 1);
  assert.equal(G.sayi(G.sayacOku(kok), 'Studyo', SA, SIMDI + 1), 1);
});

test('kip: bizim kipinde kural E devrede değil (vitesKararlari düz vites.karar)', () => {
  const olc = [{ hesap: 'Mac-CX', pencere: 'hafta', yuzde: 85, sifirlanma: SIMDI + SA }];
  kipte('bizim', () => {
    assert.equal(G.aktifMi(), false);
    assert.deepEqual(G.vitesKararlari(olc, {}, { simdi: SIMDI, isciler: [] }), require('./vites').karar(olc, {}, SIMDI));
  });
  kipte('kendi', () => {
    assert.equal(G.aktifMi(), true);
    const k = G.vitesKararlari([{ hesap: CX, pencere: 'hafta', yuzde: 85, sifirlanma: SIMDI + SA }], {}, { kok: geciciKok('kural-e-kip'), simdi: SIMDI, isciler: [] });
    assert.equal(k.find(x => x.hesap === CX).vites, 'dur');
  });
});

// --- E1 hesap başına (tüm bilgisayarlar) ---
test('E1 hesap kimliği: şirket + işçi türü; API ve OpenCode yuvası hesap vermez', () => {
  kipte('kendi', () => {
    assert.equal(G.hesapKimligi({ cihaz: 'Studyo' }), 'anthropic:claude');
    assert.equal(G.hesapKimligi({ cihaz: 'Ev-CX', tur: 'codex' }), 'openai:codex');
    assert.equal(G.hesapKimligi({ cihaz: 'Is-CX', tur: 'codex' }), 'openai:codex', 'iki bilgisayardaki Codex aynı hesap');
    assert.equal(G.hesapKimligi({ cihaz: 'Ev-GM', tur: 'gemini' }), 'google:gemini');
    assert.equal(G.hesapKimligi({ cihaz: 'Ev-API', tur: 'api' }), null);
    assert.equal(G.hesapKimligi({ cihaz: 'Ev-GA', tur: 'gemini-api' }), null);
    assert.equal(G.hesapKimligi({ cihaz: 'Ev-OC', tur: 'opencode' }), null);
  });
});

test('E1 baslatEki: kendi kipinde abonelik yuvası hesap ve sınır verir; API yuvası ve bizim kipi vermez', () => {
  kipte('kendi', () => {
    assert.deepEqual(G.baslatEki({ cihaz: 'Ev-CX', tur: 'codex' }, {}), { abonelik: 'openai:codex', sinir: 1 });
    assert.deepEqual(G.baslatEki({ cihaz: 'Studyo' }, { abonelik_eszamanli: 2 }), { abonelik: 'anthropic:claude', sinir: 2 });
    assert.deepEqual(G.baslatEki({ cihaz: 'Ev-CX', tur: 'codex' }, { abonelik_eszamanli: 9 }), { abonelik: 'openai:codex', sinir: 2 });
    assert.equal(G.baslatEki({ cihaz: 'Ev-API', tur: 'api' }, {}), null);
  });
  kipte('bizim', () => {
    assert.equal(G.baslatEki({ cihaz: 'Mac-CX', tur: 'codex' }, {}), null);
    assert.equal(G.baslatEki({ cihaz: 'Mac' }, { abonelik_eszamanli: 2 }), null);
  });
});

test('E1 hesapIsleri: sunucu sayımı bu yuva ve öteki yuvalar (başka bilgisayarlar) diye ayrılır', () => {
  const ai = { 'openai:codex': { 'Ev-CX': 1, 'Is-CX': 2 }, 'anthropic:claude': { Studyo: 1 } };
  assert.deepEqual(G.hesapIsleri(ai, 'openai:codex', 'Ev-CX'), { kendi: 1, diger: 2 });
  assert.deepEqual(G.hesapIsleri(ai, 'openai:codex', 'Yeni-CX'), { kendi: 0, diger: 3 });
  assert.deepEqual(G.hesapIsleri(ai, 'google:gemini', 'Ev-GM'), { kendi: 0, diger: 0 });
  assert.deepEqual(G.hesapIsleri(undefined, 'openai:codex', 'Ev-CX'), { kendi: 0, diger: 0 }, 'eski sunucu / yerel tur');
  assert.deepEqual(G.hesapIsleri(ai, null, 'Ev-API'), { kendi: 0, diger: 0 });
});

test('E1 kapı hesap başına: başka bilgisayarda aynı hesabın işi varsa ikinci iş bekler; sınır 2 ise geçer; API etkilenmez', () => {
  const kok = geciciKok('kural-e-e1-hesap');
  const olcumler = [{ hesap: CX, pencere: '5s', yuzde: 10, sifirlanma: SIMDI + SA }];
  // Bu yuvada iş yok, öteki bilgisayarda aynı Codex hesabıyla 1 iş çalışıyor.
  const e = G.kapi({ g: { id: 'a' }, isci: CX, calisan: 0, hesapCalisan: 1, olcumler, kok, simdi: SIMDI });
  assert.ok(e && !e.ret && e.ms > 0);
  assert.match(e.neden, /tüm bilgisayarlarda/);
  assert.equal(G.kapi({ g: { id: 'a' }, isci: CX, ana: { abonelik_eszamanli: 2 }, calisan: 0, hesapCalisan: 1, olcumler, kok, simdi: SIMDI }), null);
  assert.ok(G.kapi({ g: { id: 'b' }, isci: CX, ana: { abonelik_eszamanli: 2 }, calisan: 1, hesapCalisan: 1, olcumler, kok, simdi: SIMDI }));
  assert.equal(G.kapi({ g: { id: 'c' }, isci: CX, calisan: 0, hesapCalisan: 0, olcumler, kok, simdi: SIMDI }), null);
  // API işçisi (token başına ücretli) hesap sayımından etkilenmez.
  assert.equal(G.kapi({ g: { id: 'd' }, isci: API, calisan: 3, hesapCalisan: 5, kok, simdi: SIMDI }), null);
});
