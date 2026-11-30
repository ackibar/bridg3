// Köprü verisi: deponun mcp/istemci.js modülüyle sunucudan okunur (cihazlar, görevler, kullanım,
// kütüphane). Sunucuya yazan yalnız dört şey vardır ve hepsi kullanıcı düğmesiyle tetiklenir:
// acil durdurma, başka cihaza görev, (kopru.js üzerinden) uzak erişim isteği ve Windows'ta tam kilit.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { t } = require('./dil');
const GORSEL_ONEK = require('../../ortak/gorsel.json').GORSEL_ONEK;

const DEPO = path.resolve(__dirname, '..', '..');
const istemci = require(path.join(DEPO, 'mcp', 'istemci.js'));
const { Istemci, ayarOku, AYAR_DIZINI, hesapOzeti, sec, kimeCoz, bilinmeyenHata, gizliYuvaHata, yuvaHesabi, yuvaMakinesi, parcaAdi, eksikGerekenler, gerekenlerTemizle } = istemci;

const CEVRIMICI_MS = 5 * 60 * 1000;
const GOREV_PENCERESI = 24 * 3600 * 1000;
const ERISIM = ['ekran'];

let _istemci = null;
function baglanti() {
  if (!_istemci) _istemci = new Istemci(ayarOku(), AYAR_DIZINI);
  return _istemci;
}
const kurulu = () => { const a = ayarOku(); return !!(a.sunucu && a.anahtar && a.cihaz); };

// "Çalışıyor · 12 adım · son: Bash: npm test" → "Bash: npm test"
const sonEylem = rapor => (/son: (.+)$/.exec(String(rapor || '')) || [])[1] || null;

// Ana ekranın verisi: yuvalar (hesap ve makine adıyla), son 24 saatin görevleri, hesap başına tek kota.
// Çalışan hesaptır ("Hesap 1", "Ek hesap", "Gemini"); makine yalnız rozettir (belgeler/cok-kullanici-tasarim.md §7).
async function ozet() {
  const ist = baglanti();
  const [d, k] = await Promise.all([ist.durum(Date.now() - GOREV_PENCERESI), ist.kullanim().catch(() => ({ kullanim: {} }))]);
  const simdi = d.simdi || Date.now(), kullanim = k.kullanim || {};
  const h = hesaplar(kullanim, d.cihazlar || [], ist.cihaz, d.hesaplar, simdi);
  const ad = yuva => yuvaAdi(h.tum, d.cihazlar || [], kullanim, yuva);
  const cihazlar = (d.cihazlar || []).map(c => ({ ad: c.ad, platform: c.platform, son: c.son, cevrimici: simdi - c.son < CEVRIMICI_MS, ben: c.ad === ist.cihaz, ...ad(c.ad) }));
  const gorevler = (d.gorevler || []).map(g => ({
    id: g.id, baslik: g.baslik, kimden: g.kimden, kime: g.kime, durum: g.durum, takili: !!g.takili,
    model: g.model, efor: g.efor, olusma: g.olusma, guncel: g.guncel, sonEylem: g.durum === 'basladi' ? sonEylem(g.rapor) : null,
    ...(!g.gizli && (String(g.baslik || '').startsWith(GORSEL_ONEK) || ['bitti', 'hata', 'reddedildi', 'iptal'].includes(g.durum)) ? { rapor: g.rapor || null, sonuc: g.sonuc || g.rapor || null } : {}),
    ...ad(g.kime), ...(g.makine ? { makine: g.makine } : {}), sabit: !!g.sabit, neden: g.neden || null, nedenler: g.nedenler || null, gizli: !!g.gizli,
  })).sort((a, b) => b.guncel - a.guncel);
  return { cihaz: ist.cihaz, ben: ad(ist.cihaz), simdi, cihazlar, gorevler, hesaplar: { liste: h.liste, bilgisiz: h.bilgisiz }, acil: acilMi() };
}

