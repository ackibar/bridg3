// Oturum notlari kategori kaydi ve modelsiz kural tabanli siniflandirici.
// Kayit dosyasi: <kopru dizini>/oturum-kategori.json { surum: 1, kayitlar: { [dosyaYolu]: { kategori, alt_konu } } }.
// Ilk acilista dosya yoksa kategoriler.json bir kez ice aktarilir ("telefon" -> "telefon uygulamasi" birlesir).
// Yeni arsivlenen notlara model cagrisi yapmadan cwd, baslik ve Hedef satirlarindan kategori verilir; emin degilse "Diger".
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { katla } = require('./oturum-ara');
const { bolumle } = require('./oturum-not');
// Kendi kurulumu paketinde kişiye özel (proje/müşteri adlı) sözlük yerine yalın sözlük (ortak/kimlik.cjs; paket ağacına bizimki girmez).
const SOZLUK = require(require('../../ortak/kimlik.cjs').kendiPaketi() ? './oturum-kategori-sozluk-genel.json' : './oturum-kategori-sozluk.json');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../../ortak/kimlik.cjs');

const DOSYA = 'oturum-kategori.json';
const SURUM = 1;
const ESIK = 5;
const VARSAYILAN_KAYNAK = path.join(KIMLIK.gelenKlasoru(), 'oturum-notlari', 'kategoriler.json');

const ANA_KATEGORILER = Object.freeze([...SOZLUK.kategoriler]);
const ALT_KONULAR = Object.freeze(Object.fromEntries(ANA_KATEGORILER.map(k => [k, Object.freeze([...(SOZLUK.altKonular[k] || [])])])));
const KAT_ESLEME = new Map(ANA_KATEGORILER.map(k => [katla(k), k]));
const BIRLESIM = new Map(Object.entries(SOZLUK.birlesim || {}).map(([k, v]) => [katla(k), v]));

let geciciSayac = 0;

function kelimeKalibi(ifade) {
  const duz = katla(ifade).trim();
  if (!duz) return null;
  const parcalar = duz.split(/\s+/).map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const govde = parcalar.join('[^a-z0-9]+');
  const tamSinir = parcalar.length === 1 && parcalar[0].length <= 3;
  return new RegExp(`(?:^|[^a-z0-9])${govde}${tamSinir ? '(?:$|[^a-z0-9])' : ''}`);
}

const DERLENMIS_KURALLAR = (SOZLUK.kurallar || []).map(k => ({
  kat: k.kat,
  alt: k.alt,
  puan: Number(k.puan) || 5,
  kaliplar: (k.kelimeler || []).map(kelimeKalibi).filter(Boolean),
}));

const DERLENMIS_CWD = (SOZLUK.cwdKurallari || []).map(([parca, kat, alt, puan]) => ({
  parca: katla(parca),
  kat,
  alt: alt || '',
  puan: Number(puan) || 3,
}));

const dosyaYolu = dizin => path.join(dizin, DOSYA);

function kategoriNorm(kategori) {
  const s = String(kategori || '').trim();
  if (ANA_KATEGORILER.includes(s)) return s;
  return KAT_ESLEME.get(katla(s)) || SOZLUK.varsayilan.kategori;
}

function altKonuNorm(altKonu, kategori = '') {
  const temiz = String(altKonu || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!temiz) return SOZLUK.kategoriVarsayilanAlt[kategori] || SOZLUK.varsayilan.alt_konu;
  return BIRLESIM.get(katla(temiz)) || temiz;
}

function kayitNorm(deger) {
  const kategori = kategoriNorm(deger?.kategori);
  const alt_konu = altKonuNorm(deger?.alt_konu, kategori);
  return { kategori, alt_konu };
}

