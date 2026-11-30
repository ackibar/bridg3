'use strict';

const { execFileSync } = require('child_process');
const ozet = require('../mcp/rapor-ozet');

function git(proje, args) {
  try { return execFileSync('git', ['-C', proje, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return ''; }
}

function sec(kayitlar, secim) {
  const eslesen = (kayitlar || []).filter(k => k.id?.startsWith(secim) || k.dal === secim || k.proje && git(k.proje, ['branch', '--show-current']) === secim);
  if (eslesen.length !== 1) throw new Error(eslesen.length ? `Birden çok havuz kaydı eşleşti: ${secim}` : `Havuz kaydı bulunamadı: ${secim}`);
  return eslesen[0];
}

// Varsayılan: 5-8 satırlık özet + tam raporun dosya yolu. --tam: raporun tamamı ekranda.
function hazirla(kayit, { tam = false, simdi = Date.now(), t, dil = 'tr', logDizini, yaz = true } = {}) {
  const proje = kayit.proje || '', durum = git(proje, ['status', '--porcelain']);
  const degisenDosya = durum ? durum.split('\n').length : 0;
  const commit = git(proje, ['rev-parse', '--short', 'HEAD']) || 'yok';
  const baslangic = Date.parse(kayit.gonderilme || kayit.eklenme);
  const bitis = Date.parse(kayit.tamamlanma) || simdi;
  const sure = Number.isFinite(baslangic) ? Math.max(0, Math.floor((bitis - baslangic) / 60000)) : null;
  const rapor = String(kayit.rapor || kayit.sonHata || '');
  if (!tam) {
    const o = ozet.ozetle({ rapor, kayit, proje, gorevId: kayit.gorevId || kayit.id, logDizini, simdi, t, dil, yaz });
    return { metin: o.metin, commit, degisenDosya, sure, dosya: o.dosya };
  }
  const dosya = yaz ? ozet.yaz(ozet.logYolu(`gorev-${kayit.gorevId || kayit.id || 'rapor'}`, { logDizini, simdi }),
    `# ${kayit.baslik || 'Görev raporu'}\n\n${rapor}\n`) : null;
  return { metin: [
    `Durum: ${kayit.durum || 'bilinmiyor'}${kayit.commit === 'yonetici' ? ' · commit bekliyor' : ''}`,
    `İşçi: ${kayit.isci || kayit.kime || 'atanmamış'}`,
    `Süre: ${sure == null ? 'bilinmiyor' : `${sure} dk`}`,
    `Çalışma klasörü: commit ${commit} · değişen dosya ${degisenDosya}`,
    `Rapor:\n${rapor}`,
  ].join('\n'), commit, degisenDosya, sure, dosya };
}

async function gorevRaporuOku(kayit, istemci, t = (_anahtar, p) => `Görev okunamadı: ${p.neden}`) {
  if (!kayit?.gorevId) return { rapor: String(kayit?.rapor || kayit?.sonHata || '') };
  if (!istemci?.gorev) return { hata: t('makine.havuz.gorev_okunamadi', { neden: 'köprü istemcisi yok.' }) };
  try {
    const gorev = await istemci.gorev(kayit.gorevId);
    if (!gorev) return { hata: t('makine.havuz.gorev_okunamadi', { neden: `${kayit.gorevId} bulunamadı.` }) };
    return { rapor: String(gorev.sonuc || gorev.rapor || gorev.hata || '') };
  } catch (e) {
    return { hata: t('makine.havuz.gorev_okunamadi', { neden: String(e?.message || e).replace(/[\r\n]+/g, ' ').trim() }) };
  }
}

module.exports = { sec, hazirla, gorevRaporuOku };
