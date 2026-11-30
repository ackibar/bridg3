// Bağlam (sağ tık) menüsü ve ⌘R yenileme birim testleri.
// Saf modül (baglam-menu.js): yazı alanı, seçim, bağlantı, yol, komut, görsel, özel menülü öğe ve sınır denetimleri.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const os = require('os');
const {
  baglamMenuSablonu,
  yolGenislet,
  yolMu,
  temizKomut,
  komutMu,
  urlMu,
  menuGerekiyorMu,
} = require('../ana/baglam-menu');
const { macUygulamaSablonu } = require('../ana/menu');
const { t } = require('../ana/dil');

test('yolGenislet: tırnakları ayıklar, ~ işaretini kullanıcı ev dizinine genişletir', () => {
  assert.equal(yolGenislet('~/belgeler'), path.join(os.homedir(), 'belgeler'));
  assert.equal(yolGenislet('~'), os.homedir());
  assert.equal(yolGenislet('"~/proje/dosya.txt"'), path.join(os.homedir(), 'proje/dosya.txt'));
  assert.equal(yolGenislet("'/var/log/app.log'"), '/var/log/app.log');
  assert.equal(yolGenislet('`C:\\Bridg3\\ayar.json`'), 'C:\\Bridg3\\ayar.json');
  assert.equal(yolGenislet(''), '');
  assert.equal(yolGenislet(null), '');
});

test('urlMu: geçerli http/https adreslerini doğrular, satır sonlu ya da boş metinleri reddeder', () => {
  assert.equal(urlMu('https://bridg3.example.com'), true);
  assert.equal(urlMu('http://localhost:3000/api'), true);
  assert.equal(urlMu('https://google.com/search?q=test'), true);
  assert.equal(urlMu('ftp://sunucu'), false);
  assert.equal(urlMu('metin https://bridg3.example.com'), false);
  assert.equal(urlMu('https://bridg3.example.com\n'), false);
  assert.equal(urlMu(''), false);
});

test('temizKomut ve komutMu: tek satır kabuk komutlarını tanır, çok satırlı veya alakasız metni eler', () => {
  assert.equal(temizKomut('$ git status'), 'git status');
  assert.equal(temizKomut('% npm run test'), 'npm run test');
  assert.equal(temizKomut('PS C:\\Users> node app.js'), 'node app.js');

  // Bilinen kabuk komutları
  assert.equal(komutMu('npm test'), true);
  assert.equal(komutMu('git status'), true);
  assert.equal(komutMu('node --version'), true);
  assert.equal(komutMu('curl -I https://example.com'), true);
  assert.equal(komutMu('./derle.sh'), true);
  assert.equal(komutMu('cat dosya.txt | grep foo'), true);
  assert.equal(komutMu('mkdir -p test && cd test'), true);
  assert.equal(komutMu('foo --yardim'), true);

  // Çok satırlı metin komut sayılmaz (kural: çok satırlıysa seçenek görünmez)
  assert.equal(komutMu('npm test\nnode app.js'), false);
  assert.equal(komutMu('git status\r\ngit commit'), false);

  // Düz metin veya url komut sayılmaz
  assert.equal(komutMu('Merhaba bu bir normal metin.'), false);
  assert.equal(komutMu('https://github.com/project'), false);
  assert.equal(komutMu(''), false);
});

test('yolMu: var olan dosya/klasör yollarını denetler, çok satırlı veya var olmayan yolları eler', () => {
  const sahteVar = yol => yol.includes('var_olan_dosya') || yol === os.homedir();
  assert.equal(yolMu('~/var_olan_dosya.txt', { dosyaVarMi: sahteVar }), true);
  assert.equal(yolMu('/var_olan_dosya', { dosyaVarMi: sahteVar }), true);
  assert.equal(yolMu('var_olan_dosya/dizin', { dosyaVarMi: sahteVar }), true);

  // Var olmayan dosya yol sayılmaz
  assert.equal(yolMu('/yok/boyle/bir/dosya.txt', { dosyaVarMi: sahteVar }), false);
  // Çok satırlı metin yol sayılmaz
  assert.equal(yolMu('/yol/bir\n/yol/iki', { dosyaVarMi: sahteVar }), false);
});

