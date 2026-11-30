require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// İşçiler paneli: kota / görev verisini kartlara çeviren saf mantık (arayuz/bilesen/isci-mantik.js) ve ana süreç verisi (ana/isciler.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const isciler = require('../ana/isciler');

// Bu dosya Codex kartı dahil tüm kartları sınar; gizleme ayarı test/gizli-isci.test.js'te.
const yukle = async () => { const m = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-mantik.js')).href); m.gizliIsciAyarla([]); return m; };

const SIMDI = Date.UTC(2026, 9, 19, 12, 0, 0); // 19 Eki 2026 12:00 UTC
const DK = 60000, SA = 3600000, GUN = 86400000;
const cihaz = (ad, ek = {}) => ({ ad, cevrimici: true, son: SIMDI - DK, ...ek });
const gorev = (id, kime, ek = {}) => ({ id, kime, baslik: `iş ${id}`, durum: 'basladi', olusma: SIMDI - 10 * DK, ...ek });
const olcum = (hesap, pencere, yuzde, ek = {}) => ({ hesap, kaynak: 'test', pencere, yuzde, sifirlanma: SIMDI + 2 * SA, okunma: SIMDI - DK, tahmini: false, ...ek });

test('model adı: Claude kısaltmaları, Gemini adları ve bilinmeyenler okunur hale gelir', async () => {
  const { modelOkunur, geminiModelAdi } = await yukle();
  assert.equal(geminiModelAdi('gemini-4-argon-medium'), 'Argon Medium');
  assert.equal(geminiModelAdi('gemini-3.8-flash-medium'), 'Flash Medium');
  assert.equal(geminiModelAdi('claude-opus-5-5-medium'), 'Opus 5.5 Medium');
  assert.equal(geminiModelAdi(''), '');
  assert.equal(modelOkunur('opus'), 'Opus');
  assert.equal(modelOkunur('haiku', 'gemini', 'gemini-4-argon-medium'), 'Haiku', 'Gemini yuvasında görev Claude kısaltması verdiyse o');
  assert.equal(modelOkunur(null, 'gemini', 'gemini-4-argon-medium'), 'Argon Medium', 'görevde model yoksa ayar varsayılanı');
  assert.equal(modelOkunur(null, 'gemini', null), '', 'hiçbiri yoksa etiket yok');
  assert.equal(modelOkunur(null, 'claude', 'gemini-4-argon-medium'), '', 'Claude yuvasında Gemini varsayılanı kullanılmaz');
  assert.equal(modelOkunur('gpt-5.5-codex', 'codex'), 'GPT 5.5 Codex');
});

test('saat eki: okunuşun son sözcüğüne göre de/da/te/ta', async () => {
  const { saatEki } = await yukle();
  assert.equal(saatEki(18, 50), 'de'); // elli
  assert.equal(saatEki(13, 0), 'te'); // üç
  assert.equal(saatEki(10, 0), 'da'); // on
  assert.equal(saatEki(12, 0), 'de'); // iki
  assert.equal(saatEki(9, 5), 'te'); // beş
  assert.equal(saatEki(7, 30), 'da'); // otuz
  assert.equal(saatEki(7, 40), 'ta'); // kırk
  assert.equal(saatEki(0, 0), 'da'); // sıfır
  assert.equal(saatEki(6, 6), 'da'); // altı
});

test('"olması gereken": geçen süre oranı × hedef; sıfırlanma bilinmiyorsa yok', async () => {
  const { gecenOran, isciKartlari, HEDEF_YUZDE } = await yukle();
  assert.equal(HEDEF_YUZDE, 92);
  assert.equal(gecenOran('hafta', SIMDI + 3.5 * GUN, SIMDI), 0.5);
  assert.equal(gecenOran('hafta', SIMDI - GUN, SIMDI), 1, 'sıfırlanma geçtiyse pencere bitti');
  assert.equal(gecenOran('hafta', null, SIMDI), null);
  assert.equal(gecenOran('5s', SIMDI + SA, SIMDI), null, '5 saatlik çubukta çizgi yok');
  const k = isciKartlari({ simdi: SIMDI, cihazlar: [cihaz('Mac-2')], kota: [olcum('Mac-2', '5s', 40), olcum('Mac-2', 'hafta', 58, { sifirlanma: SIMDI + 3.5 * GUN })] });
  const mac2 = k.isciler.find(x => x.id === 'Mac-2');
  assert.equal(mac2.kota.uzun.olmasiGereken, 46, '0,5 × 92');
  assert.equal(mac2.kota.bes.olmasiGereken, null);
  const aysiz = isciKartlari({ simdi: SIMDI, cihazlar: [cihaz('Mac-2')], kota: [olcum('Mac-2', 'hafta', 58, { sifirlanma: null })] }).isciler.find(x => x.id === 'Mac-2');
  assert.equal(aysiz.kota.uzun.olmasiGereken, null);
});

test('kota çubukları: en dolu kapsam, okunamayan pencere uydurulmaz, tahmini işaretlenir', async () => {
  const { kotaCubuklari } = await yukle();
  const kota = [
    olcum('Mac-GM', '5s', 30, { kapsam: 'Argon' }), olcum('Mac-GM', '5s', 70, { kapsam: 'Flash' }), olcum('Mac-GM', 'hafta', 20, { kapsam: 'Argon' }),
    { hesap: 'Mac-CX', pencere: 'hafta', hata: 'okunamadı' }, olcum('Mac-CX', '5s', 12, { kapsam: 'primary', tahmini: true }),
    olcum('Mac-2', '5s', 140), // taşan ölçüm sınırlanır
    { hesap: 'Win', hata: 'tümü okunamadı' },
  ];
  const ag = kotaCubuklari(kota, 'Mac-GM', SIMDI);
  assert.equal(ag.bes.yuzde, 70);
  assert.equal(ag.bes.kapsam, 'Flash', 'kapsamlı çubukta kova adı gösterilir');
  assert.equal(ag.uzun.yuzde, 20);
  const cx = kotaCubuklari(kota, 'Mac-CX', SIMDI);
  assert.equal(cx.uzun.durum, 'okunamadi', 'hata kaydı: değer yok');
  assert.equal(cx.uzun.yuzde, undefined);
  assert.equal(cx.bes.tahmini, true);
  assert.equal(cx.bes.kapsam, null, 'primary/secondary kapsam adı gösterilmez');
  assert.equal(kotaCubuklari(kota, 'Mac-2', SIMDI).bes.yuzde, 100);
  assert.equal(kotaCubuklari(kota, 'Mac-2', SIMDI).uzun.durum, 'okunamadi', 'hiç kayıt yok');
  assert.deepEqual(kotaCubuklari(kota, 'Win', SIMDI).bes, { durum: 'okunamadi', pencere: '5s' });
  const ay = kotaCubuklari([olcum('Mac-CX', 'ay', 10)], 'Mac-CX', SIMDI);
  assert.equal(ay.uzun.pencere, 'ay');
});

test('işçi durumu: çevrimdışı > kota dolu > çalışıyor > boşta; tahmini ölçüm dolu saymaz', async () => {
  const { isciDurumu } = await yukle();
  const dolu = { bes: { durum: 'olculdu', yuzde: 100, tahmini: false }, uzun: { durum: 'okunamadi' } };
  const bos = { bes: { durum: 'olculdu', yuzde: 30 }, uzun: { durum: 'okunamadi' } };
  assert.equal(isciDurumu({ cevrimici: false, oturumSayisi: 2, kota: dolu }), 'cevrimdisi');
  assert.equal(isciDurumu({ cevrimici: true, oturumSayisi: 2, kota: dolu }), 'dolu');
  assert.equal(isciDurumu({ cevrimici: true, oturumSayisi: 1, kota: bos }), 'calisiyor');
  assert.equal(isciDurumu({ cevrimici: true, oturumSayisi: 0, kota: bos }), 'bosta');
  assert.equal(isciDurumu({ cevrimici: true, oturumSayisi: 0, kota: { bes: { ...dolu.bes, tahmini: true }, uzun: dolu.uzun } }), 'bosta');
});

test('kartlar: yönetici ayrı, hesap başına tek kart, oturumlar en çok 3, model ve görev makinesi okunur', async () => {
  const { isciKartlari } = await yukle();
  const r = isciKartlari({
    simdi: SIMDI, gmModel: 'gemini-4-argon-medium',
    cihazlar: [cihaz('Mac', { hesap: 'Claude Max' }), cihaz('Mac-2', { hesap: 'Claude Teams' }), cihaz('Win-2', { hesap: 'Claude Teams', makine: 'Win' }), cihaz('Mac-GM', { hesap: 'Gemini' }), cihaz('Mac-CX'), cihaz('Win', { son: SIMDI - SA, cevrimici: false }), cihaz('Telefon')],
    gorevler: [
      gorev('a', 'Mac-2', { model: 'opus', olusma: SIMDI - 5 * DK }), gorev('b', 'Win-2', { model: 'sonnet', olusma: SIMDI - 20 * DK }), gorev('c', 'Mac-2', { olusma: SIMDI - 30 * DK }), gorev('d', 'Mac-2', { olusma: SIMDI - 40 * DK }),
      gorev('e', 'Mac-GM', { model: null }), gorev('f', 'Mac', { model: 'haiku' }), gorev('g', 'Win'), gorev('h', 'Mac-CX', { durum: 'bekliyor' }), gorev('i', 'Mac-CX', { durum: 'bitti' }),
    ],
  });
  assert.equal(r.yonetici.id, 'Mac');
  assert.equal(r.yonetici.yonetici, true);
  assert.deepEqual(r.yonetici.yuvalar, ['Mac', 'Win']);
  assert.deepEqual(r.yonetici.acikMakineler, ['Mac'], 'Win çevrimdışı olduğundan yalnız açık Mac görünür');
  assert.equal(r.yonetici.makineMetni, 'Mac');
  assert.deepEqual(r.yonetici.oturumlar.map(o => o.id), ['f'], 'çevrimdışı Win yuvasının eski kaydı oturum sayılmaz');
  assert.equal(r.yonetici.oturumlar[0].makine, 'Mac');
  assert.deepEqual(r.isciler.map(k => k.id), ['Mac-2', 'Mac-CX', 'Mac-GM', 'Mac-OC', 'Mac-OR', 'Mac-Yerel'], 'Mac-Yerel kartı sabittir; OpenCode hesapları ve Windows yuvaları hesap başına birleşir');
  assert.equal(r.isciler.find(k => k.id === 'Mac-Yerel').ad, 'Yerel model', 'ad verilmezse genel ad; bizimde ana/isciler.js yerelModelAdi verir');
  const mac2 = r.isciler[0];
  assert.equal(mac2.ad, 'Claude Teams');
  assert.deepEqual(mac2.yuvalar, ['Mac-2', 'Win-2']);
  assert.deepEqual(mac2.acikMakineler, ['Mac', 'Win']);
  assert.equal(mac2.makineMetni, 'Mac · Win');
  assert.equal(mac2.durum, 'calisiyor');
  assert.deepEqual(mac2.oturumlar.map(o => o.id), ['d', 'c', 'b'], 'en çok 3 (en eski üçü), eskiden yeniye');
  assert.deepEqual(mac2.oturumlar.map(o => o.makine), ['Mac', 'Mac', 'Win'], 'her görev satırı çalıştığı makineyi taşır');
  assert.equal(mac2.enCok, 3);
  assert.equal(mac2.oturumlar[2].sureMs, 20 * DK);
  assert.equal(mac2.oturumlar[0].model, '');
  assert.equal(mac2.oturumlar[2].model, 'Sonnet');
  const ag = r.isciler.find(k => k.id === 'Mac-GM');
  assert.equal(ag.oturumlar[0].model, 'Argon Medium');
  assert.equal(ag.oturumlar[0].makine, 'Mac');
  assert.equal(r.yonetici.oturumlar[0].model, 'Haiku');
  const cx = r.isciler.find(k => k.id === 'Mac-CX');
  assert.equal(cx.durum, 'bosta', 'yalnız başlamış görev oturum sayılır');
  const oc = r.isciler.find(k => k.id === 'Mac-OC');
  assert.equal(oc.durum, 'cevrimdisi', 'hiçbir makinesi açık olmayan hesap çevrimdışıdır');
  assert.equal(oc.makineMetni, '');
  assert.equal(r.isciler.find(k => k.id === 'Mac-OC2'), undefined, 'çevrimdışı Mac-OC2 kartı çizilmez');
  assert.deepEqual(r.ozet, { calisan: 3 + 1 + 1, bosta: 1, cevrimdisi: 3, toplam: 6 }, 'yerel model kartı da çevrimdışı hesaplamasına katılır');
});

test('vites: veri yoksa rozet yok; hesap başına en kısıtlayıcı karar; çevrimdışıda gösterilmez', async () => {
  const { isciKartlari, vitesHaritasi } = await yukle();
  const cihazlar = [cihaz('Mac-2'), cihaz('Mac-CX'), cihaz('Win', { cevrimici: false })];
  const yok = isciKartlari({ simdi: SIMDI, cihazlar });
  assert.ok(yok.isciler.every(k => k.vites === null), 'vites modülü yokken boş');
  assert.ok(isciKartlari({ simdi: SIMDI, cihazlar, vites: 'bozuk' }).isciler.every(k => k.vites === null));
  const kararlar = [
    { hesap: 'Mac-2', vites: 'yuksek', eszamanli: 3, gerekce: 'Kota gerisinde' },
    { hesap: 'Mac-2', kapsam: 'Opus', vites: 'dusuk', eszamanli: 1, gerekce: 'Opus haftalığı önde' },
    { hesap: 'Win', vites: 'normal', gerekce: 'x' }, { hesap: 'Mac-CX', vites: 'uydurma' },
  ];
  assert.deepEqual(vitesHaritasi(kararlar).get('Mac-2'), { seviye: 'dusuk', gerekce: 'Opus haftalığı önde' });
  const r = isciKartlari({ simdi: SIMDI, cihazlar, vites: kararlar });
  assert.equal(r.isciler.find(k => k.id === 'Mac-2').vites.seviye, 'dusuk');
  assert.equal(r.isciler.find(k => k.id === 'Mac-CX').vites, null, 'geçersiz seviye yok sayılır');
  assert.equal(r.yonetici.vites, null, 'Mac ve Win çevrimdışı olduğundan vites gösterilmez');
});

test('kota çubuğu verisi kartta: kota dolu işçi', async () => {
  const { isciKartlari } = await yukle();
  const r = isciKartlari({ simdi: SIMDI, cihazlar: [cihaz('Mac-CX')], gorevler: [gorev('x', 'Mac-CX')], kota: [olcum('Mac-CX', '5s', 100), olcum('Mac-CX', 'hafta', 61)] });
  const cx = r.isciler.find(k => k.id === 'Mac-CX');
  assert.equal(cx.durum, 'dolu');
  assert.equal(cx.oturumlar.length, 1, 'dolu olsa da süren oturum listelenir');
  assert.equal(r.ozet.bosta, 0);
});

// --- ana/isciler.js ---

test('kota önbelleği: Claude/Codex 60 sn, Gemini 5 dk; aynı anda tek okuma', async () => {
  const cagrilar = [];
  let an = 1000000;
  const oku = async ({ hesaplar }) => { cagrilar.push(Object.keys(hesaplar).filter(k => hesaplar[k]).join('+')); return [{ hesap: Object.keys(hesaplar).join('+'), pencere: '5s', yuzde: 1 }]; };
  const k = isciler.kotaOnbellegi({ oku, hesaplar: { claude: [{ hesap: 'Mac' }], codex: { hesap: 'Mac-CX' }, gemini: { hesap: 'Mac-GM' } }, saat: () => an });
  const [a, b] = await Promise.all([k(), k()]);
  assert.deepEqual(a, b);
  assert.deepEqual(cagrilar.sort(), ['claude+codex', 'gemini'], 'eşzamanlı çağrılar tek okumada birleşir; Gemini ayrı okunur');
  an += 30000; await k();
  assert.equal(cagrilar.length, 2, '30 sn: önbellekten');
  an += 40000; await k();
  assert.deepEqual(cagrilar.slice(2), ['claude+codex'], '70 sn: yalnız Claude/Codex yenilenir, Gemini değil');
  an += 4 * 60000; await k();
  assert.deepEqual(cagrilar.slice(3), ['claude+codex', 'gemini'], '5 dk sonra Gemini de');
});

test('kota önbelleği: okuyucu hata verirse hata kaydı döner, panel çökmez', async () => {
  const k = isciler.kotaOnbellegi({ oku: async () => { throw new Error('gemini yok'); }, hesaplar: { claude: [], gemini: {} } });
  const r = await k();
  assert.ok(r.every(x => x.hata === 'gemini yok'));
});

test('işçiler verisi: kurulu değilse işaret, kuruluysa özet + kota + vites + Gemini modeli', async () => {
  const depo = fs.mkdtempSync(path.join(os.tmpdir(), 'isciler-'));
  try {
    assert.deepEqual(await isciler.olustur({ veri: { kurulu: () => false }, kota: async () => [] })(), { kurulu: false });
    const veri = {
      DEPO: depo, kurulu: () => true, ayarOku: () => ({ gm_model: 'gemini-4-argon-medium' }),
      ozet: async ({ kullanici }) => ({ simdi: SIMDI, kullanici, cihazlar: [{ ad: 'Mac-2', cevrimici: true, son: SIMDI, hesap: 'Claude Teams', makine: 'Mac', platform: 'darwin', ben: false }],
        gorevler: [{ id: 'a', kime: 'Mac-2', baslik: 'T', durum: 'basladi', model: 'opus', olusma: 1, takili: false, rapor: 'gizli alan' }, { id: 'b', kime: 'Mac-2', durum: 'bitti' }] }),
    };
    const r = await isciler.olustur({ veri, kullanici: () => 'yerel', kota: async () => [olcum('Mac-2', '5s', 10)] })();
    assert.equal(r.kurulu, true);
    assert.equal(r.gmModel, 'gemini-4-argon-medium');
    assert.deepEqual(r.vites, [], 'yerel/vites.js yoksa vites boş');
    assert.equal(r.gorevler.length, 1, 'yalnız çalışan görevler');
    assert.equal(r.gorevler[0].rapor, undefined, 'arayüze yalnız gereken alanlar gider');
    assert.equal(r.kota[0].yuzde, 10);
    fs.mkdirSync(path.join(depo, 'yerel'));
    fs.writeFileSync(path.join(depo, 'yerel', 'vites.js'), "exports.karar = (olcumler, ayar, simdi) => [{ hesap: 'Mac-2', vites: 'normal', gerekce: String(olcumler.length) + ayar.gm_model }];");
    const v = await isciler.olustur({ veri, kota: async () => [olcum('Mac-2', '5s', 10)] })();
    assert.deepEqual(v.vites, [{ hesap: 'Mac-2', vites: 'normal', gerekce: '1gemini-4-argon-medium' }]);
    // Bizim kurulum (paket.json yok): kendi işareti yok, yerel model kart adı kimlik-bizim.json'dan aynen gelir.
    assert.equal(v.kendi, undefined);
    assert.equal(v.yerelModelAdi, require('../../ortak/kimlik.cjs').bizimYerelModel().kart);
    const kd = path.join(depo, 'kendi-paket');
    fs.mkdirSync(kd);
    fs.writeFileSync(path.join(kd, 'paket.json'), JSON.stringify({ tur: 'kendi' }));
    assert.equal((await isciler.olustur({ veri, kota: async () => [], kendiDepo: kd })()).kendi, true);
    fs.mkdirSync(path.join(depo, 'bozuk', 'yerel'), { recursive: true }); // require önbelleği yüzünden ayrı dizin
    fs.writeFileSync(path.join(depo, 'bozuk', 'yerel', 'vites.js'), 'throw new Error("bozuk")');
    assert.deepEqual(isciler.vitesKararlari(path.join(depo, 'bozuk'), [], {}, SIMDI), [], 'vites modülü bozuksa panel yine çalışır');
  } finally { fs.rmSync(depo, { recursive: true, force: true }); }
});

test('sunucu yedek kotası: yerel ölçüm yoksa ya da okunamadıysa sunucudan gelir, 30 dk üstü tahminidir', async () => {
  const { isciKartlari, kotaBirlestir } = await yukle();
  const hesaplar = {
    liste: [
      { id: 'h1', ad: 'Claude Max', tur: 'claude', cihazlar: ['Mac', 'Win'], makineler: ['Mac', 'Win'],
        bes: { yuzde: 35, sifirlanma: SIMDI + 2 * SA, zaman: SIMDI - 5 * DK },
        yedi: { yuzde: 62, sifirlanma: SIMDI + 3.5 * GUN, zaman: SIMDI - 5 * DK }, zaman: SIMDI - 5 * DK },
      { id: 'h2', ad: 'Claude Teams', tur: 'claude', cihazlar: ['Mac-2', 'Win-2'], makineler: ['Mac', 'Win'],
        bes: { yuzde: 48, sifirlanma: SIMDI + SA, zaman: SIMDI - 30 * DK },
        yedi: { yuzde: 74, sifirlanma: SIMDI + 2 * GUN, zaman: SIMDI - 31 * DK }, zaman: SIMDI - 30 * DK },
      { id: 'gemini', ad: 'Gemini', tur: 'gemini', cihazlar: ['Mac-GM', 'Win-GM'], makineler: ['Mac', 'Win'],
        bes: { yuzde: 25, sifirlanma: SIMDI + 3 * SA, zaman: SIMDI - 10 * DK }, yedi: null, zaman: SIMDI - 10 * DK },
    ],
  };
  const cihazlar = [
    cihaz('Mac', { hesap: 'Claude Max', makine: 'Mac' }),
    cihaz('Mac-2', { hesap: 'Claude Teams', makine: 'Mac' }),
    cihaz('Mac-CX', { hesap: 'Codex', makine: 'Mac' }),
    cihaz('Win', { hesap: 'Claude Max', makine: 'Win' }),
    cihaz('Win-2', { hesap: 'Claude Teams', makine: 'Win' }),
    cihaz('Win-GM', { hesap: 'Gemini', makine: 'Win' }),
  ];
  // Mac-2'nin 5s yerel ölçümü var (%44), haftalığı okunamadı (hata); Win yuvalarının yerel ölçümü hiç yok.
  const yerel = [
    olcum('Mac', '5s', 30), olcum('Mac', 'hafta', 60),
    olcum('Mac-2', '5s', 44), { hesap: 'Mac-2', pencere: 'hafta', hata: 'okunamadı' },
  ];
  const birlesik = kotaBirlestir(yerel, { cihazlar, hesaplar }, SIMDI);
  const win2Bes = birlesik.find(x => x.hesap === 'Win-2' && x.pencere === '5s');
  const win2Hafta = birlesik.find(x => x.hesap === 'Win-2' && x.pencere === 'hafta');
  assert.equal(win2Bes.kaynak, 'sunucu');
  assert.equal(win2Bes.yuzde, 48);
  assert.equal(win2Bes.tahmini, false, 'tam 30 dk: henüz eski değil');
  assert.equal(win2Hafta.kaynak, 'sunucu');
  assert.equal(win2Hafta.yuzde, 74);
  assert.equal(win2Hafta.tahmini, true, "31 dk > 30 dk: tahmini bayrağı true");
  const mac2Bes = birlesik.find(x => x.hesap === 'Mac-2' && x.pencere === '5s');
  const mac2Hafta = birlesik.find(x => x.hesap === 'Mac-2' && x.pencere === 'hafta');
  assert.equal(mac2Bes.kaynak, 'test', 'yerel ölçüm varsa korunur');
  assert.equal(mac2Bes.yuzde, 44);
  assert.equal(mac2Hafta.kaynak, 'sunucu', 'yerelde hata veren pencere sunucudan tamamlanır');
  assert.equal(mac2Hafta.yuzde, 74);
  assert.equal(birlesik.some(x => x.hesap === 'Mac-2' && x.hata), false, 'doldurulan pencerenin hata kaydı temizlenir');

  const r = isciKartlari({ simdi: SIMDI, cihazlar, hesaplar, kota: yerel });
  const mac2 = r.isciler.find(k => k.id === 'Mac-2');
  const ag = r.isciler.find(k => k.id === 'Mac-GM');
  assert.equal(r.yonetici.ad, 'Claude Max');
  assert.equal(r.yonetici.makineMetni, 'Mac · Win');
  assert.equal(r.yonetici.kota.bes.yuzde, 30, 'yerel ölçüm varsa sunucu yedeğine tercih edilir');
  assert.equal(r.yonetici.kota.uzun.yuzde, 60);
  assert.equal(mac2.ad, 'Claude Teams');
  assert.equal(mac2.makineMetni, 'Mac · Win');
  assert.equal(mac2.kota.bes.yuzde, 44, 'yerel 5s ölçümü korunur');
  assert.equal(mac2.kota.bes.tahmini, false);
  assert.equal(mac2.kota.uzun.yuzde, 74);
  assert.equal(mac2.kota.uzun.kaynak, 'sunucu');
  assert.equal(mac2.kota.uzun.tahmini, true);
  assert.equal(ag.ad, 'Gemini');
  assert.equal(ag.durum, 'bosta', 'yalnız Win-GM açıkken de Gemini hesabı çevrimiçidir');
  assert.equal(ag.makineMetni, 'Win');
  assert.equal(ag.kota.bes.yuzde, 25);
  assert.equal(ag.kota.uzun.durum, 'okunamadi', 'sunucuda da olmayan pencere okunamadı kalır');
});

test('birleşik hesap kartı: aynı hesabın makineleri tek kartta birleşir, açık makineler tek satırda ("Mac · Win") ve görevde makine etiketi görünür', async () => {
  const moduleMod = require('module');
  if (typeof moduleMod.registerHooks === 'function') {
    const kok = path.join(__dirname, '..', '..');
    moduleMod.registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier === '/ortak/dil/dil.js') return nextResolve(pathToFileURL(path.join(kok, 'ortak', 'dil', 'dil.js')).href, context);
        if (specifier.startsWith('/ortak/')) return nextResolve(pathToFileURL(path.join(kok, 'sunucu', 'public', specifier.slice('/ortak/'.length))).href, context);
        return nextResolve(specifier, context);
      },
    });
  }
  const { isciKartlari } = await yukle();
  const { kartHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);
  const hesaplar = {
    liste: [
      { id: 'h2', ad: 'Claude Teams', tur: 'claude', cihazlar: ['Mac-2', 'Win-2'], makineler: ['Mac', 'Win'],
        bes: { yuzde: 52, sifirlanma: SIMDI + 2 * SA, zaman: SIMDI - 3 * DK },
        yedi: { yuzde: 68, sifirlanma: SIMDI + 4 * GUN, zaman: SIMDI - 3 * DK } },
      { id: 'codex', ad: 'Codex', tur: 'codex', cihazlar: ['Mac-CX'], makineler: ['Mac'],
        bes: { yuzde: 15, sifirlanma: SIMDI + SA, zaman: SIMDI - 2 * DK }, yedi: null },
    ],
  };
  const cihazlar = [
    cihaz('Mac-2', { hesap: 'Claude Teams', makine: 'Mac' }),
    cihaz('Win-2', { hesap: 'Claude Teams', makine: 'Win' }),
    cihaz('Mac-CX', { hesap: 'Codex', makine: 'Mac' }),
  ];
  const gorevler = [
    gorev('g-mac', 'Mac-2', { baslik: 'Mac görevi', model: 'sonnet', olusma: SIMDI - 8 * DK }),
    gorev('g-win', 'Win-2', { baslik: 'Windows görevi', model: 'opus', olusma: SIMDI - 4 * DK }),
  ];
  const r = isciKartlari({ simdi: SIMDI, cihazlar, hesaplar, gorevler, kota: [] });
  assert.equal(r.isciler.filter(k => k.ad === 'Claude Teams').length, 1, 'Claude Teams için tek kart üretilir');
  const mac2 = r.isciler.find(k => k.id === 'Mac-2');
  const cx = r.isciler.find(k => k.id === 'Mac-CX');
  assert.equal(mac2.kota.bes.yuzde, 52);
  assert.equal(mac2.kota.uzun.yuzde, 68);
  assert.equal(mac2.makineMetni, 'Mac · Win');
  assert.equal(cx.makineMetni, 'Mac');
  const mac2Html = kartHtml(mac2, SIMDI);
  const cxHtml = kartHtml(cx, SIMDI);
  assert.match(mac2Html, /data-acik-makineler>Mac · Win<\/span>/);
  assert.match(cxHtml, /data-acik-makineler>Mac<\/span>/);
  assert.doesNotMatch(mac2Html, /hesap ortak|is-ortak/, 'eski hesap ortak rozeti kaldırıldı');
  assert.doesNotMatch(mac2Html, /<span class="is-yuva mono">Mac-2<\/span>/, 'yuva kimliği rozet kalabalığı yapmaz');
  assert.match(mac2Html, /data-oturum-makine="Mac">Mac<\/span>/, 'görev satırında Mac etiketi');
  assert.match(mac2Html, /data-oturum-makine="Win">Win<\/span>/, 'görev satırında Win etiketi');
});

