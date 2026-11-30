// Yönetici devri akışı (bağlam menüsü → "Yöneticiliği devret…"): oturuma devir notu istemi gider; not dosyası oluşunca
// (en çok 10 dk, 3 sn'de bir bakılır; boyutu iki bakışta aynıysa yazım bitmiş sayılır) yerel/yonetici.js ile paket hazırlanır,
// tek onaydan sonra hedef hesaba gönderilir. Gizli satır ya da 40 KB aşımında paket gönderilmez; her sonuç bildirimle söylenir.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { t } = require('./dil');

const ZAMAN_ASIMI_MS = 10 * 60 * 1000;
const BAKIS_MS = 3000;
// Menüdeki hedef kimliği → yonetici.js hedefi ve sözlük anahtarı.
const HEDEFLER = { ekhesap: 'Mac-2', gemini: 'Mac-GM', codex: 'Mac-CX' };

const gosterimYolu = yol => (yol.startsWith(os.homedir()) ? '~' + yol.slice(os.homedir().length) : yol);

// o: { yonetici (yerel/yonetici.js), dizin (devir klasörü), kurallarVar(), gonder (devret'in gonder işlevi), oturumaYaz(anahtar, metin),
// onayla(yone: "Ek hesaba") → Promise<boolean>, bildir(baslik, govde), bekle(ms), saat, gunluk, paketSecenek ({ havuzDizini, depo }) }.
// Döner: { baslat({ anahtar, hedef }) → { ok, neden?, bitti? } } (bitti: arka plan akışının sözü; testte beklenir).
function devirKur({ yonetici, dizin, kurallarVar = () => true, gonder, oturumaYaz, onayla, bildir = () => {}, bekle = ms => new Promise(r => setTimeout(r, ms)),
  saat = Date.now, gunluk = () => {}, paketSecenek = {}, tekHesap = require('../../ortak/kimlik.cjs').kendiPaketi() }) {
  let suruyor = false;
  const hesapAdi = hedef => t(`masaustu.devir.hesap.${hedef}`);
  const haber = govde => { try { bildir(t('masaustu.devir.bildirim_baslik'), govde); } catch (e) { gunluk('bildirim-hata', e.message); } };

  async function notBekle(yol) {
    const bitis = saat() + ZAMAN_ASIMI_MS;
    let onceki = -1;
    while (saat() < bitis) {
      let boyut = -1;
      try { boyut = fs.statSync(yol).size; } catch {}
      if (boyut > 0 && boyut === onceki) return true;
      onceki = boyut;
      await bekle(BAKIS_MS);
    }
    return false;
  }

  // Onay penceresi açıkken not değişirse ikinci devret de gizli/büyük diyebilir: "gönderildi" denmez.
  const hataMetni = r => r.hata === 'gizli' ? t('masaustu.devir.gizli', { satirlar: (r.gizli || []).join(', ') })
    : r.hata === 'buyuk' ? t('masaustu.devir.buyuk', { boyut: Math.ceil((r.boyut || 0) / 1024) })
    : t('masaustu.devir.hata', { neden: String(r.hata).slice(0, 200) });

  async function akis(hedef, yol) {
    const ad = hesapAdi(hedef), kime = HEDEFLER[hedef];
    if (!(await notBekle(yol))) return haber(t('masaustu.devir.zaman_asimi', { hesap: ad }));
    let onay = false;
    // Paket önce kuru hazırlanır: gizli satır ya da büyük paket için kullanıcıya onay sorulmaz.
    const kuru = await yonetici.devret({ kime, notDosya: yol, kuru: true, dizin, simdi: new Date(saat()), ...paketSecenek });
    if (kuru.hata) return haber(hataMetni(kuru));
    try { onay = await onayla(t(`masaustu.devir.hesap_yone.${hedef}`)); } catch (e) { gunluk('onay-hata', e.message); }
    if (!onay) return haber(t('masaustu.devir.vazgecildi', { hesap: ad }));
    const r = await yonetici.devret({ kime, notDosya: yol, dizin, gonder, simdi: new Date(saat()), ...paketSecenek });
    if (r.hata) return haber(hataMetni(r));
    haber(t('masaustu.devir.gonderildi', { hesap: ad, id: r.gorev || '?' }));
  }

  function baslat({ anahtar, hedef } = {}) {
    // Kural A: kendi kipinde ek hesap yok; ekhesap hedefi geçersizdir.
    if (!HEDEFLER[hedef] || (hedef === 'ekhesap' && tekHesap)) return { ok: false, neden: t('masaustu.devir.gecersiz_hedef') };
    if (suruyor) return { ok: false, neden: t('masaustu.devir.suruyor') };
    if (!kurallarVar()) return { ok: false, neden: t('masaustu.devir.kurallar_yok', { yol: gosterimYolu(path.join(dizin, '_yonetici-kurallari.txt')) }) };
    const yol = path.join(dizin, `not-${yonetici.zamanDamgasi(new Date(saat()))}.txt`);
    try { oturumaYaz(anahtar, t('masaustu.devir.mesaj', { yone: t(`masaustu.devir.hesap_yone.${hedef}`), yol: gosterimYolu(yol) })); }
    catch (e) { return { ok: false, neden: String(e?.message || e).slice(0, 300) }; }
    suruyor = true;
    const bitti = akis(hedef, yol)
      .catch(e => { gunluk('akis-hata', e.message); haber(t('masaustu.devir.hata', { neden: String(e?.message || e).slice(0, 200) })); })
      .finally(() => { suruyor = false; });
    return { ok: true, bitti };
  }

  return { baslat };
}

// Üretim bağlantısı: köprü ayarı (veri.ayarOku) ve mevcut görev yolu (Istemci.gorevGonder + dosyaGonder).
function kur({ veri, oturumaYaz, onayla, bildir, gunluk }) {
  const yonetici = require(path.join(veri.DEPO, 'yerel', 'yonetici.js'));
  const { Istemci, gelenKlasoru } = require(path.join(veri.DEPO, 'mcp', 'istemci.js'));
  const dizin = path.join(gelenKlasoru(veri.ayarOku() || {}), 'devir');
  const gonder = async o => {
    const ist = new Istemci(veri.ayarOku() || {}, veri.AYAR_DIZINI);
    const { id } = await ist.gorevGonder({ kime: o.kime, baslik: o.baslik, metin: o.metin });
    try { await ist.dosyaGonder(o.kime, o.dosya, { gorev: id }); } catch (h) {
      await ist.gorevGuncelle(id, 'iptal', t('masaustu.devir.paket_gonderilemedi', { neden: h.message })).catch(() => {});
      throw h;
    }
    return { id };
  };
  return devirKur({ yonetici, dizin, kurallarVar: () => fs.existsSync(path.join(dizin, '_yonetici-kurallari.txt')), gonder, oturumaYaz, onayla, bildir, gunluk,
    paketSecenek: { havuzDizini: veri.AYAR_DIZINI, depo: veri.DEPO } });
}

module.exports = { devirKur, kur, HEDEFLER, ZAMAN_ASIMI_MS, BAKIS_MS };
