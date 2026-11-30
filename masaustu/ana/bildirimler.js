// Tek bildirim merkezi (ana surec): sunucudaki bildirim listesini yerel bekleyen onaylarla
// (gorev-onay kuyrugu, gelen gorev alicisi, acik sohbet izinleri) birlestirir; okundu ve onay
// islemlerini mevcut ekip/imza akisiyla yurutur.

const path = require('path');

const DEPO = path.resolve(__dirname, '..', '..');
const istemciMod = require(path.join(DEPO, 'mcp', 'istemci.js'));
const ekip = require(path.join(DEPO, 'mcp', 'ekip.js'));
const imzaMod = require(path.join(DEPO, 'yerel', 'imza.js'));
const { maskele } = require(path.join(DEPO, 'yerel', 'maske.js'));

function yerelBirlestir(sunucuListe, yerelListe) {
  const sonuc = Array.isArray(sunucuListe) ? sunucuListe.map(x => ({ ...x })) : [];
  const idHarita = new Map();
  const gorevHarita = new Map();
  const izinHarita = new Map();
  for (const b of sonuc) {
    if (b.id) idHarita.set(b.id, b);
    if (b.gorevId && b.tur === 'onay') gorevHarita.set(b.gorevId, b);
    if (b.izinId) izinHarita.set(b.izinId, b);
  }
  for (const y of yerelListe || []) {
    const mevcut = (y.id && idHarita.get(y.id))
      || (y.izinId && izinHarita.get(y.izinId))
      || (y.gorevId && gorevHarita.get(y.gorevId));
    if (mevcut) {
      if (y.yerelOnay) mevcut.yerelOnay = true;
      if (y.yerelGelen) mevcut.yerelGelen = true;
      if (y.yerelSohbet) mevcut.yerelSohbet = true;
      if (y.sohbetAnahtar) mevcut.sohbetAnahtar = y.sohbetAnahtar;
      if (!mevcut.izinId && y.izinId) mevcut.izinId = y.izinId;
      if (!mevcut.gorevId && y.gorevId) mevcut.gorevId = y.gorevId;
      if (!mevcut.ozetHash && y.ozetHash) mevcut.ozetHash = y.ozetHash;
      continue;
    }
    sonuc.push(y);
    if (y.id) idHarita.set(y.id, y);
    if (y.gorevId && y.tur === 'onay') gorevHarita.set(y.gorevId, y);
    if (y.izinId) izinHarita.set(y.izinId, y);
  }
  return sonuc.sort((a, b) => (b.guncel || b.olusma || 0) - (a.guncel || a.olusma || 0));
}

