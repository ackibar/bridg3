require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Telefona istasyon özeti (ana/istasyon-ozet.js): anahtar yalnız istasyonun kendi çağrısında; sunucuya makine anahtarıyla
// tek istek; okunamayan istasyon hata koduyla gider; köprü kurulmamışsa hiçbir şey yollanmaz. Ağ ve Anahtar Zinciri yok
// (sahte fetch, ortamda anahtar).

const test = require('node:test');
const assert = require('node:assert/strict');
const { IstasyonOzeti, hataKodu } = require('../ana/istasyon-ozet');
const ym = require('../ana/istasyon-ym');
const tz = require('../ana/istasyon-tezgah');

const yanit = (v, durum = 200) => ({ ok: durum < 300, status: durum, json: async () => v });
const AYAR = { sunucu: 'https://kopru.ornek/', anahtar: 'makine-anahtari', cihaz: 'Mac' };

test('tur: istasyonlar kendi anahtarıyla okunur, özet makine anahtarıyla tek istekte yollanır; hata kodla gider', async () => {
  process.env.TEZGAH_ANAHTAR = 'tezgah-gizli';
  process.env.YM_ANAHTAR = 'ym-gizli';
  const istekler = [];
  const fetchFn = async (adres, s = {}) => {
    istekler.push({ adres, s });
    if (adres.startsWith(tz.ADRES)) return yanit({ ay: '2026-10', stok: { toplam: 48, once: 4, tamir: 2, satista: 30 }, buAy: { satis: 6, yatan: 4120.5 }, siparis: { kargoBekliyor: 2 } });
    if (adres.startsWith(ym.ADRES)) return yanit({ hata: 'yok' }, 500);
    return yanit({ ok: true });
  };
  const o = new IstasyonOzeti({ istasyonlar: { yayin: ym, tezgah: tz }, ayarOku: () => AYAR, erisimBasliklari: () => ({ 'x-kapi': '1' }), fetchFn });
  assert.equal(await o.tur(), true);
  const sunucu = istekler.filter(i => i.adres.startsWith('https://kopru.ornek'));
  assert.equal(sunucu.length, 1);
  assert.equal(sunucu[0].adres, 'https://kopru.ornek/istasyon?cihaz=Mac');
  assert.equal(sunucu[0].s.headers.authorization, 'Bearer makine-anahtari');
  assert.equal(sunucu[0].s.headers['x-kapi'], '1');
  const govde = JSON.parse(sunucu[0].s.body);
  assert.equal(govde.cihaz, 'Mac');
  const tezgah = govde.istasyonlar.find(i => i.ad === 'tezgah'), yayin = govde.istasyonlar.find(i => i.ad === 'yayin');
  assert.deepEqual(tezgah.ozet.siparis.kargoBekliyor, 2);
  assert.equal(tezgah.ozet.stok.tezgahta, 6);
  assert.equal(yayin.ozet, null);
  assert.equal(yayin.hata, 'sunucu');
  // İstasyon anahtarları sunucuya gitmez.
  assert.equal(sunucu[0].s.body.includes('gizli'), false);
  for (const i of istekler.filter(x => x.adres.startsWith(tz.ADRES))) assert.equal(i.s.headers.authorization, 'Bearer tezgah-gizli');
});

test('Yayın Merkezi özeti: kanallar, harcama ve onay bekleyen gönderi sayısı (okunamazsa null)', async () => {
  process.env.YM_ANAHTAR = 'ym-gizli';
  const durum = { markalar: [{ id: 'm1', ad: 'Ornek Lab' }], kanallar: [{ id: 'k1', marka: 'm1', tur: 'instagram', ad: '@ornek', durum: 'bagli' }] };
  const v = await ym.telefonOzeti({ fetchFn: async adres => (adres.endsWith('/api/durum') ? yanit(durum) : yanit({ gonderiler: [{ id: 1 }, { id: 2 }] })) });
  assert.deepEqual(v.markalar, [{ ad: 'Ornek Lab', kanallar: [{ tur: 'instagram', durum: 'bagli' }] }]);
  assert.equal(v.onay, 2);
  const yok = await ym.telefonOzeti({ fetchFn: async adres => (adres.endsWith('/api/durum') ? yanit(durum) : yanit({}, 404)) });
  assert.equal(yok.onay, null);
});

test('köprü kurulmamışsa yollanmaz; hata kodları', async () => {
  let n = 0;
  const o = new IstasyonOzeti({ istasyonlar: { tezgah: tz }, ayarOku: () => ({}), fetchFn: async () => { n++; return yanit({}); } });
  assert.equal(await o.tur(), false);
  assert.equal(n, 0);
  assert.equal(hataKodu({ kod: 'anahtar' }), 'anahtar');
  assert.equal(hataKodu({ durum: 401 }), 'yetki');
  assert.equal(hataKodu({ durum: 404 }), 'uc_yok');
  assert.equal(hataKodu({ name: 'TimeoutError' }), 'zaman');
  assert.equal(hataKodu(new Error('x')), 'sunucu');
});

