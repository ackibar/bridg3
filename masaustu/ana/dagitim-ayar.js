'use strict';
// Ayarlar > "Dağıtım ve sınırlar" (madde 5, 6 ve kural E3): otomatik dağıtım (havuz_otomatik), genel vites kipi, rutinler,
// abonelik işçisi eşzamanlı iş sınırı (1 ya da 2), kota bilinmeyende saatlik iş sınırı ve telefondan terminal.
// Hepsi varsayılan kapalı / en dar değerde gelir. Platform sınırı yok (Windows dahil).
// Ana yuva ayarına yazılır; terminal_telefon her kurulu yuvaya (CLI "kopru terminal-telefon" ile aynı) yazılır.
// Kural E ayarları (rutinler, eşzamanlı, saatlik) yalnız kendi kipinde anlamlıdır; bizim kipinde arayüz göstermez.

const fs = require('fs');
const path = require('path');

const KIPLER = ['otomatik', 'sakin', 'tam'];
const ESZAMANLI = [1, 2];
const SAATLIK_VARSAYILAN = 20;
const SAATLIK_ENCOK = 1000;

const eszamanliOku = a => (Math.floor(Number(a?.abonelik_eszamanli)) >= 2 ? 2 : 1);
function saatlikOku(a) {
  const n = Math.floor(Number(a?.saatlik_is_siniri));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, SAATLIK_ENCOK) : SAATLIK_VARSAYILAN;
}

// o: { anaDizin, ayarOku: () => ana yuva ayarı, ayarGuncelle: (dizin, fn) atomik yazım (ana/isciler.js),
//      yuvaDizinleri: () => [dizin] (kurulu yuvalar), kendi: () => boolean }
function kur({ anaDizin, ayarOku, ayarGuncelle, yuvaDizinleri = () => [], kendi = () => require('../../ortak/kimlik.cjs').kendiPaketi() }) {
  function durum() {
    const a = ayarOku() || {};
    return {
      kendi: !!kendi(),
      havuzOtomatik: a.havuz_otomatik === true,
      vitesKip: KIPLER.includes(a.vites_kip) ? a.vites_kip : 'otomatik',
      rutinlerAcik: a.rutinler_acik === true,
      aboneEszamanli: eszamanliOku(a),
      saatlikSinir: saatlikOku(a),
      terminalTelefon: a.terminal_telefon === true,
    };
  }

  // yama: { havuzOtomatik?, vitesKip?, rutinlerAcik?, aboneEszamanli?, saatlikSinir?, terminalTelefon? }. Geçersiz değer hata verir.
  function ayarla(yama = {}) {
    if (!yama || typeof yama !== 'object') throw new Error('invalid settings');
    const ana = {};
    const bool = (ad, anahtar) => {
      if (yama[ad] === undefined) return;
      if (typeof yama[ad] !== 'boolean') throw new Error(`invalid ${ad}`);
      ana[anahtar] = yama[ad];
    };
    bool('havuzOtomatik', 'havuz_otomatik');
    bool('rutinlerAcik', 'rutinler_acik');
    if (yama.vitesKip !== undefined) {
      if (!KIPLER.includes(yama.vitesKip)) throw new Error('invalid vites mode');
      ana.vites_kip = yama.vitesKip;
    }
    if (yama.aboneEszamanli !== undefined) {
      if (!ESZAMANLI.includes(yama.aboneEszamanli)) throw new Error('invalid concurrency'); // E1: en çok 2
      ana.abonelik_eszamanli = yama.aboneEszamanli;
    }
    if (yama.saatlikSinir !== undefined) {
      const n = yama.saatlikSinir;
      if (!Number.isInteger(n) || n < 1 || n > SAATLIK_ENCOK) throw new Error('invalid hourly limit');
      ana.saatlik_is_siniri = n;
    }
    let terminal;
    if (yama.terminalTelefon !== undefined) {
      if (typeof yama.terminalTelefon !== 'boolean') throw new Error('invalid terminalTelefon');
      terminal = yama.terminalTelefon;
    }
    if (Object.keys(ana).length) ayarGuncelle(anaDizin, a => Object.assign(a, ana));
    if (terminal !== undefined) {
      // Yalnız kurulu (ayar.json'u olan) yuvalar; yeni yuva dizini açılmaz.
      const dizinler = new Set([anaDizin, ...(yuvaDizinleri() || [])].filter(Boolean));
      for (const d of dizinler) {
        if (d !== anaDizin && !fs.existsSync(path.join(d, 'ayar.json'))) continue;
        ayarGuncelle(d, a => { a.terminal_telefon = terminal; });
      }
    }
    return durum();
  }

  return { durum, ayarla };
}

module.exports = { kur, KIPLER, SAATLIK_VARSAYILAN, SAATLIK_ENCOK };
