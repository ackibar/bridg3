// Üst katmanın içeriği (ana/katman-sohbet.js): bağlam satırı, pano / ekran ekleri, hızlı eylemler, hesap seçimi, oturum geçmişi, izin kartı.
// Bağımlılıklar sahte; Electron kullanılmaz. Kip, konum, kısayol, bağlam ve eylem kuralları: katman.test.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const katmanSohbet = require('../ana/katman-sohbet');
const { t } = require('../ana/dil');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'katman-'));

function sahte(ayar = {}, ek = {}) {
  const dizin = gecici();
  const gonderilen = [], izinli = [], acilan = [], gorevler = [];
  let pano = { metin: '', resim: null };
  const b = {
    t, platform: 'darwin', tmpDizin: path.join(dizin, 'tmp'), oturumYolu: path.join(dizin, 'oturum.json'),
    ayarAl: () => ayar, ayarYaz: yama => Object.assign(ayar, yama), hesaplar: () => [{ no: 1 }, { no: 2 }],
    sohbet: { ac: o => { acilan.push(o); return { anahtar: 's1' }; }, gonder: (a, m, y) => gonderilen.push({ a, m, y }), izin() {}, durdur() {}, kapat() {} },
    ekIzni: y => izinli.push(y), ac: h => acilan.push(h), gorevAc: o => gorevler.push(o),
    clipboard: { readText: () => pano.metin, readImage: () => pano.resim || { isEmpty: () => true } },
    calistir: async () => ({ stdout: 'Safari\tHaber\n' }), screen: { getPrimaryDisplay: () => ({ id: 1, size: { width: 10, height: 10 } }), getDisplayMatching: () => ({ id: 1, size: { width: 10, height: 10 } }) },
    desktopCapturer: { getSources: async () => [] }, ekranIzni: () => 'granted', pencere: () => null, yayinla() {}, ...ek,
  };
  return { b, k: katmanSohbet.kur(b), gonderilen, izinli, acilan, gorevler, panoKoy: p => { pano = p; } };
}

test('katman sohbeti: bağlam kapalıyken mesaj yalnız yazılan metindir; açılınca bağlam satırı eklenir', async () => {
  const s = sahte({ katmanBaglam: false });
  await s.k.baglamYenile();
  await s.k.gonder('merhaba');
  assert.equal(s.gonderilen[0].m, 'merhaba');
  s.b.ayarAl().katmanBaglam = true;
  await s.k.gonder('tekrar');
  assert.equal(s.gonderilen[1].m, '[Bağlam: Safari — Haber]\n\ntekrar');
  assert.equal(s.k.durum().mesajlar.at(-1).metin, 'tekrar', 'sohbette yalnız yazılan görünür');
  assert.equal(s.acilan[0].hesap, 1);
});

test('katman: bağlam satırı panelde görünür (başlıklı, izinsiz, okunamadı)', async () => {
  const s = sahte();
  await s.k.baglamYenile();
  assert.equal(s.k.durum().baglam.satir, 'Safari — Haber');
  const i = sahte({}, { calistir: async () => ({ stdout: 'Finder\t!izin\n' }) });
  await i.k.baglamYenile();
  const bd = i.k.durum().baglam;
  assert.equal(bd.izin, false);
  assert.ok(bd.satir.includes('Finder') && bd.satir.includes('izni yok') && bd.ipucu.includes('Erişilebilirlik'));
  const o = sahte({}, { calistir: async () => { throw new Error('x'); } });
  await o.k.baglamYenile();
  assert.equal(o.k.durum().baglam.satir, 'Öndeki uygulama okunamadı');
});

test('pano yalnız "Panodakini ekle" ile okunur; boşsa uyarı; metin eke dönüşüp mesaja girer', async () => {
  const s = sahte({ katmanBaglam: false });
  assert.equal(s.k.taslak().length, 0, 'kendiliğinden okunmaz');
  await s.k.pano();
  assert.equal(s.k.taslak().length, 0);
  assert.equal(s.k.durum().uyari, 'Pano boş.');
  s.panoKoy({ metin: 'kopyalanan', resim: null });
  assert.deepEqual(await s.k.pano(), { eklendi: true });
  assert.equal(s.k.durum().ogeler[0].onizleme, 'kopyalanan');
  await s.k.gonder('bunu oku');
  assert.equal(s.gonderilen[0].m, 'bunu oku\n\nPano:\n"""\nkopyalanan\n"""');
  assert.equal(s.k.durum().ogeler.length, 0, 'gönderince ekler temizlenir');
});

