// Hapın saf kuralları (Electron'a bağlı değil): sürükleme eşiği, ekran içine alma, kenara yapışma, panelin hapın yanında açılması.
// Konum KonumDeposu'nda (katman-kip.js) 'hap:<ekran>' anahtarıyla, panelin konumuyla aynı dosyada durur.

const ESIK = 5; // px: imleç bu kadar oynamadıysa basış tıklamadır, oynadıysa sürüklemedir
const YAPIS = 28; // px: hapın penceresi ekran kenarına bu kadar yakın bırakılırsa kenara yapışır
const PANEL_ARA = 8;
const KENARLAR = ['sol', 'sag', 'ust', 'alt'];

const sinirla = (v, en, cok) => Math.min(Math.max(v, en), Math.max(en, cok));
const anahtar = ekran => `hap:${ekran}`;

// Basış noktasından (bas) şimdiki imleç noktasına (simdi) taşıma eşiği aşıldı mı.
function suruklemeMi(bas, simdi, esik = ESIK) {
  return Math.hypot(simdi.x - bas.x, simdi.y - bas.y) > esik;
}

// Hapı alanın içine alır; boyu sabit kalır.
function hapIceriAl(b, alan) {
  return {
    x: Math.round(sinirla(b.x, alan.x, alan.x + alan.width - b.width)),
    y: Math.round(sinirla(b.y, alan.y, alan.y + alan.height - b.height)),
    width: b.width, height: b.height,
  };
}

// Kenara yapışma: en yakın kenar eşik içindeyse hap o kenara oturur. Dönen: { x, y, width, height, kenar } (kenar: 'sol'|'sag'|'ust'|'alt'|null).
function kenaraYapis(b, alan, esik = YAPIS) {
  const i = hapIceriAl(b, alan);
  const uzak = { sol: i.x - alan.x, sag: alan.x + alan.width - i.width - i.x, ust: i.y - alan.y, alt: alan.y + alan.height - i.height - i.y };
  const kenar = KENARLAR.filter(k => uzak[k] <= esik).sort((a, c) => uzak[a] - uzak[c])[0] || null;
  if (!kenar) return { ...i, kenar: null };
  if (kenar === 'sol') i.x = alan.x; else if (kenar === 'sag') i.x = alan.x + alan.width - i.width;
  else if (kenar === 'ust') i.y = alan.y; else i.y = alan.y + alan.height - i.height;
  return { ...i, kenar };
}

// Kayıtlı hap konumu (ekran değişmişse içeri alınır, yapışık kenar yeni alana göre yeniden oturur); yoksa varsayılan verilir.
function kayitliHap(kayit, alan, boy) {
  if (!kayit || !Number.isFinite(kayit.x) || !Number.isFinite(kayit.y)) return null;
  const k = KENARLAR.includes(kayit.kenar) ? kayit.kenar : null;
  const i = hapIceriAl({ x: kayit.x, y: kayit.y, width: boy.genislik, height: boy.yukseklik }, alan);
  if (k === 'sol') i.x = alan.x; else if (k === 'sag') i.x = alan.x + alan.width - i.width;
  else if (k === 'ust') i.y = alan.y; else if (k === 'alt') i.y = alan.y + alan.height - i.height;
  return { ...i, kenar: k };
}

// Hapın ekranın hangi yarısında olduğu.
const hapYari = (hap, alan) => ({ solda: hap.x + hap.width / 2 < alan.x + alan.width / 2, ustte: hap.y + hap.height / 2 < alan.y + alan.height / 2 });

// Panel hapın bulunduğu yarıda açılır: hap sol yarıdaysa panelin solu hapın soluna, sağ yarıdaysa sağı sağına hizalanır;
// hap üst yarıdaysa panel hapın altına, alt yarıdaysa üstüne gelir. Boy ekrana sığmazsa alan içine alınır.
function panelHapYaninda(hap, alan, boy) {
  const { solda, ustte } = hapYari(hap, alan);
  const width = Math.min(boy.width, alan.width), height = Math.min(boy.height, alan.height);
  const x = solda ? hap.x : hap.x + hap.width - width;
  const y = ustte ? hap.y + hap.height + PANEL_ARA : hap.y - PANEL_ARA - height;
  return { x: Math.round(sinirla(x, alan.x, alan.x + alan.width - width)), y: Math.round(sinirla(y, alan.y, alan.y + alan.height - height)), width, height };
}

module.exports = { ESIK, YAPIS, KENARLAR, anahtar, suruklemeMi, hapIceriAl, kenaraYapis, kayitliHap, hapYari, panelHapYaninda };
