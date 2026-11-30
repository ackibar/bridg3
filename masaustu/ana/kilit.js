// Masaüstü kilidi (tek kullanıcı): kilit tek kişilik ve tek PIN.
// Kilit bilerek konunca (menüden "Kilitle", isteğe bağlı boşta kilit ve ekran kilidi / uyku kilidi) kilitlenir; kilit
// yeniden açılışta da sürer (kilit.json kilitli), açılınca kalkar. Varsayılan: açılış, uyku ve uyanmada kilitlemez.
// İsteğe bağlı (varsayılan kapalı): boşta kilit (kilitSure dakika) ve ekran kilidi / uykuda kilit (kilitUyku).
// Doğrulama: Mac'te Touch ID, Windows'ta Windows Hello (biyometri anahtarı Ayarlar → Kilit ve PIN'de; varsayılan açık)
// ya da PIN. Kilitliyken arayüz yalnız kilit ekranını görür (ana.js IPC'yi ve arayüze giden olayları keser).
//
// PIN düz metin saklanmaz: scrypt (N=2^15, r=8, p=1, 16 bayt rastgele tuz, 32 bayt özet) ile userData/kilit.json'a yazılır
// (0600). Karşılaştırma timingSafeEqual ile. Art arda yanlış PIN'de bekleme artar (5 yanlıştan sonra 30 sn, her yanlışta iki katı).
// Eski kurulumdaki kişi başı kayıtlar dosyada kalır, okunmaz; birinci hesabın PIN'i ve anahtarı geçerlidir.
// Electron'a bağlı değildir: biyometri dışarıdan verilir (testte sahte).

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const OZET_BOY = 32;
const PIN_KALIBI = /^\d{4,12}$/;
const K = 'yerel'; // tek kullanıcının anahtarı (kilit.json'daki eski kayıt adı korunur)
const SURELER = [0, 5, 15, 30, 60]; // boşta kilit seçenekleri (dakika; 0 kapalı)
const YANLIS_SINIR = 5, BEKLEME_MS = 30 * 1000;

class KilitHatasi extends Error {
  constructor(kod, ek = {}) { super(kod); this.kod = kod; Object.assign(this, ek); }
}

const pinOzeti = (pin, tuz) => new Promise((coz, red) => crypto.scrypt(String(pin), tuz, OZET_BOY, SCRYPT, (h, o) => (h ? red(h) : coz(o))));

// PIN deposu: { pinler: { yerel: { tuz, ozet } } (base64), biyometri: { yerel: bool } (seçilen; yoksa
// varsayılan açık), kilitli: bool (bilerek konan kilit, yeniden açılışta sürer) }. Dosya bozuksa boş sayılır.
class PinDeposu {
  constructor(yol) { this.yol = yol; }
  oku() {
    try { const d = JSON.parse(fs.readFileSync(this.yol, 'utf8')); return d && typeof d.pinler === 'object' && d.pinler ? d : { pinler: {} }; } catch { return { pinler: {} }; }
  }
  yaz(d) {
    fs.mkdirSync(path.dirname(this.yol), { recursive: true });
    const g = `${this.yol}.${process.pid}.tmp`;
    fs.writeFileSync(g, JSON.stringify(d), { mode: 0o600 });
    fs.renameSync(g, this.yol);
  }
  var(k) { return Object.hasOwn(this.oku().pinler, k); }
  async belirle(k, pin) {
    if (!PIN_KALIBI.test(String(pin))) throw new KilitHatasi('pin_bicim');
    const tuz = crypto.randomBytes(16);
    const d = this.oku();
    d.pinler[k] = { tuz: tuz.toString('base64'), ozet: (await pinOzeti(pin, tuz)).toString('base64') };
    this.yaz(d);
  }
  async dogru(k, pin) {
    const p = this.oku().pinler[k];
    if (!p || !PIN_KALIBI.test(String(pin))) return false;
    const beklenen = Buffer.from(p.ozet, 'base64');
    const o = await pinOzeti(pin, Buffer.from(p.tuz, 'base64'));
    return o.length === beklenen.length && crypto.timingSafeEqual(o, beklenen);
  }
  sil(k) { const d = this.oku(); delete d.pinler[k]; this.yaz(d); }
  biyometriSecimi(k) { const b = this.oku().biyometri; return b && typeof b[k] === 'boolean' ? b[k] : undefined; }
  biyometriYaz(k, acik) { const d = this.oku(); d.biyometri = { ...(d.biyometri || {}), [k]: !!acik }; this.yaz(d); }
  kilitliMi() { return this.oku().kilitli === true; }
  kilitliYaz(v) { const d = this.oku(); if (!!d.kilitli === !!v) return; d.kilitli = !!v; this.yaz(d); }
}

class Kilit {
  // depo: PinDeposu. biyometri: { tur: 'touchid' | 'hello' | null, dogrula(neden) } (geçmezse hata). simdi(): zaman.
  // degisti(): kilit durumu değişince (ana.js).
  constructor({ depo, biyometri = { tur: null }, simdi = Date.now, degisti = () => {} }) {
    Object.assign(this, { depo, biyometri, simdi, degisti });
    this._kilitli = false;
    this.yanlis = { n: 0, bekle: 0 };
  }

  kilitli() { return this._kilitli; }

  // Biyometri anahtarı: seçilmemişse açık.
  biyometriAcik() { return this.depo.biyometriSecimi(K) ?? true; }
  // Kendini açabileceği yol var mı (biyometrisi açık ya da PIN'i var).
  acmaYolu() { return (!!this.biyometri.tur && this.biyometriAcik()) || this.depo.var(K); }

