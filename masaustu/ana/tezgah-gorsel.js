// Tezgâh ürün görselleri (ana süreç): ~/tezgah/urunler/<kod>/gorseller.json — Dolap satışları için ürün fotoğraflarını
// ekleme, 1:1 kare kırpma, beyaz zemin/arka plan temizleme, parlaklık düzeltme, sıralama, kapak seçme ve Dolap sırasıyla
// dışa aktarma. Yeni model indirmesi yapmaz; kurulu sharp (~/tezgah/node_modules/sharp) ile çalışır.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { t } = require('./dil');
const { VARSAYILAN_KIRPMA, sinirla, aracDurumu, kirpmaNormal, gorselIsle } = require('./tezgah-gorsel-isle');

const SURUM = 1;
const KOD_DESENI = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/;
const ID_DESENI = /^[a-z0-9_-]{1,40}$/;
const FOTO_UZ = ['.jpg', '.jpeg', '.png', '.webp'];
const FOTO_AZAMI = 40 * 1024 * 1024;

const kok = (ev = os.homedir()) => path.join(ev, 'tezgah', 'urunler');
const copKlasoru = (ev = os.homedir()) => path.join(ev, '.Trash');
const sayi = v => typeof v === 'number' && Number.isFinite(v);
const metin = (v, uz = 120) => (typeof v === 'string' ? v.trim().slice(0, uz) : '');

function kodDogrula(kod) {
  const temiz = typeof kod === 'string' ? kod.trim() : '';
  if (!KOD_DESENI.test(temiz)) throw new Error(t('masaustu.tezgah.gorsel.hata.kod_gecersiz'));
  return temiz;
}

function klasorBul(kod, { koku = kok(), olustur = false } = {}) {
  const temiz = kodDogrula(kod);
  const k = path.join(koku, temiz);
  if (path.dirname(path.resolve(k)) !== path.resolve(koku)) throw new Error(t('masaustu.tezgah.gorsel.hata.kod_gecersiz'));
  if (olustur) fs.mkdirSync(k, { recursive: true });
  let st;
  try { st = fs.lstatSync(k); } catch { throw new Error(t('masaustu.tezgah.gorsel.hata.urun_yok')); }
  if (!st.isDirectory() || st.isSymbolicLink()) throw new Error(t('masaustu.tezgah.gorsel.hata.urun_yok'));
  return k;
}

function copeTasi(dosyaYolu, { ev = os.homedir(), copKoku } = {}) {
  if (!dosyaYolu || !fs.existsSync(dosyaYolu)) return false;
  const hedefKok = copKoku || copKlasoru(ev);
  fs.mkdirSync(hedefKok, { recursive: true });
  const hedef = path.join(hedefKok, `${ path.basename(dosyaYolu) }-${ Date.now() }-${ Math.random().toString(36).slice(2, 7) }`);
  try {
    fs.renameSync(dosyaYolu, hedef);
  } catch {
    // Çöp başka bir birimdeyse (EXDEV) kopyala, sonra kaynağı kaldır; ürün klasöründe artık dosya kalmasın.
    fs.copyFileSync(dosyaYolu, hedef);
    fs.unlinkSync(dosyaYolu);
  }
  return true;
}

function fotoNormal(f) {
  const id = typeof f?.id === 'string' && ID_DESENI.test(f.id) ? f.id : null;
  if (!id || typeof f?.kaynak !== 'string' || typeof f?.islendi !== 'string') return null;
  if (f.kaynak.includes('..') || f.islendi.includes('..')) return null;
  return {
    id,
    ad: metin(f.ad, 120) || `${ id }.jpg`,
    kaynak: f.kaynak,
    islendi: f.islendi,
    kirpma: kirpmaNormal(f.kirpma),
    parlaklik: Math.round(sinirla(f.parlaklik, -100, 100, 0)),
    beyazZemin: Boolean(f.beyazZemin),
    boyut: sayi(f.boyut) && f.boyut >= 0 ? Math.round(f.boyut) : 0,
    eklendi: typeof f.eklendi === 'string' && f.eklendi ? f.eklendi : new Date().toISOString(),
  };
}

function bosUrun(kod, ad = '') {
  const simdi = new Date().toISOString();
  return { surum: SURUM, kod: kodDogrula(kod), ad: metin(ad, 120), kapak: null, olusturuldu: simdi, guncellendi: simdi, fotolar: [] };
}

