'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mb = require('./maliyet-bekci');

const SIMDI = Date.UTC(2026, 9, 24, 12, 0); // 24 Eki 2026 12:00 UTC
const ANAHTAR = 'GIZLI-ANAHTAR-SAKLANMAZ-123';
const AYAR = { dil: 'tr', maliyet_bekci: { hesap_kimligi: 'hesap-1' } };
const yanit = veri => ({ ok: true, status: 200, json: async () => veri });

// Sahte Cloudflare: sorguya göre yanıt verir; gerçek ağ yok.
function sahteFetch({ d1 = 1e6, istek = 10, r2 = 1e9, donemD1 = 0, hata = false, graphqlHata = false } = {}) {
  const f = async (url, opts) => {
    f.cagrilar.push(JSON.parse(opts.body));
    if (hata) throw new Error('fetch failed');
    if (graphqlHata) return yanit({ errors: [{ message: 'unknown field' }] });
    const q = JSON.parse(opts.body).query;
    if (q.includes('Donem')) return yanit({ data: { viewer: { accounts: [{ d1: [{ sum: { rowsRead: donemD1 } }] }] } } });
    return yanit({ data: { viewer: { accounts: [{
      workers: [{ sum: { requests: istek }, dimensions: { scriptName: 'kopru' } }],
      d1: [{ sum: { rowsRead: d1 } }],
      r2: [{ max: { payloadSize: r2 }, dimensions: { datetime: '2026-10-23T00:00:00Z' } }],
    }] } } });
  };
  f.cagrilar = [];
  return f;
}

function kur(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maliyet-'));
  const dosya = path.join(dir, 'maliyet-bekci.json');
  const bildirilen = [], gunluk = [];
  const o = {
    dosya, acilis: SIMDI - 3600e3, simdi: SIMDI, gunluk: m => gunluk.push(m), bildir: (b, m) => bildirilen.push(m),
    uyariGonder: async () => {}, anahtar: async () => ANAHTAR, fetch: sahteFetch(), ...extra,
  };
  return { o, dosya, bildirilen, gunluk };
}

test('dönem 25\'inde başlar (UTC)', () => {
  assert.equal(mb.donemBasi('2026-10-24'), '2026-09-25');
  assert.equal(mb.donemBasi('2026-10-25'), '2026-10-25');
  assert.equal(mb.donemBasi('2026-01-10'), '2025-12-25');
});

test('eşikler: varsayılan ve ayar.json üzerinden değişim', () => {
  const e = mb.esikler({ maliyet_bekci: { d1_uyari: 5 } });
  assert.equal(e.d1_uyari, 5);
  assert.equal(e.d1_kritik, 8e8);
  assert.equal(e.aylik_d1_pay, 2.5e10);
});

test('uyarılar: D1 kritik/uyarı, istek, R2, aylık', () => {
  const e = mb.esikler({});
  const kritik = mb.uyarilar({ d1: 9e8, istek: 1, r2: 0, enCokAd: '-' }, 0, e, 'tr-TR').map(x => x[0]);
  assert.deepEqual(kritik, ['d1_kritik']);
  const uyari = mb.uyarilar({ d1: 4e8, istek: 4e5, r2: 9e9, enCokAd: 'kopru' }, 2.1e10, e, 'tr-TR').map(x => x[0]);
  assert.deepEqual(uyari, ['d1_uyari', 'istek_uyari', 'r2_uyari', 'aylik_uyari']);
  assert.deepEqual(mb.uyarilar({ d1: 2e8, istek: 1, r2: 1, enCokAd: '-' }, 0, e, 'tr-TR'), []);
});

test('özet: en çok istek alan betik ve en son R2 değeri', () => {
  const v = mb.ozetle({
    workers: [{ sum: { requests: 5 }, dimensions: { scriptName: 'a' } }, { sum: { requests: 9 }, dimensions: { scriptName: 'b' } }],
    d1: [{ sum: { rowsRead: 3 } }, { sum: { rowsRead: 4 } }],
    r2: [{ max: { payloadSize: 1 }, dimensions: { datetime: '2026-10-22' } }, { max: { payloadSize: 7 }, dimensions: { datetime: '2026-10-23' } }],
  }, '2026-10-23');
  assert.deepEqual(v, { gun: '2026-10-23', d1: 7, istek: 14, enCokAd: 'b', r2: 7 });
});

test('anahtar yok: istek atılmaz, günde bir satır, anahtar dosyaya yazılmaz', async () => {
  const t = kur({ anahtar: async () => null });
  const sonuc = await mb.tur(AYAR, t.o);
  assert.equal(sonuc.durum, 'anahtar_yok');
  assert.equal(t.o.fetch.cagrilar?.length ?? 0, 0);
  assert.equal(t.gunluk.length, 1);
  assert.match(t.gunluk[0], /anahtarı yok/);
  assert.ok(!fs.readFileSync(t.dosya, 'utf8').includes(ANAHTAR));
});