test('1) Yazı alanı menüsü: editFlags uygunluğuna göre etkinleşir, Yenile ile biter', () => {
  const eylemler = [];
  const sablon = baglamMenuSablonu(
    {
      isEditable: true,
      editFlags: { canUndo: true, canRedo: false, canCut: false, canCopy: true, canPaste: true, canSelectAll: true },
    },
    { t, eylem: { yenile: () => eylemler.push('yenile') } },
  );

  const roller = sablon.filter(m => m.role).map(m => ({ role: m.role, enabled: m.enabled }));
  assert.deepEqual(roller, [
    { role: 'undo', enabled: true },
    { role: 'redo', enabled: false },
    { role: 'cut', enabled: false },
    { role: 'copy', enabled: true },
    { role: 'paste', enabled: true },
    { role: 'selectAll', enabled: true },
  ]);

  const sonMadde = sablon[sablon.length - 1];
  assert.equal(sonMadde.label, t('masaustu.menu.yenile'));
  assert.equal(sonMadde.accelerator, 'CmdOrCtrl+R');
  sonMadde.click();
  assert.deepEqual(eylemler, ['yenile']);
});

test('2) Genel metin seçimi menüsü: Kopyala, Yeni sohbette sor, Google\'da ara, Yenile', () => {
  const cagrilar = [];
  const sablon = baglamMenuSablonu(
    { selectionText: 'Örnek metin seçimi' },
    {
      t,
      eylem: {
        panoKopyala: m => cagrilar.push({ tur: 'kopyala', metin: m }),
        yeniSohbetteSor: m => cagrilar.push({ tur: 'yeniSohbet', metin: m }),
        googledaAra: m => cagrilar.push({ tur: 'google', metin: m }),
        yenile: () => cagrilar.push({ tur: 'yenile' }),
      },
    },
  );

  const etiketler = sablon.filter(m => m.label).map(m => m.label);
  assert.deepEqual(etiketler, [
    t('masaustu.menu.kopyala'),
    t('masaustu.baglam.yeni_sohbette_sor'),
    t('masaustu.baglam.googleda_ara'),
    t('masaustu.menu.yenile'),
  ]);

  // Eylemleri tetikle
  sablon.find(m => m.label === t('masaustu.baglam.yeni_sohbette_sor')).click();
  sablon.find(m => m.label === t('masaustu.baglam.googleda_ara')).click();
  assert.deepEqual(cagrilar, [
    { tur: 'yeniSohbet', metin: 'Örnek metin seçimi' },
    { tur: 'google', metin: 'Örnek metin seçimi' },
  ]);
});

test('3) Bağlantı menüsü: Tarayıcıda aç, Bağlantıyı kopyala; seçili bağlantıda sohbette sor ve ara eklenir', () => {
  const cagrilar = [];
  const eylem = {
    tarayicidaAc: u => cagrilar.push({ tur: 'ac', url: u }),
    baglantiKopyala: u => cagrilar.push({ tur: 'kopyala', url: u }),
    yeniSohbetteSor: m => cagrilar.push({ tur: 'sor', metin: m }),
    googledaAra: m => cagrilar.push({ tur: 'ara', metin: m }),
  };

  // Yalnız bağlantıya tıklama (seçimsiz)
  const yalinSablon = baglamMenuSablonu({ linkURL: 'https://bridg3.example.com' }, { t, eylem });
  const yalinEtiketler = yalinSablon.filter(m => m.label).map(m => m.label);
  assert.deepEqual(yalinEtiketler, [
    t('masaustu.baglam.tarayicida_ac'),
    t('masaustu.baglam.baglantiyi_kopyala'),
    t('masaustu.menu.yenile'),
  ]);
  yalinSablon.find(m => m.label === t('masaustu.baglam.tarayicida_ac')).click();
  assert.deepEqual(cagrilar, [{ tur: 'ac', url: 'https://bridg3.example.com' }]);

  // Seçili metin bir web adresi olduğunda
  cagrilar.length = 0;
  const secimSablon = baglamMenuSablonu({ selectionText: 'https://bridg3.example.com/belgeler' }, { t, eylem });
  const secimEtiketler = secimSablon.filter(m => m.label).map(m => m.label);
  assert.deepEqual(secimEtiketler, [
    t('masaustu.baglam.tarayicida_ac'),
    t('masaustu.baglam.baglantiyi_kopyala'),
    t('masaustu.baglam.yeni_sohbette_sor'),
    t('masaustu.baglam.googleda_ara'),
    t('masaustu.menu.yenile'),
  ]);
});

