// Üst katman: kip geçişi ve boyutlar, ekran başına konum ve ekran dışı düzeltme, kısayol seçimi, bağlam (sahte osascript / PowerShell),
// eylem istemi, bağlam kapalıyken mesaja eklenmemesi, ekler ve sohbet dökümü. Electron kullanılmaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const kip = require('../ana/katman-kip');
const { baglamOku, baglamMetni, acikUygulamalar, MAC_BETIK } = require('../ana/katman-baglam');
const eylem = require('../ana/katman-eylem');
const mesaj = require('../ana/katman-mesaj');
const { ayarDeposu } = require('../ana/ayar');
const { tepsiSablonu } = require('../ana/menu');
const { t } = require('../ana/dil');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'katman-'));
const ALAN = { x: 0, y: 25, width: 1440, height: 875 };

// --- Kip ve boyutlar ---
test('kip geçişi: kısayol gizli/hap → panel, panel → hap; Esc panel → hap; tık hap → panel; kapat → gizli', () => {
  assert.equal(kip.sonrakiKip('gizli', 'kisayol'), 'panel');
  assert.equal(kip.sonrakiKip('hap', 'kisayol'), 'panel');
  assert.equal(kip.sonrakiKip('panel', 'kisayol'), 'hap');
  assert.equal(kip.sonrakiKip('panel', 'esc'), 'hap');
  assert.equal(kip.sonrakiKip('hap', 'esc'), 'hap');
  assert.equal(kip.sonrakiKip('gizli', 'esc'), 'gizli');
  assert.equal(kip.sonrakiKip('hap', 'tikla'), 'panel');
  assert.equal(kip.sonrakiKip('gizli', 'ac'), 'panel');
  for (const k of ['gizli', 'hap', 'panel']) assert.equal(kip.sonrakiKip(k, 'kapat'), 'gizli');
  assert.equal(kip.sonrakiKip('panel', 'bilinmeyen'), 'panel');
});

test('boyutlar: panel ≈430×820 ekranın sağında; hap küçük yuvarlak, üst ortada', () => {
  assert.deepEqual([kip.PANEL.genislik, kip.PANEL.yukseklik], [430, 820]);
  const p = kip.varsayilanPanel(ALAN);
  assert.equal(p.width, 430); assert.equal(p.height, 820);
  assert.ok(p.x + p.width <= ALAN.x + ALAN.width && p.x > ALAN.width / 2, 'sağda');
  assert.ok(p.y >= ALAN.y && p.y + p.height <= ALAN.y + ALAN.height);
  const h = kip.hapSinirlari(ALAN);
  assert.equal(h.width, h.height);
  assert.ok(h.width <= 64);
  assert.equal(h.x + h.width / 2, ALAN.width / 2, 'yatay ortada');
  assert.ok(h.y - ALAN.y < 40, 'üstte');
});

test('alçak ekranda panelin boyu kısalır ve ekrana sığar', () => {
  const alan = { x: 0, y: 0, width: 1280, height: 700 };
  const p = kip.varsayilanPanel(alan);
  assert.ok(p.height <= alan.height && p.y >= 0 && p.y + p.height <= alan.height);
});

// --- Konum kalıcılığı ---
test('konum ekran başına kalıcı: kaydedilen ekranda geri gelir, başka ekran varsayılanı kullanır', () => {
  const depo = new kip.KonumDeposu(path.join(gecici(), 'k.json'));
  const e1 = { id: 1, workArea: ALAN }, e2 = { id: 2, workArea: { x: 1440, y: 0, width: 1920, height: 1080 } };
  depo.yaz(1, { x: 200, y: 100, width: 500, height: 600 });
  assert.deepEqual(kip.panelSinirlari(depo, e1), { x: 200, y: 100, width: 500, height: 600 });
  assert.deepEqual(kip.panelSinirlari(depo, e2), kip.varsayilanPanel(e2.workArea));
  depo.yaz(2, { x: 1500, y: 50, width: 450, height: 700 });
  assert.deepEqual(new kip.KonumDeposu(depo.yol).al(2), { x: 1500, y: 50, width: 450, height: 700 }, 'yeni örnek dosyadan okur');
  assert.deepEqual(kip.panelSinirlari(depo, e1), { x: 200, y: 100, width: 500, height: 600 }, 'öbür ekran bozulmaz');
});

