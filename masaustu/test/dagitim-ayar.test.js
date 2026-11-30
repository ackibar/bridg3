// Ayarlar > "Dağıtım ve sınırlar" (madde 5, 6, kural E1-E3): ana/dagitim-ayar.js varsayılanlar, doğrulama, yazım yerleri
// ve arayuz/bilesen/dagitim-ayari.js çizimi. Geçici kök: gelistirme/ev/dagitim-ayar (gerçek köprü ayarına dokunulmaz).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('url');
const { atomikAyarGuncelle } = require('../ana/isciler');
const D = require('../ana/dagitim-ayar');

const ORTAK = path.join(__dirname, '..', '..', 'sunucu', 'public');
registerHooks({ resolve: (s, b, sonraki) => (s.startsWith('/ortak/') ? { url: pathToFileURL(path.join(ORTAK, s.slice(7))).href, shortCircuit: true } : sonraki(s, b)) });
const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'dagitim-ayari.js')).href);

const EV_KOK = path.join(__dirname, '..', '..', '..', 'bridg3-tanitim', 'gelistirme', 'ev');
function geciciKok(ad) {
  const kok = fs.existsSync(EV_KOK) ? EV_KOK : path.join(__dirname, '.ev-deneme');
  const d = path.join(kok, ad);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  return d;
}
const oku = d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'ayar.json'), 'utf8')); } catch { return {}; } };
function kurulum(kendi = true) {
  const kok = geciciKok('dagitim-ayar');
  const ana = path.join(kok, 'ana'), cx = path.join(kok, 'cx'), gm = path.join(kok, 'gm');
  fs.mkdirSync(ana, { recursive: true }); fs.mkdirSync(cx, { recursive: true });
  fs.writeFileSync(path.join(ana, 'ayar.json'), JSON.stringify({ cihaz: 'Studyo', anahtar: 'x' }));
  fs.writeFileSync(path.join(cx, 'ayar.json'), JSON.stringify({ cihaz: 'Studyo-CX', tur: 'codex' }));
  const m = D.kur({ anaDizin: ana, ayarOku: () => oku(ana), ayarGuncelle: atomikAyarGuncelle, yuvaDizinleri: () => [ana, cx, gm], kendi: () => kendi });
  return { m, ana, cx, gm };
}

test('dagitim-ayar: varsayılanlar kapalı ve en dar (otomatik dağıtım, rutinler, terminal kapalı; 1 iş; saatte 20)', () => {
  const { m } = kurulum();
  assert.deepEqual(m.durum(), { kendi: true, havuzOtomatik: false, vitesKip: 'otomatik', rutinlerAcik: false, aboneEszamanli: 1, saatlikSinir: 20, terminalTelefon: false });
});

test('dagitim-ayar: ana yuvaya yazar, diğer anahtarları korur; eşzamanlı en çok 2, saatlik 1..1000', () => {
  const { m, ana } = kurulum();
  const d = m.ayarla({ havuzOtomatik: true, vitesKip: 'sakin', rutinlerAcik: true, aboneEszamanli: 2, saatlikSinir: 5 });
  assert.equal(d.havuzOtomatik, true); assert.equal(d.vitesKip, 'sakin'); assert.equal(d.rutinlerAcik, true);
  assert.equal(d.aboneEszamanli, 2); assert.equal(d.saatlikSinir, 5);
  const a = oku(ana);
  assert.equal(a.anahtar, 'x'); assert.equal(a.cihaz, 'Studyo');
  assert.equal(a.havuz_otomatik, true); assert.equal(a.vites_kip, 'sakin'); assert.equal(a.abonelik_eszamanli, 2); assert.equal(a.saatlik_is_siniri, 5);
  for (const yanlis of [{ aboneEszamanli: 3 }, { aboneEszamanli: 0 }, { saatlikSinir: 0 }, { saatlikSinir: 1001 }, { saatlikSinir: 2.5 },
    { havuzOtomatik: 'evet' }, { vitesKip: 'uc' }, { terminalTelefon: 1 }, { rutinlerAcik: null }]) {
    assert.throws(() => m.ayarla(yanlis), Error, JSON.stringify(yanlis));
  }
  assert.equal(oku(ana).abonelik_eszamanli, 2); // hatalı yazım öncekini bozmaz
  m.ayarla({ havuzOtomatik: false });
  assert.equal(oku(ana).havuz_otomatik, false);
});

