// Bağlam çipinin "tüm hesaplar" kota satırları: her Claude hesabının haftalık (ve 5 saatlik) kullanım yüzdesi.
// Kaynak sol menünün kullanım paneliyle aynı (kullanim.js ozet: köprü sunucusunun cihaz bilgisi; her cihazın servisi kendi
// hesabının en taze ölçümünü /eklenti ile sessizce yollar, hesap başına en yeni ölçüm mcp/isci-sec.js hesapOzeti'nde seçilir).
// Modelsiz: yalnız mevcut ölçümler okunur. Bildirim yok; yalnız gösterim verisi. Gizli hesaplar (Codex, Mac-OC2) ve Claude
// dışı hesaplar girmez. Bayat ölçüm atılmaz: zamanıyla gider, arayüz ne kadar eski olduğunu yazar.

const YENILE_MS = 60 * 1000;

// Saf: kullanim.js ozet() çıktısı → [{ ad, yedi, bes, dolu }]; pencere { yuzde, sifirlanma, zaman } ya da null.
function tumKotaSatirlari(ozet) {
  return (ozet?.hesaplar || []).filter(h => h && h.tur === 'claude').map(h => ({
    ad: String(h.ad || h.id || ''),
    yedi: h.ham?.yedi || null,
    bes: h.ham?.bes || null,
    dolu: h.dolu || null,
  }));
}

// o: { ozet: async () => kullanim.js ozet sonucu, degisti(satirlar), saat, yenileMs }.
// Döner: oku() → son bilinen satırlar (eşzamanlı; gerekirse arkada yeniler, sonuç değişince degisti çağrılır).
function tumKotaKaynagi({ ozet, degisti = () => {}, saat = Date.now, yenileMs = YENILE_MS } = {}) {
  let son = [], sonJson = '[]', alindi = 0, suruyor = false;
  function yenile() {
    if (suruyor || !ozet) return;
    suruyor = true;
    alindi = saat();
    Promise.resolve().then(ozet).then(v => {
      const l = tumKotaSatirlari(v);
      const j = JSON.stringify(l);
      if (j !== sonJson) { sonJson = j; son = l; degisti(l); }
    }).catch(() => {}).finally(() => { suruyor = false; });
  }
  return function oku() {
    if (saat() - alindi >= yenileMs) yenile();
    return son;
  };
}

module.exports = { tumKotaSatirlari, tumKotaKaynagi, YENILE_MS };