// Yuvanın hesap adı ve makinesi ("Hesap 1", "Mac"); bilinmeyen yuva kendi adıyla.
function yuvaAdi(tum, cihazlar, kullanim, yuva) {
  const c = cihazlar.find(x => x.ad === yuva);
  if (!c) return { hesap: yuva, makine: null };
  const id = yuvaHesabi(c, kullanim) || `yuva:${yuva}`;
  return { hesap: tum.find(x => x.id === id)?.ad || yuva, makine: yuvaMakinesi(c) };
}

// Hesap başına tek kart: aynı hesabın bütün yuvaları (Mac, Win…) birleşik kota. Sıra hesabın sırasıdır
// (Hesap 1, Ek hesap, Gemini); bu makinenin hesabı "ben" işaretli. Hesabı bilinmeyen yuvalar ayrı (bilgisiz).
function hesaplar(kullanim, cihazlar, ben, sunucuHesaplar, simdi = Date.now()) {
  const tum = hesapOzeti({ simdi, cihazlar, kullanim, hesaplar: sunucuHesaplar });
  const liste = tum.filter(h => h.tur !== 'bilinmiyor').map(h => ({
    id: h.id, ad: h.ad, tur: h.tur, cihazlar: h.yuvalar, makineler: h.makineler, acik: h.acik, ben: h.yuvalar.includes(ben),
    bes: h.bes, yedi: h.yedi, dolu: h.dolu, zaman: h.zaman, doluluk: h.doluluk,
  }));
  return { liste, bilgisiz: tum.filter(h => h.tur === 'bilinmiyor').map(h => h.ad), tum };
}

// Kütüphane: kategori ağacı. Parçalı kayıtlar ("Ad (i/n)") tek satır olur.
async function kutuphane() {
  return kutuphaneAgaci(await baglanti().kutuphane());
}
function kutuphaneAgaci(kayitlar) {
  const satirlar = [], gruplar = new Map();
  for (const k of kayitlar || []) {
    const p = parcaAdi(k.ad);
    if (!p) { satirlar.push({ id: k.id, kategori: k.kategori || 'Genel', ad: k.ad, boyut: k.boyut || 0, guncel: k.guncel, parca: 0 }); continue; }
    const anahtar = `${k.kategori}\n${p.temel}\n${p.n}`;
    let g = gruplar.get(anahtar);
    if (!g) { g = { id: k.id, kategori: k.kategori || 'Genel', ad: p.temel, boyut: 0, guncel: 0, parca: p.n, ilk: 99, idler: [] }; gruplar.set(anahtar, g); satirlar.push(g); }
    g.boyut += k.boyut || 0; g.guncel = Math.max(g.guncel, k.guncel || 0); g.idler[p.i - 1] = k.id;
    if (p.i < g.ilk) { g.ilk = p.i; g.id = k.id; }
  }
  for (const g of gruplar.values()) delete g.ilk;
  satirlar.sort((a, b) => a.kategori.localeCompare(b.kategori, 'tr') || a.ad.localeCompare(b.ad, 'tr'));
  return satirlar;
}
// Ad, kategori ve içerikte sunucu araması (GET /kutuphane?q=, ilk 50). Bulunan kimlikler ağaç satırlarına
// eşlenir: parçalı belgenin herhangi bir parçası bulunduysa belge tek satır döner, içerik parçası (eslesme) ile.
async function kutuphaneAra(q) {
  const s = String(q || '').trim().slice(0, 100);
  if (!s) return [];
  const ist = baglanti();
  const [liste, bulunan] = await Promise.all([ist.kutuphane(), ist.kutuphaneAra(s)]);
  return kutuphaneEslestir(kutuphaneAgaci(liste), bulunan);
}
function kutuphaneEslestir(satirlar, bulunan) {
  if (!Array.isArray(bulunan) || bulunan.length > 50) return []; // eski sunucu q'yu tanımaz, bütün listeyi döner
  const harita = new Map(satirlar.flatMap(s => (s.idler?.length ? s.idler.filter(Boolean) : [s.id]).map(id => [id, s])));
  const sonuc = new Map();
  for (const k of bulunan) {
    const s = harita.get(k.id);
    if (s && (!sonuc.has(s) || (k.eslesme && !sonuc.get(s).eslesme))) sonuc.set(s, { ...s, eslesme: k.eslesme || null });
  }
  return [...sonuc.values()];
}
// Kaydın içeriği; parçalıysa bütün parçalar sırayla birleşir (parçaların art arda eklenmesi metnin kendisidir).
async function kutuphaneKaydi(idler) {
  const l = (Array.isArray(idler) ? idler : [idler]).filter(id => /^[\w-]{1,64}$/.test(String(id)));
  const kayitlar = [];
  for (const id of l) {
    kayitlar.push(await baglanti().kutuphaneKaydi(id));
  }
  return { kategori: kayitlar[0]?.kategori, ad: kayitlar[0] ? (parcaAdi(kayitlar[0].ad)?.temel || kayitlar[0].ad) : '', icerik: kayitlar.map(k => k.icerik || '').join('') };
}

