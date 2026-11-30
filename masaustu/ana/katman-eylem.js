// Üst katmanın hızlı eylemleri, uygulama profilleri ve mesaj kurulumu. Genel liste ayarda (katmanEylemler), uygulama profilleri
// (katmanProfiller = { "<uygulama adı>": [eylem...] }) düzenlenebilir; yoksa varsayılanlar.
// Varsayılanların adı ve istemi sözlükte (masaustu.katman.eylem.<anahtar>.ad / .istem). Saf: Electron'a bağlı değil.

const { baglamMetni } = require('./katman-baglam');

// ek: eylem tıklanınca (kullanıcı eylemiyle) eklenecek kaynak: 'pano' | 'ekran' | null. tur: 'sohbet' (katman sohbetine gider)
// ya da 'gorev' (ana penceredeki mevcut görev gönderme akışında taslak olarak açılır).
const VARSAYILAN = [
  { anahtar: 'ozetle', ek: 'pano', tur: 'sohbet' },
  { anahtar: 'cevir', ek: 'pano', tur: 'sohbet' },
  { anahtar: 'ne_yapmali', ek: 'ekran', tur: 'sohbet' },
  { anahtar: 'gorev', ek: null, tur: 'gorev' },
];
const TARAYICI_EYLEMLER = [
  { anahtar: 'tarayici_ozetle', ek: 'pano', tur: 'sohbet' },
  { anahtar: 'tarayici_cevir', ek: 'pano', tur: 'sohbet' },
  { anahtar: 'tarayici_gorev', ek: null, tur: 'gorev' },
];
const CODE_EYLEMLER = [
  { anahtar: 'code_hata', ek: 'pano', tur: 'sohbet' },
];
const VARSAYILAN_PROFILLER = {
  'Adobe Premiere Pro': [
    { anahtar: 'premiere_sahne', ek: 'ekran', tur: 'sohbet' },
    { anahtar: 'premiere_kesim', ek: 'ekran', tur: 'sohbet' },
    { anahtar: 'premiere_altyazi', ek: 'pano', tur: 'sohbet' },
  ],
  'Google Chrome': TARAYICI_EYLEMLER,
  'Safari': TARAYICI_EYLEMLER,
  'Finder': [
    { anahtar: 'finder_gorev', ek: 'pano', tur: 'gorev' },
  ],
  'Code': CODE_EYLEMLER,
  'Visual Studio Code': CODE_EYLEMLER,
};
const EN_FAZLA = 12, EN_FAZLA_PROFIL = 30, AD_UZUNLUK = 60, PROFIL_AD_UZUNLUK = 80, ISTEM_UZUNLUK = 2000, PANO_UZUNLUK = 20000;
const EKLER = [null, 'pano', 'ekran'], TURLER = ['sohbet', 'gorev'];
const BILINEN = new Map([...VARSAYILAN, ...Object.values(VARSAYILAN_PROFILLER).flat()].map(v => [v.anahtar, v]));
const metinMi = s => typeof s === 'string' && s.trim().length > 0;
const profilNorm = s => String(s ?? '').trim().replace(/\s+/g, ' ').replace(/\u0130/g, 'i').replace(/I/g, 'i').replace(/\u0131/g, 'i').toLowerCase();

// Ayardaki liste ({ anahtar? , ad?, istem?, ek?, tur? }) → eylemler: { id, ad, istem, ek, tur }. Geçersiz öğeler atılır;
// liste yoksa varsayılan; boş dizi bilerek boş bırakılmış listedir. t: sözlük çevirici.
function eylemListesi(ayar, t) {
  const kaynak = Array.isArray(ayar) ? ayar.slice(0, EN_FAZLA) : VARSAYILAN;
  const cikti = [];
  kaynak.forEach((o, i) => {
    if (!o || typeof o !== 'object') return;
    const v = BILINEN.get(o.anahtar);
    const ad = metinMi(o.ad) ? o.ad.trim().slice(0, AD_UZUNLUK) : v ? t(`masaustu.katman.eylem.${v.anahtar}.ad`) : '';
    const istem = metinMi(o.istem) ? o.istem.trim().slice(0, ISTEM_UZUNLUK) : v ? t(`masaustu.katman.eylem.${v.anahtar}.istem`) : '';
    if (!ad || !istem) return;
    cikti.push({ id: v ? v.anahtar : `ozel${i}`, ad, istem, ek: EKLER.includes(o.ek) && o.ek !== undefined ? o.ek : v?.ek ?? null, tur: TURLER.includes(o.tur) ? o.tur : v?.tur || 'sohbet' });
  });
  return cikti;
}