test('bozuk ya da eksik konum dosyası varsayılana düşer', () => {
  const d = gecici();
  const yol = path.join(d, 'k.json');
  assert.equal(new kip.KonumDeposu(yol).al(1), null);
  fs.writeFileSync(yol, '{bozuk');
  assert.equal(new kip.KonumDeposu(yol).al(1), null);
  fs.writeFileSync(yol, JSON.stringify({ 1: { x: 'a', y: 1, width: 5, height: 5 } }));
  assert.equal(new kip.KonumDeposu(yol).al(1), null);
  const depo = new kip.KonumDeposu(yol);
  depo.yaz(1, { x: NaN, y: 1, width: 1, height: 1 }); // geçersiz yazılmaz
  assert.equal(depo.al(1), null);
});

test('ekran dışına taşan konum içeri alınır; boy ekrana sığdırılır', () => {
  const depo = new kip.KonumDeposu(path.join(gecici(), 'k.json'));
  const e = { id: 1, workArea: ALAN };
  depo.yaz(1, { x: 5000, y: -400, width: 430, height: 820 }); // artık bağlı olmayan ekrandan kalma
  const s = kip.panelSinirlari(depo, e);
  assert.ok(s.x >= ALAN.x && s.x + s.width <= ALAN.x + ALAN.width, 'yatay içeride');
  assert.ok(s.y >= ALAN.y && s.y + s.height <= ALAN.y + ALAN.height, 'dikey içeride');
  assert.equal(s.width, 430);
  depo.yaz(1, { x: 0, y: 0, width: 3000, height: 3000 });
  const b = kip.panelSinirlari(depo, e);
  assert.ok(b.width <= ALAN.width && b.height <= ALAN.height);
  assert.deepEqual(kip.iceriAl({ x: 100, y: 100, width: 430, height: 500 }, ALAN), { x: 100, y: 100, width: 430, height: 500 }, 'içerideyse dokunulmaz');
});

// --- Kısayol ---
test('kısayol platform seçimi: Mac ⌥Boşluk, Windows Ctrl+Alt+Boşluk', () => {
  assert.deepEqual(kip.kisayolSec({ platform: 'darwin' }), { kisayol: 'Alt+Space', varsayilan: 'Alt+Space', gecersiz: false });
  assert.equal(kip.kisayolSec({ platform: 'win32' }).kisayol, 'Ctrl+Alt+Space');
  assert.equal(kip.kisayolSec({ platform: 'linux' }).kisayol, 'Ctrl+Alt+Space');
  assert.equal(kip.kisayolSec({ platform: 'win32', ayar: '' }).kisayol, 'Ctrl+Alt+Space');
});

test('kısayol ayardan değişir; geçersiz ve Windows Alt+Boşluk (sistem menüsü) reddedilir', () => {
  assert.deepEqual(kip.kisayolSec({ platform: 'win32', ayar: 'Ctrl+Shift+B' }), { kisayol: 'Ctrl+Shift+B', varsayilan: 'Ctrl+Alt+Space', gecersiz: false });
  assert.equal(kip.kisayolSec({ platform: 'darwin', ayar: 'Command+Shift+Space' }).kisayol, 'Command+Shift+Space');
  for (const kotu of ['Alt+Space', 'Space', 'Shift+A', 'Ctrl+', 'Ctrl+Alt+Boşluk', 'Foo+K', 5]) {
    const s = kip.kisayolSec({ platform: 'win32', ayar: kotu });
    assert.equal(s.kisayol, 'Ctrl+Alt+Space', String(kotu));
    assert.equal(s.gecersiz, true, String(kotu));
  }
  assert.equal(kip.kisayolGecerliMi('Alt+Space', 'darwin'), true, 'Mac varsayılanı geçerli');
  assert.equal(kip.kisayolGecerliMi('Alt+Space', 'win32'), false);
});

