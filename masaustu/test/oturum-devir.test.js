const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { oturumDevriKur, esikAstiMi, gosterimYolu } = require('../ana/oturum-devir');
const { t } = require('../ana/dil');

test('esikAstiMi: token VE sıkıştırma birlikte gerekir; biri tek başına yetmez', () => {
  // Varsayılan eşikler: token 150000, sıkıştırma 3
  assert.equal(esikAstiMi({ olcu: { token: 149999, sikistirma: 5 } }).asti, false);
  assert.equal(esikAstiMi({ olcu: { token: 150000, sikistirma: 0 } }).asti, false);
  assert.equal(esikAstiMi({ olcu: { token: 1000, sikistirma: 3 } }).asti, false);
  assert.equal(esikAstiMi({ olcu: { token: 150000, sikistirma: 2 } }).asti, false);
  assert.equal(esikAstiMi({ olcu: { token: 150000, sikistirma: 3 } }).asti, true);
  assert.equal(esikAstiMi({}).asti, false);

  // Özel token/sıkıştırma ayarları geçerli
  const ozel = { oturumDevirEsikToken: 50000, oturumDevirEsikSikistirma: 2 };
  assert.equal(esikAstiMi({ olcu: { token: 50000, sikistirma: 2 }, ayarlar: ozel }).asti, true);
  assert.equal(esikAstiMi({ olcu: { token: 49999, sikistirma: 2 }, ayarlar: ozel }).asti, false);
});

test('eski ayardaki mesaj ve süre eşikleri (oturumDevirEsikMesaj / Dakika) yok sayılır', () => {
  const eski = { oturumDevirAcik: true, oturumDevirEsikMesaj: 1, oturumDevirEsikDakika: 1 };
  const simdi = 10000000;
  assert.equal(esikAstiMi({ mesajSayisi: 500, ayarlar: eski }).asti, false);
  assert.equal(esikAstiMi({ baslangic: simdi - 24 * 60 * 60 * 1000, simdi, ayarlar: eski }).asti, false);
  assert.equal(esikAstiMi({ olcu: { token: 10, sikistirma: 0 }, mesajSayisi: 500, ayarlar: eski }).asti, false);
  assert.equal(require('../ana/oturum-devir').VARSAYILAN_ESIK_MESAJ, undefined);
  assert.equal(require('../ana/oturum-devir').VARSAYILAN_ESIK_DAKIKA, undefined);
});

test('otomatik devir varsayılan kapalı: ayar yoksa ya da yalnız eski eşikler varsa istem gitmez', () => {
  const { otomatikAcikMi } = require('../ana/oturum-devir');
  assert.equal(otomatikAcikMi({}), false);
  assert.equal(otomatikAcikMi(undefined), false);
  assert.equal(otomatikAcikMi({ oturumDevirAcik: false }), false);
  assert.equal(otomatikAcikMi({ oturumDevirAcik: true }), false, 'üretimde otomatik devir kilitli (OTOMATIK_DEVIR_KAPALI)');
  assert.equal(otomatikAcikMi({ oturumDevirAcik: true }, false), true);
  for (const ayar of [{}, { oturumDevirEsikMesaj: 1, oturumDevirEsikDakika: 1 }]) {
    const k = sahteKurulum({ ayar, baglamOlc: () => ({ token: 999999, sikistirma: 9 }) });
    k.sohbetler.set('s1', { o: { kimlik: 'kapali-1', mesgul: false, cwd: '/p' }, hesap: 1 });
    k.sohbetler.set('s2', { o: { kimlik: 'cli-1', mesgul: false, cwd: '/p' }, saglayici: 'codex', baslangic: 0 });
    k.kurucu.tara();
    assert.equal(k.gonderilenler.length, 0);
    k.temizle();
  }
  // Masaüstü varsayılanı (ana.js VARSAYILAN): kapalı ve mesaj/süre anahtarı yok.
  const kaynak = fs.readFileSync(path.join(__dirname, '..', 'ana', 'ana.js'), 'utf8');
  const satir = kaynak.split('\n').find(s => s.startsWith('const VARSAYILAN = {'));
  assert.match(satir, /oturumDevirAcik: false/);
  assert.doesNotMatch(satir, /oturumDevirEsikMesaj|oturumDevirEsikDakika/);
});

test('üretim: ayarda oturumDevirAcik:true ve eşik aşılmış olsa da otomatik devir istemi gitmez', () => {
  assert.equal(require('../ana/oturum-devir').OTOMATIK_DEVIR_KAPALI, true);
  const k = sahteKurulum({ uretim: true, ayar: { oturumDevirAcik: true }, baglamOlc: () => ({ token: 999999, sikistirma: 9 }) });
  k.sohbetler.set('s1', { o: { kimlik: 'uretim-1', mesgul: false, cwd: '/p' }, hesap: 1 });
  k.kurucu.tara();
  assert.equal(k.gonderilenler.length, 0);
  k.temizle();
});