  // Açılışta: yalnız bilerek konan kilit sürdüyse kilitli.
  async basla() {
    if (this.depo.kilitliMi()) this.kilitle();
    return this.durum();
  }

  kilitle() {
    const once = this._kilitli;
    this._kilitli = true;
    this.depo.kilitliYaz(true);
    if (!once) this.degisti(true);
  }

  // İsteğe bağlı kilit (boşta, ekran kilidi, uyku): açacak yol yoksa kilitlenmez (kendini dışarıda bırakmasın).
  bostaKilitle() {
    if (this._kilitli || !this.acmaYolu()) return false;
    this.kilitle();
    return true;
  }

  async durum() {
    const bio = !!this.biyometri.tur && this.biyometriAcik();
    const pin = this.depo.var(K);
    return {
      kilitli: this._kilitli, biyometri: this.biyometri.tur || null,
      // bio: Touch ID / Hello kabul edilir mi; biyometriSecimi: anahtarın değeri (bilgisayarda biyometri yoksa da).
      pin, bio, biyometriSecimi: this.biyometriAcik(),
      // Kilit ekranında PIN oluşturulabilir mi: hiç PIN yok ve biyometriyle de açılamıyor (ilk kurulum).
      pinOlustur: !bio && !pin,
    };
  }

  beklemeDenetle() {
    const y = this.yanlis;
    if (y.bekle && y.bekle > this.simdi()) throw new KilitHatasi('pin_bekle', { saniye: Math.ceil((y.bekle - this.simdi()) / 1000) });
  }
  yanlisSay() {
    const y = this.yanlis;
    y.n += 1;
    if (y.n >= YANLIS_SINIR) y.bekle = this.simdi() + BEKLEME_MS * 2 ** (y.n - YANLIS_SINIR);
  }

  // Doğrular ve kilidi açar. o: { pin } (verilmezse biyometri), { yeniPin } (kilit ekranında ilk PIN).
  async ac({ pin, yeniPin, neden = '' } = {}) {
    const d = await this.durum();
    if (yeniPin !== undefined) {
      if (!d.pinOlustur) throw new KilitHatasi('pin_yetki');
      await this.depo.belirle(K, yeniPin);
    } else if (pin !== undefined) {
      this.beklemeDenetle();
      if (!(await this.depo.dogru(K, pin))) { this.yanlisSay(); throw new KilitHatasi('pin_yanlis'); }
    } else {
      if (!this.biyometri.tur) throw new KilitHatasi(d.pin ? 'pin_gerek' : 'yontem_yok');
      // Anahtar kapalıyken Touch ID / Hello sorulmaz bile (bilgisayara kayıtlı her parmak geçerdi).
      if (!d.bio) throw new KilitHatasi('biyometri_kapali');
      await this.biyometri.dogrula(neden);
    }
    this.yanlis = { n: 0, bekle: 0 };
    const once = this._kilitli;
    this._kilitli = false;
    this.depo.kilitliYaz(false);
    if (once) this.degisti(false);
    return this.durum();
  }

  // Ayarlar: PIN belirle / değiştir. PIN varsa eskisi doğrulanır. yeni null ise PIN kaldırılır (biyometriyle de açılamıyorsa
  // kaldırılamaz: bir daha girilemezdi).
  async pinDegistir({ eski, yeni }) {
    if (this._kilitli) throw new KilitHatasi('pin_yetki');
    if (this.depo.var(K)) {
      this.beklemeDenetle();
      if (!(await this.depo.dogru(K, eski))) { this.yanlisSay(); throw new KilitHatasi('pin_yanlis'); }
      this.yanlis = { n: 0, bekle: 0 };
    }
    if (yeni === null) {
      if (!(this.biyometri.tur && this.biyometriAcik())) throw new KilitHatasi('pin_kaldirilamaz');
      this.depo.sil(K);
    } else await this.depo.belirle(K, yeni);
    return this.durum();
  }

  // Ayarlar: "Touch ID / Hello ile aç" anahtarı. Kapatmak için PIN gerekir (yoksa giremez).
  async biyometriAyarla(acik) {
    if (this._kilitli) throw new KilitHatasi('pin_yetki');
    if (!acik && !this.depo.var(K)) throw new KilitHatasi('biyometri_pin_gerek');
    this.depo.biyometriYaz(K, !!acik);
    return this.durum();
  }
}

// Boşta kalma izleyicisi: dakikada iki kez sistemin boşta süresine bakar (powerMonitor.getSystemIdleTime, saniye).
// sure(): dakika (0 kapalı, varsayılan). uyku(): ekran kilitlenince ya da uyku olunca kilitle (varsayılan kapalı); süreden
// bağımsızdır. İkisi de kapalıyken hiçbir sistem olayı kilitlemez.
function bostaIzle({ powerMonitor, sure, uyku = () => false, kilitle, aralik = 30 * 1000 }) {
  const dene = () => { const dk = Number(sure()) || 0; if (dk > 0 && powerMonitor.getSystemIdleTime() >= dk * 60) kilitle(); };
  const z = setInterval(dene, aralik);
  z.unref?.();
  const olay = () => { if (uyku() === true) kilitle(); };
  powerMonitor.on('lock-screen', olay);
  powerMonitor.on('suspend', olay);
  return () => { clearInterval(z); powerMonitor.removeListener('lock-screen', olay); powerMonitor.removeListener('suspend', olay); };
}

module.exports = { Kilit, KilitHatasi, PinDeposu, bostaIzle, PIN_KALIBI, SURELER, YANLIS_SINIR, SCRYPT };
