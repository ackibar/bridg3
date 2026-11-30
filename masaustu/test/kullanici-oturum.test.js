// Kullanıcı oturumları (kullanıcı kararı 25 Eki): sohbet listesinde yalnız kullanıcının açtığı oturumlar; kendiliğinden aktarma
// yok (devir zinciri kullanıcı oturumunu gizlemez, ad taşımaz); ad donar, yalnız elle değişir. Sağ tıkta Özetle ve sil / Sil.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const oturumlar = require('../ana/oturumlar');
const ko = require('../ana/kullanici-oturum');
const uzakOturum = require('../ana/uzak-oturum');
const oturumDizini = require('../ana/oturum-dizini');
const { arsivBagla } = require('../ana/oturum-arsiv-bagla');

const gecici = ad => fs.mkdtempSync(path.join(os.tmpdir(), `ko-${ad}-`));
const satir = o => JSON.stringify(o);
// Claude dökümü: ilk kullanıcı satırı (entrypoint, isSidechain, timestamp, cwd) ve bir yanıt.
function dokum(kok, id, ilk, { giris = 'cli', yan = false, zaman = '2026-10-20T10:00:00Z', cwd = '/Users/kullanici/proje', mtime } = {}) {
  const d = path.join(kok, '-Users-kullanici-proje');
  fs.mkdirSync(d, { recursive: true });
  const f = path.join(d, `${id}.jsonl`);
  fs.writeFileSync(f, [
    satir({ type: 'user', cwd, entrypoint: giris, isSidechain: yan, timestamp: zaman, message: { role: 'user', content: ilk } }),
    satir({ type: 'assistant', cwd, timestamp: zaman, message: { role: 'assistant', content: [{ type: 'text', text: 'Tamam.' }] } }),
  ].join('\n') + '\n');
  if (mtime) fs.utimesSync(f, mtime / 1000, mtime / 1000);
  return f;
}

test('ozetCikar: entrypoint, ilk zaman, alt ajan ve işçi istemi işaretleri', () => {
  const oz = oturumlar.ozetCikar(satir({ type: 'user', cwd: '/x', entrypoint: 'sdk-cli', timestamp: '2026-10-20T10:00:00Z', message: { role: 'user', content: 'Bu bir git worktree\'si; işi yap' } }));
  assert.equal(oz.giris, 'sdk-cli');
  assert.equal(oz.ilkZaman, Date.parse('2026-10-20T10:00:00Z'));
  assert.equal(oz.isciMetni, true);
  assert.equal(oz.yanZincir, undefined);
  const yan = oturumlar.ozetCikar(satir({ type: 'user', cwd: '/x', entrypoint: 'sdk-cli', isSidechain: true, message: { role: 'user', content: 'Dosyaları tara' } }));
  assert.equal(yan.yanZincir, true);
});

