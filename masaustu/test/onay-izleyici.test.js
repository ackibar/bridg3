// Görev başlatma onayı kartları (ana/onay-izleyici.js): yeni istek → kart, kart cevabı → .cevap, istek silinince kart kapanır,
// kart çıkmıyorsa işaret tazelenmez (servis yedek pencereyi açabilsin). Electron yok: sahte kart gösterici.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { izleyici, kart, kimlik, YENIDEN_MS } = require('../ana/onay-izleyici');
const onay = require('../../yerel/gorev-onay');
const kural = require('../ana/acilir-kural');
const { trMetin } = require('../../yerel/dil');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'onay-izleyici-'));
const GOREV = { id: 'g1', kimden: 'Mac', kime: 'Mac-GM', baslik: 'Rapor yaz', metin: 'm'.repeat(500), kullanici: 'yerel' };
const sahteIzle = () => null;
const sahteAralik = () => ({ unref() {} });

function kur(d, ek = {}) {
  const k = { goster: [], kaldir: [], liste: [] };
  const i = izleyici({ dizin: d, onay, etkin: () => 'yerel', degisti: l => k.liste.push(l), goster: x => { k.goster.push(x); return ek.cikar === false ? false : true; }, kaldir: id => k.kaldir.push(id),
    izle: sahteIzle, aralik: sahteAralik, ...ek.o });
  return { k, i };
}

test('kart: "kimden → kime: başlık", metnin ilk 300 karakteri, Başlat / Reddet eylemi; kural önemli tür sayar (Yalnız önemli düzeyinde de çıkar)', () => {
  const c = kart(onay.temizle(GOREV), { t: trMetin });
  assert.equal(c.baslik, 'Mac → Mac-GM: Rapor yaz');
  assert.equal(c.ozet.length, 300);
  assert.deepEqual(c.eylem, { tur: 'onay' });
  assert.equal(c.kimlik, kimlik('g1'));
  assert.equal(c.izinId, 'g1');
  assert.ok(kural.TURLER['gorev-onay'].onemli);
  const k = kural.acilirKarari(c, { duzey: 'onemli', pencereOdakta: true, gorunur: [] });
  assert.deepEqual(k, { kalici: true, sure: null }, 'kendiliğinden kapanmaz');
  assert.equal(kural.acilirKarari(c, { duzey: 'kapali' }), null);
});

test('izleyici: istek gelince kart çıkar (bir kez), cevap .cevap yazar, istek silinince kart kapanır', () => {
  const d = gecici();
  const { k, i } = kur(d);
  assert.equal(k.goster.length, 0);
  onay.kuyrugaYaz(d, GOREV);
  i.tara(); i.tara();
  assert.deepEqual(k.goster.map(x => x.id), ['g1'], 'ikinci taramada kart yinelenmez');
  assert.equal(i.cevapla('g1', 'basla'), true);
  assert.equal(onay.cevapOku(d, 'g1'), 'basla');
  assert.equal(i.cevapla('g1', 'reddet'), false, 'ilk cevap kazanır');
  // Servis cevabı işleyip isteği siler (ya da telefon önce cevapladı): kart kapanır.
  onay.kaldir(d, 'g1');
  i.tara();
  assert.deepEqual(k.kaldir, ['g1']);
  assert.equal(i.cevapla('g1', 'basla'), false);
  i.durdur();
});

test('izleyici: açılışta bekleyen istekler kart olur (Bridg3 sonradan açıldı); başka kullanıcının görevi gösterilmez', () => {
  const d = gecici();
  onay.kuyrugaYaz(d, GOREV, Date.now() - 5000);
  onay.kuyrugaYaz(d, { ...GOREV, id: 'g2', kullanici: 'sema' }, Date.now() - 4000);
  const { k, i } = kur(d);
  assert.deepEqual(k.goster.map(x => x.id), ['g1']);
  i.durdur();
});

test('izleyici işareti: açıkken yazılır, kart çıkmıyorsa tazelenmez, durunca silinir', () => {
  const d = gecici();
  let aralikFn = [];
  const aralik = f => { aralikFn.push(f); return { unref() {} }; };
  const { i } = kur(d, { o: { aralik } });
  assert.equal(onay.izleyiciAcikMi(d), true);
  i.durdur();
  assert.equal(onay.izleyiciAcikMi(d), false);
  // Kart gösterilemiyor (kapalı düzey / kilit): işaret yazılmaz → servis birkaç dk sonra yedek pencereyi açar.
  const d2 = gecici();
  onay.kuyrugaYaz(d2, GOREV);
  aralikFn = [];
  const { i: i2 } = kur(d2, { cikar: false, o: { aralik } });
  onay.isaretSil(d2);
  aralikFn[1](); // işaret tazeleme turu
  assert.equal(onay.izleyiciAcikMi(d2), false);
  i2.durdur();
});