test('vites kararı: ana/isciler.js sunucu yedek ölçümlerini birleştirerek Windows yuvalarına da vites hesaplar', async () => {
  const depo = path.join(__dirname, '..', '..');
  const veri = {
    DEPO: depo,
    kurulu: () => true,
    ayarOku: () => ({ vites_kip: 'otomatik', vites_hedef: 92 }),
    ozet: async () => ({
      simdi: SIMDI,
      cihazlar: [
        { ad: 'Mac-2', cevrimici: true, son: SIMDI, hesap: 'Claude Teams', makine: 'Mac' },
        { ad: 'Win-2', cevrimici: true, son: SIMDI, hesap: 'Claude Teams', makine: 'Win' },
        { ad: 'Win', cevrimici: true, son: SIMDI, hesap: 'Hesap 3', makine: 'Win' },
      ],
      hesaplar: {
        liste: [
          { id: 'h2', ad: 'Claude Teams', tur: 'claude', cihazlar: ['Mac-2', 'Win-2'], makineler: ['Mac', 'Win'],
            bes: { yuzde: 20, sifirlanma: SIMDI + 2 * SA, zaman: SIMDI - 5 * DK },
            yedi: { yuzde: 15, sifirlanma: SIMDI + 3.5 * GUN, zaman: SIMDI - 5 * DK } },
          { id: 'h3', ad: 'Hesap 3', tur: 'claude', cihazlar: ['Win'], makineler: ['Win'],
            bes: { yuzde: 95, sifirlanma: SIMDI + SA, zaman: SIMDI - 2 * DK },
            yedi: { yuzde: 50, sifirlanma: SIMDI + 3.5 * GUN, zaman: SIMDI - 2 * DK } },
        ],
      },
      gorevler: [],
    }),
  };
  const r = await isciler.olustur({ veri, kota: async () => [] })();
  const win2Vites = r.vites.find(v => v.hesap === 'Win-2');
  const winVites = r.vites.find(v => v.hesap === 'Win');
  assert.ok(win2Vites, 'Win-2 için sunucu yedek ölçümüyle vites kararı üretilir');
  assert.equal(win2Vites.vites, 'yuksek', 'yarı sürede %15 kullanım (hedef %46): geride → yüksek vites');
  assert.ok(winVites, 'Win için sunucu yedek ölçümüyle vites kararı üretilir');
  assert.equal(winVites.vites, 'dur', '5s kotası %95 >= %90 → dur');
  const { isciKartlari } = await yukle();
  const kartlar = isciKartlari(r);
  assert.equal(kartlar.isciler.find(k => k.id === 'Mac-2').vites.seviye, 'yuksek');
  assert.equal(kartlar.yonetici.vites.seviye, 'dur');
});
test('sol panel satır üretimi: hesap başına tek satır, durumlar (yeşil/gri/soluk/kırmızı), çoklu görev "+2", model kısa adı ve görevde makine', async () => {
  const mantik = await yukle();
  assert.equal(mantik.baslikKisalt('   Kısa   başlık  '), 'Kısa başlık');
  assert.equal(mantik.baslikKisalt('Çok uzun bir görev başlığı burada kısaltılmalı ve üç nokta almalı', 24), 'Çok uzun bir görev başl…');

  const satirlar = mantik.isciSatirlari({
    simdi: SIMDI,
    gmModel: 'gemini-4-argon-medium',
    cihazlar: [
      { ad: 'Mac', cevrimici: true, makine: 'Mac' },
      { ad: 'Mac-2', cevrimici: true, makine: 'Mac' },
      { ad: 'Mac-CX', cevrimici: true, makine: 'Mac' },
      { ad: 'Mac-GM', cevrimici: true, makine: 'Mac' },
      { ad: 'Win', cevrimici: false, makine: 'Win', hesap: 'Claude Max' },
      { ad: 'Win-2', cevrimici: true, makine: 'Win', hesap: 'Claude Teams' },
    ],
    gorevler: [
      { id: '1', kime: 'Mac-2', durum: 'basladi', baslik: 'Sol panelde sade İŞÇİLER bölümü ve satır görünümü hazırlama işi', model: 'sonnet', olusma: SIMDI - 30000 },
      { id: '2', kime: 'Win-2', durum: 'basladi', baslik: 'Windows testi', model: 'sonnet', olusma: SIMDI - 20000 },
      { id: '3', kime: 'Mac-2', durum: 'basladi', baslik: 'Üçüncü görev', model: 'sonnet', olusma: SIMDI - 10000 },
    ],
    kota: [
      olcum('Mac-GM', '5s', 100),
    ],
  });

  // Yönetici (Mac/Win) listede yer almaz; Windows yuvası ayrı satır olarak görünmez, Claude Teams satırında birleşir.
  assert.deepEqual(satirlar.map(s => s.id), ['Mac-2', 'Mac-CX', 'Mac-GM', 'Mac-OC', 'Mac-OR', 'Mac-Yerel']);
  assert.equal(satirlar.at(-1).ad, 'Yerel model');

  const [mac2, codex, gemini] = satirlar;
  assert.equal(mac2.ad, 'Claude Teams');
  assert.equal(mac2.durum, 'calisiyor');
  assert.equal(mac2.nokta, 'yesil');
  assert.equal(mac2.calisiyor, true);
  assert.equal(mac2.model, 'Sonnet');
  assert.equal(mac2.oturumMakine, 'Mac');
  assert.equal(mac2.fazla, 2);
  assert.equal(mac2.ek, '+2');
  assert.ok(mac2.baslik.endsWith('…') && mac2.baslik.length <= 36);

  assert.equal(codex.ad, 'Codex');
  assert.equal(codex.durum, 'bosta');
  assert.equal(codex.nokta, 'gri');
  assert.equal(codex.calisiyor, false);
  assert.equal(codex.ek, '');

  assert.equal(gemini.ad, 'Gemini');
  assert.equal(gemini.durum, 'dolu');
  assert.equal(gemini.nokta, 'kirmizi');
  assert.equal(gemini.calisiyor, false);

  // Yalnız Windows yuvasında çalışan görev varsa Claude Teams satırı görevin makinesini ("Win") gösterir.
  const winCalisiyor = mantik.isciSatirlari({
    simdi: SIMDI,
    cihazlar: [{ ad: 'Win-2', cevrimici: true, makine: 'Win', hesap: 'Claude Teams' }],
    gorevler: [{ id: '4', kime: 'Win-2', durum: 'basladi', baslik: 'Windows testi', olusma: SIMDI - 5000 }],
  }).find(s => s.id === 'Mac-2');
  assert.equal(winCalisiyor.ad, 'Claude Teams');
  assert.equal(winCalisiyor.durum, 'calisiyor');
  assert.equal(winCalisiyor.baslik, 'Windows testi');
  assert.equal(winCalisiyor.oturumMakine, 'Win');
  assert.equal(winCalisiyor.makine, 'Win');

  // Çevrimdışı Mac işçisi soluk nokta ile görünür; Gemini çalışırken Argon Medium kısa adını alır.
  const cevrimdisiVeArgon = mantik.isciSatirlari({
    simdi: SIMDI,
    gmModel: 'gemini-4-argon-medium',
    cihazlar: [
      { ad: 'Mac-GM', cevrimici: true, makine: 'Mac' },
    ],
    gorevler: [
      { id: '9', kime: 'Mac-GM', durum: 'basladi', baslik: 'Görsel inceleme', olusma: SIMDI - 1000 },
    ],
    kota: [],
  });
  const mac2Kapali = cevrimdisiVeArgon.find(s => s.id === 'Mac-2');
  const agCalisiyor = cevrimdisiVeArgon.find(s => s.id === 'Mac-GM');
  assert.equal(mac2Kapali.durum, 'cevrimdisi');
  assert.equal(mac2Kapali.nokta, 'soluk');
  assert.equal(agCalisiyor.durum, 'calisiyor');
  assert.equal(agCalisiyor.nokta, 'yesil');
  assert.equal(agCalisiyor.model, 'Argon Medium');
});