async function sunucuDurumu() {
  const a = ayarOku();
  if (!a.sunucu) return { kurulu: false };
  const bas = Date.now();
  try { await baglanti().istek('GET', '/saglik'); return { kurulu: true, sunucu: a.sunucu, cihaz: a.cihaz, acik: true, gecikme: Date.now() - bas }; }
  catch (e) { return { kurulu: true, sunucu: a.sunucu, cihaz: a.cihaz, acik: false, hata: e.message }; }
}

// Acil durdurma: servis bu dosyayı görünce telefon komutlarını ve arka plan oturumlarını durdurur.
const acilMi = () => fs.existsSync(path.join(AYAR_DIZINI, 'acil.kilit'));
// ekDizinler: bu makinedeki öbür hesapların köprü dizinleri (Ek hesap): yerel kilit onlara da yazılır.
async function acilDurdur({ ekDizinler = [] } = {}) {
  // Önce yerel kilit (ağ yoksa da geçerli), sonra sunucu: komut kuyruğu boşalır, bütün cihazlar durur.
  fs.writeFileSync(path.join(AYAR_DIZINI, 'acil.kilit'), String(Date.now()), { mode: 0o600 });
  for (const d of ekDizinler) { try { fs.writeFileSync(path.join(d, 'acil.kilit'), String(Date.now()), { mode: 0o600 }); } catch {} }
  await baglanti().json('POST', '/acil', { acik: true });
  return { ok: true };
}


// Başka hesaba görev (sohbette hedef bu makine değilse). kime: "otomatik", hesap kimliği ya da adı, eski yuva adı;
// makine verilirse sabitlenir. Seçim MCP'dekiyle aynı (mcp/isci-sec.js sec); sonuç bir yuvadır, ekip imzası
// değişmez. Ekler görevin dosyası olarak gider.
// Seçim (gönderilmeden): sohbet hedefinde gerekçe gösterilir ("Ek hesap · Mac — en boş, proje burada"). Döner: { hesap,
// makine, neden, nedenler } ya da { hata, hataKod }.
async function secimOnizle({ kime, makine, cwd, gerekenler }) {
  try {
    const { secim } = await secimYap(baglanti(), { kime, makine, cwd, gerekenler });
    return { hesap: secim.hesapAd || secim.kime, makine: secim.makine || null, kuyrukta: !!secim.kuyrukta,
      neden: secim.neden || (secim.sabit ? 'makine sabit' : null),
      nedenler: secim.nedenler || (secim.sabit ? [{ k: 'secim.neden.sabit' }] : null) };
  } catch (e) { return { hata: e.message, ...(e.hataKod ? { hataKod: e.hataKod } : {}) }; }
}

