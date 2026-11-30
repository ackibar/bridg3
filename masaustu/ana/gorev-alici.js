// Gelen görev alıcısı (masaüstü): bu masaüstünün yuvasına (köprü dizinindeki ayar.json'un cihazı) gelen "bekliyor"
// görevleri VS Code eklentisinin yerine karşılar. Yerel hesap başına bir alıcı (Hesap 1: Mac, Ek hesap: Mac-2; ana/hesaplar.js):
// her biri kendi köprü dizini, kendi gorev_yeri kararı ve masaustu-acik işaretiyle; kartlar hesap no'suyla tek listede.
// Karar eklentidekiyle aynı (eski VS Code eklentisinin gorevDegisti): gorev_yeri "terminal" ise servis yürütür, karışılmaz;
// imzalı görev ya da imzalı rutin kaydına uyan rutin görevi (mcp/ekip.js, istemci.otomatikMi) sormadan başlar;
// öbürleri için arayüzde kart ve sistem bildirimi: Başlat / Oku / Reddet. Bildirilenler eklentiyle ortak dosyada
// (bildirilen.json) tutulur: daha önce görülen görev yeniden bildirilmez, kendiliğinden de başlamaz (eklenti gibi).
// Başlat: görev sunucudan taze okunur (hâlâ "bekliyor" mu), ekleri indirilir, istem mcp/istemci.js gorevIstemi ile
// kurulur, durum "basladi" olur, yeni sohbet oturumu (motor) açılıp istem gönderilir. Oturum açıkken 5 dakikada bir
// nabız (mcp/gorev-nabiz.js); süreç kapanınca durur, sonraki mesajla süreç yeniden açılınca sürer. Rapor kancalardan.
// İki kopya çalışmasın: açıkken köprü dizinine masaustu-acik işareti yazılır (mcp/masaustu-isaret.js); eklenti
// işaret geçerliyken görev başlatmaz. Haber: canlı olay (canliOlay), arayüzün özet yoklaması (ozetGordu), dakikalık yedek.
// Electron'a bağlı değildir (testte sahte bağımlılıklar); Electron'a bağlama ipcBagla'da.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { t } = require('./dil');

const DEPO = path.resolve(__dirname, '..', '..');
const mcpModul = ad => require(path.join(DEPO, 'mcp', ad));

const YOKLAMA_MS = 60 * 1000;
const GERI_PAY_MS = 5000; // eklentideki gibi: since biraz geriden (saat farkı)
const BILDIRILEN = 'bildirilen.json';
const NEDEN_AZAMI = 2000;

// Kural E1 (kendi kipi, yerel/kural-e.js baslatEki): sınır ana yuva ayarındadır (istemci.ayarOku() ana köprü dizini).
function varsayilanAbonelikEki(ayar, istemci) {
  const G = require(path.join(DEPO, 'yerel', 'kural-e.js'));
  return G.baslatEki(ayar, (typeof istemci?.ayarOku === 'function' && istemci.ayarOku()) || {});
}

// Bu yuvaya gelmiş, onay bekleyen ve içeriği görünen görev.
const gelenMi = (g, cihaz) => !!g && !!g.id && !!cihaz && g.kime === cihaz && g.durum === 'bekliyor' && !g.gizli;

// Eklentinin kararı (extension.js gorevDegisti): 'yok' (servis yürütür) | 'otomatik' | 'sor'.
async function baslatmaKarari({ ist, ayar, dizin, g, durum, ekip }) {
  if (ayar?.gorev_yeri === 'terminal') return 'yok';
  if (g.rutin) {
    try { return (await ist.otomatikMi(g, durum)) ? 'otomatik' : 'sor'; } catch { return 'sor'; }
  }
  try { return ekip.otomatikBaslasinMi(ist.ayar, dizin, g, durum) ? 'otomatik' : 'sor'; } catch { return 'sor'; }
}