test('liste: işçi, görev, alt ajan, betik ve kaydedilmemiş yeni sdk oturumu yok; kullanıcı oturumları var', () => {
  const kok = gecici('liste'), dizin = gecici('kayit');
  const once = '2026-10-20T10:00:00Z', sonra = '2026-10-26T10:00:00Z';
  dokum(kok, 'elle-cli', 'Uçbirimden açtığım sohbet', { giris: 'cli', zaman: sonra });
  dokum(kok, 'eski-sdk', 'Bridg3 ile eskiden açtığım sohbet', { giris: 'sdk-cli', zaman: once });
  dokum(kok, 'yeni-kayitli', 'Bridg3 ile bugün açtığım sohbet', { giris: 'sdk-cli', zaman: sonra });
  dokum(kok, 'yeni-kayitsiz', 'Kendiliğinden açılan yardımcı çağrı', { giris: 'sdk-cli', zaman: sonra });
  dokum(kok, 'gorev-1', '[Cihaz Köprüsü] Mac görev #12\nBaşlık: Rapor yaz', { giris: 'sdk-cli', zaman: once });
  dokum(kok, 'alt-ajan', 'Dosyaları tara', { giris: 'sdk-cli', yan: true, zaman: once });
  dokum(kok, 'isci-1', 'ÇALIŞMA KLASÖRÜ: ~/x\nŞunu düzelt', { giris: 'sdk-cli', zaman: once });
  dokum(kok, 'betik-1', 'Sadece OK yaz.', { giris: 'sdk-cli', zaman: once, cwd: '/private/tmp/deneme' });
  dokum(kok, 'wt-1', 'Liste işini yap', { giris: 'sdk-cli', zaman: once, cwd: '/Users/kullanici/cihaz-koprusu-wt/is' });
  let an = Date.parse('2026-10-25T00:00:00Z');
  const k = ko.kur(dizin, { saat: () => an++ });
  k.ekle('yeni-kayitli', 'masaustu');
  const kabul = o => k.kullaniciMi(o, null);
  const l = oturumlar.listele({ dizin: kok, kabul, devamGizle: false });
  const idler = l.map(o => o.id).sort();
  assert.deepEqual(idler, ['eski-sdk', 'elle-cli', 'yeni-kayitli'].sort());
  // Sabitlenen (düzende) işçi oturumu kullanıcının sayılır.
  assert.equal(k.kullaniciMi({ id: 'gorev-1', gorev: true }, { sabitler: ['gorev-1'] }), true);
  // Kayıt yokken (ilk açılış) iş işareti olmayan her eski oturum görünür.
  assert.equal(ko.kullaniciMi({ id: 'x', giris: 'sdk-cli', ilkZaman: 5 }), true);
  assert.equal(ko.kullaniciMi({ id: 'y', giris: 'sdk-cli', ilkZaman: 5, kaynak: 'havuz' }), false);
});

test('liste: devir zinciri kullanıcı oturumunu gizlemez; kayıttan sonra kaydedilmemiş devam oturumu listeye girmez', () => {
  const kok = gecici('devir'), dizin = gecici('kayit');
  const not = eski => `---\noturum: ${eski}\ncwd: /Users/kullanici\ntarih: 2026-10-24\ndurum: acik\n---\nKaldığın yerden sür`;
  dokum(kok, 'ana-1', 'Asıl sohbetim', { giris: 'sdk-cli', zaman: '2026-10-20T10:00:00Z' });
  dokum(kok, 'devam-1', not('ana-1'), { giris: 'sdk-cli', zaman: '2026-10-21T10:00:00Z' });
  dokum(kok, 'devam-2', not('devam-1'), { giris: 'sdk-cli', zaman: '2026-10-27T10:00:00Z' });
  const k = ko.kur(dizin, { saat: () => Date.parse('2026-10-25T00:00:00Z') });
  k.ekle('baska', 'masaustu'); // kayıt başladı
  const l = oturumlar.listele({ dizin: kok, kabul: o => k.kullaniciMi(o), devamGizle: false });
  assert.deepEqual(l.map(o => o.id).sort(), ['ana-1', 'devam-1'], 'eski zincirin iki halkası da görünür; kendiliğinden açılan yeni devam yok');
});

test('listeZenginlestir: elle Devret bölümü, son bölüm listede yoksa görünür kalır; ad ezilmez, bolumOnceki eklenir', () => {
  const ayar = gecici('arsiv');
  fs.writeFileSync(path.join(ayar, 'sohbet-bolumler.json'), JSON.stringify({ k1: { baslik: 'Sohbetin eski adı', cwd: '/x', bolumler: [{ id: 'b1' }, { id: 'b2' }] } }));
  const a = arsivBagla({ veri: { AYAR_DIZINI: ayar }, sohbetler: new Map(), cliKayit: () => null, kokler: () => [], ayar: () => ({}), devirDizini: gecici('not') });
  let l = a.listeZenginlestir([{ id: 'b1', baslik: 'Birinci', guncel: 1 }], {});
  assert.deepEqual(l.map(o => o.id), ['b1'], 'son bölüm yok: eski bölüm gizlenmez');
  l = a.listeZenginlestir([{ id: 'b1', baslik: 'Birinci', guncel: 1 }, { id: 'b2', baslik: 'İkinci', guncel: 2 }], {});
  assert.deepEqual(l.map(o => o.id), ['b2']);
  assert.equal(l[0].baslik, 'İkinci', 'sohbet bölümü başlığı canlı adı ezmez');
  assert.deepEqual(l[0].bolumOnceki, ['b1']);
});

