const path = require('path');
const fs = require('fs');
const test = require('node:test');
const assert = require('node:assert/strict');
const { baglamIzle, esikOku } = require('../ana/baglam-izle');
const { t } = require('../ana/dil');

// yerel/baglam.js henüz birleşmedi: sözleşmedeki durumu fonksiyonunun sahtesi (renk eşikleri ve önbellek kuralı).
const DK = 60 * 1000;
const SIMDI = 1_800_000_000_000;
function sahteDurumu(k, esik, simdi) {
  const s = esik || { sari: 150000, kirmizi: 250000 };
  const t_ = k.token;
  const renk = t_ < 75000 ? 'koyu-yesil' : t_ < s.sari ? 'acik-yesil' : t_ < s.kirmizi ? 'sari' : t_ < 400000 ? 'turuncu' : 'kirmizi';
  const kalan = (k.onbellekBitis - simdi) / DK;
  const onbellek = kalan <= 0 ? 'bitti' : kalan <= (k.ttlDk === 5 ? 1 : 10) ? 'bitiyor' : 'sicak';
  return { renk, onbellek, kalanDk: Math.max(0, kalan) };
}

// Kayıtlar, gönderimler ve bildirimler dışarıdan görülebilir; zaman ve ayar değiştirilebilir.
function kurulum(ekstra = {}) {
  const kayitlar = [];
  const yayinlar = [], bildirimler = [], gonderimler = [];
  const acik = new Map(); // oturum → sohbet anahtarı
  let saat = SIMDI;
  const izleyici = baglamIzle({
    tumOturumlar: () => kayitlar.map(k => ({ ...k })),
    durumu: sahteDurumu,
    claudeDizinleri: ['/tmp/c1', '/tmp/c2'],
    ayar: () => ekstra.ayar || {},
    acikAnahtar: o => acik.get(o) || null,
    gonder: (anahtar, metin) => { gonderimler.push({ anahtar, metin }); if (ekstra.gonderHata) throw new Error(ekstra.gonderHata); },
    bildir: (baslik, govde) => bildirimler.push({ baslik, govde }),
    yayinla: liste => yayinlar.push(liste),
    saat: () => saat,
    zamanlayici: () => ({ unref() {} }),
    temizle: () => {},
    gunluk: () => {},
    kota: ekstra.kota,
  });
  return { izleyici, kayitlar, yayinlar, bildirimler, gonderimler, acik, ilerlet: dk => { saat += dk * DK; }, zaman: () => saat };
}

// ttl: dakika cinsinden önbellek süresi (60 ya da 5); son mesajı sonZaman'da.
function oturum(id, token, ttl = 60) {
  const sonZaman = SIMDI;
  return { oturum: id, token, ttlDk: ttl, sonZaman, onbellekBitis: sonZaman + ttl * DK, model: 'claude-opus-5-5', baslik: `Oturum ${id}`, proje: 'p' };
}

test('açılışta mevcut durum bildirilmez; liste ilk taramada yayınlanır, değişmeyince yeniden yayınlanmaz', () => {
  const k = kurulum();
  k.kayitlar.push(oturum('a', 200000));
  k.izleyici.baslat();
  assert.equal(k.bildirimler.length, 0, 'ilk tarama toplu uyarı üretmez');
  assert.equal(k.yayinlar.length, 1);
  assert.equal(k.yayinlar[0][0].renk, 'sari');
  k.izleyici.tara();
  assert.equal(k.yayinlar.length, 1, 'değişmeyen liste yeniden yayınlanmaz');
  k.izleyici.durdur();
});

test('tasarruf kuralı: eşik, önbellek bitişi ve eski ayarlar (baglam_uyari, bostaOtomatikSikistir) ne bildirim ne /compact üretir', async () => {
  const k = kurulum({ ayar: { bostaOtomatikSikistir: true, baglam_uyari: true } });
  k.acik.set('b1', 'anahtar-b');
  k.kayitlar.push({ ...oturum('b1', 50000), endTurn: true });
  k.izleyici.baslat();
  for (const token of [182000, 260000, 450000, 90000, 170000]) { k.kayitlar[0].token = token; k.izleyici.tara(); }
  k.kayitlar[0].onbellekBitis = SIMDI + 5 * DK; k.izleyici.tara();
  k.kayitlar[0].onbellekBitis = SIMDI - DK; k.izleyici.tara();
  await new Promise(r => setImmediate(r));
  assert.equal(k.bildirimler.length, 0, 'bildirim yok');
  assert.equal(k.gonderimler.length, 0, 'kendiliğinden /compact yok');
  assert.ok(k.yayinlar.length >= 1, 'bağlam çipi listesi yine yayınlanır');
  k.izleyici.durdur();
});

