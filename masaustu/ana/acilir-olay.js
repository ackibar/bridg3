// Açılır bildirimin içeriği: sohbet olayından, istasyon değişiminden ve uzak görevden kart ({ kimlik, tur, kaynak,
// baslik, ozet, hedef, anahtar?, istasyon? }). Metinler etkin dilde (t verilir). Saf: Electron'a bağlı değildir.
// Kimlik: aynı kaynaktan gelen yeni kart eskisinin yerine geçer (ara mesaj → "İş bitti"); izin/soru kendi kimliğiyle.

const { ilkCumle, basitSoru } = require('./acilir-kural');

// Kartın kaynak satırı: sohbet ("Sohbet · başlık"), istasyon ("Tezgâh"), görev ("Görev · Mac-2"). hesap: { no, ad } | null
// (iki yerel hesapta hangi hesabın işi olduğu rozetle).
function sohbetKaynagi(s, { t, hesap = null }) {
  if (s.istasyon) return { simge: s.istasyon, ad: t(`masaustu.bolum.${s.istasyon}`), hesap };
  if (s.gorev) return { simge: 'plan', ad: `${t('masaustu.acilir.gorev')} · ${s.baslik || ''}`, hesap };
  return { simge: 'sohbet', ad: `${t('masaustu.bolum.sohbet')} · ${s.baslik || ''}`, hesap };
}

// Sohbetin olayından kart. s: sohbet kaydı ({ baslik, gorev, istasyon, sonMetin, durduruldu }); anahtar: sohbetin anahtarı.
// Döner: { goster: kart } | { kaldir: kimlik ya da önek } | null. sonMetin s'e burada yazılır (bitişteki özet için).
function sohbetOlayi(e, s, { anahtar, t, hesap = null }) {
  if (!e || !s) return null;
  const kaynak = sohbetKaynagi(s, { t, hesap });
  const hedef = s.istasyon ? { bolum: s.istasyon, sohbet: true } : { bolum: 'sohbet', anahtar };
  const ortak = { kaynak, hedef, anahtar, istasyon: s.istasyon || null };
  switch (e.tur) {
    case 'izin': {
      const soru = Array.isArray(e.sorular) && e.sorular.length;
      // eylem: kartın düğmeleri. İzin: İzin ver / Reddet; basit soru: şıklar; öbür soru: "Bridg3'te cevapla".
      const eylem = !soru ? { tur: 'izin' } : basitSoru(e.sorular)
        ? { tur: 'secenek', secenekler: e.sorular[0].options.map(o => String(o?.label ?? '').slice(0, 40)) } : { tur: 'bridg3' };
      return { goster: { ...ortak, kimlik: `izin:${anahtar}:${e.id}`, tur: soru ? 'soru' : 'izin', izinId: String(e.id), eylem,
        baslik: t(soru ? 'masaustu.acilir.soru' : 'masaustu.acilir.izin'),
        ozet: ilkCumle(soru ? e.sorular[0]?.question || e.sorular[0]?.header : e.ozet || e.aciklama, 160) } };
    }
    case 'izin-iptal': return { kaldir: `izin:${anahtar}:${e.id}` };
    case 'metin':
      s.sonMetin = e.metin;
      return { goster: { ...ortak, kimlik: `sohbet:${anahtar}`, tur: 'ara', baslik: t('masaustu.acilir.ara'), ozet: ilkCumle(e.metin) } };
    case 'bitti': {
      if (s.durduruldu) { s.durduruldu = false; return { kaldir: `sohbet:${anahtar}` }; } // kullanıcı durdurdu: duyurulacak bir şey yok
      const tur = e.hata ? 'hata' : s.gorev ? 'gorev' : 'bitti';
      const baslik = t(e.hata ? 'masaustu.acilir.hata' : s.gorev ? 'masaustu.acilir.gorev_bitti' : 'masaustu.acilir.bitti');
      const ozet = ilkCumle(e.sonuc || s.sonMetin || '');
      s.sonMetin = '';
      return { goster: { ...ortak, kimlik: `sohbet:${anahtar}`, tur, baslik, ozet } };
    }
    case 'kapandi':
      if (!e.hata) return null; // kullanıcı kapattı
      return { goster: { ...ortak, kimlik: `sohbet:${anahtar}`, tur: 'hata', baslik: t('masaustu.acilir.hata'), ozet: ilkCumle(String(e.hata).trim().split('\n').pop()) } };
    default: return null;
  }
}

// İstasyon değişimi (acilir-kural.js tezgahOlaylari / ymOlaylari) → kart.
function istasyonKarti(o, { t }) {
  const kaynak = { simge: o.istasyon, ad: t(`masaustu.bolum.${o.istasyon}`) };
  const ortak = { kimlik: o.kimlik, tur: 'istasyon', kaynak, hedef: { bolum: o.istasyon }, istasyon: o.istasyon };
  if (o.tur === 'kargo') return { ...ortak, baslik: t('masaustu.acilir.kargo'), ozet: t('masaustu.acilir.kargo_ozet', { n: o.sayi }) };
  if (o.tur === 'onay') return { ...ortak, baslik: t('masaustu.acilir.onay'), ozet: [o.marka, o.baslik].filter(Boolean).join(': ') };
  if (o.tur === 'kanal') return { ...ortak, baslik: t('masaustu.acilir.kanal'), ozet: t('masaustu.acilir.kanal_ozet', { kanal: o.kanal, marka: o.marka || '' }).replace(/^\s*·\s*/, '') };
  return null;
}

// Başka yuvada biten görev (acilir-kural.js gorevGecisleri) → kart. Tıklanınca Sohbet (sol listedeki Görevler grubu).
function gorevKarti(o, { t }) {
  return { kimlik: o.kimlik, tur: o.tur, kaynak: { simge: 'plan', ad: [t('masaustu.acilir.gorev'), o.yer].filter(Boolean).join(' · ') },
    baslik: t(o.tur === 'gorev' ? 'masaustu.acilir.gorev_bitti' : 'masaustu.acilir.gorev_hata'), ozet: ilkCumle(o.baslik), hedef: { bolum: 'sohbet' } };
}

module.exports = { sohbetKaynagi, sohbetOlayi, istasyonKarti, gorevKarti };
