// Eklenti ile MCP sunucusunun ortak kullandığı sunucu istemcisi ve ayar dosyası.
// Ayar ~/.cihaz-koprusu/ayar.json'da durur; eklenti yazar, MCP sunucusu okur.

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const ekip = require('./ekip');
const yerelGorev = require('./yerel-gorev');
const yerelAyna = require('./yerel-ayna');
const { MODELLER, EFORLAR, CEVRIMICI_MS, OLCUM_ESKI_MS, isciSec, sec, kimeCoz, bilinmeyenHata, gizliYuvaHata, hesapOzeti, yuvaHesabi, yuvaMakinesi, doluluk, hesapKullanimi, doluHatasi, GEREKENLER, gerekenAdi, gerekenlerTemizle, gerekenlerOku, yetenekEtiketleri, eksikGerekenler, yetenekOzeti } = require('./isci-sec');
const { rutinTemizle } = require('./rutin-ortak');
const { windowsKorunanAdMi, kisaAdMi } = require('./dosya-adi');

// KOPRU_DIZIN_ZORLA: servisin başlattığı işçi, MCP kaydındaki KOPRU_DIZIN'i ezmek isterse kullanır (makinede tek MCP
// kaydını paylaşan yuvalarda rapor yanlış yuva kimliğiyle gitmesin). ZORLA kayıtla ezilmez, öncelikli.
// Varsayılan kök mcp/kok.js'ten (bizim ~/.cihaz-koprusu; kendi kurulumu paketi ayrı kök).
const kok = require('./kok');
const ayarDizini = (env = process.env, ev = os.homedir()) => env.KOPRU_DIZIN_ZORLA || env.KOPRU_DIZIN || kok.veriKoku(env, ev);
const AYAR_DIZINI = ayarDizini();
const AYAR_DOSYASI = path.join(AYAR_DIZINI, 'ayar.json');
const AZAMI_BOYUT = 100 * 1024 * 1024;
const ATLANAN = new Set(['node_modules', '.git', '.DS_Store', '.next', 'dist', '.wrangler']);
// Doğrudan aktarım: alıcının arka plan servisi yalnız Tailscale adresinde (100.64.0.0/10) bu portu dinler (yerel/dogrudan.js).
const DOGRUDAN_PORT = kok.dogrudanPort();
const TAILSCALE_IP = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/;

function ayarOku(dizin = AYAR_DIZINI) {
  try { return JSON.parse(fs.readFileSync(path.join(dizin, 'ayar.json'), 'utf8')); } catch { return {}; }
}

function ayarYaz(ayar) {
  fs.mkdirSync(AYAR_DIZINI, { recursive: true });
  fs.writeFileSync(AYAR_DOSYASI, JSON.stringify(ayar, null, 2), { mode: 0o600 });
}

// Cloudflare'deki sunucunun kapısı: her istek kapı anahtarını taşır (ayar.cf_erisim; sunucu/src/index.js kapidanGecer).
const erisimBasliklari = ayar => ayar?.cf_erisim?.id && ayar.cf_erisim.gizli
  ? { 'x-kopru-kapi-id': ayar.cf_erisim.id, 'x-kopru-kapi': ayar.cf_erisim.gizli } : {};

function gelenKlasoru(ayar) {
  return ayar.gelen || kok.gelenVarsayilan();
}

class Istemci {
  // dizin: ayarın okunduğu köprü dizini. Aynı süreç birden çok cihaz adına konuşabilir (servis), anahtar hep kendi dizininden okunur.
  constructor(ayar = ayarOku(), dizin = AYAR_DIZINI) {
    this.ayar = ayar;
    this.dizin = dizin;
    if (!ayar.sunucu || !ayar.anahtar || !ayar.cihaz) throw new Error('Cihaz Köprüsü kurulmamış: VS Code\'da "Köprü: Kur" komutunu çalıştırın.');
    this.taban = ayar.sunucu.replace(/\/+$/, '');
    this.cihaz = ayar.cihaz;
  }

  async istek(yontem, yol, govde, ekBaslik = {}) {
    // Anahtar her istekte dosyadan okunur: değiştirildiğinde pencere yeniden yüklenmeden geçerli olur.
    const dosya = ayarOku(this.dizin);
    const anahtar = dosya.sunucu === this.ayar.sunucu && dosya.anahtar ? dosya.anahtar : this.ayar.anahtar;
    const basliklar = { authorization: `Bearer ${anahtar}`, ...erisimBasliklari(dosya.sunucu === this.ayar.sunucu ? dosya : this.ayar), ...ekBaslik };
    let veri = govde;
    if (govde && !Buffer.isBuffer(govde)) { veri = JSON.stringify(govde); basliklar['content-type'] = 'application/json'; }
    const y = await fetch(this.taban + yol, { method: yontem, headers: basliklar, body: veri });
    if (!y.ok) {
      const metin = await y.text();
      let mesaj = metin, kod;
      try { const j = JSON.parse(metin); mesaj = j.hata || metin; kod = typeof j.kod === 'string' ? j.kod : undefined; } catch {}
      throw Object.assign(new Error(`${y.status} ${mesaj}`), { durum: y.status, ...(kod ? { kod } : {}) });
    }
    return y;
  }

  async json(yontem, yol, govde) { return (await this.istek(yontem, yol, govde)).json(); }

