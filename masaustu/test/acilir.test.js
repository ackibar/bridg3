require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Açılır bildirim: ne zaman çıkar / çıkmaz (acilir-kural.js acilirKarari), özet cümlesi, istasyon ve uzak görev
// değişimleri, yığın, sohbet olayından kart (acilir-olay.js), arka plan ölçümü (acilir-izle.js), ayar ve YM ölçümü.
// Electron ve ağ kullanılmaz.

process.env.YM_ANAHTAR = 'deneme-anahtar';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const kural = require('../ana/acilir-kural');
const olay = require('../ana/acilir-olay');
const { izle } = require('../ana/acilir-izle');
const { ayarDeposu } = require('../ana/ayar');
const { t } = require('../ana/dil');

const k = (o, d) => kural.acilirKarari(o, d);
const arkada = { pencereOdakta: false, gorunur: [] };

test('varsayılan düzey "Yalnız önemli": iş bitti, hata çıkar ve kendiliğinden kapanmaz; ara mesaj, görev, istasyon çıkmaz', () => {
  for (const tur of ['bitti', 'hata', 'gorev-hata']) assert.deepEqual(k({ tur }, arkada), { kalici: true, sure: null }, tur);
  for (const tur of ['ara', 'gorev', 'istasyon', 'bilinmeyen']) assert.equal(k({ tur }, arkada), null, tur);
  assert.equal(kural.duzeyCoz(undefined), 'onemli');
  assert.equal(kural.duzeyCoz('saçma'), 'onemli');
});

test('izin ve soru önemlidir ve kendiliğinden kapanmaz', () => {
  assert.deepEqual(k({ tur: 'izin' }, arkada), { kalici: true, sure: null });
  assert.deepEqual(k({ tur: 'soru' }, { ...arkada, duzey: 'onemli' }), { kalici: true, sure: null });
});

test('"Hepsi" kuralı delmez, "Kapalı" yalnız arıza/hatayı bırakır', () => {
  assert.equal(k({ tur: 'ara' }, { ...arkada, duzey: 'hepsi' }), null, 'ara mesaj hepsi seviyesinde de çıkmaz');
  assert.deepEqual(k({ tur: 'bitti' }, { ...arkada, duzey: 'hepsi' }), { kalici: true, sure: null });
  // Kapalı seviyede yalnız arıza/hata çıkar
  assert.deepEqual(k({ tur: 'hata' }, { ...arkada, duzey: 'kapali' }), { kalici: true, sure: null });
  assert.deepEqual(k({ tur: 'gorev-hata' }, { ...arkada, duzey: 'kapali' }), { kalici: true, sure: null });
  for (const tur of ['bitti', 'izin', 'soru', 'gorev-onay']) assert.equal(k({ tur }, { ...arkada, duzey: 'kapali' }), null, tur);
});

test('kullanıcı o sohbete bakıyorsa çıkmaz; pencere arkadaysa ya da başka sohbet görünüyorsa çıkar', () => {
  const o = { tur: 'bitti', anahtar: 's3' };
  assert.equal(k(o, { pencereOdakta: true, gorunur: ['s:s3'] }), null);
  assert.equal(k({ tur: 'izin', anahtar: 's3' }, { pencereOdakta: true, gorunur: ['s:s1', 's:s3'] }), null);
  assert.ok(k(o, { pencereOdakta: false, gorunur: ['s:s3'] }), 'Bridg3 odakta değil (Premiere önde)');
  assert.ok(k(o, { pencereOdakta: true, gorunur: ['s:s1'] }), 'o sohbet görünür sekme değil');
  assert.ok(k(o, { pencereOdakta: true, gorunur: [] }), 'başka bölümde');
});

test('istasyon olayları bildirim üretmez (KESİN kural); istasyon sohbeti bitişi ekrana bakılıyorsa çıkmaz', () => {
  assert.equal(k({ tur: 'istasyon', istasyon: 'tezgah' }, { pencereOdakta: true, gorunur: ['i:tezgah'] }), null);
  assert.equal(k({ tur: 'istasyon', istasyon: 'yayin' }, { pencereOdakta: false, gorunur: [] }), null);
  // İstasyon sohbetinin bitişi de istasyon ekranındayken çıkmaz.
  assert.equal(k({ tur: 'bitti', anahtar: 's9', istasyon: 'yayin' }, { pencereOdakta: true, gorunur: ['i:yayin'] }), null);
});

