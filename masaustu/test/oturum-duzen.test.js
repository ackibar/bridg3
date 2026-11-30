const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const od = require('../ana/oturum-duzen');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'od-'));
const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'oturum-listesi-duzen.js')).href);
const A = 'aaaaaaaa-1111-2222-3333-444444444444', B = 'bbbbbbbb-1111-2222-3333-444444444444', C = 'cccccccc-1111-2222-3333-444444444444';

test('oturum-duzen: dosya yoksa varsayılan; etiket, sabit, katlama, gruplama ve ad yazılır', () => {
  const d = gecici();
  assert.deepEqual(od.oku(d), { gruplama: 'tarih', etiketler: {}, sabitler: [], katli: [], etiketAdlari: {}, gruplar: [], oturumGrubu: {}, isciGoster: false, gorunur: [] });
  od.degistir(d, { tur: 'etiket', oturum: A, renk: 'mavi', acik: true });
  let v = od.degistir(d, { tur: 'etiket', oturum: A, renk: 'kirmizi', acik: true });
  assert.deepEqual(v.etiketler[A], ['kirmizi', 'mavi'], 'birden çok etiket, renk sırasıyla');
  v = od.degistir(d, { tur: 'etiket', oturum: A, renk: 'kirmizi', acik: false });
  assert.deepEqual(v.etiketler[A], ['mavi']);
  od.degistir(d, { tur: 'sabitle', oturum: A, acik: true });
  od.degistir(d, { tur: 'sabitle', oturum: B, acik: true });
  v = od.degistir(d, { tur: 'sabit-sira', sira: [B, A, C] });
  assert.deepEqual(v.sabitler, [B, A], 'sıraya sabit olmayan girmez');
  v = od.degistir(d, { tur: 'sabitle', oturum: B, acik: false });
  assert.deepEqual(v.sabitler, [A]);
  od.degistir(d, { tur: 'katla', grup: 'tarih:dun', katli: true });
  od.degistir(d, { tur: 'gruplama', deger: 'proje' });
  od.degistir(d, { tur: 'etiket-adi', renk: 'mavi', ad: '  Müşteri  ' });
  v = od.oku(d);
  assert.deepEqual(v.katli, ['tarih:dun']);
  assert.equal(v.gruplama, 'proje');
  assert.equal(v.etiketAdlari.mavi, 'Müşteri');
  v = od.degistir(d, { tur: 'etiket-adi', renk: 'mavi', ad: '' });
  assert.equal(v.etiketAdlari.mavi, undefined, 'boş ad varsayılana döner');
  v = od.degistir(d, { tur: 'etiket-temizle', oturum: A });
  assert.equal(v.etiketler[A], undefined);
  // Düz JSON (eşlemeye uygun): yol ya da makine bilgisi yok.
  const ham = JSON.parse(fs.readFileSync(path.join(d, 'oturum-duzen.json'), 'utf8'));
  assert.equal(ham.surum, 1);
  assert.deepEqual(Object.keys(ham.kullanicilar), ['yerel']);
});

test('oturum-duzen: geçersiz girdi reddedilir, bozuk dosya varsayılana döner, eski çok kullanıcı kaydı okunur ve silinmez', () => {
  const d = gecici();
  assert.throws(() => od.degistir(d, { tur: 'etiket', oturum: '../x', renk: 'mavi', acik: true }));
  assert.throws(() => od.degistir(d, { tur: 'etiket', oturum: A, renk: 'pembe', acik: true }));
  assert.throws(() => od.degistir(d, { tur: 'gruplama', deger: 'boyut' }));
  assert.throws(() => od.degistir(d, { tur: 'bilinmeyen' }));
  fs.writeFileSync(path.join(d, 'oturum-duzen.json'), '{bozuk');
  assert.equal(od.oku(d).gruplama, 'tarih');
  // Eski çok kullanıcılı dosya: yalnız 'yerel' kaydı okunur; öbür kayıt yok sayılır ama yazarken silinmez.
  fs.writeFileSync(path.join(d, 'oturum-duzen.json'), JSON.stringify({ surum: 1, kullanicilar: { yerel: { sabitler: [A] }, ayse: { sabitler: [A, A.replace(/.$/, 'z')] } } }));
  assert.deepEqual(od.oku(d).sabitler, [A]);
  od.degistir(d, { tur: 'gruplama', deger: 'proje' });
  const ham = JSON.parse(fs.readFileSync(path.join(d, 'oturum-duzen.json'), 'utf8'));
  assert.equal(ham.kullanicilar.yerel.gruplama, 'proje');
  assert.equal(ham.kullanicilar.ayse.sabitler.length, 2, 'eski kayıt silinmedi');
  // Bilinmeyen renk ve geçersiz kimlik okurken atılır.
  fs.writeFileSync(path.join(d, 'oturum-duzen.json'), JSON.stringify({ kullanicilar: { yerel: { etiketler: { [A]: ['mavi', 'pembe'], 'x/y': ['mavi'] }, gruplama: 'x' } } }));
  assert.deepEqual(od.oku(d), { gruplama: 'tarih', etiketler: { [A]: ['mavi'] }, sabitler: [], katli: [], etiketAdlari: {}, gruplar: [], oturumGrubu: {}, isciGoster: false, gorunur: [] });
});

