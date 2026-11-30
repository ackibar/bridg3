// Canlı bağlantı (masaüstü): sunucunun /canli WebSocket yayınına ana süreçten bağlanır; gelen her haber arayüze tek
// IPC kanalından ('canli-olay') gider. Bağlantının durumu da aynı kanaldan { tur: 'baglanti', acik, terminal } olarak.
// Haber biçimi sunucu/src/yayin.js'te: { tur: 'degisti', yol, kaynak?, id?, cihaz?, kim? }.
//
// Kimlik, servis ve telefonla aynı yoldan: alt protokol "kopru, <anahtar>", kapı anahtarı başlıkta (cf_erisim; servis.js
// canliBaglan gibi). Anahtar iki türlü olur:
//   - masaüstünün uzak terminal kaydı varsa (etkin kullanıcının, bu sunucuda) onun belirteci: bağlantı "telefon:<id>"
//     etiketi alır; genel haberlerin yanında uzak terminal çıktısının hedefli haberi de gelir (terminal: true).
//   - yoksa makine anahtarı ("makine:<cihaz>"): yalnız genel haberler.
// Belirteçle açılamayan bağlantıdan sonra (iptal edilmiş kayıt) bir süre makine anahtarı kullanılır.
// Kullanıcı geçişinde (ana.js kullanici-gec) yenidenKur: bağlantı yeni kullanıcının belirteciyle baştan kurulur. Kayıt
// sonradan yapılır ya da silinirse nabızda fark edilir, bağlantı yenilenir.
// Kopunca yeniden bağlanma 1 sn'den başlar, ikiye katlanır, en çok 4 sn.

const ILK_BEKLEME = 1000, AZAMI_BEKLEME = 4000;
const NABIZ_MS = 25000;
const BELIRTEC_CEZA_MS = 5 * 60 * 1000;

// n. başarısız denemeden sonraki bekleme (n = 0: ilk kopuş).
const bekleme = n => Math.min(ILK_BEKLEME * 2 ** Math.max(0, n), AZAMI_BEKLEME);

const wsAdresi = sunucu => String(sunucu).replace(/^http/, 'ws').replace(/\/+$/, '') + '/canli';

class CanliBaglanti {
  // ayarOku(): köprü ayarı ({ sunucu, anahtar, cf_erisim }); belirtec(): etkin kullanıcının uzak terminal belirteci ya da
  // null; erisimBasliklari(ayar): kapı başlıkları; olay(o): haber ve durum buraya. WebSocket, zamanla, simdi: testte sahte.
  constructor({ ayarOku, belirtec = () => null, erisimBasliklari = () => ({}), olay = () => {}, WebSocket = globalThis.WebSocket,
    zamanla = setTimeout, iptal = clearTimeout, aralik = setInterval, aralikIptal = clearInterval, simdi = () => Date.now() }) {
    Object.assign(this, { ayarOku, belirtec, erisimBasliklari, olay, WS: WebSocket, zamanla, iptal, aralik, aralikIptal, simdi });
    this.ws = null;
    this.acik = false;
    this.deneme = 0;
    this.kapali = false;
    this.zaman = null;
    this.nabiz = null;
    this.kimlik = null; // { anahtar, terminal }: açık (ya da açılmakta olan) bağlantınınki
    this.cezali = null; // { anahtar, bitis }: açılamayan belirteç
  }

  // Bağlanılacak anahtar: belirteç (cezalı değilse) ya da makine anahtarı. Kurulum yoksa null.
  kimlikSec() {
    const a = this.ayarOku() || {};
    if (!a.sunucu) return null;
    let b = null;
    try { b = this.belirtec(a) || null; } catch {}
    if (b && this.cezali?.anahtar === b && this.simdi() < this.cezali.bitis) b = null;
    if (b) return { sunucu: a.sunucu, anahtar: b, terminal: true, ayar: a };
    return a.anahtar ? { sunucu: a.sunucu, anahtar: a.anahtar, terminal: false, ayar: a } : null;
  }

  baslat() { this.kapali = false; this._ac(); return this; }

