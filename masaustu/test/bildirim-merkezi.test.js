// Masaüstü bildirim merkezi testleri: bildirim-mantik.js (filtreleme, cihaz rozeti, eylem kararları, özet),
// ana/bildirimler.js (sunucu + yerel onay birleştirme, okundu eşitliği, doğrudan ekip imzalı onay)
// ve arayuz/ekranlar/bildirimler.js (satır HTML çizimi).

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const anaBildirimler = require('../ana/bildirimler.js');
const ekip = require('../../mcp/ekip.js');

const mantikUrl = pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'bildirim-mantik.js')).href;

test('bildirim-mantik: bütün cihazlardan bildirimleri filtreler, bekleyen onayı öne alır ve cihaz rozeti üretir', async () => {
  const {
    bildirimleriSuz,
    cihazRozetiMetni,
    cihazSecenekleri,
    bildirimEylemleri,
    bildirimOzeti,
  } = await import(mantikUrl);

  const ornekler = [
    { id: 'b1', cihaz: 'Mac', makine: 'Mac', tur: 'gorev', durum: 'bitti', okundu: true, guncel: 100 },
    { id: 'b2', cihaz: 'Mac-GM', makine: 'Mac', tur: 'onay', durum: 'bekliyor', gorevId: 'g1', okundu: false, guncel: 50 },
    { id: 'b3', cihaz: 'Windows', makine: 'Sema', tur: 'bekci', durum: 'uyari', okundu: false, guncel: 200 },
    { id: 'b4', cihaz: 'Mac-2', makine: 'Mac-2', tur: 'disk', durum: 'uyari', okundu: false, guncel: 150 },
    { id: 'b5', cihaz: 'Win-CX', makine: 'Sema', tur: 'onay', durum: 'bekliyor', izinId: 'iz1', okundu: false, guncel: 180 },
  ];

  // Bekleyen onaylar her zaman listenin en üstünde, kendi aralarında güncelliğe göre sıralanır
  const hepsi = bildirimleriSuz(ornekler, { filtre: 'hepsi', cihaz: 'hepsi' });
  assert.deepEqual(hepsi.map(x => x.id), ['b5', 'b2', 'b3', 'b4', 'b1']);

  // Filtreler
  assert.deepEqual(bildirimleriSuz(ornekler, { filtre: 'onay' }).map(x => x.id), ['b5', 'b2']);
  assert.deepEqual(bildirimleriSuz(ornekler, { filtre: 'okunmamis' }).map(x => x.id), ['b5', 'b2', 'b3', 'b4']);
  assert.deepEqual(bildirimleriSuz(ornekler, { filtre: 'hata' }).map(x => x.id), ['b3']);
  assert.deepEqual(bildirimleriSuz(ornekler, { filtre: 'uyari' }).map(x => x.id), ['b4']);
  assert.deepEqual(bildirimleriSuz(ornekler, { filtre: 'gorev' }).map(x => x.id), ['b2', 'b1']);

  // Cihaz filtresi: hem yuva adı hem makine adına göre eşleşir
  assert.deepEqual(bildirimleriSuz(ornekler, { filtre: 'hepsi', cihaz: 'Sema' }).map(x => x.id), ['b5', 'b3']);
  assert.deepEqual(bildirimleriSuz(ornekler, { filtre: 'hepsi', cihaz: 'Mac-2' }).map(x => x.id), ['b4']);

  // Cihaz rozeti metni
  assert.equal(cihazRozetiMetni({ cihaz: 'Mac', makine: 'Mac' }), 'Mac');
  assert.equal(cihazRozetiMetni({ cihaz: 'Mac-GM', makine: 'Mac' }), 'Mac-GM');
  assert.equal(cihazRozetiMetni({ cihaz: 'Win-CX', makine: 'Sema' }), 'Win-CX · Sema');

  // Cihaz seçenekleri ve özet
  const secenekler = cihazSecenekleri(ornekler, [{ ad: 'Mac-OC' }]);
  assert.ok(secenekler.some(s => s.ad === 'Mac-OC' && s.toplam === 0));
  assert.deepEqual(bildirimOzeti(ornekler), { toplam: 5, okunmamis: 4, bekleyenOnay: 2 });

  // Eylem kararları
  const gorevOnayEylem = bildirimEylemleri(ornekler[1]);
  assert.equal(gorevOnayEylem.onayla, true);
  assert.equal(gorevOnayEylem.baslatMi, true);
  assert.equal(gorevOnayEylem.hepIzin, false);
  assert.equal(gorevOnayEylem.reddet, true);

  const izinOnayEylem = bildirimEylemleri(ornekler[4]);
  assert.equal(izinOnayEylem.onayla, true);
  assert.equal(izinOnayEylem.baslatMi, false);
  assert.equal(izinOnayEylem.hepIzin, true);
  assert.equal(izinOnayEylem.reddet, true);
});

