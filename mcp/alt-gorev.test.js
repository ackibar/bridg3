'use strict';
// Çapraz alt işçi kapısı (mcp/alt-gorev.js): ücretli işçi, kendine gönderme, derinlik 1, görev başına 3 alt görev, başsız işçide
// kapalı araçlar. Veri kökü geçici klasör (BRIDG3_VERI_KOKU); sunucuya gidilmez (sahte istemci).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const A = require('./alt-gorev');

const EV_KOK = path.join(__dirname, '..', '..', 'bridg3-tanitim', 'gelistirme', 'ev');
const geciciKok = ad => {
  const kok = fs.existsSync(EV_KOK) ? EV_KOK : path.join(__dirname, '.ev-deneme');
  const d = path.join(kok, ad);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const SIMDI = 1_800_000_000_000;

test('kapı: yönetici oturumunda (KOPRU_GOREV yok) hiçbir sınır yok', () => {
  const env = { BRIDG3_VERI_KOKU: geciciKok('asama3-kapi-yonetici') };
  assert.equal(A.gonderHatasi({ hedef: 'Mac-API', kendiCihaz: 'Mac', env, kendi: true, roller: null }), null);
  assert.equal(A.aracHatasi('rutin_yaz', { env, kendi: true }), null);
});

test('kapı: ücretli işçi (ad son eki ya da roller bağlantısı) iki kipte de reddedilir', () => {
  const env = { BRIDG3_VERI_KOKU: geciciKok('asama3-kapi-ucretli'), KOPRU_GOREV: 'g1' };
  for (const kendi of [true, false]) {
    assert.match(A.gonderHatasi({ hedef: 'Studyo-API', env, kendi, roller: null }), /ücretli işçi/);
    assert.match(A.gonderHatasi({ hedef: 'Studyo-GA', env, kendi, roller: null }), /ücretli işçi/);
  }
  const roller = { baglantilar: [
    { id: 'Uyumlu', saglayici: 'openrouter', havuz: { ucretli: true }, yuvalar: ['Studyo-OR'] },
    { id: 'Kapali', saglayici: 'claude-api', aktif: false, yuvalar: ['Eski'] },
    { id: 'Ucretsiz', saglayici: 'opencode', havuz: {} },
  ] };
  assert.equal(A.ucretliMi('Studyo-OR', roller), true);
  assert.equal(A.ucretliMi('Uyumlu', roller), true);
  assert.equal(A.ucretliMi('Eski', roller), false, 'kapalı bağlantı sayılmaz');
  assert.equal(A.ucretliMi('Ucretsiz', roller), false);
  assert.equal(A.ucretliMi('Studyo-CX', roller), false);
  // Dosyadan okunan roller (BRIDG3_ROLLER_DOSYA).
  const f = path.join(env.BRIDG3_VERI_KOKU, 'r.json');
  fs.writeFileSync(f, JSON.stringify(roller));
  assert.match(A.gonderHatasi({ hedef: 'Studyo-OR', env: { ...env, BRIDG3_ROLLER_DOSYA: f }, kendi: true }), /ücretli/);
});

test('kapı: kendine gönderme ve 3 alt görev sınırı yalnız kendi kipinde; derinlik 1 iki kipte', () => {
  const env = { BRIDG3_VERI_KOKU: geciciKok('asama3-kapi-derinlik'), KOPRU_GOREV: 'ana-1' };
  const h = (o = {}) => A.gonderHatasi({ hedef: 'Studyo-CX', kendiCihaz: 'Studyo-GM', env, roller: null, simdi: SIMDI, kendi: true, ...o });
  assert.match(h({ hedef: 'Studyo-GM' }), /kendine/);
  assert.equal(h({ hedef: 'Studyo-GM', kendi: false }), null, 'bizim kipinde kendine gönderme eskisi gibi');
  for (let i = 1; i <= 3; i++) { assert.equal(h(), null); A.kaydet(`c-${i}`, { env, simdi: SIMDI }); }
  assert.match(h(), /en çok 3 alt görev/);
  assert.equal(h({ kendi: false }), null, 'bizim kipinde sayı sınırı yok');
  // Alt görevin içinden yeni alt görev: iki kipte de yok.
  const cocuk = { ...env, KOPRU_GOREV: 'c-1' };
  assert.match(A.gonderHatasi({ hedef: 'Studyo-CX', env: cocuk, roller: null, simdi: SIMDI, kendi: true }), /alt görevden/);
  assert.match(A.gonderHatasi({ hedef: 'Studyo-CX', env: cocuk, roller: null, simdi: SIMDI, kendi: false }), /alt görevden/);
  // Eşleme veri kökünde; 7 günden eski kayıt düşer.
  assert.ok(fs.existsSync(A.kayitYolu(env)));
  assert.equal(A.gonderHatasi({ hedef: 'Studyo-CX', env: cocuk, roller: null, simdi: SIMDI + 8 * 86400e3, kendi: true }), null);
});

test('kapı: rutin_yaz, rutin_sil, kutuphane_yaz başsız işçide kapalı (kendi kipi)', () => {
  const env = { KOPRU_GOREV: 'g1' };
  for (const a of A.BASSIZ_KAPALI) assert.match(A.aracHatasi(a, { env, kendi: true }), /başsız işçide kapalı/);
  assert.equal(A.aracHatasi('gorev_guncelle', { env, kendi: true }), null);
  assert.equal(A.aracHatasi('rutin_yaz', { env, kendi: false }), null, 'bizim kipi bozulmaz');
});

test('gorev_gonder: kapı MCP aracında çalışır (alt görev kaydı, derinlik reddi)', async () => {
  const { gorevGonderAraci } = require('./mcp');
  const kok = geciciKok('asama3-kapi-mcp');
  const o = { simdi: SIMDI, cihazlar: [{ ad: 'Mac', son: SIMDI, makine: 'Mac' }, { ad: 'Win', son: SIMDI, makine: 'PC1' }, { ad: 'Win-API', son: SIMDI, makine: 'PC1' }], hesaplar: [], kullanim: {}, isler: {}, klasorler: {} };
  let no = 0;
  const k = {
    cihaz: 'Mac', gonderilen: [],
    async durum() { return { simdi: o.simdi, cihazlar: o.cihazlar, hesaplar: o.hesaplar, isler: o.isler, klasorler: o.klasorler }; },
    async kullanim() { return { simdi: o.simdi, kullanim: o.kullanim }; },
    async gorevGonder(g) { this.gonderilen.push(g); return { id: `alt-${++no}` }; },
    async gorevEkHazir() { return { ok: true }; },
  };
  const eski = { g: process.env.KOPRU_GOREV, v: process.env.BRIDG3_VERI_KOKU };
  try {
    process.env.BRIDG3_VERI_KOKU = kok;
    process.env.KOPRU_GOREV = 'ust-1';
    assert.equal((await gorevGonderAraci(k, { baslik: 'b', metin: 'm', kime: 'Win' })).kime, 'Win');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(kok, 'alt-gorevler.json'), 'utf8'))['alt-1'].ebeveyn, 'ust-1');
    await assert.rejects(gorevGonderAraci(k, { baslik: 'b', metin: 'm', kime: 'Win-API' }), /ücretli işçi/);
    process.env.KOPRU_GOREV = 'alt-1';
    await assert.rejects(gorevGonderAraci(k, { baslik: 'b', metin: 'm', kime: 'Win' }), /alt görevden/);
    assert.equal(k.gonderilen.length, 1, 'reddedilen gönderim sunucuya gitmez');
  } finally {
    if (eski.g === undefined) delete process.env.KOPRU_GOREV; else process.env.KOPRU_GOREV = eski.g;
    if (eski.v === undefined) delete process.env.BRIDG3_VERI_KOKU; else process.env.BRIDG3_VERI_KOKU = eski.v;
  }
});