test('Mac-OC kartı: model adını, sağlayıcı başına günlük istek sayacını ve günlük kota çubuğunu gösterir', async () => {
  const { isciKartlari } = await yukle();
  const { kartHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);
  const r = isciKartlari({
    simdi: SIMDI,
    cihazlar: [cihaz('Mac-OC', { hesap: 'OpenCode', makine: 'Mac' })],
    kota: [{
      hesap: 'Mac-OC',
      kaynak: 'opencode-sayac',
      pencere: 'gun',
      yuzde: 12,
      istekSayisi: 120,
      toplamIstek: 135,
      gunlukSinir: 1000,
      saglayicilar: { openrouter: 120, groq: 15 },
      sonModel: 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free',
      sifirlanma: SIMDI + 6 * SA,
      okunma: SIMDI - DK,
      tahmini: false,
    }],
  });
  const ocKart = r.isciler.find(k => k.id === 'Mac-OC');
  assert.equal(ocKart.ad, 'OpenCode');
  assert.equal(ocKart.enCok, 2);
  assert.equal(ocKart.model, 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free');
  assert.equal(ocKart.gunlukIstek, 135);
  assert.deepEqual(ocKart.saglayicilar, { openrouter: 120, groq: 15 });
  assert.equal(ocKart.kota.uzun.pencere, 'gun');
  assert.equal(ocKart.kota.uzun.yuzde, 12);
  const html = kartHtml(ocKart, SIMDI);
  assert.match(html, /openrouter\/nvidia\/nemotron-3-ultra-550b-a55b:free/);
  assert.match(html, /openrouter: 120\/1000 · groq: 15/);
  assert.match(html, /Günlük/);
});

test('iş havuzu özeti: dosya yoksa ya da bozuksa null döner, hata atmaz; geçerliyse özet kopru.isciler() verisine eklenir', async () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'isciler-havuz-'));
  try {
    const tabanVeri = {
      DEPO: kok,
      AYAR_DIZINI: kok,
      kurulu: () => true,
      ayarOku: () => ({ gizli_isciler: [] }),
      ozet: async () => ({ simdi: SIMDI, cihazlar: [cihaz('Mac-2')], hesaplar: { liste: [] }, gorevler: [] }),
    };
    // 1. Dosya yokken havuz null
    assert.equal(isciler.havuzOzeti(kok, SIMDI), null);
    const yokSonuc = await isciler.olustur({ veri: tabanVeri, kota: async () => [] })();
    assert.equal(yokSonuc.havuz, null);

    // 2. Dosya bozuk JSON iken havuz null, hata atmaz
    fs.writeFileSync(path.join(kok, 'havuz.json'), '{ bozuk json', 'utf8');
    assert.equal(isciler.havuzOzeti(kok, SIMDI), null);
    const bozukSonuc = await isciler.olustur({ veri: tabanVeri, kota: async () => [] })();
    assert.equal(bozukSonuc.havuz, null);

    // 3. Dosya dizi değilken havuz null
    fs.writeFileSync(path.join(kok, 'havuz.json'), JSON.stringify({ gecersiz: true }), 'utf8');
    assert.equal(isciler.havuzOzeti(kok, SIMDI), null);

    // 4. Geçerli havuz.json: durum sayıları, işçi sayaçları ve en eski bekleyen hesaplanır
    const kayitlar = [
      { id: 'h-1', baslik: 'Eski bekleyen iş', kime: 'Mac-2', durum: 'bekliyor', eklenme: new Date(SIMDI - 42 * DK).toISOString() },
      { id: 'h-2', baslik: 'Yeni bekleyen iş', kime: 'Mac-GM', durum: 'bekliyor', eklenme: new Date(SIMDI - 10 * DK).toISOString() },
      { id: 'h-3', baslik: 'Gönderilen iş', kime: 'Mac-2', durum: 'gonderildi', eklenme: new Date(SIMDI - 25 * DK).toISOString() },
      { id: 'h-4', baslik: 'Biten iş', kime: 'Mac-CX', durum: 'bitti', eklenme: new Date(SIMDI - 50 * DK).toISOString() },
      { id: 'h-5', baslik: 'Hatalı iş', kime: 'Mac-2', durum: 'hata', eklenme: new Date(SIMDI - 60 * DK).toISOString() },
    ];
    fs.writeFileSync(path.join(kok, 'havuz.json'), JSON.stringify(kayitlar, null, 2), 'utf8');
    const doluSonuc = await isciler.olustur({ veri: tabanVeri, kota: async () => [] })();
    assert.ok(doluSonuc.havuz);
    assert.equal(doluSonuc.havuz.toplam, 5);
    assert.deepEqual(doluSonuc.havuz.durumlar, { bekliyor: 2, gonderildi: 1, bitti: 1, hata: 1, iptal: 0, diger: 0 });
    assert.deepEqual(doluSonuc.havuz.isciler['Mac-2'], { bekliyor: 1, gonderildi: 1, bitti: 0, hata: 1, iptal: 0, diger: 0 });
    assert.deepEqual(doluSonuc.havuz.isciler['Mac-GM'], { bekliyor: 1, gonderildi: 0, bitti: 0, hata: 0, iptal: 0, diger: 0 });
    assert.deepEqual(doluSonuc.havuz.isciler['Mac-CX'], { bekliyor: 0, gonderildi: 0, bitti: 1, hata: 0, iptal: 0, diger: 0 });
    assert.deepEqual(doluSonuc.havuz.enEskiBekleyen, { id: 'h-1', baslik: 'Eski bekleyen iş', bekleyenDakika: 42 });
  } finally {
    fs.rmSync(kok, { recursive: true, force: true });
  }
});