test('özet: ilk cümle, markdown ve kod atılır, uzunsa kısalır', () => {
  assert.equal(kural.ilkCumle('## Tamam\n\n**Testler geçti.** Sonra commit attım.'), 'Tamam Testler geçti.');
  assert.equal(kural.ilkCumle('Değişiklik `ana.js` dosyasında yapıldı. Ayrıca başka şeyler.'), 'Değişiklik ana.js dosyasında yapıldı.');
  assert.equal(kural.ilkCumle('```js\nx()\n```\nBitti, [bağlantı](https://x.y) eklendi!'), 'Bitti, bağlantı eklendi!');
  assert.equal(kural.ilkCumle('Kısa. Sonra uzun bir cümle geliyor burada.'), 'Kısa. Sonra uzun bir cümle geliyor burada.', 'çok kısa ilk cümlede devam edilir');
  const uzun = kural.ilkCumle('a'.repeat(400));
  assert.equal(uzun.length, 110);
  assert.equal(kural.ilkCumle('kelime '.repeat(40)).endsWith('kelime…'), true, 'sözcük ortasından kesilmez');
  assert.ok(uzun.endsWith('…'));
  assert.equal(kural.ilkCumle(null), '');
});

test('Tezgâh: kargolanacak sipariş artınca olay; ilk ölçüm, azalma ve hata olay değil', () => {
  const s = n => ({ siparis: { kargoBekliyor: n } });
  assert.deepEqual(kural.tezgahOlaylari(null, s(3)), []);
  assert.deepEqual(kural.tezgahOlaylari(s(1), s(3)), [{ istasyon: 'tezgah', tur: 'kargo', kimlik: 'tezgah:kargo', sayi: 3, fark: 2 }]);
  assert.deepEqual(kural.tezgahOlaylari(s(3), s(2)), []);
  assert.deepEqual(kural.tezgahOlaylari(s(1), { hata: 'x' }), []);
});

test('Yayın Merkezi: yeni onay bekleyen gönderi ve bağlıyken düşen kanal olaydır', () => {
  const m = durum => [{ id: 'm1', ad: 'Ornekapp', kanallar: [{ id: 'k1', ad: '@ornekapp.app', tur: 'instagram', durum }] }];
  const once = { markalar: m('bagli'), onay: [{ id: 'g1', baslik: 'Eski', marka: 'Ornekapp' }] };
  const simdi = { markalar: m('yenilenmeli'), onay: [{ id: 'g1', baslik: 'Eski', marka: 'Ornekapp' }, { id: 'g2', baslik: 'Yeni reels', marka: 'Ornekapp' }] };
  assert.deepEqual(kural.ymOlaylari(once, simdi), [
    { istasyon: 'yayin', tur: 'onay', kimlik: 'yayin:onay:g2', baslik: 'Yeni reels', marka: 'Ornekapp' },
    { istasyon: 'yayin', tur: 'kanal', kimlik: 'yayin:kanal:k1', kanal: '@ornekapp.app', marka: 'Ornekapp' },
  ]);
  assert.deepEqual(kural.ymOlaylari(simdi, simdi), [], 'zaten yenilenmeli olan kanal yeniden duyurulmaz');
  assert.deepEqual(kural.ymOlaylari(null, simdi), []);
  assert.deepEqual(kural.ymOlaylari({ ...once, onay: null }, simdi).filter(o => o.tur === 'onay'), [], 'onay kuyruğu okunamadıysa onay olayı yok');
});