test('isciMi: kaynak işareti ve eski oturumların yedek tanıması', async () => {
  const { isciMi } = await yukle();
  for (const kaynak of ['havuz', 'rutin', 'isci', 'gorev']) assert.equal(isciMi({}, A, false, { kaynak }), true);
  assert.equal(isciMi({}, A, true, { kaynak: 'devir' }), false, 'elle devredilen iş Benim listesinde');
  assert.equal(isciMi({}, A, true, { kaynak: 'havuz' }), true, 'havuz işi İşçiler listesinde kalır');
  assert.equal(isciMi({}, A, false, { kaynak: 'ana' }), false);
  assert.equal(isciMi({}, A, false, { cwd: '/Users/kullanici/cihaz-koprusu-wt/task' }), true);
  assert.equal(isciMi({}, A, false, { baslik: 'Bu bir git worktree\'si. Görev' }), true);
  assert.equal(isciMi({}, A, false, { baslik: 'Kendi oturumum' }), false, 'işaretsiz eski normal oturum Benim kalır');
});

test('duzenle: sabitler kendi sırasında ve gruplarda yinelenmez; otomatik tarih ya da proje bölümü yok, kalanlar başlıksız düz liste', async () => {
  const { duzenle } = await yukle();
  const simdi = new Date(2026, 9, 18, 15).getTime();
  const ogeler = [
    { anahtar: `g:${A}`, oturum: A, guncel: simdi - 1000, cwd: '/Users/kullanici/p/bir' },
    { anahtar: `g:${B}`, oturum: B, guncel: new Date(2026, 9, 17, 10).getTime(), cwd: '/Users/kullanici/p/iki' },
    { anahtar: `g:${C}`, oturum: C, guncel: new Date(2026, 5, 1).getTime(), cwd: '/Users/kullanici/p/bir' },
    { anahtar: 'D', oturum: 'D', guncel: new Date(2026, 1, 1).getTime(), cwd: '/Users/kullanici/p/bir' },
    { anahtar: 'yeni', oturum: null, guncel: simdi, cwd: '' },
  ];
  const r = duzenle(ogeler, { sabitler: [C, A] });
  assert.deepEqual(r.sabitler.map(o => o.oturum), [C, A]);
  assert.deepEqual(r.gruplar.map(g => [g.anahtar, g.tur, g.ogeler.map(o => o.anahtar)]), [['duz', 'duz', ['yeni', `g:${B}`, 'D']]],
    'aynı klasörde iki oturum olsa da proje grubu oluşmaz; en yeniden eskiye');
  // Kayıtta eski gruplama değeri ne olursa olsun aynı düzen.
  for (const gruplama of ['tarih', 'proje', 'etiket', 'grup', undefined]) {
    assert.deepEqual(duzenle(ogeler, { sabitler: [C, A], gruplama }).gruplar, r.gruplar, `gruplama: ${gruplama}`);
  }
  assert.deepEqual(duzenle([], {}).gruplar, [], 'boş listede düz bölüm yok');
});

test('duzenle: etiket süzgeci (herhangi bir etiket), etikete göre bölüm yok', async () => {
  const { duzenle, suz, sabitTasi } = await yukle();
  const ogeler = [{ oturum: A, guncel: 3 }, { oturum: B, guncel: 2 }, { oturum: C, guncel: 1 }];
  const duzen = { etiketler: { [A]: ['kirmizi', 'mavi'], [B]: ['mavi'] }, sabitler: [] };
  const r = duzenle(ogeler, { ...duzen, gruplama: 'etiket' });
  assert.deepEqual(r.gruplar.map(g => [g.anahtar, g.ogeler.map(o => o.oturum)]), [['duz', [A, B, C]]], 'birden çok etiketli oturum yinelenmez');
  assert.deepEqual(suz(ogeler, duzen, ['kirmizi']).map(o => o.oturum), [A]);
  assert.deepEqual(suz(ogeler, duzen, ['kirmizi', 'mavi']).map(o => o.oturum), [A, B]);
  assert.equal(suz(ogeler, duzen, []).length, 3);
  const s = duzenle(ogeler, { ...duzen, sabitler: [B] }, { suzgec: ['kirmizi'] });
  assert.deepEqual(s.sabitler, [], 'süzgeç sabitlere de uygulanır');
  assert.deepEqual(sabitTasi([A, B, C], C, A), [C, A, B]);
  assert.deepEqual(sabitTasi([A, B, C], A, C, true), [B, C, A]);
  assert.deepEqual(sabitTasi([A, B], A, 'yok'), [A, B]);
});

