'use strict';

// İşçi raporlarını kısaltır ve tam metni dosyaya yazar. Havuz görev sonucu yöneticiye/sohbete
// giderken yalnız özet gider; tam rapor ~/Kopru-Gelen/log altında kalır (yolu özette verilir).
// Sözlük anahtarları ortak/dil'de (makine.havuz.rapor_ozet_*); buradaki metinler sözlük
// bulunmayan MCP kopyası için yedektir.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const METIN = {
  tr: {
    durum: 'Durum: {durum}{commit} · İşçi: {isci} · Süre: {sure}',
    dal: 'Dal: {dal} · commit {commit} · değişen dosya {n}',
    test: 'Test: {sonuc}',
    sorun: 'Açık sorun: {sorun}',
    ozet: 'Özet: {ozet}',
    dosya: 'Tam rapor: {yol}',
    dosya_yok: 'Tam rapor: dosyaya yazılamadı',
    yok: 'belirtilmemiş',
    sorun_yok: 'yok',
    ozet_yok: 'raporda kısa özet yok',
    test_yok: 'raporda test sonucu yok',
    test_gecti: 'geçti ({n} test)',
    test_kaldi: 'kaldı ({n} başarısız)',
    commit_bekliyor: ' · commit bekliyor',
  },
  en: {
    durum: 'Status: {durum}{commit} · Worker: {isci} · Duration: {sure}',
    dal: 'Branch: {dal} · commit {commit} · files changed {n}',
    test: 'Tests: {sonuc}',
    sorun: 'Open issue: {sorun}',
    ozet: 'Summary: {ozet}',
    dosya: 'Full report: {yol}',
    dosya_yok: 'Full report: could not write file',
    yok: 'not specified',
    sorun_yok: 'none',
    ozet_yok: 'no short summary in report',
    test_yok: 'no test result in report',
    test_gecti: 'passed ({n} tests)',
    test_kaldi: 'failed ({n} failing)',
    commit_bekliyor: ' · waiting for commit',
  },
};

function cevirici(t, dil = 'tr') {
  const varsayilan = METIN[dil === 'en' ? 'en' : 'tr'];
  return (anahtar, d) => {
    let v = t ? t(`makine.havuz.rapor_ozet_${anahtar}`, d) : undefined;
    if (v === undefined || v === `makine.havuz.rapor_ozet_${anahtar}`) v = varsayilan[anahtar];
    if (v === undefined) v = varsayilan[anahtar] ?? anahtar;
    return d ? String(v).replace(/\{(\w+)\}/g, (tam, a) => (d[a] == null ? tam : String(d[a]))) : String(v);
  };
}

