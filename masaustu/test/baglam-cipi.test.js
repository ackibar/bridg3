const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { ayarDeposu } = require('../ana/ayar.js');

const modYukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'baglam-cipi-mantik.js')).href);

test('tokenBicimlendir: k ve m birimleri ve küçük sayılar', async () => {
  const { tokenBicimlendir } = await modYukle();
  assert.equal(tokenBicimlendir(0), '0');
  assert.equal(tokenBicimlendir(850), '850');
  assert.equal(tokenBicimlendir(1000), '1k');
  assert.equal(tokenBicimlendir(45000), '45k');
  assert.equal(tokenBicimlendir(74499), '74k');
  assert.equal(tokenBicimlendir(182345), '182k');
  assert.equal(tokenBicimlendir(358000), '358k');
  assert.equal(tokenBicimlendir(1200000), '1.2m');
  assert.equal(tokenBicimlendir(2000000), '2m');
});

test('baglamRenk: renk eşikleri (<75k koyu-yesil, <150k acik-yesil, <250k sari, <400k turuncu, üstü kirmizi)', async () => {
  const { baglamRenk } = await modYukle();
  assert.equal(baglamRenk(50000), 'koyu-yesil');
  assert.equal(baglamRenk(74999), 'koyu-yesil');
  assert.equal(baglamRenk(75000), 'acik-yesil');
  assert.equal(baglamRenk(149999), 'acik-yesil');
  assert.equal(baglamRenk(150000), 'sari');
  assert.equal(baglamRenk(249999), 'sari');
  assert.equal(baglamRenk(250000), 'turuncu');
  assert.equal(baglamRenk(399999), 'turuncu');
  assert.equal(baglamRenk(400000), 'kirmizi');
  assert.equal(baglamRenk(500000), 'kirmizi');

  // Özel eşikler (ayar.json → baglam_esik)
  assert.equal(baglamRenk(40000, { sari: 100000, kirmizi: 200000 }), 'koyu-yesil');
  assert.equal(baglamRenk(60000, { sari: 100000, kirmizi: 200000 }), 'acik-yesil');
  assert.equal(baglamRenk(120000, { sari: 100000, kirmizi: 200000 }), 'sari');
  assert.equal(baglamRenk(220000, { sari: 100000, kirmizi: 200000 }), 'turuncu');
  assert.equal(baglamRenk(350000, { sari: 100000, kirmizi: 200000 }), 'kirmizi');
});

test('onbellekHtml: sicak dolu nokta + dk, bitiyor turuncu nokta + dk, bitti içi boş gri nokta; bilinmiyorsa boş', async () => {
  const { onbellekHtml } = await modYukle();

  const sicak = onbellekHtml('sicak', 42);
  assert.match(sicak, /baglam-nokta/);
  assert.match(sicak, /\bsicak\b/);
  assert.match(sicak, /\bdolu\b/);
  assert.match(sicak, /title="[^"]*42/);
  assert.match(sicak, /<span class="baglam-dk">42dk<\/span>/);

  const bitiyor = onbellekHtml('bitiyor', 8);
  assert.match(bitiyor, /baglam-nokta/);
  assert.match(bitiyor, /\bbitiyor\b/);
  assert.match(bitiyor, /\bturuncu\b/);
  assert.match(bitiyor, /title="[^"]*8/);
  assert.match(bitiyor, /<span class="baglam-dk">8dk<\/span>/);

  const bitti = onbellekHtml('bitti', 0);
  assert.match(bitti, /baglam-nokta/);
  assert.match(bitti, /\bbitti\b/);
  assert.match(bitti, /\bici-bos\b/);
  assert.match(bitti, /title="[^"]*onbellek_bitti/i);

  assert.equal(onbellekHtml(undefined, 30), '');
  assert.equal(onbellekHtml(null, 30), '');
  assert.equal(onbellekHtml('', 30), '');
  assert.equal(onbellekHtml('bilinmeyen', 30), '');
});