test('iş havuzu satırı, işçi kartı sayacı ve 30 dk sarı vurgu eşiği', async () => {
  const { isciKartlari, havuzDurumu, HAVUZ_ESIK_DK } = await yukle();
  const { kartHtml, havuzSatirHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);
  const ekran = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'ekranlar', 'isciler.js')).href);
  assert.equal(HAVUZ_ESIK_DK, 30);
  assert.equal(ekran.havuzSatirHtml, havuzSatirHtml);

  // Havuz null iken üst satır ve kart sayacı çizilmez
  assert.equal(havuzDurumu(null), null);
  assert.equal(havuzSatirHtml(null), '');
  const bosKartlar = isciKartlari({ simdi: SIMDI, cihazlar: [cihaz('Mac'), cihaz('Mac-2')], havuz: null });
  assert.equal(bosKartlar.havuz, null);
  assert.equal(bosKartlar.isciler.find(k => k.id === 'Mac-2').havuz, null);
  assert.doesNotMatch(kartHtml(bosKartlar.isciler.find(k => k.id === 'Mac-2'), SIMDI), /is-kart-havuz/);

  // En eski bekleyen <= 30 dk (20 dk ve tam 30 dk): sarı vurgu yok
  const havuz30 = {
    toplam: 4,
    durumlar: { bekliyor: 2, gonderildi: 1, bitti: 1, hata: 0, diger: 0 },
    isciler: {
      'Mac-2': { bekliyor: 2, gonderildi: 1, bitti: 0, hata: 0, diger: 0 },
      'Mac-CX': { bekliyor: 0, gonderildi: 0, bitti: 1, hata: 0, diger: 0 },
    },
    enEskiBekleyen: { id: '1', baslik: 'Sınırda bekleyen', bekleyenDakika: 30 },
  };
  const r30 = isciKartlari({ simdi: SIMDI, cihazlar: [cihaz('Mac'), cihaz('Mac-2'), cihaz('Mac-CX')], havuz: havuz30 });
  assert.equal(r30.havuz.vurgu, false, 'tam 30 dk: henüz 30 dk geçmedi');
  const satir30 = havuzSatirHtml(r30.havuz);
  assert.match(satir30, /İş havuzu/);
  assert.match(satir30, /Bekliyor <b>2<\/b>/);
  assert.match(satir30, /Gönderildi <b>1<\/b>/);
  assert.match(satir30, /Bitti <b>1<\/b>/);
  assert.match(satir30, /Hata <b>0<\/b>/);
  assert.match(satir30, /En eski bekleyen: Sınırda bekleyen \(30 dk\)/);
  assert.doesNotMatch(satir30, /sari/, '30 dk için sarı vurgu olmamalı');

  // En eski bekleyen > 30 dk (31 dk): sarı vurgu aktif
  const havuz31 = {
    ...havuz30,
    enEskiBekleyen: { id: '1', baslik: 'Geciken iş', bekleyenDakika: 31 },
  };
  const r31 = isciKartlari({ simdi: SIMDI, cihazlar: [cihaz('Mac'), cihaz('Mac-2'), cihaz('Mac-CX')], havuz: havuz31 });
  assert.equal(r31.havuz.vurgu, true, "31 dk > 30 dk: sarı vurgu aktif");
  const satir31 = havuzSatirHtml(r31.havuz);
  assert.match(satir31, /class="is-havuz sari uyari"/);
  assert.match(satir31, /class="is-havuz-eski sari vurgu">En eski bekleyen: Geciken iş \(31 dk\)<\/span>/);

  // İşçi kartlarında küçük sayaç; yönetici kartında yok
  assert.equal(r31.yonetici.havuz, null);
  assert.doesNotMatch(kartHtml(r31.yonetici, SIMDI), /is-kart-havuz/);
  const mac2Kart = r31.isciler.find(k => k.id === 'Mac-2');
  assert.deepEqual(mac2Kart.havuz, { bekliyor: 2, gonderildi: 1, bitti: 0, hata: 0 });
  const mac2Html = kartHtml(mac2Kart, SIMDI);
  assert.match(mac2Html, /is-kart-havuz/);
  assert.match(mac2Html, /2 bekliyor · 1 gönderildi · 0 bitti · 0 hata/);
  const agKart = r31.isciler.find(k => k.id === 'Mac-GM');
  assert.deepEqual(agKart.havuz, { bekliyor: 0, gonderildi: 0, bitti: 0, hata: 0 });
  assert.match(kartHtml(agKart, SIMDI), /0 bekliyor · 0 gönderildi · 0 bitti · 0 hata/);
});