test('pano görseli dosyaya yazılır, izin kümesine girer ve ek olarak gider', async () => {
  const png = Buffer.from('PNGDATA');
  const s = sahte({}, {});
  s.panoKoy({ metin: '', resim: { isEmpty: () => false, toPNG: () => png } });
  await s.k.pano();
  await s.k.gonder('bak');
  const y = s.gonderilen[0].y;
  assert.equal(y.length, 1);
  assert.deepEqual(s.izinli, y, 'izin kümesine verildi');
  assert.deepEqual(fs.readFileSync(y[0]), png);
  s.k.kapat();
  assert.equal(fs.existsSync(y[0]), false, 'kapanırken silinir');
});

test('ekran görüntüsü: izin yoksa anlaşılır ipucu; varsa katman hariç görüntü ek olur', async () => {
  const izinsiz = sahte({}, { ekranIzni: () => 'denied' });
  assert.deepEqual(await izinsiz.k.ekran(), { hata: 'izin' });
  assert.ok(izinsiz.k.durum().uyari.includes('Ekran Kaydı'));
  const bos = sahte();
  assert.deepEqual(await bos.k.ekran(), { hata: 'izin' }, 'kaynak gelmezse de ipucu');
  const opaklik = [];
  const pencere = { setOpacity: v => opaklik.push(v), getBounds: () => ({}) };
  const ok = sahte({}, { pencere: () => pencere, desktopCapturer: { getSources: async () => [{ display_id: '1', thumbnail: { isEmpty: () => false, toPNG: () => Buffer.from('EKRAN') } }] } });
  assert.deepEqual(await ok.k.ekran(), { eklendi: true });
  assert.deepEqual(opaklik, [0, 1], 'görüntü alınırken katman saydam, sonra geri');
  assert.equal(ok.k.durum().ogeler[0].ad, 'Ekran görüntüsü');
  assert.equal(ok.izinli.length, 1);
});

test('hızlı eylem: tıklanınca panoyu okur, istemi kurar ve sohbete gönderir; pano boşsa göndermez', async () => {
  const s = sahte({ katmanBaglam: true });
  await s.k.baglamYenile();
  assert.deepEqual(await s.k.eylem('ozetle'), { eksik: true });
  assert.equal(s.gonderilen.length, 0);
  assert.equal(s.k.durum().uyari, 'Önce panoya kopyalayın ya da ekranı ekleyin.');
  s.panoKoy({ metin: 'şu metin', resim: null });
  await s.k.eylem('ozetle');
  const m = s.gonderilen[0].m;
  assert.ok(m.startsWith('[Bağlam: Safari — Haber]\n\nAşağıdaki içeriği kısaca özetle'));
  assert.ok(m.includes('"""\nşu metin\n"""'));
  assert.equal(s.k.durum().mesajlar.at(-1).metin, 'Bunu özetle', 'sohbette eylemin adı görünür');
  assert.deepEqual(await s.k.eylem('yok'), { hata: 'yok' });
});

test('"Görev olarak işçiye gönder" katman sohbetine gitmez; ana penceredeki görev akışını taslakla açar', async () => {
  const s = sahte({ katmanBaglam: true });
  await s.k.baglamYenile();
  const r = await s.k.eylem('gorev');
  assert.deepEqual(r, { gorev: true });
  assert.equal(s.gonderilen.length, 0);
  assert.equal(s.gorevler.length, 1);
  assert.ok(s.gorevler[0].metin.startsWith('[Bağlam: Safari — Haber]'));
  assert.ok(s.k.durum().uyari.includes('Görev taslağı'));
});

test('hesap seçimi: değişince yeni sohbet; sohbet seçili hesapla açılır; "Bridg3\'te aç" aynı sohbeti verir', async () => {
  const ayar = {};
  const s = sahte(ayar);
  assert.equal(s.k.durum().hesaplar.length, 2);
  assert.equal(s.k.durum().hesaplar[1].ad, 'Hesap 2');
  s.k.hesap(2);
  assert.equal(ayar.hesap, 2);
  await s.k.gonder('ilk');
  assert.equal(s.acilan[0].hesap, 2);
  s.k.bridg3teAc();
  assert.deepEqual(s.acilan.at(-1), { bolum: 'sohbet', anahtar: 's1', istem: 'ilk' });
  s.k.hesap(1);
  assert.equal(s.k.durum().mesajlar.length, 0, 'hesap değişince yeni sohbet');
});