// --- Bağlam ---
test('Mac bağlamı: uygulama adı ve pencere başlığı (sahte osascript)', async () => {
  const cagrilar = [];
  const calistir = async (komut, args) => { cagrilar.push([komut, args]); return { stdout: 'Safari\tBridg3 - Google Arama\n' }; };
  const b = await baglamOku({ platform: 'darwin', calistir });
  assert.deepEqual(b, { uygulama: 'Safari', baslik: 'Bridg3 - Google Arama', izin: true });
  assert.equal(cagrilar[0][0], 'osascript');
  assert.ok(cagrilar[0][1].join(' ').includes('System Events') && MAC_BETIK.includes('frontmost') && MAC_BETIK.includes('front window'));
});

test('Mac: Erişilebilirlik izni yok → yalnız uygulama adı, izin false', async () => {
  const b = await baglamOku({ platform: 'darwin', calistir: async () => ({ stdout: 'Finder\t!izin\n' }) });
  assert.deepEqual(b, { uygulama: 'Finder', baslik: '', izin: false });
  const c = await baglamOku({ platform: 'darwin', calistir: async () => { throw Object.assign(new Error('x'), { stderr: 'execution error: Not authorized to send Apple events to System Events. (-1743)' }); } });
  assert.deepEqual(c, { uygulama: '', baslik: '', izin: false });
});

test('pencere başlığı yoksa boş başlık; başka hata izin sorunu sayılmaz; başlıktaki satır sonu ve sekme temizlenir', async () => {
  assert.deepEqual(await baglamOku({ platform: 'darwin', calistir: async () => ({ stdout: 'Dock\t\n' }) }), { uygulama: 'Dock', baslik: '', izin: true });
  assert.deepEqual(await baglamOku({ platform: 'darwin', calistir: async () => { throw new Error('zaman aşımı'); } }), { uygulama: '', baslik: '', izin: true });
  const b = await baglamOku({ platform: 'darwin', calistir: async () => ({ stdout: 'Notlar\tilk\tikinci\nüçüncü\n' }) });
  assert.equal(b.baslik, 'ilk ikinci üçüncü');
  assert.equal((await baglamOku({ platform: 'linux', calistir: async () => assert.fail('çağrılmamalı') })).uygulama, '');
});

test('Windows bağlamı: PowerShell ile ön plan pencere başlığı (sahte)', async () => {
  const cagrilar = [];
  const b = await baglamOku({ platform: 'win32', calistir: async (komut, args) => { cagrilar.push([komut, args]); return { stdout: 'chrome\tYeni sekme - Google Chrome\r\n' }; } });
  assert.deepEqual(b, { uygulama: 'chrome', baslik: 'Yeni sekme - Google Chrome', izin: true });
  assert.equal(cagrilar[0][0], 'powershell.exe');
  assert.ok(cagrilar[0][1].includes('-NoProfile') && cagrilar[0][1].join(' ').includes('GetForegroundWindow'));
});

test('bağlam metni biçimi: [Bağlam: <uygulama> — <başlık>]', () => {
  const et = t('masaustu.katman.baglam.etiket');
  assert.equal(et, 'Bağlam');
  assert.equal(baglamMetni({ uygulama: 'Safari', baslik: 'Google' }, et), '[Bağlam: Safari — Google]');
  assert.equal(baglamMetni({ uygulama: 'Finder', baslik: '' }, et), '[Bağlam: Finder]');
  assert.equal(baglamMetni({ uygulama: '', baslik: 'x' }, et), '');
  assert.equal(baglamMetni(null, et), '');
  assert.equal(baglamMetni({ uygulama: 'A\nB', baslik: 'x\ty' }, et), '[Bağlam: A B — x y]');
});