test('kota kalan dönüşümü, renk ölçeği eşik sınırları (80/60/40/20) ve isci-kart / kullanim-paneli çıktıları', async () => {
  const { isciKartlari } = await yukle();
  const { kotaKalan, kotaRenk } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'kota-renk.js')).href);
  const { kartHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);
  const { pencereHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'kullanim-paneli.js')).href);

  // Kalan dönüşümü (100 - yuzde, 0..100 sıkıştırma)
  assert.equal(kotaKalan(0), 100);
  assert.equal(kotaKalan(21), 79);
  assert.equal(kotaKalan(79), 21);
  assert.equal(kotaKalan(100), 0);
  assert.equal(kotaKalan(140), 0);
  assert.equal(kotaKalan(-10), 100);

  // Renk ölçeği eşik sınırları (80/60/40/20 tam değerleri ve komşuları)
  assert.equal(kotaRenk(100), 'koyu-yesil');
  assert.equal(kotaRenk(81), 'koyu-yesil', '> 80 koyu yeşil');
  assert.equal(kotaRenk(80), 'acik-yesil', '80 tam değeri: %60–80 açık yeşil');
  assert.equal(kotaRenk(60), 'acik-yesil', '60 tam değeri: %60–80 açık yeşil');
  assert.equal(kotaRenk(59), 'sari');
  assert.equal(kotaRenk(40), 'sari', '40 tam değeri: %40–60 sarı');
  assert.equal(kotaRenk(39), 'turuncu');
  assert.equal(kotaRenk(20), 'turuncu', '20 tam değeri: %20–40 turuncu');
  assert.equal(kotaRenk(19), 'kirmizi', '< 20 kırmızı');
  assert.equal(kotaRenk(0), 'kirmizi');

  // isci-kart: %21 kullanılan → "%79 kaldı" metni, data-y="79", açık yeşil sınıfı; haftalık hedef çizgisi kalan ölçeğinde (100 - 46 = 54)
  const r = isciKartlari({
    simdi: SIMDI,
    cihazlar: [cihaz('Mac-2', { hesap: 'Claude Teams', makine: 'Mac' })],
    kota: [
      olcum('Mac-2', '5s', 21),
      olcum('Mac-2', 'hafta', 85, { sifirlanma: SIMDI + 3.5 * GUN }),
    ],
  });
  const mac2 = r.isciler.find(k => k.id === 'Mac-2');
  const html = kartHtml(mac2, SIMDI);
  assert.match(html, /class="is-deger acik-yesil">%79 kaldı<\/span>/);
  assert.match(html, /class="is-dolgu acik-yesil" data-y="79"/);
  assert.match(html, /class="is-deger kirmizi">%15 kaldı<\/span>/);
  assert.match(html, /class="is-dolgu kirmizi" data-y="15"/);
  assert.match(html, /class="is-hedef" data-sol="54"/, 'hedef çizgisi 100 - 46 = 54 konumunda');
  assert.match(html, /Olması gereken: %54 kaldı \(hedef kalan %8\)/);

  // Alt köşe kullanım paneli: aynı renk ölçeğini kullanır, eski "kritik" sınıfı yok
  const p90 = pencereHtml('5 saatlik', { yuzde: 10, sifirlanma: SIMDI + SA }, SIMDI);
  assert.match(p90, /class="kp-deger koyu-yesil">%90 kaldı<\/span>/);
  assert.match(p90, /class="kp-cubuk koyu-yesil"><i data-y="90"><\/i><\/div>/);
  const p10 = pencereHtml('Haftalık', { yuzde: 90, sifirlanma: SIMDI + SA }, SIMDI);
  assert.match(p10, /class="kp-deger kirmizi">%10 kaldı<\/span>/);
  assert.match(p10, /class="kp-cubuk kirmizi"><i data-y="10"><\/i><\/div>/);
  assert.doesNotMatch(p10, /kritik/);
});





test('yönetici satırı: makine adı menüdeki adla gösterilir, devir yoksa satır yok', async () => {
  const { yoneticiMetni } = await yukle();
  const ad = { hesap1: 'Claude Max', ekhesap: 'Claude Teams', gemini: 'Gemini', codex: 'Codex' };
  const t = (k, p) => k.startsWith('masaustu.devir.hesap.') ? ad[k.split('.').pop()] : `Yönetici: ${p.hesap}`;
  const z = '2026-10-20T11:32:00Z';
  assert.equal(yoneticiMetni({ hesap: 'Mac-2', zaman: z }, t), 'Yönetici: Claude Teams');
  assert.equal(yoneticiMetni({ hesap: 'Mac-GM', zaman: z }, t), 'Yönetici: Gemini');
  assert.equal(yoneticiMetni({ hesap: 'Mac-CX', zaman: z }, t), 'Yönetici: Codex');
  assert.equal(yoneticiMetni({ hesap: 'Mac', zaman: z }, t), 'Yönetici: Claude Max');
  assert.equal(yoneticiMetni({ hesap: 'Baska', zaman: z }, t), 'Yönetici: Baska');
  assert.equal(yoneticiMetni({ hesap: 'Mac' }, t), '');
  assert.equal(yoneticiMetni({ hesap: 'Mac', zaman: 'bozuk' }, t), '');
  assert.equal(yoneticiMetni(null, t), '');
});

test('işçi kartlarında bugünkü token: yerel/havuz-ozet hesabını kullanır, ölçüm yoksa satır çizmez ve sıfır uydurmaz', async () => {
  const { isciKartlari } = await yukle();
  const { kartHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'isciler-bugun-token-'));
  try {
    const kayitlar = [
      {
        id: 't-1',
        baslik: 'Bugünkü ilk iş',
        kime: 'Mac-2',
        durum: 'bitti',
        tamamlanma: new Date(SIMDI - 15 * DK).toISOString(),
        token: { girdi: 1000, onbellek_okuma: 120000, onbellek_yazma: 3000, cikti: 1000, toplam: 125000 },
      },
      {
        id: 't-2',
        baslik: 'Bugünkü ikinci iş',
        kime: 'Mac-2',
        durum: 'bitti',
        tamamlanma: new Date(SIMDI - 5 * DK).toISOString(),
        token: { girdi: 500, onbellek_okuma: 56000, onbellek_yazma: 0, cikti: 500, toplam: 57000 },
      },
      {
        id: 't-dun',
        baslik: 'Dünkü iş',
        kime: 'Mac-CX',
        durum: 'bitti',
        tamamlanma: new Date(SIMDI - 2 * GUN).toISOString(),
        token: { girdi: 100, onbellek_okuma: 0, onbellek_yazma: 0, cikti: 100, toplam: 200 },
      },
      {
        id: 't-tokensiz',
        baslik: 'Tokensiz iş',
        kime: 'Mac-GM',
        durum: 'bitti',
        tamamlanma: new Date(SIMDI - 5 * DK).toISOString(),
      },
    ];
    fs.writeFileSync(path.join(kok, 'havuz.json'), JSON.stringify(kayitlar, null, 2), 'utf8');
    const havuz = isciler.havuzOzeti(kok, SIMDI);
    const r = isciKartlari({
      simdi: SIMDI,
      cihazlar: [cihaz('Mac'), cihaz('Mac-2'), cihaz('Mac-CX'), cihaz('Mac-GM')],
      havuz,
    });
    const mac2 = r.isciler.find(k => k.id === 'Mac-2');
    const cx = r.isciler.find(k => k.id === 'Mac-CX');
    const ag = r.isciler.find(k => k.id === 'Mac-GM');
    assert.equal(mac2.bugunToken, 182000);
    assert.equal(cx.bugunToken, null, 'dünkü iş bugünkü tokena katılmaz, sıfır uydurulmaz');
    assert.equal(ag.bugunToken, null, 'ölçüm yoksa null kalır');
    assert.match(kartHtml(mac2, SIMDI), /data-yuva-token="Mac-2">Bugün: 182k token<\/div>/);
    assert.doesNotMatch(kartHtml(cx, SIMDI), /data-yuva-token/);
    assert.doesNotMatch(kartHtml(ag, SIMDI), /data-yuva-token/);
  } finally {
    fs.rmSync(kok, { recursive: true, force: true });
  }
});