test('tasarruf kuralı: modülde bildirim, boşta sıkıştırma ve devir kodu kalmadı; varsayılan ayar kapalı', () => {
  const m = require('../ana/baglam-izle');
  assert.deepEqual(Object.keys(m).sort(), ['TARAMA_MS', 'baglamIzle', 'esikOku', 'kur']);
  const kaynak = fs.readFileSync(path.join(__dirname, '..', 'ana', 'baglam-izle.js'), 'utf8');
  assert.doesNotMatch(kaynak, /\bbildir\(|telefon\?\.uyari|HIDIdleTime|bostaOtomatikSikistir ===|'devir'/);
  const varsayilan = fs.readFileSync(path.join(__dirname, '..', 'ana', 'ana.js'), 'utf8').split('\n').find(x => x.startsWith('const VARSAYILAN = {'));
  assert.match(varsayilan, /bostaOtomatikSikistir: false/);
});

test('kota: her oturuma kendi Claude dizininin haftalık kotası eklenir; kota hatası taramayı bozmaz', () => {
  const k = kurulum({ kota: d => (d === '/tmp/c2' ? { yuzde: 41, okunma: SIMDI - DK, eski: false, yenilendi: false } : null) });
  k.kayitlar.push({ ...oturum('k1', 142000), claudeDizini: '/tmp/c1' }, { ...oturum('k2', 90000), claudeDizini: '/tmp/c2' });
  k.izleyici.tara();
  const l = k.yayinlar.at(-1);
  assert.equal(l.find(x => x.oturum === 'k1').kota, null);
  assert.equal(l.find(x => x.oturum === 'k2').kota.yuzde, 41);
  const h = kurulum({ kota: () => { throw new Error('bozuk'); } });
  h.kayitlar.push(oturum('k3', 1000));
  assert.equal(h.izleyici.tara()[0].kota, null);
});

test('eylem: açık oturuma /compact; devir eylemi kaldırıldı; kapalı oturum ve geçersiz girdi reddedilir', () => {
  const k = kurulum();
  k.acik.set('a1', 'anahtar-1');
  assert.deepEqual(k.izleyici.eylem({ oturum: 'a1', eylem: 'compact' }), { ok: true });
  assert.deepEqual(k.gonderimler.at(-1), { anahtar: 'anahtar-1', metin: '/compact' });
  assert.equal(k.izleyici.eylem({ oturum: 'a1', eylem: 'devir' }).ok, false, 'devir notu + yeni oturum kaldırıldı');
  const kapali = k.izleyici.eylem({ oturum: 'kapali', eylem: 'compact' });
  assert.equal(kapali.ok, false);
  assert.equal(kapali.neden, t('masaustu.baglam.acik_degil'));
  assert.equal(k.gonderimler.length, 1, 'kapalı oturuma ve devir eylemine hiçbir şey gönderilmez');
  assert.equal(k.izleyici.eylem({ oturum: '../x', eylem: 'compact' }).ok, false);
  assert.equal(k.izleyici.eylem({ oturum: 'a1', eylem: 'sil' }).ok, false);
  assert.equal(k.gonderimler.length, 1);
});

test('eylem: gönderme hatası raporlanır, uydurulmaz', () => {
  const k = kurulum({ gonderHata: 'sohbet kapalı' });
  k.acik.set('a1', 'anahtar-1');
  assert.deepEqual(k.izleyici.eylem({ oturum: 'a1', eylem: 'compact' }), { ok: false, neden: 'sohbet kapalı' });
});

test('tumOturumlar hata verirse izleyici çökmez, son liste kalır', () => {
  let patlat = false;
  const izleyici = baglamIzle({
    tumOturumlar: () => { if (patlat) throw new Error('disk'); return [oturum('g', 1000)]; },
    durumu: sahteDurumu, yayinla: () => {}, gunluk: () => {},
  });
  izleyici.tara();
  patlat = true;
  assert.equal(izleyici.tara().length, 1);
});

test('esikOku: yalnız iki sayı geçerli', () => {
  assert.deepEqual(esikOku({ sari: 100000, kirmizi: 200000 }), { sari: 100000, kirmizi: 200000 });
  assert.equal(esikOku({ sari: '100' }), undefined);
  assert.equal(esikOku(null), undefined);
});

test('TARAMA_MS: bağlam taraması 1 dk yerine 2-5 dk aralığında (hafiflik m.3)', () => {
  const { TARAMA_MS } = require('../ana/baglam-izle');
  assert.ok(TARAMA_MS >= 2 * 60 * 1000 && TARAMA_MS <= 5 * 60 * 1000, `beklenen 2-5 dk, gelen ${TARAMA_MS}`);
});
