// Uzak cihaz terminali (köprü üzerinden). Telefondaki terminalle aynı sunucu akışı: imzalı niyet → /t/terminal
// (sunucu/src/terminal.js, terminal_isler) → hedef makinenin servisi doğrulayıp çalıştırır (yerel/terminal.js)
// → çıktı parça parça sunucuya, buradan yoklanır. Durdurma /t/terminal/:id/durdur.
//
// Kayıt: masaüstü sunucuya telefon gibi eşleşir (tur 'masaustu'): eşleştirme kodu makine anahtarıyla alınır (masaüstü
// kodu ayrıdır, bekleyen telefon kodunu silmez), /t/eslestir'e Windows Hello'nun açık anahtarıyla gidilir. Kayıtlı bir
// telefon varsa telefondan onaylanır; Mac'te "kopru telefon-guven" güvenlik kodunu sorar ve anahtarı guvenilen.json'a
// kullanıcısıyla yazar. Belirteç DPAPI ile şifreli durur (Electron safeStorage) ve yalnız terminal uçlarına girer.
//
// Kayıt, Hello anahtarı, belirteç ve geçmiş masaüstündeki etkin kullanıcınındır (hello.js terminalAnahtari).
// Niyet v2'dir (kullanici: etkin kullanıcı; Mac güven kaydıyla, sunucu kayıt satırıyla karşılaştırır).
// Kullanıcı geçişi açık oturumu kilitler.
//
// İmza: Hello anahtarı (RSA, TPM) komutları tek tek imzalamaz. "Kilidi aç" Hello'yu bir kez sorar ve bellekte
// üretilen oturum anahtarını (ECDSA P-256) 10 dakikalığına imzalar; komut niyetleri bu anahtarla imzalanır,
// oturum belgesi niyetin içinde gider (yerel/imza.js helloOturumu). Telefondaki parmak izi kilidiyle aynı:
// 10 dakika sonra, ekran kilitlenince, bilgisayar uyuyunca ya da kullanıcı değişince yeniden sorulur. Hello yoksa
// uzak sekme açılmaz. Sınır: makine komutu imzalayan kaynağa sayar (bu kaydın kimliği; saatte 200, denetim.terminalSinirDenetle).

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { oturumBelgesi } = require('./hello');
const { t, sunucuHatasi } = require('./dil');

const KILIT_MS = 10 * 60 * 1000;
const SURE_ALT = 5 * 1000, SURE_UST = 60 * 60 * 1000, VARSAYILAN_SURE = 10 * 60 * 1000;
const AZAMI_KOMUT = 20000;
const GECMIS_SAYI = 50;
const ID = /^[0-9a-f]{16,32}$/;
const VARSAYILAN_KULLANICI = 'yerel';
const KULLANICI_KIMLIGI = /^[a-z][a-z0-9-]{1,31}$/;

const b64url = b => Buffer.from(b).toString('base64url');
// Kullanıcının dosyası: Birinci hesabınki eski adı korur (uzak-terminal.json), öbürleri uzak-terminal-<id>.json.
const kullaniciDosyasi = (dosya, k) => (k === VARSAYILAN_KULLANICI ? dosya : dosya.replace(/(\.json)?$/, `-${k}$1`));

class UzakTerminal {
  // dosya: kayıt (userData/uzak-terminal.json). hello: Hello terminal anahtarı ({ destek, olustur, imzala }) ya da
  // kullanıcıya göre onu veren işlev (k => hello.js terminalAnahtari({ kullanici: k })). ag: { sunucu(), makine(y, yol, g),
  // telefon(y, yol, g, belirtec) → { kod, veri } }. sifre: { sifrele(metin) → b64, coz(b64) → metin } (safeStorage).
  // imza: yerel/imza.js (kanonik, guvenlikKodu). kullanici(): masaüstündeki etkin kullanıcı (yoksa birinci hesap).
  constructor({ dosya, gecmisDosyasi, hello, ag, sifre, imza, simdi = () => Date.now(), kullanici = () => VARSAYILAN_KULLANICI }) {
    Object.assign(this, { dosya, gecmisDosyasi, hello, ag, sifre, imza, simdi, etkinKullanici: kullanici });
    this.oturum = null; // { kullanici, ozel, belge: { v, acik, bas, bitis, imza } }
    this._destek = new Map(); // kullanıcı → Hello durumu
  }

