// Ayarlar > İşçi ekle (ana süreç). Satır durumu yerel/isci-ekle.js durum() + model-algila.js algila() ile; Ekle/Kaldır
// "kopru isci-ekle/isci-kaldir <saglayici>" alt süreciyle (gerçek Node, Electron değil: servise ve MCP kaydına çalıştıranın
// yolu yazılır). Davet ve katılma alt süreçte yapılır, anahtar çıktıya yazılmaz. Mac ve Windows: nodeBul + komutHazirla.
// Kural D (şirket başına tek bağlantı) ve Kural B (abonelik eklentisi) hem burada (yerelleştirilmiş metin) hem kopru'da denetlenir.
// Claude Code satırı ana yuvadır; Ekle/Kaldır yoktur (Köprüyü kur yolunu kullanır).
'use strict';
const path = require('path');
const kurulum = require('./kurulum');
const modelAlgila = require('./model-algila');

const isciModulu = depo => require(path.join(depo, 'yerel', 'isci-ekle.js'));

// Engel nesnesi → arayüz dilinde metin (ortak/dil masaustu.isci.*).
function engelMetni(e, t) {
  if (!e) return '';
  if (e.kod === 'sirket') return t('masaustu.isci.engel_sirket', { sirket: e.sirketAd });
  if (e.kod === 'eklenti') return t('masaustu.isci.engel_eklenti', { eklentiler: (e.eklentiler || []).join(', ') });
  if (e.kod === 'ana') return t('masaustu.isci.engel_ana');
  return t('masaustu.isci.hata_bilinmeyen');
}

// Alt süreç çıktısının son anlamlı satırı (kopru hata metni "Hata: ..." biçiminde son satırdadır).
const sonSatir = cikti => String(cikti || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).pop() || '';

// h: ipc kayıt işlevi (ana.js). ortamAl(): alt süreç ortamı (hesap 1). gonder(kanal, veri): arayüze ilerleme.
function ipcBagla({ h, depo, ortamAl = () => process.env, gonder = () => {}, t, isci = isciModulu(depo), algila = () => modelAlgila.algila(),
  calistir = kurulum.calistir, nodeBul = () => kurulum.nodeBul(), platform = process.platform, engelli = () => false }) {
  let suruyor = false;
  const durum = () => isci.durum({ algilanan: algila() });
  h('isci-durum', () => durum());
  const yap = async (komut, saglayici) => {
    const s = isci.satir(String(saglayici || ''));
    if (!s) throw new Error(t('masaustu.isci.hata_bilinmeyen'));
    if (s.ana) throw new Error(t('masaustu.isci.engel_ana'));
    if (engelli()) throw new Error(t('masaustu.kurulum.deneme'));
    if (komut === 'isci-ekle') { const e = isci.engel(s.id); if (e) throw new Error(engelMetni(e, t)); }
    if (suruyor) throw new Error(t('masaustu.kurulum.suruyor'));
    const node = nodeBul();
    if (!node) throw new Error(t('masaustu.isci.hata_node'));
    suruyor = true;
    try {
      const env = { ...ortamAl() };
      delete env.ELECTRON_RUN_AS_NODE;
      const k = kurulum.komutHazirla(node, [path.join(depo, 'yerel', 'kopru.js'), komut, s.id], { platform, node });
      const r = await calistir(k.komut, k.arglar, { env, ek: k.secenek, satir: metin => gonder('isci-cikti', { metin, saglayici: s.id }) });
      if (r.kod !== 0) throw new Error(sonSatir(r.cikti) || t('masaustu.isci.hata_genel'));
      return { tamam: true, satirlar: durum() };
    } finally { suruyor = false; }
  };
  h('isci-ekle', s => yap('isci-ekle', s));
  h('isci-kaldir', s => yap('isci-kaldir', s));
}

// Açılışta (yalnız kendi kipi; isci-ekle.cakismaCoz kipi kendisi denetler): aynı şirketten iki bağlantı varsa ilki kalır,
// sonrakiler kapatılır ve bir kez bildirilir (kapatılan bir dahaki açılışta çakışmadığı için yeniden çıkmaz).
function acilisCakisma({ depo, t, bildir = () => {}, isci = isciModulu(depo) }) {
  let l = [];
  try { l = isci.cakismaCoz() || []; } catch { return []; }
  if (l.length) bildir(l.map(k => t('masaustu.isci.cakisma_bildirim', { sirket: k.sirketAd, ilk: k.ilk, kapanan: k.id })).join('\n'));
  return l;
}

module.exports = { engelMetni, sonSatir, ipcBagla, acilisCakisma };