test('ayardan açılınca CLI oturumu (bağlam ölçüsü yok) mesaj sayısı ya da süreyle devredilmez', () => {
  const k = sahteKurulum({ cliGecmis: () => ({ olaylar: new Array(500).fill({}) }) });
  k.sohbetler.set('s1', { o: { kimlik: 'cli-2', mesgul: false, cwd: '/p' }, saglayici: 'codex', baslangic: 0 });
  k.kurucu.tara();
  assert.equal(k.gonderilenler.length, 0);
  k.temizle();
});

function sahteKurulum(secenek = {}) {
  const devirDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'oturum-devir-test-'));
  const sohbetler = new Map();
  const gonderilenler = [];
  const devirler = [];
  const bildirimler = [];

  const kurucu = oturumDevriKur({
    sohbetler,
    devirDizini,
    oturumKoku: () => devirDizini,
    oturumlarMod: {
      bul: (id, dizin) => path.join(dizin, `${id}.jsonl`),
      baglamOlc: secenek.baglamOlc || (() => ({ token: 160000, sikistirma: 3 })),
    },
    cliKayitMod: {
      gecmis: secenek.cliGecmis || (() => ({ olaylar: new Array(45).fill({}) })),
    },
    ayar: () => secenek.ayar || { oturumDevirAcik: true }, // otomatik devir varsayılan kapalı; testler açık ayarla
    gonder: (anahtar, metin) => gonderilenler.push({ anahtar, metin }),
    // Devir aynı sohbet sayfasında sürer (ana.js sohbetDevret): arka planda yeni bölüm açılır, ilk mesaj devir notu olur.
    devret: ({ anahtar, kimlik, notMetni }) => {
      devirler.push({ anahtar, kimlik, notMetni });
      return true;
    },
    bildir: metin => bildirimler.push(metin),
    saat: secenek.saat || (() => 1000000),
    ...(secenek.uretim ? {} : { otomatikKilit: false }), // eski otomatik yol testleri kilidi kaldırarak çalışır
  });

  return {
    kurucu,
    sohbetler,
    devirDizini,
    gonderilenler,
    devirler,
    bildirimler,
    temizle: () => {
      try { fs.rmSync(devirDizini, { recursive: true, force: true }); } catch {}
    },
  };
}

test('oturum BOŞTA iken devir istemi gönderilir; iş ortasında asla tetiklenmez', () => {
  const k = sahteKurulum();
  const dosya = path.join(k.devirDizini, 'oturum-1.jsonl');
  fs.writeFileSync(dosya, '{"type":"assistant"}\n');

  const sahteSohbet = {
    o: { kimlik: 'oturum-1', mesgul: true, cwd: '/proje' },
    baslik: 'İlk Proje İşi',
    hesap: 1,
  };
  k.sohbetler.set('s1', sahteSohbet);

  // İş ortasında (mesgul === true) -> tetiklenmez!
  k.kurucu.tara();
  assert.equal(k.gonderilenler.length, 0, 'iş ortasında devir istemi gitmemeli');

  // Oturum boşa çıktı (mesgul === false) -> tetiklenir!
  sahteSohbet.o.mesgul = false;
  k.kurucu.tara();
  assert.equal(k.gonderilenler.length, 1, 'boştayken devir istemi gitmeli');
  assert.equal(k.gonderilenler[0].anahtar, 's1');
  assert.match(k.gonderilenler[0].metin, /devir notunu.*oturum-1\.md dosyasına yaz/);

  k.temizle();
});

test('tek seferlik mesaj: aynı oturuma birden fazla devir istemi gönderilmez', () => {
  const k = sahteKurulum();
  const dosya = path.join(k.devirDizini, 'oturum-tekil.jsonl');
  fs.writeFileSync(dosya, '{"type":"assistant"}\n');

  const sahteSohbet = {
    o: { kimlik: 'oturum-tekil', mesgul: false, cwd: '/proje' },
    baslik: 'Tekil Test',
    hesap: 1,
  };
  k.sohbetler.set('s1', sahteSohbet);

  k.kurucu.tara();
  assert.equal(k.gonderilenler.length, 1);

  // İkinci tarama
  k.kurucu.tara();
  assert.equal(k.gonderilenler.length, 1, 'ikinci taramada tekrar istem gitmemeli');

  k.temizle();
});