  kullanici() {
    const k = this.etkinKullanici() || VARSAYILAN_KULLANICI;
    if (!KULLANICI_KIMLIGI.test(String(k))) throw new Error(t('masaustu.terminal.kullanici_gecersiz', { k }));
    return k;
  }
  _hello(k = this.kullanici()) { return typeof this.hello === 'function' ? this.hello(k) : this.hello; }
  _dosya(k = this.kullanici()) { return kullaniciDosyasi(this.dosya, k); }

  kayit(k = this.kullanici()) {
    try {
      const r = JSON.parse(fs.readFileSync(this._dosya(k), 'utf8'));
      return (r.kullanici || VARSAYILAN_KULLANICI) === k ? r : null;
    } catch { return null; }
  }
  _kayitYaz(r) {
    const dosya = this._dosya(r.kullanici);
    fs.mkdirSync(path.dirname(dosya), { recursive: true });
    const g = `${dosya}.tmp`;
    fs.writeFileSync(g, JSON.stringify(r, null, 2), { mode: 0o600 });
    fs.renameSync(g, dosya);
  }
  _belirtec() { const k = this.kayit(); return k ? this.sifre.coz(k.belirtec) : null; }

  // Hello denetimi soru sormaz; süreç boyunca kullanıcı başına bir kez yapılır (yeniden denemek için yenile).
  async helloDurumu(yenile = false) {
    const k = this.kullanici();
    if (!this._destek) this._destek = new Map();
    if (!this._destek.has(k) || yenile) this._destek.set(k, this._hello(k).destek().catch(e => ({ durum: 'hata', hata: e.message })));
    return this._destek.get(k);
  }

  // Oturum yalnız açan kullanıcı için geçerlidir: kullanıcı değiştiyse kilitli sayılır.
  kalan() {
    if (!this.oturum) return 0;
    if (this.oturum.kullanici !== this.kullanici()) { this.kilitle(); return 0; }
    return Math.max(0, this.oturum.belge.bitis - this.simdi());
  }
  kilitle() { this.oturum = null; }

  // Arayüzün gördüğü durum. onay: 'yok' (kayıtsız) | 'bekliyor' (telefondan onay) | 'onayli' | 'bilinmiyor' (ağ yok).
  async durum({ sunucuyaSor = true } = {}) {
    const h = await this.helloDurumu();
    const r = this.kayit();
    const d = { kullanici: this.kullanici(), hello: h.durum === 'var' || h.durum === 'destek', helloHata: h.durum === 'yok' ? 'yok' : h.hata || null, kayitli: !!r, onay: 'yok', kalan: this.kalan() };
    if (!r) return d;
    Object.assign(d, { id: r.id, ad: r.ad, onay: 'bilinmiyor' });
    // Kayıt elle bozulmuşsa (acik yok) güvenlik kodu üretilemez; durum ekranı hata göstermeli, çökmemeli.
    if (typeof r.acik === 'string' && r.acik) d.kod = this.imza.guvenlikKodu(r.acik);
    else d.hata = t('masaustu.terminal.anahtar_degisti');
    // Hello anahtarı silindiyse ya da değiştiyse kayıt geçersizdir (yeniden kayıt gerekir).
    if (h.durum === 'destek' || (h.durum === 'var' && h.acik && h.acik !== r.acik)) d.anahtarDegisti = true;
    if (!sunucuyaSor) return d;
    try {
      const y = await this.ag.telefon('GET', '/ben', null, this._belirtec());
      if (y.kod === 200) d.onay = 'onayli';
      else if (y.kod === 403 && y.veri?.onayBekliyor) d.onay = 'bekliyor';
      else if (y.kod === 401) { d.onay = 'iptal'; d.hata = t('masaustu.terminal.iptal_edilmis'); }
      else d.hata = sunucuHatasi(y.veri, y.kod);
    } catch (e) { d.hata = e.message; }
    return d;
  }