test('listeZenginlestir: arşivlenmiş oturum listeye satır olarak eklenmez', () => {
  const ayar = gecici('arsiv');
  fs.writeFileSync(path.join(ayar, 'oturum-arsiv.json'), JSON.stringify({ kayitlar: { eski: { durum: 'arsiv', baslik: 'Eski', guncel: 5 } }, son: 0 }));
  const a = arsivBagla({ veri: { AYAR_DIZINI: ayar }, sohbetler: new Map(), cliKayit: () => null, kokler: () => [], ayar: () => ({}), devirDizini: gecici('not') });
  assert.equal(a.arsiv.satirlar().length, 1, 'kayıt arşivde duruyor');
  assert.deepEqual(a.listeZenginlestir([{ id: 'c1', baslik: 'Canlı', guncel: 1 }], {}).map(o => o.id), ['c1']);
});

test('ad donar: yeni model başlığı, dizin yeniden üretimi ve sunucu başlığı adı değiştirmez; elle ad değiştirir', () => {
  const dizin = gecici('ad');
  const k = ko.kur(dizin);
  k.ekle('s1');
  let l = k.uygula([{ id: 's1', baslik: 'İlk model başlığı', baslikTur: 'model' }]);
  assert.equal(l[0].baslik, 'İlk model başlığı');
  l = k.uygula([{ id: 's1', baslik: 'Yeni model başlığı', baslikTur: 'model' }]);
  assert.equal(l[0].baslik, 'İlk model başlığı', 'model başlığı değişse de ad aynı');
  // Sunucudaki başlık yerel satırın adına yazılmaz.
  const b = uzakOturum.oturumListesiBirlestir([{ id: 's1', baslik: 'Yerel', guncel: 1 }], [{ id: 's1', baslik: 'Sunucu adı', baslik_tur: 'ozel' }]);
  assert.equal(b[0].baslik, 'Yerel');
  // Süzülmüş yerel oturum sunucudan uzak satır olarak geri gelmez.
  const c = uzakOturum.oturumListesiBirlestir([], [{ id: 'isci-yerel', baslik: 'İşçi' }], { yerelKimlikler: new Set(['isci-yerel']) });
  assert.equal(c.length, 0);
  // Elle ad (custom-title → ozel) kazanır ve kayda geçer; sonra model başlığı onu ezmez.
  l = k.uygula([{ id: 's1', baslik: 'Benim adım', ozel: true }]);
  assert.equal(l[0].baslik, 'Benim adım');
  l = k.uygula([{ id: 's1', baslik: 'Başka model başlığı', baslikTur: 'model' }]);
  assert.equal(l[0].baslik, 'Benim adım');
  // adElle (yeniden adlandır IPC) ve boş ad (varsayılana dönüş) donmuş adı siler.
  k.adElle('s1', 'Elle verdiğim ad');
  assert.equal(k.uygula([{ id: 's1', baslik: 'x', baslikTur: 'model' }])[0].baslik, 'Elle verdiğim ad');
  k.adElle('s1', '');
  assert.equal(k.uygula([{ id: 's1', baslik: 'Taze model başlığı', baslikTur: 'model' }])[0].baslik, 'Taze model başlığı');
  // Dizin kaydı: ilk başlık korunur, özet yenilenir.
  const d = gecici('dizin');
  oturumDizini.kaydet(d, 's1', { baslik: 'İlk', ozet: 'a', kelimeler: [] });
  oturumDizini.kaydet(d, 's1', { baslik: 'İkinci', ozet: 'b', kelimeler: [] });
  assert.equal(oturumDizini.oku(d).s1.baslik, 'İlk');
  assert.equal(oturumDizini.oku(d).s1.ozet, 'b');
});

