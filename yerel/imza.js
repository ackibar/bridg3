// Uçtan uca imza doğrulaması (Mac). Telefonun imza anahtarı sunucudan değil kullanıcının onayıyla
// gelir: "kopru telefon-guven" güvenlik kodunu gösterir, kullanıcı telefondakiyle karşılaştırıp
// onaylar ve anahtar <köprü dizini>/guvenilen.json'a yazılır. Servis ve kanca yalnız güvenilen
// telefonun imzaladığı niyetleri yürütür; sunucunun söylediği alanlar kullanılmaz. Liste boşsa
// telefondan hiçbir iş yürütülmez (kapalı varsayılan).
// Biçim: "kopru-niyet-v1\n" + kanonik(niyet), ECDSA P-256 / SHA-256, imza ham r||s (base64url).
// Kullanıcı: güven kaydındaki kullanici ("kopru telefon-guven" sorar ve yazar); alanı olmayan kayıt "yerel"dır.
// Niyet v2 kullanici alanını da taşır ve kayıttakiyle aynı olmalıdır; v1'de alan yoktur, kullanıcı yine kayıttan
// alınır. Yani v1 hiçbir zaman başka biri adına iş yaptıramaz. Sunucunun yazdığı kullanici yetkiye girmez.
// Masaüstü (Bridg3 masaüstü, sunucuda tür "masaustu") aynı listeye aynı komutla girer; anahtarı Windows
// Hello'nun RSA anahtarıdır (TPM'de, her kullanımı Hello ister). Hello komutları tek tek imzalamaz: en çok
// 10 dakikalık bir oturum anahtarını (ECDSA P-256) imzalar, niyet o anahtarla imzalanır ve oturum belgesi
// niyetin içinde gider (niyet.oturum = { v, acik, bas, bitis, imza }). Belge: "kopru-oturum-v1\n" +
// kanonik({ v, telefon, acik, bas, bitis }), RSASSA-PKCS1-v1_5 / SHA-256. Hangi yolun izleneceğine güvenilen
// anahtarın türü karar verir (EC: telefon, RSA: masaüstü); niyetin ya da sunucunun söylediği tür kullanılmaz.
// Masaüstü niyeti her zaman v2'dir (kullanici: masaüstündeki etkin kullanıcı); kullanıcı denetimi iki yolda aynıdır.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { KodluHata } = require('./dil');
const ekip = require('../mcp/ekip');