// Eklentiyle ortak bildirim kaydı (extension.js bildirildiMi ile aynı dosya ve biçim): ilk soruşta yazar.
function bildirildiMi(dizin, anahtar) {
  const dosya = path.join(dizin, BILDIRILEN);
  let b = [];
  try { b = JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch {}
  if (!Array.isArray(b)) b = [];
  if (b.includes(anahtar)) return true;
  b.push(anahtar);
  try { fs.mkdirSync(dizin, { recursive: true }); fs.writeFileSync(dosya, JSON.stringify(b.slice(-500))); } catch {}
  return false;
}

// Görevin klasörü (servisin terminal kipindeki kuralı): proje ev dizini altında gerçek bir klasörse o, yoksa adaylar, yoksa ev.
function gorevKlasoru(proje, adaylar = [], ev = os.homedir()) {
  const evYol = ev && path.isAbsolute(String(ev)) ? String(ev) : os.homedir();
  let kok;
  try { kok = fs.realpathSync(evYol); } catch { kok = evYol; }
  for (const aday of [proje, ...(Array.isArray(adaylar) ? adaylar : [])]) {
    try {
      if (!aday || !path.isAbsolute(String(aday))) continue;
      const g = fs.realpathSync(String(aday));
      if (fs.statSync(g).isDirectory() && (g === kok || g.startsWith(kok + path.sep))) return g;
    } catch {}
  }
  return kok;
}

// Görev eklerinin bu makinedeki yolu: indirilen kaydın yolu, yoksa eklentinin yerleşimi (extension.js yerelYol).
function ekYollari(dosyalar, g, cihaz, gelenKok, indirilen = new Map()) {
  if (!Array.isArray(dosyalar) || !g?.id || !cihaz) return [];
  return dosyalar.filter(f => f && f.gorev === g.id && f.kime === cihaz).map(f => (f.id && indirilen?.has?.(f.id) ? indirilen.get(f.id) : null)
    || path.join(gelenKok, String(f.kimden || ''), `gorev-${g.id}`, ...String(f.ad ?? '').split('/').filter(s => s && s !== '..' && s !== '.')));
}

// Arayüze giden kart (metin ve rapor dahil: Oku kartın içinde açılır).
const kart = g => ({ id: g.id, baslik: g.baslik, kimden: g.kimden, proje: g.proje || null, olusma: g.olusma, guncel: g.guncel,
  rutin: !!g.rutin, metin: g.metin || '', rapor: g.rapor || null, durum: g.durum, model: g.model || null, efor: g.efor || null });

const durumAdi = d => (['bekliyor', 'basladi', 'bitti', 'reddedildi', 'hata'].includes(d) ? t(`masaustu.gorev.durum.${d}`) : String(d));

class GorevAlici extends EventEmitter {
  // dizin: köprü dizini. istemci: mcp/istemci.js; ekip: mcp/ekip.js; Nabiz: GorevNabzi; isaret: mcp/masaustu-isaret.js.
  // sohbetAc(o) → { anahtar } (ana.js); sohbetBul(anahtar) → { o: Oturum, baslik } | undefined; varsayilan() → uygulama ayarı.
  // hesap: yerel hesap no (kartta gösterilir; sohbetAc o hesabın ortamıyla açar).
  // abonelikEki(ayar) → { abonelik, sinir } | null: kural E1 (kendi kipi) "basladi" isteğine eklenir; sunucu aynı abonelik
  // hesabının tüm bilgisayarlardaki çalışan işlerini sayar, doluysa görev bekliyor kalır (hata.abonelik_dolu).
  constructor({ dizin, istemci, ekip, Nabiz, isaret, sohbetAc, sohbetBul, varsayilan = () => ({}), kapali = false, hesap = 1, aralik = setInterval, aralikIptal = clearInterval, simdi = Date.now, abonelikEki = varsayilanAbonelikEki }) {
    super();
    Object.assign(this, { dizin, istemci, ekip, isaret, sohbetAc, sohbetBul, varsayilan, kapali, hesap, aralik, aralikIptal, simdi, abonelikEki });
    this.nabiz = new Nabiz(() => this.ist());
    this.gorevler = new Map(); // id → sunucudaki kayıt (bekliyor/basladi)
    this.kararlar = new Map(); // id → 'karar' (veriliyor) | 'sor' | 'otomatik' | 'yok'
    this.dosyalar = new Map();
    this.indirilen = new Map(); // dosya id → yerel yol (dosya-alici.js ile ortak)
    this.indir = null; // (ist, f) → yerel yol sözü: dosya-alici.js bağlar
    this.oturumlar = new Map(); // sohbet anahtarı → görev id
    this.oturumBildirilen = new Map(); // görev id → sunucuya bildirilen claude oturumu
    this.basliyor = new Set();
    this.since = 0;
    this.calisiyor = false;
    this.tekrar = false;
    this.zaman = null;
    this.sonListe = '';
    this._ist = null; this._istAnahtar = null;
  }

  ayar() { return this.istemci.ayarOku(this.dizin); }
  kart(g) { return { ...kart(g), hesap: this.hesap, cihaz: this._ist?.cihaz || null }; }

  // Kurulum yoksa null; ayar (sunucu ya da cihaz) değişince baştan.
  ist() {
    const a = this.ayar();
    if (!a.sunucu || !a.anahtar || !a.cihaz) { this._ist = null; return null; }
    const anahtar = `${a.sunucu}\n${a.cihaz}`;
    if (this._istAnahtar !== anahtar) {
      try { this._ist = new this.istemci.Istemci(a, this.dizin); } catch { this._ist = null; }
      this._istAnahtar = anahtar;
      this.since = 0; this.gorevler.clear(); this.kararlar.clear(); this.dosyalar.clear();
    }
    return this._ist;
  }

  baslat() {
    this.zaman = this.aralik(() => this.tik(), YOKLAMA_MS);
    this.zaman?.unref?.();
    this.tik();
    return this;
  }

  kapat() {
    this.aralikIptal(this.zaman); this.zaman = null;
    this.nabiz.hepsiniDurdur();
    try { this.isaret.isaretSil(this.dizin); } catch {}
  }

  tik() {
    this.isaretTazele();
    // Kapatılan sohbetin nabzı durur (süreç hiç açılmadan kapatıldıysa "kapandi" olayı gelmez).
    for (const [anahtar, id] of this.oturumlar) if (!this.sohbetBul(anahtar)) { this.nabiz.dur(id); this.oturumlar.delete(anahtar); }
    return this.yokla();
  }

  // Görevleri servis yürütüyorsa (terminal kipi) masaüstü de eklenti de karışmaz: işaret yalnız masaüstü karşılarken.
  isaretTazele() {
    if (this.kapali) return;
    try {
      const ist = this.ist();
      if (ist && this.ayar().gorev_yeri !== 'terminal') this.isaret.isaretYaz(this.dizin, { cihaz: ist.cihaz });
      else this.isaret.isaretSil(this.dizin);
    } catch {}
  }

  // Canlı haber (ana/canli.js): görev, rutin ya da dosya değiştiyse ve bu makineyi ilgilendiriyorsa; yeniden bağlanınca da.
  canliOlay(o) {
    if (!o || typeof o !== 'object') return;
    if (o.tur === 'baglanti') { if (o.acik) this.yokla(); return; }
    if (o.tur !== 'degisti') return;
    if (o.kaynak && !['gorev', 'rutin', 'dosya'].includes(o.kaynak)) return;
    if (o.cihaz && o.cihaz !== this._ist?.cihaz) return;
    this.yokla();
  }

  // Arayüzün özet yoklaması (veri.ozet): bilinmeyen bekleyen görev görünürse hemen yoklanır.
  ozetGordu(oz) {
    if (!Array.isArray(oz?.gorevler)) return;
    const cihaz = this._ist?.cihaz || oz.cihaz;
    if (oz.gorevler.some(g => g && g.id && g.kime === cihaz && g.durum === 'bekliyor' && !g.gizli && !this.kararlar.has(g.id))) this.yokla();
  }

  async yokla() {
    // Deneme örneği (BRIDG3_KANCASIZ, ayrı köprü dizini yok) çalışan uygulamanın görevlerini görmez ve başlatmaz.
    if (this.kapali) return;
    if (this.calisiyor) { this.tekrar = true; return; }
    const ist = this.ist();
    if (!ist) return;
    this.calisiyor = true;
    const kararlar = [];
    try {
      const d = await ist.durum(Math.max(0, this.since - GERI_PAY_MS));
      this.since = d.simdi || this.simdi();
      this.emit('durum', ist, d); // gelen dosyalar (dosya-alici.js)
      for (const f of Array.isArray(d.dosyalar) ? d.dosyalar : []) if (f?.id) this.dosyalar.set(f.id, f);
      for (const g of Array.isArray(d.gorevler) ? d.gorevler : []) {
        if (!g?.id) continue;
        this.gorevler.set(g.id, g);
        this.nabiz.durumGordu(g);
        if (!gelenMi(g, ist.cihaz)) { if (this.kararlar.get(g.id) !== 'karar') this.kararlar.delete(g.id); continue; }
        if (!this.kararlar.has(g.id)) kararlar.push(this.kararVer(ist, g, d));
      }
      for (const [id, g] of this.gorevler) if (g.durum !== 'bekliyor' && g.durum !== 'basladi') { this.gorevler.delete(id); this.kararlar.delete(id); }
      for (const [id, f] of this.dosyalar) if (f.durum !== 'bekliyor' && !this.gorevler.has(f.gorev)) this.dosyalar.delete(id);
      this.hata = null;
    } catch (e) {
      this.hata = e.message;
    } finally {
      this.calisiyor = false;
    }
    await Promise.all(kararlar);
    this.listeBildir();
    if (this.tekrar) { this.tekrar = false; return this.yokla(); }
  }

  async kararVer(ist, g, d) {
    if (this.ayar().gorev_yeri === 'terminal') return void this.kararlar.set(g.id, 'yok');
    this.kararlar.set(g.id, 'karar');
    // Daha önce (eklentide ya da önceki açılışta) görülen görev yalnız kart olur: ikinci kez kendiliğinden başlamaz.
    if (bildirildiMi(this.dizin, `${g.id}:${g.durum}`)) return void this.kararlar.set(g.id, 'sor');
    const k = await baslatmaKarari({ ist, ayar: this.ayar(), dizin: this.dizin, g, durum: d, ekip: this.ekip });
    if (this.kararlar.get(g.id) !== 'karar') return;
    this.kararlar.set(g.id, k);
    if (k === 'sor') return void this.emit('bildirim', { tur: 'sor', g: this.kart(g) });
    if (k !== 'otomatik') return;
    this.emit('bildirim', { tur: 'otomatik', g: this.kart(g) });
    try { await this.baslatGorev(g.id, { elle: false }); } catch (e) {
      this.kararlar.set(g.id, 'sor');
      this.emit('hata', { id: g.id, mesaj: e.message });
    }
  }

  liste() {
    const cihaz = this._ist?.cihaz;
    return [...this.gorevler.values()].filter(g => gelenMi(g, cihaz) && this.kararlar.get(g.id) === 'sor' && !this.basliyor.has(g.id))
      .sort((a, b) => (b.olusma || 0) - (a.olusma || 0)).map(g => this.kart(g));
  }

  // Liste değiştiyse arayüze gider.
  listeBildir() {
    const l = this.liste(), j = JSON.stringify(l);
    if (j === this.sonListe) return;
    this.sonListe = j;
    this.emit('liste', l);
  }

  oturumAnahtari(id) { for (const [a, g] of this.oturumlar) if (g === id) return a; return null; }

  async ekleriIndir(ist, g) {
    for (const f of this.dosyalar.values()) {
      if (f.gorev !== g.id || f.kime !== ist.cihaz || f.durum !== 'bekliyor' || this.indirilen.has(f.id)) continue;
      // Dosya alıcısı bağlıysa (dosya-alici.js) onun sözü: aynı dosya iki kez indirilmez.
      try { this.indirilen.set(f.id, await (this.indir ? this.indir(ist, f) : ist.dosyaIndir(f))); } catch {} // eklenti indirmiş olabilir: yolu yerleşimden
    }
    return ekYollari([...this.dosyalar.values()], g, ist.cihaz, this.istemci.gelenKlasoru(ist.ayar), this.indirilen);
  }

  // elle: kullanıcı Başlat'a bastı (arayüz sohbete geçer); değilse kendiliğinden başladı.
  async baslatGorev(id, { elle = true } = {}) {
    const ist = this.ist();
    if (!ist) throw new Error(t('masaustu.kopru_kurulu_degil'));
    id = String(id);
    if (this.basliyor.has(id)) return null;
    this.basliyor.add(id);
    this.listeBildir();
    try {
      const g = await ist.gorev(id); // taze: eklenti ya da başka kopya başlatmış olabilir
      if (!g || typeof g !== 'object') throw new Error(t('masaustu.gelen.zaten', { durum: '?' }));
      if (g.durum !== 'bekliyor') { this.gorevler.set(id, g); throw new Error(t('masaustu.gelen.zaten', { durum: durumAdi(g.durum) })); }
      if (g.kime !== ist.cihaz) throw new Error(t('masaustu.gelen.baskasinin'));
      const ekler = await this.ekleriIndir(ist, g);
      const kutup = g.kutuphane ? await ist.kutuphaneMetinleri(g.kutuphane, g) : null;
      const istem = this.istemci.gorevIstemi(g, ekler, kutup);
      let ek = null;
      try { ek = this.abonelikEki?.(this.ayar(), this.istemci) || null; } catch {}
      await (ek ? ist.gorevGuncelle(id, 'basladi', undefined, ek) : ist.gorevGuncelle(id, 'basladi'));
      this.gorevler.set(id, { ...g, durum: 'basladi' });
      this.kararlar.delete(id);
      const v = this.varsayilan() || {};
      let anahtar, s;
      try {
        ({ anahtar } = this.sohbetAc({ cwd: gorevKlasoru(g.proje, [this.ayar().calisma_klasoru, v.cwd]), model: g.model || v.model, efor: g.efor || v.efor, kip: v.kip, baslik: g.baslik }));
        s = this.sohbetBul(anahtar);
        if (!s?.o) throw new Error(t('masaustu.hata.sohbet_kapali'));
      } catch (e) {
        await ist.gorevGuncelle(id, 'bekliyor').catch(() => {}); // açılamadıysa geri: başka yerden başlatılabilsin
        throw e;
      }
      s.gorev = id;
      s.gorevElle = elle; // elle açılan görev listede kullanıcınındır; kendiliğinden başlayan işçi oturumu sayılır (ana.js)
      this.oturumlar.set(anahtar, id);
      s.o.on('olay', e => this.oturumOlayi(id, e));
      this.nabiz.basla(id);
      this.emit('basladi', { id, anahtar, istem, elle, baslik: g.baslik, hesap: this.hesap });
      s.o.gonder(istem);
      return { anahtar };
    } finally {
      this.basliyor.delete(id);
      this.listeBildir();
    }
  }

  // Süreç açılınca (ilk ya da --resume) nabız sürer ve claude oturumu göreve bağlanır; süreç kapanınca nabız durur.
  oturumOlayi(id, e) {
    if (e.tur === 'basladi') {
      if (e.oturum && this.oturumBildirilen.get(id) !== e.oturum) {
        this.oturumBildirilen.set(id, e.oturum);
        this.ist()?.gorevNabiz(id, null, e.oturum).catch(() => {});
      }
      this.nabiz.basla(id);
    } else if (e.tur === 'kapandi') this.nabiz.dur(id);
  }

  async reddet(id, neden) {
    const ist = this.ist();
    if (!ist) throw new Error(t('masaustu.kopru_kurulu_degil'));
    id = String(id);
    const g = await ist.gorev(id);
    if (!g || typeof g !== 'object') throw new Error(t('masaustu.gelen.zaten', { durum: '?' }));
    if (g.durum !== 'bekliyor') { this.gorevler.set(id, g); this.listeBildir(); throw new Error(t('masaustu.gelen.zaten', { durum: durumAdi(g.durum) })); }
    await ist.gorevGuncelle(id, 'reddedildi', String(neden || '').trim().slice(0, NEDEN_AZAMI) || t('masaustu.gelen.red_varsayilan'));
    this.gorevler.delete(id); this.kararlar.delete(id);
    this.listeBildir();
    return true;
  }

  async oku(id) {
    const g = this.gorevler.get(String(id)) || await this.ist()?.gorev(String(id));
    return g ? this.kart(g) : null;
  }
}

// Electron'a bağlama (ana.js): IPC kanalları, sistem bildirimi, arayüze olaylar. hesaplar: [{ no, dizin, kapali }] (yerel
// hesap başına bir alıcı); sohbetAc(o, no): o hesabın ortamıyla sohbet; gonder(kanal, veri): pencereye; pencereAc(): öne
// getirir; hesapAdi(no): bildirimdeki yer ("Mac-2"; tek hesapta null). Kart listesi hesapların birleşimidir; Başlat / Oku /
// Reddet görevi hangi alıcı tanıyorsa ona gider (görev kimliği sunucuda tektir). Döner: Alicilar (ana.js canlı olayı,
// özeti ve çıkışı ona verir; dosya-alici.js her alıcının "durum" olayını dinler).
function ipcBagla({ ipcMain, hesaplar, sohbetAc, sohbetBul, varsayilan, gonder, pencereAc, hesapAdi = () => null, ayarAl = () => ({}), Notification = require('electron').Notification, GorevAlici_ = GorevAlici }) {
  const alicilar = hesaplar.map(h => new GorevAlici_({ dizin: h.dizin, istemci: mcpModul('istemci.js'), ekip: mcpModul('ekip.js'), Nabiz: mcpModul('gorev-nabiz.js').GorevNabzi,
    isaret: mcpModul('masaustu-isaret.js'), sohbetAc: o => sohbetAc(o, h.no), sohbetBul, varsayilan, kapali: !!h.kapali, hesap: h.no }));
  const tum = birlesik(alicilar);
  const acik = new Set(); // bildirim nesneleri çöpe gitmesin (tıklama olayı kaybolur)
  const odak = (id, ne) => { pencereAc(); gonder('gelen-gorev-odak', { id, ne }); };
  const baslat = id => tum.baslatGorev(id).catch(e => gonder('gelen-gorev-hata', { id, mesaj: e.message }));
  for (const a of alicilar) {
    a.on('liste', () => gonder('gelen-gorevler', tum.liste()));
    a.on('hata', h => gonder('gelen-gorev-hata', h));
    a.on('basladi', b => { if (b.elle) pencereAc(); gonder('gelen-gorev-basladi', b); });
    a.on('bildirim', ({ tur, g }) => {
      // KESİN KURAL: Yalnız onay isteyen ('sor') bildirim üretir (Madde 1).
      // Görev geldi, oto başladı vb. ASLA bildirim üretmez.
      if (tur !== 'sor') {
        try {
          const { bildirimKaydet } = require('../../yerel/bildirim-kayit');
          bildirimKaydet({
            tur: 'gorev',
            kaynak: 'masaustu:gorev-alici',
            karar: 'engellendi',
            neden: 'kural: gorev_geldi bildirim uretmez',
            baslik: g?.baslik || '',
          });
        } catch {}
        return;
      }
      try {
        const { bildirimKaydet } = require('../../yerel/bildirim-kayit');
        bildirimKaydet({
          tur: 'gorev-onay',
          kaynak: 'masaustu:gorev-alici',
          karar: 'gonderildi',
          neden: 'kural: onay_istendi',
          baslik: g?.baslik || '',
        });
      } catch {}
      if (!Notification?.isSupported?.()) return;
      const kim = g.rutin ? t('masaustu.gelen.rutin') : g.kimden;
      const sor = tur === 'sor';
      const yer = hesapAdi(g.hesap);
      const n = new Notification({ title: t(sor ? 'masaustu.gelen.bildirim_sor' : 'masaustu.gelen.bildirim_oto', { kim }) + (yer ? ` · ${yer}` : ''), body: g.baslik,
        // Düğmeler yalnız Mac'te (Windows'ta bildirime tıklayınca kart açılır).
        actions: sor ? [t('masaustu.gelen.baslat'), t('masaustu.gelen.oku'), t('ortak.reddet')].map(text => ({ type: 'button', text })) : [] });
      acik.add(n);
      const birak = () => acik.delete(n);
      n.on('click', () => {
        birak();
        const anahtar = a.oturumAnahtari(g.id);
        if (anahtar) { pencereAc(); gonder('gelen-gorev-basladi', { id: g.id, anahtar, elle: true, hesap: a.hesap }); } else odak(g.id, 'kart');
      });
      n.on('action', (_e, i) => { birak(); if (i === 0) baslat(g.id); else odak(g.id, i === 1 ? 'oku' : 'reddet'); });
      n.on('close', birak);
      n.show();
    });
  }
  ipcMain.handle('gelen-gorevler', () => tum.liste());
  ipcMain.handle('gelen-gorev-baslat', async (_e, id) => !!(await tum.baslatGorev(id)));
  ipcMain.handle('gelen-gorev-reddet', (_e, id, neden) => tum.reddet(id, neden));
  ipcMain.handle('gelen-gorev-oku', (_e, id) => tum.oku(id));
  for (const a of alicilar) a.baslat();
  return tum;
}

// Hesapların alıcıları tek nesne gibi: liste birleşik (en yeni üstte); görev kimliğiyle yapılan iş onu tanıyan alıcıda
// (tanıyan yoksa ilk alıcı: sunucudan taze okur, başkasının görevini "başkasının" diye reddeder).
function birlesik(alicilar) {
  const sahibi = id => alicilar.find(a => a.gorevler.has(String(id))) || alicilar[0];
  return {
    alicilar,
    liste: () => alicilar.flatMap(a => a.liste()).sort((x, y) => (y.olusma || 0) - (x.olusma || 0)),
    baslatGorev: (id, o) => sahibi(id).baslatGorev(id, o),
    reddet: (id, neden) => sahibi(id).reddet(id, neden),
    oku: id => sahibi(id).oku(id),
    ozetGordu: oz => { for (const a of alicilar) a.ozetGordu(oz); },
    canliOlay: o => { for (const a of alicilar) a.canliOlay(o); },
    kapat: () => { for (const a of alicilar) a.kapat(); },
  };
}

module.exports = { GorevAlici, ipcBagla, birlesik, baslatmaKarari, bildirildiMi, gorevKlasoru, ekYollari, gelenMi, kart, YOKLAMA_MS };