test('4) Dosya/klasör yolu menüsü: Mac\'te Finder, Windows\'ta Klasörde göster, Varsayılan aç, Yolu kopyala', () => {
  const sahteVar = yol => yol.includes('proje') || yol.includes('package.json');
  const cagrilar = [];
  const eylem = {
    finderdanGoster: y => cagrilar.push({ tur: 'goster', yol: y }),
    varsayilanUygulamaylaAc: y => cagrilar.push({ tur: 'varsayilan', yol: y }),
    yoluKopyala: y => cagrilar.push({ tur: 'kopyala', yol: y }),
    yeniSohbetteSor: m => cagrilar.push({ tur: 'sor', metin: m }),
  };

  // Mac (darwin)
  const macSablon = baglamMenuSablonu(
    { selectionText: '~/proje/dosya.txt' },
    { t, platform: 'darwin', dosyaVarMi: sahteVar, eylem },
  );
  const macEtiketler = macSablon.filter(m => m.label).map(m => m.label);
  assert.deepEqual(macEtiketler, [
    t('masaustu.baglam.finderda_goster'),
    t('masaustu.baglam.varsayilan_uygulamayla_ac'),
    t('masaustu.baglam.yolu_kopyala'),
    t('masaustu.baglam.yeni_sohbette_sor'),
    t('masaustu.menu.yenile'),
  ]);
  macSablon.find(m => m.label === t('masaustu.baglam.finderda_goster')).click();
  assert.equal(cagrilar[0].tur, 'goster');
  assert.equal(cagrilar[0].yol, path.join(os.homedir(), 'proje/dosya.txt'));

  // Windows (win32)
  cagrilar.length = 0;
  const winSablon = baglamMenuSablonu(
    { selectionText: 'C:\\proje\\package.json' },
    { t, platform: 'win32', dosyaVarMi: sahteVar, eylem },
  );
  const winEtiketler = winSablon.filter(m => m.label).map(m => m.label);
  assert.deepEqual(winEtiketler, [
    t('masaustu.baglam.klasorde_goster'),
    t('masaustu.baglam.varsayilan_uygulamayla_ac'),
    t('masaustu.baglam.yolu_kopyala'),
    t('masaustu.baglam.yeni_sohbette_sor'),
    t('masaustu.menu.yenile'),
  ]);
});

test('5) Komut menüsü: Tek satır komutta "Terminalde çalıştır" çıkar, çok satırlıda çıkmaz', () => {
  const cagrilar = [];
  const eylem = {
    terminaldeYaz: k => cagrilar.push({ tur: 'terminal', komut: k }),
  };

  // Tek satır komut
  const tekSatir = baglamMenuSablonu({ selectionText: '$ npm run duman' }, { t, eylem });
  const tekEtiketler = tekSatir.filter(m => m.label).map(m => m.label);
  assert.deepEqual(tekEtiketler, [
    t('masaustu.baglam.terminalde_calistir'),
    t('masaustu.menu.kopyala'),
    t('masaustu.baglam.yeni_sohbette_sor'),
    t('masaustu.baglam.googleda_ara'),
    t('masaustu.menu.yenile'),
  ]);
  tekSatir.find(m => m.label === t('masaustu.baglam.terminalde_calistir')).click();
  assert.deepEqual(cagrilar, [{ tur: 'terminal', komut: 'npm run duman' }]); // '$ ' atılmış

  // Çok satırlı komut (Terminalde çalıştır çıkmaz)
  cagrilar.length = 0;
  const cokSatir = baglamMenuSablonu({ selectionText: 'npm run duman\nnode test.js' }, { t, eylem });
  const cokEtiketler = cokSatir.filter(m => m.label).map(m => m.label);
  assert.equal(cokEtiketler.includes(t('masaustu.baglam.terminalde_calistir')), false);
  assert.equal(cokEtiketler.includes(t('masaustu.menu.kopyala')), true);
});