test('uzak görev: bittiğinde bildirim yok, yalnız hata verince olay; yereldeki, gizli ve ilk ölçüm olay değil', () => {
  const g = (id, durum, kime = 'Mac-2', ek = {}) => ({ id, durum, kime, baslik: `iş ${id}`, makine: kime, ...ek });
  const r0 = kural.gorevGecisleri(null, [g('a', 'basladi'), g('b', 'basladi', 'Mac'), g('c', 'bekliyor')], { yerel: ['Mac'] });
  assert.deepEqual(r0.olaylar, []);
  const r1 = kural.gorevGecisleri(r0.durumlar, [g('a', 'bitti'), g('b', 'bitti', 'Mac'), g('c', 'hata'), g('d', 'bitti'), g('e', 'bitti', 'Mac-2', { gizli: true })], { yerel: ['Mac'] });
  assert.deepEqual(r1.olaylar.map(o => [o.id, o.tur, o.yer]), [['c', 'gorev-hata', 'Mac-2']]);
  const r2 = kural.gorevGecisleri(r1.durumlar, [g('a', 'bitti')], { yerel: ['Mac'] });
  assert.deepEqual(r2.olaylar, [], 'bitmiş görev yeniden duyurulmaz');
});

test('uzak görev kartının yeri: hesap adı ve makine (Codex · Mac); hesabı bilinmeyen yuva yalnız makine', () => {
  const r0 = kural.gorevGecisleri(null, [{ id: 'x', durum: 'basladi' }, { id: 'y', durum: 'basladi' }]);
  const r1 = kural.gorevGecisleri(r0.durumlar, [
    { id: 'x', durum: 'hata', kime: 'Mac-CX', hesap: 'Codex', makine: 'Mac' },
    { id: 'y', durum: 'hata', kime: 'Win-9', hesap: 'Win-9', makine: 'Win' },
  ]);
  assert.deepEqual(r1.olaylar.map(o => o.yer), ['Codex · Mac', 'Win']);
});

test('yığın: yeni altta, aynı kimlik yerinde güncellenir, en çok 3 görünür, fazlası +N', () => {
  const y = new kural.Yigin();
  for (const kimlik of ['a', 'b', 'c', 'd', 'e']) assert.equal(y.ekle({ kimlik }), true);
  assert.deepEqual(y.gorunur.map(x => x.kimlik), ['c', 'd', 'e']);
  assert.equal(y.fazla, 2);
  assert.equal(y.ekle({ kimlik: 'b', yeni: true }), false);
  assert.deepEqual(y.gorunur.map(x => x.kimlik), ['d', 'e', 'b']);
  assert.equal(y.kaldir('e'), true);
  assert.equal(y.kaldir('yok'), false);
  assert.deepEqual(y.kaldirSuz(x => x.kimlik < 'c'), ['a', 'b']);
  assert.deepEqual(y.ogeler.map(x => x.kimlik), ['c', 'd']);
  assert.equal(y.fazla, 0);
});

