'use strict';

// Yönetici devri: oturum büyüyünce yöneticiliği başka bir hesaba devretme paketi.
// Paket sırası: kurallar (aynen) → devir notu → havuz özeti → havuz-duzelt'e birleşmemiş dallar.
// Paket ~/Kopru-Gelen/devir/<YYYY-MM-DD-HHmm>-<kime>.txt olarak yazılır; gönderim çağıranın
// verdiği gonder işleviyle yapılır (kopru.js mevcut Istemci.gorevGonder + dosyaGonder yolunu kullanır).

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const VARSAYILAN_HESAP = 'Mac (Hesap 1)';
const HEDEFLER = ['Mac', 'Mac-2', 'Mac-GM', 'Mac-CX'];
const AZAMI_BAYT = 40 * 1024;
const BASLIK = 'Yönetici devri';
const GIZLI_KELIMELER = ['anahtar', 'token', 'parola'];
const GIZLI_BICIM = /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|xox[abp]-[A-Za-z0-9-]{10,})/;
const GIZLI_DOSYALAR = new Set(['ayar.json', 'auth.json']);
const DEVIR_NOTE = 'Yöneticiliği devralıyorsun. Ekteki kuralları ve notu oku, kullanıcıya tek kısa mesajla \'devraldım\' de ve kaldığı yerden sürdür.';

const devirDizini = () => path.join(KIMLIK.gelenKlasoru(), 'devir');
const kimlikDosyasi = dizin => path.join(dizin, 'yonetici.json');

function iki(n) { return String(n).padStart(2, '0'); }