  nabiz() { return this.json('POST', '/nabiz', { cihaz: this.cihaz, platform: process.platform }); }
  kullanim() { return this.json('GET', '/kullanim'); }
  // secim: seçim için yuva başına bilinen klasör adları da gelsin (mcp/isci-sec.js sec, dosya puanı).
  // kullanici: masaüstünde etkin kullanıcı (görev listesi ona göre süzülür); yoksa sunucu yuvanın yerel kullanıcısını alır.
  // Yanıttaki yerel (bu yuvanın kullanıcısı) saklanır: görev imzası onu da kapsar (gorevGonder).
  // Mac içi görevler yerel depodan gelir ve listeye katılır; sunucu kapalıyken (ağ ya da 5xx) son bilinen durum önbellekten verilir.
  async durum(since = 0, { secim = false, kullanici } = {}) {
    let d;
    try {
      if (this.yerelModu && yerelGorev.etkin()) throw new Error('yerel');
      d = await this.json('GET', `/durum?cihaz=${encodeURIComponent(this.cihaz)}&since=${since}${secim ? '&secim=1' : ''}${kullanici ? `&kullanici=${encodeURIComponent(kullanici)}` : ''}`);
    } catch (e) {
      // yerelModu: servisin hızlı yerel turu sunucuya hiç gitmez. Ağ hatası ya da 5xx: sunucu kapalı, son bilinen durum önbellekten.
      const cevrimdisi = this.yerelModu || !/^\d{3} /.test(e.message) || /^5\d\d /.test(e.message);
      if (!cevrimdisi || !yerelGorev.etkin()) throw e;
      d = { otomatik: false, cihazlar: [], ...(yerelGorev.onbellekOku() || {}), simdi: Date.now(), gorevler: [], dosyalar: [], cevrimdisi: true };
    }
    if (typeof d?.yerel === 'string') this.yerel = d.yerel;
    if (!yerelGorev.etkin()) return d;
    if (!d.cevrimdisi) {
      yerelGorev.onbellekYaz(d);
      // Telefon iptali sunucu satırından gelir: yerele uygulanır, sunucu satırı listeden çıkar (yerel kayıt gösterilir).
      // Telefonda "Reddet" de aynı yoldan iner (görev başlamasın); telefonun imzalı onayı (ekip_imza) da yerel kayda geçer.
      for (const g of d.gorevler || []) {
        if (!yerelGorev.yerelKimlik(g.id)) continue;
        if (g.durum === 'iptal' || g.durum === 'reddedildi') yerelGorev.iptalUygula(g.id, g.durum);
        else if (g.ekip_imza && g.durum === 'bekliyor') yerelGorev.imzaUygula(g.id, g.ekip_imza, g.olusma);
      }
      yerelAyna.bosalt(this).catch(() => {});
    }
    const yerelListe = yerelGorev.liste(this.cihaz, { since, kullanici: kullanici || this.yerel }).map(({ ayna, ...g }) => g);
    d.gorevler = [...(d.gorevler || []).filter(g => !yerelGorev.yerelKimlik(g.id)), ...yerelListe].sort((a, b) => a.guncel - b.guncel);
    return d;
  }
  gorev(id) {
    if (yerelGorev.yerelKimlik(id)) { const k = yerelGorev.getir(id); if (!k) return Promise.reject(new Error('404 görev yok')); const { ayna, ...g } = k; return Promise.resolve(g); }
    return this.json('GET', `/gorev/${encodeURIComponent(id)}`);
  }

  // Ekip anahtarıyla imzalanır: alıcı kendi makinelerinden geldiğini doğrulayıp onaysız başlatabilir.
  // secim: { hesap, makine, sabit, neden, nedenler } gönderenin seçimi; hesap ve sabit imzaya girer, makine ve neden yalnız gösterim.
  // kullanici: görevin sahibi (masaüstünde etkin kullanıcı); verilmezse bu yuvanın yerel kullanıcısı (son durum yanıtından).
  gorevGonder({ kime, baslik, metin, proje, kutuphane, model, efor, gerekenler, secim, kullanici, kaynak, ekBekle }) {
    // Alanlar sunucunun sakladığı biçime getirilir (kırpma, uzunluk) ki alıcıdaki imza denetimi tutsun.
    const gerek = gerekenlerTemizle(gerekenler);
    const g = { kimden: this.cihaz, kime, baslik: String(baslik || '').trim().slice(0, 200), metin: String(metin || '').trim().slice(0, 50000), proje: String(proje || '').slice(0, 200) || null, kutuphane: kutuphane?.length ? JSON.stringify([...new Set(kutuphane)]) : null,
      model: MODELLER.includes(model) ? model : null, efor: EFORLAR.includes(efor) ? efor : null, gerekenler: gerek.length ? JSON.stringify(gerek) : null,
      kullanici: kullanici || this.yerel || null, hesap: secim?.hesap || null, sabit: secim?.sabit ? 1 : null,
      kaynak: ['havuz', 'rutin', 'devir'].includes(kaynak) ? kaynak : 'devir' };
    if (yerelGorev.yerelMi(this.cihaz, kime)) {
      const imza = ekip.gorevImzala(ayarOku(this.dizin), g) || null;
      const k = yerelGorev.olustur({ ...g, kutuphane: g.kutuphane, ekip_imza: imza, makine: secim?.makine, neden: secim?.neden, nedenler: secim?.nedenler, ekBekle });
      yerelAyna.yaz(this, k).catch(() => {});
      return Promise.resolve({ id: k.id });
    }
    const yer = secim ? { hesap: secim.hesap || undefined, makine: secim.makine || undefined, sabit: secim.sabit ? 1 : undefined, neden: secim.neden || undefined, nedenler: secim.nedenler || undefined } : {};
    return this.json('POST', '/gorev', { ...g, kutuphane: kutuphane?.length ? JSON.parse(g.kutuphane) : undefined, gerekenler: gerek.length ? gerek : undefined, kullanici: g.kullanici || undefined, ekip_imza: ekip.gorevImzala(ayarOku(this.dizin), g) || undefined, ...yer });
  }