test('6) Görsel menüsü: Görseli kopyala ve Görseli farklı kaydet', () => {
  const cagrilar = [];
  const eylem = {
    gorseliKopyala: (x, y, src) => cagrilar.push({ tur: 'kopyala', x, y, src }),
    gorseliFarkliKaydet: src => cagrilar.push({ tur: 'kaydet', src }),
  };

  const sablon = baglamMenuSablonu(
    { mediaType: 'image', x: 100, y: 150, srcURL: 'https://bridg3.example.com/resim.png' },
    { t, eylem },
  );
  const etiketler = sablon.filter(m => m.label).map(m => m.label);
  assert.deepEqual(etiketler, [
    t('masaustu.baglam.gorseli_kopyala'),
    t('masaustu.baglam.gorseli_kaydet'),
    t('masaustu.menu.yenile'),
  ]);

  sablon.find(m => m.label === t('masaustu.baglam.gorseli_kopyala')).click();
  sablon.find(m => m.label === t('masaustu.baglam.gorseli_kaydet')).click();
  assert.deepEqual(cagrilar, [
    { tur: 'kopyala', x: 100, y: 150, src: 'https://bridg3.example.com/resim.png' },
    { tur: 'kaydet', src: 'https://bridg3.example.com/resim.png' },
  ]);
});

test('7) Özel menülü öğe: preventDefault() yapan bileşenler için yerel bağlam menüsü engellenir', () => {
  // menuGerekiyorMu saf denetimi
  assert.equal(menuGerekiyorMu({ defaultPrevented: true }), false);
  assert.equal(menuGerekiyorMu({ defaultPrevented: false }), true);
  assert.equal(menuGerekiyorMu(null), true);

  // Uygulamanın özel sağ tık menüleri (oturum listesi, sekme çubuğu, not kategorileri, arşiv vb.):
  // Tüm bu bileşenler kendi contextmenu dinleyicilerinde e.preventDefault() çağırır.
  const ozelBilesenler = [
    'sekme-cubugu',
    'oturum-listesi-arayuz',
    'oturum-not-kategori-arayuz',
    'oturum-arsiv-arayuz',
    'oturum-gruplari',
  ];

  for (const bilesen of ozelBilesenler) {
    const olay = {
      bilesen,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
    };
    // Bileşenin contextmenu işleyicisi çalışır ve preventDefault() yapar
    olay.preventDefault();
    // Yerel Electron menüsü bu durumda açılmamalıdır
    assert.equal(menuGerekiyorMu(olay), false, `${bilesen} için native menü engellenmeli`);
  }
});

test('8) Menü sadeliği: hiçbir bağlamda ~8 maddeden fazla seçenek çıkmaz', () => {
  const senaryolar = [
    { isEditable: true, editFlags: { canUndo: true, canRedo: true, canCut: true, canCopy: true, canPaste: true, canSelectAll: true } },
    { selectionText: 'normal metin' },
    { selectionText: 'https://bridg3.example.com' },
    { linkURL: 'https://bridg3.example.com' },
    { selectionText: '~/proje', dosyaVarMi: () => true },
    { selectionText: 'npm run duman' },
    { mediaType: 'image', srcURL: 'https://bridg3.example.com/resim.png' },
    {}, // boş tıklama
  ];

  for (const s of senaryolar) {
    const sablon = baglamMenuSablonu(s, { t, dosyaVarMi: s.dosyaVarMi });
    const tiklanabilirSayi = sablon.filter(m => m.label && m.type !== 'separator').length;
    assert.ok(tiklanabilirSayi <= 8, `Madde sayısı ${tiklanabilirSayi} <= 8 olmalı (senaryo: ${JSON.stringify(s)})`);
    const son = sablon[sablon.length - 1];
    assert.equal(son.label, t('masaustu.menu.yenile'));
    assert.equal(son.accelerator, 'CmdOrCtrl+R');
  }
});

test('9) ⌘R düzeltmesi: Mac uygulama menüsünde Görünüm → Yenile eylem.yenile çağırır', () => {
  let yenilendi = false;
  const eylem = {
    git: () => {},
    cik: () => {},
    yenile: () => { yenilendi = true; },
  };

  const sablon = macUygulamaSablonu(t, eylem);
  const gorunumMenu = sablon.find(m => m.label === t('masaustu.menu.gorunum'));
  assert.ok(gorunumMenu);

  const yenileMadde = gorunumMenu.submenu.find(m => m.label === t('masaustu.menu.yenile'));
  assert.ok(yenileMadde);
  assert.equal(yenileMadde.accelerator, 'CmdOrCtrl+R');
  assert.equal(yenileMadde.role, undefined); // role:'reload' değil, özel click eylemi

  yenileMadde.click();
  assert.equal(yenilendi, true);
});