test('işçiyi havuzda aç/kapat: anahtar çizimi, kapalı kartın solukluğu/uyarısı, ayar.havuz_kapali_isciler güncellemesi ve havuzOzet entegrasyonu', async () => {
  const { isciKartlari } = await yukle();
  const { kartHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'isciler-ac-kapa-'));
  try {
    fs.writeFileSync(path.join(kok, 'ayar.json'), JSON.stringify({ sunucu: 'https://ornek.invalid', vites_kip: 'otomatik' }));
    fs.writeFileSync(path.join(kok, 'havuz.json'), JSON.stringify([
      { id: 'is-1', baslik: 'Açık işçiye iş', kime: 'Mac-2', durum: 'bekliyor', eklenme: new Date(SIMDI - 5 * DK).toISOString() },
    ]));

    // Geçersiz işçi adı reddedilir (dagitici.IS denetimi)
    assert.throws(() => isciler.isciHavuzAyarla({ dizin: kok, isci: 'Mac', acik: false }), /invalid pool worker/);
    assert.throws(() => isciler.isciHavuzAyarla({ dizin: kok, isci: 'Win-2', acik: false }), /invalid pool worker/);

    // Mac-OC kartı kapatılır (iki yuvası da: Mac-OC ve Win-OC); Mac-GM kapatılır
    const k1 = isciler.isciHavuzAyarla({ dizin: kok, isci: 'Mac-OC', acik: false });
    assert.deepEqual(k1.havuz_kapali_isciler, ['Mac-OC', 'Win-OC']);
    const k2 = isciler.isciHavuzAyarla({ dizin: kok, isci: 'Mac-GM', acik: false });
    assert.deepEqual(k2.havuz_kapali_isciler, ['Mac-OC', 'Win-OC', 'Mac-GM']);
    const ayar1 = JSON.parse(fs.readFileSync(path.join(kok, 'ayar.json'), 'utf8'));
    assert.equal(ayar1.sunucu, 'https://ornek.invalid', 'mevcut ayar alanları korunur');
    assert.deepEqual(ayar1.havuz_kapali_isciler, ['Mac-OC', 'Win-OC', 'Mac-GM']);

    // havuzOzeti ve olustur kapalı işçileri havuzOzet'e iletir
    const veri = {
      DEPO: kok,
      AYAR_DIZINI: kok,
      kurulu: () => true,
      ayarOku: () => JSON.parse(fs.readFileSync(path.join(kok, 'ayar.json'), 'utf8')),
      ozet: async () => ({ simdi: SIMDI, cihazlar: [cihaz('Mac'), cihaz('Mac-2'), cihaz('Mac-GM'), cihaz('Mac-OC')], hesaplar: { liste: [] }, gorevler: [] }),
    };
    const veriSonuc = await isciler.olustur({ veri, kota: async () => [] })();
    assert.deepEqual(veriSonuc.havuzKapaliIsciler, ['Mac-OC', 'Mac-GM']);
    assert.deepEqual(veriSonuc.havuz.kapaliIsciler, ['Mac-OC', 'Mac-GM']);
    assert.deepEqual(veriSonuc.havuz.isciler['Mac-OC'], { bekliyor: 0, gonderildi: 0, bitti: 0, hata: 0, iptal: 0, diger: 0 });

    const r = isciKartlari(veriSonuc);
    const mac2 = r.isciler.find(k => k.id === 'Mac-2');
    const ag = r.isciler.find(k => k.id === 'Mac-GM');
    assert.equal(mac2.havuzKapali, false);
    assert.equal(mac2.havuzAcik, true);
    assert.equal(ag.havuzKapali, true);
    assert.equal(ag.havuzAcik, false);
    assert.equal(r.yonetici.havuzIscisi, false);

    const mac2Html = kartHtml(mac2, SIMDI);
    assert.match(mac2Html, /data-isci-havuz="Mac-2" data-havuz-acik="true"/);
    assert.match(mac2Html, /Havuz: açık/);
    assert.doesNotMatch(mac2Html, /havuz-kapali/);
    assert.doesNotMatch(mac2Html, /Havuz kapalı — iş gönderilmiyor/);

    const agHtml = kartHtml(ag, SIMDI);
    assert.match(agHtml, /class="is-kart d-bosta havuz-kapali soluk"/);
    assert.match(agHtml, /data-isci-havuz="Mac-GM" data-havuz-acik="false"/);
    assert.match(agHtml, /Havuz: kapalı/);
    assert.match(agHtml, /Havuz kapalı — iş gönderilmiyor/);

    assert.doesNotMatch(kartHtml(r.yonetici, SIMDI), /data-isci-havuz/);

    // Havuz iş satırında görevin makine etiketi ("Mac") yer alır
    const { havuzIsSatirHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);
    assert.match(havuzIsSatirHtml(veriSonuc.havuz.isler[0]), /data-havuz-makine="Mac">Mac<\/span>/);
    assert.match(havuzIsSatirHtml({ id: 'is-w', baslik: 'Win işi', isci: 'Win-2', durum: 'gonderildi' }), /data-havuz-makine="Win">Win<\/span>/);

    // Mac-OC yeniden açılır
    const k3 = isciler.isciHavuzAyarla({ dizin: kok, isci: 'Mac-OC', acik: true });
    assert.deepEqual(k3.havuz_kapali_isciler, ['Mac-GM']);
  } finally {
    fs.rmSync(kok, { recursive: true, force: true });
  }
});

test('Mac-OC2 kartı: yalnız çevrimiçiyken "OpenCode 2" adıyla görünür, kendi sayacını ve modelini kullanır; ana ayardaki opencodeModel yalnız Mac-OC\'ye gider; boşken çizilmez', async () => {
  const { isciKartlari, VARSAYILAN_OC2_MODEL } = await yukle();
  const r = isciKartlari({
    simdi: SIMDI,
    cihazlar: [cihaz('Mac-OC', { hesap: 'OpenCode', makine: 'Mac' }), cihaz('Mac-OC2', { hesap: 'OpenCode', makine: 'Mac' })],
    opencodeModel: 'opencode/glm-5.3-flash-free',
    kota: [{
      hesap: 'Mac-OC2', kaynak: 'opencode-sayac', pencere: 'gun', yuzde: 1, istekSayisi: 7, toplamIstek: 9, gunlukSinir: 1000,
      saglayicilar: { openrouter: 7, opencode: 2 }, sonModel: 'openrouter/deepseek/deepseek-v4.1-flash',
      sifirlanma: SIMDI + 6 * SA, okunma: SIMDI - DK, tahmini: false,
    }],
    havuz: { toplam: 0, durumlar: {}, isciler: {} },
  });
  const oc1 = r.isciler.find(k => k.id === 'Mac-OC'), oc2 = r.isciler.find(k => k.id === 'Mac-OC2');
  assert.equal(oc2.ad, 'OpenCode 2');
  assert.equal(oc2.tur, 'opencode');
  assert.equal(oc2.enCok, 2);
  assert.equal(oc2.model, 'openrouter/deepseek/deepseek-v4.1-flash');
  assert.equal(oc2.gunlukIstek, 9);
  assert.deepEqual(oc2.saglayicilar, { openrouter: 7, opencode: 2 });
  assert.equal(oc2.kota.uzun.pencere, 'gun');
  assert.equal(oc2.havuzIscisi, true);
  assert.equal(oc1.model, 'opencode/glm-5.3-flash-free');
  assert.equal(oc1.gunlukIstek, 0);

  const bos = isciKartlari({ simdi: SIMDI, cihazlar: [] });
  assert.equal(bos.isciler.find(k => k.id === 'Mac-OC2'), undefined, 'çevrimdışı/boş Mac-OC2 kartı çizilmez');
});

test('tek OpenCode kartı: Win-OC, Mac-OC kartının ikinci yuvası; "OpenCode 2" yok, Win-OC kendi sayacını kullanır', async () => {
  const { isciKartlari } = await yukle();
  const girdi = {
    simdi: SIMDI,
    cihazlar: [cihaz('Mac-OC', { hesap: 'OpenCode', makine: 'Mac' }), cihaz('Win-OC', { hesap: 'OpenCode 2', makine: 'Win' })],
    opencodeModel: 'opencode/glm-5.3-flash-free',
    opencodeSayac: { opencode: 4 },
    kota: [{
      hesap: 'Win-OC', kaynak: 'opencode-sayac', pencere: 'gun', yuzde: 1, istekSayisi: 7, toplamIstek: 9, gunlukSinir: 1000,
      saglayicilar: { openrouter: 7, opencode: 2 }, sonModel: 'openrouter/deepseek/deepseek-v4.1-flash',
      sifirlanma: SIMDI + 6 * SA, okunma: SIMDI - DK, tahmini: false,
    }],
  };
  const r = isciKartlari(girdi);
  assert.equal(r.isciler.filter(k => k.tur === 'opencode' && !['Mac-OR', 'Mac-Yerel'].includes(k.id)).length, 1, 'Mac-Yerel kendi kartında, hesaplanmış OpenCode yuvaları tek kartta');
  const oc = r.isciler.find(k => k.id === 'Mac-OC');
  assert.deepEqual(oc.yuvalar, ['Mac-OC', 'Win-OC']);
  assert.equal(oc.ad, 'OpenCode', 'Win-OC yuvası eski "OpenCode 2" adını getirse de kart OpenCode');
  assert.deepEqual(oc.acikMakineler, ['Mac', 'Win']);
  // Mac-OC çevrimiçi: ana ayardaki model ve sayaç Mac-OC'nindir, Win-OC'nin kaydı ona yazılmaz.
  assert.equal(oc.model, 'opencode/glm-5.3-flash-free');
  assert.equal(oc.gunlukIstek, 4, 'Mac-OC kendi (ana ayar) sayacını gösterir, Win-OC kaydının 9\'u değil');
  // Yalnız Win-OC çevrimiçi: kart Win-OC'nin kendi sayacını ve modelini gösterir; ana ayar Win-OC'ye yazılmaz.
  const yalnizWin = isciKartlari({ ...girdi, cihazlar: [cihaz('Win-OC', { hesap: 'OpenCode 2', makine: 'Win' })] }).isciler.find(k => k.id === 'Mac-OC');
  assert.equal(yalnizWin.durum, 'bosta');
  assert.equal(yalnizWin.model, 'openrouter/deepseek/deepseek-v4.1-flash');
  assert.equal(yalnizWin.gunlukIstek, 9);
  assert.deepEqual(yalnizWin.saglayicilar, { openrouter: 7, opencode: 2 });
  assert.notEqual(yalnizWin.model, 'opencode/glm-5.3-flash-free');
  // Mac-OC havuzda kapalı, Win-OC açık: kart kapalı görünmez; ikisi de kapalıysa kapalı.
  const kismi = isciKartlari({ ...girdi, kapaliIsciler: ['Mac-OC'] }).isciler.find(k => k.id === 'Mac-OC');
  assert.equal(kismi.havuzKapali, false);
  const tam = isciKartlari({ ...girdi, kapaliIsciler: ['Mac-OC', 'Win-OC'] }).isciler.find(k => k.id === 'Mac-OC');
  assert.equal(tam.havuzKapali, true);
});