  // --- Kütüphane (kategorili MD talimatları; kişi başı, sunucu/src/kutuphane.js) ---
  // Kimin kütüphanesi: kutup = { kullanici } (MCP: oturumun sahibi KOPRU_KULLANICI; senkron: kaynağın sahibi) ya da
  // { gorev } / { komut } (işçi o işin eklerini alır; kayıtlar işin sahibine göre süzülür). Boşsa sunucu yuvanın yerel
  // kullanıcısını alır. Sunucu, yerel kullanıcıya uymayan kullanici'yi 403 ile reddeder (başkasınınkine düşmez).
  // arka: 1 makinenin kendi işidir (servis senkronu, sahibi kayıtlı MCP oturumu): etkin kullanıcı başkası olsa da
  // yönetici sahibin işi sürer (sunucu makineKutuphaneKullanicisi). Masaüstü ekranı bayraksız, etkin kişiyle sorar.
  kutupSorgu(ek = '', kutup = this.kutup) {
    const p = new URLSearchParams(ek);
    for (const a of ['kullanici', 'gorev', 'komut', 'arka']) if (kutup?.[a]) p.set(a, String(kutup[a]));
    const q = p.toString();
    return q ? `?${q}` : '';
  }
  kutuphane(kutup) { return this.json('GET', `/kutuphane${this.kutupSorgu('', kutup)}`); }
  // Ad, kategori ve içerikte sunucu araması: en çok 50 sonuç, içerikte bulunan yerden parça (eslesme).
  kutuphaneAra(q, kutup) { return this.json('GET', `/kutuphane${this.kutupSorgu({ q: String(q || '').slice(0, 100) }, kutup)}`); }
  // Kategori başına belge sayısı ve son eşitleme (eski sunucuda yoksa liste üzerinden hesaplanır).
  async kutuphaneOzet() {
    try { return await this.json('GET', `/kutuphane/ozet${this.kutupSorgu()}`); } catch (e) { if (!/^404 /.test(e.message)) throw e; }
    const m = new Map();
    for (const k of await this.kutuphane()) {
      const p = parcaAdi(k.ad), x = m.get(k.kategori) || { kategori: k.kategori, sayi: 0, kayit: 0, boyut: 0 };
      if (!p || p.i === 1) x.sayi++;
      x.kayit++; x.boyut += k.boyut || 0;
      m.set(k.kategori, x);
    }
    const kategoriler = [...m.values()].sort((a, b) => a.kategori.localeCompare(b.kategori));
    return { belge: kategoriler.reduce((t, x) => t + x.sayi, 0), kayit: kategoriler.reduce((t, x) => t + x.kayit, 0), kategoriler, esitlendi: null };
  }
  // degisiklik: turda yazılan kayıt (sunucu varsa tek canlı haber verir); kismi: damga değişmesin.
  kutuphaneEsitlendi(ek = {}) { return this.json('POST', `/kutuphane/esitlendi${this.kutupSorgu()}`, ek); }
  // Göçten önceki kayıtların Türkçe arama sütununu doldurur (en çok 50 kayıt). Döner: { dolduruldu, kalan }.
  kutuphaneAraDoldur() { return this.json('POST', '/kutuphane/ara-doldur', {}); }
  kutuphaneKaydi(id, kutup) { return this.json('GET', `/kutuphane/${encodeURIComponent(id)}${this.kutupSorgu('', kutup)}`); }
  // Kaydın sahibi yazan kişidir (kutup.kullanici; yoksa yuvanın yerel kullanıcısı) ve imzaya girer; sunucu da aynı kişiyi
  // yazar (kullanici sorguda açıkça gider: yerel kullanıcı değişmişse sunucu reddeder, kayıt başkasına geçmez).
  // paylasilan: kayıt öbür kullanıcılara da görünür (varsayılan özel).
  // paylasilan verilmezse (senkron, paylaşımı söylemeyen MCP çağrısı) var olan kaydın paylaşımı korunur.
  async kutuphaneYaz({ id, kategori, ad, icerik, paylasilan }) {
    let kullanici = this.kutup?.kullanici || this.yerel;
    if (!kullanici) { await this.durum(Date.now()).catch(() => {}); kullanici = this.yerel || 'yerel'; }
    if (paylasilan === undefined && id) paylasilan = !!(await this.kutuphaneKaydi(id).catch(() => null))?.paylasilan;
    const imza = ekip.kayitImzala(ayarOku(this.dizin), { kategori, ad, icerik, kullanici, paylasilan });
    return this.json('POST', `/kutuphane${this.kutupSorgu('', { ...this.kutup, kullanici })}`, { id, kategori, ad, icerik, paylasilan: paylasilan ? true : undefined, imza });
  }
  kutuphaneSil(id) { return this.json('POST', `/kutuphane/${encodeURIComponent(id)}/sil${this.kutupSorgu()}`, {}); }

