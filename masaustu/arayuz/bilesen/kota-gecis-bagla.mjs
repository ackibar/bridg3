// Kota geçiş kartını sohbet akışına bağlar (saf, bağımlılıksız; test/kota-gecis-arayuz.test.js).
// 'kota-gecis' olayı gelince tek kart eklenir (g.kotaKarti); düğme kopru.kotaGec(anahtar, sağlayıcı) ile mevcut devir akışını ister.
export function kotaKartiBagla(g, e, { ekle, kopru, hata, html }) {
  if (g.kotaKarti) return null;
  const h = html(e);
  if (!h) return null;
  const n = ekle(g, h);
  if (!n) return null;
  g.kotaKarti = n;
  const d = n.querySelector('[data-kota-gec]');
  if (d) d.onclick = async () => {
    d.disabled = true;
    try {
      const r = await kopru.kotaGec(g.anahtar, d.dataset.kotaGec);
      if (r?.hata) { d.disabled = false; hata?.(new Error(r.hata)); return; }
      n.remove?.();
      g.kotaKarti = null;
    } catch (x) { d.disabled = false; hata?.(x); }
  };
  return n;
}