function kur({
  veri,
  kullanici = () => 'yerel',
  dil = () => 'tr',
  onayListesi = () => [],
  onayCevapla = () => false,
  gorevAlici = null,
  calisanOzeti = () => [],
  izinKarari = null,
  gonder = () => {},
  baglantiAl = null,
} = {}) {
  const istemciAl = () => {
    if (baglantiAl) return baglantiAl();
    const a = veri.ayarOku();
    if (!a.sunucu || !a.anahtar || !a.cihaz) return null;
    return new istemciMod.Istemci(a, veri.AYAR_DIZINI);
  };

  function yerelTopla(etkin, varsayilanCihaz) {
    const liste = [];
    for (const k of onayListesi() || []) {
      const metin = `${k.baslik || ''}\n${k.kimden || '?'} -> ${k.kime || '?'}\n\n${k.metin || ''}`.trim();
      const ozetHash = imzaMod.ozetHex(String(maskele(metin) || '').trim());
      liste.push({
        id: `gorev-onay:${k.id}`,
        kullanici: k.kullanici || etkin,
        cihaz: k.kime || varsayilanCihaz || null,
        tur: 'onay',
        durum: 'bekliyor',
        baslik: `${k.kimden || '?'} -> ${k.kime || varsayilanCihaz || '?'}`,
        govde: `${k.baslik || ''}${k.metin ? `\n${k.metin}` : ''}`.trim(),
        gorevId: k.id,
        izinId: k.izin || null,
        ozetHash,
        okundu: false,
        olusma: k.zaman || Date.now(),
        guncel: k.zaman || Date.now(),
        yerelOnay: true,
      });
    }
    for (const g of gorevAlici?.liste?.() || []) {
      if (g.durum !== 'bekliyor') continue;
      liste.push({
        id: `gorev-onay:${g.id}`,
        kullanici: etkin,
        cihaz: g.cihaz || varsayilanCihaz || null,
        tur: 'onay',
        durum: 'bekliyor',
        baslik: `${g.kimden || '?'} -> ${g.cihaz || varsayilanCihaz || '?'}`,
        govde: `${g.baslik || ''}${g.metin ? `\n${String(g.metin).slice(0, 240)}` : ''}`.trim(),
        gorevId: g.id,
        okundu: false,
        olusma: g.olusma || Date.now(),
        guncel: g.guncel || g.olusma || Date.now(),
        yerelGelen: true,
      });
    }
    for (const s of calisanOzeti() || []) {
      for (const iz of s.izinler || []) {
        liste.push({
          id: `yerel-izin:${s.anahtar}:${iz.id}`,
          kullanici: etkin,
          cihaz: varsayilanCihaz || null,
          tur: 'onay',
          durum: 'bekliyor',
          baslik: s.baslik || 'Claude',
          govde: iz.ozet || '',
          oturum: s.oturum || null,
          izinId: iz.id,
          sohbetAnahtar: s.anahtar,
          okundu: false,
          olusma: s.baslangic || Date.now(),
          guncel: Date.now(),
          yerelSohbet: true,
        });
      }
    }
    return liste;
  }

  async function liste(secenek = {}) {
    const etkin = kullanici() || 'yerel';
    const ayar = veri?.ayarOku?.() || {};
    const ist = veri?.kurulu?.() ? istemciAl() : null;
    const yerel = yerelTopla(etkin, ayar.cihaz || null);
    if (!ist) {
      const birlesik = yerelBirlestir([], yerel);
      return {
        kurulu: false,
        simdi: Date.now(),
        kullanici: etkin,
        okunmamis: birlesik.filter(x => !x.okundu).length,
        bekleyenOnay: birlesik.filter(x => x.tur === 'onay' && x.durum === 'bekliyor').length,
        bildirimler: birlesik,
        cihazlar: [],
      };
    }
    let sunucu = null;
    try {
      sunucu = await ist.bildirimler({
        kullanici: etkin,
        dil: secenek.dil || dil(),
        filtreCihaz: secenek.filtreCihaz,
        tur: secenek.tur,
        okunmamis: secenek.okunmamis,
        limit: secenek.limit,
      });
    } catch (e) {
      const birlesik = yerelBirlestir([], yerel);
      return {
        kurulu: true,
        sunucuHata: e.message,
        simdi: Date.now(),
        kullanici: etkin,
        okunmamis: birlesik.filter(x => !x.okundu).length,
        bekleyenOnay: birlesik.filter(x => x.tur === 'onay' && x.durum === 'bekliyor').length,
        bildirimler: birlesik,
        cihazlar: [],
      };
    }
    const birlesik = yerelBirlestir(sunucu?.bildirimler || [], yerel);
    return {
      kurulu: true,
      simdi: sunucu?.simdi || Date.now(),
      kullanici: sunucu?.kullanici || etkin,
      okunmamis: birlesik.filter(x => !x.okundu).length,
      bekleyenOnay: birlesik.filter(x => x.tur === 'onay' && x.durum === 'bekliyor').length,
      bildirimler: birlesik,
      cihazlar: sunucu?.cihazlar || [],
    };
  }

  async function oku(g = {}) {
    const ist = istemciAl();
    if (!ist) return { ok: false };
    const r = await ist.bildirimOku({ ...(g || {}), kullanici: kullanici() || 'yerel' });
    gonder('bildirimler', { kaynak: 'oku' });
    return r;
  }

  async function onay(g = {}) {
    const karar = String(g?.karar || '');
    if (!['izin', 'hep', 'basla', 'onay', 'red', 'reddet'].includes(karar)) {
      throw new Error('gecersiz karar');
    }
    const redMi = karar === 'red' || karar === 'reddet';
    const etkin = kullanici() || 'yerel';
    const ayar = veri?.ayarOku?.() || {};
    const ist = istemciAl();
    let yerelIslendi = false;
    let yerelBasladi = false;

    if (g.sohbetAnahtar && g.izinId && izinKarari) {
      izinKarari(String(g.sohbetAnahtar), String(g.izinId), redMi ? 'red' : 'izin');
      yerelIslendi = true;
    }

    if (g.gorevId) {
      const gid = String(g.gorevId);
      if (onayCevapla(gid, redMi ? 'reddet' : 'basla')) {
        yerelIslendi = true;
      }
      const gelenVar = (gorevAlici?.liste?.() || []).some(x => x.id === gid);
      if (gelenVar) {
        if (redMi) {
          await gorevAlici.reddet(gid, g.mesaj);
        } else {
          await gorevAlici.baslatGorev(gid);
          yerelBasladi = true;
        }
        yerelIslendi = true;
      }
    }

    if (ist && (! g.yerelSohbet || g.izinId || g.gorevId || g.erisimId || (g.id && !String(g.id).startsWith('yerel-izin:')))) {
      let imzali = null;
      const izinKarar = karar === 'hep' ? 'hep' : (redMi ? 'red' : 'izin');
      if (!redMi && g.izinId && ekip.ekipVar(ayar)) {
        const ozetHash = g.ozetHash || imzaMod.ozetHex(String(maskele(g.govde || '') || '').trim());
        imzali = ekip.izinImzala(ayar, {
          izin: String(g.izinId),
          karar: izinKarar,
          ozet: ozetHash,
          kullanici: etkin,
          mesaj: g.mesaj,
          cevaplar: g.cevaplar,
        });
      }
      let ekipImza = null;
      if (!redMi && g.gorevId && ekip.ekipVar(ayar)) {
        const gorev = await ist.gorev(String(g.gorevId)).catch(() => null);
        if (gorev && !gorev.gizli) {
          ekipImza = ekip.gorevImzala(ayar, gorev);
        }
      }
      try {
        const r = await ist.bildirimOnay({
          id: g.id,
          izinId: g.izinId,
          gorevId: g.gorevId,
          erisimId: g.erisimId,
          karar,
          mesaj: g.mesaj,
          cevaplar: g.cevaplar,
          ...(imzali ? { niyet: imzali.niyet, imza: imzali.imza } : {}),
          ...(ekipImza ? { ekipImza } : {}),
          ...(yerelBasladi ? { durum: 'basladi' } : {}),
          kullanici: etkin,
        });
        gonder('bildirimler', { kaynak: 'onay', id: g.id });
        return r;
      } catch (e) {
        if (!yerelIslendi) throw e;
      }
    }

    gonder('bildirimler', { kaynak: 'onay', id: g.id });
    return { ok: true, durum: redMi ? 'reddedildi' : 'onaylandi' };
  }

  return { liste, oku, onay, yerelBirlestir };
}

function ipcBagla(secenek) {
  const { ipcMain } = secenek;
  const m = kur(secenek);
  ipcMain.handle('bildirim-liste', (_e, o) => m.liste(o || {}));
  ipcMain.handle('bildirim-oku', (_e, o) => m.oku(o || {}));
  ipcMain.handle('bildirim-onay', (_e, o) => m.onay(o || {}));
  return m;
}

module.exports = { kur, ipcBagla, yerelBirlestir };