  // Bir kez (kullanıcı başına): Hello anahtarı (Hello sorar), makine anahtarıyla masaüstü eşleştirme kodu (kullanıcı için),
  // /t/eslestir. O kullanıcının eski kaydı silinir; öbür kullanıcınınkine dokunulmaz.
  async kaydol({ ad, cihaz }) {
    const k = this.kullanici();
    const h = await this.helloDurumu(true);
    if (h.durum !== 'var' && h.durum !== 'destek') throw new Error(h.hata || t('masaustu.terminal.hello_yok_bilgisayar'));
    if (!this.sifre.var()) throw new Error(t('masaustu.terminal.dpapi_yok'));
    const acik = await this._hello(k).olustur();
    this._destek.set(k, Promise.resolve({ durum: 'var', acik }));
    const { kod } = await this.ag.makine('POST', '/eslestir', { cihaz, kullanici: k, tur: 'masaustu' });
    const r = await this.ag.telefon('POST', '/eslestir', { kod, ad, tur: 'masaustu', imza_acik: acik }, null);
    if (r.kod !== 200) throw new Error(r.veri?.hata ? sunucuHatasi(r.veri, r.kod) : t('masaustu.terminal.eslestirme_basarisiz', { kod: r.kod }));
    if (r.veri.kullanici?.id && r.veri.kullanici.id !== k) throw new Error(t('masaustu.terminal.baska_kullanici'));
    this.kilitle();
    this._kayitYaz({ sunucu: this.ag.sunucu(), kullanici: k, id: r.veri.id, ad: r.veri.ad, acik, belirtec: this.sifre.sifrele(r.veri.token), olusma: this.simdi() });
    return { id: r.veri.id, ad: r.veri.ad, kullanici: k, kod: this.imza.guvenlikKodu(acik), onayBekliyor: !!r.veri.onayBekliyor };
  }

  // Hello'yu sorar (etkin kullanıcının anahtarı), 10 dakikalık oturum anahtarını imzalatır.
  async kilidiAc() {
    const k = this.kullanici();
    const r = this.kayit(k);
    if (!r) throw new Error(t('masaustu.terminal.kayitli_degil'));
    const h = await this.helloDurumu();
    if (h.durum !== 'var' && h.durum !== 'destek') throw new Error(h.hata || t('masaustu.terminal.hello_yok_kisa'));
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const bas = this.simdi(), bitis = bas + KILIT_MS;
    const acik = b64url(publicKey.export({ format: 'der', type: 'spki' }));
    const s = await this._hello(k).imzala(oturumBelgesi({ telefon: r.id, acik, bas, bitis }, this.imza.kanonik));
    if (s.acik && s.acik !== r.acik) throw new Error(t('masaustu.terminal.anahtar_farkli'));
    // Hello beklenirken kullanıcı değiştiyse oturum açılmaz.
    if (this.kullanici() !== k) throw Object.assign(new Error(t('masaustu.terminal.kullanici_degisti')), { kilitli: true });
    this.oturum = { kullanici: k, ozel: privateKey, belge: { v: 1, acik, bas, bitis, imza: s.imza } };
    return { kalan: this.kalan() };
  }

  // Niyet v2: telefonunkiyle aynı alanlar + kullanici (etkin kullanıcı) + oturum belgesi. Kilitliyse hata (arayüz Hello'yu sorar).
  niyetImzala(alanlar) {
    const k = this.kullanici();
    const r = this.kayit(k);
    if (!r) throw new Error(t('masaustu.terminal.kayitli_degil'));
    if (!this.kalan()) { this.kilitle(); throw Object.assign(new Error(t('masaustu.terminal.kilitli_hello')), { kilitli: true }); }
    // Çağıranın alanları önce yayılır: çekirdek alanlar (v/id/telefon/kullanici/zaman/oturum) her zaman buradan gelir.
    const niyet = { ...alanlar, v: 2, id: crypto.randomBytes(8).toString('hex'), telefon: r.id, kullanici: k, zaman: this.simdi(), oturum: this.oturum.belge };
    const imza = crypto.sign('sha256', Buffer.from(`kopru-niyet-v1\n${this.imza.kanonik(niyet)}`), { key: this.oturum.ozel, dsaEncoding: 'ieee-p1363' });
    return { niyet, imza: b64url(imza) };
  }

