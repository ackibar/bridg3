// Denemeler için Durable Object "Yayin" yerine: yayınlanan her haberi (ve hedef etiketlerini) kaydeder, dinleyenlere
// verir. Ağ yok. Ortamlar (terminal-ortam.mjs, dosya-ortam.mjs) env.YAYIN'a bunu koyar.
//   kayit.yayinlar: [{ veri, etiketler }], kayit.zamanlilar: [{ zaman, veri, etiketler }], kayit.dinle(f) → bırak()
export function yayinKaydi() {
  const yayinlar = [], zamanlilar = [], dinleyiciler = new Set();
  const nesne = {
    async yayinla(metin, etiketler) {
      const k = { veri: JSON.parse(metin), etiketler: etiketler || null };
      yayinlar.push(k);
      for (const f of [...dinleyiciler]) { try { f(k); } catch {} }
    },
    async zamanla(zaman, metin, etiketler) { zamanlilar.push({ zaman, veri: JSON.parse(metin), etiketler: etiketler || null }); },
    async kes() {},
    async fetch() { return new Response(null); },
  };
  return {
    env: { idFromName: () => 'genel', get: () => nesne },
    yayinlar, zamanlilar,
    dinle(f) { dinleyiciler.add(f); return () => dinleyiciler.delete(f); },
    temizle() { yayinlar.length = 0; zamanlilar.length = 0; },
  };
}
