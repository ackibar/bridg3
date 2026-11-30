'use strict';

const fs = require('fs');
const path = require('path');
const havuz = require('./havuz');
const { IS, kararBul, opencodeIscisiMi, opencodeKademeler, isciSiniri, calismaAnahtarlari } = require('./dagitici');
const { yollar: oturumYollari } = require('./gorev-oturum');
const { gizliListe } = require('./gizli-isci');

const BEKLEME_MS = 5 * 60 * 1000;
const BASLAMAMA_MS = 5 * 60 * 1000;
const ILERLEME_MS = 15 * 60 * 1000;
const AZAMI_TEKRAR = 2;
const YOKLAMA_MS = 60 * 1000; // ilerleme takılmasında ilk tespitten sonra bir kez daha bakılır, sonra taşınır
const SONUCLU = ['bitti', 'reddedildi', 'iptal'];
const ETKIN = ['alindi', 'basladi', 'suruyor'];
const BASLADI = ['basladi', 'suruyor'];
const ISGAL = ['gonderiliyor', 'gonderildi', ...ETKIN];

const varsayilanCevir = (anahtar, veri) => {
  if (!veri) return anahtar;
  return Object.entries(veri).reduce((s, [a, v]) => s.split(`{${a}}`).join(String(v)), anahtar);
};

function sayi(v) { const n = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(n) ? n : 0; }
function beklemeZamani(k) { return sayi(k.tekrarKuyruk) || sayi(k.eklenme); }
function gonderimZamani(k) { return Math.max(sayi(k.gonderilme), sayi(k.gonderimBasladi), sayi(k.tekrarKuyruk)); }
function gorevDurumu(kaynak, id) { return kaynak instanceof Map ? kaynak.get(id) : kaynak?.[id] || null; }

const ATLA_DIZIN = new Set([
  'node_modules', 'dist', 'build', 'out', '.next', '.cache',
  '.wrangler', 'coverage', '.turbo', '__pycache__', '.venv', 'venv',
]);

function dosyaZamani(p) {
  try { return fs.statSync(p).mtimeMs; } catch { return 0; }
}