function oku(dizin) {
  try {
    const ham = JSON.parse(fs.readFileSync(dosyaYolu(dizin), 'utf8'));
    const kaynak = ham?.kayitlar && typeof ham.kayitlar === 'object' ? ham.kayitlar : {};
    const kayitlar = {};
    for (const [k, v] of Object.entries(kaynak)) {
      if (k && v && typeof v === 'object') kayitlar[k] = kayitNorm(v);
    }
    return { surum: Number(ham?.surum) || SURUM, kayitlar };
  } catch {
    return { surum: SURUM, kayitlar: {} };
  }
}

function yaz(dizin, veri) {
  const kayitlar = {};
  for (const [k, v] of Object.entries(veri?.kayitlar || {})) {
    if (k && v && typeof v === 'object') kayitlar[String(k)] = kayitNorm(v);
  }
  fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
  const hedef = dosyaYolu(dizin);
  const gecici = `${hedef}.${process.pid}.${Date.now()}.${++geciciSayac}.tmp`;
  fs.writeFileSync(gecici, JSON.stringify({ surum: SURUM, kayitlar }), { mode: 0o600 });
  fs.renameSync(gecici, hedef);
  return { surum: SURUM, kayitlar };
}

function bul(dizin, notDosyasi) {
  if (!dizin || !notDosyasi) return null;
  return oku(dizin).kayitlar[String(notDosyasi)] || null;
}

function ata(dizin, notDosyasi, secim) {
  const anahtar = String(notDosyasi || '').trim();
  if (!dizin || !anahtar) return null;
  const mevcut = oku(dizin);
  const temiz = kayitNorm(secim);
  mevcut.kayitlar[anahtar] = temiz;
  yaz(dizin, mevcut);
  return temiz;
}

function iceAktar(dizin, kaynakYolu = VARSAYILAN_KAYNAK) {
  if (!dizin) return { durum: 'dizin-yok', eklenen: 0 };
  if (fs.existsSync(dosyaYolu(dizin))) return { durum: 'mevcut', eklenen: 0 };
  if (!kaynakYolu || !fs.existsSync(kaynakYolu)) return { durum: 'kaynak-yok', eklenen: 0 };
  let liste;
  try { liste = JSON.parse(fs.readFileSync(kaynakYolu, 'utf8')); } catch { return { durum: 'bozuk', eklenen: 0 }; }
  if (!Array.isArray(liste)) return { durum: 'bozuk', eklenen: 0 };
  const kayitlar = {};
  for (const oge of liste) {
    const yol = String(oge?.dosya || '').trim();
    if (!yol) continue;
    kayitlar[yol] = kayitNorm({ kategori: oge.kategori, alt_konu: oge.alt_konu });
  }
  yaz(dizin, { surum: SURUM, kayitlar });
  return { durum: 'aktarildi', eklenen: Object.keys(kayitlar).length };
}

