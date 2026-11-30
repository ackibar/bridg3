// Mevcut oturumdan ucuz modelle (haiku) kısa devam notu üretimi.
// Üretilen notla yeni sohbet açılır; eski oturum listede olduğu gibi kalır.
'use strict';

const { spawn } = require('child_process');
const { t } = require('./dil');

const UCUZ_MODEL = 'haiku';
const AZAMI_GECMIS_KARAKTER = 12000;
const ZAMAN_ASIMI_MS = 25000;
const YAZMA_ARACLARI = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

function metinTemizle(m, sinir = 1200) {
  const s = String(m || '').replace(/\r\n/g, '\n').trim();
  if (s.length <= sinir) return s;
  return `${s.slice(0, sinir)}...`;
}

function dosyaYoluCikar(ad, ozet = '') {
  const s = String(ozet || '');
  const i = s.indexOf(':');
  if (i < 0) return null;
  const AracAdi = ad || s.slice(0, i).trim();
  if (!YAZMA_ARACLARI.has(AracAdi)) return null;
  const yol = s.slice(i + 1).trim();
  return yol || null;
}

function oturumOzetiCikar(gecmisVerisi = {}) {
  const baslik = String(gecmisVerisi.baslik || '').trim();
  const cwd = String(gecmisVerisi.cwd || '').trim();
  const olaylar = Array.isArray(gecmisVerisi.olaylar) ? gecmisVerisi.olaylar : [];
  const istekler = [];
  const yanitlar = [];
  const araclar = [];
  const degisenSet = new Set();
  const akisSatirlari = [];

  for (const e of olaylar) {
    if (!e || typeof e !== 'object') continue;
    if (e.tur === 'ben' && e.metin) {
      const m = metinTemizle(e.metin, 1000);
      if (m) {
        istekler.push(m);
        akisSatirlari.push(`[Kullan\u0131c\u0131]: ${m}`);
      }
    } else if (e.tur === 'arac' && e.ozet) {
      const oz = metinTemizle(e.ozet, 200);
      araclar.push(oz);
      const yol = dosyaYoluCikar(e.ad, e.ozet);
      if (yol) degisenSet.add(yol);
      akisSatirlari.push(`[Ara\u00e7]: ${oz}`);
    } else if (e.tur === 'metin' && e.metin) {
      const m = metinTemizle(e.metin, 1200);
      if (m) {
        yanitlar.push(m);
        akisSatirlari.push(`[Asistan]: ${m}`);
      }
    }
  }

  let dokumMetni = akisSatirlari.join('\n\n');
  if (dokumMetni.length > AZAMI_GECMIS_KARAKTER) {
    const bas = akisSatirlari.slice(0, 2).join('\n\n').slice(0, 2500);
    const son = dokumMetni.slice(-(AZAMI_GECMIS_KARAKTER - bas.length - 40));
    dokumMetni = `${bas}\n\n...\n\n${son}`;
  }

  return {
    baslik,
    cwd,
    istekler,
    yanitlar,
    araclar,
    degisenDosyalar: [...degisenSet],
    dokumMetni,
  };
}

function yedekDevamNotu(ozet = {}) {
  const parcalar = [];
  const konu = ozet.baslik || ozet.istekler?.[0]?.split('\n')[0] || '';
  if (konu) parcalar.push(`- Konu: ${metinTemizle(konu, 200)}`);
  if (ozet.istekler?.length > 1) {
    parcalar.push(`- Son istek: ${metinTemizle(ozet.istekler.at(-1), 300)}`);
  }
  if (ozet.degisenDosyalar?.length) {
    parcalar.push(`- De\u011fi\u015fen dosyalar: ${ozet.degisenDosyalar.slice(0, 12).join(', ')}`);
  } else if (ozet.araclar?.length) {
    parcalar.push(`- Son i\u015flemler: ${ozet.araclar.slice(-5).join('; ')}`);
  }
  if (ozet.yanitlar?.length) {
    parcalar.push(`- Son durum: ${metinTemizle(ozet.yanitlar.at(-1), 500)}`);
  }
  if (!parcalar.length) {
    return '- \u00d6nceki oturumdan devam ediliyor.';
  }
  return parcalar.join('\n');
}

