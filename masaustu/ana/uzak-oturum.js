// Uzak oturum eşitleme ve dönüştürme: kullanıcının başka makinelerdeki Claude oturumlarını masaüstü
// sohbet listesiyle birleştirir ve sunucudaki olay akışını masaüstü sohbet görünümüne çevirir.

const path = require('path');

const ISCI_KAYNAKLARI = new Set(['gorev', 'isci', 'devir', 'havuz', 'rutin']);

function projeAdi(cwd, yedek = '?') {
  if (!cwd) return yedek;
  const parcalar = String(cwd).split(/[\\/]/).filter(Boolean);
  return parcalar[parcalar.length - 1] || yedek;
}

// Yerel oturum listesi ile sunucudaki kullanıcı oturumlarını birleştirir.
// - Yerelde olan oturumun adı sunucu başlığıyla değişmez (ad donmuştur; telefondaki elle ad dökümüne custom-title olarak iner).
// - Yerelde olmayan (başka makinedeki) oturumlar uzak: true olarak listeye eklenir.
// - yerelKimlikler: bu makinedeki bütün oturum kimlikleri; listeye alınmamış (süzülmüş) yerel oturum uzak satır olarak geri gelmez.
function oturumListesiBirlestir(yerelListe = [], sunucuOturumlari = [], { yerelCihazlar = new Set(), yerelKimlikler = new Set() } = {}) {
  const yerelHarita = new Map();
  const sonuc = yerelListe.map(o => {
    const kopya = { ...o };
    yerelHarita.set(o.id, kopya);
    return kopya;
  });

  for (const u of Array.isArray(sunucuOturumlari) ? sunucuOturumlari : []) {
    if (!u || !u.id) continue;
    const mevcut = yerelHarita.get(u.id);
    if (mevcut) {
      if (u.cihaz && !mevcut.cihaz) mevcut.cihaz = u.cihaz;
      if (u.makine && !mevcut.makine) mevcut.makine = u.makine;
      continue;
    }
    if (yerelKimlikler.has(u.id)) continue;
    // Bu makinenin kendi yuvasına ait ama yerel diskte dökümü silinmiş/boş kapandı kaydıysa atla;
    // başka makinedeki oturumları (veya bu makinede dökümü olmayan uzak oturumları) uzak olarak ekle.
    if (u.cihaz && yerelCihazlar.has(u.cihaz) && u.durum === 'kapandi') continue;
    const zaman = Number(u.guncel) || Number(u.olusma) || 0;
    const makine = u.makine || u.cihaz || '?';
    // Devir notunun YAML ön bilgisi ("---", "oturum: …", "cwd: …") başlık olmaz.
    const baslik = String([u.baslik, u.son_mesaj].find(b => b && !/^(---|oturum:|cwd:|tarih:|durum:)/.test(String(b).trim())) || projeAdi(u.cwd, makine)).trim().slice(0, 120);
    sonuc.push({
      id: u.id,
      cwd: u.cwd || '',
      proje: projeAdi(u.cwd, makine),
      zaman,
      guncel: zaman,
      baslik: baslik || u.id,
      model: u.model || null,
      uzak: true,
      cihaz: u.cihaz || null,
      makine,
      hesapAd: u.hesap || null,
      durum: u.durum || 'kapandi',
      kaynak: u.kaynak || null,
      isci: ISCI_KAYNAKLARI.has(u.kaynak),
      ozel: u.baslik_tur === 'ozel' && !!u.baslik,
      baslikTur: u.baslik_tur === 'ai' ? 'model' : null,
      olusma: Number(u.olusma) || 0,
      son_mesaj: u.son_mesaj || null,
    });
  }

  return sonuc.sort((a, b) => (b.zaman || b.guncel || 0) - (a.zaman || a.guncel || 0));
}

function aracAyir(metin) {
  const s = String(metin || '').trim();
  const idx = s.indexOf(':');
  if (idx > 0 && idx <= 40) return { ad: s.slice(0, idx).trim(), ozet: s.slice(idx + 1).trim() };
  return { ad: s.slice(0, 32) || 'Tool', ozet: s };
}

// Sunucudaki olaylar tablosu satırlarını masaüstü sohbet.js'nin beklediği olay dizisine çevirir.
function sunucuOlaylariniCevir(olaylar = []) {
  const sonuc = [];
  for (const e of Array.isArray(olaylar) ? olaylar : []) {
    if (!e || !e.tur) continue;
    const metin = String(e.metin ?? '');
    const timestamp = e.zaman || Date.now();
    if (e.tur === 'istem' || e.tur === 'telefon') {
      if (metin) sonuc.push({ id: e.id, tur: 'ben', metin, timestamp });
    } else if (e.tur === 'arac' || e.tur === 'degisim') {
      const { ad, ozet } = aracAyir(metin);
      sonuc.push({ id: `u-${e.id}`, tur: 'arac', ad, ozet, girdi: null, timestamp });
    } else if (e.tur === 'yazi' || e.tur === 'bitti') {
      if (!metin) continue;
      const onceki = sonuc[sonuc.length - 1];
      if (onceki && onceki.tur === 'metin' && onceki.metin === metin) continue;
      sonuc.push({ id: e.id, tur: 'metin', metin, timestamp });
    } else if (e.tur === 'hata') {
      if (metin) sonuc.push({ id: e.id, tur: 'bitti', hata: true, sonuc: metin, timestamp });
    } else if (e.tur === 'uyari') {
      if (metin) sonuc.push({ id: e.id, tur: 'bilgi', metin, timestamp });
    }
  }
  return sonuc;
}

module.exports = { oturumListesiBirlestir, sunucuOlaylariniCevir, projeAdi };