function semaDogrula(ham, kod, eski) {
  const temizKod = kodDogrula(kod || ham?.kod);
  const taban = eski || bosUrun(temizKod, ham?.ad);
  const gorulen = new Set();
  const fotolar = [];
  for (const f of Array.isArray(ham?.fotolar) ? ham.fotolar : []) {
    const n = fotoNormal(f);
    if (n && !gorulen.has(n.id)) { gorulen.add(n.id); fotolar.push(n); }
  }
  const kapakAday = typeof ham?.kapak === 'string' ? ham.kapak : taban.kapak;
  const kapak = fotolar.some(f => f.id === kapakAday) ? kapakAday : (fotolar[0]?.id || null);
  return {
    surum: SURUM,
    kod: temizKod,
    ad: metin(ham?.ad ?? taban.ad, 120),
    kapak,
    olusturuldu: typeof ham?.olusturuldu === 'string' ? ham.olusturuldu : taban.olusturuldu,
    guncellendi: new Date().toISOString(),
    fotolar,
  };
}

function oku(klasor, kod) {
  const p = path.join(klasor, 'gorseller.json');
  if (!fs.existsSync(p)) return bosUrun(kod);
  const ham = JSON.parse(fs.readFileSync(p, 'utf8'));
  return semaDogrula(ham, kod, null);
}

function yaz(klasor, veri) {
  const p = path.join(klasor, 'gorseller.json');
  const gecici = `${ p }.tmp.${ process.pid }.${ Date.now() }`;
  fs.writeFileSync(gecici, `${ JSON.stringify(veri, null, 2) }\n`, 'utf8');
  fs.renameSync(gecici, p);
}

function dolapSirasi(urun) {
  const liste = Array.isArray(urun?.fotolar) ? [...urun.fotolar] : [];
  if (!urun?.kapak) return liste;
  const idx = liste.findIndex(f => f.id === urun.kapak);
  if (idx <= 0) return liste;
  const [kapakFoto] = liste.splice(idx, 1);
  return [kapakFoto, ...liste];
}

function cikisBicimi(klasor, urun) {
  const fotolar = urun.fotolar.map(f => ({
    ...f,
    kapakMi: f.id === urun.kapak,
    kaynakYolu: path.join(klasor, f.kaynak),
    islendiYolu: path.join(klasor, f.islendi),
  }));
  const kapakFoto = fotolar.find(f => f.id === urun.kapak) || fotolar[0] || null;
  return { klasor, urun, fotolar, kapakYolu: kapakFoto ? kapakFoto.islendiYolu : null };
}

function urunListele({ koku = kok() } = {}) {
  if (!fs.existsSync(koku)) return [];
  const sonuc = [];
  for (const g of fs.readdirSync(koku, { withFileTypes: true })) {
    if (!g.isDirectory() || g.isSymbolicLink() || !KOD_DESENI.test(g.name)) continue;
    const klasor = path.join(koku, g.name);
    try {
      const u = oku(klasor, g.name);
      const c = cikisBicimi(klasor, u);
      sonuc.push({ kod: u.kod, ad: u.ad, fotoSayisi: u.fotolar.length, kapak: u.kapak, kapakYolu: c.kapakYolu, guncellendi: u.guncellendi, klasor });
    } catch {}
  }
  return sonuc.sort((a, b) => String(b.guncellendi).localeCompare(String(a.guncellendi)));
}

function urunAc(kod, { ad, koku = kok() } = {}) {
  const klasor = klasorBul(kod, { koku, olustur: true });
  const mevcut = oku(klasor, kod);
  const guncel = semaDogrula({ ...mevcut, ...(ad !== undefined && metin(ad) ? { ad: metin(ad) } : {}) }, kod, mevcut);
  yaz(klasor, guncel);
  return cikisBicimi(klasor, guncel);
}