test('katman kendi oturum geçmişini tutar: olaylar dökümü günceller, yeniden açılışta sürdürülür', async () => {
  const s = sahte();
  await s.k.gonder('selam');
  s.k.sohbetOlayi('s1', { tur: 'basladi', oturum: 'oturum-9' });
  s.k.sohbetOlayi('s1', { tur: 'metin', metin: 'Merhaba' });
  s.k.sohbetOlayi('baska', { tur: 'metin', metin: 'karışmaz' });
  assert.deepEqual(s.k.durum().mesajlar.map(m => m.metin), ['selam', 'Merhaba']);
  await new Promise(r => setTimeout(r, 400));
  const yeni = katmanSohbet.kur({ ...s.b });
  assert.deepEqual(yeni.durum().mesajlar.map(m => m.metin), ['selam', 'Merhaba']);
  await yeni.gonder('devam');
  assert.equal(s.acilan.at(-1).oturum, 'oturum-9', 'aynı Claude oturumu sürdürülür');
  s.k.kapat(); yeni.kapat();
});

test('izin kartı: katman sohbetindeki izin isteği panelden cevaplanır', async () => {
  const s = sahte();
  const kararlar = [];
  s.b.sohbet.izin = (a, id, k) => kararlar.push([a, id, k]);
  await s.k.gonder('x');
  s.k.sohbetOlayi('s1', { tur: 'izin', id: 'i7', ozet: 'Bash ls' });
  assert.equal(s.k.durum().izinler[0].metin, 'İzin isteniyor: Bash ls');
  s.k.izin('i7', 'izin');
  assert.deepEqual(kararlar, [['s1', 'i7', 'izin']]);
  assert.equal(s.k.durum().izinler.length, 0);
  assert.deepEqual(s.k.izin('yok', 'izin'), { hata: 'yok' });
});

test('kanca engeli görünür ve bekleyen kullanıcı metni seçimle yeniden gönderilir', async () => {
  const s = sahte();
  await s.k.gonder('ilk mesaj');
  s.k.sohbetOlayi('s1', { tur: 'kanca-blok', neden: 'önbellek soğuk' });
  assert.match(s.k.durum().mesajlar.at(-1).metin, /önbellek soğuk/);
  assert.match(s.k.durum().bekleyen.metni, /önbellek soğuk/);
  s.k.bekleyenEylem('yolla');
  assert.equal(s.gonderilen.length, 2);
  assert.equal(s.gonderilen.at(-1).m, 'ilk mesaj');
});

test('soğuk önbellekte bile kullanıcının mesajı bekletilmeden aynen gider (tasarruf kuralı)', async () => {
  const s = sahte({ katmanOnbellekEsik: 10000 }, { onbellekKaydi: () => ({ token: 400000, sonZaman: Date.now() - 60 * 60000 }) });
  await s.k.gonder('önceki mesaj');
  s.k.sohbetOlayi('s1', { tur: 'basladi', oturum: 'soğuk-oturum' });
  s.k.sohbetOlayi('s1', { tur: 'bitti' });
  await s.k.gonder('taslak metin');
  assert.equal(s.gonderilen.length, 2);
  assert.equal(s.gonderilen[1].m, 'taslak metin');
  assert.ok(!s.gonderilen.some(g => g.m === '/compact'));
  assert.notEqual(s.k.durum().bekleyen?.tur, 'uyari');
});

test('katman: öndeki uygulamanın profili başlıkta ve hızlı eylemlerde görünür; eşleşme yoksa genel liste', async () => {
  const s = sahte({ katmanBaglam: true });
  await s.k.baglamYenile();
  assert.equal(s.k.durum().profil, 'Safari');
  assert.deepEqual(s.k.durum().eylemler.map(e => e.id), ['tarayici_ozetle', 'tarayici_cevir', 'tarayici_gorev']);
  s.panoKoy({ metin: 'sayfa metni', resim: null });
  await s.k.eylem('tarayici_ozetle');
  assert.equal(s.k.durum().mesajlar.at(-1).metin, 'Sayfayı özetle');
  assert.ok(s.gonderilen[0].m.includes('sayfa metni'));

  const genel = sahte({}, { calistir: async () => ({ stdout: 'Notes\tNotlar\n' }) });
  await genel.k.baglamYenile();
  assert.equal(genel.k.durum().profil, null);
  assert.deepEqual(genel.k.durum().eylemler.map(e => e.id), ['ozetle', 'cevir', 'ne_yapmali', 'gorev']);
});
