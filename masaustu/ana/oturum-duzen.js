// Oturum düzeni: sohbet listesinin renk etiketleri, sabitlenenler (sıralı), katlanan grup başlıkları, gruplama türü
// ve etiket adları. Köprü dizininde oturum-duzen.json; ayrı bir JSON ayar dosyası deseni (düz JSON, makineye bağlı yol yok;
// telefon eşitlemesi sonra). Oturum kimliği claude oturum uuid'idir, Hesap 1 ve Ek hesap oturumları çakışmaz.
// { surum: 1, kullanicilar: { yerel: { gruplama, etiketler: { <oturum>: ['kirmizi', …] }, sabitler: [<oturum>, …],
//   katli: ['tarih:dun', …], etiketAdlari: { kirmizi: 'Acil', … }, gruplar: [{ id, ad, renk? }] (sıra dizideki sıradır),
//   oturumGrubu: { <oturum>: <grup id> }, isciGoster: false, gorunur: [<oturum>, …] } } }
// Sonradan eklenen alanlar (gruplar, oturumGrubu, isciGoster, gorunur) eski kayıtta yoksa boş sayılır; surum 1 kalır.
// gorunur: görev oturumu olduğu halde kullanıcının kendi açtığı sayılanlar (gelen görevi "Başlat" ile açtı ya da oturuma
// kendisi yazdı); listede "işçi" diye gizlenmez.
// Tek kullanıcı: kayıt 'yerel' anahtarında durur (dosya şeması değişmedi); eski çok kullanıcı dosyasındaki öbür kayıtlar
// okunmaz ama dosyada silinmeden kalır.

const fs = require('fs');
const path = require('path');
const { t } = require('./dil');

const SURUM = 1;
const KIMLIK = /^[\w-]{1,64}$/;
const RENKLER = ['kirmizi', 'turuncu', 'sari', 'yesil', 'mavi', 'mor', 'gri'];
const GRUPLAMALAR = ['tarih', 'proje', 'etiket', 'grup'];
const AZAMI_SABIT = 100, AZAMI_KATLI = 200, AZAMI_AD = 40, AZAMI_GRUP = 50, AZAMI_UYE = 3000, AZAMI_GORUNUR = 1000;
const VARSAYILAN_KULLANICI = 'yerel';
const dosya = dizin => path.join(dizin, 'oturum-duzen.json');
const bosKayit = () => ({ gruplama: 'tarih', etiketler: {}, sabitler: [], katli: [], etiketAdlari: {}, gruplar: [], oturumGrubu: {}, isciGoster: false, gorunur: [] });
const adTemizle = a => String(a ?? '').replace(/\s+/g, ' ').trim().slice(0, AZAMI_AD);
const kimlikler = l => [...new Set(Array.isArray(l) ? l.filter(o => KIMLIK.test(String(o))) : [])];

// Bozuk ya da eksik alanlar varsayılana döner; bilinmeyen renk ve geçersiz kimlik atılır.
function kayitTemizle(k = {}) {
  const etiketler = {};
  for (const [o, l] of Object.entries(k.etiketler && typeof k.etiketler === 'object' ? k.etiketler : {})) {
    const r = Array.isArray(l) ? RENKLER.filter(x => l.includes(x)) : [];
    if (KIMLIK.test(o) && r.length) etiketler[o] = r;
  }
  const etiketAdlari = {};
  for (const r of RENKLER) if (typeof k.etiketAdlari?.[r] === 'string' && k.etiketAdlari[r].trim()) etiketAdlari[r] = k.etiketAdlari[r].trim().slice(0, AZAMI_AD);
  // Kullanıcı grupları: kimliği ve adı geçerli olanlar, aynı kimlik bir kez; üyelik yalnız var olan gruba.
  const gruplar = [], gorulen = new Set();
  for (const g of Array.isArray(k.gruplar) ? k.gruplar : []) {
    const id = String(g?.id || ''), ad = adTemizle(g?.ad);
    if (!KIMLIK.test(id) || !ad || gorulen.has(id) || gruplar.length >= AZAMI_GRUP) continue;
    gorulen.add(id);
    gruplar.push(RENKLER.includes(g.renk) ? { id, ad, renk: g.renk } : { id, ad });
  }
  const oturumGrubu = {};
  for (const [o, g] of Object.entries(k.oturumGrubu && typeof k.oturumGrubu === 'object' ? k.oturumGrubu : {}).slice(-AZAMI_UYE)) {
    if (KIMLIK.test(o) && gorulen.has(g)) oturumGrubu[o] = g;
  }
  return {
    gruplama: GRUPLAMALAR.includes(k.gruplama) ? k.gruplama : 'tarih',
    etiketler,
    sabitler: [...new Set(Array.isArray(k.sabitler) ? k.sabitler.filter(o => KIMLIK.test(String(o))) : [])].slice(0, AZAMI_SABIT),
    katli: [...new Set(Array.isArray(k.katli) ? k.katli.filter(x => typeof x === 'string' && x.length <= 300) : [])].slice(-AZAMI_KATLI),
    etiketAdlari,
    gruplar,
    oturumGrubu,
    isciGoster: false, // işçi oturumları sohbet listesinde hiç gösterilmez (kullanıcı kararı 25 Eki)
    gorunur: kimlikler(k.gorunur).slice(-AZAMI_GORUNUR),
  };
}