test('ana/bildirimler: sunucu ve yerel onayları birleştirir, okundu eşitler ve ekip imzasıyla doğrudan onaylar', async () => {
  const ekipHex = crypto.randomBytes(32).toString('hex');
  const ayar = {
    sunucu: 'https://kopru.ornek',
    anahtar: 'a'.repeat(64),
    cihaz: 'Windows',
    ekip: ekipHex,
  };

  const gonderilen = [];
  let okunanIstek = null;
  let onaylananIstek = null;
  const yerelCevaplar = [];
  const sohbetKararlari = [];

  const sahteIstemci = {
    async bildirimler(sorgu) {
      return {
        simdi: 1000,
        kullanici: sorgu.kullanici,
        cihazlar: [{ ad: 'Mac' }, { ad: 'Windows' }, { ad: 'Mac-2' }],
        bildirimler: [
          {
            id: 'gorev:g-1',
            kullanici: 'yerel',
            cihaz: 'Mac-2',
            tur: 'gorev',
            durum: 'bitti',
            baslik: 'Görev bitti · Mac-2',
            govde: 'Testler geçti',
            gorevId: 'g-1',
            okundu: false,
            olusma: 900,
            guncel: 950,
          },
          {
            id: 'izin:iz-uzak',
            kullanici: 'yerel',
            cihaz: 'Mac',
            tur: 'onay',
            durum: 'bekliyor',
            baslik: 'proje · Bash',
            govde: 'git status',
            izinId: 'iz-uzak',
            ozetHash: 'deadbeef'.repeat(8),
            okundu: false,
            olusma: 980,
            guncel: 980,
          },
        ],
      };
    },
    async bildirimOku(g) {
      okunanIstek = g;
      return { ok: true, degisen: 1, okundu: true };
    },
    async bildirimOnay(g) {
      onaylananIstek = g;
      return { ok: true, durum: g.karar === 'reddet' ? 'reddedildi' : 'onaylandi' };
    },
    async gorev(id) {
      return {
        id,
        kimden: 'Mac',
        kime: 'Windows',
        baslik: 'Yerel görev',
        metin: 'Deneme',
        kullanici: 'yerel',
      };
    },
  };

  const merkez = anaBildirimler.kur({
    veri: {
      kurulu: () => true,
      ayarOku: () => ayar,
      AYAR_DIZINI: '/tmp',
    },
    kullanici: () => 'yerel',
    dil: () => 'tr',
    onayListesi: () => [
      { id: 'g-yerel', kimden: 'Mac', kime: 'Windows', baslik: 'Yerel görev', metin: 'Deneme', izin: 'iz-gorev', zaman: 990 },
    ],
    onayCevapla: (id, karar) => {
      yerelCevaplar.push({ id, karar });
      return true;
    },
    calisanOzeti: () => [
      { anahtar: 's-1', oturum: 'ot-1', baslik: 'Sohbet 1', izinler: [{ id: 'iz-sohbet', ozet: 'npm test' }] },
    ],
    izinKarari: (anahtar, izinId, karar) => {
      sohbetKararlari.push({ anahtar, izinId, karar });
    },
    gonder: (kanal, veri) => gonderilen.push({ kanal, veri }),
    baglantiAl: () => sahteIstemci,
  });

  // 1. Sunucu + yerel onayların tek listede birleşmesi
  const sonuc = await merkez.liste();
  assert.equal(sonuc.kurulu, true);
  assert.equal(sonuc.bildirimler.length, 4);
  assert.equal(sonuc.bekleyenOnay, 3);

  // 2. Okundu işaretleme sunucuya iletilir ve canlı kanal tetiklenir
  await merkez.oku({ id: 'gorev:g-1' });
  assert.deepEqual(okunanIstek, { id: 'gorev:g-1', kullanici: 'yerel' });
  assert.equal(gonderilen.at(-1).kanal, 'bildirimler');

  // 3. Uzak cihazdaki izni doğrudan onaylama: ekip imzası üretilir ve sunucuya gönderilir
  await merkez.onay({
    id: 'izin:iz-uzak',
    izinId: 'iz-uzak',
    ozetHash: 'deadbeef'.repeat(8),
    karar: 'izin',
  });
  assert.ok(onaylananIstek);
  assert.equal(onaylananIstek.izinId, 'iz-uzak');
  assert.equal(onaylananIstek.karar, 'izin');
  assert.ok(onaylananIstek.niyet);
  assert.ok(onaylananIstek.imza);
  const niyetNesne = JSON.parse(onaylananIstek.niyet);
  assert.equal(ekip.izinGecerli(ayar, niyetNesne, onaylananIstek.imza), true);

  // 4. Yerel görev onayını başlatma: hem yerel kuyruk cevaplanır hem görev ekip imzasıyla sunucuya onaylanır
  await merkez.onay({
    id: 'gorev-onay:g-yerel',
    gorevId: 'g-yerel',
    izinId: 'iz-gorev',
    karar: 'basla',
  });
  assert.deepEqual(yerelCevaplar, [{ id: 'g-yerel', karar: 'basla' }]);
  assert.ok(onaylananIstek.ekipImza);

  // 5. Açık masaüstü sohbet iznini listeden onaylama
  await merkez.onay({
    id: 'yerel-izin:s-1:iz-sohbet',
    sohbetAnahtar: 's-1',
    izinId: 'iz-sohbet',
    yerelSohbet: true,
    karar: 'izin',
  });
  assert.deepEqual(sohbetKararlari, [{ anahtar: 's-1', izinId: 'iz-sohbet', karar: 'izin' }]);
});