// Ayara yazılacak biçim (arayüzden gelen liste temizlenir); geçersiz giriş null.
function eylemleriTemizle(l) {
  if (!Array.isArray(l)) return null;
  return l.slice(0, EN_FAZLA).filter(o => o && typeof o === 'object' && ((metinMi(o.ad) && metinMi(o.istem)) || BILINEN.has(o.anahtar))).map(o => ({
    ...(BILINEN.has(o.anahtar) ? { anahtar: o.anahtar } : {}),
    ...(metinMi(o.ad) ? { ad: o.ad.trim().slice(0, AD_UZUNLUK) } : {}), ...(metinMi(o.istem) ? { istem: o.istem.trim().slice(0, ISTEM_UZUNLUK) } : {}),
    ...(EKLER.includes(o.ek) && o.ek !== undefined ? { ek: o.ek } : {}), ...(TURLER.includes(o.tur) ? { tur: o.tur } : {}),
  }));
}

// Ayara yazılacak katmanProfiller biçimi: { "<uygulama adı>": [eylem...] }. Geçersiz giriş null; bozuk kayıtlar yok sayılır.
function profilleriTemizle(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
  const cikti = {}, gorulen = new Map();
  for (const [k, v] of Object.entries(p)) {
    if (!metinMi(k) || !Array.isArray(v)) continue;
    const ad = k.trim().slice(0, PROFIL_AD_UZUNLUK);
    const n = profilNorm(ad);
    const l = eylemleriTemizle(v);
    if (!n || !l || (v.length > 0 && !l.length)) continue;
    if (gorulen.has(n)) delete cikti[gorulen.get(n)];
    else if (Object.keys(cikti).length >= EN_FAZLA_PROFIL) continue;
    gorulen.set(n, ad);
    cikti[ad] = l;
  }
  return cikti;
}

// Ayardaki katmanProfiller nesnesini çözer; tanımsız/geçersizse VARSAYILAN_PROFILLER. Bozuk kayıtlar yok sayılır.
function profillerCoz(ayar) {
  return profilleriTemizle(ayar) ?? VARSAYILAN_PROFILLER;
}

// Öndeki uygulamanın profili varsa onun eylemleri, yoksa genel liste (katmanEylemler ya da VARSAYILAN).
// Eşleşme uygulama adıyla, büyük/küçük harf duyarsız. Döner: { profil: string | null, eylemler: [...] }.
function profilSec(ilk, ikinci, ucuncu, dorduncu) {
  const nesne = ilk && typeof ilk === 'object' && !Array.isArray(ilk);
  const { uygulama = '', profiller, eylemler } = nesne ? ilk : { uygulama: ilk, profiller: ikinci, eylemler: ucuncu };
  const t = nesne ? ikinci : dorduncu;
  const harita = profillerCoz(profiller);
  const aranan = profilNorm(uygulama);
  if (aranan) {
    for (const [ad, l] of Object.entries(harita)) {
      if (profilNorm(ad) === aranan) return { profil: ad.trim(), eylemler: eylemListesi(l, t) };
    }
  }
  return { profil: null, eylemler: eylemListesi(eylemler, t) };
}

// Gönderilecek mesaj: [bağlam satırı (yalnız bağlam açıksa)] + metin + pano metinleri. Bağlam kapalıyken mesajda hiç yer almaz.
// o: { metin, baglam: { uygulama, baslik } | null, baglamAcik, panolar: [string], etiketler: { baglam, pano } }
function mesajKur({ metin = '', baglam = null, baglamAcik = false, panolar = [], etiketler = {} }) {
  const parcalar = [];
  const satir = baglamAcik ? baglamMetni(baglam, etiketler.baglam) : '';
  if (satir) parcalar.push(satir);
  if (String(metin).trim()) parcalar.push(String(metin).trim());
  for (const p of panolar) if (metinMi(p)) parcalar.push(`${etiketler.pano || 'Pano'}:\n"""\n${p.slice(0, PANO_UZUNLUK)}\n"""`);
  return parcalar.join('\n\n');
}

// Eylem tıklanınca: eylemin istemi + (bağlam açıksa) bağlam + eklenen pano/ekran. Çözülecek bir şey yoksa (eylem pano/ekran ister,
// ne pano metni ne ek var) eksik: true — sohbete boş istem gitmez. ogeler: katmandaki ekler ({ tur: 'metin' | 'gorsel', metin? }).
function istemKur({ eylem, baglam, baglamAcik, ogeler = [], etiketler }) {
  const eksik = !!eylem.ek && !ogeler.length;
  const panolar = ogeler.filter(o => o.tur === 'metin').map(o => o.metin);
  return { eksik, tur: eylem.tur, metin: mesajKur({ metin: eylem.istem, baglam, baglamAcik, panolar, etiketler }) };
}

module.exports = { VARSAYILAN, VARSAYILAN_PROFILLER, EN_FAZLA, EN_FAZLA_PROFIL, PANO_UZUNLUK, eylemListesi, eylemleriTemizle, profillerCoz, profilleriTemizle, profilSec, mesajKur, istemKur };
