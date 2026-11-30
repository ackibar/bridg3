// onyukle.js (preload) sınır testleri: arayüze açılan window.kopru / window.baglam yüzeyi.
// Electron, ağ ve süreç tamamen sahte: yalnız preload'in kendi çevirileri sınanır (dosya/ek yok, çağrı yok).
// Kapsam: açılan yüzey, kanal eşleşmeleri, katı booleans, liste sınırları, olay dinleme-ayırma,
// preload ↔ ana süreç kanal kapsaması.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const ANA = path.join(__dirname, '..', 'ana');
const ONYUKLE = path.join(ANA, 'onyukle.js');

// --- sahte electron --------------------------------------------------------

function sahteElectron() {
  const cagrilar = [];
  const dinleyiciler = new Map();
  const acilan = {};
  const electron = {
    contextBridge: { exposeInMainWorld: (ad, icerik) => { acilan[ad] = icerik; } },
    ipcRenderer: {
      invoke: (kanal, ...args) => { cagrilar.push({ tip: 'invoke', kanal, args }); return Promise.resolve({ kanal, args }); },
      send: (kanal, ...args) => { cagrilar.push({ tip: 'send', kanal, args }); },
      on: (kanal, fn) => { if (!dinleyiciler.has(kanal)) dinleyiciler.set(kanal, new Set()); dinleyiciler.get(kanal).add(fn); },
      removeListener: (kanal, fn) => { const k = dinleyiciler.get(kanal); if (k) k.delete(fn); },
    },
    webUtils: { getPathForFile: dosya => dosya?.yol },
  };
  const yay = (kanal, ...args) => { for (const fn of [...(dinleyiciler.get(kanal) || [])]) fn({ sender: 'sahte' }, ...args); };
  const son = () => cagrilar[cagrilar.length - 1];
  return { cagrilar, dinleyiciler, acilan, yay, son, electron };
}

function yukle() {
  const s = sahteElectron();
  const eski = Module._load;
  Module._load = function (istek, ...args) {
    if (istek === 'electron') return s.electron;
    return eski.call(this, istek, ...args);
  };
  try {
    delete require.cache[require.resolve(ONYUKLE)];
    require(ONYUKLE);
  } finally {
    Module._load = eski;
  }
  return s;
}

// --- yüzey -----------------------------------------------------------------

test('preload yalnız iki pencere açar: kopru ve baglam', () => {
  const s = yukle();
  assert.deepEqual(Object.keys(s.acilan), ['kopru', 'baglam']);
  assert.equal(s.acilan.kopru.platform, process.platform, 'platform işletim sisteminden gelir');
  assert.equal(typeof s.acilan.baglam.liste, 'function');
  assert.deepEqual(Object.keys(s.acilan.baglam), ['liste', 'eylem', 'dinle']);
});

test('kopru yüzeyinde yalnız işlev var; Node ve Electron içeriği sızmaz', () => {
  const { kopru } = yukle().acilan;
  const yasak = ['ipcRenderer', 'contextBridge', 'webUtils', 'process', 'require', 'module', 'global', 'electron', '__dirname', 'Buffer'];
  for (const ad of yasak) assert.equal(kopru[ad], undefined, `${ad} arayüze açılmamalı`);
  for (const [ad, d] of Object.entries(kopru)) {
    if (ad === 'platform') { assert.equal(typeof d, 'string', 'platform metindir'); continue; }
    if (ad === 'baglam') { assert.equal(typeof d, 'object', 'baglam ad alanıdır'); continue; }
    assert.equal(typeof d, 'function', `${ad} işlev olmalı`);
  }
});

test('baglam ad alanı köprüyle aynı kanallarda konuşur', () => {
  const s = yukle();
  const { kopru, baglam } = s.acilan;
  kopru.baglamListe();
  assert.equal(s.son().kanal, 'baglam:liste');
  kopru.baglamEylem({ oturum: 'a', eylem: 'compact' });
  assert.deepEqual(s.son().args, [{ oturum: 'a', eylem: 'compact' }]);
  baglam.liste();
  assert.equal(s.son().kanal, 'baglam:liste');
  baglam.eylem({ eylem: 'devir' });
  assert.deepEqual(s.son().args, [{ eylem: 'devir' }]);
  const gelen = [];
  kopru.onBaglam(d => gelen.push(['kopru', d]));
  baglam.dinle(d => gelen.push(['baglam', d]));
  s.yay('baglam:guncel', [{ oturum: 'a' }]);
  assert.deepEqual(gelen, [['kopru', [{ oturum: 'a' }]], ['baglam', [{ oturum: 'a' }]]]);
});

