// Gelen dosya alıcısı (masaüstü, yerel hesap başına bir tane): bu yuvaya (köprü dizinindeki ayar.json'un cihazı) R2 üzerinden gelen "bekliyor"
// dosyaları VS Code eklentisinin yerine indirir (eski VS Code eklentisinin dosyaAl + premiereDenetle işlevleri).
// Kim indirir: gorev_yeri "terminal" ise arka plan servisi (yerel/ajan.js tur), masaüstü karışmaz; değilse masaüstü
// açıkken masaüstü (masaustu-acik işareti, mcp/masaustu-isaret.js: eklenti işaret geçerliyken indirmez), kapalıyken
// eklenti. Doğrudan aktarımla (Tailscale, yerel/dogrudan.js) gelenleri her kipte servis alır ve bildirir.
// Veri ayrı yoklanmaz: gelen görev alıcısının (gorev-alici.js) her yoklaması "durum" olayıyla buraya gelir.
// Görev ekleri de iner (bildirimsiz); Başlat'taki ek indirme aynı sözü bekler, iki kez indirilmez (indir).
// Premiere paketinin son dosyası indiyse bu makineye göre yollu proje kopyası üretilir (mcp/premiere.js gelenDosya).
// Dosya sahibinin (f.kullanici; yoksa birinci hesap) gelen klasörüne iner (Kopru-Gelen);
// bildirim ve "gelen klasörü" masaüstündeki etkin kullanıcınınkidir.
// Bildirilenler eklentiyle ortak dosyada (bildirilen.json, "dosya:<grup|id>"): pencere değişince aynı bildirim çıkmaz.
// Electron'a bağlı değildir (testte sahte bağımlılıklar); Electron'a bağlama ipcBagla'da.

const path = require('path');
const { EventEmitter } = require('events');
const { t } = require('./dil');
const { bildirildiMi } = require('./gorev-alici');

const DEPO = path.resolve(__dirname, '..', '..');
const mcpModul = ad => require(path.join(DEPO, 'mcp', ad));

const AZAMI_DENEME = 3; // eklenti indirmişse sunucu 404 verir: birkaç denemeden sonra bırakılır

const VARSAYILAN_KULLANICI = 'yerel';
const KULLANICI_KIMLIGI = /^[a-z][a-z0-9-]{1,31}$/;
// Kişinin gelen klasörü: yöneticininki ortak kök, öbürlerininki yanında "-<kimlik>" ekli kardeş klasör.
function kullaniciGelen(kok, k) {
  const id = KULLANICI_KIMLIGI.test(String(k || '')) ? k : VARSAYILAN_KULLANICI;
  return id === VARSAYILAN_KULLANICI ? kok : `${kok.replace(/[\\/]+$/, '')}-${id}`;
}
const dosyaSahibi = f => (KULLANICI_KIMLIGI.test(String(f?.kullanici || '')) ? f.kullanici : VARSAYILAN_KULLANICI);

// Bu yuvaya gelmiş, henüz alınmamış dosya.
const alinacakMi = (f, cihaz) => !!f && !!cihaz && f.kime === cihaz && f.durum === 'bekliyor';

class DosyaAlici extends EventEmitter {
  // dizin: köprü dizini. istemci: mcp/istemci.js (ayarOku, gelenKlasoru); premiere: mcp/premiere.js;
  // indirilen: dosya id → yerel yol (gorev-alici ile ortak).
  constructor({ dizin, istemci, premiere, indirilen = new Map() }) {
    super();
    Object.assign(this, { dizin, istemci, premiere, indirilen });
    this.suren = new Map(); // dosya id → indirme sözü
    this.denemeler = new Map(); // dosya id → başarısız deneme sayısı
  }

  ayar() { try { return this.istemci.ayarOku(this.dizin) || {}; } catch { return {}; } }

  // Görev alıcısının yoklaması (ist: mcp/istemci.js Istemci, d: /durum yanıtı).
  async durumGordu(ist, d) {
    if (!ist || this.ayar().gorev_yeri === 'terminal') return;
    const bekleyen = (d?.dosyalar || []).filter(f => alinacakMi(f, ist.cihaz) && !this.indirilen.has(f.id) && (this.denemeler.get(f.id) || 0) < AZAMI_DENEME);
    for (const f of bekleyen) await this.indir(ist, f).catch(() => {});
  }