async function fotoEkle(kod, dosyaYollari, { koku = kok(), ev = os.homedir() } = {}) {
  const klasor = klasorBul(kod, { koku, olustur: true });
  const urun = oku(klasor, kod);
  const yollar = (Array.isArray(dosyaYollari) ? dosyaYollari : [dosyaYollari]).filter(Boolean);
  if (!yollar.length) throw new Error(t('masaustu.tezgah.gorsel.hata.foto_yok'));
  fs.mkdirSync(path.join(klasor, 'kaynak'), { recursive: true });
  fs.mkdirSync(path.join(klasor, 'islendi'), { recursive: true });
  let sayac = urun.fotolar.length + 1;
  for (const kaynakYol of yollar) {
    const uz = path.extname(String(kaynakYol)).toLowerCase();
    if (!FOTO_UZ.includes(uz)) throw new Error(t('masaustu.tezgah.gorsel.hata.uzanti'));
    let st;
    try { st = fs.statSync(kaynakYol); } catch { throw new Error(t('masaustu.tezgah.gorsel.hata.foto_yok')); }
    if (!st.isFile()) throw new Error(t('masaustu.tezgah.gorsel.hata.foto_yok'));
    if (st.size > FOTO_AZAMI) throw new Error(t('masaustu.tezgah.gorsel.hata.boyut'));
    let id = `f${ sayac++ }`;
    while (urun.fotolar.some(f => f.id === id)) id = `f${ sayac++ }`;
    const kaynakRel = path.join('kaynak', `${ id }${ uz }`);
    const islendiRel = path.join('islendi', `${ id }.jpg`);
    const tamKaynak = path.join(klasor, kaynakRel);
    const tamIslendi = path.join(klasor, islendiRel);
    fs.copyFileSync(kaynakYol, tamKaynak);
    await gorselIsle(tamKaynak, tamIslendi, { kirpma: VARSAYILAN_KIRPMA, parlaklik: 0, beyazZemin: false, ev });
    urun.fotolar.push({
      id, ad: path.basename(kaynakYol), kaynak: kaynakRel, islendi: islendiRel,
      kirpma: { ...VARSAYILAN_KIRPMA }, parlaklik: 0, beyazZemin: false, boyut: st.size, eklendi: new Date().toISOString(),
    });
  }
  const kaydedilen = semaDogrula(urun, kod, urun);
  yaz(klasor, kaydedilen);
  return cikisBicimi(klasor, kaydedilen);
}

async function duzenle(kod, fotoId, yama = {}, { koku = kok(), ev = os.homedir() } = {}) {
  const klasor = klasorBul(kod, { koku });
  const urun = oku(klasor, kod);
  const foto = urun.fotolar.find(f => f.id === fotoId);
  if (!foto) throw new Error(t('masaustu.tezgah.gorsel.hata.foto_yok'));
  if (yama.kirpma !== undefined) foto.kirpma = kirpmaNormal(yama.kirpma);
  if (yama.parlaklik !== undefined) foto.parlaklik = Math.round(sinirla(yama.parlaklik, -100, 100, foto.parlaklik));
  if (yama.beyazZemin !== undefined) foto.beyazZemin = Boolean(yama.beyazZemin);
  await gorselIsle(path.join(klasor, foto.kaynak), path.join(klasor, foto.islendi), {
    kirpma: foto.kirpma, parlaklik: foto.parlaklik, beyazZemin: foto.beyazZemin, ev,
  });
  const kaydedilen = semaDogrula(urun, kod, urun);
  yaz(klasor, kaydedilen);
  return cikisBicimi(klasor, kaydedilen);
}

function sirala(kod, idSirasi, { koku = kok() } = {}) {
  const klasor = klasorBul(kod, { koku });
  const urun = oku(klasor, kod);
  const harita = new Map(urun.fotolar.map(f => [f.id, f]));
  const yeni = [];
  for (const id of Array.isArray(idSirasi) ? idSirasi : []) {
    if (harita.has(id)) { yeni.push(harita.get(id)); harita.delete(id); }
  }
  for (const kalan of harita.values()) yeni.push(kalan);
  urun.fotolar = yeni;
  const kaydedilen = semaDogrula(urun, kod, urun);
  yaz(klasor, kaydedilen);
  return cikisBicimi(klasor, kaydedilen);
}

function kapakSec(kod, fotoId, { koku = kok() } = {}) {
  const klasor = klasorBul(kod, { koku });
  const urun = oku(klasor, kod);
  if (!urun.fotolar.some(f => f.id === fotoId)) throw new Error(t('masaustu.tezgah.gorsel.hata.foto_yok'));
  urun.kapak = fotoId;
  const kaydedilen = semaDogrula(urun, kod, urun);
  yaz(klasor, kaydedilen);
  return cikisBicimi(klasor, kaydedilen);
}

function fotoSil(kod, fotoId, { koku = kok(), ev = os.homedir(), copKoku } = {}) {
  const klasor = klasorBul(kod, { koku });
  const urun = oku(klasor, kod);
  const idx = urun.fotolar.findIndex(f => f.id === fotoId);
  if (idx < 0) throw new Error(t('masaustu.tezgah.gorsel.hata.foto_yok'));
  const [silinen] = urun.fotolar.splice(idx, 1);
  copeTasi(path.join(klasor, silinen.kaynak), { ev, copKoku });
  copeTasi(path.join(klasor, silinen.islendi), { ev, copKoku });
  if (urun.kapak === fotoId) urun.kapak = urun.fotolar[0]?.id || null;
  const kaydedilen = semaDogrula(urun, kod, urun);
  yaz(klasor, kaydedilen);
  return cikisBicimi(klasor, kaydedilen);
}

