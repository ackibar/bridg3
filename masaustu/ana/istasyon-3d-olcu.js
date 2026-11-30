// 3D Tasarım istasyonu: fotoğraf pikselinden mm'ye dönüşüm (saf hesap, dosya yok).
// Koordinat düzeni: mm, orijin kartın sol-alt köşesi, +x sağa, +y öne. Fotoğrafta y aşağı artar; bu yüzden y ters çevrilir.
// Orijin ilk tıklanan köşe değil, dış hattın en sol-alt noktasıdır (en küçük x, en büyük piksel y).

const sayi = v => typeof v === 'number' && Number.isFinite(v);
const yuvarla = (v, n = 3) => Math.round(v * 10 ** n) / 10 ** n;

// Ölçek: fotoğrafta iki nokta ve aralarındaki gerçek mm → piksel başına mm. Noktalar çakışıksa null.
function mmPx(p1, p2, mm) {
  if (!Array.isArray(p1) || !Array.isArray(p2) || !sayi(mm) || mm <= 0) return null;
  const uzak = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
  return uzak > 0 ? mm / uzak : null;
}

// Dış hattın orijini (piksel): en sol x, en alt (en büyük) y.
function orijinBul(hatPx) {
  if (!Array.isArray(hatPx) || !hatPx.length) return null;
  return [Math.min(...hatPx.map(p => p[0])), Math.max(...hatPx.map(p => p[1]))];
}

// Tek nokta: piksel → mm (y ters). duzeltme { x, y } kumpas ölçek düzeltmesidir (varsayılan 1).
function pikselMm(nokta, { orijin, mmPx: ol, duzeltme = {} }) {
  const dx = sayi(duzeltme.x) ? duzeltme.x : 1, dy = sayi(duzeltme.y) ? duzeltme.y : 1;
  return [yuvarla((nokta[0] - orijin[0]) * ol * dx), yuvarla((orijin[1] - nokta[1]) * ol * dy)];
}

function kumpasDegeri(kumpas, adlar) {
  const k = (Array.isArray(kumpas) ? kumpas : []).find(x => adlar.includes(String(x?.ne || '').trim().toLocaleLowerCase('tr')) && sayi(x.mm) && x.mm > 0);
  return k && sayi(k.mm) && k.mm > 0 ? k.mm : null;
}

// Kumpas düzeltmesi: kart eni/boyu kumpasla girildiyse fotoğraftan hesaplanan ölçünün yerine geçer; eksenlere göre katsayı döner.
// Yalnız biri girildiyse aynı katsayı iki eksene uygulanır. foto { en, boy } fotoğraf ölçüsüdür (mm).
function kumpasDuzeltme(kumpas, foto) {
  const en = kumpasDegeri(kumpas, ['kart eni', 'board width']), boy = kumpasDegeri(kumpas, ['kart boyu', 'board length']);
  const kx = en && foto.en > 0 ? en / foto.en : null, ky = boy && foto.boy > 0 ? boy / foto.boy : null;
  const x = kx ?? ky ?? 1, y = ky ?? kx ?? 1;
  return { x: yuvarla(x, 6), y: yuvarla(y, 6), en: en ?? null, boy: boy ?? null };
}

// Piksel işaretlerinden mm alanlarını yeniden hesaplar (proje değişmez, yenisi döner).
// Beklenen piksel alanları: olcek.referans {p1,p2,mm}, kart.dis_hat_px, noktalar[i].px. Eksikse ilgili mm alanları olduğu gibi kalır.
function hesapla(proje) {
  const p = JSON.parse(JSON.stringify(proje));
  const ref = p.olcek?.referans;
  const ol = ref ? mmPx(ref.p1, ref.p2, ref.mm) : null;
  if (ol) p.olcek.mm_px = yuvarla(ol, 6);
  const hat = p.kart?.dis_hat_px;
  const olcek = ol || (sayi(p.olcek?.mm_px) && p.olcek.mm_px > 0 ? p.olcek.mm_px : null);
  if (!olcek || !Array.isArray(hat) || hat.length < 3) return p;
  const orijin = orijinBul(hat);
  const fotoHat = hat.map(n => pikselMm(n, { orijin, mmPx: olcek }));
  const foto = { en: Math.max(...fotoHat.map(n => n[0])), boy: Math.max(...fotoHat.map(n => n[1])) };
  const duz = kumpasDuzeltme(p.kumpas, foto);
  const girdi = { orijin, mmPx: olcek, duzeltme: duz };
  p.olcek.duzeltme = { x: duz.x, y: duz.y };
  p.kart.dis_hat = hat.map(n => pikselMm(n, girdi));
  p.kart.en = duz.en ?? yuvarla(foto.en, 2);
  p.kart.boy = duz.boy ?? yuvarla(foto.boy, 2);
  for (const n of p.noktalar || []) {
    if (!Array.isArray(n.px)) continue;
    [n.x, n.y] = pikselMm(n.px, girdi);
  }
  return p;
}

module.exports = { mmPx, orijinBul, pikselMm, kumpasDuzeltme, hesapla };