test('baglamCipiHtml: renkli çip — "142 bin"; kota yüzdesi ve önbellek noktası yok', async () => {
  const { baglamCipiHtml } = await modYukle();
  const t = (k, o) => (k === 'masaustu.baglam.boyut_bin' ? `${o.n} bin` : k === 'masaustu.baglam.kota_cip' ? `%${o.n}` : `${k}${o ? JSON.stringify(o) : ''}`);
  const SIMDI = 1_800_000_000_000;
  const kayit = { oturum: 'ot-1', token: 142400, renk: 'turuncu', onbellek: 'bitiyor', kalanDk: 3, kota: { yuzde: 13, okunma: SIMDI - 5 * 60000, eski: false, yenilendi: false } };
  const h = baglamCipiHtml(kayit, { t, simdi: SIMDI });
  assert.match(h, /class="baglam-cip turuncu"/, 'kaydın rengi çipte');
  assert.doesNotMatch(h, /baglam-nokta|baglam-dk/, 'önbellek noktası yok');
  assert.match(baglamCipiHtml({ ...kayit, renk: undefined, token: 50000 }, { t, simdi: SIMDI }), /class="baglam-cip koyu-yesil"/, 'renk yoksa büyüklükten hesaplanır');
  assert.match(h, /<span class="baglam-sayi">142 bin<\/span><\/button>/);
  assert.doesNotMatch(h, /baglam-kota/, 'kota yüzdesi çipte yok (yalnız ipucunda)');
  assert.match(h, /title="masaustu\.baglam\.ipucu_baglam\{&quot;boyut&quot;:&quot;142 bin&quot;\}\nmasaustu\.baglam\.ipucu_kota\{&quot;n&quot;:13,&quot;once&quot;:&quot;masaustu\.bekci\.once_dk\{\\&quot;n\\&quot;:5\}&quot;\}\nmasaustu\.baglam\.onbellek_bitiyor/);

  const eski = baglamCipiHtml({ ...kayit, kota: { ...kayit.kota, okunma: SIMDI - 3 * 86400000, eski: true } }, { t, simdi: SIMDI });
  assert.doesNotMatch(eski, /baglam-kota/, 'bayat ölçüm de çipte yok');
  assert.match(eski, /ipucu_kota_eski.*once_gun\{\\&quot;n\\&quot;:3\}/, 'ipucu ne zamandan kaldığını söyler');

  const yenilendi = baglamCipiHtml({ ...kayit, kota: { ...kayit.kota, yenilendi: true } }, { t, simdi: SIMDI });
  assert.doesNotMatch(yenilendi, /baglam-kota/, 'biten haftanın yüzdesi çipte gösterilmez');
  assert.match(yenilendi, /ipucu_kota_yenilendi/);

  const kotasiz = baglamCipiHtml({ oturum: 'ot-3', token: 850 }, { t, simdi: SIMDI });
  assert.match(kotasiz, /<span class="baglam-sayi">850<\/span><\/button>/);
  assert.match(kotasiz, /ipucu_kota_yok/);
});

test('baglamMenuHtml: 1. aşamada yalnız bilgi satırları; Özetle, devir ve yeni oturum eylemi yok', async () => {
  const { baglamMenuHtml, ELLE_EYLEMLER_GIZLI } = await modYukle();
  assert.equal(ELLE_EYLEMLER_GIZLI, true);
  const menu = baglamMenuHtml({ oturum: 'ot-2', token: 202000, onbellek: 'bitti', kota: { yuzde: 40, okunma: Date.now() } });
  assert.match(menu, /<div class="baglam-menu-baslik">masaustu\.baglam\.ipucu_baglam<\/div>/);
  assert.match(menu, /<div class="baglam-menu-bilgi">masaustu\.baglam\.ipucu_kota<\/div>/);
  assert.match(menu, /<div class="baglam-menu-bilgi">masaustu\.baglam\.onbellek_bitti<\/div>/);
  assert.doesNotMatch(menu, /data-eylem|data-alt|<button/);
  assert.match(baglamMenuHtml({ oturum: 'x', token: 1 }, { eylemler: true }), /data-eylem="compact"/, '3. aşamada açılabilir');
  const kaynak = fs.readFileSync(path.join(__dirname, '..', 'arayuz', 'bilesen', 'baglam-cipi.js'), 'utf8');
  assert.match(kaynak, /devirYok \|\| ELLE_EYLEMLER_GIZLI \? ""/, 'yönetici devri düğmesi de gizli');
});

test('baglamBoyutMetni: bin ve milyon', async () => {
  const { baglamBoyutMetni } = await modYukle();
  const t = (k, o) => `${o.n}${k.endsWith('bin') ? ' bin' : ' milyon'}`;
  assert.equal(baglamBoyutMetni(142400, { t }), '142 bin');
  assert.equal(baglamBoyutMetni(1_200_000, { t }), '1.2 milyon');
  assert.equal(baglamBoyutMetni(999, { t }), '999');
});

test('panel genişlik sınırları (180..480 px), dar eşik (≤220 px) ve ayar kaydı', async () => {
  const {
    PANEL_MIN_GENISLIK,
    PANEL_MAX_GENISLIK,
    PANEL_VARSAYILAN_GENISLIK,
    PANEL_DAR_ESIK,
    panelGenislikSinirla,
    panelDarMi,
    panelDurumOku,
    panelDurumYaz,
  } = await modYukle();

  assert.equal(PANEL_MIN_GENISLIK, 180);
  assert.equal(PANEL_MAX_GENISLIK, 480);
  assert.equal(PANEL_VARSAYILAN_GENISLIK, 250);
  assert.equal(PANEL_DAR_ESIK, 220);

  assert.equal(panelGenislikSinirla(120), 180);
  assert.equal(panelGenislikSinirla(180), 180);
  assert.equal(panelGenislikSinirla(250), 250);
  assert.equal(panelGenislikSinirla(600), 480);
  assert.equal(panelGenislikSinirla(null), 250);
  assert.equal(panelGenislikSinirla('gecersiz'), 250);

  assert.equal(panelDarMi(180), true);
  assert.equal(panelDarMi(220), true);
  assert.equal(panelDarMi(221), false);
  assert.equal(panelDarMi(250), false);

  // Bellek + localStorage + ayarDeposu kaydı ve yeniden açılışta korunması
  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-panel-ayar-'));
  const ayarYol = path.join(gecici, 'ayar.json');
  const depoNesne = ayarDeposu({ yol: () => ayarYol });
  const sahteLsVeri = new Map();
  const sahteLs = {
    getItem: k => sahteLsVeri.get(k) ?? null,
    setItem: (k, v) => sahteLsVeri.set(k, String(v)),
  };

  const ayar = depoNesne.al();
  assert.deepEqual(panelDurumOku({ ayar, depo: sahteLs }), { genislik: 250, acik: true, dar: false });

  panelDurumYaz(
    { genislik: 205, acik: false },
    { ayar, ayarYaz: yama => depoNesne.guncelle(yama), depo: sahteLs },
  );

  const yenidenAcilisAyar = depoNesne.al();
  assert.equal(yenidenAcilisAyar.oturumPanelGenislik, 205);
  assert.equal(yenidenAcilisAyar.oturumPanelAcik, false);
  assert.deepEqual(panelDurumOku({ ayar: yenidenAcilisAyar, depo: sahteLs }), { genislik: 205, acik: false, dar: true });

  // Sınır dışı genişlik ayarDeposu'nda da 180..480 aralığına kırpılır
  const sinirli = depoNesne.guncelle({ oturumPanelGenislik: 999, oturumPanelAcik: true });
  assert.equal(sinirli.oturumPanelGenislik, 480);
  assert.equal(sinirli.oturumPanelAcik, true);
  fs.unlinkSync(ayarYol);
  fs.rmdirSync(gecici);
});

test('panelKisayoluMu: macOS ⌘\\ ve Windows Ctrl+\\ kısayolu; eski ⌘B / Ctrl+B kapalı', async () => {
  const { panelKisayoluMu } = await modYukle();
  assert.equal(panelKisayoluMu({ metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, key: '\\' }, 'darwin'), true);
  assert.equal(panelKisayoluMu({ metaKey: false, ctrlKey: true, altKey: false, shiftKey: false, key: '\\' }, 'darwin'), false);
  assert.equal(panelKisayoluMu({ metaKey: false, ctrlKey: true, altKey: false, shiftKey: false, key: '\\' }, 'win32'), true);
  assert.equal(panelKisayoluMu({ metaKey: false, ctrlKey: true, altKey: false, shiftKey: false, code: 'Backslash', key: 'ğ' }, 'win32'), true);
  assert.equal(panelKisayoluMu({ metaKey: true, ctrlKey: false, altKey: false, shiftKey: true, key: '\\' }, 'darwin'), false);
  assert.equal(panelKisayoluMu({ metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, key: 'b' }, 'darwin'), false);
  assert.equal(panelKisayoluMu({ metaKey: false, ctrlKey: true, altKey: false, shiftKey: false, key: 'b' }, 'win32'), false);
});

test('baglamToplamBilgi: açık oturum sayısı ve en büyük token hesaplama', async () => {
  const { baglamToplamBilgi } = await modYukle();
  const liste = [
    { oturum: 'o1', token: 45000 },
    { oturum: 'o2', token: 182000 },
    { oturum: 'o3', token: 358000 },
    { oturum: 'o4', token: 12000 },
  ];
  const sonuc = baglamToplamBilgi(liste);
  assert.equal(sonuc.adet, 4);
  assert.equal(sonuc.enBuyuk, 358000);
  assert.equal(sonuc.boyut, '358k');
  assert.match(sonuc.metin, /4/);
  assert.match(sonuc.metin, /358k/);
});

test('geriAlinabilirEylem: menü eylemi doğru IPC çağırır, 3 sn geri alınabilir', async () => {
  const { geriAlinabilirEylem } = await modYukle();
  let eylemIpc = null;
  const sahteApi = {
    eylem: async arg => { eylemIpc = arg; },
  };

  let bittiMi = false;
  geriAlinabilirEylem({
    oturum: 'oturum-123',
    eylem: 'compact',
    baglamApi: sahteApi,
    sureMs: 20,
    onBitti: () => { bittiMi = true; },
  });

  await new Promise(r => setTimeout(r, 40));
  assert.equal(bittiMi, true);
  assert.deepEqual(eylemIpc, { oturum: 'oturum-123', eylem: 'compact' });

  eylemIpc = null;
  let iptalEdildiMi = false;
  const islem = geriAlinabilirEylem({
    oturum: 'oturum-456',
    eylem: 'devir',
    baglamApi: sahteApi,
    sureMs: 50,
    onIptal: () => { iptalEdildiMi = true; },
  });

  islem.iptal();
  await new Promise(r => setTimeout(r, 70));
  assert.equal(iptalEdildiMi, true);
  assert.equal(eylemIpc, null, 'İptal edilen eylem çağrılmamalı');
});

test('baglam API yoksa arayüz bozulmuyor', async () => {
  const { baglamYoneticiMantik } = await modYukle();
  const yonetici = baglamYoneticiMantik({});
  assert.doesNotThrow(() => {
    yonetici.verileriAyarla([]);
    yonetici.toplamBilgi();
  });
  assert.deepEqual(yonetici.sonListe(), []);
});
