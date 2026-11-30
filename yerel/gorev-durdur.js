'use strict';

// İptal edilen ya da durdurulması gereken görev oturumlarını yönetir.
// Görev bu Mac'te çalışıyorsa yalnızca o görevin sürecine SIGTERM gönderilir;
// 10 sn sonra hâlâ çıkmadıysa SIGKILL ile sonlandırılır. Kendi dışındaki süreçlere dokunulmaz.

const { agaciOldur } = require('./surec-agaci');

function surecDurdur(surec, { id = '', sinyalMs = 10000, gunluk = () => {}, zamanlayici = setTimeout } = {}) {
  if (!surec) return null;
  gunluk('görev süreci SIGTERM', id);
  try { surec.kill('SIGTERM'); } catch {}
  const t = zamanlayici(() => {
    if (surec.exitCode === null) {
      gunluk('görev süreci SIGKILL', id);
      try { surec.kill('SIGKILL'); } catch {}
    }
  }, sinyalMs);
  t?.unref?.();
  return t;
}

// Alt süreçler de gitsin: grup işaretli süreçte sinyal gruba (surec-agaci.agaciOldur), sahte/grupsuz süreçte kill().
const grupSureci = (surec, oldur = agaciOldur) => ({
  get exitCode() { return surec.exitCode; },
  kill: s => oldur(surec, s),
});

function calisanGorevIds({ cocuklar, codex, gmBaslat, opencodeArka, gaBaslat } = {}) {
  const ids = new Set();
  if (cocuklar) {
    for (const c of cocuklar.values()) {
      if (c.gorev && !c.gorevBitti && !c.durduruldu) ids.add(c.gorev);
    }
  }
  if (codex?.calisanlar) {
    for (const [id, c] of codex.calisanlar.entries()) {
      if (!c?.durduruldu) ids.add(id);
    }
  }
  if (gmBaslat?.calisanlar) {
    for (const [id, c] of gmBaslat.calisanlar.entries()) {
      if (!c?.durduruldu) ids.add(id);
    }
  }
  if (opencodeArka?.calisanlar) {
    for (const [id, c] of opencodeArka.calisanlar.entries()) {
      if (!c?.durduruldu) ids.add(id);
    }
  }
  if (gaBaslat?.calisanlar) {
    for (const [id, c] of gaBaslat.calisanlar.entries()) {
      if (!c?.durduruldu) ids.add(id);
    }
  }
  return [...ids];
}

function gorevOturumuDurdur(gorevId, { cocuklar, codex, gmBaslat, opencodeArka, gaBaslat, sinyalMs = 10000, gunluk = () => {}, zamanlayici = setTimeout } = {}) {
  if (!gorevId) return false;
  let durduruldu = false;

  // 1. Claude terminal oturumu (servis.js cocuklar)
  if (cocuklar) {
    const c = cocuklar.get(`g-${gorevId}`) || [...cocuklar.values()].find(x => x.gorev === gorevId);
    if (c && c.surec && !c.durduruldu) {
      c.durduruldu = true;
      c.gorevBitti = true;
      surecDurdur(c.surec, { id: gorevId, sinyalMs, gunluk, zamanlayici });
      durduruldu = true;
    }
  }

  // 2. Codex arka plan oturumu
  const cx = codex?.calisanlar?.get(gorevId);
  if (cx && cx.surec && !cx.durduruldu) {
    cx.durduruldu = true;
    surecDurdur(grupSureci(cx.surec), { id: gorevId, sinyalMs, gunluk, zamanlayici });
    durduruldu = true;
  }

  // 3. Gemini CLI arka plan oturumu
  const gm = gmBaslat?.calisanlar?.get(gorevId);
  if (gm && gm.surec && !gm.durduruldu) {
    gm.durduruldu = true;
    surecDurdur(grupSureci(gm.surec, gmBaslat.agaciOldur), { id: gorevId, sinyalMs, gunluk, zamanlayici });
    durduruldu = true;
  }

  // 4. OpenCode arka plan oturumu
  const oc = opencodeArka?.calisanlar?.get(gorevId);
  if (oc && oc.surec && !oc.durduruldu) {
    oc.durduruldu = true;
    surecDurdur(grupSureci(oc.surec, opencodeArka.agaciOldur), { id: gorevId, sinyalMs, gunluk, zamanlayici });
    durduruldu = true;
  }

  // 5. Gemini API (Mac-GA) arka plan oturumu
  const ga = gaBaslat?.calisanlar?.get(gorevId);
  if (ga && ga.surec && !ga.durduruldu) {
    ga.durduruldu = true;
    surecDurdur(grupSureci(ga.surec, gaBaslat.agaciOldur), { id: gorevId, sinyalMs, gunluk, zamanlayici });
    durduruldu = true;
  }

  return durduruldu;
}

async function turIptalDenetle({ ist, cocuklar, codex, gmBaslat, opencodeArka, gaBaslat, gunluk = () => {}, havuzKaydiIsaretle = () => {}, sinyalMs = 10000, zamanlayici = setTimeout, sadeceYerel = false } = {}) {
  // sadeceYerel: hızlı yerel tur; Mac içi görevlere (y- kimlikli) bakılır, sunucu görevleri için sunucuya gidilmez.
  const aktifler = calisanGorevIds({ cocuklar, codex, gmBaslat, opencodeArka, gaBaslat }).filter(id => !sadeceYerel || /^y-/.test(String(id)));
  if (!aktifler.length || !ist?.gorev) return [];
  const durdurulan = [];
  for (const id of aktifler) {
    const g = await ist.gorev(id).catch(() => null);
    if (g?.durum === 'iptal') {
      const oldu = gorevOturumuDurdur(id, { cocuklar, codex, gmBaslat, opencodeArka, gaBaslat, sinyalMs, gunluk, zamanlayici });
      if (oldu) {
        gunluk('iptal edilen görev durduruldu', id);
        havuzKaydiIsaretle(id, 'iptal');
        durdurulan.push(id);
      }
    }
  }
  return durdurulan;
}

module.exports = {
  surecDurdur,
  calisanGorevIds,
  gorevOturumuDurdur,
  turIptalDenetle,
};