test('Mac-OR kartı: "OpenRouter" adıyla görünür, kendi günlük sayacını kullanır; ana ayardaki opencodeModel ona gitmez', async () => {
  const { isciKartlari, VARSAYILAN_OC_MODEL, VARSAYILAN_OC1_MODEL } = await yukle();
  const r = isciKartlari({
    simdi: SIMDI,
    cihazlar: [cihaz('Mac-OR', { hesap: 'OpenCode', makine: 'Mac' })],
    opencodeModel: 'opencode/glm-5.3-flash-free',
    kota: [{
      hesap: 'Mac-OR', kaynak: 'opencode-sayac', pencere: 'gun', yuzde: 40, istekSayisi: 400, toplamIstek: 400, gunlukSinir: 1000,
      saglayicilar: { openrouter: 400 }, sifirlanma: SIMDI + 6 * SA, okunma: SIMDI - DK, tahmini: false,
    }],
    havuz: { toplam: 0, durumlar: {}, isciler: {} },
  });
  const or = r.isciler.find(k => k.id === 'Mac-OR');
  assert.equal(or.ad, 'OpenRouter', 'sunucunun genel "OpenCode" adı OpenRouter kartını ezmez');
  assert.equal(or.tur, 'opencode');
  assert.equal(or.model, VARSAYILAN_OC_MODEL);
  assert.equal(or.gunlukIstek, 400);
  assert.equal(or.kota.uzun.pencere, 'gun');
  assert.equal(or.havuzIscisi, true);
  const bos = isciKartlari({ simdi: SIMDI, cihazlar: [] }).isciler;
  assert.equal(bos.find(k => k.id === 'Mac-OR').durum, 'cevrimdisi');
  assert.equal(bos.find(k => k.id === 'Mac-OC').model, VARSAYILAN_OC1_MODEL, 'Mac-OC varsayılanı Zen ücretsizi');
});

test('OpenCode ve OpenCode 2 kredi göstergesi: kalan/bugün harcanan/ücretli istek, $2 altı uyarı rengi, okunamadı durumu ve Claude Teams havuzda kapalı görünümü', async () => {
  const { isciKartlari } = await yukle();
  const { kartHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);
  const r = isciKartlari({
    simdi: SIMDI,
    cihazlar: [
      cihaz('Mac', { hesap: 'Claude Max', makine: 'Mac' }),
      cihaz('Mac-2', { hesap: 'Claude Teams', makine: 'Mac' }),
      cihaz('Win-2', { hesap: 'Claude Teams', makine: 'Win' }),
      cihaz('Mac-OC', { hesap: 'OpenCode', makine: 'Mac' }),
      cihaz('Mac-OC2', { hesap: 'OpenCode 2', makine: 'Mac' }),
    ],
    havuzKapaliIsciler: ['Mac-2'],
    kota: [
      {
        hesap: 'Mac-OC', kaynak: 'opencode-sayac', pencere: 'gun', yuzde: 5,
        istekSayisi: 50, toplamIstek: 50, ucretliIstek: 0, gunlukSinir: 1000,
        saglayicilar: { openrouter: 50 }, sonModel: 'opencode/deepseek-v4.1-flash-free',
        kredi: { durum: 'olculdu', kalan: 6.4, bugunHarcanan: 0.15, ucretliIstek: 0, uyari: false },
      },
      {
        hesap: 'Mac-OC2', kaynak: 'opencode-sayac', pencere: 'gun', yuzde: 2,
        istekSayisi: 20, toplamIstek: 20, ucretliIstek: 2, gunlukSinir: 1000,
        saglayicilar: { openrouter: 20 }, sonModel: 'openrouter/deepseek/deepseek-v4.1-flash',
        kredi: { durum: 'olculdu', kalan: 1.45, bugunHarcanan: 0.35, ucretliIstek: 2, uyari: true },
      },
      { hesap: 'Mac-Yerel', kaynak: 'yerel', pencere: 'yerel', yuzde: 0, okunma: SIMDI, tahmini: false },
    ],
  });

  // 1) Hesap başına tek kart (Claude Teams Mac-2 + Win-2 birleşik), OpenCode 2 ayrı kart, Claude Teams havuzda kapalı
  assert.deepEqual(r.isciler.map(k => k.id), ['Mac-2', 'Mac-CX', 'Mac-GM', 'Mac-OC', 'Mac-OC2', 'Mac-OR', 'Mac-Yerel']);
  const yerel = r.isciler.find(k => k.id === 'Mac-Yerel');
  assert.equal(yerel.ad, 'Yerel model');
  assert.equal(yerel.kredi, undefined, 'yerel model kartında kredi satırı bulunmaz');
  assert.equal(yerel.kota.uzun.yuzde, 0, 'yerel kotası sıfır olarak gösterilir');
  assert.doesNotMatch(kartHtml(yerel, SIMDI), /is-oc-kredi/);
  const mac2 = r.isciler.find(k => k.id === 'Mac-2');
  assert.equal(mac2.havuzKapali, true);
  assert.match(kartHtml(mac2, SIMDI), /havuz-kapali soluk/);
  assert.match(kartHtml(mac2, SIMDI), /Havuz: kapalı/);

  // 2) OpenCode (Mac-OC): kredi >= $2 → uyarı rengi yok, sade tek satır
  const oc1 = r.isciler.find(k => k.id === 'Mac-OC');
  assert.equal(oc1.kredi.kalan, 6.4);
  assert.equal(oc1.kredi.bugunHarcanan, 0.15);
  assert.equal(oc1.kredi.uyari, false);
  const oc1Html = kartHtml(oc1, SIMDI);
  assert.doesNotMatch(oc1Html, /kredi-uyari/);
  assert.match(oc1Html, /data-oc-kredi="Mac-OC">Kredi: \$6\.40 kaldı · bugün \$0\.15 harcandı · 0 ücretli istek<\/div>/);

  // 3) OpenCode 2 (Mac-OC2): kredi < $2 → kart ve satır uyarı rengi alır
  const oc2 = r.isciler.find(k => k.id === 'Mac-OC2');
  assert.equal(oc2.kredi.kalan, 1.45);
  assert.equal(oc2.kredi.uyari, true);
  assert.equal(oc2.ucretliIstek, 2);
  const oc2Html = kartHtml(oc2, SIMDI);
  assert.match(oc2Html, /class="is-kart d-bosta kredi-uyari"/);
  assert.match(oc2Html, /class="is-oc-kredi uyari" data-oc-kredi="Mac-OC2">Kredi: \$1\.45 kaldı · bugün \$0\.35 harcandı · 2 ücretli istek<\/div>/);

  // 4) Kredi okunamazsa uydurmaz, "Kredi okunamadı" yazar
  const okunamadiKart = isciKartlari({
    simdi: SIMDI,
    cihazlar: [cihaz('Mac-OC', { hesap: 'OpenCode', makine: 'Mac' })],
    kota: [{ hesap: 'Mac-OC', kaynak: 'opencode-sayac', pencere: 'gun', yuzde: 0, kredi: { durum: 'okunamadi' } }],
  }).isciler.find(k => k.id === 'Mac-OC');
  assert.equal(okunamadiKart.kredi.durum, 'okunamadi');
  const okunamadiHtml = kartHtml(okunamadiKart, SIMDI);
  assert.match(okunamadiHtml, /class="is-oc-kredi okunamadi" data-oc-kredi="Mac-OC">Kredi okunamadı<\/div>/);
});

test('yuva kimliği ile eşleşme: sunucu hesabı adı "Rastgele Ad" olsa bile kota ve oturum doğru karta gider, kartta "Rastgele Ad" görünür ve havuz aç/kapa çalışır', async () => {
  const { isciKartlari, isciSatirlari, hesapBul } = await yukle();
  const { kartHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'isciler-rastgele-ad-'));
  try {
    fs.writeFileSync(path.join(kok, 'ayar.json'), JSON.stringify({ sunucu: 'https://ornek.invalid' }));
    const hesaplar = [
      {
        id: 'h-yonetici', ad: 'Özel Yönetici', tur: 'claude', yuvalar: ['Mac', 'Win'],
        bes: { yuzde: 18, sifirlanma: SIMDI + 2 * SA, zaman: SIMDI - 2 * DK },
        yedi: { yuzde: 41, sifirlanma: SIMDI + 4 * GUN, zaman: SIMDI - 2 * DK },
        zaman: SIMDI - 2 * DK,
      },
      {
        id: 'h-isci', ad: 'Rastgele Ad', tur: 'claude', yuvalar: ['Mac-2', 'Win-2'],
        bes: { yuzde: 33, sifirlanma: SIMDI + 2 * SA, zaman: SIMDI - 4 * DK },
        yedi: { yuzde: 64, sifirlanma: SIMDI + 3 * GUN, zaman: SIMDI - 4 * DK },
        zaman: SIMDI - 4 * DK,
      },
    ];
    const cihazlar = [
      cihaz('Mac', { hesap: 'Özel Yönetici', makine: 'Mac' }),
      cihaz('Mac-2', { hesap: 'Rastgele Ad', makine: 'Mac' }),
      cihaz('Win-2', { hesap: 'Rastgele Ad', makine: 'Win' }),
    ];
    const gorevler = [
      gorev('g-1', 'Mac-2', { baslik: 'Mac işi', model: 'sonnet', olusma: SIMDI - 6 * DK }),
      gorev('g-2', 'Win-2', { baslik: 'Win işi', model: 'opus', olusma: SIMDI - 3 * DK }),
    ];

    assert.equal(hesapBul({ id: 'Mac-2', yuvalar: ['Mac-2', 'Win-2'] }, [], hesaplar)?.ad, 'Rastgele Ad', 'önce yuva kesişimiyle eşleşir');
    assert.equal(hesapBul({ id: 'Mac-2', yuvalar: ['Mac-2', 'Win-2'] }, cihazlar, [{ id: 'h-isci', ad: 'Rastgele Ad' }])?.id, 'h-isci', 'yuva dizisi yoksa yedek olarak adla eşleşir');

    // Havuz aç/kapa hem kart id (Mac-2) hem de sunucudaki hesap adıyla ("Rastgele Ad") çalışır
    const kapa = isciler.isciHavuzAyarla({ dizin: kok, isci: 'Mac-2', acik: false });
    assert.deepEqual(kapa.havuz_kapali_isciler, ['Mac-2']);

    const r = isciKartlari({
      simdi: SIMDI,
      cihazlar,
      hesaplar,
      gorevler,
      kota: [],
      havuzKapaliIsciler: kapa.havuz_kapali_isciler,
    });

    assert.equal(r.yonetici.id, 'Mac');
    assert.equal(r.yonetici.ad, 'Özel Yönetici');
    assert.equal(r.yonetici.kota.bes.yuzde, 18);
    assert.equal(r.yonetici.kota.uzun.yuzde, 41);

    const mac2 = r.isciler.find(k => k.id === 'Mac-2');
    assert.equal(mac2.ad, 'Rastgele Ad');
    assert.equal(mac2.kota.bes.yuzde, 33);
    assert.equal(mac2.kota.uzun.yuzde, 64);
    assert.deepEqual(mac2.oturumlar.map(o => o.id), ['g-1', 'g-2']);
    assert.equal(mac2.havuzKapali, true);
    assert.equal(mac2.havuzAcik, false);

    const html = kartHtml(mac2, SIMDI);
    assert.match(html, /<b>Rastgele Ad<\/b>/);
    assert.match(html, /data-isci-havuz="Mac-2" data-havuz-acik="false"/);

    const solSatir = isciSatirlari(r).find(s => s.id === 'Mac-2');
    assert.equal(solSatir.ad, 'Rastgele Ad');
    assert.equal(solSatir.oturumSayisi, 2);

    // Sunucu hesap adıyla da yeniden açılabilir
    const ac = isciler.isciHavuzAyarla({ dizin: kok, isci: 'Rastgele Ad', hesaplar, acik: true });
    assert.deepEqual(ac.havuz_kapali_isciler, []);
  } finally {
    fs.rmSync(kok, { recursive: true, force: true });
  }
});