test('sohbet olayından kart: kaynak, başlık, özet ve kimlik', () => {
  const s = { baslik: 'Bridg3 oturum listesi', hesap: 2 };
  const hesap = { no: 2, ad: 'Mac-2' };
  const ara = olay.sohbetOlayi({ tur: 'metin', metin: 'Dosyaları okudum. Şimdi düzenliyorum.' }, s, { anahtar: 's1', t, hesap }).goster;
  assert.deepEqual([ara.kimlik, ara.tur, ara.kaynak.ad, ara.kaynak.hesap, ara.ozet], ['sohbet:s1', 'ara', 'Sohbet · Bridg3 oturum listesi', hesap, 'Dosyaları okudum.']);
  const bitti = olay.sohbetOlayi({ tur: 'bitti', hata: false, sonuc: 'Testler geçti. 3 commit.' }, s, { anahtar: 's1', t, hesap }).goster;
  assert.deepEqual([bitti.kimlik, bitti.tur, bitti.baslik, bitti.ozet, bitti.hedef], ['sohbet:s1', 'bitti', 'İş bitti', 'Testler geçti.', { bolum: 'sohbet', anahtar: 's1' }]);
  const hata = olay.sohbetOlayi({ tur: 'bitti', hata: true, sonuc: '' }, s, { anahtar: 's1', t }).goster;
  assert.equal(hata.baslik, 'Hata ile bitti');
  const izin = olay.sohbetOlayi({ tur: 'izin', id: 'r1', ozet: 'Bash: npm test' }, s, { anahtar: 's1', t }).goster;
  assert.deepEqual([izin.kimlik, izin.tur, izin.baslik, izin.ozet, izin.izinId, izin.eylem], ['izin:s1:r1', 'izin', 'İzin bekliyor', 'Bash: npm test', 'r1', { tur: 'izin' }]);
  const soru = olay.sohbetOlayi({ tur: 'izin', id: 'r2', sorular: [{ question: 'Hangi renk olsun?', options: [{ label: 'Kırmızı' }, { label: 'Mavi' }] }] }, s, { anahtar: 's1', t }).goster;
  assert.deepEqual([soru.tur, soru.baslik, soru.ozet, soru.eylem], ['soru', 'Soru soruyor', 'Hangi renk olsun?', { tur: 'secenek', secenekler: ['Kırmızı', 'Mavi'] }]);
  const cok = olay.sohbetOlayi({ tur: 'izin', id: 'r3', sorular: [{ question: 'A?', options: [{ label: 'x' }] }, { question: 'B?', options: [{ label: 'y' }] }] }, s, { anahtar: 's1', t }).goster;
  assert.deepEqual(cok.eylem, { tur: 'bridg3' }, 'çok sorulu soru Bridg3\'te cevaplanır');
  assert.deepEqual(olay.sohbetOlayi({ tur: 'izin-iptal', id: 'r1' }, s, { anahtar: 's1', t }), { kaldir: 'izin:s1:r1' });
  assert.equal(olay.sohbetOlayi({ tur: 'kapandi', hata: '' }, s, { anahtar: 's1', t }), null);
  assert.equal(olay.sohbetOlayi({ tur: 'arac', ozet: 'x' }, s, { anahtar: 's1', t }), null);
});

test('durdurulan tur bildirilmez; görev ve istasyon sohbetinin kaynağı', () => {
  const s = { baslik: 'x', durduruldu: true };
  assert.deepEqual(olay.sohbetOlayi({ tur: 'bitti', hata: true }, s, { anahtar: 's1', t }), { kaldir: 'sohbet:s1' });
  assert.equal(s.durduruldu, false);
  const g = olay.sohbetOlayi({ tur: 'bitti', sonuc: 'Tamamlandı.' }, { baslik: 'Logo render', gorev: 'g1' }, { anahtar: 's2', t }).goster;
  assert.deepEqual([g.tur, g.baslik, g.kaynak.ad], ['gorev', 'Görev bitti', 'Görev · Logo render']);
  const i = olay.sohbetOlayi({ tur: 'bitti', sonuc: 'Stok 12.' }, { baslik: 'Tezgâh', istasyon: 'tezgah' }, { anahtar: 's3', t }).goster;
  assert.deepEqual([i.kaynak.ad, i.kaynak.simge, i.istasyon, i.hedef], ['Tezgâh', 'tezgah', 'tezgah', { bolum: 'tezgah', sohbet: true }]);
});

test('istasyon ve uzak görev kartı', () => {
  const kargo = olay.istasyonKarti({ istasyon: 'tezgah', tur: 'kargo', kimlik: 'tezgah:kargo', sayi: 2 }, { t });
  assert.deepEqual([kargo.tur, kargo.kaynak.ad, kargo.baslik, kargo.ozet, kargo.hedef], ['istasyon', 'Tezgâh', 'Kargolanacak sipariş', '2 sipariş kargo bekliyor', { bolum: 'tezgah' }]);
  const onay = olay.istasyonKarti({ istasyon: 'yayin', tur: 'onay', kimlik: 'x', baslik: 'Yeni reels', marka: 'Ornekapp' }, { t });
  assert.deepEqual([onay.kaynak.ad, onay.baslik, onay.ozet], ['Yayın Merkezi', 'Onay bekleyen gönderi', 'Ornekapp: Yeni reels']);
  const kanal = olay.istasyonKarti({ istasyon: 'yayin', tur: 'kanal', kimlik: 'y', kanal: '@a', marka: '' }, { t });
  assert.equal(kanal.ozet, '@a yeniden bağlanmalı');
  const g = olay.gorevKarti({ tur: 'gorev', kimlik: 'gorev:a', baslik: 'Logo render', yer: 'Mac-2' }, { t });
  assert.deepEqual([g.kaynak.ad, g.baslik, g.ozet, g.hedef], ['Görev · Mac-2', 'Görev bitti', 'Logo render', { bolum: 'sohbet' }]);
});

