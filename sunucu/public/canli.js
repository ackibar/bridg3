// Canlı haberlerin telefon içindeki dağıtımı: WebSocket (ayarlar.js canliBaglan) gelen haberi buraya verir,
// ekranlar ve iş bekleyen modüller (terminal.js, dosya-is.js) dinler. Haber biçimi sunucu/src/yayin.js'te:
// { tur: 'degisti', yol, kaynak?, id?, cihaz? }. Eski sunucu kaynak göndermez: o zaman her haber "her şey" sayılır.

const dinleyiciler = new Set();
let acik = false;

export const canliAcik = () => acik;
export function canliDurum(a) { acik = !!a; }

export function olayYay(o) {
  for (const f of [...dinleyiciler]) { try { f(o); } catch {} }
}

// f(o) her haberde çağrılır; dönen işlev dinlemeyi bırakır.
export function olayDinle(f) {
  dinleyiciler.add(f);
  return () => dinleyiciler.delete(f);
}

// Bu iş için (kaynak ve id) haber mi? Kaynağı olmayan (eski sunucu) haber her işi ilgilendirebilir.
export const isHaberi = (o, kaynak, id) => !o?.kaynak || (o.kaynak === kaynak && (!o.id || o.id === id));

// Bir işin değişimini bekler: haber gelince hemen, gelmezse en çok ms sonra döner (yedek yoklama). Bekleme
// dışındayken (istek sürerken) gelen haber de kaybolmaz: sonraki bekle() hemen döner.
// ms: (canlıAçık) => bekleme süresi; canlı bağlıyken yedek, kopukken yoklama aralığı.
export function degisimBekleyici(kaynak, id, ms) {
  let geldi = false, uyandir = null;
  const birak = olayDinle(o => {
    if (!isHaberi(o, kaynak, id)) return;
    geldi = true;
    uyandir?.();
  });
  return {
    bekle() {
      if (geldi) { geldi = false; return Promise.resolve(true); }
      return new Promise(r => {
        const z = setTimeout(() => bitir(false), ms(acik));
        function bitir(h) { clearTimeout(z); uyandir = null; geldi = false; r(h); }
        uyandir = () => bitir(true);
      });
    },
    kapat() { birak(); uyandir?.(); },
  };
}