// --- kanal eşleşmeleri -----------------------------------------------------

test('işlevler doğru kanala gider ve argümanlar aynen iletilir', () => {
  const s = yukle();
  const { kopru } = s.acilan;
  // Her satır: [işlev, argüman listesi, kanal]. Argüman listesi daima dizidir.
  const cift = [
    ['anaSurumDurumu', [], 'ana-surum-durumu'], ['yenidenBaslat', [], 'uygulama-yeniden-baslat'],
    ['guvenliBilgi', [], 'guvenli-bilgi'], ['guvenliYenile', [], 'guvenli-yenile'],
    ['guvenliSaglamAc', [], 'guvenli-saglam-ac'], ['guvenlikAgi', [], 'guvenlik-agi'],
    ['saglamSurumAc', ['abc123'], 'saglam-surum-ac'],
    ['acilisGunluguGoster', [], 'acilis-gunlugu-goster'], ['ozet', [], 'ozet'],
    ['kutuphane', [], 'kutuphane'], ['kutuphaneKaydi', [['h1', 'h2']], 'kutuphane-kaydi'],
    ['kutuphaneAra', ['arama'], 'kutuphane-ara'], ['sunucuDurumu', [], 'sunucu-durumu'],
    ['acilDurdur', [], 'acil-durdur'], ['acilirDene', [], 'acilir-dene'],
    ['kilitDurum', [], 'kilit-durum'], ['kilitAc', [{ pin: '1' }], 'kilit-ac'], ['kilitle', [], 'kilitle'],
    ['pinDegistir', [{ eski: '1' }], 'pin-degistir'],
    ['biyometriAyarla', [true], 'biyometri-ayarla'], ['erisimIste', ['dosya'], 'erisim-iste'],
    ['tamKilit', [], 'tam-kilit'], ['gorevGonder', [{ metin: 'x' }], 'gorev-gonder'],
    ['secimOnizle', [{ hesap: 'h1' }], 'secim-onizle'], ['hesapAdlandir', ['h1', 'Yeni'], 'hesap-ad'],
    ['makineAdlandir', ['Mac', 'Mac 2'], 'makine-ad'], ['disAc', ['yayin'], 'dis-ac'],
    ['istasyonAdres', ['yayin'], 'istasyon-adres'], ['istasyonSerit', ['yayin'], 'istasyon-serit'],
    ['faturaFisListe', [], 'fatura-fis-liste'], ['faturaFisUret', ['f1'], 'fatura-fis-uret'],
    ['faturaFisBirlesik', [[{ a: 1 }]], 'fatura-fis-birlesik'], ['faturaFisFinder', [], 'fatura-fis-finder'],
    ['ymEsles', [], 'ym-esles'], ['ayarAl', [], 'ayar-al'], ['ayarYaz', [{ a: 1 }], 'ayar-yaz'],
    ['katmanUygulamalar', [], 'katman-uygulamalar'], ['kopyala', ['metin'], 'kopyala'],
    ['yoluAc', ['/x'], 'yolu-ac'], ['yoluGoster', ['/x'], 'yolu-goster'], ['gelenKlasoruAc', [2], 'gelen-klasoru-ac'],
    ['kurulumDurumu', [1], 'kurulum-durumu'], ['kurulumCalistir', [1], 'kurulum-calistir'],
    ['ilkKurulumDurum', [], 'ilk-kurulum-durum'], ['ilkKurulumCalistir', ['davet'], 'ilk-kurulum-calistir'],
    ['ilkKurulumYenidenAc', [], 'ilk-kurulum-yeniden-ac'], ['oturumlar', [], 'oturumlar'],
    ['gecmis', ['o1'], 'gecmis'], ['sohbetAc', [{ a: 1 }], 'sohbet-ac'],
    ['sohbetGonder', ['k', 'm', ['e']], 'sohbet-gonder'], ['sohbetIzin', ['k', 'i', 'izin'], 'sohbet-izin'],
    ['sohbetDurdur', ['k'], 'sohbet-durdur'], ['sohbetDegistir', ['k', { a: 1 }], 'sohbet-degistir'],
    ['sohbetKapat', ['k'], 'sohbet-kapat'], ['calisanlar', [], 'calisanlar'],
    ['oturumDuzen', [], 'oturum-duzen'],
    ['oturumDuzenDegistir', [{ tur: 'sabit' }], 'oturum-duzen-degistir'], ['oturumAra', ['sorgu'], 'oturum-ara'],
    ['oturumAdi', ['o1', 'Başlık'], 'oturum-adi'], ['oturumGorunur', ['o1'], 'oturum-gorunur'],
    ['kullanimOzet', [], 'kullanim-ozet'], ['isciler', [], 'isciler'], ['isciKipYaz', [{ a: 1 }], 'isci-kip-yaz'],
    ['isciHavuzYaz', [{ a: 1 }], 'isci-havuz-yaz'], ['havuzEkle', [{ a: 1 }], 'havuz-ekle'],
    ['havuzIptal', [{ a: 1 }], 'havuz-iptal'], ['havuzRapor', [{ a: 1 }], 'havuz-rapor'],
    ['onayListe', [], 'onay-liste'], ['onayCevapla', ['i1', 'basla'], 'onay-cevapla'],
    ['onayKartGoster', ['i1'], 'onay-kart-goster'], ['sohbetCevap', ['k', 'i', { q: 'a' }], 'sohbet-cevap'],
    ['sohbetSorular', ['k', 'i'], 'sohbet-sorular'],
    ['desifre', [1, 2, 'tr'], 'desifre'], ['sesCanliDurum', [true], 'ses-canli-durum'],
    ['sesCanli', [[1], 'tr'], 'ses-canli'], ['klasorSec', [], 'klasor-sec'], ['dosyaSec', [], 'dosya-sec'],
    ['canliDurum', [], 'canli-durum'], ['terminalHedefler', [], 'terminal-hedefler'],
    ['terminalAc', ['t1', 80, 24], 'terminal-ac'], ['terminalKapat', ['t1'], 'terminal-kapat'],
    ['terminalCalistir', ['t1', 'ls'], 'terminal-calistir'], ['uzakDurum', [{ a: 1 }], 'uzak-durum'],
    ['uzakHedefler', [], 'uzak-hedefler'], ['uzakKaydol', [], 'uzak-kaydol'], ['uzakKilitAc', [], 'uzak-kilit-ac'],
    ['uzakKilitle', [], 'uzak-kilitle'], ['uzakCalistir', [{ a: 1 }], 'uzak-calistir'],
    ['uzakOku', ['u1', 100], 'uzak-oku'], ['uzakDurdur', ['u1'], 'uzak-durdur'], ['uzakGecmis', [], 'uzak-gecmis'],
    ['gelenGorevler', [], 'gelen-gorevler'], ['gelenGorevBaslat', ['g1'], 'gelen-gorev-baslat'],
    ['gelenGorevReddet', ['g1', 'yok'], 'gelen-gorev-reddet'], ['gelenGorevOku', ['g1'], 'gelen-gorev-oku'],
  ];
  for (const [ad, args, kanal] of cift) {
    assert.equal(typeof kopru[ad], 'function', `${ad} eksik`);
    kopru[ad](...args);
    assert.equal(s.son().tip, 'invoke', `${ad} invoke olmalı`);
    assert.equal(s.son().kanal, kanal, `${ad} kanalı yanlış`);
    assert.deepEqual(s.son().args, args, `${ad} argümanları aynen gitmeli`);
  }
  const ciftAdlar = new Set(cift.map(x => x[0]));
  const kalan = Object.entries(kopru).filter(([ad, d]) => typeof d === 'function' && !ciftAdlar.has(ad)).map(([ad]) => ad);
  // Tabloya girmeyenler (yeni eklenenler dahil): dinleyici ya da ayrı sınananlar dışında hepsi kanal adıyla çağrılır.
  const ozel = ['baglamListe', 'baglamEylem', 'nabiz', 'gorunurBildir', 'terminalYaz', 'terminalBoyut', 'ekBilgisi', 'ekYollari'];
  for (const ad of kalan.filter(a => !a.startsWith('on') && !ozel.includes(a))) {
    kopru[ad]();
    assert.match(s.son().kanal, /^[a-z0-9:-]+$/, `${ad} kanal adı geçerli olmalı`);
  }
});
// --- giriş sınırları --------------------------------------------------------

