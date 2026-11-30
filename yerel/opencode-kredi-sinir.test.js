'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)

// opencode-kredi sınır testleri: eksik/bozuk auth, sağlayıcı hataları, anahtar sızıntısı,
// 5 dk önbellek, gün değişimi, uyarı eşiği ve Mac-OC2 auth yolu.
// Üretim kodu değiştirilmez; ağ çağrısı yapılmaz, fetch sahtedir.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const kredi = require('./opencode-kredi');
const arka = require('./opencode-arka');

const ANAHTAR = 'sk-or-test-123';
const SAAT = 60 * 1000;

const geciciDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-kredi-sinir-'));

function yaz(dosya, icerik) {
  fs.mkdirSync(path.dirname(dosya), { recursive: true });
  fs.writeFileSync(dosya, icerik);
}

function hazirla({ anahtar = ANAHTAR, authIcerik } = {}) {
  const ev = geciciDizin();
  const dizin = path.join(ev, '.cihaz-koprusu');
  const auth = path.join(ev, '.local', 'share', 'opencode', 'opencode', 'auth.json');
  fs.mkdirSync(dizin, { recursive: true });
  if (authIcerik === undefined) yaz(auth, JSON.stringify({ openrouter: { key: anahtar } }));
  else if (authIcerik !== null) yaz(auth, authIcerik);
  return { ev, dizin, auth };
}

const basarili = veri => ({ ok: true, status: 200, json: async () => veri });
const hatali = status => ({ ok: false, status, json: async () => ({}) });

function sizintiYok(sonuc) {
  assert.equal(JSON.stringify(sonuc).includes(ANAHTAR), false, 'dönen nesnede anahtar geçmemeli');
}

function sayacliFetch(cevapFn) {
  const durum = { cagri: 0, basliklar: [] };
  durum.fn = async (url, sec) => {
    durum.cagri += 1;
    durum.basliklar.push(sec?.headers?.Authorization);
    assert.equal(url, kredi.KREDI_URL);
    return cevapFn(durum.cagri);
  };
  return durum;
}

test('auth.json yoksa okunamadi döner ve fetch çağrılmaz', async () => {
  kredi.onbellekTemizle();
  const { ev, dizin } = hazirla({ authIcerik: null });
  arka.sayacArtir(dizin, arka.TEK_UCRETLI_MODEL);
  const f = sayacliFetch(() => basarili({ data: { total_credits: 10, total_usage: 1 } }));
  const sonuc = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn });
  assert.equal(sonuc.durum, 'okunamadi');
  assert.equal(sonuc.ucretliIstek, 1);
  assert.equal(f.cagri, 0);
  sizintiYok(sonuc);
});

test('auth.json bozuksa okunamadi döner ve fetch çağrılmaz', async () => {
  kredi.onbellekTemizle();
  const { ev, dizin } = hazirla({ authIcerik: `{"openrouter": {"key": "${ANAHTAR}"` });
  const f = sayacliFetch(() => basarili({ data: { total_credits: 10, total_usage: 1 } }));
  const sonuc = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn });
  assert.equal(sonuc.durum, 'okunamadi');
  assert.equal(f.cagri, 0);
  sizintiYok(sonuc);
});

test('auth.json geçerli ama openrouter anahtarı yoksa okunamadi döner', async () => {
  kredi.onbellekTemizle();
  const { ev, dizin } = hazirla({ authIcerik: JSON.stringify({ openai: { key: 'baska' }, openrouter: {} }) });
  const f = sayacliFetch(() => basarili({ data: { total_credits: 10, total_usage: 1 } }));
  const sonuc = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn });
  assert.equal(sonuc.durum, 'okunamadi');
  assert.equal(f.cagri, 0);
  sizintiYok(sonuc);
});

for (const kod of [401, 500]) {
  test(`fetch ${kod} dönerse okunamadi ve anahtar sızmaz`, async () => {
    kredi.onbellekTemizle();
    const { ev, dizin } = hazirla();
    const f = sayacliFetch(() => hatali(kod));
    const sonuc = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn });
    assert.equal(sonuc.durum, 'okunamadi');
    assert.equal(f.cagri, 1);
    sizintiYok(sonuc);
  });
}

test('zaman aşımı (fetch reddi) okunamadi döner; hata metnindeki anahtar sızmaz', async () => {
  kredi.onbellekTemizle();
  const { ev, dizin } = hazirla();
  const f = sayacliFetch(() => {
    throw Object.assign(new Error(`zaman aşımı ${ANAHTAR}`), { name: 'TimeoutError' });
  });
  const sonuc = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn });
  assert.equal(sonuc.durum, 'okunamadi');
  assert.equal(f.cagri, 1);
  sizintiYok(sonuc);
});

test('bozuk JSON gövdesi okunamadi döner; hata metnindeki anahtar sızmaz', async () => {
  kredi.onbellekTemizle();
  const { ev, dizin } = hazirla();
  const f = sayacliFetch(() => ({
    ok: true,
    status: 200,
    json: async () => { throw new SyntaxError(`beklenmeyen belirteç ${ANAHTAR}`); },
  }));
  const sonuc = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn });
  assert.equal(sonuc.durum, 'okunamadi');
  assert.equal(f.cagri, 1);
  sizintiYok(sonuc);
});

test('JSON gövdesi sayısal alanları taşımıyorsa okunamadi döner', async () => {
  kredi.onbellekTemizle();
  const { ev, dizin } = hazirla();
  const f = sayacliFetch(() => basarili({ data: { total_credits: 'yok', total_usage: null } }));
  const sonuc = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn });
  assert.equal(sonuc.durum, 'okunamadi');
  sizintiYok(sonuc);
});

