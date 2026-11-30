// Telefondan gelen oturum komutları (VS Code eklentisinin yerine): servis komutu <köprü dizini>/masaustu-bekleyen/<id>.json
// olarak bırakır (yerel/masaustu-kuyruk.js); burası klasörü izler (fs.watch + 15 sn yoklama), komutu
// rename ile sahiplenir, sohbet oturumunda yürütür, durumu sunucuya bildirir ve dosyayı siler. Almadığı komutu servis
// 15 sn sonra arka planda çalıştırır. Yalnız bu uygulamanın köprü dizininin (veri.AYAR_DIZINI) kuyruğu izlenir.
//   yeni     → yeni sohbet (cwd, model, efor, kip) açılır, istem gönderilir; arayüzde bölmede görünür, bildirim düşer
//   surdur   → oturum uygulamada açıksa istem ona gider; değilse --resume ile açılır (başka yerde açıksa alınmaz)
//   ad       → sohbet başlığı ve oturum kaydındaki ad (claude -p /rename'i desteklemez)
//   model    → komutu verenin açık sohbetlerinde model değişir (süreç --model ile yeniden açılır; -p'de /model yok)
//   sikistir → oturum uygulamada açıksa /compact gönderilir (değilse alınmaz)

const fs = require('fs');
const path = require('path');
const { t } = require('./dil');

const YOKLAMA_MS = 15000; // fs.watch yedek yoklaması (servis komutu zaten 15 sn bekliyor)

// Komutu bu uygulama alabilir mi (sahiplenmeden önce). d: { acikAnahtar(oturum) }.
function alabilirMi(k, d) {
  if (!k) return false;
  const anahtar = k.oturum ? d.acikAnahtar(k.oturum) : null;
  switch (k.tur) {
    case 'yeni': case 'model': return true;
    case 'ad': return !!k.oturum && true;
    case 'surdur': return !!k.oturum && (anahtar !== null || !k.acik);
    case 'sikistir': return anahtar !== null;
    default: return false;
  }
}

// Sahiplenilmiş komutu yürütür. d: { ayar(), acikAnahtar, sohbetAc(o), sohbet(anahtar), sohbetler, calisanBildir,
// arayuz(o), bildirim(baslik, govde), adYaz(oturum, ad), bildir(durum, ek) }. Döner: Promise (hata fırlatırsa 'hata' bildirilir).
async function yurut(k, d) {
  const gonder = (anahtar, metin) => {
    const s = d.sohbet(anahtar);
    if (s.baslik === t('masaustu.sohbet.yeni_sohbet') && metin) s.baslik = String(metin).trim().split('\n')[0].slice(0, 60);
    s.o.gonder(metin);
    d.calisanBildir();
    return s;
  };
  // Oturum kimliği belli olunca telefon oturumu izleyebilsin (servisteki claudeBaslat gibi 'calisiyor' + oturum).
  const oturumuBildir = s => {
    if (s.o.kimlik) return d.bildir('calisiyor', { oturum: s.o.kimlik });
    const dinle = e => { if (e.tur === 'basladi' && e.oturum) { s.o.off('olay', dinle); d.bildir('calisiyor', { oturum: e.oturum }); } };
    s.o.on('olay', dinle);
  };
  switch (k.tur) {
    case 'yeni': case 'surdur': {
      const a = d.ayar();
      let anahtar = k.oturum ? d.acikAnahtar(k.oturum) : null;
      if (!anahtar) anahtar = d.sohbetAc({ oturum: k.oturum || null, cwd: k.cwd, model: k.model || a.model, efor: k.efor || a.efor, kip: k.mod || 'auto' }).anahtar;
      const s = gonder(anahtar, k.istem);
      d.arayuz({ tur: k.tur, anahtar, istem: k.istem, baslik: s.baslik });
      d.bildirim(t(k.tur === 'yeni' ? 'masaustu.gelen.yeni' : 'masaustu.gelen.surdur'), `${path.basename(s.o.cwd || '')}: ${String(k.istem || '').trim().slice(0, 120)}`);
      d.bildir('calisiyor', kodlu(d, 'masaustu_gonderildi'));
      return oturumuBildir(s);
    }
    case 'ad': {
      const anahtar = k.oturum ? d.acikAnahtar(k.oturum) : null;
      if (anahtar) { d.sohbet(anahtar).baslik = k.ad || d.sohbet(anahtar).baslik; d.calisanBildir(); d.arayuz({ tur: 'ad', anahtar, baslik: k.ad }); }
      const yazildi = k.oturum ? d.adYaz(k.oturum, k.ad || '') : false;
      return d.bildir(anahtar || yazildi ? 'bitti' : 'hata', anahtar || yazildi ? { sonuc: null } : kodlu(d, 'oturum_kaydi_yok'));
    }
    case 'model': {
      let n = 0;
      for (const [anahtar, s] of d.sohbetler) {
        if (!d.benimMi(s)) continue;
        s.o.degistir({ model: k.model });
        d.arayuz({ tur: 'model', anahtar, model: k.model });
        n++;
      }
      if (n) d.calisanBildir();
      return d.bildir('bitti', kodlu(d, 'model_gonderildi', { n, model: k.model }));
    }
    case 'sikistir': {
      const anahtar = d.acikAnahtar(k.oturum);
      gonder(anahtar, k.istem || '/compact');
      d.arayuz({ tur: 'sikistir', anahtar, istem: k.istem || '/compact' });
      return d.bildir('bitti', kodlu(d, 'masaustu_gonderildi'));
    }
    default: return undefined;
  }
}