test('arka plan ölçümü: ilk ölçüm taban, sonraki değişim olay; hata veren ölçüm atlanır', async () => {
  let n = 0, tur = null;
  const olaylar = [];
  const veri = [() => ({ siparis: { kargoBekliyor: 1 } }), () => { throw new Error('ağ'); }, () => ({ siparis: { kargoBekliyor: 2 } })];
  const iz = izle({
    istasyonlar: [{ ad: 'tezgah', olcum: async () => veri[n++](), olaylar: kural.tezgahOlaylari }],
    olay: o => olaylar.push(o), zamanla: fn => { tur = fn; return 1; }, iptal: () => {},
  });
  await new Promise(r => setImmediate(r));
  tur(); await new Promise(r => setImmediate(r));
  assert.deepEqual(olaylar, []);
  tur(); await new Promise(r => setImmediate(r));
  assert.deepEqual(olaylar.map(o => o.sayi), [2]);
  iz.kapat();
});

test('ayar: açılır bildirim düzeyi ve sesi yalnız geçerli değerle yazılır', () => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'acilir-'));
  const d = ayarDeposu({ yol: () => path.join(dizin, 'ayar.json'), varsayilan: { acilirDuzey: 'onemli', acilirSes: true } });
  assert.equal(d.al().acilirDuzey, 'onemli');
  assert.equal(d.guncelle({ acilirDuzey: 'hepsi', acilirSes: false }).acilirDuzey, 'hepsi');
  assert.equal(d.al().acilirSes, false);
  assert.equal(d.guncelle({ acilirDuzey: 'bazen', acilirSes: 'evet' }).acilirDuzey, 'hepsi');
  assert.equal(d.al().acilirSes, false);
});

test('Yayın Merkezi olay ölçümü: kanallar ve onay kuyruğu, harcama okunmaz', async () => {
  const ym = require('../ana/istasyon-ym');
  const istenen = [];
  const fetchFn = async url => {
    istenen.push(new URL(url).pathname);
    const v = url.endsWith('/api/durum') ? { markalar: [{ id: 'm1', ad: 'Ornekapp' }], kanallar: [{ id: 'k1', marka: 'm1', tur: 'youtube', ad: 'yt', durum: 'bagli' }] }
      : { gonderiler: [{ id: 'g1', marka: 'm1', baslik: 'Reels', medya: 'gizli', hedefler: [] }] };
    return { ok: true, json: async () => v };
  };
  const v = await ym.olaySerit({ fetchFn });
  assert.deepEqual(istenen.sort(), ['/api/durum', '/api/onay-kuyrugu']);
  assert.deepEqual(v.onay, [{ id: 'g1', baslik: 'Reels', marka: 'Ornekapp' }]);
  assert.equal(v.markalar[0].kanallar[0].durum, 'bagli');
});

test('basit soru: tek soru, tek seçim, 1-4 şık; öbürleri Bridg3\'te', () => {
  const q = (o = {}) => [{ question: 'Q?', options: [{ label: 'a' }, { label: 'b' }], ...o }];
  assert.equal(kural.basitSoru(q()), true);
  assert.equal(kural.basitSoru(q({ multiSelect: true })), false);
  assert.equal(kural.basitSoru(q({ options: [] })), false);
  assert.equal(kural.basitSoru(q({ options: 'abcde'.split('').map(label => ({ label })) })), false);
  assert.equal(kural.basitSoru([...q(), ...q()]), false);
});

