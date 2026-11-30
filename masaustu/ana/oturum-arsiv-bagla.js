// Oturum arşivi ve devir bölümlerinin ana süreç bağı (ana.js'in küçük tutulması için ayrı dosya).
// oturum-arsiv.js (nota çevir + sil), sohbet-bolum.js (aynı sohbette devir bölümleri), IPC kanalları (Sil, N günden eskileri
// temizle, not oku, Devret, arşiv notuyla yeni oturum) ve geçmiş listesi birleştirmesi burada. Arayüz yalnız window.kopru üzerinden konuşur.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { arsivKur } = require('./oturum-arsiv');
const kategori = require('./oturum-kategori');
const { kur: bolumKur } = require('./sohbet-bolum');
const { varsayilanDevirDizini } = require('./oturum-devir');
const { notUret } = require('./oturum-not');
const duzen = require('./oturum-duzen');

const KIMLIK = /^[\w.:-]{1,128}$/;

// Ücretsiz model zinciri (oturum-dizini.js: ücretli model elenir). Hiç model yoksa üretim 'model-yok' döner, kayıt silinmez.
function modelUretici({ ayar, gunluk }) {
  return async (deger, bilgi) => {
    let dizin;
    try { dizin = require('./oturum-dizini'); } catch (e) { return { hata: 'modul-yok' }; }
    const r = await notUret(deger, { kimlik: bilgi.kimlik, baslik: bilgi.baslik, tarih: bilgi.tarih, zorunluBaslik: true, calistir: dizin.varsayilanCalistir, modeller: dizin.ucretsizModeller(), ayar: ayar() });
    if (r.hata) gunluk('not-uretilemedi', bilgi.kimlik, r.hata);
    return r;
  };
}