function notBilgisiCikar(metin = '') {
  const s = String(metin || '');
  let govde = s, oturum = '', cwd = '', tarih = '';
  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(s);
  if (fm) {
    govde = s.slice(fm[0].length);
    for (const satir of fm[1].split(/\r?\n/)) {
      const m = /^([a-z_]+)\s*:\s*(.*)$/i.exec(satir);
      if (!m) continue;
      const ad = m[1].toLowerCase(), deg = m[2].trim().replace(/^["']|["']$/g, '');
      if (ad === 'oturum') oturum = deg;
      else if (ad === 'cwd') cwd = deg;
      else if (ad === 'tarih') tarih = deg;
    }
  }
  const baslikEslesme = /^#\s+(.+)$/m.exec(govde);
  const baslik = baslikEslesme ? baslikEslesme[1].trim() : '';
  const hamHedef = bolumle(s).bolumler.hedef || [];
  const hedef = (Array.isArray(hamHedef) ? hamHedef.join('\n') : String(hamHedef)).trim();
  const ilkHedef = hedef.split(/\r?\n/).map(x => x.replace(/^[-*>\s]+/, '').trim()).find(Boolean) || '';
  return { oturum, cwd, tarih, baslik, hedef, ilkHedef };
}

function eslesmeSayisi(metinDuz, kaliplar) {
  if (!metinDuz) return 0;
  let adet = 0;
  for (const k of kaliplar) {
    if (k.test(metinDuz)) {
      adet++;
      if (adet >= 2) break;
    }
  }
  return adet;
}

function siniflandir({ cwd = '', baslik = '', hedef = '', metin = '' } = {}) {
  let c = cwd, b = baslik, h = hedef;
  if (metin && (!b || !h || !c)) {
    const bilgi = notBilgisiCikar(metin);
    if (!c) c = bilgi.cwd;
    if (!b) b = bilgi.baslik;
    if (!h) h = bilgi.hedef;
  }
  const cwdDuz = katla(c);
  const baslikDuz = katla(b);
  const hedefDuz = katla(String(h || '').slice(0, 700));

  const katBaz = new Map();
  const altPuan = new Map();
  const ekleAlt = (kat, alt, p) => {
    const anahtar = `${kat}\0${alt}`;
    altPuan.set(anahtar, (altPuan.get(anahtar) || 0) + p);
  };

  if (cwdDuz) {
    for (const k of DERLENMIS_CWD) {
      if (!k.parca || !cwdDuz.includes(k.parca)) continue;
      if (k.alt) ekleAlt(k.kat, k.alt, k.puan);
      else katBaz.set(k.kat, Math.max(katBaz.get(k.kat) || 0, k.puan));
    }
  }

  for (const k of DERLENMIS_KURALLAR) {
    const bAdet = eslesmeSayisi(baslikDuz, k.kaliplar);
    const hAdet = eslesmeSayisi(hedefDuz, k.kaliplar);
    if (!bAdet && !hAdet) continue;
    const puan = (bAdet ? k.puan * (bAdet > 1 ? 4 : 3) : 0) + (hAdet ? k.puan * (hAdet > 1 ? 2.6 : 2) : 0);
    ekleAlt(k.kat, k.alt, puan);
  }

  const katAltlar = new Map(ANA_KATEGORILER.map(k => [k, []]));
  for (const [anahtar, puan] of altPuan.entries()) {
    const [kat, alt] = anahtar.split('\0');
    katAltlar.get(kat)?.push({ alt, puan });
  }

  let enIyiKat = SOZLUK.varsayilan.kategori, enIyiPuan = 0, enIyiAlt = SOZLUK.varsayilan.alt_konu;
  for (const kat of ANA_KATEGORILER) {
    const sira = (katAltlar.get(kat) || []).sort((x, y) => y.puan - x.puan);
    const toplam = (katBaz.get(kat) || 0) + (sira[0]?.puan || 0) + 0.35 * (sira[1]?.puan || 0);
    if (toplam > enIyiPuan) {
      enIyiPuan = toplam;
      enIyiKat = kat;
      enIyiAlt = sira[0]?.alt || SOZLUK.kategoriVarsayilanAlt[kat] || SOZLUK.varsayilan.alt_konu;
    }
  }

  if (enIyiPuan < ESIK) return { ...SOZLUK.varsayilan };
  return { kategori: enIyiKat, alt_konu: altKonuNorm(enIyiAlt, enIyiKat) };
}

function kurallaKaydet(dizin, notDosyasi, girdi = {}) {
  const mevcut = bul(dizin, notDosyasi);
  if (mevcut) return mevcut;
  return ata(dizin, notDosyasi, siniflandir(girdi));
}

module.exports = {
  DOSYA,
  SURUM,
  VARSAYILAN_KAYNAK,
  ANA_KATEGORILER,
  ALT_KONULAR,
  kategoriNorm,
  altKonuNorm,
  oku,
  yaz,
  bul,
  ata,
  iceAktar,
  notBilgisiCikar,
  siniflandir,
  kurallaKaydet,
};