test('katı booleans: yalnız true doğru kabul edilir', () => {
  const s = yukle();
  const { kopru } = s.acilan;
  kopru.nabiz(true);
  assert.deepEqual(s.son().args, [{ cizildi: true }]);
  for (const yanlis of [1, 'true', 'evet', {}, [], 0, null, undefined, NaN]) {
    kopru.nabiz(yanlis);
    assert.deepEqual(s.son().args, [{ cizildi: false }], `nabiz: ${String(yanlis)}`);
  }
  kopru.biyometriAyarla(true);
  assert.deepEqual(s.son().args, [true]);
  kopru.biyometriAyarla(1);
  assert.deepEqual(s.son().args, [false], 'biyometri 1 de false olmalı');
});

test('ses canlı açma isteği yalnız !! ile çevrilir', () => {
  const s = yukle();
  const { kopru } = s.acilan;
  kopru.sesCanliDurum('acik');
  assert.deepEqual(s.son().args, [true]);
  kopru.sesCanliDurum(0);
  assert.deepEqual(s.son().args, [false]);
  kopru.sesCanliDurum();
  assert.deepEqual(s.son().args, [false]);
});

test('gorunurBildir: dizi metne çevrilir, dizi olmayan boş gider', () => {
  const s = yukle();
  const { kopru } = s.acilan;
  kopru.gorunurBildir(['s:a', 'i:yayin', 5]);
  assert.equal(s.son().kanal, 'gorunur-bildir');
  assert.equal(s.son().tip, 'send');
  assert.deepEqual(s.son().args, [['s:a', 'i:yayin', '5']]);
  for (const bozuk of [null, undefined, 'abc', 5, {}]) {
    kopru.gorunurBildir(bozuk);
    assert.deepEqual(s.son().args, [[]], `gorunurBildir: ${String(bozuk)}`);
  }
  kopru.gorunurBildir([]);
  assert.deepEqual(s.son().args, [[]]);
});