  // Görevin başvurduğu kayıtları getirir ve imzasını doğrular. Döner: [{ kategori, ad, icerik }] ve
  // doğrulanamayanların adları (bunlar göreve eklenmez). Parçalı kaydın bir parçası verilmişse bütün
  // parçaları sırayla eklenir (telefon ve MCP yalnız ilk parçayı gönderir).
  // is: kayıtları isteyen iş; { id, kullanici } görev, { komut, kullanici } telefon komutu, { kullanici } yalnız kişi.
  // Kayıt işin sahibine görünmüyorsa (başkasının özel kaydı) imzası tutsa da eklenmez: sunucu süzer, burada imzalı
  // sahip ve paylasilan ile yeniden denetlenir (sunucuya güvenilmez).
  async kutuphaneMetinleri(liste, is = null) {
    const kimlikler = typeof liste === 'string' ? JSON.parse(liste) : (liste || []);
    const ayar = ayarOku(this.dizin), gecerli = [], gecersiz = [];
    const kutup = is?.id ? { gorev: is.id } : is?.komut ? { komut: is.komut } : is?.kullanici ? { kullanici: is.kullanici } : this.kutup;
    let sahip = is ? is.kullanici || 'yerel' : this.kutup?.kullanici || this.yerel || null;
    // Oturum sahibi bilinmiyorsa (KOPRU_KULLANICI vermeyen istemci) sunucunun kullandığı yerel kullanıcı alınır: süzme
    // yalnız sunucuya kalmasın.
    if (!sahip) { await this.durum(Date.now()).catch(() => {}); sahip = this.yerel || 'yerel'; }
    // Kişinin kütüphanesine erişim reddi (403) yutulmaz: kayıtlar "bulunamadı" sayılıp sessizce düşmesin.
    const tum = await this.kutuphane(kutup).catch(e => { if (/^403 /.test(e.message)) throw e; return []; });
    for (const { id, eksik } of parcalariGenislet(kimlikler, Array.isArray(tum) ? tum : [])) {
      if (eksik) { gecersiz.push({ ad: `${eksik} (bulunamadı)` }); continue; }
      try {
        const k = await this.kutuphaneKaydi(id, kutup);
        (ekip.kayitGecerli(ayar, this.dizin, k) && (!sahip || ekip.kayitGorunur(k, sahip)) ? gecerli : gecersiz).push(k);
      } catch { gecersiz.push({ ad: id }); }
    }
    return { gecerli, gecersiz: gecersiz.map(k => (k.kategori ? `${k.kategori}/${k.ad}` : k.ad)) };
  }

  // --- Rutinler (zamanı gelince kendiliğinden görev olan işler; sunucu/src/rutin.js) ---
  rutinler() { return this.json('GET', '/rutin'); }
  rutin(id) { return this.json('GET', `/rutin/${encodeURIComponent(id)}`); }
  // Kayıt ekip anahtarıyla imzalanır; işçi bu imzayı doğrulamadan rutin görevini onaysız başlatmaz.
  rutinYaz(g) {
    const ayar = ayarOku(this.dizin);
    if (!ekip.ekipVar(ayar)) throw new Error('Ekip anahtarı yok: rutin imzalanamaz.');
    const r = rutinTemizle({ ...g, id: g.id || crypto.randomBytes(8).toString('hex') });
    return this.json('POST', '/rutin', { ...r, imza: ekip.rutinImzala(ayar, r) });
  }
  async rutinAcKapat(id, acik) {
    const r = { ...(await this.rutin(id)), acik: !!acik };
    return this.json('POST', `/rutin/${encodeURIComponent(id)}/acik`, { acik: !!acik, imza: ekip.rutinImzala(ayarOku(this.dizin), rutinTemizle(r)) });
  }
  rutinSil(id) { return this.json('POST', `/rutin/${encodeURIComponent(id)}/sil`, {}); }
  rutinCalistir(id) {
    const tetik = Date.now();
    return this.json('POST', `/rutin/${encodeURIComponent(id)}/calistir`, { tetik, imza: ekip.rutinCalistirImzala(ayarOku(this.dizin), id, tetik) || undefined });
  }

  // Görev onaysız başlasın mı (mcp/ekip.js otomatikBaslasinMi); rutin görevinde rutin kaydı sunucudan alınır.
  async otomatikMi(g, durum) {
    if (!durum?.otomatik) return false;
    let rutin = null;
    if (g.rutin) { try { rutin = await this.rutin(JSON.parse(g.rutin).id); } catch {} }
    return ekip.otomatikBaslasinMi(ayarOku(this.dizin), this.dizin, g, durum, rutin);
  }

  // Ekli Mac içi görev: ekler yüklendi, alıcı başlatabilir (gorevGonder ekBekle ile açılmıştı). Sunucu görevinde gerekmez.
  gorevEkHazir(id) {
    if (yerelGorev.yerelKimlik(id)) { try { yerelGorev.ekHazir(id); } catch (e) { return Promise.reject(e); } }
    return Promise.resolve({ ok: true });
  }

  // ek: "basladi" isteğine kural E1 alanları (kendi kipi, yerel/kural-e.js baslatEki: { abonelik, sinir }); Mac içi
  // görevde (sunucuya gitmez) kullanılmaz, yerel sayım servis kapısındadır.
  gorevGuncelle(id, durum, rapor, ek) {
    if (yerelGorev.yerelKimlik(id)) {
      try { const { kayit, degisti } = yerelGorev.guncelle(id, this.cihaz, durum, rapor); if (degisti) yerelAyna.yaz(this, kayit).catch(() => {}); return Promise.resolve({ ok: true }); } catch (e) { return Promise.reject(e); }
    }
    return this.json('POST', `/gorev/${encodeURIComponent(id)}`, { ...(ek && typeof ek === 'object' ? ek : {}), cihaz: this.cihaz, durum, rapor });
  }