function sahteZamanlayici() {
  let simdi = 1000;
  let sayac = 0;
  let kuyruk = [];
  const zamanla = (fn, ms) => {
    const id = ++sayac;
    kuyruk.push({ id, tetik: simdi + ms, fn, ms });
    kuyruk.sort((a, b) => a.tetik - b.tetik);
    return id;
  };
  const zamanlayiciIptal = id => {
    kuyruk = kuyruk.filter(k => k.id !== id);
  };
  const ilerlet = async ms => {
    simdi += ms;
    while (kuyruk.length && kuyruk[0].tetik <= simdi) {
      const { fn } = kuyruk.shift();
      await fn();
    }
  };
  return { simdiFn: () => simdi, zamanla, zamanlayiciIptal, ilerlet, sonGecikme: () => (kuyruk[0] ? kuyruk[0].ms : null), bekleyenSayisi: () => kuyruk.length };
}

test('üstel geri çekilme: 30 sn → 1 → 2 → 5 → 15 dk tavan; başarıda sıfırlanır', async () => {
  const z = sahteZamanlayici();
  let basarili = false;
  let turSayisi = 0;
  const fetchFn = async () => {
    turSayisi++;
    if (!basarili) return { ok: false, status: 500, text: async () => 'sunucu hatasi' };
    return yanit({ ok: true });
  };
  const o = new IstasyonOzeti({
    istasyonlar: {},
    ayarOku: () => AYAR,
    fetchFn,
    zamanla: z.zamanla,
    zamanlayiciIptal: z.zamanlayiciIptal,
    simdi: z.simdiFn,
  }).baslat(100);

  // İlk tur 100 ms sonra tetiklenir
  await z.ilerlet(100);
  assert.equal(turSayisi, 1);
  // 1. hata sonrası: 30 sn geri çekilme
  assert.equal(z.sonGecikme(), 30 * 1000);

  // 2. hata sonrası: 1 dk (60 sn)
  await z.ilerlet(30 * 1000);
  assert.equal(turSayisi, 2);
  assert.equal(z.sonGecikme(), 60 * 1000);

  // 3. hata sonrası: 2 dk (120 sn)
  await z.ilerlet(60 * 1000);
  assert.equal(turSayisi, 3);
  assert.equal(z.sonGecikme(), 120 * 1000);

  // 4. hata sonrası: 5 dk (300 sn)
  await z.ilerlet(120 * 1000);
  assert.equal(turSayisi, 4);
  assert.equal(z.sonGecikme(), 300 * 1000);

  // 5. hata sonrası: 15 dk (900 sn)
  await z.ilerlet(300 * 1000);
  assert.equal(turSayisi, 5);
  assert.equal(z.sonGecikme(), 900 * 1000);

  // 6. hata sonrası: tavan 15 dk kalır
  await z.ilerlet(900 * 1000);
  assert.equal(turSayisi, 6);
  assert.equal(z.sonGecikme(), 900 * 1000);

  // Başarı gelince: geri çekilme sıfırlanır, sonraki tur normal 5 dk aralıkla planlanır
  basarili = true;
  await z.ilerlet(900 * 1000);
  assert.equal(turSayisi, 7);
  assert.equal(z.sonGecikme(), 5 * 60 * 1000);

  // Sonraki normal tur başarıyla çalışır
  await z.ilerlet(5 * 60 * 1000);
  assert.equal(turSayisi, 8);

  // Yeniden hata olunca geri çekilme yine en baştan (30 sn) başlar
  basarili = false;
  await z.ilerlet(5 * 60 * 1000);
  assert.equal(turSayisi, 9);
  assert.equal(z.sonGecikme(), 30 * 1000);

  o.durdur();
});

