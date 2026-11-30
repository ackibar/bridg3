// Bildirim gönderim kaydı: hafif, yerel (~/.cihaz-koprusu/bildirim-kayit.jsonl, son 500 satır).
// Masaüstü ve servis kendi gönderdiği/aldığı her bildirimi tür+kaynak+karar olarak buraya yazar.
// Amaç: "neden bu bildirim geldi" sorusu cevaplanabilsin.

const fs = require('fs');
const os = require('os');
const path = require('path');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const AZAMI_SATIR = 500;
const BUDAMA_ESIGI = 550;
let yazimSayaci = 0;

function kayitDizini() {
  return KIMLIK.veriKoku();
}

function kayitYolu() {
  return path.join(kayitDizini(), 'bildirim-kayit.jsonl');
}

function buda(dosya) {
  try {
    if (!fs.existsSync(dosya)) return;
    const icerik = fs.readFileSync(dosya, 'utf8');
    const satirlar = icerik.split('\n').filter(Boolean);
    if (satirlar.length > BUDAMA_ESIGI) {
      const kalan = satirlar.slice(-AZAMI_SATIR).join('\n') + '\n';
      fs.writeFileSync(dosya, kalan, 'utf8');
    }
  } catch {}
}

function bildirimKaydet({
  tur = 'bilinmeyen',
  kaynak = 'yerel',
  karar = 'engellendi', // 'gonderildi' | 'engellendi'
  neden = '',
  baslik = '',
  cihaz = null,
  oturum = null,
} = {}) {
  try {
    const dizin = kayitDizini();
    if (!fs.existsSync(dizin)) fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
    const dosya = kayitYolu();
    const kayit = {
      zaman: Date.now(),
      zamanIso: new Date().toISOString(),
      tur: String(tur || ''),
      kaynak: String(kaynak || ''),
      karar: String(karar || ''),
      neden: String(neden || ''),
      baslik: String(baslik || '').slice(0, 150),
      ...(cihaz ? { cihaz: String(cihaz) } : {}),
      ...(oturum ? { oturum: String(oturum) } : {}),
    };
    fs.appendFileSync(dosya, JSON.stringify(kayit) + '\n', 'utf8');
    yazimSayaci++;
    if (yazimSayaci >= 25) {
      yazimSayaci = 0;
      buda(dosya);
    }
    return kayit;
  } catch {
    return null;
  }
}

function sonKayitlar(adet = 30) {
  try {
    const dosya = kayitYolu();
    if (!fs.existsSync(dosya)) return [];
    const icerik = fs.readFileSync(dosya, 'utf8');
    const satirlar = icerik.split('\n').filter(Boolean);
    const secilen = satirlar.slice(-adet);
    const sonuc = [];
    for (const s of secilen) {
      try {
        sonuc.push(JSON.parse(s));
      } catch {}
    }
    return sonuc;
  } catch {
    return [];
  }
}

module.exports = {
  kayitYolu,
  bildirimKaydet,
  sonKayitlar,
  AZAMI_SATIR,
};