  // Görevi yürüten servisin nabzı: sunucu görevi takılı saymaz, ilerleme "basladi" iken raporda görünür.
  // oturum: görevi yürüten Claude oturumu (sunucu oturumu görevin sahibine bağlar).
  gorevNabiz(id, ilerleme, oturum) {
    if (yerelGorev.yerelKimlik(id)) {
      try { const k = yerelGorev.nabiz(id, this.cihaz, ilerleme, oturum); if (k.ayna.bekleyen) yerelAyna.yaz(this, k).catch(() => {}); return Promise.resolve({ ok: true }); } catch (e) { return Promise.reject(e); }
    }
    return this.json('POST', `/gorev/${encodeURIComponent(id)}/nabiz`, { cihaz: this.cihaz, ilerleme, ...(oturum ? { oturum } : {}) });
  }

  // İşçinin GERÇEKTEN kullandığı model (Gemini CLI, Codex, OpenCode ya da Claude'un çözdüğü model id'si): görev kaydının
  // model alanına yazılır, arayüzdeki işçi satırı gerçek adı gösterir. Bilinmiyorsa çağrılmaz (uydurma yok).
  gorevModeli(id, model) {
    if (yerelGorev.yerelKimlik(id)) { try { yerelGorev.modelYaz(id, this.cihaz, model); return Promise.resolve({ ok: true }); } catch (e) { return Promise.reject(e); } }
    return this.json('POST', `/gorev/${encodeURIComponent(id)}/model`, { cihaz: this.cihaz, model });
  }

  // --- Tek bildirim merkezi (bütün cihazlar; sunucu/src/bildirim.js) ---
  kullanici() { return this.kutup?.kullanici || this.yerel || null; }
  bildirimler(secenek = {}) {
    const q = new URLSearchParams({ cihaz: this.cihaz });
    const k = secenek.kullanici || this.kullanici();
    if (k) q.set('kullanici', k);
    if (secenek.dil) q.set('dil', secenek.dil);
    if (secenek.filtreCihaz) q.set('filtre_cihaz', secenek.filtreCihaz);
    if (secenek.tur) q.set('tur', secenek.tur);
    if (secenek.okunmamis) q.set('okunmamis', '1');
    if (secenek.limit) q.set('limit', String(secenek.limit));
    return this.json('GET', `/bildirimler?${q}`);
  }
  bildirimOku(govde = {}) {
    const k = govde.kullanici || this.kullanici();
    return this.json('POST', '/bildirim/oku', { ...govde, ...(k ? { kullanici: k } : {}) });
  }
  bildirimOnay(govde = {}) {
    const k = govde.kullanici || this.kullanici();
    return this.json('POST', '/bildirim/onay', { ...govde, ...(k ? { kullanici: k } : {}) });
  }

  // Dosya ya da klasör gönderir. Klasörde göreli yollar korunur, ortak bir grup adı verilir.
  // Alıcı Tailscale'de çevrimiçiyse dosyalar ona doğrudan gider (boyut sınırı yok); olmazsa R2 üzerinden.
  // baglantiIzle: klasördeki dosyaya giden sembolik bağlantılar da gönderilir (yalnız kendi kurduğu
  // klasörler için; bkz. mcp/premiere.js). Varsayılan kapalı: gizli yol denetimi atlanmasın.
  async dosyaGonder(kime, kaynak, { gorev, ilerleme, baglantiIzle } = {}) {
    const tam = path.resolve(kaynak);
    const st = fs.statSync(tam);
    const liste = st.isDirectory()
      ? dosyalariTopla(tam, baglantiIzle).map(f => ({ yol: f, ad: path.basename(tam) + '/' + path.relative(tam, f).split(path.sep).join('/') }))
      : [{ yol: tam, ad: path.basename(tam) }];
    let adres = await this.dogrudanAdres(kime).catch(() => null);
    const buyuk = liste.filter(d => fs.statSync(d.yol).size > AZAMI_BOYUT);
    if (buyuk.length && !adres) throw new Error(`100 MB sınırını aşan dosya: ${buyuk.map(d => d.ad).join(', ')}`);
    const grup = st.isDirectory() ? path.basename(tam) : null;
    const sonuc = [];
    for (const [i, d] of liste.entries()) {
      ilerleme?.(i, liste.length, d.ad);
      // Gizli yollu dosyaları alıcı doğrudan kabul etmez (yerel/dogrudan.js); onlar R2'den gider.
      if (adres && !d.ad.split('/').some(p => p.startsWith('.'))) {
        try { sonuc.push(await this.dogrudanGonder(adres, kime, d, { grup, gorev })); continue; }
        catch (e) {
          // Alıcı yalnız bu dosyayı reddettiyse (400) diğerleri doğrudan denenir; bağlantı ya da kimlik
          // sorunuysa kalan dosyalar beklemeden R2'den gider.
          if (e.durum !== 400) adres = null;
          if (buyuk.includes(d)) throw new Error(`${d.ad} doğrudan gönderilemedi (${e.message}); 100 MB sınırını aştığı için sunucudan da gidemez`);
        }
      }
      if (buyuk.includes(d)) throw new Error(`100 MB sınırını aşan dosya: ${d.ad}`);
      const q = new URLSearchParams({ kimden: this.cihaz, kime, ad: d.ad });
      if (grup) q.set('grup', grup);
      if (gorev) q.set('gorev', gorev);
      const y = await this.istek('PUT', `/dosya?${q}`, fs.readFileSync(d.yol), { 'content-type': 'application/octet-stream' });
      sonuc.push({ ...(await y.json()), ad: d.ad });
    }
    return sonuc;
  }

