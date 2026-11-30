// Sanal ızgara / liste: yalnız görünen satırlar (± bir ekran) DOM'a yazılır; ~1300 kapakta kaydırma akıcı kalır.
// Gruplar ([{ baslik, ogeler }]) başlık satırı + öğe satırlarına açılır; satır yükseklikleri değişkendir (başlık,
// kart satırı, liste satırı), konum önek toplamıyla ikili aramada bulunur. Yerleşim saf fonksiyondur (yerlesim):
// sanal-izgara.test.js DOM'suz sınar. Tıklama ve klavye çağıranın işidir (kap üstünde olay devri).

export const OLCU = {
  izgara: { enAz: 164, bosluk: 22, ek: 0, eslesme: 40 }, // ek: kart altı boşluğu; eslesme: aramada parça satırı
  liste: { satir: 68 },
  baslik: 52,
  kenar: 28, // sağ/sol iç boşluk
};

// Satırlar: [{ y, h, tur: 'baslik' | 'izgara' | 'liste', baslik?, ogeler? }] ve toplam yükseklik.
export function yerlesim(gruplar, { mod, genislik, eslesmeli = false }) {
  const ic = Math.max(0, genislik - OLCU.kenar * 2);
  const { enAz, bosluk } = OLCU.izgara;
  const sutun = mod === 'izgara' ? Math.max(1, Math.floor((ic + bosluk) / (enAz + bosluk))) : 1;
  const kart = mod === 'izgara' ? (ic - bosluk * (sutun - 1)) / sutun : ic;
  const kartSatiri = kart * 4 / 3 + bosluk + (eslesmeli ? OLCU.izgara.eslesme : 0);
  const satirlar = [];
  let y = 0;
  for (const g of gruplar) {
    if (!g.ogeler.length) continue;
    if (g.baslik != null) { satirlar.push({ y, h: OLCU.baslik, tur: 'baslik', baslik: g.baslik, n: g.ogeler.length }); y += OLCU.baslik; }
    for (let i = 0; i < g.ogeler.length; i += sutun) {
      const h = mod === 'izgara' ? kartSatiri : OLCU.liste.satir;
      satirlar.push({ y, h, tur: mod, ogeler: g.ogeler.slice(i, i + sutun) });
      y += h;
    }
  }
  return { satirlar, toplam: y, sutun, kart };
}

// İlk görünür satırın sırası: y + h > ust olan ilk satır (ikili arama).
export function ilkSatir(satirlar, ust) {
  let a = 0, b = satirlar.length;
  while (a < b) { const o = (a + b) >> 1; if (satirlar[o].y + satirlar[o].h <= ust) a = o + 1; else b = o; }
  return a;
}

// kap: kaydırılan kutu. ciz: { baslik(satir) → html, oge(oge, mod) → html }.
export function sanalIzgara(kap, ciz) {
  kap.innerHTML = '<div class="sanal-ic"></div>';
  const ic = kap.firstElementChild;
  let gruplar = [], mod = 'izgara', eslesmeli = false, kullanilan = -1, yer = { satirlar: [], toplam: 0, sutun: 1, kart: 0 }, aralik = '', kare = 0, cizili = { yer: null, satirlar: new Map() };

  function hesapla() {
    kullanilan = kap.clientWidth; // gizliyken 0: görününce ResizeObserver yeniden hesaplatır
    yer = yerlesim(gruplar, { mod, genislik: kullanilan, eslesmeli });
    ic.style.height = `${yer.toplam + OLCU.kenar}px`;
    ic.dataset.mod = mod;
    ic.style.setProperty('--sutun', yer.sutun);
    ic.style.setProperty('--kart', `${yer.kart}px`);
    aralik = ''; goster();
  }
  function goster() {
    const ust = kap.scrollTop, boy = kap.clientHeight || 800;
    const bas = ilkSatir(yer.satirlar, ust - boy);
    let son = bas;
    while (son < yer.satirlar.length && yer.satirlar[son].y < ust + boy * 2) son++;
    const yeni = `${bas}:${son}`;
    if (yeni === aralik) return;
    // Aralık yalnız kaydığında (aynı yerleşim) ekranda kalan satırlar korunur, yalnız girenler çizilir.
    const koru = aralik && cizili.yer === yer;
    aralik = yeni;
    if (!koru) { ic.textContent = ''; cizili = { yer, satirlar: new Map() }; }
    for (const [i, el] of cizili.satirlar) if (i < bas || i >= son) { el.remove(); cizili.satirlar.delete(i); }
    for (let i = bas; i < son; i++) {
      if (cizili.satirlar.has(i)) continue;
      const s = yer.satirlar[i], el = document.createElement('div');
      el.className = `sanal-satir s-${s.tur}`;
      el.style.cssText = `transform:translateY(${s.y}px);height:${s.h}px`;
      el.innerHTML = s.tur === 'baslik' ? ciz.baslik(s) : s.ogeler.map(o => ciz.oge(o, mod)).join('');
      ic.appendChild(el); cizili.satirlar.set(i, el);
    }
  }
  kap.addEventListener('scroll', () => { if (!kare) kare = requestAnimationFrame(() => { kare = 0; goster(); }); }, { passive: true });
  new ResizeObserver(() => { if (kap.clientWidth !== kullanilan) hesapla(); }).observe(kap);

  return {
    veri(g, { eslesmeli: e = false, basaDon = false } = {}) { gruplar = g; eslesmeli = e; if (basaDon) kap.scrollTop = 0; hesapla(); },
    mod(m) { if (m !== mod) { mod = m; hesapla(); } },
    yenile() { aralik = ''; goster(); },
  };
}
