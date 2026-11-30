'use strict';

const DURUMLAR = ['bekliyor', 'gonderildi', 'bitti', 'hata', 'iptal'];

function sayac() {
  return { bekliyor: 0, gonderildi: 0, bitti: 0, hata: 0, iptal: 0, diger: 0 };
}

function durumAnahtari(durum) {
  return DURUMLAR.includes(durum) ? durum : 'diger';
}

function zaman(an) {
  if (an instanceof Date) return an.getTime();
  if (typeof an === 'number') return Number.isFinite(an) ? an : NaN;
  if (typeof an === 'string') {
    const n = Date.parse(an);
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

function krediMetni(kime, kredi) {
  if (!kredi) return '—';
  if (typeof kredi === 'string') return kredi;
  if (kredi.durum === 'okunamadi') return 'kredi okunamadı';
  if (Number.isFinite(Number(kredi.kalan))) {
    const kalan = Number(kredi.kalan).toFixed(2);
    const harcanan = Number(kredi.bugunHarcanan || 0).toFixed(2);
    const ucretli = Number(kredi.ucretliIstek) || 0;
    return `$${kalan} kaldı · bugün $${harcanan}${ucretli > 0 ? ` · ${ucretli} ücretli` : ''}${kredi.uyari === true ? ' · düşük' : ''}`;
  }
  return '—';
}

function havuzOzet(isler, simdi, kapaliIsciler = [], secenek = {}) {
  const gizli = secenek && Array.isArray(secenek.gizli) ? secenek.gizli : [];
  const kayitlar = (Array.isArray(isler) ? isler : []).filter(d => !require('./gizli-isci').kayitGizliMi(d, gizli));
  kapaliIsciler = (Array.isArray(kapaliIsciler) ? kapaliIsciler : []).filter(x => !gizli.includes(String(x || '').trim()));
  const an = Number.isFinite(zaman(simdi)) ? zaman(simdi) : Date.now();
  const durumlar = sayac(), isciler = {};
  const pa = new Date(an); pa.setHours(0, 0, 0, 0); const gunBaslangici = pa.getTime();
  let enEskiBekleyen = null, enEskiZaman = Infinity, commitBekleyen = 0;

  for (const kayit of kayitlar) {
    const d = kayit && typeof kayit === 'object' ? kayit : {};
    durumlar[durumAnahtari(d.durum)]++;
    if (d.commit === 'yonetici') commitBekleyen++;

    // Otomatik dağıtılan işte kime boş, isci dolu: sayaç ve token işi yapan işçiye yazılır.
    const kime = String(d.isci || d.kime || '').trim() || 'atanmamis';
    if (!Object.prototype.hasOwnProperty.call(isciler, kime)) isciler[kime] = sayac();
    isciler[kime][durumAnahtari(d.durum)]++;
    const tamam = zaman(d.tamamlanma);
    if (Number.isFinite(tamam) && tamam >= gunBaslangici && tamam <= an && d.token && Number.isFinite(Number(d.token.toplam))) {
      isciler[kime].bugunToken = (isciler[kime].bugunToken || 0) + Number(d.token.toplam);
    }

    if (d.durum === 'bekliyor') {
      const eklenme = zaman(d.eklenme);
      if (Number.isFinite(eklenme) && eklenme < enEskiZaman) {
        enEskiZaman = eklenme;
        enEskiBekleyen = {
          id: d.id,
          baslik: d.baslik == null ? '' : String(d.baslik),
          bekleyenDakika: Math.floor((an - eklenme) / 60000),
        };
      }
    }
  }

  for (const isci of Array.isArray(kapaliIsciler) ? kapaliIsciler : []) {
    const ad = String(isci || '').trim();
    if (ad && !Object.prototype.hasOwnProperty.call(isciler, ad)) isciler[ad] = sayac();
  }

  const krediler = secenek && typeof secenek.krediler === 'object' && secenek.krediler ? secenek.krediler : null;
  if (krediler) {
    for (const [ad, kr] of Object.entries(krediler)) {
      if (!kr || gizli.includes(ad)) continue;
      if (!Object.prototype.hasOwnProperty.call(isciler, ad)) isciler[ad] = sayac();
      isciler[ad].kredi = kr;
    }
  }

  const sonuc = { toplam: kayitlar.length, durumlar, isciler, enEskiBekleyen, commitBekleyen, commitIsciler: kayitlar.reduce((m, k) => {
    if (k?.commit === 'yonetici') { const isci = String(k.kime || 'atanmamis').trim() || 'atanmamis'; m[isci] = (m[isci] || 0) + 1; }
    return m;
  }, {}) };
  const kapali = [...new Set((Array.isArray(kapaliIsciler) ? kapaliIsciler : []).map(x => String(x || '').trim()).filter(Boolean))];
  if (kapali.length) sonuc.kapaliIsciler = kapali;
  if (krediler) sonuc.krediler = krediler;
  return sonuc;
}

function ozetTablo(ozet) {
  const o = ozet && typeof ozet === 'object' ? ozet : {};
  const durumlar = o.durumlar || {};
  const isciler = o.isciler && typeof o.isciler === 'object' ? o.isciler : {};
  const satirlar = [['İşçi', 'Durum', 'Bugün token', 'Bekliyor', 'Gönderildi', 'Bitti', 'Hata', 'İptal', 'Commit bekleyen', 'Kredi']];
  const kapali = new Set(Array.isArray(o.kapaliIsciler) ? o.kapaliIsciler : []);

  for (const kime of Object.keys(isciler)) {
    const s = isciler[kime] || {};
    const kredi = krediMetni(kime, s.kredi ?? o.krediler?.[kime]);
    satirlar.push([kime, kapali.has(kime) ? 'kapalı' : '', s.bugunToken == null ? '—' : String(s.bugunToken), String(s.bekliyor || 0), String(s.gonderildi || 0), String(s.bitti || 0), String(s.hata || 0), String(s.iptal || 0), String(o.commitIsciler?.[kime] || 0), kredi]);
  }
  satirlar.push(['TOPLAM', '', String(Object.values(isciler).reduce((n, s) => n + (s.bugunToken || 0), 0)), String(durumlar.bekliyor || 0), String(durumlar.gonderildi || 0),
    String(durumlar.bitti || 0), String(durumlar.hata || 0), String(durumlar.iptal || 0), String(o.commitBekleyen || 0), '']);

  const gen = satirlar[0].map((_, i) => Math.max(...satirlar.map(s => s[i].length)));
  const cizgiler = satirlar.map(s => s.map((h, i) => h.padEnd(gen[i])).join('  ').trimEnd());

  const eski = o.enEskiBekleyen;
  cizgiler.push(eski
    ? `En eski bekleyen: ${eski.baslik} (${eski.id}) — ${eski.bekleyenDakika} dk`
    : 'En eski bekleyen: yok');
  if (Number(durumlar.diger) > 0) cizgiler.push(`Diğer durumlar: ${durumlar.diger}`);

  return cizgiler.join('\n');
}

module.exports = { havuzOzet, ozetTablo };