  // Alıcının Tailscale adresi: sunucudaki cihaz listesinden, yalnız cihaz çevrimiçiyse ve ekip anahtarı varsa.
  async dogrudanAdres(kime) {
    if (!ekip.ekipVar(ayarOku(this.dizin))) return null;
    // since en büyük: görev ve dosya listesi boş gelir, yalnız cihazlar.
    const r = await this.durum(Number.MAX_SAFE_INTEGER);
    const c = (r.cihazlar || []).find(c => c.ad === kime);
    return c && TAILSCALE_IP.test(c.tailscale || '') && (r.simdi || Date.now()) - c.son < CEVRIMICI_MS ? c.tailscale : null;
  }

  // Tek dosyayı alıcının dinleyicisine (yerel/dogrudan.js) akıtır; ekip anahtarıyla imzalıdır, alıcı
  // sha256'yı denetler. Sonra sunucuya "alındı" kaydı düşülür: alıcının panelinde ve telefonda görünür,
  // R2'ye hiç yüklenmez. Bağlantı 3 sn'de kurulmazsa hata (çağıran R2'ye döner).
  async dogrudanGonder(adres, kime, d, { grup, gorev } = {}) {
    const boyut = fs.statSync(d.yol).size;
    const ust = { kimden: this.cihaz, kime, dosya: d.ad, gorev: gorev || null, boyut, sha256: await dosyaOzeti(d.yol), zaman: Date.now() };
    const imza = ekip.dogrudanImzala(ayarOku(this.dizin), ust);
    if (!imza) throw new Error('ekip anahtarı yok');
    await new Promise((tamam, ret) => {
      // agent: false → her aktarım yeni bağlantı; "connect" olayı bağlantı süresini ölçer.
      const istek = http.request({ host: adres, port: DOGRUDAN_PORT, method: 'PUT', path: '/dosya', agent: false, headers: {
        'content-type': 'application/octet-stream', 'content-length': boyut,
        'x-kopru-ust': Buffer.from(JSON.stringify(ust)).toString('base64url'), 'x-kopru-imza': imza,
      } });
      const baglanti = setTimeout(() => istek.destroy(new Error('bağlantı zaman aşımı')), 3000);
      istek.on('socket', s => s.once('connect', () => clearTimeout(baglanti)));
      istek.setTimeout(60000, () => istek.destroy(new Error('aktarım durdu')));
      istek.on('error', e => { clearTimeout(baglanti); ret(e); });
      istek.on('response', y => {
        let metin = '';
        y.setEncoding('utf8');
        y.on('data', p => { metin += p; });
        y.on('end', () => {
          if (y.statusCode === 200) return tamam();
          let mesaj = metin;
          try { mesaj = JSON.parse(metin).hata || metin; } catch {}
          ret(Object.assign(new Error(`${y.statusCode} ${mesaj}`.trim()), { durum: y.statusCode }));
        });
      });
      fs.createReadStream(d.yol).on('error', e => istek.destroy(e)).pipe(istek);
    });
    // Dosya alıcıda; sunucu kaydı tutmazsa yalnız uyarı (aktarım geri alınmaz).
    const kayit = await this.json('POST', '/dosya/dogrudan', { kime, ad: d.ad, grup: grup || undefined, gorev: gorev || undefined, boyut })
      .catch(e => ({ uyari: `sunucuya kaydedilemedi: ${e.message}` }));
    return { ...kayit, ad: d.ad, dogrudan: true };
  }

  // Gelen dosyayı indirir ve sunucudan sildirir. Görev ekleri görev klasörüne iner.
  async dosyaIndir(kayit, hedefKok = gelenKlasoru(this.ayar)) {
    if (!/^[\w-]{1,64}$/.test(String(kayit.id))) throw new Error('dosya kaydı geçersiz');
    const son = gelenYolu(hedefKok, { kimden: kayit.kimden, gorev: kayit.gorev, ad: kayit.ad, ek: kayit.id });
    const y = await this.istek('GET', `/dosya/${encodeURIComponent(kayit.id)}`);
    fs.writeFileSync(son, Buffer.from(await y.arrayBuffer()), { flag: 'wx' });
    await this.json('POST', `/dosya/${kayit.id}/alindi`, { cihaz: this.cihaz });
    return son;
  }

