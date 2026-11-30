// Açılış koruyucusunun (acilis.js) kararları; DOM ve window dışarıdan verilir, böylece Node'da sahte nesnelerle sınanır
// (test/acilis-mantik.test.js). Metinler sözlükten gelir (burada sabit metin yok): çağıran t / metin listesi verir.

// Arayüz bir şey çizdi mi: kilit ekranı (.kilit-kok) ya da bölümler (.bolum-ic). Hata paneli (.acilis-hata) sayılmaz.
export const cizildi = doc => !!doc.querySelector('.bolum-ic, .kilit-kok');

// Ana süreç kilitliyken kanallara "Bridg3 kilitli" hatası atar; Electron iletiyi "Error invoking remote method '…': Error: …" sarar.
export const kilitHatasi = (hata, metinler) => {
  const m = String(hata?.message ?? hata ?? '');
  return (metinler || []).some(k => k && m.includes(k));
};

// Panelde gösterilecek kısa, tek satırlık özet (yığın izi ve sarmalayıcı ön ek atılır).
export const hataOzeti = (hata, sinir = 160) => {
  const s = String(hata?.message ?? hata ?? '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '').replace(/\s+/g, ' ').trim();
  return s.length > sinir ? `${s.slice(0, sinir)}…` : s;
};

// Siyah ekran yerine başlık, kısa ayrıntı ve "Yeniden yükle" düğmesi. İkinci çağrı öncekini değiştirir.
export function hataPaneli(doc, { baslik, ayrinti, dugme, yenile }) {
  doc.querySelector('.acilis-hata')?.remove();
  const kok = doc.createElement('div');
  kok.className = 'acilis-hata';
  kok.setAttribute('role', 'alert');
  const h = doc.createElement('h1'); h.textContent = baslik || '';
  const p = doc.createElement('p'); p.textContent = ayrinti || '';
  const d = doc.createElement('button'); d.type = 'button'; d.textContent = dugme || '';
  d.onclick = yenile;
  kok.append(h, p, d);
  doc.body.append(kok);
  return kok;
}

// Açılışta bir kanal kilit hatasıyla düştüyse (kilit, istek sürerken devreye girdi): durumu sorar; gerçekten kilitliyse
// kilit ekranı çizilir ve true döner (çağıran hatayı yutar). Değilse false: hata olduğu gibi yukarı çıkar.
export async function kilitliysaCiz({ kopru, hata, metinler, ciz }) {
  if (!kilitHatasi(hata, metinler)) return false;
  const d = await kopru.kilitDurum().catch(() => null);
  if (!d?.kilitli) return false;
  await ciz(d);
  return true;
}

// Yakalanmamış söz reddi: 'yenile' (kilit hatası ve gerçekten kilitli: sayfa baştan yüklenince kilit ekranı çizilir),
// 'panel' (hiçbir şey çizilmemiş: hata paneli), 'yok' (çalışan arayüz kendi hatasını gösterir).
export async function reddKarari({ hata, metinler, kopru, doc }) {
  if (kilitHatasi(hata, metinler)) {
    const d = await kopru.kilitDurum().catch(() => null);
    if (d?.kilitli) return 'yenile';
  }
  return cizildi(doc) ? 'yok' : 'panel';
}