function arsivBagla({
  veri, sohbetler, cliKayit, kokler, ayar, onayla = async () => ({ onay: false, notUret: true }),
  devirDizini = (process.env.BRIDG3_DUMAN || process.env.BRIDG3_DENEME || process.env.BRIDG3_KANCASIZ === '1') && veri?.AYAR_DIZINI ? path.join(veri.AYAR_DIZINI, 'devir') : varsayilanDevirDizini(),
  kategoriKaynak = undefined, kutuphaneYaz = null, gunluk = () => {}, uret = null, silindi = () => {},
}) {
  const izoleDeneme = !!(process.env.BRIDG3_DUMAN || process.env.BRIDG3_DENEME || process.env.BRIDG3_KANCASIZ === '1');
  if (kategoriKaynak !== false && (kategoriKaynak || !izoleDeneme)) {
    try { kategori.iceAktar(veri.AYAR_DIZINI, kategoriKaynak || undefined); } catch (e) { gunluk('kategori-aktar-hata', e.message); }
  }
  const bolum = bolumKur(veri.AYAR_DIZINI);
  const acik = () => new Set([...sohbetler.values()].map(s => s?.o?.kimlik).filter(Boolean));
  const arsiv = arsivKur({
    dizin: veri.AYAR_DIZINI, devirDizini, kokler, cliKayitMod: cliKayit(), bolumMod: bolum, acik, ayar, gunluk,
    sabit: () => duzen.sabitKimlikleri(veri.AYAR_DIZINI),
    silindi: kimlikler => { duzen.unut(veri.AYAR_DIZINI, kimlikler); silindi(kimlikler); },
    uret: uret || modelUretici({ ayar: () => veri.ayarOku() || {}, gunluk }), kutuphaneYaz,
  });

  // Geçmiş listesi: elle Devret'in eski bölümü, sohbetin son bölümü listedeyse ayrı satır olmaz (son bölüm listede yoksa eski
  // bölüm görünür kalır: devir zinciri kullanıcı oturumunu listeden düşürmez). Ad ezilmez: son bölüm kendi donmuş adı yoksa
  // sohbetin önceki bölümlerinin adını alır (bolumOnceki; kullanici-oturum.js adDondur). Arşivlenenler "arşiv" satırıdır.
  // Arşivlenmiş oturumlar listede satır olarak görünmez; notları Notlar panelinde ve aramada kalır.
  function listeZenginlestir(canli, { sinir = 80 } = {}) {
    const zayif = arsiv.zayifKimlikleri();
    const sonu = new Map(), onceki = new Map();
    for (const sh of Object.values(bolum.oku() || {})) {
      const ids = (sh?.bolumler || []).map(x => x?.id).filter(Boolean);
      if (ids.length < 2) continue;
      const son = ids.at(-1);
      for (const id of ids.slice(0, -1)) sonu.set(id, son);
      onceki.set(son, ids.slice(0, -1).reverse());
    }
    const canliId = new Set(canli.map(o => o.id));
    const ekle = o => ({ ...o, ...(onceki.has(o.id) ? { bolumOnceki: onceki.get(o.id) } : {}), ...(zayif.has(o.id) ? { notZayif: true } : {}) });
    return canli.filter(o => !(sonu.has(o.id) && canliId.has(sonu.get(o.id)))).map(ekle)
      .sort((a, b) => b.guncel - a.guncel).slice(0, sinir);
  }

  // Eski bölümün mesajları (devir anında Bridg3 kaydına kopyalanır): CLI kaydı ya da Claude dökümü.
  function eskiMesajlar(kimlik) {
    const aday = arsiv.kayitBul(kimlik);
    return aday ? require('./oturum-arsiv').mesajlar(aday.dosya) : [];
  }

  // Yeni bölüm ilk yanıtını aldı: eski kayıt devir notuyla arşivlenir (ayar açıksa). Eski oturum hâlâ açıksa sonra yeniden denenir.
  async function devirTuttu(s) {
    const d = s?.devir;
    if (!d?.yeniId || d.tuttu) return null;
    const r = await arsiv.devirArsivle({ eskiId: d.eskiId, yeniId: d.yeniId, notId: d.notId });
    if (r.durum !== 'bekle') { d.tuttu = true; try { bolum.tuttu(d.yeniId); } catch {} }
    return r;
  }

  // Açılış: devir sohbetinde eski bölümler + ayırıcı + son bölüm; arşivlenmiş son bölümün yanında not kartı. null: bu sohbet devirli değil.
  function sohbetGecmisi(id, sonOlaylar, sonVar) {
    const b = bolum.bul(id);
    if (!b || (b.sohbet.bolumler || []).length < 2) return null;
    const sonId = b.sohbet.bolumler.at(-1).id;
    const bl = bolum.birlestir(sonId, sonOlaylar);
    if (!bl) return null;
    const olaylar = [...bl.olaylar];
    if (!sonVar) { const k = notKarti(sonId); if (k) olaylar.push(k); }
    return { ...bl, olaylar, sonId };
  }
  function notKarti(id) {
    const n = arsiv.notOku(id);
    return n ? { tur: 'arsiv-not', id, metin: n.metin, baslik: n.baslik, devirYeni: n.devirYeni, durum: n.durum, cwd: n.cwd } : null;
  }

  function devirNotuOku(notId) {
    if (!KIMLIK.test(String(notId || ''))) return null;
    try { return fs.readFileSync(path.join(devirDizini, `${String(notId).replace(/[^\w.:-]/g, '_')}.md`), 'utf8'); } catch { return null; }
  }

  // sabitMi(id): onay metni oturumun sabitli olduğunu söyler.
  function ipcKur(h, { sahibi = () => true, devir = () => null, baslikOgren = id => id, sabitMi = () => false } = {}) {
    // secim.notUret: sağ tık menüsünden ("Özetle ve sil" true, "Sil" false); onay penceresi tek adım, seçimi yeniden sormaz.
    h('oturum-sil', async (id, secim) => {
      id = String(id || '');
      if (!KIMLIK.test(id) || !sahibi(id)) return { durum: 'yok' };
      const aday = arsiv.kayitBul(id);
      if (aday && acik().has(id)) return { durum: 'acik' }; // çalışan oturum silinemez (onay sorulmaz)
      const notUret = secim?.notUret === true;
      let sabit = false;
      try { sabit = !!sabitMi(id); } catch {}
      const k = await onayla({ tur: 'sil', baslik: baslikOgren(id), notUret, sabit });
      if (!k?.onay) return { durum: 'vazgecildi' };
      return arsiv.kullaniciSil(id, { notUret });
    });
    h('oturum-temizle', async gun => {
      const g = require('./oturum-arsiv').tamGun(Number(gun));
      const k = await onayla({ tur: 'temizle', gun: g });
      if (!k?.onay) return { durum: 'vazgecildi' };
      return arsiv.temizleGunden(g);
    });
    // "Denemeleri temizle": silinecekler bir kez listelenip onaylanır; açık ve sabitlenmiş oturum listeye girmez.
    h('oturum-deneme-temizle', async () => {
      const liste = arsiv.degersizAdaylar();
      if (!liste.length) return { durum: 'yok' };
      const k = await onayla({ tur: 'deneme', adet: liste.length, basliklar: liste.map(a => a.baslik) });
      if (!k?.onay) return { durum: 'vazgecildi' };
      return arsiv.degersizSil(liste);
    });
    const sahibiKontrol = id => { const s = String(id || ''); return !!(sahibi(s) || sahibi(s.replace(/\.okundu$/, ''))); };
    h('oturum-arsiv-not', id => (sahibiKontrol(id) ? notKarti(String(id || '')) : null));
    h('devir-notu', notId => ({ metin: devirNotuOku(notId) }));
    h('sohbet-devret', anahtar => { const d = devir(); return d ? d.iste(String(anahtar || '')) : { ok: false, neden: 'kapali' }; });
    // "Bu notla yeni oturum aç": not metni arayüze döner, yeni oturum arayüzde (devamNotuylaBaslat) açılır; arşiv notu değişmez.
    h('arsiv-notuyla-yeni', id => {
      const n = sahibiKontrol(id) ? arsiv.notOku(String(id || '')) : null;
      if (!n?.metin) return null;
      return { istem: n.metin, cwd: n.cwd && fs.existsSync(n.cwd) ? n.cwd : os.homedir(), baslik: n.baslik, oturum: id };
    });
    h('oturum-not-kategoriler', () => ({
      kategoriler: kategori.ANA_KATEGORILER,
      altKonular: kategori.ALT_KONULAR,
      notlar: arsiv.notListesi().filter(n => sahibiKontrol(n.id)),
    }));
    h('oturum-not-kategori-ata', (id, secim) => {
      const sId = String(id || '');
      if (!KIMLIK.test(sId) || sId.includes('..') || !sahibiKontrol(sId)) return null;
      const kayitYol = arsiv.oku().kayitlar[sId]?.not;
      const adayYol = kayitYol || (devirDizini ? path.join(devirDizini, `${sId}.md`) : '');
      if (!adayYol) return null;
      const tam = path.resolve(adayYol);
      if (!fs.existsSync(tam)) return null;
      return kategori.ata(veri.AYAR_DIZINI, tam, secim || {});
    });
    h('oturum-not-kategori-ara', sorgu => {
      const q = String(sorgu || '').slice(0, 200);
      return arsiv.notKategoriAra(q, arsiv.notListesi().filter(n => sahibiKontrol(n.id)));
    });
  }

  return { arsiv, bolum, listeZenginlestir, eskiMesajlar, devirTuttu, sohbetGecmisi, notKarti, ipcKur, devirNotuOku };
}

module.exports = { arsivBagla, modelUretici };