test('ad devri: elle Devret bölümü kendi kaydı yoksa sohbetin donmuş adını alır', () => {
  const k = ko.kur(gecici('bolum'));
  k.ekle('b1'); k.ekle('b2');
  k.uygula([{ id: 'b1', baslik: 'Sohbet adı', baslikTur: 'model' }]);
  const l = k.uygula([{ id: 'b2', baslik: 'Devir notu başlığı', baslikTur: 'model', bolumOnceki: ['b1'] }]);
  assert.equal(l[0].baslik, 'Sohbet adı');
});

// --- Sağ tık silme: Özetle ve sil / Sil (oturum-arsiv-bagla.js oturum-sil) ---
function silKurulum({ sabit = false, acikId = null } = {}) {
  const ayar = gecici('sil'), kok = gecici('proj');
  const eski = Date.now() - 3 * 86400000;
  const dosya = dokum(kok, 'sil-1', 'Silinecek sohbet', { mtime: eski });
  // Not kalite kapısı anlamlı olsun: üç kullanıcı mesajı (boş oturum notsuz silinir, oturum-not.js degerlilik).
  fs.appendFileSync(dosya, ['İkinci mesaj', 'Üçüncü mesaj'].map(m => satir({ type: 'user', cwd: '/Users/kullanici/proje', message: { role: 'user', content: m } })).join('\n') + '\n');
  fs.utimesSync(dosya, eski / 1000, eski / 1000);
  const sorular = [];
  const sohbetler = new Map(acikId ? [['s1', { o: { kimlik: acikId } }]] : []);
  const a = arsivBagla({
    veri: { AYAR_DIZINI: ayar, ayarOku: () => ({}) }, sohbetler, cliKayit: () => null, kokler: () => [kok], ayar: () => ({}), devirDizini: gecici('not'),
    onayla: async k => { sorular.push(k); return { onay: true }; },
    uret: async () => ({ zayif: true, nedenler: ['kisa'] }),
  });
  const h = {};
  a.ipcKur((ad, f) => { h[ad] = f; }, { sabitMi: () => sabit });
  return { h, dosya, sorular };
}

test('oturum-sil: "Sil" notsuz siler, seçim menüden gelir ve onayda yeniden sorulmaz', async () => {
  const { h, dosya, sorular } = silKurulum();
  const r = await h['oturum-sil']('sil-1', { notUret: false });
  assert.equal(r.durum, 'silindi');
  assert.equal(fs.existsSync(dosya), false);
  assert.equal(sorular.length, 1);
  assert.equal(sorular[0].notUret, false);
  assert.equal(sorular[0].sabit, false);
});

test('oturum-sil: "Özetle ve sil" önce not ister; not yazılamazsa oturum silinmez', async () => {
  const { h, dosya, sorular } = silKurulum({ sabit: true });
  const r = await h['oturum-sil']('sil-1', { notUret: true });
  assert.equal(r.durum, 'zayif', 'not kalite kapısından geçmedi');
  assert.equal(fs.existsSync(dosya), true);
  assert.equal(sorular[0].notUret, true);
  assert.equal(sorular[0].sabit, true, 'onay metni sabitli oturumu söyler');
});

test('oturum-sil: çalışan oturum silinemez, onay sorulmaz', async () => {
  const { h, dosya, sorular } = silKurulum({ acikId: 'sil-1' });
  const r = await h['oturum-sil']('sil-1', { notUret: false });
  assert.equal(r.durum, 'acik');
  assert.equal(sorular.length, 0);
  assert.equal(fs.existsSync(dosya), true);
});