test('OpenCode kartında çalışan işler satırında kullanılan model kısa adla görünür (ücretsiz ve ücretli)', async () => {
  const { isciKartlari, opencodeModelBilgisi } = await yukle();
  const { kartHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);

  assert.deepEqual(opencodeModelBilgisi('opencode/deepseek-v4.1-flash-free'), { ad: 'DeepSeek Flash', ucretli: false, etiket: 'DeepSeek Flash (ücretsiz)' });
  assert.deepEqual(opencodeModelBilgisi('openrouter/thinkingmachines/inkling-small:free'), { ad: 'Inkling', ucretli: false, etiket: 'Inkling (ücretsiz)' });
  assert.deepEqual(opencodeModelBilgisi('openrouter/deepseek/deepseek-v4.1-flash'), { ad: 'DeepSeek Flash', ucretli: true, etiket: 'DeepSeek Flash · ücretli' });

  const r = isciKartlari({
    simdi: SIMDI,
    cihazlar: [cihaz('Mac-OC', { hesap: 'OpenCode', makine: 'Mac' })],
    gorevler: [
      gorev('g-oc-a', 'Mac-OC', { baslik: 'Yuva A işi', olusma: SIMDI - 3 * DK }),
      gorev('g-oc-b', 'Mac-OC', { baslik: 'Yuva B işi', olusma: SIMDI - 2 * DK }),
    ],
    kota: [{
      hesap: 'Mac-OC',
      kaynak: 'opencode-sayac',
      pencere: 'gun',
      yuzde: 2,
      istekSayisi: 4,
      toplamIstek: 4,
      gunlukSinir: 1000,
      saglayicilar: { opencode: 2, openrouter: 2 },
      sonModel: 'openrouter/thinkingmachines/inkling-small:free',
      calisanlar: {
        'g-oc-a': { yuva: 'A', model: 'opencode/deepseek-v4.1-flash-free', ucretli: false },
        'g-oc-b': { yuva: 'B', model: 'openrouter/thinkingmachines/inkling-small:free', ucretli: false },
      },
    }],
  });
  const ocKart = r.isciler.find(k => k.id === 'Mac-OC');
  assert.equal(ocKart.enCok, 2);
  assert.equal(ocKart.oturumlar.length, 2);
  const html = kartHtml(ocKart, SIMDI);
  assert.match(html, /DeepSeek Flash \(ücretsiz\)/);
  assert.match(html, /Inkling \(ücretsiz\)/);
});

test('Windows masaüstü senaryosu (ev = C:\\Users\\ornek, path.win32): Win/Win-2/Win-GM yerel kotaları kartlarla eşleşir, kurulu olmayan Codex/OpenCode sahte %100 ya da hata üretmez, bayat yerel önbellek taze sunucu ölçümünü ezmez', async () => {
  const ko = require('../../yerel/kota-oku');
  const { isciKartlari, kotaBirlestir } = await yukle();
  const { kartHtml } = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);

  const winEv = 'C:\\Users\\ornek';
  const wp = path.win32;
  const dosyalar = new Map([
    [wp.join(winEv, '.cihaz-koprusu', 'ayar.json'), JSON.stringify({ cihaz: 'Win' })],
    [wp.join(winEv, '.cihaz-koprusu-2', 'ayar.json'), JSON.stringify({ cihaz: 'Win-2' })],
    [wp.join(winEv, '.cihaz-koprusu-ag', 'ayar.json'), JSON.stringify({ cihaz: 'Win-GM' })],
  ]);
  const sahteFs = {
    existsSync: p => dosyalar.has(p) || p === wp.join(winEv, '.claude') || p === wp.join(winEv, '.claude-ikinci') || p === wp.join(winEv, '.gemini'),
    readFileSync: p => {
      if (!dosyalar.has(p)) throw new Error('ENOENT');
      return dosyalar.get(p);
    },
  };
  const winHesaplar = ko.varsayilanHesaplar(winEv, {}, { platform: 'win32', fs: sahteFs });
  assert.equal(winHesaplar.codex, null);
  assert.deepEqual(winHesaplar.opencode, []);

  // kotaOnbellegi Windows hesaplarıyla çağrıldığında opencode veya codex için okuma yapmaz
  const okunanAnahtarlar = [];
  const onbellek = isciler.kotaOnbellegi({
    hesaplar: winHesaplar,
    saat: () => SIMDI,
    oku: async ({ hesaplar }) => {
      okunanAnahtarlar.push(Object.keys(hesaplar).filter(k => hesaplar[k] && (!Array.isArray(hesaplar[k]) || hesaplar[k].length)).join('+'));
      if (hesaplar.gemini) return ko.geminiKayitlari(null, hesaplar.gemini, SIMDI);
      return [
        // Win'de sıfırlanması geçmiş bayat .claude.json (%0 tahmini)
        { hesap: 'Win', kaynak: 'claude.json', pencere: '5s', yuzde: 0, sifirlanma: null, okunma: SIMDI - 3 * GUN, tahmini: true },
        { hesap: 'Win', kaynak: 'claude.json', pencere: 'hafta', yuzde: 0, sifirlanma: null, okunma: SIMDI - 3 * GUN, tahmini: true },
        // Win-2'de taze yerel ölçüm (%38 ve %61)
        olcum('Win-2', '5s', 38),
        olcum('Win-2', 'hafta', 61, { sifirlanma: SIMDI + 3 * GUN }),
      ];
    },
  });
  const yerel = await onbellek();
  assert.deepEqual(okunanAnahtarlar.sort(), ['claude', 'gemini'], 'Codex ve OpenCode kurulu değilken okunmaz');

  const cihazlar = [
    cihaz('Win', { hesap: 'Claude Max', makine: 'Win' }),
    cihaz('Win-2', { hesap: 'Claude Teams', makine: 'Win' }),
    cihaz('Win-GM', { hesap: 'Gemini', makine: 'Win' }),
  ];
  const sunucuHesaplar = {
    liste: [
      {
        id: 'h1', ad: 'Claude Max', tur: 'claude', cihazlar: ['Mac', 'Win'], makineler: ['Mac', 'Win'],
        bes: { yuzde: 42, sifirlanma: SIMDI + 2 * SA, zaman: SIMDI - 2 * DK },
        yedi: { yuzde: 71, sifirlanma: SIMDI + 4 * GUN, zaman: SIMDI - 2 * DK },
        zaman: SIMDI - 2 * DK,
      },
      {
        id: 'h2', ad: 'Claude Teams', tur: 'claude', cihazlar: ['Mac-2', 'Win-2'], makineler: ['Mac', 'Win'],
        bes: { yuzde: 20, sifirlanma: SIMDI + 2 * SA, zaman: SIMDI - 15 * DK },
        yedi: { yuzde: 50, sifirlanma: SIMDI + 3 * GUN, zaman: SIMDI - 15 * DK },
        zaman: SIMDI - 15 * DK,
      },
    ],
  };

  const birlesik = kotaBirlestir(yerel, { cihazlar, hesaplar: sunucuHesaplar }, SIMDI);
  const r = isciKartlari({ simdi: SIMDI, cihazlar, hesaplar: sunucuHesaplar, kota: birlesik });

  // 1) Win (Claude Max): bayat yerel %0 tahmini yerine taze sunucu ölçümü (%42 / %71) görünür
  assert.equal(r.yonetici.kota.bes.yuzde, 42);
  assert.equal(r.yonetici.kota.bes.tahmini, false);
  assert.equal(r.yonetici.kota.uzun.yuzde, 71);

  // 2) Win-2 (Claude Teams): kendi taze yerel ölçümü (%38 / %61) Mac-2 kartında görünür
  const teams = r.isciler.find(k => k.id === 'Mac-2');
  assert.equal(teams.kota.bes.yuzde, 38);
  assert.equal(teams.kota.uzun.yuzde, 61);

  // 3) Win-GM (Gemini): okunamadığında "okunamadi" durumunda kalır, kartta "okunamadı" yazar ("hata" yazmaz)
  const ag = r.isciler.find(k => k.id === 'Mac-GM');
  assert.equal(ag.kota.bes.durum, 'okunamadi');
  assert.equal(ag.kota.uzun.durum, 'okunamadi');
  const agHtml = kartHtml(ag, SIMDI);
  assert.match(agHtml, /okunamadı/);
  assert.doesNotMatch(agHtml, /hata/i);

  // 4) Kurulu olmayan Codex ve OpenCode kartları sahte %100 kaldı ya da 0/1000 göstermez
  const cx = r.isciler.find(k => k.id === 'Mac-CX');
  const oc = r.isciler.find(k => k.id === 'Mac-OC');
  assert.equal(cx.kota.bes.durum, 'okunamadi');
  assert.equal(oc.kota.uzun.durum, 'okunamadi');
  const ocHtml = kartHtml(oc, SIMDI);
  assert.doesNotMatch(ocHtml, /0\/1000/, 'kurulu olmayan OpenCode sahte 0/1000 sayacı göstermez');
  assert.doesNotMatch(ocHtml, /%100 kaldı/, 'kurulu olmayan OpenCode sahte %100 kaldı göstermez');
});

test('kendi paketi: işçi listesi yalnız görülen işçiler, genel adlar; bizim sabit kartlar (Teams, yerel model) çıkmaz', async () => {
  const { isciKartlari } = await yukle();
  const bos = isciKartlari({ simdi: SIMDI, kendi: true });
  assert.equal(bos.yonetici.ad, 'Claude');
  assert.deepEqual(bos.isciler, [], 'hiç işçi görülmediyse kart yok');
  const r = isciKartlari({ simdi: SIMDI, kendi: true, cihazlar: [cihaz('Mac'), cihaz('Mac-CX'), cihaz('Mac-2')] });
  // Kural A: kendi kipinde tek hesap; ikinci Claude yuvası görülse de kart çizilmez.
  assert.deepEqual(r.isciler.map(k => k.id), ['Mac-CX']);
  assert.equal(r.isciler[0].ad, 'Codex');
  const h = isciKartlari({ simdi: SIMDI, kendi: true, hesaplar: [{ id: 'oc', ad: 'Benim OpenCode', yuvalar: ['Mac-OC'] }] });
  assert.deepEqual(h.isciler.map(k => [k.id, k.ad]), [['Mac-OC', 'Benim OpenCode']], 'sunucuda kayıtlı hesap kart olur');
  for (const k of [...r.isciler, r.yonetici, ...h.isciler]) assert.doesNotMatch(k.ad, /Max|Teams|Inkling 2 Mini/);
  // Bizim kurulum: sabit liste ve adlar aynen.
  const b = isciKartlari({ simdi: SIMDI, yerelModelAdi: 'Yerel model (X)' });
  assert.equal(b.yonetici.ad, 'Claude Max');
  assert.deepEqual(b.isciler.map(k => k.id), ['Mac-2', 'Mac-CX', 'Mac-GM', 'Mac-OC', 'Mac-OR', 'Mac-Yerel']);
  assert.equal(b.isciler.find(k => k.id === 'Mac-2').ad, 'Claude Teams');
  assert.equal(b.isciler.at(-1).ad, 'Yerel model (X)');
});