test('açık uygulamalar listesi: Mac ve Windows çıktısı temizlenir, Bridg3/Electron elenir, hata boş dizi döner', async () => {
  const mac = await acikUygulamalar({ platform: 'darwin', calistir: async () => ({ stdout: 'Safari\nFinder\nBridg3\nElectron\nsafari\nCode\n' }) });
  assert.deepEqual(mac, ['Code', 'Finder', 'Safari']);
  const win = await acikUygulamalar({ platform: 'win32', calistir: async () => ({ stdout: 'chrome\r\nCode\r\nBridg3\r\n' }) });
  assert.deepEqual(win, ['chrome', 'Code']);
  assert.deepEqual(await acikUygulamalar({ platform: 'darwin', calistir: async () => { throw new Error('hata'); } }), []);
  assert.deepEqual(await acikUygulamalar({ platform: 'linux' }), []);
});

// --- Eylemler ---
const ET = { baglam: 'Bağlam', pano: 'Pano' };

test('varsayılan hızlı eylemler: 4 tane, adları ve istemleri sözlükten', () => {
  const l = eylem.eylemListesi(undefined, t);
  assert.deepEqual(l.map(e => e.id), ['ozetle', 'cevir', 'ne_yapmali', 'gorev']);
  assert.deepEqual(l.map(e => e.ad), ['Bunu özetle', 'Bunu çevir (TR↔EN)', 'Bu ekranda ne yapmalıyım?', 'Görev olarak işçiye gönder']);
  assert.ok(l.every(e => e.istem.length > 10));
  assert.deepEqual(l.map(e => e.tur), ['sohbet', 'sohbet', 'sohbet', 'gorev']);
  const en = eylem.eylemListesi(undefined, k => require('../../ortak/dil/en.js').default?.[k] ?? k);
  assert.equal(en.length, 4);
});

test('liste ayardan düzenlenir: özel eylem, geçersizler atılır; boş liste bilerek boş', () => {
  const l = eylem.eylemListesi([{ anahtar: 'ozetle' }, { ad: ' Kod incele ', istem: ' Kodu incele. ' }, { ad: 'istemsiz' }, null, 5, { anahtar: 'ozetle', ad: 'Kısa özet' }], t);
  assert.deepEqual(l.map(e => e.ad), ['Bunu özetle', 'Kod incele', 'Kısa özet']);
  assert.equal(l[1].istem, 'Kodu incele.');
  assert.equal(l[1].tur, 'sohbet');
  assert.notEqual(l[0].id, l[1].id);
  assert.deepEqual(eylem.eylemListesi([], t), []);
  assert.equal(eylem.eylemListesi(Array.from({ length: 30 }, (_, i) => ({ ad: `a${i}`, istem: 'x' })), t).length, eylem.EN_FAZLA);
  assert.equal(eylem.eylemleriTemizle('x'), null);
  assert.deepEqual(eylem.eylemleriTemizle([{ ad: 'a', istem: 'b', ek: 'ekran', tur: 'gorev', kotu: 1 }, { ad: 'yalniz-ad' }]), [{ ad: 'a', istem: 'b', ek: 'ekran', tur: 'gorev' }]);
});