test('karttan cevap: yalnız açık izin kimliğine; eskimiş, cevaplanmış ya da geçersiz cevap reddedilir', () => {
  const izin = { eylem: { tur: 'izin' }, izinId: 'r1' };
  assert.deepEqual(kural.cevapDogrula(izin, { karar: 'izin' }, { acikIzinler: ['r1'] }), { tur: 'izin', karar: 'izin' });
  assert.deepEqual(kural.cevapDogrula(izin, { karar: 'red' }, { acikIzinler: ['r0', 'r1'] }), { tur: 'izin', karar: 'red' });
  assert.equal(kural.cevapDogrula(izin, { karar: 'izin' }, { acikIzinler: [] }), null, 'eskimiş kimlik (sohbette cevaplanmış / iptal)');
  assert.equal(kural.cevapDogrula(izin, { karar: 'izin' }, { acikIzinler: ['r2'] }), null, 'başka izin açık');
  assert.equal(kural.cevapDogrula(izin, { karar: 'hepsi' }, { acikIzinler: ['r1'] }), null);
  assert.equal(kural.cevapDogrula({ ...izin, sonuc: 'izin' }, { karar: 'izin' }, { acikIzinler: ['r1'] }), null, 'ikinci tık');
  assert.equal(kural.cevapDogrula({ ...izin, eylem: null }, { karar: 'izin' }, { acikIzinler: ['r1'] }), null);
  assert.equal(kural.cevapDogrula(izin, null, { acikIzinler: ['r1'] }), null);
  const soru = { eylem: { tur: 'secenek', secenekler: ['uydurma'] }, izinId: 'r2' };
  const sorular = [{ question: 'Hangi renk?', options: [{ label: 'Kırmızı' }, { label: 'Mavi' }] }];
  assert.deepEqual(kural.cevapDogrula(soru, { secenek: 1 }, { acikIzinler: ['r2'], sorular }), { tur: 'soru', cevaplar: { 'Hangi renk?': 'Mavi' } }, 'şık motorun sorusundan, kartınkinden değil');
  assert.equal(kural.cevapDogrula(soru, { secenek: 2 }, { acikIzinler: ['r2'], sorular }), null);
  assert.equal(kural.cevapDogrula(soru, { secenek: '1' }, { acikIzinler: ['r2'], sorular }), null);
  assert.equal(kural.cevapDogrula(soru, { secenek: 0 }, { acikIzinler: ['r2'], sorular: null }), null, 'motorda soru yok (eskimiş)');
  assert.equal(kural.cevapDogrula(soru, { secenek: 0 }, { acikIzinler: ['r2'], sorular: [{ ...sorular[0], multiSelect: true }] }), null);
  assert.equal(kural.cevapDogrula({ eylem: { tur: 'bridg3' }, izinId: 'r3' }, { secenek: 0 }, { acikIzinler: ['r3'], sorular }), null);
});

test('yığın: "+N"e tıklanınca bekleyenler açılır, kart azalınca kendiliğinden daralır', () => {
  const y = new kural.Yigin();
  for (const kimlik of 'abcdef') y.ekle({ kimlik });
  y.genis = true;
  assert.equal(y.gorunur.length, 6);
  assert.equal(y.fazla, 0);
  for (const kimlik of 'abc') y.kaldir(kimlik);
  assert.equal(y.gorunur.length, 3);
  assert.equal(y.genis, false);
  for (const kimlik of 'ghijklmn') y.ekle({ kimlik });
  y.genis = true;
  assert.equal(y.gorunur.length, kural.GENIS_AZAMI);
  assert.equal(y.fazla, 11 - kural.GENIS_AZAMI);
});