test('oturum-duzen: kullanıcı grupları (ekle, adlandır, taşı, sırala, sil) ve işçi görünürlüğü', () => {
  const d = gecici();
  let v = od.degistir(d, { tur: 'grup-ekle', ad: '  Müşteri   işleri ' });
  const g1 = v.sonGrup;
  assert.ok(g1, 'yeni grubun kimliği döner');
  assert.deepEqual(v.gruplar, [{ id: g1, ad: 'Müşteri işleri' }]);
  v = od.degistir(d, { tur: 'grup-ekle', ad: 'Bridg3', oturum: A });
  const g2 = v.sonGrup;
  assert.equal(v.oturumGrubu[A], g2, 'grup-ekle oturumu yeni gruba taşır');
  assert.equal(JSON.parse(fs.readFileSync(path.join(d, 'oturum-duzen.json'), 'utf8')).kullanicilar.yerel.sonGrup, undefined, 'sonGrup dosyaya yazılmaz');
  od.degistir(d, { tur: 'grup-tasi', oturum: B, grup: g1 });
  v = od.degistir(d, { tur: 'grup-tasi', oturum: A, grup: g1 });
  assert.deepEqual(v.oturumGrubu, { [B]: g1, [A]: g1 });
  v = od.degistir(d, { tur: 'grup-adi', grup: g2, ad: 'Köprü' });
  assert.equal(v.gruplar[1].ad, 'Köprü');
  assert.throws(() => od.degistir(d, { tur: 'grup-adi', grup: g2, ad: '  ' }), 'boş grup adı kabul edilmez');
  assert.throws(() => od.degistir(d, { tur: 'grup-tasi', oturum: C, grup: 'yok' }), 'olmayan gruba taşınmaz');
  v = od.degistir(d, { tur: 'grup-sira', sira: [g2, g1] });
  assert.deepEqual(v.gruplar.map(g => g.id), [g2, g1]);
  od.degistir(d, { tur: 'katla', grup: `grup:${g1}`, katli: true });
  v = od.degistir(d, { tur: 'grup-sil', grup: g1 });
  assert.deepEqual(v.gruplar.map(g => g.id), [g2]);
  assert.deepEqual(v.oturumGrubu, {}, 'silinen grubun oturumları gruptan çıkar');
  assert.deepEqual(v.katli, []);
  od.degistir(d, { tur: 'grup-tasi', oturum: C, grup: g2 });
  v = od.degistir(d, { tur: 'grup-tasi', oturum: C, grup: null });
  assert.deepEqual(v.oturumGrubu, {}, 'gruptan çıkar');
  v = od.degistir(d, { tur: 'gruplama', deger: 'grup' });
  assert.equal(v.gruplama, 'grup');
  v = od.degistir(d, { tur: 'isci-goster', acik: true });
  assert.equal(v.isciGoster, false, 'işçi oturumları listede hiç gösterilmez; eski istemcinin isteği yok sayılır');
  od.degistir(d, { tur: 'gorunur', oturum: A });
  v = od.degistir(d, { tur: 'gorunur', oturum: A });
  assert.deepEqual(v.gorunur, [A], 'görünür kaydı yinelenmez');
});

test('oturum-duzen: eski kayıt (yeni alanlar yok) ve bozuk grup verisi geriye uyumlu okunur', () => {
  const d = gecici();
  fs.writeFileSync(path.join(d, 'oturum-duzen.json'), JSON.stringify({ surum: 1, kullanicilar: { yerel: {
    gruplama: 'proje', sabitler: [A],
    gruplar: [{ id: 'g1', ad: 'Bir' }, { id: 'g1', ad: 'Yinelenen' }, { id: '../x', ad: 'Kötü' }, { id: 'g2', ad: '' }, { id: 'g3', ad: 'Üç', renk: 'mor' }],
    oturumGrubu: { [A]: 'g1', [B]: 'silinmis', 'kötü kimlik': 'g1' }, isciGoster: 'evet' } } }));
  const v = od.oku(d);
  assert.deepEqual(v.gruplar, [{ id: 'g1', ad: 'Bir' }, { id: 'g3', ad: 'Üç', renk: 'mor' }]);
  assert.deepEqual(v.oturumGrubu, { [A]: 'g1' });
  assert.equal(v.isciGoster, false);
  assert.deepEqual(v.gorunur, []);
});