const kanonik = v => Array.isArray(v) ? `[${v.map(kanonik).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${kanonik(v[k])}`).join(',')}}`
  : JSON.stringify(v);

const guvenDosyasi = dizin => path.join(dizin, 'guvenilen.json');
const gorulenDosyasi = dizin => path.join(dizin, 'gorulen-niyet.json');
const oku = (f, v) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return v; } };
const yaz = (f, v) => { const g = `${f}.${process.pid}.tmp`; fs.writeFileSync(g, JSON.stringify(v, null, 2), { mode: 0o600 }); fs.renameSync(g, f); };

const guvenilenler = dizin => oku(guvenDosyasi(dizin), {});
// Her zaman zorunlu: güvenilen telefon yoksa dogrula() her niyeti reddeder.
const zorunlu = () => true;

const VARSAYILAN_KULLANICI = 'yerel';
const KULLANICI_KIMLIGI = /^[a-z][a-z0-9-]{1,31}$/;
const kayitKullanicisi = _g => VARSAYILAN_KULLANICI;
// Niyetin kullanıcısı: tek hesap ("yerel"). Kişi ayrımı kalktığı için eski kayıtlardaki kullanici yok sayılır.
function niyetKullanicisi(_g, _n) {
  return VARSAYILAN_KULLANICI;
}

function guvenlikKodu(acik) {
  const h = crypto.createHash('sha256').update(Buffer.from(acik, 'base64url')).digest('hex').slice(0, 8).toUpperCase();
  return `${h.slice(0, 4)}-${h.slice(4)}`;
}

// tur: yalnız gösterim için ('masaustu'); doğrulama anahtarın türüne bakar. Masaüstü kaydı da kullanıcısıyla yazılır
// (aynı Windows'ta iki kullanıcı: iki kayıt, iki Hello anahtarı).
function guvenEkle(dizin, telefon, ad, acik, kullanici = VARSAYILAN_KULLANICI, { tur } = {}) {
  if (!KULLANICI_KIMLIGI.test(String(kullanici))) throw new Error(`kullanıcı kimliği geçersiz: ${kullanici}`);
  yaz(guvenDosyasi(dizin), { ...guvenilenler(dizin), [telefon]: { ad, acik, kod: guvenlikKodu(acik), kullanici, eklendi: Date.now(), ...(tur === 'masaustu' ? { tur } : {}) } });
}
function guvenKaldir(dizin, telefon) {
  const g = guvenilenler(dizin);
  delete g[telefon];
  yaz(guvenDosyasi(dizin), g);
}

// Aynı niyet iki kez yürütülmez (sunucu tekrar gönderse bile). 3 günden eskiler unutulur.
function gorulduIsaretle(dizin, id) {
  const g = oku(gorulenDosyasi(dizin), {});
  if (g[id]) return false;
  const sinir = Date.now() - 3 * 24 * 3600 * 1000;
  for (const [k, z] of Object.entries(g)) if (z < sinir) delete g[k];
  g[id] = Date.now();
  yaz(gorulenDosyasi(dizin), g);
  return true;
}

// Masaüstü niyetinin oturum belgesi Hello anahtarıyla (uzun) doğrulanır; döner: niyeti doğrulayacak oturum anahtarı.
// Niyet oturum açıkken imzalanmış olmalı (bas - 1 dk ≤ zaman ≤ bitis); oturum en çok 10 dakika.
const OTURUM_AZAMI = 10 * 60 * 1000, OTURUM_PAYI = 60 * 1000;
const MASAUSTU_TURLERI = ['terminal'];
function helloOturumu(uzun, n) {
  const o = n.oturum;
  if (!o || typeof o !== 'object') throw new KodluHata('hello_oturum_yok');
  if (!(uzun.asymmetricKeyDetails?.modulusLength >= 2048)) throw new KodluHata('hello_zayif');
  const bas = Number(o.bas), bitis = Number(o.bitis);
  if (o.v !== 1 || typeof o.acik !== 'string' || !Number.isSafeInteger(bas) || !Number.isSafeInteger(bitis) || !(bitis > bas) || bitis - bas > OTURUM_AZAMI) throw new KodluHata('hello_gecersiz');
  const belge = Buffer.from(`kopru-oturum-v1\n${kanonik({ v: 1, telefon: n.telefon, acik: o.acik, bas, bitis })}`);
  if (!crypto.verify('sha256', belge, { key: uzun, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(String(o.imza || ''), 'base64url'))) throw new KodluHata('hello_imza');
  const z = Number(n.zaman);
  if (!(z >= bas - OTURUM_PAYI && z <= bitis)) throw new KodluHata('hello_dolmus');
  let k;
  try { k = crypto.createPublicKey({ key: Buffer.from(o.acik, 'base64url'), format: 'der', type: 'spki' }); } catch { throw new KodluHata('oturum_anahtari_okunamadi'); }
  if (k.asymmetricKeyType !== 'ec' || k.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new KodluHata('oturum_anahtari_p256');
  return k;
}

// Doğrular ve niyeti döner; geçmezse hata fırlatır. yas: kabul edilen en eski niyet (ms); ileri: saat farkı payı.
// Dönen niyette kullanici her zaman güven kaydındaki kullanıcıdır (v1'de de).
function dogrula(dizin, niyetHam, imza, { turler, yas = 30 * 60 * 1000, ileri = 10 * 60 * 1000, tekrarDenetle = true, ayar: ayarSecenek = null } = {}) {
  if (!niyetHam || !imza) throw new KodluHata('imzasiz');
  let n;
  try { n = typeof niyetHam === 'string' ? JSON.parse(niyetHam) : niyetHam; } catch { throw new KodluHata('niyet_okunamadi'); }
  if (!n || ![1, 2].includes(n.v) || !/^[0-9a-f]{16,32}$/.test(String(n.id))) throw new KodluHata('niyet_bicimi');
  if (turler && !turler.includes(n.tur)) throw new KodluHata('niyet_turu_beklenmeyen', { tur: String(n.tur).slice(0, 40) });
  if (n.kaynak === 'ekip' && n.tur === 'izin') {
    const ayar = ayarSecenek || oku(path.join(dizin, 'ayar.json'), {});
    const kullanici = String(n.kullanici || VARSAYILAN_KULLANICI);
    if (!KULLANICI_KIMLIGI.test(kullanici) || !ekip.izinGecerli(ayar, n, imza)) throw new KodluHata('imza_gecersiz');
    const fark = Date.now() - Number(n.zaman);
    if (!(fark < yas && fark > -ileri)) throw new KodluHata('niyet_eski');
    if (tekrarDenetle && !gorulduIsaretle(dizin, n.id)) throw new KodluHata('niyet_kullanildi');
    return { ...n, kullanici };
  }
  const g = guvenilenler(dizin)[n.telefon];
  if (!g) throw new KodluHata('niyet_guvenilmeyen');
  const uzun = crypto.createPublicKey({ key: Buffer.from(g.acik, 'base64url'), format: 'der', type: 'spki' });
  // Masaüstü anahtarı yalnız terminal komutu imzalar (görev, izin, erişim, tam kilit telefonun işidir).
  if (uzun.asymmetricKeyType === 'rsa' && !MASAUSTU_TURLERI.includes(n.tur)) throw new KodluHata('masaustu_niyet_turu', { tur: String(n.tur).slice(0, 40) });
  if (uzun.asymmetricKeyType === 'rsa' && n.v !== 2) throw new KodluHata('masaustu_niyet_v2');
  const anahtar = uzun.asymmetricKeyType === 'rsa' ? helloOturumu(uzun, n) : uzun;
  const tamam = crypto.verify('sha256', Buffer.from(`kopru-niyet-v1\n${kanonik(n)}`), { key: anahtar, dsaEncoding: 'ieee-p1363' }, Buffer.from(String(imza), 'base64url'));
  if (!tamam) throw new KodluHata('imza_gecersiz');
  const kullanici = niyetKullanicisi(g, n);
  const fark = Date.now() - Number(n.zaman);
  if (!(fark < yas && fark > -ileri)) throw new KodluHata('niyet_eski');
  if (tekrarDenetle && !gorulduIsaretle(dizin, n.id)) throw new KodluHata('niyet_kullanildi');
  return { ...n, kullanici };
}

// Kullanıcı silinince (kopru kullanici sil) onun telefonları güvenilenlerden çıkar. Döner: çıkarılan kimlikler.
function kullaniciGuveniniKaldir(dizin, kullanici) {
  const g = guvenilenler(dizin), cikan = Object.keys(g).filter(id => (g[id]?.kullanici || VARSAYILAN_KULLANICI) === kullanici);
  for (const id of cikan) delete g[id];
  if (cikan.length) yaz(guvenDosyasi(dizin), g);
  return cikan;
}

const ozetHex = veri => crypto.createHash('sha256').update(veri).digest('hex');

module.exports = { kanonik, zorunlu, guvenilenler, guvenlikKodu, guvenEkle, guvenKaldir, kullaniciGuveniniKaldir, dogrula, ozetHex, kayitKullanicisi, VARSAYILAN_KULLANICI, KULLANICI_KIMLIGI, OTURUM_AZAMI };