// Açılır pencere yöneticisi (acilir.js) sahte Electron ile: ses bayrağı arayüze ses ayarına göre gider.
function sahteKur(ayar, ek = {}) {
  const gonderilen = [], dinleyici = {}, pencereler = [];
  class Pencere {
    constructor() { pencereler.push(this); this.webContents = { send: (k, d) => gonderilen.push([k, d]), once: (_o, fn) => setImmediate(fn), on() {}, setWindowOpenHandler() {} }; }
    setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} on() {} loadURL() {} isDestroyed() { return false; } isVisible() { return false; } hide() {} showInactive() {} setBounds() {} destroy() {}
  }
  const a = require('../ana/acilir').kur({ BrowserWindow: Pencere, screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1050 } }) },
    ipcMain: { on: (k, fn) => { dinleyici[k] = fn; } }, app: {}, MAC: false, ayar, durum: () => ({ pencereOdakta: false, gorunur: [] }), ac() {},
    metin: () => ({ fazla: n => `+${n}`, kapat: 'Kapat', daralt: 'Daralt', sonuc: x => x }), cevap: async () => null, ...ek });
  return { a, gonderilen, dinleyici, gonderen: () => pencereler[0].webContents };
}
test('ses kapalıyken bildirim sesi çalmaz, açıkken çalar', async () => {
  for (const ses of [false, true]) {
    const { a, gonderilen } = sahteKur(() => ({ duzey: 'onemli', ses }));
    a.olay({ kimlik: 'x', tur: 'bitti', baslik: 'İş bitti' });
    await new Promise(r => setImmediate(r));
    const d = gonderilen.filter(([k]) => k === 'acilir-durum').map(([, d]) => d).filter(d => d.ogeler.length);
    assert.ok(d.length, 'kart gönderildi');
    assert.equal(d.some(x => x.ses), ses);
    a.kapat();
  }
});

test('kapandi kancası: kullanıcı × ile ya da tıklayarak kapatınca çağrılır; cevaplanmış kartta, başkasının göndericisinde ve kod kaynaklı kaldırmada çağrılmaz', async () => {
  const kapanan = [];
  const { a, dinleyici, gonderen } = sahteKur(() => ({ duzey: 'onemli', ses: false }), { kapandi: b => kapanan.push(b.izinId) });
  const onay = (kimlik, izinId) => ({ kimlik, tur: 'gorev-onay', baslik: 'Mac → Mac-GM: iş', eylem: { tur: 'onay' }, izinId, hedef: { bolum: 'isciler' } });
  a.olay(onay('o1', 'g1')); a.olay(onay('o2', 'g2')); a.olay(onay('o3', 'g3')); a.olay(onay('o4', 'g4'));
  await new Promise(r => setImmediate(r));
  dinleyici['acilir-kapat']({ sender: {} }, 'o1');
  assert.deepEqual(kapanan, [], 'başka pencerenin iletisi sayılmaz');
  dinleyici['acilir-kapat']({ sender: gonderen() }, 'o1');
  assert.deepEqual(kapanan, ['g1'], '× kapatır ve haber verir');
  dinleyici['acilir-tikla']({ sender: gonderen() }, 'o2');
  assert.deepEqual(kapanan, ['g1', 'g2'], 'tıklayıp Bridg3\'e gitmek de kapatmadır');
  a.kaldir('o3');
  assert.deepEqual(kapanan, ['g1', 'g2'], 'kod kaynaklı kaldırma (istek silindi) kapatma değildir');
  dinleyici['acilir-kapat']({ sender: gonderen() }, 'yok');
  assert.deepEqual(kapanan, ['g1', 'g2'], 'olmayan kart');
  await dinleyici['acilir-cevap']({ sender: gonderen() }, 'o4', { karar: 'izin' }); // cevaplandı: kart sonucu gösterip kendi kapanır
  dinleyici['acilir-kapat']({ sender: gonderen() }, 'o4');
  assert.deepEqual(kapanan, ['g1', 'g2'], 'cevaplanmış kartı kapatmak erteleme doğurmaz');
  a.kapat();
});