const KUYRUK_HATALARI = new Set([
  'secim.hata.makinede_acik_degil', 'secim.hata.makinede_hesap_yok', 'secim.hata.isci_yok',
  'secim.hata.acik_degil_baska', 'secim.hata.acik_degil_hic',
  'secim.hata.yetenek', 'secim.hata.yetenek_hesap', 'secim.hata.yetenek_bildirmeyen',
]);

function makineEslesirMi(c, aranan) {
  if (!aranan) return true;
  const m = String(yuvaMakinesi(c) || c?.ad || '').toLocaleLowerCase('tr');
  const a = String(aranan).toLocaleLowerCase('tr');
  if (m === a) return true;
  if ((a === 'win' || a === 'windows') && (c?.platform === 'win32' || (m && m !== 'mac' && c?.platform !== 'darwin'))) return true;
  if (a === 'mac' && c?.platform === 'darwin') return true;
  return false;
}

// Çevrimdışı hedef makine ya da gerekenleri sağlayan kapalı makine için bilinen görev yuvasına kuyruk bırakılır.
async function kuyrukYuvasi(istVeyaOrtam, secenek) {
  const opts = typeof secenek === 'string' ? { makine: secenek } : (secenek || {});
  const o = Array.isArray(istVeyaOrtam?.cihazlar) ? istVeyaOrtam : await (async () => {
    const [d, k] = await Promise.all([istVeyaOrtam.durum(Date.now(), { secim: true }), istVeyaOrtam.kullanim ? istVeyaOrtam.kullanim().catch(() => ({ kullanim: {} })) : { kullanim: {} }]);
    return { simdi: d.simdi || Date.now(), cihazlar: d.cihazlar || [], hesaplar: d.hesaplar, kullanim: k.kullanim || {}, gonderen: istVeyaOrtam.cihaz };
  })();
  const { hesap = 'otomatik', makine = null } = opts;
  const gerek = gerekenlerTemizle(opts.gerekenler);
  const adaylar = (o.cihazlar || []).filter(c => {
    if (c.ad === o.gonderen) return false;
    if (hesap && hesap !== 'otomatik' && yuvaHesabi(c, o.kullanim || {}) !== hesap) return false;
    if (makine && !makineEslesirMi(c, makine)) return false;
    if (!makine && gerek.length && eksikGerekenler(c.yetenek, gerek).length) return false;
    return true;
  });
  const yuva = adaylar.sort((a, b) => (b.son || 0) - (a.son || 0))[0];
  const hedefMakine = yuva ? (yuvaMakinesi(yuva) || makine || yuva.ad) : (makine || (gerek.includes('mac') || gerek.includes('premiere') || gerek.includes('ame') ? 'Mac' : null));
  if (!yuva) throw new Error(t('masaustu.gorev.makine_hesabi_yok', { makine: hedefMakine || '?' }));
  const tum = hesapOzeti(o);
  const ozet = yuvaAdi(tum, o.cihazlar || [], o.kullanim || {}, yuva.ad);
  const neden = t('masaustu.gorev.acilinca_yapilacak', { makine: hedefMakine });
  return {
    kime: yuva.ad, ad: yuva.ad, sabit: !!makine, kuyrukta: true,
    hesap: yuvaHesabi(yuva, o.kullanim || {}), hesapAd: ozet.hesap || yuva.ad,
    makine: hedefMakine, neden,
    nedenler: [{ k: 'masaustu.gorev.acilinca_yapilacak', d: { makine: hedefMakine } }],
  };
}

