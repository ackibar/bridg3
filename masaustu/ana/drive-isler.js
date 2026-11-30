// Drive yoluna dokunan eşzamanlı işlerin hepsi burada: düz veri alır, düz veri döner. Ana süreç bunları doğrudan çağırmaz;
// drive-isci.js'teki alt süreçte (drive-kopru.js) çalışır, böylece takılan Drive çağrısı pencereyi dondurmaz.
// Testte (ve alt süreçsiz kurulumda) aynı işler aynı süreçte çalışır: drive-esitle.js yerelKopru().

const fs = require('fs');
const path = require('path');
const drive = require('./drive');
const devam = require('./drive-devam');
const ayna = require('./drive-ayna');

// ctx.kokBul: Drive kökünü bulan işlev (testte sahte).
function isler(ctx = {}) {
  const kokBul = ctx.kokBul || (o => drive.kokBul(o));
  const son = butceMs => (butceMs > 0 ? Date.now() + butceMs : Infinity);
  return {
    kokBul: async a => kokBul(a),
    yazabilir: ({ kd, oturum, cihaz }) => devam.yazabilir(kd, oturum, cihaz),
    kayitOku: ({ kd, oturum }) => devam.kayitOku(kd, oturum),
    listele: ({ kd }) => devam.kayitlariListele(kd),
    // Kayıt başına tam geçmiş var mı ve kilit kimde.
    durumlar: ({ kd, oturumlar }) => Object.fromEntries(oturumlar.map(o => [o, { tam: !!ayna.jsonlBul(kd, o), kilit: devam.kilitDurumu(kd, o) }])),
    // jsonl aynası + kilit + kayıt (.md ve .json). kayit: yazılacak kayıt (jsonl alanı burada eklenir).
    notYaz: ({ kd, oturum, cihaz, zorla, yerelJsonl, kayit }) => {
      const jsonl = yerelJsonl ? ayna.jsonlAynala(yerelJsonl, kd, oturum) : null;
      const kilit = devam.kilitAl(kd, oturum, cihaz, { zorla });
      return { kayit: devam.kayitYaz(kd, { ...kayit, jsonl }), kilit };
    },
    uzakHazirla: ({ uzak }) => {
      const var_ = fs.existsSync(path.join(uzak, 'HEAD'));
      if (!var_) fs.mkdirSync(uzak, { recursive: true });
      return var_;
    },
    projeAyna: ({ cwd, kd, sinirMb, butceMs }) => ayna.projeAynala(cwd, kd, { sinirMb, son: son(butceMs) }),
    // hedefler: [{ dizin (Claude dizini), kd }]. Döner: { dizinler, kopyalanan, hatalar, sureDoldu }.
    mdYedekle: ({ hedefler, butceMs }) => {
      const sonuc = { dizinler: 0, kopyalanan: 0, hatalar: 0, sureDoldu: false };
      const bitis = son(butceMs);
      for (const { dizin, kd } of hedefler) {
        try {
          for (const v of Object.values(ayna.mdYedekle([dizin], kd, { son: bitis }))) {
            sonuc.dizinler++; sonuc.kopyalanan += v.kopyalanan; sonuc.hatalar += v.hatalar;
            if (v.sureDoldu) sonuc.sureDoldu = true;
          }
        } catch { sonuc.hatalar++; }
      }
      return sonuc;
    },
    // Öbür cihazda devam: kilit devralınır, istenirse tam geçmiş bu cihazın Claude dizinine alınır. Döner: { jsonl: yol | null }.
    devamKilitle: ({ kd, oturum, cihaz, tam, claudeKok, eskiCwd, yeniCwd }) => {
      devam.kilitAl(kd, oturum, cihaz, { zorla: true });
      if (tam && ayna.jsonlBul(kd, oturum)) {
        try { return { jsonl: ayna.jsonlIceAl({ kd, oturum, claudeKok, eskiCwd, yeniCwd }).yol }; } catch {}
      }
      return { jsonl: null };
    },
    bitir: ({ kd, oturum }) => {
      const k = devam.kayitOku(kd, oturum);
      if (k) devam.kayitYaz(kd, { ...k, bitti: true });
      return true;
    },
    // Kapanış notları: kayitlar: [{ kd, oturum, cihaz, yerelJsonl, yedekNot, alanlar }]. Döner: yazılan sayısı.
    kapanisYaz: ({ kayitlar }) => {
      let yazilan = 0;
      for (const { kd, oturum, cihaz, yerelJsonl, yedekNot, alanlar } of kayitlar) {
        try {
          if (!devam.yazabilir(kd, oturum, cihaz)) continue;
          const onceki = devam.kayitOku(kd, oturum);
          const jsonl = yerelJsonl ? ayna.jsonlAynala(yerelJsonl, kd, oturum) : null;
          const model = onceki?.notKaynak === 'model';
          devam.kayitYaz(kd, { ...(onceki || {}), ...alanlar, oturum, cihaz, baslik: alanlar.baslik || onceki?.baslik || '', cwd: alanlar.cwd || onceki?.cwd || '',
            // Modelle yazılmış önceki not daha iyiyse korunur; kapanış özeti altına eklenir.
            not: model ? `${onceki.not}\n\n${yedekNot}` : yedekNot, notKaynak: model ? 'model' : 'yedek', neden: 'kapanis', jsonl: jsonl || onceki?.jsonl || null, zaman: Date.now() });
          devam.kilitAl(kd, oturum, cihaz);
          yazilan++;
        } catch {}
      }
      return yazilan;
    },
  };
}

// Alt süreçsiz köprü (testte): aynı işler aynı süreçte, cagir() ile aynı arayüz.
function yerelKopru(ctx = {}) {
  const o = isler(ctx);
  return { cagir: (op, args) => new Promise(tamam => tamam(o[op](args || {}))) };
}

module.exports = { isler, yerelKopru };