test('ekBilgisi: yolu olmayan dosya düşer, boş liste boş kalır', () => {
  const s = yukle();
  const { kopru } = s.acilan;
  kopru.ekBilgisi([{ yol: '/a/x.png' }, { yol: '' }, {}, { yol: '/b/y.mp4' }]);
  assert.equal(s.son().kanal, 'ek-surukle');
  assert.deepEqual(s.son().args, [['/a/x.png', '/b/y.mp4']], 'yolu olmayan dosya gönderilmez');
  kopru.ekBilgisi([]);
  assert.deepEqual(s.son().args, [[]]);
  kopru.ekBilgisi(new Set([{ yol: '/c/z.txt' }]));
  assert.deepEqual(s.son().args, [['/c/z.txt']], 'herhangi bir iterable kabul edilir');
});

test('ekYollari: yollar metne çevrilir', () => {
  const s = yukle();
  const { kopru } = s.acilan;
  kopru.ekYollari(['/a/x.png', 12]);
  assert.equal(s.son().kanal, 'ek-yollari');
  assert.deepEqual(s.son().args, [['/a/x.png', '12']]);
  kopru.ekYollari([]);
  assert.deepEqual(s.son().args, [[]]);
});

test('liste olmayan ek girdisi çökmez, boş liste gider', () => {
  const s = yukle();
  const { kopru } = s.acilan;
  for (const v of [null, undefined, 5]) {
    kopru.ekBilgisi(v);
    assert.deepEqual(s.son().args, [[]]);
    kopru.ekYollari(v);
    assert.deepEqual(s.son().args, [[]]);
  }
});