function git(proje, args) {
  if (!proje) return '';
  try { return execFileSync('git', ['-C', proje, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return ''; }
}

function dalAdi(proje, kayit = {}) {
  return String(kayit.dal || git(proje, ['branch', '--show-current']) || '').trim() || 'yok';
}

function dosyaSayisi(proje) {
  const dosyalar = new Set();
  const ekle = metin => {
    for (const satir of String(metin || '').split(/\r?\n/)) {
      const yol = satir.replace(/^..\s*/, '').split(' -> ').pop().trim();
      if (yol) dosyalar.add(yol);
    }
  };
  ekle(git(proje, ['status', '--porcelain']));
  for (const aday of ['havuz-duzelt', 'main', 'master']) {
    const taban = git(proje, ['merge-base', 'HEAD', aday]);
    if (!taban) continue;
    ekle(git(proje, ['diff', '--name-only', taban, 'HEAD']));
    break;
  }
  if (!dosyalar.size) ekle(git(proje, ['show', '--pretty=format:', '--name-only', 'HEAD']));
  return dosyalar.size;
}

function testSonucu(rapor, c = cevirici()) {
  const metin = String(rapor || '');
  const spec = /(?:#|ℹ)\s*pass\s+(\d+)[\s\S]{0,600}?(?:#|ℹ)\s*fail\s+(\d+)/i.exec(metin);
  if (spec) return Number(spec[2]) ? c('test_kaldi', { n: spec[2] }) : c('test_gecti', { n: spec[1] });
  const mocha = /(\d+)\s+passing[\s\S]{0,600}?(\d+)\s+failing/i.exec(metin);
  if (mocha) return Number(mocha[2]) ? c('test_kaldi', { n: mocha[2] }) : c('test_gecti', { n: mocha[1] });
  const duman = /DUMAN TESTI (GECTI|KALDI) \((\d+)\/(\d+)\)/i.exec(metin);
  if (duman) return duman[1].toUpperCase() === 'GECTI' ? c('test_gecti', { n: duman[2] }) : c('test_kaldi', { n: duman[3] });
  const satir = /(?:^|\n)\s*(?:test(?:ler)?|do[gğ]rulama)\s*[:=-]\s*([^\n]+)/i.exec(metin);
  if (satir) {
    const n = /(\d+)\s*(?:test|passing|ge[tç]ti|passed)/i.exec(satir[1]);
    return /fail\s*0|0\s*fail|hata\s*yok|hepsi\s*ge[tç]ti|passed/i.test(satir[1]) ? c('test_gecti', { n: n ? n[1] : '?' }) : satir[1].trim();
  }
  if (/fail\s*0|0\s*fail|hepsi\s*ge[tç]ti/i.test(metin)) return c('test_gecti', { n: '?' });
  return c('test_yok');
}

function acikSorun(rapor, c = cevirici()) {
  const satirlar = String(rapor || '').split(/\r?\n/).map(s => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean);
  const adaylar = satirlar.filter(s =>
    /^(?:a[çc][ıi]k|kalan|sorun|eksik|risk|not|todo|yap[ıi]lamad[ıi]|hata|ba[şs][aä]r[ıi]s[ıi]z)/i.test(s)
    && !/^test|^do[gğ]rulama/i.test(s)
    && !/^(?:a[çc][ıi]k(?:\s+(?:konular|sorunlar|i[şs]ler|noktalar))?|kalan(?:lar)?|sorun(?:lar)?|eksik(?:ler)?|risk(?:ler)?|not(?:lar)?|todo)\s*:?$/i.test(s));
  if (!adaylar.length) return c('sorun_yok');
  const metin = adaylar.slice(0, 2).join(' · ').replace(/\s+/g, ' ').trim();
  return metin.length > 220 ? `${metin.slice(0, 217)}…` : metin;
}

function kisaOzet(rapor, c = cevirici()) {
  for (const ham of String(rapor || '').split(/\r?\n/)) {
    const s = ham.replace(/^#{1,6}\s*/, '').replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim();
    if (!s || /^(?:de[gğ]i[şs]en dosyalar|test(?:ler)?|a[çc][ıi]k|rapor)\b/i.test(s)) continue;
    if (/^(?:a[çc][ıi]k|kalan|sorun|eksik|risk|not|todo|hata|yap[ıi]lamad[ıi]|ba[şs][aä]r[ıi]s[ıi]z)\b/i.test(s)) continue;
    const metin = s.replace(/^[^:]{1,24}:\s*/, '').trim();
    if (metin.length < 8 || /^[^\w]*fail\b/i.test(metin)) continue;
    return metin.length > 180 ? `${metin.slice(0, 177)}…` : metin;
  }
  return c('ozet_yok');
}

function logYolu(ad, { logDizini, simdi = Date.now() } = {}) {
  const dizin = logDizini || path.join(require('./kok').gelenVarsayilan(), 'log');
  const guvenli = String(ad || 'gorev').replace(/[^\w.-]+/g, '-').slice(0, 60) || 'gorev';
  const zaman = new Date(Number.isFinite(simdi) ? simdi : Date.now()).toISOString().replace(/[:.]/g, '-');
  return path.join(dizin, `${guvenli}-${zaman}.log`);
}

function yaz(dosya, metin, { ekle = false } = {}) {
  try {
    fs.mkdirSync(path.dirname(dosya), { recursive: true, mode: 0o700 });
    if (ekle) fs.appendFileSync(dosya, metin, { mode: 0o600 });
    else fs.writeFileSync(dosya, metin, { mode: 0o600 });
    return dosya;
  } catch { return null; }
}

function zatenOzet(metin) {
  const satirlar = String(metin || '').trim().split(/\r?\n/);
  return satirlar.length >= 5 && satirlar.length <= 8 && /^(?:Durum|Status):/i.test(satirlar[0])
    && satirlar.some(s => /^(?:Dal|Branch):/i.test(s)) && satirlar.some(s => /^(?:Tam rapor|Full report):/i.test(s));
}

// kayit: { id, baslik, durum, isci, dal, proje, eklenme, tamamlanma, commit }
function ozetle({ rapor, kayit = {}, proje, gorevId, logDizini, simdi = Date.now(), t, dil = 'tr', yaz: yazilsin = true } = {}) {
  const c = cevirici(t, dil);
  const metin = String(rapor ?? '').trim();
  if (!metin) return { metin: c('yok'), dosya: null };
  if (zatenOzet(metin)) return { metin, dosya: null };

  const kok = proje || kayit.proje || '';
  const dal = dalAdi(kok, kayit);
  const n = dosyaSayisi(kok);
  const commit = git(kok, ['rev-parse', '--short', 'HEAD']) || 'yok';
  const test = testSonucu(metin, c);
  const sorun = acikSorun(metin, c);
  const ozet = kisaOzet(metin, c);
  const zaman = v => {
    if (v == null || v === '') return NaN;
    if (Number.isFinite(Number(v))) return Number(v);
    return Date.parse(v);
  };
  const baslangic = zaman(kayit.gonderilme ?? kayit.eklenme);
  const bitis = zaman(kayit.tamamlanma) || simdi;
  const sure = Number.isFinite(baslangic) ? Math.max(0, Math.floor((bitis - baslangic) / 60000)) : null;
  const dosya = yazilsin ? yaz(logYolu(`gorev-${gorevId || kayit.id || 'rapor'}`, { logDizini, simdi }),
    `# ${kayit.baslik || 'Görev raporu'}\n\n${metin}\n`) : null;

  const satirlar = [
    c('durum', { durum: kayit.durum || 'bilinmiyor', commit: kayit.commit === 'yonetici' ? c('commit_bekliyor') : '',
      isci: kayit.isci || kayit.kime || 'atanmamış', sure: sure == null ? 'bilinmiyor' : `${sure} dk` }),
    c('dal', { dal, commit, n }),
    c('test', { sonuc: test }),
    c('sorun', { sorun }),
    c('ozet', { ozet }),
    dosya ? c('dosya', { yol: dosya }) : c('dosya_yok'),
  ];
  return { metin: satirlar.join('\n'), dosya };
}

module.exports = { METIN, cevirici, dalAdi, dosyaSayisi, testSonucu, acikSorun, kisaOzet, logYolu, yaz, zatenOzet, ozetle };