  // Tek dosya: aynı anda iki kez istenirse (Başlat'taki ek indirme) aynı söz döner. Döner: yerel yol.
  indir(ist, f) {
    if (this.indirilen.has(f.id)) return Promise.resolve(this.indirilen.get(f.id));
    if (!this.suren.has(f.id)) {
      const s = this.al(ist, f).finally(() => this.suren.delete(f.id));
      this.suren.set(f.id, s);
    }
    return this.suren.get(f.id);
  }

  async al(ist, f) {
    let yol;
    try {
      yol = await ist.dosyaIndir(f, kullaniciGelen(this.istemci.gelenKlasoru(this.ayar()), dosyaSahibi(f)));
    } catch (e) {
      this.denemeler.set(f.id, (this.denemeler.get(f.id) || 0) + 1);
      this.emit('hata', { id: f.id, ad: f.ad, mesaj: e.message });
      throw e;
    }
    this.indirilen.set(f.id, yol);
    this.denemeler.delete(f.id);
    const kullanici = dosyaSahibi(f);
    this.emit('alindi', { id: f.id, kimden: f.kimden, ad: f.ad, gorev: f.gorev || null, yol, kullanici });
    if (!f.gorev && !bildirildiMi(this.dizin, `dosya:${f.grup || f.id}`)) this.emit('bildirim', { tur: 'dosya', kimden: f.kimden, ad: f.grup || f.ad, yol, kullanici });
    this.premiereDenetle(yol, kullanici);
    return yol;
  }

  premiereDenetle(yol, kullanici = VARSAYILAN_KULLANICI) {
    try {
      const cikti = this.premiere.gelenDosya(yol, kullaniciGelen(this.istemci.gelenKlasoru(this.ayar()), kullanici));
      if (cikti) this.emit('bildirim', { tur: 'premiere', yol: cikti, kullanici });
    } catch (e) { this.emit('hata', { mesaj: `Premiere: ${e.message}` }); }
  }
}

// Electron'a bağlama (ana.js): sistem bildirimi (tıklayınca Finder/Gezgin'de gösterir) ve gelen klasörünü açma.
// hesaplar: [{ no, dizin, gorevAlici, kapali }] (yerel hesap başına; gorevAlici "durum" olayını veren GorevAlici).
// hesapAdi(no): bildirimdeki yer ("Mac-2"; tek hesapta null). kullanici(): masaüstündeki etkin kullanıcı. Döner: DosyaAlici dizisi.
function ipcBagla({ ipcMain, hesaplar, shell, hesapAdi = () => null, kullanici = () => VARSAYILAN_KULLANICI, Notification = require('electron').Notification }) {
  const istemci = mcpModul('istemci.js');
  const acik = new Set(); // bildirim nesneleri çöpe gitmesin (tıklama olayı kaybolur)
  const alicilar = hesaplar.map(h => {
    const a = new DosyaAlici({ dizin: h.dizin, istemci, premiere: mcpModul('premiere.js'), indirilen: h.gorevAlici?.indirilen });
    // Deneme örneği (BRIDG3_KANCASIZ) çalışan uygulamanın dosyalarını almaz; yalnız klasör kısayolu çalışır.
    if (!h.kapali && h.gorevAlici) {
      h.gorevAlici.on('durum', (ist, d) => { a.durumGordu(ist, d); });
      h.gorevAlici.indir = (ist, f) => a.indir(ist, f);
    }
    a.on('bildirim', b => {
      try {
        const { bildirimKaydet } = require('../../yerel/bildirim-kayit');
        bildirimKaydet({
          tur: 'dosya',
          kaynak: 'masaustu:dosya-alici',
          karar: 'engellendi',
          neden: 'kural: dosya_geldi bildirim uretmez',
          baslik: b.ad || b.yol || '',
        });
      } catch {}
      // KESİN KURAL: dosya geldiğinde sistem bildirimi (sesli ya da sessiz) OLMAZ.
    });
    return a;
  });
  // no: hangi hesabın gelen klasörü (verilmezse Hesap 1).
  ipcMain.handle('gelen-klasoru-ac', async (_e, no) => {
    const fs = require('fs');
    const h = hesaplar.find(x => x.no === Number(no)) || hesaplar[0];
    const k = kullaniciGelen(istemci.gelenKlasoru(istemci.ayarOku(h.dizin) || {}), kullanici());
    fs.mkdirSync(k, { recursive: true, mode: 0o700 });
    const hata = await shell.openPath(k);
    if (hata) throw new Error(hata);
    return k;
  });
  return alicilar;
}

module.exports = { DosyaAlici, ipcBagla, alinacakMi, kullaniciGelen, AZAMI_DENEME };