async function secimYap(ist, { kime, makine, cwd, gerekenler }) {
  const [d, k] = await Promise.all([ist.durum(Date.now(), { secim: true }), ist.kullanim().catch(() => ({ kullanim: {} }))]);
  const o = { simdi: d.simdi || Date.now(), cihazlar: d.cihazlar || [], hesaplar: d.hesaplar, isler: d.isler, klasorler: d.klasorler, kullanim: k.kullanim || {}, gonderen: ist.cihaz, gizli: ayarOku().gizli_isciler };
  const hedef = kimeCoz(kime || 'otomatik', o);
  if (hedef.tur === 'bilinmiyor') { const e = bilinmeyenHata(hedef.ad, o); throw Object.assign(new Error(e.hata), { hataKod: e.hataKod }); }
  let secim;
  if (hedef.tur === 'yuva') {
    if (hedef.ad === ist.cihaz) throw new Error('hedef bu makinenin kendisi');
    const gizliHata = gizliYuvaHata(hedef.ad, o);
    if (gizliHata) throw Object.assign(new Error(gizliHata.hata), { hataKod: gizliHata.hataKod });
    secim = { kime: hedef.ad, sabit: true, neden: null, ...yuvaAdi(hesapOzeti(o), o.cihazlar, o.kullanim, hedef.ad) };
    secim.hesapAd = secim.hesap;
    const c = o.cihazlar.find(x => x.ad === hedef.ad);
    secim.hesap = c ? yuvaHesabi(c, o.kullanim) : null;
  } else {
    const hesap = hedef.tur === 'otomatik' ? 'otomatik' : hedef.hesap.id;
    secim = sec({ hesap, makine, sabit: !!makine, gerekenler, proje: cwd }, o);
    if (secim.hata) {
      if ((makine || (Array.isArray(gerekenler) && gerekenler.length) || hesap !== 'otomatik') && KUYRUK_HATALARI.has(secim.hataKod?.k)) {
        try { return { secim: await kuyrukYuvasi(o, { hesap, makine, gerekenler }) }; } catch {}
      }
      throw Object.assign(new Error(secim.hata), secim.hataKod ? { hataKod: secim.hataKod } : {});
    }
  }
  return { secim };
}

async function gorevGonder({ kime, makine, cwd, baslik, metin, model, efor, gerekenler, ekler = [], kullanici }) {
  const ist = baglanti();
  const { secim } = await secimYap(ist, { kime, makine, cwd, gerekenler });
  const ilk = String(baslik || '').trim() || String(metin || '').trim().split('\n')[0];
  const { id } = await ist.gorevGonder({ kime: secim.kime, baslik: ilk.slice(0, 80) || t('masaustu.gorev.varsayilan_baslik'), metin, model, efor, gerekenler, secim, kullanici });
  for (const e of ekler) await ist.dosyaGonder(secim.kime, e.yol || e, { gorev: id });
  return { id, kime: secim.kime, hesap: secim.hesapAd || secim.kime, makine: secim.makine || null, kuyrukta: !!secim.kuyrukta, neden: secim.neden || null, nedenler: secim.nedenler || null };
}

// Uzak erişim: "node <köprü>/yerel/kopru.js erisim-iste --hedef Mac --ne ekran".
// Electron'un kendi ikilisi düğüm olarak çalıştırılır (ELECTRON_RUN_AS_NODE): Windows'ta GUI ikilisidir,
// konsol penceresi açılmaz; bu yüzden gizli pencere ayarı (windowsHide) GEÇİLMEZ ve kopru.js'in açtığı
// RustDesk penceresi görünür başlar. Masaüstü kısayolu wscript ile gizli başlattığı için orada görünmüyordu.
async function erisimIste(ne, { hedef = 'Mac', kopruJs = path.join(DEPO, 'yerel', 'kopru.js'), calistir = spawn } = {}) {
  if (!ERISIM.includes(ne)) throw new Error(t('masaustu.hata.erisim_turu'));
  if (!/^[\p{L}\p{N} _-]{1,40}$/u.test(hedef)) throw new Error(t('masaustu.hata.hedef_gecersiz'));
  return kopruCalistir(['erisim-iste', '--hedef', hedef, '--ne', ne], { kopruJs, calistir });
}