  _ac() {
    this.iptal(this.zaman); this.zaman = null;
    if (this.kapali) return;
    const k = this.kimlikSec();
    if (!k || !this.WS) return this._sonra();
    let ws;
    try {
      ws = new this.WS(wsAdresi(k.sunucu), { protocols: ['kopru', k.anahtar], headers: this.erisimBasliklari(k.ayar) });
    } catch { return this._sonra(); }
    this.ws = ws;
    this.kimlik = { anahtar: k.anahtar, terminal: k.terminal };
    let acildi = false;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      acildi = true;
      this.deneme = 0;
      this.acik = true;
      if (k.terminal) this.cezali = null;
      this._durum();
      this.aralikIptal(this.nabiz);
      this.nabiz = this.aralik(() => this._nabiz(), NABIZ_MS);
    };
    ws.onmessage = e => {
      if (this.ws !== ws || e.data === 'pong') return;
      let o;
      try { o = JSON.parse(String(e.data)); } catch { return; }
      if (o && typeof o === 'object') this.olay(o);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.aralikIptal(this.nabiz); this.nabiz = null;
      if (!acildi && k.terminal) this.cezali = { anahtar: k.anahtar, bitis: this.simdi() + BELIRTEC_CEZA_MS };
      if (this.acik) { this.acik = false; this._durum(); }
      this._sonra();
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }

  _sonra() {
    if (this.kapali) return;
    this.iptal(this.zaman);
    this.zaman = this.zamanla(() => this._ac(), bekleme(this.deneme++));
  }

  // Nabız: ölü bağlantı fark edilsin (sunucu 'pong' döner); anahtar değiştiyse (kayıt yapıldı/silindi) yeniden kurulur.
  _nabiz() {
    const k = this.kimlikSec();
    if (k && this.kimlik && k.anahtar !== this.kimlik.anahtar) return this.yenidenKur();
    try { this.ws?.send('ping'); } catch {}
  }

  _durum() { this.olay({ tur: 'baglanti', acik: this.acik, terminal: this.acik && !!this.kimlik?.terminal }); }

  durum() { return { acik: this.acik, terminal: this.acik && !!this.kimlik?.terminal }; }

  // Kullanıcı geçişi ya da anahtar değişimi: eski bağlantı bırakılır, hemen yenisi açılır.
  yenidenKur() {
    const eski = this.ws;
    this.ws = null;
    this.aralikIptal(this.nabiz); this.nabiz = null;
    try { eski?.close(); } catch {}
    if (this.acik) { this.acik = false; this._durum(); }
    this.deneme = 0;
    this.kapali = false;
    this._ac();
  }

  kapat() {
    this.kapali = true;
    this.iptal(this.zaman); this.zaman = null;
    this.aralikIptal(this.nabiz); this.nabiz = null;
    const eski = this.ws;
    this.ws = null;
    try { eski?.close(); } catch {}
    this.acik = false;
  }
}

// Ana süreçte bağlama (ana.js tek satır): köprü ayarı veri.js'ten, belirteç uzak terminalden (kaydı bu sunucudaysa).
// gonder(kanal, ...a): pencereye (ana.js gonderArayuze). Döner: CanliBaglanti (kullanici-gec yenidenKur çağırır).
function ipcBagla({ ipcMain, veri, uzakTerminal = () => null, gonder }) {
  const { erisimBasliklari } = require(require('path').join(veri.DEPO, 'mcp', 'istemci.js'));
  const ayni = (a, b) => String(a || '').replace(/\/+$/, '') === String(b || '').replace(/\/+$/, '');
  const c = new CanliBaglanti({
    ayarOku: () => { try { return veri.ayarOku(); } catch { return {}; } },
    belirtec: a => {
      const ut = uzakTerminal();
      const r = ut?.kayit?.();
      return r && ayni(r.sunucu, a.sunucu) ? ut._belirtec() : null;
    },
    erisimBasliklari,
    olay: o => gonder('canli-olay', o),
  });
  ipcMain.handle('canli-durum', () => c.durum());
  return c.baslat();
}

module.exports = { CanliBaglanti, ipcBagla, bekleme, wsAdresi, ILK_BEKLEME, AZAMI_BEKLEME, NABIZ_MS };