test('not yazılınca devir aynı sohbet sayfasında yapılır (yeni oturum açılmaz) ve bildirim verilir', () => {
  const k = sahteKurulum();
  const dosya = path.join(k.devirDizini, 'oturum-devam.jsonl');
  fs.writeFileSync(dosya, '{"type":"assistant"}\n');

  const sahteSohbet = {
    o: { kimlik: 'oturum-devam', mesgul: false, cwd: '/proje/ana', model: 'opus', efor: 'high', kip: 'auto' },
    baslik: 'Eski Görev Başlığı',
    hesap: 1,
  };
  k.sohbetler.set('s1', sahteSohbet);

  // 1. İstem tetiklenir
  k.kurucu.tara();
  assert.equal(k.gonderilenler.length, 1);

  // 2. Devir notu yazılır
  const notYolu = path.join(k.devirDizini, 'oturum-devam.md');
  const notIcerik = '# Devir Notu\n- Kullanıcı kararları alındı.\n- Dosyalar güncellendi.';
  fs.writeFileSync(notYolu, notIcerik);

  // 3. Sonraki taramada not okunur, yeni oturum açılır
  k.kurucu.tara();
  assert.equal(k.devirler.length, 1, 'devir aynı sohbette yapılmalı');
  assert.equal(k.devirler[0].anahtar, 's1');
  assert.equal(k.devirler[0].kimlik, 'oturum-devam');
  assert.equal(k.devirler[0].notMetni, notIcerik);
  assert.equal(k.gonderilenler.length, 1, 'yeni oturum/ek mesaj gönderilmez');

  // Tek satır bildirim
  assert.equal(k.bildirimler.length, 1);
  assert.equal(k.bildirimler[0], t('masaustu.oturum_devir.bildirim'));

  // Eski oturum sohbetler içinde kalır
  assert.equal(k.sohbetler.has('s1'), true);

  k.temizle();
});

test('Bridg3 dışı oturumlara dokunmaz: sohbetler haritasında olmayan oturumlar işlenmez', () => {
  const k = sahteKurulum();
  // Döküm klasöründe dosya var ama Bridg3 sohbetler'de yok (VS Code / terminal oturumu)
  const dosya = path.join(k.devirDizini, 'harici-oturum.jsonl');
  fs.writeFileSync(dosya, '{"type":"assistant"}\n');

  k.kurucu.tara();
  assert.equal(k.gonderilenler.length, 0);
  assert.equal(k.devirler.length, 0);

  k.temizle();
});

test('ayarlardan kapatılabilirlik: oturumDevirAcik false iken eşik aşılsa da devir çalışmaz', () => {
  const k = sahteKurulum({ ayar: { oturumDevirAcik: false } });
  const dosya = path.join(k.devirDizini, 'oturum-kapali.jsonl');
  fs.writeFileSync(dosya, '{"type":"assistant"}\n');

  k.sohbetler.set('s1', {
    o: { kimlik: 'oturum-kapali', mesgul: false, cwd: '/proje' },
    baslik: 'Kapalı Test',
    hesap: 1,
  });

  k.kurucu.tara();
  assert.equal(k.gonderilenler.length, 0);

  k.temizle();
});

test('CLI oturumlarında (Codex/OpenCode/Gemini CLI) otomatik devir yok; elle Devret çalışır', () => {
  const k = sahteKurulum();
  const sahteCli = {
    o: { kimlik: 'cx-1234', mesgul: false, cwd: '/cli-proje', model: 'gpt-5', efor: 'high' },
    baslik: 'CLI Görevi',
    hesap: 1,
    saglayici: 'codex',
    hedef: 'hesap-codex',
    baslangic: 1000,
  };
  k.sohbetler.set('s-cli', sahteCli);

  k.kurucu.tara();
  assert.equal(k.gonderilenler.length, 0, 'mesaj sayısı/süre eşiği kaldırıldı');
  assert.deepEqual(k.kurucu.iste('s-cli'), { ok: true });
  assert.equal(k.gonderilenler.length, 1);
  assert.equal(k.gonderilenler[0].anahtar, 's-cli');
  assert.match(k.gonderilenler[0].metin, /devir notunu.*cx-1234\.md dosyasına yaz/);

  // Devir notu yazılır
  const notYolu = path.join(k.devirDizini, 'cx-1234.md');
  fs.writeFileSync(notYolu, 'CLI devir notu');
  k.kurucu.tara();

  assert.equal(k.devirler.length, 1);
  assert.equal(k.devirler[0].anahtar, 's-cli');
  assert.equal(k.devirler[0].notMetni, 'CLI devir notu');

  k.temizle();
});
