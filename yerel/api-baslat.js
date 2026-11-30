'use strict';
// Mac-API yuvasında `claude -p` başlatmadan önce ve sonra yapılanlar (servis.js claudeBaslat / claudeBitti çağırır):
// kapı (kapalı varsayılan, aylık bütçe), anahtarın alınması, model ve ortam, sonuçtan maliyet kaydı, %80 bildirimi.
// Anahtar yalnız bellekte tutulur; çıkan her metinden silinir.

const apiIsci = require('./api-isci');
const apiHarcama = require('./api-harcama');
const { mt } = require('./dil');

// Döner: null (başlatma) ya da { ayar, k, bildir } (claudeBaslat bunlarla sürer).
// ana: () => ana köprü ayarı (api_isci_acik, api_aylik_sinir_usd). Yarıda kalıp sürdürülen oturum bütçe kapısına takılmaz.
async function hazirla({ ayar, k, bildir, ana, simdi = Date.now(), anahtarAl = apiIsci.anahtarIste, harcamaDizin }) {
  const ret = anahtar => { bildir('hata', { sonuc: mt(ayar, anahtar) }); return null; };
  const a = ana() || {};
  if (!apiIsci.acikMi(a)) return ret('makine.api.kapali');
  if (!(k.deneme > 0) && apiHarcama.butceDoldu(a, simdi, harcamaDizin)) return ret('makine.api.sinir_doldu');
  const anahtar = await anahtarAl();
  if (!anahtar) return ret('makine.api.anahtar_yok');
  const gizle = m => apiIsci.anahtariGizle(m, anahtar);
  return {
    ayar: { ...ayar, claude_dizin: apiIsci.CONFIG_DIZIN() },
    k: { ...k, modelKimlik: apiIsci.modelSec(k.model), ortamDuzenle: o => { const y = apiIsci.ortamKur(o, anahtar); for (const ad of Object.keys(o)) if (!(ad in y)) delete o[ad]; return Object.assign(o, y); } },
    bildir: (durum, ek = {}) => bildir(durum, ek.sonuc !== undefined ? { ...ek, sonuc: gizle(ek.sonuc) } : ek),
  };
}

// Görev bitince: sonuç olayından harcama satırı ve (ay başına bir kez) %80 bildirimi. Olay yoksa (süreç hiç yanıt vermedi) satır yazılmaz.
function maliyetKaydet({ ayar, k, c, ana, bildirim, simdi = Date.now(), harcamaDizin }) {
  if (!c?.sonucOlay) return null;
  const baslik = k.baslik || String(k.metin || '').trim().split(/\r?\n/)[0].slice(0, 80);
  const satir = apiHarcama.satirOlustur({ olay: c.sonucOlay, gorevId: k.gorev, baslik, model: c.gercekModel || apiIsci.modelSec(k.model), simdi });
  apiHarcama.ekle(satir, harcamaDizin);
  const o = apiHarcama.esikBildirimiGerekli(ana() || {}, simdi, harcamaDizin);
  if (o && bildirim) bildirim(mt(ayar, 'makine.api.esik_baslik'), mt(ayar, 'makine.api.esik_metin', { kullanilan: o.kullanilan.toFixed(2), sinir: o.sinir }));
  return satir;
}

module.exports = { hazirla, maliyetKaydet };