function hamOku(dizin) {
  try {
    const v = JSON.parse(fs.readFileSync(dosya(dizin), 'utf8'));
    return { surum: SURUM, kullanicilar: v.kullanicilar && typeof v.kullanicilar === 'object' ? v.kullanicilar : {} };
  } catch { return { surum: SURUM, kullanicilar: {} }; }
}

// Kullanıcının düzeni (dosya yoksa varsayılan).
const oku = dizin => kayitTemizle(hamOku(dizin).kullanicilar[VARSAYILAN_KULLANICI]);

function yaz(dizin, v) {
  fs.mkdirSync(dizin, { recursive: true });
  const gecici = `${dosya(dizin)}.${process.pid}.tmp`;
  fs.writeFileSync(gecici, JSON.stringify(v, null, 2), { mode: 0o600 });
  fs.renameSync(gecici, dosya(dizin));
}

const kimlikDenetle = oturum => { if (!KIMLIK.test(String(oturum || ''))) throw new Error(t('masaustu.hata.oturum_gecersiz')); };
const renkDenetle = renk => { if (!RENKLER.includes(renk)) throw new Error(t('masaustu.hata.etiket_gecersiz')); };
const grupDenetle = (v, id) => { if (!v.gruplar.some(g => g.id === id)) throw new Error(t('masaustu.hata.duzen_gecersiz')); };
// Yeni grup kimliği: kısa, dosyada okunur ("g" + zaman + rastgele), var olanla çakışmaz.
function yeniGrupKimligi(v) {
  for (;;) { const id = `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; if (!v.gruplar.some(g => g.id === id)) return id; }
}

// Tek bir değişikliği kayda uygular (dosyaya dokunmaz; test edilebilir). Bilinmeyen işlem hata verir.
function uygula(k, islem = {}) {
  const v = kayitTemizle(k);
  const { oturum, renk } = islem;
  switch (islem.tur) {
    case 'etiket': {
      kimlikDenetle(oturum); renkDenetle(renk);
      const l = new Set(v.etiketler[oturum] || []);
      if (islem.acik) l.add(renk); else l.delete(renk);
      if (l.size) v.etiketler[oturum] = RENKLER.filter(r => l.has(r)); else delete v.etiketler[oturum];
      break;
    }
    case 'etiket-temizle': kimlikDenetle(oturum); delete v.etiketler[oturum]; break;
    case 'sabitle':
      kimlikDenetle(oturum);
      v.sabitler = v.sabitler.filter(o => o !== oturum);
      if (islem.acik) v.sabitler.push(oturum); // yeni sabitlenen en alta
      break;
    // Sürükle-bırak sonrası sıra: yalnız sabitli oturumlar yer değiştirir; listede olmayan sabitler sona kalır.
    case 'sabit-sira': {
      const sira = (Array.isArray(islem.sira) ? islem.sira : []).filter(o => v.sabitler.includes(o));
      v.sabitler = [...new Set([...sira, ...v.sabitler])];
      break;
    }
    case 'katla':
      if (typeof islem.grup !== 'string' || !islem.grup || islem.grup.length > 300) throw new Error(t('masaustu.hata.duzen_gecersiz'));
      v.katli = v.katli.filter(x => x !== islem.grup);
      if (islem.katli) v.katli.push(islem.grup);
      break;
    case 'gruplama':
      if (!GRUPLAMALAR.includes(islem.deger)) throw new Error(t('masaustu.hata.duzen_gecersiz'));
      v.gruplama = islem.deger;
      break;
    case 'etiket-adi': {
      renkDenetle(renk);
      const ad = String(islem.ad ?? '').trim().slice(0, AZAMI_AD);
      if (ad) v.etiketAdlari[renk] = ad; else delete v.etiketAdlari[renk]; // boş ad varsayılan renk adına döner
      break;
    }
    // Kullanıcı grupları. grup-ekle'de oturum verilirse oturum yeni gruba taşınır; yeni grup en alta eklenir.
    case 'grup-ekle': {
      const ad = adTemizle(islem.ad);
      if (!ad || v.gruplar.length >= AZAMI_GRUP) throw new Error(t('masaustu.hata.duzen_gecersiz'));
      if (islem.oturum) kimlikDenetle(oturum);
      const id = yeniGrupKimligi(v);
      v.gruplar.push({ id, ad });
      if (oturum) v.oturumGrubu[oturum] = id;
      v.sonGrup = id; // arayüz yeni grubun kimliğini bilsin (kayda yazılmaz: kayitTemizle atar)
      break;
    }
    case 'grup-adi': {
      grupDenetle(v, islem.grup);
      const ad = adTemizle(islem.ad);
      if (!ad) throw new Error(t('masaustu.hata.duzen_gecersiz'));
      v.gruplar.find(g => g.id === islem.grup).ad = ad;
      break;
    }
    // Grup silinince oturumları gruptan çıkar (oturumlar silinmez); katlama kaydı da temizlenir.
    case 'grup-sil':
      grupDenetle(v, islem.grup);
      v.gruplar = v.gruplar.filter(g => g.id !== islem.grup);
      for (const [o, g] of Object.entries(v.oturumGrubu)) if (g === islem.grup) delete v.oturumGrubu[o];
      v.katli = v.katli.filter(x => x !== `grup:${islem.grup}`);
      break;
    // grup boş/null: gruptan çıkar.
    case 'grup-tasi':
      kimlikDenetle(oturum);
      if (islem.grup) { grupDenetle(v, islem.grup); delete v.oturumGrubu[oturum]; v.oturumGrubu[oturum] = islem.grup; } else delete v.oturumGrubu[oturum];
      break;
    // Sürükle-bırak sonrası grup sırası: listede olmayan gruplar sona kalır.
    case 'grup-sira': {
      const sira = (Array.isArray(islem.sira) ? islem.sira : []).map(String);
      v.gruplar = [...v.gruplar].sort((a, b) => (sira.includes(a.id) ? sira.indexOf(a.id) : 1e6) - (sira.includes(b.id) ? sira.indexOf(b.id) : 1e6));
      break;
    }
    case 'isci-goster': v.isciGoster = false; break; // eski istemci: kabul edilir, yok sayılır
    // Görev oturumu kullanıcının sayılır (listede işçi diye gizlenmez); yinelenen çağrı kaydı değiştirmez.
    case 'gorunur':
      kimlikDenetle(oturum);
      if (!v.gorunur.includes(oturum)) v.gorunur.push(oturum);
      break;
    default: throw new Error(t('masaustu.hata.duzen_gecersiz'));
  }
  const sonGrup = v.sonGrup;
  const temiz = kayitTemizle(v);
  return sonGrup ? Object.defineProperty(temiz, 'sonGrup', { value: sonGrup, enumerable: false }) : temiz;
}

// Değişikliği uygular, yazar ve yeni düzeni döndürür.
function degistir(dizin, islem) {
  const v = hamOku(dizin);
  const yeni = uygula(v.kullanicilar[VARSAYILAN_KULLANICI], islem);
  v.kullanicilar[VARSAYILAN_KULLANICI] = yeni;
  yaz(dizin, v);
  return yeni.sonGrup ? { ...yeni, sonGrup: yeni.sonGrup } : yeni; // IPC'de arayüz yeni grubun kimliğini alır
}

function doluMu(k = {}) {
  const t = kayitTemizle(k);
  return t.gruplama !== 'tarih' || Object.keys(t.etiketler).length > 0 || t.sabitler.length > 0
    || t.katli.length > 0 || Object.keys(t.etiketAdlari).length > 0 || t.gruplar.length > 0
    || Object.keys(t.oturumGrubu).length > 0 || t.gorunur.length > 0;
}

// Devir zinciri (oturumlar.js: devam oturumu eski oturumun yerine geçer): eski oturumun sabiti (sıradaki yeriyle), etiketleri
// ve grubu devam oturumuna taşınır. esler: [{ yeni, eskiler: [eski, …] }]. Saf işlev; döner: { duzen, tasinan: [yeni, …] }.
function devirEsle(k, esler = []) {
  const v = kayitTemizle(k), tasinan = [];
  for (const { yeni, eskiler } of Array.isArray(esler) ? esler : []) {
    if (!KIMLIK.test(String(yeni || '')) || !Array.isArray(eskiler) || !eskiler.length) continue;
    const eski = new Set(eskiler.filter(o => o !== yeni));
    let degisti = false;
    const i = v.sabitler.findIndex(o => eski.has(o));
    if (i >= 0) {
      if (!v.sabitler.includes(yeni)) v.sabitler.splice(i, 1, yeni);
      v.sabitler = v.sabitler.filter(o => !eski.has(o));
      degisti = true;
    }
    for (const e of eski) {
      if (v.etiketler[e]) { if (!v.etiketler[yeni]) v.etiketler[yeni] = v.etiketler[e]; delete v.etiketler[e]; degisti = true; }
      if (v.oturumGrubu[e]) { if (!v.oturumGrubu[yeni]) v.oturumGrubu[yeni] = v.oturumGrubu[e]; delete v.oturumGrubu[e]; degisti = true; }
    }
    if (degisti) tasinan.push(yeni);
  }
  return { duzen: kayitTemizle(v), tasinan };
}

// devirEsle'yi kullanıcının kaydına uygular; değişiklik yoksa dosyaya dokunmaz. Döner: taşınan devam oturumları.
function devirTasi(dizin, esler, kullanici) {
  if (!Array.isArray(esler) || !esler.length) return [];
  const v = hamOku(dizin);
  const anahtar = kullanici || VARSAYILAN_KULLANICI;
  const { duzen, tasinan } = devirEsle(v.kullanicilar[anahtar], esler);
  if (!tasinan.length) return [];
  v.kullanicilar[anahtar] = duzen;
  yaz(dizin, v);
  return tasinan;
}

// Sunucudan gelen kullanıcı düzenini yerel kayda yazar.
function yazKullanici(dizin, duzen) {
  if (!duzen || typeof duzen !== 'object') return oku(dizin);
  const v = hamOku(dizin);
  const temiz = kayitTemizle(duzen);
  v.kullanicilar[VARSAYILAN_KULLANICI] = temiz;
  yaz(dizin, v);
  return temiz;
}

// Tüm kullanıcıların sabitlenenleri (temizlik sabitlenene dokunmaz).
function sabitKimlikleri(dizin) {
  const s = new Set();
  for (const k of Object.values(hamOku(dizin).kullanicilar)) for (const o of kayitTemizle(k).sabitler) s.add(o);
  return s;
}

// Silinen oturumları düzenden çıkarır; bu yüzden boşalan kullanıcı grubu da kalkar (baştan boş grup ve sabitliler etkilenmez).
function unut(dizin, silinenler) {
  const sil = new Set(silinenler || []);
  if (!sil.size) return false;
  const v = hamOku(dizin);
  let degisti = false;
  for (const [ad, ham] of Object.entries(v.kullanicilar)) {
    const k = kayitTemizle(ham);
    const bosalan = new Set();
    for (const o of sil) {
      if (k.oturumGrubu[o]) { bosalan.add(k.oturumGrubu[o]); delete k.oturumGrubu[o]; degisti = true; }
      if (k.etiketler[o]) { delete k.etiketler[o]; degisti = true; }
      if (k.gorunur.includes(o)) { k.gorunur = k.gorunur.filter(x => x !== o); degisti = true; }
    }
    const dolu = new Set(Object.values(k.oturumGrubu));
    for (const g of bosalan) {
      if (dolu.has(g)) continue;
      k.gruplar = k.gruplar.filter(x => x.id !== g);
      k.katli = k.katli.filter(x => x !== `grup:${g}`);
    }
    v.kullanicilar[ad] = k;
  }
  if (degisti) yaz(dizin, v);
  return degisti;
}

module.exports = { sabitKimlikleri, unut, RENKLER, GRUPLAMALAR, oku, uygula, degistir, doluMu, yazKullanici, kayitTemizle, devirEsle, devirTasi };