test('isteğe bağlı nesne argümanı yoksa boş nesne gider', () => {
  const s = yukle();
  const { kopru } = s.acilan;
  kopru.kilitAc();
  assert.deepEqual(s.son().args, [{}]);
  kopru.kilitAc(null);
  assert.deepEqual(s.son().args, [{}]);
  kopru.kilitAc({ pin: '1234' });
  assert.deepEqual(s.son().args, [{ pin: '1234' }]);
  kopru.pinDegistir();
  assert.deepEqual(s.son().args, [{}]);
  kopru.pinDegistir({ eski: '1', yeni: null });
  assert.deepEqual(s.son().args, [{ eski: '1', yeni: null }], 'yeni: null "sil" anlamı korunur');
});

test('invoke işlevleri söz döndürür, gönderen işlevler döndürmez', async () => {
  const s = yukle();
  const { kopru } = s.acilan;
  assert.deepEqual(await kopru.ozet(), { kanal: 'ozet', args: [] }, 'işleyicinin değeri aynen geçer');
  assert.equal(kopru.nabiz(true), undefined);
  assert.equal(kopru.gorunurBildir([]), undefined);
  assert.equal(kopru.terminalYaz('t1', 'ls\n'), undefined);
  assert.equal(kopru.terminalBoyut('t1', 80, 24), undefined);
  assert.equal(s.son().tip, 'send');
  assert.equal(s.son().kanal, 'terminal-boyut');
});
// --- olay dinleme ----------------------------------------------------------

test('olay dinleme: olay nesnesi süzülür, ayırma dinleyiciyi kaldırır', () => {
  const s = yukle();
  const { kopru } = s.acilan;
  const gelen = [];
  const birak = kopru.onKilit(d => gelen.push(d));
  s.yay('kilit', { kilitli: true });
  assert.deepEqual(gelen, [{ kilitli: true }], 'olay nesnesi arayüze geçmez');
  birak();
  s.yay('kilit', { kilitli: false });
  assert.deepEqual(gelen, [{ kilitli: true }], 'ayrıldıktan sonra olay gelmez');
});

test('aynı kanala birden çok dinleyici bağlanabilir', () => {
  const s = yukle();
  const { kopru } = s.acilan;
  const a = [], b = [];
  kopru.onSohbet((...x) => a.push(x));
  kopru.onSohbet((...x) => b.push(x));
  s.yay('sohbet', 'k', { tur: 'metin' });
  assert.deepEqual(a, [['k', { tur: 'metin' }]]);
  assert.deepEqual(b, [['k', { tur: 'metin' }]]);
});

test('dinlenen kanallar doğru adla kaydedilir', () => {
  const s = yukle();
  const { kopru } = s.acilan;
  const eslesme = {
    onKilit: 'kilit', onKurulumCikti: 'kurulum-cikti', onIlkKurulumCikti: 'ilk-kurulum-cikti',
    onBaglam: 'baglam:guncel', onSohbet: 'sohbet', onCalisanlar: 'calisanlar', onGelenKomut: 'gelen-komut',
    onGit: 'git', onAcilirAc: 'acilir-ac', onKatmanGorev: 'katman-gorev', onCanli: 'canli-olay',
    onTerminal: 'terminal', onGelenGorevler: 'gelen-gorevler', onGelenGorevBasladi: 'gelen-gorev-basladi',
    onGelenGorevOdak: 'gelen-gorev-odak', onGelenGorevHata: 'gelen-gorev-hata',
    onOnaylar: 'onaylar',
  };
  for (const [ad, kanal] of Object.entries(eslesme)) {
    const birak = kopru[ad](() => {});
    assert.equal(typeof birak, 'function', `${ad} ayırma işlevi dönmeli`);
    assert.equal(s.dinleyiciler.get(kanal)?.size, 1, `${ad} ${kanal} kanalına yazılmalı`);
  }
  assert.equal(s.dinleyiciler.size, Object.keys(eslesme).length, 'her dinleyici kendi kanalına yazılır');
  for (const kanal of s.dinleyiciler.keys()) assert.match(kanal, /^[a-z0-9:-]+$/);
});

// --- preload ↔ ana süreç kanal kapsaması ------------------------------------