  async calistir({ cihaz, komut, cwd = '', sure = VARSAYILAN_SURE }) {
    const metin = String(komut || '').trim();
    if (!metin || metin.length > AZAMI_KOMUT) throw new Error(t('masaustu.terminal.komut_bos_uzun'));
    if (!/^[\p{L}\p{N} ._-]{1,40}$/u.test(String(cihaz || ''))) throw new Error(t('masaustu.terminal.hedef_gecersiz'));
    const ms = Number(sure);
    if (!Number.isInteger(ms) || ms < SURE_ALT || ms > SURE_UST) throw new Error(t('masaustu.terminal.sure_gecersiz'));
    const alanlar = { tur: 'terminal', cihaz, komut: metin, cwd: String(cwd || '').trim(), sure: ms };
    const imzali = this.niyetImzala(alanlar);
    const r = await this.ag.telefon('POST', '/terminal', { imzali }, this._belirtec());
    if (r.kod !== 200) throw new Error(sunucuHatasi(r.veri, r.kod));
    this.gecmisEkle({ id: r.veri.id, komut: metin, cihaz, cwd: alanlar.cwd, sure: ms, zaman: this.simdi() });
    return { id: r.veri.id };
  }

  async oku(id, sonra = 0) {
    if (!ID.test(String(id))) throw new Error(t('masaustu.terminal.is_kimligi'));
    const r = await this.ag.telefon('GET', `/terminal/${id}?sonra=${Math.max(0, Number(sonra) || 0)}`, null, this._belirtec());
    if (r.kod !== 200) throw new Error(sunucuHatasi(r.veri, r.kod));
    if (['bitti', 'hata', 'durduruldu', 'zaman_asimi'].includes(r.veri.is?.durum)) this.gecmisSonuc(id, r.veri.is);
    return r.veri;
  }

  // Durdurma imza ve Hello istemez (telefondaki gibi: yalnız durdurur).
  async durdur(id) {
    if (!ID.test(String(id))) throw new Error(t('masaustu.terminal.is_kimligi'));
    const r = await this.ag.telefon('POST', `/terminal/${id}/durdur`, {}, this._belirtec());
    if (r.kod !== 200) throw new Error(sunucuHatasi(r.veri, r.kod));
    return true;
  }

  // Geçmiş: etkin kullanıcının bu masaüstündeki son 50 komutu (komut, hedef, klasör, sonuç); çıktı saklanmaz.
  _gecmisDosyasi() { return kullaniciDosyasi(this.gecmisDosyasi, this.kullanici()); }
  gecmis() { try { const g = JSON.parse(fs.readFileSync(this._gecmisDosyasi(), 'utf8')); return Array.isArray(g) ? g : []; } catch { return []; } }
  _gecmisYaz(g) { try { const f = this._gecmisDosyasi(); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(g.slice(0, GECMIS_SAYI)), { mode: 0o600 }); } catch {} }
  gecmisEkle(k) { this._gecmisYaz([k, ...this.gecmis().filter(x => x.id !== k.id)]); }
  gecmisSonuc(id, is) {
    const g = this.gecmis(), k = g.find(x => x.id === id);
    if (!k || k.durum === is.durum) return;
    Object.assign(k, { durum: is.durum, kod: is.kod ?? null });
    this._gecmisYaz(g);
  }
}