// --- Bekleyen onaylar listesi ve kapatılan kartın yeniden gösterilmesi ---
const DK = 60000;
const saat = (t0 = Date.now()) => { const s = { t: t0, simdi: () => s.t, ilerle: ms => { s.t += ms; } }; return s; };

test('kart tıklaması İşçiler ekranındaki listeye gider', () => {
  assert.deepEqual(kart(onay.temizle(GOREV), { t: trMetin }).hedef, { bolum: 'isciler' });
});

test('liste: kimden → kime, başlık, metnin ilk 300 karakteri; eskiden yeniye; başka kullanıcının ve cevaplanmışın isteği yok', () => {
  const d = gecici();
  const s = saat();
  onay.kuyrugaYaz(d, { ...GOREV, id: 'g2', baslik: 'İkinci' }, s.t - 2 * DK);
  onay.kuyrugaYaz(d, GOREV, s.t - 5 * DK);
  onay.kuyrugaYaz(d, { ...GOREV, id: 'g3', kullanici: 'sema' }, s.t - 3 * DK);
  const { i } = kur(d, { o: { simdi: s.simdi } });
  const l = i.liste();
  assert.deepEqual(l.map(x => x.id), ['g1', 'g2'], 'eskiden yeniye, sema\'nınki yok');
  assert.deepEqual(Object.keys(l[0]).sort(), ['baslik', 'id', 'kimden', 'kime', 'metin', 'zaman']);
  assert.equal(l[0].kimden, 'Mac');
  assert.equal(l[0].kime, 'Mac-GM');
  assert.equal(l[0].baslik, 'Rapor yaz');
  assert.equal(l[0].metin.length, 300);
  assert.equal(l[0].zaman, s.t - 5 * DK, 'bekleme süresi istek zamanından hesaplanır');
  i.cevapla('g2', 'basla');
  assert.deepEqual(i.liste().map(x => x.id), ['g1'], 'cevaplanan listeden çıkar');
  i.durdur();
});

test('degisti: liste değişince bir kez haber verir (ilk tarama, yeni istek, cevap, silinme); değişmeyen taramada susar', () => {
  const d = gecici();
  const { k, i } = kur(d);
  assert.deepEqual(k.liste, [[]], 'açılışta boş liste');
  i.tara(); i.tara();
  assert.equal(k.liste.length, 1, 'değişmedi: yeni olay yok');
  onay.kuyrugaYaz(d, GOREV);
  i.tara(); i.tara();
  assert.equal(k.liste.length, 2);
  assert.deepEqual(k.liste[1].map(x => x.id), ['g1']);
  assert.equal(i.cevapla('g1', 'reddet', 'liste'), true);
  assert.equal(k.liste.length, 3, 'cevap hemen listeye yansır (servis isteği silmeden)');
  assert.deepEqual(k.liste[2], []);
  onay.kaldir(d, 'g1');
  i.tara();
  assert.equal(k.liste.length, 3, 'silinme listeyi zaten boş bulur: yinelenmez');
  i.durdur();
});

test('listeden cevap kartı hemen kapatır; karttan cevapta kart kendi sonucunu gösterip kapanır', () => {
  const d = gecici();
  onay.kuyrugaYaz(d, GOREV);
  onay.kuyrugaYaz(d, { ...GOREV, id: 'g2' });
  const { k, i } = kur(d);
  assert.deepEqual(k.goster.map(x => x.id), ['g1', 'g2']);
  assert.equal(i.cevapla('g1', 'basla', 'liste'), true);
  assert.deepEqual(k.kaldir, ['g1'], 'liste kaynaklı cevap: kart gider');
  assert.equal(i.cevapla('g2', 'basla'), true);
  assert.deepEqual(k.kaldir, ['g1'], 'kart kaynaklı cevap: kart acilir.js tarafından kapatılır');
  assert.equal(i.cevapla('g1', 'reddet', 'liste'), false, 'ilk cevap kazanır');
  i.durdur();
});