test('eşik aşılınca bildirim gider; aynı tür aynı gün bir kez', async () => {
  const t = kur({ fetch: sahteFetch({ d1: 9e8 }) });
  const sonuc = await mb.tur(AYAR, t.o);
  assert.equal(sonuc.durum, 'ok');
  assert.equal(t.bildirilen.length, 1);
  assert.match(t.bildirilen[0], /kritik eşik/);
  const durum = JSON.parse(fs.readFileSync(t.dosya, 'utf8'));
  assert.equal(durum.son_uyari_gunu.d1, '2026-10-23');
  assert.ok(!fs.readFileSync(t.dosya, 'utf8').includes(ANAHTAR));
  // Aynı gün tekrar: 24 saat kapısı kapalı, istek yok.
  const sayi = t.o.fetch.cagrilar.length;
  assert.equal(await mb.tur(AYAR, { ...t.o, simdi: SIMDI + 3600e3 }), null);
  assert.equal(t.o.fetch.cagrilar.length, sayi);
  assert.equal(t.bildirilen.length, 1);
});

test('normal değerlerde bildirim yok', async () => {
  const t = kur({ fetch: sahteFetch({ d1: 1e6, istek: 10, r2: 1e9 }) });
  await mb.tur(AYAR, t.o);
  assert.equal(t.bildirilen.length, 0);
});

test('24 saat dolmadan yeniden çalışmaz; yeni günde çalışır', async () => {
  const t = kur({ fetch: sahteFetch({}) });
  await mb.tur(AYAR, t.o);
  const sayi = t.o.fetch.cagrilar.length;
  assert.equal(await mb.tur(AYAR, { ...t.o, simdi: SIMDI + 23 * 3600e3 }), null);
  assert.equal(t.o.fetch.cagrilar.length, sayi);
  const yeni = await mb.tur(AYAR, { ...t.o, simdi: SIMDI + 25 * 3600e3 });
  assert.equal(yeni.durum, 'ok');
});

test('servis açılışından en az 10 dk sonra', async () => {
  const t = kur({ acilis: SIMDI - 5 * 60e3 });
  assert.equal(await mb.tur(AYAR, t.o), null);
  assert.equal(t.o.fetch.cagrilar.length, 0);
});

test('ayar.json acik: false ise hiç çalışmaz', async () => {
  const t = kur();
  assert.equal(await mb.tur({ maliyet_bekci: { acik: false } }, t.o), null);
});

test('ağ hatası: bir kez 1 saat sonra, sonra bir sonraki güne', async () => {
  const t = kur({ fetch: sahteFetch({ hata: true }) });
  const ilk = await mb.tur(AYAR, t.o);
  assert.equal(ilk.durum, 'hata');
  let durum = JSON.parse(fs.readFileSync(t.dosya, 'utf8'));
  assert.equal(durum.siradaki, SIMDI + 3600e3);
  assert.equal(await mb.tur(AYAR, { ...t.o, simdi: SIMDI + 30 * 60e3 }), null);
  assert.equal((await mb.tur(AYAR, { ...t.o, simdi: SIMDI + 3600e3 })).durum, 'hata');
  durum = JSON.parse(fs.readFileSync(t.dosya, 'utf8'));
  assert.equal(durum.siradaki, undefined);
  assert.equal(durum.son_kontrol, SIMDI + 3600e3);
  assert.equal(t.bildirilen.length, 0);
});

test('GraphQL hata yanıtı hata sayılır, bildirim yok', async () => {
  const t = kur({ fetch: sahteFetch({ graphqlHata: true }) });
  assert.equal((await mb.tur(AYAR, t.o)).durum, 'hata');
  assert.match(t.gunluk.at(-1), /GraphQL: unknown field/);
  assert.equal(t.bildirilen.length, 0);
});

test('dönem toplamı eşiğe yakınsa ikinci istekle kesin değer alınır', async () => {
  const t = kur({ fetch: sahteFetch({ d1: 1e6, donemD1: 2.1e10 }) });
  // Dünkü değerler önceki çalışmalardan: dönem toplamı 1,6e10 (eşiğin %60'ı üstünde).
  durumYaz(t.dosya, { son_kontrol: SIMDI - 25 * 3600e3, gunluk: { '2026-10-20': 1.6e10 } });
  const sonuc = await mb.tur(AYAR, t.o);
  assert.equal(sonuc.durum, 'ok');
  const donemSorgusu = t.o.fetch.cagrilar.filter(c => c.query.includes('Donem'));
  assert.equal(donemSorgusu.length, 1);
  assert.equal(t.bildirilen.length, 1);
  assert.match(t.bildirilen[0], /aylık payın %84/);
});

test('dönem toplamı düşükse ikinci istek yapılmaz', async () => {
  const t = kur({ fetch: sahteFetch({}) });
  await mb.tur(AYAR, t.o);
  assert.equal(t.o.fetch.cagrilar.filter(c => c.query.includes('Donem')).length, 0);
});

function durumYaz(dosya, v) { fs.writeFileSync(dosya, JSON.stringify(v)); }

test('aynı tür, aynı gün için zaten gönderildiyse yeniden bildirilmez', async () => {
  const t = kur({ fetch: sahteFetch({ d1: 9e8 }) });
  durumYaz(t.dosya, { son_kontrol: SIMDI - 25 * 3600e3, son_uyari_gunu: { d1: '2026-10-23' } });
  const sonuc = await mb.tur(AYAR, t.o);
  assert.equal(sonuc.durum, 'ok');
  assert.equal(t.bildirilen.length, 0);
});