test('istem kurulumu: eylem istemi + bağlam + pano; pano isteyen eylem boşsa eksik', () => {
  const [ozet, , ekranE, gorev] = eylem.eylemListesi(undefined, t);
  const baglam = { uygulama: 'Safari', baslik: 'Haber' };
  const r = eylem.istemKur({ eylem: ozet, baglam, baglamAcik: true, ogeler: [{ tur: 'metin', metin: 'uzun bir metin' }], etiketler: ET });
  assert.equal(r.eksik, false);
  assert.ok(r.metin.startsWith('[Bağlam: Safari — Haber]\n\n' + ozet.istem));
  assert.ok(r.metin.includes('Pano:\n"""\nuzun bir metin\n"""'));
  assert.equal(eylem.istemKur({ eylem: ozet, baglam, baglamAcik: true, ogeler: [], etiketler: ET }).eksik, true);
  assert.equal(eylem.istemKur({ eylem: ekranE, baglam, baglamAcik: false, ogeler: [{ tur: 'gorsel' }], etiketler: ET }).eksik, false);
  const g = eylem.istemKur({ eylem: gorev, baglam, baglamAcik: false, ogeler: [], etiketler: ET });
  assert.equal(g.eksik, false, 'ek istemeyen eylem kendi başına gider');
  assert.equal(g.tur, 'gorev');
});

test('bağlam kapalıyken mesaja eklenmez; açıkken eklenir', () => {
  const baglam = { uygulama: 'Safari', baslik: 'Haber' };
  assert.equal(eylem.mesajKur({ metin: 'merhaba', baglam, baglamAcik: false, etiketler: ET }), 'merhaba');
  assert.equal(eylem.mesajKur({ metin: 'merhaba', baglam, baglamAcik: true, etiketler: ET }), '[Bağlam: Safari — Haber]\n\nmerhaba');
  assert.ok(!eylem.istemKur({ eylem: eylem.eylemListesi(undefined, t)[3], baglam, baglamAcik: false, ogeler: [], etiketler: ET }).metin.includes('Bağlam'));
  assert.equal(eylem.mesajKur({ metin: '', baglam, baglamAcik: false, etiketler: ET }), '');
});

test('hazır uygulama profilleri: Premiere, Chrome, Safari, Finder, Code / Visual Studio Code varsayılanları ve dil karşılıkları', () => {
  const pr = eylem.profilSec({ uygulama: 'Adobe Premiere Pro' }, t);
  assert.equal(pr.profil, 'Adobe Premiere Pro');
  assert.deepEqual(pr.eylemler.map(e => [e.id, e.ek, e.tur]), [
    ['premiere_sahne', 'ekran', 'sohbet'],
    ['premiere_kesim', 'ekran', 'sohbet'],
    ['premiere_altyazi', 'pano', 'sohbet'],
  ]);
  for (const tar of ['Google Chrome', 'Safari']) {
    const s = eylem.profilSec({ uygulama: tar }, t);
    assert.equal(s.profil, tar);
    assert.deepEqual(s.eylemler.map(e => [e.id, e.ek, e.tur]), [
      ['tarayici_ozetle', 'pano', 'sohbet'],
      ['tarayici_cevir', 'pano', 'sohbet'],
      ['tarayici_gorev', null, 'gorev'],
    ]);
  }
  const fn = eylem.profilSec({ uygulama: 'Finder' }, t);
  assert.equal(fn.profil, 'Finder');
  assert.deepEqual(fn.eylemler.map(e => [e.id, e.ek, e.tur]), [['finder_gorev', 'pano', 'gorev']]);
  for (const kod of ['Code', 'Visual Studio Code']) {
    const c = eylem.profilSec({ uygulama: kod }, t);
    assert.equal(c.profil, kod);
    assert.deepEqual(c.eylemler.map(e => [e.id, e.ek, e.tur]), [['code_hata', 'pano', 'sohbet']]);
  }
  const enCevir = k => require('../../ortak/dil/en.js').default?.[k] ?? k;
  const enPr = eylem.profilSec({ uygulama: 'Safari' }, enCevir);
  assert.equal(enPr.eylemler[0].ad, 'Summarize page');
});