test('aynı hata metni için günlüğe yalnız ilk seferde + her 15 dk\'da bir özet satırı ("N kez daha"); başarı gelince sıfırla', async () => {
  const z = sahteZamanlayici();
  const gunlukKayitlari = [];
  let durumKodu = 500;
  const fetchFn = async () => ({
    ok: durumKodu < 300,
    status: durumKodu,
    text: async () => `hata-${durumKodu}`,
  });
  const o = new IstasyonOzeti({
    istasyonlar: {},
    ayarOku: () => AYAR,
    fetchFn,
    gunluk: (etiket, ...arg) => gunlukKayitlari.push({ etiket, mesaj: arg.join(' ') }),
    zamanla: z.zamanla,
    zamanlayiciIptal: z.zamanlayiciIptal,
    simdi: z.simdiFn,
  }).baslat(0);

  // 1. hata: ilk seferde günlüğe yazılır
  await z.ilerlet(0);
  assert.equal(gunlukKayitlari.length, 1);
  assert.equal(gunlukKayitlari[0].etiket, 'istasyon-ozet-hata');
  assert.match(gunlukKayitlari[0].mesaj, /HTTP 500/);

  // 30 sn sonra 2. hata: 15 dk dolmadığı için günlüğe yeni satır yazılmaz
  await z.ilerlet(30 * 1000);
  assert.equal(gunlukKayitlari.length, 1);

  // 60 sn sonra 3. hata: yine sessiz
  await z.ilerlet(60 * 1000);
  assert.equal(gunlukKayitlari.length, 1);

  // 120 sn sonra 4. hata: yine sessiz
  await z.ilerlet(120 * 1000);
  assert.equal(gunlukKayitlari.length, 1);

  // 300 sn sonra 5. hata: toplam geçen süre 30+60+120+300 = 510 sn (< 15 dk = 900 sn), yine sessiz
  await z.ilerlet(300 * 1000);
  assert.equal(gunlukKayitlari.length, 1);

  // 900 sn (15 dk) sonra 6. hata: toplam geçen süre > 15 dk oldu; özet satırı yazılır
  await z.ilerlet(900 * 1000);
  assert.equal(gunlukKayitlari.length, 2);
  assert.equal(gunlukKayitlari[1].etiket, 'istasyon-ozet-hata');
  assert.equal(gunlukKayitlari[1].mesaj, '5 kez daha');

  // Farklı hata metni gelirse (ör. 502): yeni hata metni ilk seferde yazılır
  durumKodu = 502;
  await z.ilerlet(900 * 1000);
  assert.equal(gunlukKayitlari.length, 3);
  assert.equal(gunlukKayitlari[2].etiket, 'istasyon-ozet-hata');
  assert.match(gunlukKayitlari[2].mesaj, /HTTP 502/);

  // Başarı gelince sıfırlanır
  durumKodu = 200;
  await z.ilerlet(900 * 1000);
  assert.equal(o.hataSayisi, 0);
  assert.equal(o.sonHataMetni, null);

  // Tekrar 500 hatası geldiğinde ilk sefer gibi günlüğe yazılır
  durumKodu = 500;
  await z.ilerlet(5 * 60 * 1000);
  assert.equal(gunlukKayitlari.length, 4);
  assert.match(gunlukKayitlari[3].mesaj, /HTTP 500/);

  o.durdur();
});

test('500 ve "no such table" ise ayrıca bir kez "sunucu göçü eksik olabilir (goc-033)" ipucu yaz', async () => {
  const z = sahteZamanlayici();
  const gunlukKayitlari = [];
  const fetchFn = async () => ({
    ok: false,
    status: 500,
    text: async () => 'D1_ERROR: no such table: istasyon_ozet',
  });
  const o = new IstasyonOzeti({
    istasyonlar: {},
    ayarOku: () => AYAR,
    fetchFn,
    gunluk: (etiket, ...arg) => gunlukKayitlari.push({ etiket, mesaj: arg.join(' ') }),
    zamanla: z.zamanla,
    zamanlayiciIptal: z.zamanlayiciIptal,
    simdi: z.simdiFn,
  }).baslat(0);

  // İlk turda hata + göç ipucu yazılır
  await z.ilerlet(0);
  const ipuclari = gunlukKayitlari.filter(k => k.mesaj.includes('goc-033'));
  assert.equal(ipuclari.length, 1);
  assert.equal(ipuclari[0].etiket, 'istasyon-ozet-ipucu');
  assert.equal(ipuclari[0].mesaj, 'sunucu gocu eksik olabilir (goc-033)');

  // 2. ve sonraki turlarda göç ipucu bir kez daha yazılmaz
  await z.ilerlet(30 * 1000);
  const ipuclari2 = gunlukKayitlari.filter(k => k.mesaj.includes('goc-033'));
  assert.equal(ipuclari2.length, 1);

  o.durdur();
});

test('yakinda: geri çekilme gecikmesi devam ederken erken tetiklemez', async () => {
  const z = sahteZamanlayici();
  let turSayisi = 0;
  const fetchFn = async () => {
    turSayisi++;
    return { ok: false, status: 500, text: async () => 'hata' };
  };
  const o = new IstasyonOzeti({
    istasyonlar: {},
    ayarOku: () => AYAR,
    fetchFn,
    zamanla: z.zamanla,
    zamanlayiciIptal: z.zamanlayiciIptal,
    simdi: z.simdiFn,
  });

  // İlk turu doğrudan çağırıp hata aldıralım: geri çekilme 30 sn
  await o.tur();
  assert.equal(turSayisi, 1);

  // Şimdi yakinda(2000) çağrılsın (oturum başladı olayı gibi)
  o.yakinda(2000);

  // 2 sn sonra henüz geri çekilme süresi (30 sn) dolmadığı için çalışmamalı
  await z.ilerlet(2000);
  assert.equal(turSayisi, 1);

  // 28 sn daha ilerletilince (toplam 30 sn) çalışmalı
  await z.ilerlet(28 * 1000);
  assert.equal(turSayisi, 2);

  o.durdur();
});