test('5 dk önbellek: süre dolmadan fetch çağrılmaz, dolunca çağrılır', async () => {
  kredi.onbellekTemizle();
  const { ev, dizin } = hazirla();
  const simdi = Date.parse('2026-10-21T09:00:00Z');
  let kullanim = 1.5;
  const f = sayacliFetch(() => basarili({ data: { total_credits: 10, total_usage: kullanim } }));

  const ilk = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn, simdi });
  assert.equal(ilk.durum, 'tamam');
  assert.equal(ilk.kalan, 8.5);
  assert.equal(f.cagri, 1);

  kullanim = 2.5;
  const erken = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn, simdi: simdi + 5 * SAAT - 1 });
  assert.equal(f.cagri, 1, '5 dk dolmadan önbellekten dönmeli');
  assert.equal(erken.kalan, 8.5, 'önbellekteki eski değer dönmeli');

  const gec = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn, simdi: simdi + 5 * SAAT });
  assert.equal(f.cagri, 2, 'tam 5 dk sonra yeniden çağrılmalı');
  assert.equal(gec.kalan, 7.5);
});

test('gün değişince bugunHarcanan sıfırlanır, aynı gün fark işler', async () => {
  kredi.onbellekTemizle();
  const { ev, dizin } = hazirla();
  let kullanim = 2;
  const f = sayacliFetch(() => basarili({ data: { total_credits: 10, total_usage: kullanim } }));
  const gun1 = Date.parse('2026-10-21T09:00:00Z');

  const ilk = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn, simdi: gun1, onbellekMs: 0 });
  assert.equal(ilk.bugunHarcanan, 0);

  kullanim = 2.5;
  const ayniGun = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn, simdi: gun1 + 2 * 60 * SAAT, onbellekMs: 0 });
  assert.equal(ayniGun.bugunHarcanan, 0.5);

  kullanim = 3.25;
  const yeniGun = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn, simdi: Date.parse('2026-10-22T09:00:00Z'), onbellekMs: 0 });
  assert.equal(yeniGun.bugunHarcanan, 0, 'yeni günde taban sıfırlanır');
  assert.equal(yeniGun.kalan, 6.75);
});

test('kalan 2 doların altındaysa uyari true, tam 2 ise false', async () => {
  kredi.onbellekTemizle();
  const { ev, dizin } = hazirla();
  let kullanim = 8.01;
  const f = sayacliFetch(() => basarili({ data: { total_credits: 10, total_usage: kullanim } }));

  const alt = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn, onbellekMs: 0 });
  assert.equal(alt.kalan, 1.99);
  assert.equal(alt.uyari, true);

  kullanim = 8;
  const tam = await kredi.krediOku({ isci: 'Mac-OC', ev, dizin, fetchFn: f.fn, onbellekMs: 0 });
  assert.equal(tam.kalan, 2);
  assert.equal(tam.uyari, false);
});

test('Mac-OC2 auth dosyası ~/.opencode-2/data altından okunur, Orhan\'ın yolu kullanılmaz', async () => {
  kredi.onbellekTemizle();
  const ev = geciciDizin();
  const dizin = path.join(ev, '.cihaz-koprusu-oc2');
  const oc2Auth = path.join(ev, '.opencode-2', 'data', 'opencode', 'auth.json');
  const ocAuth = path.join(ev, '.local', 'share', 'opencode', 'opencode', 'auth.json');
  fs.mkdirSync(dizin, { recursive: true });
  yaz(oc2Auth, JSON.stringify({ openrouter: { key: ANAHTAR } }));
  yaz(ocAuth, JSON.stringify({ openrouter: { key: 'sk-or-test-decoy' } }));

  assert.deepEqual(kredi.authYollari({ isci: 'Mac-OC2', ev }), [
    path.join(ev, '.opencode-2', 'data', 'opencode', 'auth.json'),
    path.join(ev, '.opencode-2', 'data', 'auth.json'),
  ]);

  const f = sayacliFetch(() => basarili({ data: { total_credits: 10, total_usage: 4 } }));
  const sonuc = await kredi.krediOku({ isci: 'Mac-OC2', ev, dizin, fetchFn: f.fn });
  assert.equal(sonuc.durum, 'tamam');
  assert.equal(sonuc.kalan, 6);
  assert.deepEqual(f.basliklar, [`Bearer ${ANAHTAR}`]);
  assert.equal(JSON.stringify(sonuc).includes('sk-or-test-decoy'), false);
  sizintiYok(sonuc);
});

test('Mac-OC2 veri dizini ayarla ezilebilir, auth yolu ona göre çözülür', () => {
  const ev = '/Users/deneme';
  // Beklenen yollar platformun ayırıcısıyla kurulur (Windows'ta \ ve sürücü harfi).
  const veriDizini = path.resolve(path.join(ev, 'baska', 'veri'));
  assert.deepEqual(
    kredi.authYollari({ isci: 'Mac-OC2', ev, ayar: { opencode_veri_dizini: '~/baska/veri' } }),
    [path.join(veriDizini, 'opencode', 'auth.json'), path.join(veriDizini, 'auth.json')],
  );
  assert.deepEqual(
    kredi.authYollari({ isci: 'Mac-OC2', ev, ayar: { opencode_auth_yolu: '/mutlak/auth.json' } }),
    [path.resolve('/mutlak/auth.json')],
  );
});