function devamNotuIstemi(ozet = {}) {
  const baslikSatiri = ozet.baslik ? `Oturum ba\u015fl\u0131\u011f\u0131: ${ozet.baslik}\n` : '';
  const klasorSatiri = ozet.cwd ? `Klas\u00f6r: ${ozet.cwd}\n` : '';
  const dosyalarSatiri = ozet.degisenDosyalar?.length
    ? `De\u011fi\u015fen dosyalar: ${ozet.degisenDosyalar.join(', ')}\n`
    : '';
  return [
    'Bu oturum i\u00e7in k\u0131sa bir devam notu haz\u0131rla: ne yap\u0131ld\u0131, hangi dosyalar de\u011fi\u015fti, s\u0131rada ne var, yar\u0131m kalan ya da dikkat edilecek noktalar.',
    'Notu do\u011frudan maddeler halinde k\u0131sa ve net yaz.',
    '',
    `${baslikSatiri}${klasorSatiri}${dosyalarSatiri}`.trim(),
    '',
    'Oturum ge\u00e7mi\u015fi:',
    ozet.dokumMetni || '(bo\u015f)',
  ].filter(Boolean).join('\n');
}

function yeniSohbetIstemi(not) {
  const temiz = String(not || '').trim();
  return `${t('masaustu.sohbet.devam_notu_baslik')}\n\n${temiz}`;
}

function modelIleOzetle(istem, { claude = 'claude', cwd = process.cwd(), ortam = process.env, model = UCUZ_MODEL, spawnFn = spawn, zamanAsimi = ZAMAN_ASIMI_MS } = {}) {
  return new Promise(resolve => {
    let bitti = false;
    let cikti = '';
    let zamanlayici = null;
    const bitir = metin => {
      if (bitti) return;
      bitti = true;
      if (zamanlayici) clearTimeout(zamanlayici);
      resolve(String(metin || '').trim() || null);
    };
    let cocuk;
    try {
      const arg = ['-p', '--model', model, '--no-session-persistence', '--tools', ''];
      cocuk = spawnFn(claude, arg, { cwd, env: ortam, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch {
      return bitir(null);
    }
    zamanlayici = setTimeout(() => {
      try { cocuk.kill(); } catch {}
      bitir(null);
    }, zamanAsimi);
    zamanlayici?.unref?.();
    cocuk.stdout?.on('data', d => { cikti += d.toString('utf8'); });
    cocuk.on('error', () => bitir(null));
    cocuk.on('close', kod => bitir(kod === 0 ? cikti : null));
    try {
      cocuk.stdin?.write(istem);
      cocuk.stdin?.end();
    } catch {
      bitir(null);
    }
  });
}

async function devamNotuUret(gecmisVerisi = {}, secenek = {}) {
  const model = secenek.model || UCUZ_MODEL;
  const ozet = oturumOzetiCikar(gecmisVerisi);
  const yedek = yedekDevamNotu(ozet);
  if (!ozet.dokumMetni) {
    return {
      not: yedek,
      istem: yeniSohbetIstemi(yedek),
      model,
      kaynak: 'yedek',
      baslik: ozet.baslik,
      cwd: ozet.cwd,
      degisenDosyalar: ozet.degisenDosyalar,
    };
  }
  const uretilen = await modelIleOzetle(devamNotuIstemi(ozet), { ...secenek, model, cwd: secenek.cwd || ozet.cwd || process.cwd() });
  const not = uretilen || yedek;
  return {
    not,
    istem: yeniSohbetIstemi(not),
    model,
    kaynak: uretilen ? 'model' : 'yedek',
    baslik: ozet.baslik,
    cwd: ozet.cwd,
    degisenDosyalar: ozet.degisenDosyalar,
  };
}

module.exports = {
  UCUZ_MODEL,
  AZAMI_GECMIS_KARAKTER,
  oturumOzetiCikar,
  yedekDevamNotu,
  devamNotuIstemi,
  yeniSohbetIstemi,
  devamNotuUret,
};
