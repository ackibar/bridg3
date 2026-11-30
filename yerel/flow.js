// "Flow ile üret" isteği: girdiyi doğrular, kredi tahminini hesaplar, görev metnini kurar ve Mac yöneticisine (kime: Mac) gönderir.
// Üretimi Mac'teki ana Claude + Claude in Chrome yapar; burada tarayıcı otomasyonu yok. CLI (kopru flow) ve Bridg3 Stüdyo formu ortak kullanır.
// Gönderim gorevGonder({ kime, baslik, metin, ekler }) ile yapılır (masaüstünde veri.gorevGonder; testte sahte); görseller görev eki olur.

const fs = require('fs');
const path = require('path');
const { mt } = require('./dil');
const kredi = require('./flow-kredi');
const sablon = require('./flow-sablon');

const KIME = 'Mac';
const ADET_EN_AZ = 1, ADET_EN_COK = 8;
const GORSEL_AZAMI = 8;
const GORSEL_UZ = ['.png', '.jpg', '.jpeg', '.webp'];
const GORSEL_MB = 20;
const ISTEM_AZAMI = 8000;

// Ham girdi → temiz girdi ({ istem, gorseller (mutlak yol), adet, model, konu }); geçersizse nedenli hata.
function dogrula(girdi, ayar) {
  const M = (k, d) => mt(ayar, `makine.flow.hata.${k}`, d);
  const istem = String(girdi?.istem ?? '').trim();
  if (!istem) throw new Error(M('istem_bos'));
  if (istem.length > ISTEM_AZAMI) throw new Error(M('istem_uzun', { azami: ISTEM_AZAMI }));
  const model = girdi?.model || kredi.VARSAYILAN_MODEL;
  if (!kredi.MODELLER.includes(model)) throw new Error(M('model', { model, gecerli: kredi.MODELLER.join(', ') }));
  const adet = Number(girdi?.adet ?? 1);
  if (!Number.isInteger(adet) || adet < ADET_EN_AZ || adet > ADET_EN_COK) throw new Error(M('adet', { en_az: ADET_EN_AZ, en_cok: ADET_EN_COK }));
  const yollar = [...new Set((girdi?.gorseller || []).map(y => path.resolve(String(y))))];
  if (yollar.length > GORSEL_AZAMI) throw new Error(M('gorsel_sayi', { azami: GORSEL_AZAMI }));
  for (const y of yollar) {
    const ad = path.basename(y);
    if (!GORSEL_UZ.includes(path.extname(y).toLowerCase())) throw new Error(M('gorsel_uzanti', { uzantilar: GORSEL_UZ.join(', '), ad }));
    let st;
    try { st = fs.statSync(y); } catch { throw new Error(M('gorsel_yok', { ad })); }
    if (!st.isFile()) throw new Error(M('gorsel_yok', { ad }));
    if (st.size > GORSEL_MB * 1048576) throw new Error(M('gorsel_buyuk', { azami: GORSEL_MB, ad }));
  }
  return { istem, gorseller: yollar, adet, model, konu: girdi?.konu };
}

// Gönderilecek görev: { kime, baslik, metin, ekler, kredi, klasor }. Hiçbir şey göndermez (kuru çıktı ve onay özeti bundan).
function hazirla(girdi, { ayar = {}, simdi = new Date() } = {}) {
  const g = dogrula(girdi, ayar);
  const k = kredi.hesapla(g.model, g.adet, ayar);
  return {
    kime: KIME,
    baslik: sablon.baslik(ayar, g),
    metin: sablon.gorevMetni(ayar, { ...g, kredi: k }, simdi),
    ekler: g.gorseller,
    kredi: k,
    klasor: sablon.klasorAdi(g.konu, simdi),
  };
}

// Onaydan sonra çağrılır. Döner: { id, kime, kredi, gorsel }.
async function gonder(girdi, { ayar = {}, gorevGonder, simdi } = {}) {
  const h = hazirla(girdi, { ayar, simdi });
  const r = await gorevGonder({ kime: h.kime, baslik: h.baslik, metin: h.metin, ekler: h.ekler });
  if (r?.hata) throw new Error(r.hata);
  return { id: r.id, kime: h.kime, kredi: h.kredi, gorsel: h.ekler.length };
}

module.exports = { KIME, ADET_EN_AZ, ADET_EN_COK, GORSEL_AZAMI, GORSEL_UZ, ISTEM_AZAMI, dogrula, hazirla, gonder };