test('profil seçimi: büyük/küçük harf duyarsız eşleşme; eşleşme yoksa genel liste (katmanEylemler ya da VARSAYILAN)', () => {
  const s1 = eylem.profilSec({ uygulama: '  sAfArI  ' }, t);
  assert.equal(s1.profil, 'Safari');
  assert.equal(s1.eylemler[0].id, 'tarayici_ozetle');
  const s2 = eylem.profilSec({ uygulama: 'fInDeR' }, t);
  assert.equal(s2.profil, 'Finder');
  assert.equal(s2.eylemler[0].id, 'finder_gorev');
  const genel = eylem.profilSec({ uygulama: 'Notes' }, t);
  assert.equal(genel.profil, null);
  assert.deepEqual(genel.eylemler.map(e => e.id), ['ozetle', 'cevir', 'ne_yapmali', 'gorev']);
  const ozelGenel = eylem.profilSec({ uygulama: 'Notes', eylemler: [{ ad: 'Özel genel', istem: 'Genel istem' }] }, t);
  assert.equal(ozelGenel.profil, null);
  assert.deepEqual(ozelGenel.eylemler.map(e => e.ad), ['Özel genel']);
  const bosUygulama = eylem.profilSec({ uygulama: '' }, t);
  assert.equal(bosUygulama.profil, null);
  assert.equal(bosUygulama.eylemler.length, 4);
});

// --- Ayar ---
test('ayar: katman alanları doğrulanır (kısayol, bağlam, tema, eylem listesi, uygulama profilleri ve varsayılana dönüş)', () => {
  const yol = path.join(gecici(), 'ayar.json');
  const d = ayarDeposu({ yol: () => yol, varsayilan: {} });
  assert.equal(d.al().katmanBaglam, undefined, 'varsayılan: ayarda yok → kapalı sayılır');
  let a = d.guncelle({ katmanBaglam: true, katmanTema: 'acik', katmanKisayol: 'Ctrl+Shift+B' });
  assert.deepEqual([a.katmanBaglam, a.katmanTema, a.katmanKisayol], [true, 'acik', 'Ctrl+Shift+B']);
  a = d.guncelle({ katmanBaglam: 'evet', katmanTema: 'mor', katmanKisayol: 'saçma' });
  assert.deepEqual([a.katmanBaglam, a.katmanTema, a.katmanKisayol], [true, 'acik', 'Ctrl+Shift+B'], 'geçersizler yok sayılır');
  a = d.guncelle({ katmanKisayol: '' });
  assert.equal(a.katmanKisayol, '');
  a = d.guncelle({ katmanEylemler: [{ ad: 'A', istem: 'B' }, { kotu: 1 }] });
  assert.deepEqual(a.katmanEylemler, [{ ad: 'A', istem: 'B' }]);
  a = d.guncelle({ katmanEylemler: 'x' });
  assert.deepEqual(a.katmanEylemler, [{ ad: 'A', istem: 'B' }], 'geçersiz liste yazılmaz');
  a = d.guncelle({ katmanEylemler: null });
  assert.equal(a.katmanEylemler, undefined, 'null varsayılana döner');
  // katmanProfiller: geçerli kayıtlar saklanır, bozuk kayıtlar yok sayılır, null varsayılana döner
  a = d.guncelle({
    katmanProfiller: {
      ' Notes ': [{ ad: ' Not özetle ', istem: ' Notu özetle ', ek: 'pano', tur: 'sohbet', fazlalik: 1 }, { ad: 'istemsiz' }],
      BozukDiziDegil: 'metin',
      BozukOgeler: [{ yalnizAd: 'x' }],
      '': [{ ad: 'BosAd', istem: 'x' }],
    },
  });
  assert.deepEqual(a.katmanProfiller, { Notes: [{ ad: 'Not özetle', istem: 'Notu özetle', ek: 'pano', tur: 'sohbet' }] });
  const secim = eylem.profilSec({ uygulama: 'notes', profiller: a.katmanProfiller }, t);
  assert.equal(secim.profil, 'Notes');
  assert.equal(secim.eylemler[0].ad, 'Not özetle');
  a = d.guncelle({ katmanProfiller: 'bozuk' });
  assert.deepEqual(a.katmanProfiller, { Notes: [{ ad: 'Not özetle', istem: 'Notu özetle', ek: 'pano', tur: 'sohbet' }] }, 'geçersiz nesne yazılmaz');
  a = d.guncelle({ katmanProfiller: [1, 2] });
  assert.deepEqual(a.katmanProfiller, { Notes: [{ ad: 'Not özetle', istem: 'Notu özetle', ek: 'pano', tur: 'sohbet' }] }, 'dizi yazılmaz');
  a = d.guncelle({ katmanProfiller: null });
  assert.equal(a.katmanProfiller, undefined, 'null varsayılan profillere döner');
  assert.equal(eylem.profilSec({ uygulama: 'Safari', profiller: a.katmanProfiller }, t).profil, 'Safari');
});