test('kapatılan kart: onay reddedilmez; 15 dk dolmadan yeniden çıkmaz, dolunca çıkar (iki kez kapatılırsa 15 dk yeniden başlar)', () => {
  const d = gecici();
  const s = saat();
  onay.kuyrugaYaz(d, GOREV, s.t);
  const { k, i } = kur(d, { o: { simdi: s.simdi } });
  assert.equal(YENIDEN_MS, 15 * DK);
  assert.equal(k.goster.length, 1);
  assert.equal(i.kapandi('g1'), true);
  assert.equal(onay.cevapOku(d, 'g1'), null, 'kapatmak cevap sayılmaz');
  assert.deepEqual(i.liste().map(x => x.id), ['g1'], 'liste ve telefon kaydı yerinde');
  assert.equal(onay.bekleyenler(d, s.t).length, 1, 'istek dosyası yerinde');
  s.ilerle(14 * DK + 59000); i.tara();
  assert.equal(k.goster.length, 1, '15 dk dolmadı');
  s.ilerle(1000); i.tara();
  assert.equal(k.goster.length, 2, '15 dk doldu: kart yeniden çıktı');
  i.tara();
  assert.equal(k.goster.length, 2, 'yeniden çıkan kart yinelenmez');
  assert.equal(i.kapandi('g1'), true);
  s.ilerle(10 * DK); i.tara();
  assert.equal(k.goster.length, 2, 'ikinci kapatmada süre baştan sayılır');
  s.ilerle(5 * DK); i.tara();
  assert.equal(k.goster.length, 3);
  assert.equal(i.kapandi('bilinmeyen'), false);
  i.durdur();
});

test('kapatılan kart: erteleme sırasında istek silinir / cevaplanırsa kart hiç çıkmaz; yeni istek ertelemeden etkilenmez', () => {
  const d = gecici();
  const s = saat();
  onay.kuyrugaYaz(d, GOREV, s.t);
  const { k, i } = kur(d, { o: { simdi: s.simdi } });
  i.kapandi('g1');
  onay.kaldir(d, 'g1'); // telefondan cevaplandı, servis isteği sildi
  onay.kuyrugaYaz(d, { ...GOREV, id: 'g2' }, s.t);
  s.ilerle(DK); i.tara();
  assert.deepEqual(k.goster.map(x => x.id), ['g1', 'g2'], 'g2 hemen çıktı');
  // Aynı kimlikle yeni istek (nadir): eski erteleme sürmez.
  onay.kuyrugaYaz(d, GOREV, s.t);
  i.tara();
  assert.deepEqual(k.goster.map(x => x.id), ['g1', 'g2', 'g1']);
  i.kapandi('g2');
  i.cevapla('g2', 'basla', 'liste');
  s.ilerle(20 * DK); i.tara();
  assert.equal(k.goster.length, 3, 'cevaplanan istek 15 dk sonra yeniden çıkmaz');
  i.durdur();
});

test('listeden "Kartı göster": erteleme beklenmez; cevaplanmış / olmayan / başkasının isteği için false; kart çıkmazsa false', () => {
  const d = gecici();
  const s = saat();
  onay.kuyrugaYaz(d, GOREV, s.t);
  onay.kuyrugaYaz(d, { ...GOREV, id: 'g2', kullanici: 'sema' }, s.t);
  const { k, i } = kur(d, { o: { simdi: s.simdi } });
  i.kapandi('g1');
  s.ilerle(DK);
  assert.equal(i.kartGoster('g1'), true);
  assert.equal(k.goster.length, 2, '1 dk sonra, 15 dk beklenmeden yeniden çıktı');
  assert.equal(i.kartGoster('g1'), true, 'zaten açıkken de true; kart yinelenmez');
  assert.equal(k.goster.length, 2);
  assert.equal(i.kartGoster('g2'), false, 'başka kullanıcının isteği');
  assert.equal(i.kartGoster('yok'), false);
  i.cevapla('g1', 'basla');
  assert.equal(i.kartGoster('g1'), false, 'cevaplanmış');
  i.durdur();
  // Kart çıkmıyor (kapalı düzey / kilit): false döner, işaret tazelenmez.
  const d2 = gecici();
  onay.kuyrugaYaz(d2, GOREV);
  const { i: i2 } = kur(d2, { cikar: false });
  assert.equal(i2.kartGoster('g1'), false);
  i2.durdur();
});