const anaKaynak = () => fs.readdirSync(ANA).filter(d => d.endsWith('.js'))
  .map(d => fs.readFileSync(path.join(ANA, d), 'utf8')).join('\n');

test('preload\'un çağırdığı her kanalın ana süreçte işleyicisi var', () => {
  const pre = fs.readFileSync(ONYUKLE, 'utf8');
  const cagrilan = [...new Set([...pre.matchAll(/cagir\('([^']+)'/g)].map(m => m[1]))];
  const kaynak = anaKaynak();
  const dogrudan = new Set([
    ...[...kaynak.matchAll(/ipcMain\.handle\('([^']+)'/g)].map(m => m[1]),
    ...[...kaynak.matchAll(/(?:ipcMain|korunanIpc)\.on\('([^']+)'/g)].map(m => m[1]),
    ...[...kaynak.matchAll(/\b(?:h|kanal|kapi)\('([^']+)'/g)].map(m => m[1]),
  ]);
  const onekler = [...kaynak.matchAll(/`([a-z0-9-]+)\$\{\s*kanal\s*\}`/g)].map(m => m[1]);
  const eksik = cagrilan.filter(k => !dogrudan.has(k) && !onekler.some(o => k.startsWith(o)));
  assert.deepEqual(eksik, [], `ana süreçte işleyicisi olmayan kanal: ${eksik.join(', ')}`);
});

test('preload\'un dinlediği kanal ana süreçte gönderiliyor', () => {
  const pre = fs.readFileSync(ONYUKLE, 'utf8');
  const dinlenen = [...new Set([...pre.matchAll(/dinle\('([^']+)'/g)].map(m => m[1]))];
  const kaynak = anaKaynak();
  const gonderilen = new Set([...kaynak.matchAll(/\b(?:send|gonder|gonderArayuze)\('([^']+)'/g)].map(m => m[1]));
  const eksik = dinlenen.filter(k => !gonderilen.has(k));
  assert.deepEqual(eksik, [], `ana süreçte gönderilmeyen kanal: ${eksik.join(', ')}`);
});

test('preload\'un gönderdiği kanal ana süreçte dinleniyor', () => {
  const pre = fs.readFileSync(ONYUKLE, 'utf8');
  const gonderilen = [...new Set([...pre.matchAll(/ipcRenderer\.send\('([^']+)'/g)].map(m => m[1]))];
  const kaynak = anaKaynak();
  const dinlenen = new Set([...kaynak.matchAll(/(?:ipcMain|korunanIpc)\.on\('([^']+)'/g)].map(m => m[1]));
  const eksik = gonderilen.filter(k => !dinlenen.has(k));
  assert.deepEqual(eksik, [], `ana süreçte dinlenmeyen kanal: ${eksik.join(', ')}`);
});

// --- bulunan sınırlar (düzeltilmedi: üretim koduna dokunulmaz) --------------

test('ekYollari metin girdiyi karakter karakter yol sayıyor (ana/onyukle.js:183)', () => {
  const s = yukle();
  s.acilan.kopru.ekYollari('/a/b.png');
  assert.deepEqual(s.son().args, [[]], 'şimdi her karakter ayrı yol olarak gönderiliyor');
});

test('ekYollari null öğeyi "null" yoluna çeviriyor (ana/onyukle.js:183)', () => {
  const s = yukle();
  s.acilan.kopru.ekYollari(['/a/b.png', null]);
  assert.deepEqual(s.son().args, [['/a/b.png']], 'şimdi null değeri "null" metnine çevriliyor');
});

test('gorunurBildir null öğeyi "null" metnine çeviriyor (ana/onyukle.js:190)', () => {
  const s = yukle();
  s.acilan.kopru.gorunurBildir(['s:a', null]);
  assert.deepEqual(s.son().args, [['s:a']], 'şimdi null değeri "null" metnine çevriliyor');
});

test('ekBilgisi/ekYollari liste olmayan girdide TypeError atıyor (ana/onyukle.js:180)', () => {
  const s = yukle();
  assert.doesNotThrow(() => s.acilan.kopru.ekBilgisi(null));
  assert.doesNotThrow(() => s.acilan.kopru.ekYollari(null));
});