async function disaAktar(kod, { koku = kok(), hedefKlasor, ev = os.homedir(), copKoku } = {}) {
  const klasor = klasorBul(kod, { koku });
  const urun = oku(klasor, kod);
  const sirali = dolapSirasi(urun);
  if (!sirali.length) throw new Error(t('masaustu.tezgah.gorsel.hata.bos_aktarim'));
  const ciktiKlasoru = hedefKlasor ? path.resolve(hedefKlasor) : path.join(klasor, 'dolap');
  if (!hedefKlasor && fs.existsSync(ciktiKlasoru)) {
    for (const ad of fs.readdirSync(ciktiKlasoru)) copeTasi(path.join(ciktiKlasoru, ad), { ev, copKoku });
  }
  fs.mkdirSync(ciktiKlasoru, { recursive: true });
  const dosyalar = [];
  for (let i = 0; i < sirali.length; i++) {
    const f = sirali[i];
    const siraNo = String(i + 1).padStart(2, '0');
    const dosyaAdi = i === 0 ? `${ siraNo }-${ urun.kod }-kapak.jpg` : `${ siraNo }-${ urun.kod }.jpg`;
    const hedefYol = path.join(ciktiKlasoru, dosyaAdi);
    const islendiTam = path.join(klasor, f.islendi);
    if (!fs.existsSync(islendiTam)) {
      await gorselIsle(path.join(klasor, f.kaynak), islendiTam, { kirpma: f.kirpma, parlaklik: f.parlaklik, beyazZemin: f.beyazZemin, ev });
    }
    fs.copyFileSync(islendiTam, hedefYol);
    dosyalar.push({ sira: i + 1, id: f.id, kapakMi: i === 0, ad: dosyaAdi, yol: hedefYol });
  }
  return { kod: urun.kod, klasor: ciktiKlasoru, dosyalar };
}

function aiUret() {
  return { yakinda: true, mesaj: t('masaustu.tezgah.gorsel.ai_yakinda') };
}

function ipcBagla({ ipcMain, dialog, pencere, shell, izinVer = () => {}, koku, ev, copKoku }) {
  const h = (kanal, fn) => ipcMain.handle(`tezgah-gorsel-${ kanal }`, async (_e, ...a) => fn(...a));
  const o = { ...(koku ? { koku } : {}), ...(ev ? { ev } : {}), ...(copKoku ? { copKoku } : {}) };
  const izinle = r => {
    for (const f of r?.fotolar || []) { izinVer(f.kaynakYolu); izinVer(f.islendiYolu); }
    return r;
  };
  h('liste', () => urunListele(o).map(u => { if (u.kapakYolu) izinVer(u.kapakYolu); return u; }));
  h('ac', (kod, ad) => izinle(urunAc(kod, { ...o, ad })));
  h('ekle', async (kod, yollar) => izinle(await fotoEkle(kod, yollar, o)));
  h('sec', async kod => {
    klasorBul(kod, { ...o, olustur: true });
    const r = await dialog.showOpenDialog(pencere(), {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: t('masaustu.tezgah.gorsel.baslik'), extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
    });
    if (r.canceled || !r.filePaths?.length) return null;
    return izinle(await fotoEkle(kod, r.filePaths, o));
  });
  h('duzenle', async (kod, fotoId, yama) => izinle(await duzenle(kod, fotoId, yama, o)));
  h('sirala', (kod, idSirasi) => izinle(sirala(kod, idSirasi, o)));
  h('kapak', (kod, fotoId) => izinle(kapakSec(kod, fotoId, o)));
  h('sil', (kod, fotoId) => izinle(fotoSil(kod, fotoId, o)));
  // Hedef klasör arayüzden alınmaz: çıktı her zaman ürünün kendi dolap/ klasörüne yazılır (yol doğrulaması gerekmez).
  h('disa-aktar', async kod => disaAktar(kod, o));
  h('ai-uret', () => aiUret());
  h('arac-durumu', () => aracDurumu(o));
  h('finder', (kod, altKlasor) => {
    const k = klasorBul(kod, o);
    const hedef = altKlasor === 'dolap' && fs.existsSync(path.join(k, 'dolap')) ? path.join(k, 'dolap') : k;
    shell.showItemInFolder(hedef);
    return true;
  });
}

module.exports = {
  SURUM, VARSAYILAN_KIRPMA, kok, kodDogrula, klasorBul, kirpmaNormal, semaDogrula,
  aracDurumu, gorselIsle, dolapSirasi, urunListele, urunAc, fotoEkle, duzenle,
  sirala, kapakSec, fotoSil, disaAktar, aiUret, ipcBagla,
};