test('dagitim-ayar: elle yazılmış aşırı değer okunurken sınıra iner (eşzamanlı 2, saatlik 1000)', () => {
  const { m, ana } = kurulum();
  atomikAyarGuncelle(ana, a => { a.abonelik_eszamanli = 9; a.saatlik_is_siniri = 99999; a.vites_kip = 'bilinmeyen'; });
  const d = m.durum();
  assert.equal(d.aboneEszamanli, 2); assert.equal(d.saatlikSinir, 1000); assert.equal(d.vitesKip, 'otomatik');
});

test('dagitim-ayar: telefondan terminal kurulu her yuvaya yazılır, kurulu olmayan yuva dizini açılmaz', () => {
  const { m, ana, cx, gm } = kurulum();
  assert.equal(m.ayarla({ terminalTelefon: true }).terminalTelefon, true);
  assert.equal(oku(ana).terminal_telefon, true);
  assert.equal(oku(cx).terminal_telefon, true);
  assert.equal(oku(cx).tur, 'codex');
  assert.equal(fs.existsSync(gm), false);
  m.ayarla({ terminalTelefon: false });
  assert.equal(oku(ana).terminal_telefon, false); assert.equal(oku(cx).terminal_telefon, false);
  // Yerel terminal kapısı aynı anahtarı okur.
  const terminal = require('../../yerel/terminal');
  assert.equal(terminal.acikMi(oku(ana)), false);
  assert.equal(terminal.acikMi({}), false);
});

test('dagitim-ayari arayüzü: kural E satırları yalnız kendi kipinde; otomatik dağıtım ve terminal her kipte, varsayılan Kapalı seçili', async () => {
  const { dagitimHtml } = await yukle();
  const { m } = kurulum(true);
  const kendiHtml = dagitimHtml(m.durum());
  for (const ad of ['havuzOtomatik', 'vitesKip', 'rutinlerAcik', 'aboneEszamanli', 'terminalTelefon']) assert.match(kendiHtml, new RegExp(`data-dagitim="${ad}"`));
  assert.match(kendiHtml, /id="dagitimSaatlik"/);
  assert.match(kendiHtml, /aria-checked="true" data-dagitim="havuzOtomatik" data-deger="false"/);
  assert.match(kendiHtml, /aria-checked="true" data-dagitim="terminalTelefon" data-deger="false"/);
  assert.match(kendiHtml, /aria-checked="true" data-dagitim="aboneEszamanli" data-deger="1"/);
  assert.doesNotMatch(kendiHtml, /data-deger="3"/);
  const bizimHtml = dagitimHtml({ ...m.durum(), kendi: false });
  assert.doesNotMatch(bizimHtml, /rutinlerAcik|aboneEszamanli|dagitimSaatlik/);
  assert.match(bizimHtml, /data-dagitim="havuzOtomatik"/);
  assert.match(bizimHtml, /data-dagitim="terminalTelefon"/);
});

test('dagitim-ayar: sözlük anahtarları TR ve EN dört kopyada var', () => {
  const KOK = path.join(__dirname, '..', '..');
  const anahtarlar = ['baslik', 'ipucu', 'otomatik', 'otomatik_alt', 'vites', 'vites_alt', 'rutinler', 'rutinler_alt', 'eszamanli', 'eszamanli_alt', 'saatlik', 'saatlik_alt', 'terminal', 'terminal_alt'];
  for (const f of ['ortak/dil/tr.js', 'ortak/dil/en.js', 'sunucu/public/dil/tr.js', 'sunucu/public/dil/en.js']) {
    const s = fs.readFileSync(path.join(KOK, f), 'utf8');
    for (const a of anahtarlar) assert.ok(s.includes(`"masaustu.dagitim.${a}":`), `${f} ${a}`);
  }
});