// --- Tepsi ---
test('tepsi menüsünde "Üst katman" aç/kapa (onay kutusu); katman yoksa görünmez', () => {
  const ac = [];
  const m = tepsiSablonu(t, { ac() {}, git() {}, cik() {}, katmanDegistir: () => ac.push(1) }, { katman: true });
  const o = m.find(x => x.label === 'Üst katman');
  assert.equal(o.type, 'checkbox'); assert.equal(o.checked, true);
  o.click();
  assert.equal(ac.length, 1);
  assert.equal(tepsiSablonu(t, { ac() {}, git() {}, cik() {} }, {}).some(x => x.label === 'Üst katman'), false);
  assert.equal(tepsiSablonu(t, { ac() {}, git() {}, cik() {} }, { katman: false }).find(x => x.label === 'Üst katman').checked, false);
});

// --- Sohbet dökümü ---
test('döküm: akan metin tek balon olur, araç ve izin satırı, bitti hata', () => {
  const d = mesaj.yeniDurum();
  mesaj.benEkle(d, 'selam', ['Pano']);
  assert.equal(d.mesgul, true);
  mesaj.olayUygula(d, { tur: 'parca', metin: 'Mer' }); mesaj.olayUygula(d, { tur: 'parca', metin: 'haba' });
  assert.equal(d.mesajlar.at(-1).metin, 'Merhaba'); assert.equal(d.mesajlar.at(-1).canli, true);
  mesaj.olayUygula(d, { tur: 'metin', metin: 'Merhaba!' });
  assert.deepEqual(d.mesajlar.at(-1), { rol: 'o', metin: 'Merhaba!', canli: false });
  mesaj.olayUygula(d, { tur: 'arac', ozet: 'Read x' });
  mesaj.olayUygula(d, { tur: 'izin', id: 'i1', ozet: 'Bash ls' });
  assert.equal(d.izinler.length, 1);
  mesaj.olayUygula(d, { tur: 'izin-karar', id: 'i1' });
  assert.equal(d.izinler.length, 0);
  mesaj.olayUygula(d, { tur: 'bitti', hata: false, sonuc: '' });
  assert.equal(d.mesgul, false);
  mesaj.olayUygula(d, { tur: 'bitti', hata: true, sonuc: 'limit' });
  assert.equal(d.mesajlar.at(-1).rol, 'hata');
  assert.equal(mesaj.olayUygula(d, { tur: 'dusunuyor' }), false);
});

test('döküm en çok AZAMI_MESAJ tutar', () => {
  const d = mesaj.yeniDurum();
  for (let i = 0; i < mesaj.AZAMI_MESAJ + 20; i++) mesaj.benEkle(d, `m${i}`);
  assert.equal(d.mesajlar.length, mesaj.AZAMI_MESAJ);
  assert.equal(d.mesajlar.at(-1).metin, `m${mesaj.AZAMI_MESAJ + 19}`);
});