  // --- Kullanıcı eşitleme ve uzak oturumlar (sunucu/src/kullanici-esitleme.js) ---
  kullaniciAyarOku(kullanici) {
    const q = new URLSearchParams({ cihaz: this.cihaz });
    if (kullanici) q.set('kullanici', kullanici);
    return this.json('GET', `/kullanici/ayar?${q}`);
  }
  kullaniciAyarYaz({ kullanici, duzen, tercihler } = {}) {
    return this.json('POST', '/kullanici/ayar', { cihaz: this.cihaz, ...(kullanici ? { kullanici } : {}), ...(duzen !== undefined ? { duzen } : {}), ...(tercihler !== undefined ? { tercihler } : {}) });
  }
  // Kaldığın işler (sunucu/src/devam.js): devam kayıtları kullanıcıya bağlı; not ve döküm Drive'da.
  devamListe(kullanici) {
    const q = new URLSearchParams({ cihaz: this.cihaz });
    if (kullanici) q.set('kullanici', kullanici);
    return this.json('GET', `/devam?${q}`);
  }
  devamYaz(kayit = {}) { return this.json('POST', '/devam', { ...kayit, cihaz: this.cihaz }); }
  devamAl(oturum, kullanici) { return this.json('POST', `/devam/${encodeURIComponent(String(oturum))}/al`, { cihaz: this.cihaz, ...(kullanici ? { kullanici } : {}) }); }
  devamBitir(oturum, kullanici) { return this.json('POST', `/devam/${encodeURIComponent(String(oturum))}/bitir`, { cihaz: this.cihaz, ...(kullanici ? { kullanici } : {}) }); }
  uzakOturumlar(kullanici) {
    const q = new URLSearchParams({ cihaz: this.cihaz });
    if (kullanici) q.set('kullanici', kullanici);
    return this.json('GET', `/oturumlar?${q}`);
  }
  uzakOturumDetay(id, { kullanici, sonra = 0 } = {}) {
    const q = new URLSearchParams({ cihaz: this.cihaz });
    if (kullanici) q.set('kullanici', kullanici);
    if (sonra) q.set('sonra', String(sonra));
    return this.json('GET', `/oturum/${encodeURIComponent(id)}?${q}`);
  }
  _ekipKomutPaketi(alanlar) {
    const ayar = ayarOku(this.dizin);
    const id = crypto.randomBytes(8).toString('hex');
    const n = { v: 2, id, zaman: Date.now(), kimden: this.cihaz, ...alanlar };
    const mac = ekip.komutImzala(ayar, n);
    return mac ? { id, niyet: JSON.stringify(n), imza: `ekip:${mac}` } : { id };
  }
  uzakOturumGecmisIste(id, { hedefCihaz, kullanici } = {}) {
    const p = this._ekipKomutPaketi({ tur: 'gecmis', cihaz: hedefCihaz || null, kullanici: kullanici || null, oturum: id });
    return this.json('POST', `/oturum/${encodeURIComponent(id)}/gecmis`, { cihaz: this.cihaz, ...(kullanici ? { kullanici } : {}), ...p });
  }
  uzakOturumAdYaz(id, ad, { hedefCihaz, kullanici } = {}) {
    const p = this._ekipKomutPaketi({ tur: 'ad', cihaz: hedefCihaz || null, kullanici: kullanici || null, oturum: id, ad });
    return this.json('POST', `/oturum/${encodeURIComponent(id)}/ad`, { cihaz: this.cihaz, ad, ...(kullanici ? { kullanici } : {}), ...p });
  }
  uzakOturumSurdur(id, { metin, hedefCihaz, kullanici, model, efor, chrome, yer = 'arka' } = {}) {
    const p = this._ekipKomutPaketi({ tur: 'surdur', cihaz: hedefCihaz || null, kullanici: kullanici || null, oturum: id, metin, yer, model: model || null, efor: efor || null, chrome: !!chrome });
    return this.json('POST', `/oturum/${encodeURIComponent(id)}/surdur`, { cihaz: this.cihaz, metin, yer, model: model || null, efor: efor || null, chrome: !!chrome, ...(kullanici ? { kullanici } : {}), ...p });
  }
}

// Gelen dosyanın yazılacağı yol (dosyaIndir ve doğrudan aktarım ortak kullanır). Gönderen adı, görev
// kimliği ve dosya yolu dışarıdan gelir: hedef klasörün dışına çıkamaz, var olan dosyanın üzerine
// yazmaz, yol üzerindeki sembolik bağlantıyı izlemez. Klasörü kurar.
// Aynı adla daha önce gelen dosya korunur: yenisi "<ad>-<ek>.<uzantı>" olur.
// Windows'ta adın her parçası ad süzgecinden geçer (mcp/dosya-adi.js: NTFS akışı, aygıt adı, sonda nokta/boşluk,
// 8.3 kısa ad); geçmeyen dosya alınmaz. Ters bölü de ayraçtır (Windows'ta klasör ayırır).
function gelenYolu(hedefKok, { kimden, gorev, ad, ek }, platform = process.platform) {
  const temiz = s => String(s || '').replace(/[^\p{L}\p{N} _-]/gu, '').trim();
  kimden = temiz(kimden); gorev = temiz(gorev);
  if (!kimden) throw new Error('dosya kaydı geçersiz');
  const parcalar = String(ad || '').split(platform === 'win32' ? /[\\/]/ : '/').filter(s => s && s !== '..' && s !== '.');
  if (!parcalar.length) throw new Error('dosya adı geçersiz');
  // Gönderen adı da klasör adı olur ("CON", "NUL", "COM1" gönderen aygıta yazdırır).
  if (platform === 'win32' && [kimden, ...parcalar].some(p => windowsKorunanAdMi(p) || kisaAdMi(p))) throw new Error('dosya adı geçersiz');
  const kok = path.resolve(hedefKok);
  const hedef = path.resolve(kok, kimden, gorev ? `gorev-${gorev}` : '', ...parcalar);
  if (!hedef.startsWith(kok + path.sep)) throw new Error('dosya yolu gelen klasörünün dışında');
  fs.mkdirSync(path.dirname(hedef), { recursive: true, mode: 0o700 });
  if (!fs.realpathSync(path.dirname(hedef)).startsWith(fs.realpathSync(kok) + path.sep)) throw new Error('dosya yolu sembolik bağlantıyla dışarı çıkıyor');
  const uz = path.extname(hedef);
  return fs.existsSync(hedef) ? `${hedef.slice(0, hedef.length - uz.length)}-${ek}${uz}` : hedef;
}

const dosyaOzeti = yol => new Promise((tamam, ret) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(yol).on('error', ret).on('data', p => h.update(p)).on('end', () => tamam(h.digest('hex')));
});

function dosyalariTopla(kok, baglantiIzle) {
  const sonuc = [];
  for (const g of fs.readdirSync(kok, { withFileTypes: true })) {
    if (ATLANAN.has(g.name)) continue;
    const tam = path.join(kok, g.name);
    if (g.isDirectory()) sonuc.push(...dosyalariTopla(tam, baglantiIzle));
    else if (g.isFile() || (baglantiIzle && g.isSymbolicLink() && fs.statSync(tam, { throwIfNoEntry: false })?.isFile())) sonuc.push(tam);
  }
  return sonuc;
}

