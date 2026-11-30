// VS Code'da yürütülen görevlerin nabzı: bu pencerenin başlattığı ve hâlâ "basladi" olan görev için
// sunucuya 5 dakikada bir /gorev/:id/nabiz gider (sunucu 15 dk sessiz görevi takılı sayar, bkz. sunucu/src/takili.js).
// VS Code'daki görevin adımları buradan görünmez: yalnız bu canlılık nabzı gider. Adımı bilinen görevde (servisin
// arka plan oturumu) adimNabzi kullanılır: adım değişince en sık 10 sn'de bir, 5 dk yalnız yedek.
// Görev oturumu Claude Code sekmesinde, yani bu pencerede yaşar: pencere kapanınca (deactivate) nabız da durur.
// Görev bitti/reddedildi/iptal olunca ya da sunucuda yoksa nabız kendiliğinden kesilir.

const NABIZ_MS = 5 * 60 * 1000;
const ADIM_MS = 10 * 1000; // ilerleme (adım) değişince nabız en sık bu aralıkla
const AZAMI_MS = 24 * 60 * 60 * 1000; // unutulmuş görev sonsuza dek "canlı" görünmesin

// istemci: () => Istemci (gorev, gorevNabiz). zamanla/temizle: deneme için değiştirilebilir.
class GorevNabzi {
  constructor(istemci, { aralik = NABIZ_MS, azami = AZAMI_MS, zamanla = setInterval, temizle = clearInterval, simdi = Date.now } = {}) {
    Object.assign(this, { istemci, aralik, azami, zamanla, temizle, simdi });
    this.izlenen = new Map(); // id -> { zaman, baslangic }
  }

  basla(id) {
    if (this.izlenen.has(id)) return;
    const zaman = this.zamanla(() => { this.tik(id); }, this.aralik);
    zaman?.unref?.();
    this.izlenen.set(id, { zaman, baslangic: this.simdi() });
  }

  dur(id) {
    const k = this.izlenen.get(id);
    if (!k) return;
    this.temizle(k.zaman);
    this.izlenen.delete(id);
  }

  // Yoklamada görülen durum: "basladi" dışına çıkan izlenen görevin nabzı durur.
  durumGordu(g) {
    if (g && this.izlenen.has(g.id) && g.durum !== 'basladi') this.dur(g.id);
  }

  async tik(id) {
    const k = this.izlenen.get(id);
    if (!k) return;
    if (this.simdi() - k.baslangic > this.azami) return this.dur(id);
    const ist = this.istemci();
    if (!ist) return;
    try {
      const g = await ist.gorev(id);
      if (g.durum !== 'basladi') return this.dur(id);
      await ist.gorevNabiz(id);
    } catch (e) {
      if (/^(403|404) /.test(e.message)) this.dur(id); // görev silinmiş ya da artık bizim değil
    }
  }

  hepsiniDurdur() { for (const id of [...this.izlenen.keys()]) this.dur(id); }
}

// İlerleme nabzı (servis.js görev oturumu): adım değişince gider, en sık enSik'te bir (arada gelen adımlar
// birleşir, son hali gider); hiç değişmezse yedek aralıkta bir yine gider (sunucu takılı saymasın).
// gonder(ilerleme): nabzı yollar. adim(ilerleme): yeni ilerleme metni. dur(): zamanlayıcılar silinir.
function adimNabzi(gonder, { enSik = ADIM_MS, yedek = NABIZ_MS, zamanla = setTimeout, temizle = clearTimeout, simdi = Date.now } = {}) {
  let son = -Infinity, guncel = null, giden, bekleyen = null, yedekZ = null, bitti = false;
  const kur = (f, ms) => { const z = zamanla(f, ms); z?.unref?.(); return z; };
  const yedekKur = () => { if (yedekZ != null) temizle(yedekZ); yedekZ = kur(yolla, yedek); };
  function yolla() {
    if (bitti) return;
    if (bekleyen != null) { temizle(bekleyen); bekleyen = null; }
    son = simdi(); giden = guncel;
    yedekKur();
    try { Promise.resolve(gonder(guncel)).catch(() => {}); } catch {}
  }
  yedekKur();
  return {
    adim(ilerleme) {
      if (bitti || ilerleme === guncel && (bekleyen != null || ilerleme === giden)) return;
      guncel = ilerleme;
      if (bekleyen != null) return; // en sık sınırı: zamanı gelince son hali gider
      const kalan = son + enSik - simdi();
      if (kalan <= 0) yolla(); else bekleyen = kur(yolla, kalan);
    },
    dur() {
      bitti = true;
      if (bekleyen != null) temizle(bekleyen);
      if (yedekZ != null) temizle(yedekZ);
      bekleyen = yedekZ = null;
    },
  };
}

module.exports = { GorevNabzi, NABIZ_MS, ADIM_MS, adimNabzi };