// Kodlu sonuç (servisteki kodlu gibi): Türkçe metin ve kod; telefon kendi dilinde gösterir.
const kodlu = (d, kod, deg) => ({ sonuc: d.trMetin(`neden.${kod}`, deg), sonucKod: deg ? { k: `neden.${kod}`, d: deg } : { k: `neden.${kod}` } });

// Kuyruk izleyicisi. o: { dizin, kuyruk (yerel/masaustu-kuyruk.js), durum() → alabilirMi'nin d'si, yurut(k) → Promise,
// gunluk, izle (fs.watch yerine), aralik (setInterval yerine) }. Döner: { tara, durdur }.
function izleyici({ dizin, kuyruk, durum, yurut: calistir, gunluk = () => {}, izle = fs.watch, aralik = setInterval }) {
  let calisiyor = false, tekrar = false, kapali = false;
  const tara = async () => {
    if (kapali) return;
    if (calisiyor) { tekrar = true; return; }
    calisiyor = true;
    try {
      do {
        tekrar = false;
        for (const f of kuyruk.bekleyenler(dizin)) {
          const dosya = path.join(kuyruk.klasor(dizin), f);
          const k = kuyruk.oku(dosya);
          if (!k || !alabilirMi(k, durum(), kuyruk)) continue; // bozuk ya da başkasının: servis geri alır
          const alindi = kuyruk.sahiplen(dosya);
          if (!alindi) continue; // servis geri aldı ya da başka örnek aldı
          try { await calistir(k); } catch (e) { gunluk('yurut-hata', k.id, e.message); }
          finally { try { fs.unlinkSync(alindi); } catch {} }
        }
      } while (tekrar && !kapali);
    } finally { calisiyor = false; }
  };
  try { fs.mkdirSync(kuyruk.klasor(dizin), { recursive: true, mode: 0o700 }); } catch {}
  kuyruk.bayatTemizle(dizin);
  let w = null;
  try { w = izle(kuyruk.klasor(dizin), () => tara()); w?.on?.('error', () => {}); } catch {}
  const zaman = aralik(tara, YOKLAMA_MS); // fs.watch her zaman haber vermez
  zaman?.unref?.();
  tara();
  return { tara, durdur() { kapali = true; clearInterval(zaman); try { w?.close(); } catch {} } };
}

// ana.js'in tek çağrısı: uygulamanın durumunu bağlar, izlemeyi başlatır. o: { veri, ayar(), sohbetler, sohbetAc,
// sohbet(anahtar), benimMi(s), acikAnahtar(oturum), calisanBildir, arayuz(o), bildirim(baslik, govde) }.
function kur(o) {
  const kuyruk = require(path.join(o.veri.DEPO, 'yerel', 'masaustu-kuyruk.js'));
  const { trMetin } = require(path.join(o.veri.DEPO, 'yerel', 'dil.js'));
  const { adYaz } = require(path.join(o.veri.DEPO, 'yerel', 'izleyici.js'));
  const { Istemci } = require(path.join(o.veri.DEPO, 'mcp', 'istemci.js'));
  const durum = () => ({ acikAnahtar: o.acikAnahtar });
  return izleyici({
    dizin: o.veri.AYAR_DIZINI, kuyruk, durum,
    gunluk: (...p) => console.error('[komut-kuyrugu]', ...p),
    yurut: k => {
      const ayar = o.veri.ayarOku();
      const bildir = (durum_, ek = {}) => (ayar.sunucu && ayar.anahtar && ayar.cihaz
        ? new Istemci(ayar, o.veri.AYAR_DIZINI).json('POST', `/komut/${encodeURIComponent(k.id)}`, { cihaz: ayar.cihaz, durum: durum_, ...ek, ...(k.kullanici ? { kullanici: k.kullanici } : {}) }).catch(() => {})
        : Promise.resolve());
      return yurut(k, { ...o, trMetin, bildir, adYaz: (oturum, ad) => { try { return adYaz(ayar, oturum, ad); } catch { return false; } } })
        .catch(e => { bildir('hata', { sonuc: String(e?.message || e).slice(0, 500) }); throw e; });
    },
  });
}

module.exports = { alabilirMi, yurut, izleyici, kur, YOKLAMA_MS };