// Tam kilit (yalnız Windows): kopru.js tam-kilit önce Windows Hello, sonra onay penceresi açar; istek
// makine anahtarıyla (ekip) imzalanır, Mac doğrular. Vazgeçilirse { iptal: true }.
async function tamKilit({ kopruJs = path.join(DEPO, 'yerel', 'kopru.js'), calistir = spawn, platform = process.platform } = {}) {
  if (platform !== 'win32') throw new Error(t('masaustu.hata.tam_kilit_windows'));
  const r = await kopruCalistir(['tam-kilit'], { kopruJs, calistir });
  return /Vazgeçildi|^Canceled\./m.test(r.cikti) ? { iptal: true } : r; // kopru çıktısı makinenin dilinde
}

// kopru.js'i bu Electron'un Node'uyla çalıştırır (ELECTRON_RUN_AS_NODE); pencereler görünür açılabilsin.
function kopruCalistir(arg, { kopruJs, calistir }) {
  return new Promise((tamam, ret) => {
    const c = calistir(process.execPath, [kopruJs, ...arg], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: false,
    });
    let cikti = '';
    c.stdout?.on('data', p => { cikti += p; });
    c.stderr?.on('data', p => { cikti += p; });
    c.on('error', ret);
    c.on('close', kod => (kod === 0 ? tamam({ ok: true, cikti: cikti.trim() }) : ret(new Error(cikti.trim().split('\n').pop() || t('masaustu.hata.cikis_kodu', { kod })))));
  });
}

// Ayarlar → Hesaplar ve makineler: görünen adlar (yuva adı ve yönlendirme değişmez).
const hesapAdlandir = (id, ad) => baglanti().json('POST', `/hesap/${encodeURIComponent(String(id))}/ad`, { ad: String(ad || '') });
const makineAdlandir = (eski, ad) => baglanti().json('POST', '/makine/ad', { eski: String(eski || ''), ad: String(ad || '') });

// Kullanıcı eşitleme (düzen + tercihler) ve başka makinelerdeki oturumları görme / izleme / sürdürme.
const kullaniciAyarOku = ({ kullanici } = {}) => baglanti().kullaniciAyarOku(kullanici);
const kullaniciAyarYaz = (g = {}) => baglanti().kullaniciAyarYaz(g);
const uzakOturumlar = ({ kullanici } = {}) => baglanti().uzakOturumlar(kullanici);
const uzakOturumDetay = (id, sec = {}) => baglanti().uzakOturumDetay(id, sec);
const uzakOturumGecmisIste = (id, sec = {}) => baglanti().uzakOturumGecmisIste(id, sec);
const uzakOturumAdYaz = (id, ad, sec = {}) => baglanti().uzakOturumAdYaz(id, ad, sec);
const uzakOturumSurdur = (id, sec = {}) => baglanti().uzakOturumSurdur(id, sec);
// Kaldığın işler: devam kayıtları (Drive eşitleyicisi drive-esitle.js yazar ve okur).
const devamListe = ({ kullanici } = {}) => baglanti().devamListe(kullanici).then(r => (Array.isArray(r?.kayitlar) ? r.kayitlar : []));
const devamYaz = kayit => baglanti().devamYaz(kayit);
const devamAl = (oturum, { kullanici } = {}) => baglanti().devamAl(oturum, kullanici);
const devamBitir = (oturum, { kullanici } = {}) => baglanti().devamBitir(oturum, kullanici);

module.exports = { secimOnizle, secimYap, kuyrukYuvasi, ozet, hesaplar, hesapAdlandir, makineAdlandir, kullaniciAyarOku, kullaniciAyarYaz, uzakOturumlar, uzakOturumDetay, uzakOturumGecmisIste, uzakOturumAdYaz, uzakOturumSurdur, devamListe, devamYaz, devamAl, devamBitir, kutuphane, kutuphaneAgaci, kutuphaneAra, kutuphaneEslestir, kutuphaneKaydi, sunucuDurumu, acilMi, acilDurdur, gorevGonder, erisimIste, tamKilit, kurulu, ayarOku, baglanti, AYAR_DIZINI, DEPO, sonEylem };