test('duzenle: kullanıcı grupları kendi sırasıyla, boş gruplar da görünür, gruba girmeyenler en altta başlıksız', async () => {
  const { duzenle, grubu } = await yukle();
  const ogeler = [{ oturum: A, guncel: 3 }, { oturum: B, guncel: 2 }, { oturum: C, guncel: 1 }];
  const duzen = { sabitler: [], gruplar: [{ id: 'g2', ad: 'İki' }, { id: 'g1', ad: 'Bir' }, { id: 'g3', ad: 'Boş' }], oturumGrubu: { [A]: 'g1', [B]: 'g2', [C]: 'silinmis' } };
  const r = duzenle(ogeler, duzen);
  assert.deepEqual(r.gruplar.map(g => [g.anahtar, g.ad, g.ogeler.map(o => o.oturum)]), [['grup:g2', 'İki', [B]], ['grup:g1', 'Bir', [A]], ['grup:g3', 'Boş', []], ['duz', undefined, [C]]]);
  assert.equal(grubu(duzen, C), null, 'silinmiş gruba bağlı üyelik sayılmaz');
  const t = duzenle(ogeler, { ...duzen, gruplama: 'tarih' });
  assert.deepEqual(t.gruplar, r.gruplar, 'eski gruplama kaydı düzeni değiştirmez');
  const h = duzenle(ogeler, { ...duzen, oturumGrubu: { [A]: 'g1', [B]: 'g1', [C]: 'g3' } });
  assert.deepEqual(h.gruplar.map(g => g.anahtar), ['grup:g2', 'grup:g1', 'grup:g3'], 'hepsi gruptaysa düz bölüm yok');
});

test('gorunurler: işçi oturumları gizlenir (aramada da), izin bekleyen gizli işçi dikkat listesinde; arama başlık ve içerikte', async () => {
  const { gorunurler, isciMi, katla, kelimeler, vurguAraliklari } = await yukle();
  const ogeler = [
    { oturum: A, baslik: 'İstanbul ofisi ŞİFRE sıfırlama' },
    { oturum: B, baslik: 'Görev: rapor', isci: true, izin: true },
    { oturum: C, baslik: 'Kapı zili', isci: true },
    { oturum: 'D', baslik: 'Fiyat tablosu' },
  ];
  let r = gorunurler(ogeler);
  assert.deepEqual(r.ogeler.map(o => o.oturum), [A, 'D']);
  assert.equal(r.gizli, 2);
  assert.deepEqual(r.dikkat.map(o => o.oturum), [B]);
  r = gorunurler(ogeler, { isciGoster: true });
  assert.equal(r.ogeler.length, 4);
  assert.equal(r.gizli, 0);
  // Türkçe büyük/küçük ve aksan duyarsız; her kelime geçmeli.
  assert.deepEqual(gorunurler(ogeler, { sorgu: 'istanbul sifre' }).ogeler.map(o => o.oturum), [A]);
  assert.deepEqual(gorunurler(ogeler, { sorgu: 'İSTANBUL' }).ogeler.map(o => o.oturum), [A]);
  assert.deepEqual(gorunurler(ogeler, { sorgu: 'kapi' }).ogeler.map(o => o.oturum), [], 'gizli işçi aramada da gizli');
  assert.deepEqual(gorunurler(ogeler, { sorgu: 'kapi', isciGoster: true }).ogeler.map(o => o.oturum), [C]);
  const icerik = new Map([['D', { parca: '…aylık 750 TL…', uuid: 'u1' }], [B, { parca: 'x', uuid: 'u2' }]]);
  r = gorunurler(ogeler, { sorgu: '750', icerik });
  assert.deepEqual(r.ogeler.map(o => [o.oturum, o.eslesme, o.uuid]), [['D', 'icerik', 'u1']]);
  assert.equal(katla('IŞIK İçin ğüöç'), 'isik icin guoc');
  assert.equal(katla('Ünal').length, 4, 'katlama uzunluğu korur');
  assert.deepEqual(vurguAraliklari('Şifre ve şifre', kelimeler('sifre')), [[0, 5], [9, 14]]);
  assert.equal(isciMi({ gorunur: [A] }, A, true), false, 'Başlat ile açılan / kullanıcının yazdığı görev görünür');
  assert.equal(isciMi({ gorunur: [] }, A, true), true);
  assert.equal(isciMi({}, A, false), false);
});