function enYeniDosya(kok, derinlik = 3) {
  let en = 0, sayac = 0;
  const gez = (d, n) => {
    if (sayac > 4000) return;
    let liste;
    try { liste = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    en = Math.max(en, dosyaZamani(d));
    for (const a of liste) {
      if (ATLA_DIZIN.has(a.name) || a.isSymbolicLink()) continue;
      const p = path.join(d, a.name);
      if (a.name === '.git') { en = Math.max(en, dosyaZamani(path.join(p, 'index'))); continue; }
      if (a.isDirectory()) { if (n > 0) gez(p, n - 1); continue; }
      sayac++;
      en = Math.max(en, dosyaZamani(p));
    }
  };
  gez(kok, derinlik);
  return en;
}

function ilerlemeZamani(kayit, { dizin, simdi } = {}) {
  const adaylar = [gonderimZamani(kayit)];
  if (kayit.gorevId && dizin) {
    try {
      const y = oturumYollari(dizin, kayit.gorevId);
      adaylar.push(dosyaZamani(y.cikti), dosyaZamani(y.hata));
    } catch {}
  }
  for (const p of [kayit.gunluk, kayit.cikti]) if (p) adaylar.push(dosyaZamani(p));
  const taban = Math.max(...adaylar);
  if (kayit.proje && (!Number.isFinite(simdi) || simdi - taban > ILERLEME_MS)) {
    return Math.max(taban, enYeniDosya(kayit.proje));
  }
  return taban;
}

function doluSayilari(calisanOturumlar) {
  const dolu = Object.fromEntries(IS.map(i => [i, 0]));
  for (const o of calisanOturumlar || []) {
    if (ETKIN.includes(o.durum) && dolu[o.isci] !== undefined) dolu[o.isci]++;
  }
  return dolu;
}

function doluWorktree(kayitlar, calisanOturumlar) {
  const dolu = new Set();
  for (const x of kayitlar || []) {
    if (x && ISGAL.includes(x.durum)) for (const a of calismaAnahtarlari(x)) dolu.add(a);
  }
  for (const o of calisanOturumlar || []) {
    if (ETKIN.includes(o.durum)) for (const a of calismaAnahtarlari(o)) dolu.add(a);
  }
  return dolu;
}

function alternatifler(kayit) {
  // Mac-Yerel işi hiçbir koşulda başka işçiye taşınmaz: yerel modele verilen iş (gizli kod, gece işi) buluta gitmemeli;
  // Mac-Yerel doluysa ya da bellek kapısı kapalıysa iş kuyrukta bekler.
  if (kayit.kime === 'Mac-Yerel') return [];
  if (kayit.kime && opencodeIscisiMi(kayit.kime)) return ['Mac-OC', 'Mac-OC2', 'Mac-OR'].filter(x => x !== kayit.kime);
  return ['Mac-GM', 'Mac-2'].filter(x => x !== kayit.kime);
}

function kademeSec(deger) {
  return ['ucuz', 'normal', 'guclu'].find(k => (deger.izinli || []).includes(k)) || 'ucuz';
}

function degerlendir(kayit, isci, ctx) {
  // Gizli işçi de kapalı sayılır: planla ona iş göndermez (yerel/gizli-isci.js), taşıma hedefi olamaz.
  const kapali = ctx.kapali.has(isci) || ctx.gizli.has(isci) || (kayit.haric || []).includes(isci);
  const karar = kararBul(ctx.kararlar, isci, kayit);
  const kotaDur = !karar || karar.vites === 'dur';
  const izinli = opencodeIscisiMi(isci) ? opencodeKademeler(ctx.ayar, ctx.isciSinirlari, karar, isci) : null;
  const kademe = kayit.kademe || 'normal';
  const kademeUygun = !izinli || izinli.includes(kademe);
  const sinir = isciSiniri(isci, kayit, karar, ctx.isciSinirlari, ctx.ayar);
  const kapasiteVar = !kapali && !kotaDur && Number(sinir) > (ctx.dolu[isci] || 0);
  const worktreeMusait = !calismaAnahtarlari(kayit).some(a => ctx.worktree.has(a));
  return { isci, karar, izinli, kademe, kapali, kotaDur, kademeUygun, sinir, kapasiteVar, worktreeMusait,
    uygun: !kapali && !kotaDur && kademeUygun && kapasiteVar && worktreeMusait };
}

function nedenBilgi(d) {
  if (!d) return { anahtar: 'makine.bekci.neden.isci_yok', veri: {} };
  if (d.kapali) return { anahtar: 'makine.bekci.neden.isci_kapali', veri: { isci: d.isci } };
  if (d.kotaDur) return { anahtar: 'makine.bekci.neden.kota_dur', veri: { isci: d.isci } };
  if (!d.kademeUygun) return { anahtar: 'makine.bekci.neden.kademe', veri: { isci: d.isci, kademe: d.kademe, izinli: (d.izinli || []).join(', ') } };
  if (!d.kapasiteVar) return { anahtar: 'makine.bekci.neden.kapasite', veri: { isci: d.isci } };
  if (!d.worktreeMusait) return { anahtar: 'makine.bekci.neden.worktree', veri: {} };
  return { anahtar: 'makine.bekci.neden.isci_yok', veri: { isci: d.isci } };
}

function bekleyenKarar(kayit, ctx) {
  const deneme = Number(kayit.deneme) || 0;
  if (deneme >= 5) return { kod: 'deneme_siniri', nedenAnahtar: 'makine.bekci.neden.deneme', nedenVeri: { n: deneme } };
  const adaylar = (kayit.kime ? [kayit.kime] : IS).map(i => degerlendir(kayit, i, ctx));
  if (adaylar.some(x => x.uygun)) return { kod: 'uygun' };
  const hedef = kayit.kime ? degerlendir(kayit, kayit.kime, ctx) : null;
  const kademeAdayi = x => !x.kapali && !x.kotaDur && x.kapasiteVar && x.worktreeMusait && !x.kademeUygun;
  if (hedef && kademeAdayi(hedef)) {
    return { tur: 'kademe', isci: hedef.isci, yeniKademe: kademeSec(hedef),
      islemAnahtar: 'makine.bekci.islem.kademe', islemVeri: { eski: hedef.kademe, yeni: kademeSec(hedef), isci: hedef.isci },
      ...nedenBilgi(hedef) };
  }
  if (hedef && !hedef.uygun) {
    const alts = alternatifler(kayit).map(i => degerlendir(kayit, i, ctx));
    const alt = alts.find(x => x.uygun) || alts.find(kademeAdayi);
    const neden = nedenBilgi(hedef);
    if (alt) {
      const yeniKademe = alt.kademeUygun ? null : kademeSec(alt);
      return { tur: 'tasi', isci: alt.isci, ...(yeniKademe ? { yeniKademe } : {}),
        islemAnahtar: 'makine.bekci.islem.tasi', islemVeri: { eski: hedef.isci, yeni: alt.isci },
        nedenAnahtar: neden.anahtar, nedenVeri: neden.veri };
    }
    return { kod: 'isci_yok', nedenAnahtar: neden.anahtar, nedenVeri: neden.veri };
  }
  if (!kayit.kime) {
    const alt = adaylar.find(kademeAdayi);
    if (alt) {
      return { tur: 'kademe', isci: alt.isci, yeniKademe: kademeSec(alt),
        islemAnahtar: 'makine.bekci.islem.kademe', islemVeri: { eski: alt.kademe, yeni: kademeSec(alt), isci: alt.isci },
        ...nedenBilgi(alt) };
    }
  }
  const neden = nedenBilgi(adaylar.find(x => x.kapali) || adaylar.find(x => x.kotaDur)
    || adaylar.find(x => !x.worktreeMusait) || adaylar.find(x => !x.kapasiteVar) || adaylar[0]);
  return { kod: 'bekle', nedenAnahtar: neden.anahtar, nedenVeri: neden.veri };
}

// Başka işçiye taşıma: hesap (işçi) adı haric listesine girer; atanmış işçi buysa atama kalkar. Uygun işçi yoksa null.
function tasimaHedefi(kayit, ctx, liste) {
  const isci = kayit.isci || kayit.kime;
  if (!isci) return null;
  if (isci === 'Mac-Yerel' || kayit.kime === 'Mac-Yerel') return null; // yerel iş hiçbir işçiye taşınmaz (buluta gitmez)
  const haric = [...new Set([...(kayit.haric || []), isci])];
  const aday = { ...kayit, kime: null, haric };
  const diger = ctx.oturumlar.filter(o => !(o.isci === isci && o.proje === kayit.proje));
  const c = { ...ctx, worktree: doluWorktree(liste.filter(x => x.id !== kayit.id), diger) };
  const alt = IS.filter(i => !haric.includes(i)).map(i => degerlendir(aday, i, c)).find(x => x.uygun);
  return alt ? { isci: alt.isci, haric } : null;
}

// Eşik ayardan (takilma_ilerleme_dk), varsayılan 15 dk.
function ilerlemeEsigi(ayar, kayit = null) {
  const dk = Number(ayar?.takilma_ilerleme_dk);
  const temel = dk > 0 ? dk * 60 * 1000 : ILERLEME_MS;
  return (kayit?.isci === 'Mac-Yerel' || kayit?.kime === 'Mac-Yerel') ? Math.max(45 * 60000, temel) : temel;
}

function takilmaKarar(kayit, ctx) {
  if (ctx.onayBekliyor(kayit.gorevId)) return { kod: 'onay' };
  const g = gorevDurumu(ctx.gorevDurumlari, kayit.gorevId);
  const calisiyor = ctx.calisanGorevIdleri.has(kayit.gorevId);
  const basladi = (g && BASLADI.includes(g.durum)) || calisiyor;
  // Süreç listesi (bellek + opencode-calisan.json) yalnız servisin kendisinin başlattığı ve izleyebildiği işte (izlenebilir) bir
  // şey söyler. Bridg3 masaüstü / VS Code (gorev_yeri terminal değil) işi listede olmaz: orada sunucunun
  // "basladi" bilgisine güvenilir, iş durdurulmaz; sunucu bilgisi de yoksa (yerel tur) hüküm verilmez.
  const izlenebilir = ctx.izlenebilir(kayit);
  if (g && BASLADI.includes(g.durum) && !calisiyor && izlenebilir) {
    const gecen = ctx.simdi - gonderimZamani(kayit);
    if (gecen > BASLAMAMA_MS) return { kod: 'surec_olu', dk: Math.round(gecen / 60000) };
  }
  if (!basladi) {
    // "Başlamadı" kararı yalnız sunucu bilgisiyle (tam tur) verilir. Yerel turda g yoktur: süreç listesinde olmayan iş raporunu
    // gorev_guncelle ile kendisi yazıp çıkmış olabilir; onu reddedip başka işçide yeniden çalıştırmak yanlış olur.
    if (!g) return null;
    const gecen = ctx.simdi - gonderimZamani(kayit);
    if (gecen > BASLAMAMA_MS) return { kod: 'baslamadi', dk: Math.round(gecen / 60000) };
    return null;
  }
  const gecen = ctx.simdi - ctx.ilerleme(kayit, { dizin: ctx.dizin, simdi: ctx.simdi });
  if (gecen > ilerlemeEsigi(ctx.ayar, kayit)) return { kod: 'ilerleme', dk: Math.round(gecen / 60000) };
  return null;
}

async function tur({
  dizin, kayitlar = null, kararlar = [], calisanOturumlar = [], isciSinirlari = {}, ayar = {},
  gorevDurumlari = new Map(), onayBekliyor = () => false, calisanGorevIdleri = new Set(),
  simdi = Date.now(), gunluk = () => {}, bildir = () => {}, cevir = varsayilanCevir,
  gorevDurdur = () => false, sunucuGuncelle = async () => {}, ilerleme = ilerlemeZamani,
  yerelIsci = () => false, izlenebilir = null, yalnizYerel = false,
} = {}) {
  if (!dizin) return [];
  const liste = Array.isArray(kayitlar) ? kayitlar : havuz.listele(dizin);
  const ctx = {
    dizin, ayar, kararlar, isciSinirlari, gorevDurumlari, onayBekliyor, calisanGorevIdleri, simdi, ilerleme, yerelIsci, izlenebilir: izlenebilir || yerelIsci,
    gizli: new Set(gizliListe(ayar)),
    oturumlar: calisanOturumlar || [],
    kapali: new Set(Array.isArray(ayar?.havuz_kapali_isciler) ? ayar.havuz_kapali_isciler : []),
    dolu: doluSayilari(calisanOturumlar),
    worktree: doluWorktree(liste, calisanOturumlar),
  };
  const mudahaleler = [];
  const yaz = satir => { gunluk('havuz bekçisi', satir); bildir(cevir('makine.bekci.baslik'), satir); };
  const nedenMetni = (a, veri) => cevir(a, veri);

  for (const kayit of liste) {
    // Yalnız yerel tur (dakikada bir, sunucu yoklaması yok): bu makinedeki işçilerin gönderilmiş işleri, yalnız yerel bilgiyle.
    if (yalnizYerel && (kayit.durum !== 'gonderildi' || !yerelIsci(kayit))) continue;
    if (kayit.durum === 'bekliyor') {
      if (simdi - beklemeZamani(kayit) <= BEKLEME_MS) continue;
      const karar = bekleyenKarar(kayit, ctx);
      if (karar.kod === 'uygun') continue;
      if (karar.tur) {
        const ek = { bekciNeden: karar.nedenAnahtar, bekciSonMudahale: simdi };
        if (karar.yeniKademe) ek.kademe = karar.yeniKademe;
        if (karar.tur === 'tasi') ek.kime = karar.isci;
        const guncel = havuz.isaretle(dizin, kayit.id, 'bekliyor', ek);
        if (guncel) {
          const islem = cevir(karar.islemAnahtar, karar.islemVeri);
          const neden = nedenMetni(karar.nedenAnahtar, karar.nedenVeri);
          // Başarılı taşıma/kademe düzeltmesi sessizdir (günlük); bildirim yalnız taşınamayan işte gider.
          gunluk('havuz bekçisi', cevir('makine.bekci.olay', { id: kayit.id, baslik: kayit.baslik, islem, neden }));
          mudahaleler.push({ tur: karar.tur, id: kayit.id, isci: karar.isci, ...(karar.yeniKademe ? { yeniKademe: karar.yeniKademe } : {}) });
        }
      } else {
        const neden = nedenMetni(karar.nedenAnahtar, karar.nedenVeri);
        gunluk('havuz bekçisi', cevir('makine.bekci.bekliyor_neden', { id: kayit.id, baslik: kayit.baslik, neden }));
        // Uygun işçi yok: kayıt başına bir kez bildirilir.
        if (karar.kod === 'isci_yok' && !kayit.bekciBildirildi && havuz.isaretle(dizin, kayit.id, 'bekliyor', { bekciBildirildi: simdi })) {
          bildir(cevir('makine.bekci.baslik'), cevir('makine.bekci.tasinamadi', { id: kayit.id, baslik: kayit.baslik, neden }));
        }
      }
      continue;
    }
    if (kayit.durum !== 'gonderildi' || !kayit.gorevId) continue;
    // Görev tarafı bitmiş/reddedilmiş/iptal: havuz kaydı yalnız eşitlenir (süre sınırı gibi geçici sebep bir kez başka işçiye gider).
    const g = gorevDurumu(ctx.gorevDurumlari, kayit.gorevId);
    if (g && SONUCLU.includes(g.durum)) {
      const s = havuz.gorevSonucu(dizin, kayit.gorevId, g.durum, g.sonuc || g.rapor || g.hata || '', { token: g.token || null });
      if (s) {
        gunluk('havuz bekçisi', cevir('makine.bekci.esitlendi', { id: kayit.id, baslik: kayit.baslik, durum: s.durum, neden: s.takilma?.neden || '' }));
        mudahaleler.push({ tur: 'esitle', id: kayit.id, durum: s.durum });
      }
      continue;
    }
    const karar = takilmaKarar(kayit, ctx);
    if (!karar) {
      if (['yoklandi', 'uyari'].includes(kayit.takilma?.durum)) havuz.gonderildiyseIsaretle(dizin, kayit.id, kayit.gorevId, 'gonderildi', { takilma: null, gonderilme: kayit.gonderilme });
      continue;
    }
    if (karar.kod === 'onay') {
      gunluk('havuz bekçisi', cevir('makine.bekci.bekleme_onay', { id: kayit.id, baslik: kayit.baslik }));
      continue;
    }
    const kodAnahtar = { baslamadi: 'baslamadi', ilerleme: 'ilerleme', surec_olu: 'surec_olu' }[karar.kod];
    const neden = cevir(`makine.bekci.neden.${kodAnahtar}`, { dk: karar.dk });
    // İzlenemeyen iş (Bridg3 masaüstü / VS Code): ilerleme görünmese de durdurulmaz, taşınmaz; bir kez uyarılır, işaretlenir.
    if (karar.kod === 'ilerleme' && !ctx.izlenebilir(kayit)) {
      if (kayit.takilma?.durum !== 'uyari' && havuz.gonderildiyseIsaretle(dizin, kayit.id, kayit.gorevId, 'gonderildi',
        { gonderilme: kayit.gonderilme, takilma: { tur: karar.kod, durum: 'uyari', neden, zaman: simdi } })) {
        const satir = cevir('makine.bekci.izlenemiyor', { id: kayit.id, baslik: kayit.baslik, neden });
        gunluk('havuz bekçisi', satir);
        bildir(cevir('makine.bekci.baslik'), satir);
        mudahaleler.push({ tur: 'uyari', id: kayit.id, gorevId: kayit.gorevId, kod: karar.kod, dk: karar.dk });
      }
      continue;
    }
    // İlerleme yok: önce bir kez yoklanır (kaydedilir, bir dakika sonra yine bakılır); hâlâ ilerleme yoksa taşınır.
    if (karar.kod === 'ilerleme' && !(kayit.takilma?.durum === 'yoklandi' && simdi - Number(kayit.takilma.yoklama) >= YOKLAMA_MS)) {
      if (kayit.takilma?.durum !== 'yoklandi') {
        havuz.gonderildiyseIsaretle(dizin, kayit.id, kayit.gorevId, 'gonderildi', { gonderilme: kayit.gonderilme, takilma: { tur: karar.kod, durum: 'yoklandi', neden, zaman: simdi, yoklama: simdi } });
        gunluk('havuz bekçisi', cevir('makine.bekci.yoklandi', { id: kayit.id, baslik: kayit.baslik, neden }));
      }
      continue;
    }
    const tekrar = Number(kayit.bekciDeneme) || 0;
    const hedef = tekrar < AZAMI_TEKRAR ? tasimaHedefi(kayit, ctx, liste) : null;
    // Yerel tur yalnız taşınabilen işe dokunur: taşıma kararı eksik (yerel) kota bilgisiyle verilmez, tam tur (sunucu bilgili) bakar.
    if (yalnizYerel && !hedef) continue;
    const islem = cevir(hedef ? 'makine.bekci.islem.tasindi' : tekrar < AZAMI_TEKRAR ? 'makine.bekci.islem.yeniden' : 'makine.bekci.islem.son',
      { n: Math.min(tekrar + 1, AZAMI_TEKRAR), azami: AZAMI_TEKRAR, yeni: hedef?.isci });
    gorevDurdur(kayit.gorevId);
    try { await sunucuGuncelle(kayit.gorevId, 'reddedildi', cevir('makine.bekci.sunucu_hata', { neden, baslik: kayit.baslik })); } catch {}
    const eski = kayit.isci || kayit.kime || null;
    const takilma = { tur: karar.kod, durum: 'takildi', neden, zaman: simdi, eski };
    // Durdurma sırasında iş kendi raporunu yazıp bitmiş olabilir (gorevBildirici havuzu bitti işaretler): bitti kayıt geri alınmaz.
    if (!havuz.gonderildiyseIsaretle(dizin, kayit.id, kayit.gorevId, 'hata', { gorevId: null, isci: null, sonHata: `${islem}. ${neden}`, bekciDeneme: tekrar, takilma })) continue;
    if (tekrar < AZAMI_TEKRAR) {
      havuz.isaretle(dizin, kayit.id, 'bekliyor', { gorevId: null, isci: null, sonHata: `${islem}. ${neden}`,
        bekciDeneme: tekrar + 1, tekrarKuyruk: simdi, takilma,
        ...(hedef ? { haric: hedef.haric, ...(kayit.kime ? { kime: null } : {}) } : {}) });
    }
    // Her takılmada bildirim yok: yalnız taşınamayan (uygun işçi yok ya da deneme sınırı dolmuş) iş bildirilir.
    const satir = cevir('makine.bekci.olay', { id: kayit.id, baslik: kayit.baslik, islem, neden });
    gunluk('havuz bekçisi', satir);
    if (!hedef) bildir(cevir('makine.bekci.baslik'), satir);
    mudahaleler.push({ tur: hedef ? 'tasindi' : tekrar < AZAMI_TEKRAR ? 'yeniden' : 'son', id: kayit.id, gorevId: kayit.gorevId, kod: karar.kod, dk: karar.dk, ...(hedef ? { isci: hedef.isci } : {}) });
  }
  return mudahaleler;
}

module.exports = { tur, alternatifler, bekleyenKarar, takilmaKarar, ilerlemeZamani, BEKLEME_MS, BASLAMAMA_MS, ILERLEME_MS, YOKLAMA_MS, AZAMI_TEKRAR, tasimaHedefi };
