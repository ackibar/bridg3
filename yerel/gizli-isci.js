'use strict';
// Arayüzden ve dağıtımdan gizlenen işçiler (ayar.gizli_isciler). Varsayılan: Codex ve Mac-OC2 (kullanıcı kararı, 25 Eki 2026;
// bağlantı, yuva, ayar ve kimlik silinmez). Geri açmak için ayarı [] yapmak yeter. Kural tabanlı, model ya da ağ yok.
const VARSAYILAN = ['Mac-CX', 'Mac-OC2']; // Mac-OC2: tek OpenCode kartı kararı (25 Eki)

// Ayar yoksa varsayılan; dizi (boş dahil) olduğu gibi kullanılır.
function gizliListe(ayar) {
  const l = ayar?.gizli_isciler;
  if (!Array.isArray(l)) return VARSAYILAN.slice();
  return [...new Set(l.map(x => String(x || '').trim()).filter(Boolean))];
}
// Havuz kaydı arayüz özetlerinden gizlenir mi? İşçisi gizli olan kayıt gizlenir; ama kime'si gizli işçi olan BEKLEYEN kayıt
// (hiç dağıtılmayacak, sonsuza bekler) görünür kalır ki kullanıcı fark edip silebilsin.
function kayitGizliMi(x, gizli) {
  const ad = String(x?.isci || x?.kime || '').trim();
  if (x?.durum === 'bekliyor' && !x?.isci) return false;
  return gizli.includes(ad);
}
const gizliMi = (ad, ayar) => gizliListe(ayar).includes(ad);
// Hesap adına göre {ad: değer} nesnesinden gizlileri atar.
const nesneSuz = (o, gizli) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !gizli.includes(k)));

module.exports = { VARSAYILAN, gizliListe, gizliMi, kayitGizliMi, nesneSuz };