// Büyük dosyalar kütüphaneye "Ad (i/n)" adlı parçalar olarak yüklenir (yerel/kutuphane-senkron.js).
// "Ad (2/4)" → { temel: 'Ad', i: 2, n: 4 }; parça değilse null.
function parcaAdi(ad) {
  const m = /^(.*) \((\d+)\/(\d+)\)$/.exec(String(ad || ''));
  if (!m) return null;
  const i = Number(m[2]), n = Number(m[3]);
  return n >= 2 && i >= 1 && i <= n ? { temel: m[1], i, n } : null;
}

// Kimlikleri parçalı kayıtların bütün parçalarıyla genişletir: aynı kategori ve temel addaki
// parçalar 1'den n'e, tekrarsız; öbür kayıtların sırası korunur. liste: kutuphane() sonucu.
// Döner: [{ id }], sunucuda olmayan parça için { eksik: 'Kategori/Ad (i/n)' }.
function parcalariGenislet(kimlikler, liste) {
  const kayit = new Map(liste.map(k => [k.id, k]));
  const sonuc = [], eklenen = new Set(), gruplar = new Set();
  const ekle = id => { if (!eklenen.has(id)) { eklenen.add(id); sonuc.push({ id }); } };
  for (const id of kimlikler) {
    const k = kayit.get(id), p = k && parcaAdi(k.ad);
    if (!p) { ekle(id); continue; }
    const grup = JSON.stringify([k.kategori, p.temel, p.n]);
    if (gruplar.has(grup)) continue;
    gruplar.add(grup);
    for (let i = 1; i <= p.n; i++) {
      const ad = `${p.temel} (${i}/${p.n})`, parca = liste.find(x => x.kategori === k.kategori && x.ad === ad);
      if (parca) ekle(parca.id); else sonuc.push({ eksik: `${k.kategori}/${ad}` });
    }
  }
  return sonuc;
}

// Doğrulanmış kütüphane talimatları istemin başına konacak metin olarak; yoksa ''.
function kutuphaneOneki(kutup) {
  const satirlar = [];
  for (const k of kutup?.gecerli || []) satirlar.push(`===== Kütüphane: ${k.kategori} / ${k.ad} =====`, k.icerik.trim(), '');
  if (kutup?.gecersiz?.length) satirlar.push(`(Not: imzası doğrulanamayan kütüphane kayıtları eklenmedi: ${kutup.gecersiz.join(', ')})`, '');
  if (kutup?.gecerli?.length) satirlar.push('===== Görev =====', '');
  return satirlar.join('\n');
}

// Görev, alıcı makinedeki Claude'a bu metinle verilir.
// kutup: kutuphaneMetinleri() sonucu; doğrulanmış talimatlar görevin başına konur.
// Rutin görevinde gönderen cihaz yoktur: sonuç dosyası yönergesi verilmez.
function gorevIstemi(g, ekler = [], kutup = null) {
  const satirlar = [
    g.rutin ? `[Cihaz Köprüsü] Rutin görev #${g.id} (zamanı gelince kendiliğinden oluştu)` : `[Cihaz Köprüsü] "${g.kimden}" cihazından görev #${g.id}`,
    `Başlık: ${g.baslik}`,
  ];
  if (g.proje) satirlar.push(`Proje: ${g.proje}`);
  const gerek = gerekenlerOku(g);
  if (gerek.length) satirlar.push(`Gerekenler: ${gerek.map(gerekenAdi).join(', ')} (bu makinede kurulu oldukları için buraya geldi)`);
  const onek = kutuphaneOneki(kutup);
  if (onek) satirlar.push('', onek.trimEnd());
  satirlar.push('', g.metin, '');
  if (ekler.length) satirlar.push('Ekli dosyalar (bu makineye indirildi):', ...ekler.map(e => `- ${e}`), '');
  satirlar.push(
    `İş bitince ${kok.mcpAdi()} MCP aracıyla gorev_guncelle(id: "${g.id}", durum: "bitti", rapor: ...) çağır.`,
    'Rapora yapılanları, değişen dosyaları ve açık kalanları yaz. Yapamıyorsan durum "reddedildi" ve nedenini ver.',
  );
  if (g.rutin) satirlar.push('Raporun ilk satırı bildirimde görünür: sonucu orada tek cümleyle ver.');
  else {
    const aktarim = 'Bridg3/Ortak/aktarim/';
    satirlar.push(`Sonuç dosyası göndermen gerekirse (≤100 MB) dosya_gonder(kime: "${g.kimden}", yol: ..., gorev: "${g.id}") kullan; 100 MB üstü çıktıları Google Drive ${aktarim} klasörüne ya da taşınabilir diske bırakıp raporda yolunu yaz.`);
  }
  return satirlar.join('\n');
}

module.exports = { Istemci, ayarOku, ayarYaz, gelenKlasoru, gelenYolu, gorevIstemi, DOGRUDAN_PORT, TAILSCALE_IP, kutuphaneOneki, parcaAdi, parcalariGenislet, isciSec, sec, kimeCoz, bilinmeyenHata, gizliYuvaHata, hesapOzeti, yuvaHesabi, yuvaMakinesi, doluluk, hesapKullanimi, doluHatasi, OLCUM_ESKI_MS, erisimBasliklari, AYAR_DIZINI, ayarDizini, ATLANAN,
  GEREKENLER, gerekenlerTemizle, gerekenlerOku, yetenekEtiketleri, eksikGerekenler, yetenekOzeti };