// Uçtan uca (acilir-bagla.js + acilir.js + gerçek cevapDogrula): karttaki "İzin ver" sohbetin izin yoluna ulaşır.
// Hata (21 Kas): acilir.js kartı 'bekliyor' işaretleyip öyle doğrulatıyordu; cevapDogrula sonuçlu kartı reddettiği için
// karttan verilen her izin "Geçerli değil" oluyor, oturumdaki izin kutusu beklemede kalıyordu.
test('karttan İzin ver / Reddet / şık: sohbetin izin ve soru yoluna gider, kart sonucu gösterir', async () => {
  const gonderilen = [], dinleyici = {}, pencereler = [];
  class Pencere {
    constructor() { pencereler.push(this); this.webContents = { send: (k, d) => gonderilen.push([k, d]), once: (_o, fn) => setImmediate(fn), on() {}, setWindowOpenHandler() {} }; }
    setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} on() {} loadURL() {} isDestroyed() { return false; } isVisible() { return false; } hide() {} showInactive() {} setBounds() {} destroy() {}
  }
  const acik = { s1: ['r1', 'r2', 'r3'] };
  const sorular = [{ question: 'Hangi renk?', options: [{ label: 'Kırmızı' }, { label: 'Mavi' }] }];
  const verilen = [];
  const bag = require('../ana/acilir-bagla').bagla({
    electron: { BrowserWindow: Pencere, screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1050 } }), getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => null },
      ipcMain: { on: (k, fn) => { dinleyici[k] = fn; }, handle() {} }, app: {} },
    MAC: false, t: (k, p) => (typeof k === 'string' ? k : JSON.stringify(k)) + (p ? JSON.stringify(p) : ''),
    ayar: () => ({ acilirDuzey: 'onemli', acilirSes: false }), pencere: () => null, ac() {}, hesapBilgisi: () => null, izle: false,
    yanit: {
      durum: (anahtar, id) => (acik[anahtar] ? { acikIzinler: acik[anahtar].slice(), sorular: id === 'r3' ? sorular : null } : null),
      izin: (anahtar, id, karar) => { verilen.push(['izin', anahtar, id, karar]); acik[anahtar] = acik[anahtar].filter(x => x !== id); bag.izinCevaplandi(anahtar, id); return true; },
      soru: (anahtar, id, cevaplar) => { verilen.push(['soru', anahtar, id, cevaplar]); acik[anahtar] = acik[anahtar].filter(x => x !== id); bag.izinCevaplandi(anahtar, id); return true; },
    },
  });
  const s = { baslik: 'Deneme' };
  bag.sohbetOlayi('s1', s, { tur: 'izin', id: 'r1', ozet: 'Bash: ls' });
  bag.sohbetOlayi('s1', s, { tur: 'izin', id: 'r2', ozet: 'Bash: rm x' });
  bag.sohbetOlayi('s1', s, { tur: 'izin', id: 'r3', sorular });
  await new Promise(r => setImmediate(r));
  const gonderen = { sender: pencereler[0].webContents };
  await dinleyici['acilir-cevap'](gonderen, 'izin:s1:r1', { karar: 'izin' });
  await dinleyici['acilir-cevap'](gonderen, 'izin:s1:r2', { karar: 'red' });
  await dinleyici['acilir-cevap'](gonderen, 'izin:s1:r3', { secenek: 1 });
  assert.deepEqual(verilen, [['izin', 's1', 'r1', 'izin'], ['izin', 's1', 'r2', 'red'], ['soru', 's1', 'r3', { 'Hangi renk?': 'Mavi' }]]);
  const kart = k => bag.acilir.yigin.bul(k);
  assert.equal(kart('izin:s1:r1').sonuc, 'izin');
  assert.equal(kart('izin:s1:r2').sonuc, 'red');
  assert.equal(kart('izin:s1:r3').sonuc, 'cevap');
  // İkinci tık ve eskimiş kimlik sohbete gitmez.
  await dinleyici['acilir-cevap'](gonderen, 'izin:s1:r1', { karar: 'izin' });
  bag.sohbetOlayi('s1', s, { tur: 'izin', id: 'r9', ozet: 'Bash: eski' }); // sohbette artık açık değil
  await dinleyici['acilir-cevap'](gonderen, 'izin:s1:r9', { karar: 'izin' });
  assert.equal(verilen.length, 3);
  assert.equal(kart('izin:s1:r9').sonuc, 'gecersiz');
  bag.kapat();
});