// Sunucuya bağlantı: makine istekleri köprü ayarındaki makine anahtarıyla (mcp/istemci.js), masaüstünün kendi
// istekleri /t/ altına kendi belirteciyle. Kapı başlıkları (cf_erisim) ikisinde de.
function agKur({ ayarOku, Istemci, erisimBasliklari, getir = fetch }) {
  const taban = () => { const a = ayarOku(); if (!a.sunucu) throw new Error(t('masaustu.terminal.kurulu_degil')); return a.sunucu.replace(/\/+$/, ''); };
  return {
    sunucu: () => taban(),
    makine: (y, yol, g) => new Istemci(ayarOku()).json(y, yol, g),
    async telefon(y, yol, g, belirtec) {
      const r = await getir(`${taban()}/t${yol}`, {
        method: y, signal: AbortSignal.timeout(20000),
        headers: { ...(belirtec ? { authorization: `Bearer ${belirtec}` } : {}), ...erisimBasliklari(ayarOku()), ...(g ? { 'content-type': 'application/json' } : {}) },
        body: g ? JSON.stringify(g) : undefined,
      });
      return { kod: r.status, veri: await r.json().catch(() => ({})) };
    },
  };
}

// Ana süreçte IPC (ana.js tek satırla bağlar). Hedefler: köprüdeki çevrimiçi cihazlar, bu makine hariç.
// kullanici(): masaüstündeki etkin kullanıcı (ana.js etkin; yoksa birinci hesap).
function ipcBagla({ ipcMain, app, safeStorage, powerMonitor, veri, platform = process.platform, kullanici = () => VARSAYILAN_KULLANICI }) {
  const imza = require(path.join(veri.DEPO, 'yerel', 'imza.js'));
  const istemci = require(path.join(veri.DEPO, 'mcp', 'istemci.js'));
  const { terminalAnahtari } = require('./hello');
  // Deneme sürücüsüyle (BRIDG3_DENEME + BRIDG3_SAHTE_UZAK): sunucuya ve Hello'ya gitmeyen sahte veri.
  const sahte = process.env.BRIDG3_DENEME && process.env.BRIDG3_SAHTE_UZAK ? require('../deneme/sahte-uzak')(process.env.BRIDG3_SAHTE_UZAK) : null;
  const ut = sahte?.ut || new UzakTerminal({
    dosya: path.join(app.getPath('userData'), 'uzak-terminal.json'),
    gecmisDosyasi: path.join(app.getPath('userData'), 'uzak-terminal-gecmis.json'),
    hello: k => terminalAnahtari({ kullanici: k, platform }),
    kullanici,
    ag: agKur({ ayarOku: istemci.ayarOku, Istemci: istemci.Istemci, erisimBasliklari: istemci.erisimBasliklari }),
    sifre: {
      var: () => safeStorage.isEncryptionAvailable(),
      sifrele: m => safeStorage.encryptString(m).toString('base64'),
      coz: b => safeStorage.decryptString(Buffer.from(String(b), 'base64')),
    },
    imza,
  });
  // Telefonda uygulama arka plana gidince kilitlenir; burada ekran kilidi ve uyku.
  for (const olay of ['lock-screen', 'suspend']) powerMonitor.on(olay, () => ut.kilitle());
  const h = (kanal, fn) => ipcMain.handle(kanal, async (_e, ...a) => fn(...a));
  h('uzak-durum', o => ut.durum(o || {}));
  h('uzak-hedefler', async () => {
    if (sahte) return sahte.hedefler();
    const d = await veri.ozet();
    return (d.cihazlar || []).filter(c => !c.ben).map(c => ({ ad: c.ad, makine: c.makine || null, hesap: c.hesap || null, platform: c.platform, cevrimici: c.cevrimici }));
  });
  h('uzak-kaydol', () => { const cihaz = veri.ayarOku().cihaz || t('acil.at.masaustu'); return ut.kaydol({ ad: t('masaustu.terminal.kayit_adi', { cihaz }), cihaz }); });
  h('uzak-kilit-ac', () => ut.kilidiAc());
  h('uzak-kilitle', () => { ut.kilitle(); return true; });
  h('uzak-calistir', o => ut.calistir(o || {}));
  h('uzak-oku', (id, sonra) => ut.oku(id, sonra));
  h('uzak-durdur', id => ut.durdur(id));
  h('uzak-gecmis', () => ut.gecmis());
  return ut;
}

module.exports = { UzakTerminal, agKur, ipcBagla, KILIT_MS, VARSAYILAN_SURE };