function zamanDamgasi(an = new Date()) {
  const d = an instanceof Date ? an : new Date(an);
  return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}-${iki(d.getHours())}${iki(d.getMinutes())}`;
}

function paketAdi(kime, an = new Date()) {
  return `${zamanDamgasi(an)}-${kime}.txt`;
}

function kimOku(dizin = devirDizini()) {
  let ham = null;
  try { ham = JSON.parse(fs.readFileSync(kimlikDosyasi(dizin), 'utf8')); } catch {}
  const hesap = ham && typeof ham.hesap === 'string' && ham.hesap.trim() ? ham.hesap : VARSAYILAN_HESAP;
  return {
    hesap,
    zaman: ham && typeof ham.zaman === 'string' && ham.zaman ? ham.zaman : null,
    not: ham && typeof ham.not === 'string' ? ham.not : null,
  };
}

function kimYaz(dizin, kayit) {
  fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
  fs.writeFileSync(kimlikDosyasi(dizin), JSON.stringify(kayit, null, 2) + '\n', { mode: 0o600 });
}

function satirBasi(metin) {
  const s = String(metin == null ? '' : metin);
  return s === '' || s.endsWith('\n') ? s : s + '\n';
}

function paketMetni({ kurallar = '', not = '', havuzOzet = '', dallar = [] } = {}) {
  const liste = [...new Set((Array.isArray(dallar) ? dallar : []).map(x => String(x).trim()).filter(Boolean))];
  return [
    satirBasi(kurallar),
    '\n=== Devir notu ===\n',
    satirBasi(not),
    '\n=== Havuz özeti ===\n',
    satirBasi(havuzOzet),
    '\n=== havuz-duzelt\'e birleşmemiş dallar ===\n',
    liste.length ? liste.map(d => `- ${d}`).join('\n') + '\n' : '(yok)\n',
  ].join('');
}

function gorevMetni(kime, dosyaAdi) {
  return [
    DEVIR_NOTE,
    '',
    `Devir paketi görev eki: ${dosyaAdi}`,
    `Devralan hesap: ${kime}`,
  ].join('\n');
}

function gizliSatirlar(metin) {
  const bulunan = [];
  String(metin == null ? '' : metin).split(/\r?\n/).forEach((satir, i) => {
    const kucuk = satir.toLocaleLowerCase('tr');
    // Kelime tek başına değil, ardından değer gelince (TOKEN: x, parola=y) ya da anahtar biçimli dizgi varsa gizli sayılır;
    // "Bugün token" gibi tablo başlıkları paketi engellemesin.
    const degerli = GIZLI_KELIMELER.some(k => new RegExp(`${k}[\\p{L}_-]*\\s*[:=]\\s*\\S`, 'u').test(kucuk));
    if (degerli || GIZLI_BICIM.test(satir)) bulunan.push(i + 1);
  });
  return bulunan;
}

function kapaliIscileriOku(havuzDizini) {
  if (!havuzDizini) return [];
  try {
    const ham = JSON.parse(fs.readFileSync(path.join(havuzDizini, 'ayar.json'), 'utf8'));
    return Array.isArray(ham?.havuz_kapali_isciler) ? ham.havuz_kapali_isciler : [];
  } catch { return []; }
}

function havuzOzeti(havuzDizini, kapaliIsciler) {
  const havuz = require('./havuz');
  const ho = require('./havuz-ozet');
  const kapali = Array.isArray(kapaliIsciler) ? kapaliIsciler : kapaliIscileriOku(havuzDizini);
  return ho.ozetTablo(ho.havuzOzet(havuz.listele(havuzDizini), undefined, kapali));
}

function gitCalistir(arg, cwd) {
  return execFileSync('git', arg, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 });
}

// havuz-duzelt'e birleşmemiş dalların yalnız adları. git yoksa ya da dal yoksa boş liste.
function birlesmemisDallar(depo, git = gitCalistir) {
  try {
    const cikti = git(['branch', '--no-merged', 'havuz-duzelt', '--format=%(refname:short)'], depo);
    return [...new Set(String(cikti).split(/\r?\n/).map(s => s.trim()).filter(Boolean))];
  } catch { return []; }
}

function gizliDosyaMi(yol) {
  return GIZLI_DOSYALAR.has(path.basename(String(yol)));
}

async function devret({
  kime, not, notDosya, kuru = false, dizin = devirDizini(), kurallarYolu,
  havuzDizini, havuzOzet, kapaliIsciler, depo, dallar, gonder, simdi = new Date(),
} = {}) {
  if (!HEDEFLER.includes(kime)) throw new Error(`Hedef Mac, Mac-2, Mac-GM ya da Mac-CX olmalı: ${kime}`);
  // Kural A: kendi kipinde ek hesaba devir yok.
  if (!require('../ortak/roller.cjs').ikinciHesapAcikMi() && require('../ortak/roller.cjs').ikinciHesapAdiMi(kime)) throw new Error(`Ek hesap bu sürümde yok: ${kime}`);
  if (notDosya && gizliDosyaMi(notDosya)) throw new Error(`${path.basename(notDosya)} devir notu olarak okunmaz.`);

  const kurallar = kurallarYolu || path.join(dizin, '_yonetici-kurallari.txt');
  if (gizliDosyaMi(kurallar)) throw new Error(`${path.basename(kurallar)} kurallar dosyası olarak okunmaz.`);

  const notMetni = notDosya ? fs.readFileSync(path.resolve(notDosya), 'utf8') : String(not == null ? '' : not);
  const kurallarMetni = fs.readFileSync(kurallar, 'utf8');
  const ozet = havuzOzet != null ? havuzOzet : havuzOzeti(havuzDizini || process.cwd(), kapaliIsciler);
  const dalListesi = dallar != null ? dallar : birlesmemisDallar(depo || process.cwd());

  const metin = paketMetni({ kurallar: kurallarMetni, not: notMetni, havuzOzet: ozet, dallar: dalListesi });
  fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
  const yol = path.join(dizin, paketAdi(kime, simdi));
  fs.writeFileSync(yol, metin, { mode: 0o600 });

  const boyut = Buffer.byteLength(metin);
  const gizli = gizliSatirlar(metin);
  const sonuc = { kime, yol, boyut, gizli, buyuk: boyut > AZAMI_BAYT, kuru, gonderildi: false, gorev: null, hata: null };
  if (gizli.length) return { ...sonuc, hata: 'gizli' };
  if (boyut > AZAMI_BAYT) return { ...sonuc, hata: 'buyuk' };
  if (kuru) return sonuc;
  if (typeof gonder !== 'function') throw new Error('Gönderici yok: paket yazıldı, gönderilmedi.');

  const yanit = await gonder({
    kime, baslik: BASLIK, metin: gorevMetni(kime, path.basename(yol)), dosya: yol, paket: metin,
  });
  kimYaz(dizin, { hesap: kime, zaman: simdi.toISOString(), not: notMetni });
  return { ...sonuc, gonderildi: true, gorev: yanit?.id || null };
}

module.exports = {
  VARSAYILAN_HESAP, HEDEFLER, AZAMI_BAYT, BASLIK, DEVIR_NOTE,
  devirDizini, kimlikDosyasi, zamanDamgasi, paketAdi, kimOku, kimYaz,
  paketMetni, gorevMetni, gizliSatirlar, havuzOzeti, birlesmemisDallar, devret,
};
