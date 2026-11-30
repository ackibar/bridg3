// Ekip anahtarı: yalnız kullanıcının bilgisayarlarında duran ortak gizli (ayar.json "ekip", 32 bayt hex).
// Sunucuya hiç gitmez. İki iş görür:
//  1. Makineden makineye görevler bununla imzalanır; alıcı imzayı doğrularsa görev gerçekten kendi
//     makinelerinden gelmiştir ve onaysız başlatılabilir (telefon ya da sunucu bu imzayı üretemez).
//  2. Kütüphane kayıtları bununla (makine) ya da güvenilen telefonun ECDSA imzasıyla (telefon)
//     imzalıdır; içerik göreve eklenmeden önce doğrulanır, sunucuda değiştirilmiş kayıt kullanılmaz.
//  3. Rutin kayıtları da öyle (bkz. rutin-ortak.js): rutin görevi yalnız imzası tutan kayda birebir
//     uyuyorsa onaysız başlar.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { rutinAlanlari, rutinTemizle, tetikMi } = require('./rutin-ortak');
const { yuvaHesabi } = require('./isci-sec');

const kanonik = v => Array.isArray(v) ? `[${v.map(kanonik).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).filter(k => v[k] !== undefined && v[k] !== null).sort().map(k => `${JSON.stringify(k)}:${kanonik(v[k])}`).join(',')}}`
  : JSON.stringify(v);

const anahtar = ayar => (/^[0-9a-f]{64}$/.test(ayar?.ekip || '') ? Buffer.from(ayar.ekip, 'hex') : null);

function imzala(ayar, tur, veri) {
  const a = anahtar(ayar);
  return a ? crypto.createHmac('sha256', a).update(`bridg3-ekip-v1\n${tur}\n${kanonik(veri)}`).digest('hex') : null;
}

function esitHex(a, b) {
  const x = Buffer.from(String(a || ''), 'hex'), y = Buffer.from(String(b || ''), 'hex');
  return x.length === 32 && x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Görevin imzalanan alanları: gönderen ve alıcı adları dahil (başka makineye yönlendirilemesin).
// Sonradan eklenen alanlar boşken null olur ve kanonik biçimde atlanır: eski imzalar geçerli kalır.
// gerekenler: sunucunun sakladığı JSON metni (ör. '["premiere","ame"]').
// Çok kullanıcı (aşama 3): kullanici, hesap ve sabit de imzalanır. Varsayılan kullanıcı ("yerel") yazılmaz, yani
// Birinci hesabın görevi eski biçimle aynı baytları verir; sunucu görevi başka kullanıcıya yazarsa imza tutmaz.
// Bu üç alandan önceki imza (gorevAlanlariV1) yalnız varsayılan kullanıcının görevinde kabul edilir: göçten önce
// gönderilmiş görevlerde hesap sonradan doldu. hesap ve sabit yalnız gösterimdir; yönlendirme kime ile zaten imzalı.
const VARSAYILAN_KULLANICI = 'yerel';
const varsayilanKullaniciMi = g => !g.kullanici || g.kullanici === VARSAYILAN_KULLANICI;
const gorevAlanlariV1 = g => ({ kimden: g.kimden, kime: g.kime, baslik: g.baslik, metin: g.metin, proje: g.proje || null, kutuphane: g.kutuphane || null, model: g.model || null, efor: g.efor || null, gerekenler: g.gerekenler || null });
const gorevAlanlari = g => ({ ...gorevAlanlariV1(g), kullanici: varsayilanKullaniciMi(g) ? null : g.kullanici, hesap: g.hesap || null, sabit: g.sabit ? 1 : null });
const gorevImzala = (ayar, g) => imzala(ayar, 'gorev', gorevAlanlari(g));
// Yedek işçi yuvalarında (-GM, -CX, -OC, -OC2) gönderen yuvaHesabi ile hesabı ('gemini', 'codex', 'opencode') imzalar;
// sunucuda yuvanın hesabı henüz boşsa (göç/dağıtım öncesi) görev hesap: null döner. kime zaten imzalı olduğu için
// yuvanın kendi sabit hesabıyla atılmış imza da kabul edilir.
const gorevEkiptenMi = (ayar, g) => !!g.ekip_imza && (esitHex(gorevImzala(ayar, g), g.ekip_imza)
  || (!g.hesap && !!yuvaHesabi(g.kime) && esitHex(gorevImzala(ayar, { ...g, hesap: yuvaHesabi(g.kime) }), g.ekip_imza))
  || (!!g.hesap && g.hesap === yuvaHesabi(g.kime) && esitHex(gorevImzala(ayar, { ...g, hesap: null }), g.ekip_imza))
  || (varsayilanKullaniciMi(g) && esitHex(imzala(ayar, 'gorev', gorevAlanlariV1(g)), g.ekip_imza)));

// Kişi başı kütüphane: sahip (kullanici) ve paylasilan da imzalanır. Birinci hesabın özel kaydında ikisi de boştur (atlanır),
// yani bugünkü kayıtların imzası aynı kalır; sunucu kaydı başkasına yazarsa ya da paylaşılan yaparsa imza tutmaz.
const kayitAlanlari = k => ({ kategori: k.kategori, ad: k.ad, icerik: k.icerik, kullanici: varsayilanKullaniciMi(k) ? null : k.kullanici, paylasilan: k.paylasilan ? 1 : null });
const kayitImzala = (ayar, k) => ({ tur: 'ekip', mac: imzala(ayar, 'kutuphane', kayitAlanlari(k)) });

const ozetHex = v => crypto.createHash('sha256').update(v).digest('hex');

// Telefon niyetinin sürümü (yerel/imza.js ile aynı kural): v1 ya da v2; v2'deki kullanici güven kaydındakiyle
// aynı olmalı (kaydında kullanici olmayan telefon "yerel").
const NIYET_SURUMLERI = [1, 2];
const niyetKullanicisiTutar = (g, n) => n.v !== 2 || n.kullanici === (g.kullanici || VARSAYILAN_KULLANICI);

const guvenKaydi = (dizin, telefon) => {
  try { return JSON.parse(fs.readFileSync(path.join(dizin, 'guvenilen.json'), 'utf8'))[telefon] || null; } catch { return null; }
};

// Niyetin imzası güvenilen telefonun anahtarıyla mı (bkz. yerel/imza.js ve public/depo.js imzala).
function niyetImzasiGecerli(dizin, n, imza) {
  const g = guvenKaydi(dizin, n.telefon);
  if (!g || !niyetKullanicisiTutar(g, n)) return false;
  const acik = crypto.createPublicKey({ key: Buffer.from(g.acik, 'base64url'), format: 'der', type: 'spki' });
  return crypto.verify('sha256', Buffer.from(`kopru-niyet-v1\n${kanonik(n)}`), { key: acik, dsaEncoding: 'ieee-p1363' }, Buffer.from(String(imza || ''), 'base64url'));
}

// Telefon imzası: niyet { tur: 'kutuphane', kategori, ad, ozet: sha256(icerik), paylasilan? } güvenilen telefonun anahtarıyla.
// Kaydın sahibi telefonun güven kaydındaki kullanıcıdır (yoksa birinci hesap); sunucunun yazdığı sahip ve paylasilan buna uymalı.
function telefonImzasiGecerli(dizin, k, imza) {
  const n = imza?.niyet;
  if (!n || !NIYET_SURUMLERI.includes(n.v) || n.tur !== 'kutuphane' || n.kategori !== k.kategori || n.ad !== k.ad) return false;
  if (n.ozet !== ozetHex(k.icerik)) return false;
  if (!!n.paylasilan !== !!k.paylasilan || (guvenKaydi(dizin, n.telefon)?.kullanici || VARSAYILAN_KULLANICI) !== (k.kullanici || VARSAYILAN_KULLANICI)) return false;
  return niyetImzasiGecerli(dizin, n, imza.imza);
}

// İmzası doğrulanmış kayıt kişiye görünür mü: kendi kaydı ya da paylaşılan (sahip ve paylasilan imzalı, bkz. yukarısı).
const kayitGorunur = (k, kullanici) => !!k.paylasilan || (k.kullanici || VARSAYILAN_KULLANICI) === (kullanici || VARSAYILAN_KULLANICI);

function kayitGecerli(ayar, dizin, k) {
  const i = k.imza || {};
  if (i.tur === 'ekip') return esitHex(imzala(ayar, 'kutuphane', kayitAlanlari(k)), i.mac);
  if (i.tur === 'telefon') { try { return telefonImzasiGecerli(dizin, k, i); } catch { return false; } }
  return false;
}

// Tailscale üzerinden doğrudan dosya aktarımı (yerel/dogrudan.js): gönderen, alıcı, yol, boyut,
// içerik özeti ve zaman imzalanır; alıcı yalnız bu imzayla gelen akışı diske yazar.
const dogrudanAlanlari = v => ({ kimden: v.kimden, kime: v.kime, dosya: v.dosya, gorev: v.gorev || null, boyut: v.boyut, sha256: v.sha256, zaman: v.zaman });
const dogrudanImzala = (ayar, v) => imzala(ayar, 'dogrudan', dogrudanAlanlari(v));
const dogrudanGecerli = (ayar, v, imza) => esitHex(dogrudanImzala(ayar, v), imza);

// Rutin kaydı: makine ekip anahtarıyla (HMAC), telefon imzalı niyetle { tur: 'rutin', islem: 'yaz',
// rutin: id, ozet: sha256(kanonik(alanlar)) } imzalar (bkz. rutin-ortak.js; aç/kapat da 'yaz'dır).
// alanlarda null yoktur: telefonun, sunucunun ve buranın kanonik biçimi aynı baytları verir.
const rutinImzala = (ayar, r) => ({ tur: 'ekip', mac: imzala(ayar, 'rutin', rutinAlanlari(r)) });
function rutinGecerli(ayar, dizin, r) {
  const i = r?.imza || {};
  try {
    const alanlar = rutinAlanlari(rutinTemizle(r));
    if (i.tur === 'ekip') return esitHex(imzala(ayar, 'rutin', alanlar), i.mac);
    const n = i.niyet;
    if (i.tur !== 'telefon' || !n || !NIYET_SURUMLERI.includes(n.v) || n.tur !== 'rutin' || n.islem !== 'yaz' || n.rutin !== r.id) return false;
    return n.ozet === ozetHex(kanonik(alanlar)) && niyetImzasiGecerli(dizin, n, i.imza);
  } catch { return false; }
}

// "Şimdi çalıştır": takvim dışı tetik ayrıca imzalıdır (makine: HMAC { rutin, tetik }; telefon: imzalı
// niyet { tur: 'rutin', islem: 'calistir', rutin: id }, tetik niyetin zamanı).
const rutinCalistirImzala = (ayar, id, tetik) => imzala(ayar, 'rutin-calistir', { rutin: id, tetik });
function elleCalistirmaGecerli(ayar, dizin, id, tetik, e) {
  if (e?.tur === 'ekip') return esitHex(rutinCalistirImzala(ayar, id, tetik), e.mac);
  const n = e?.niyet;
  if (e?.tur !== 'telefon' || !n || !NIYET_SURUMLERI.includes(n.v) || n.tur !== 'rutin' || n.islem !== 'calistir' || n.rutin !== id || Number(n.zaman) !== tetik) return false;
  try { return niyetImzasiGecerli(dizin, n, e.imza); } catch { return false; }
}

const OTOMATIK_TAZELIK = 30 * 60 * 1000;
const metinListe = v => { try { const l = typeof v === 'string' ? JSON.parse(v) : v; return JSON.stringify(Array.isArray(l) ? l : []); } catch { return '?'; } };

// Rutin görevi onaysız başlayabilir mi. Döner: null (evet) ya da nedeni. Kullanım kaydına dokunmaz.
// g.rutin: { id, tetik, elle? }; r: sunucudan alınan rutin kaydı.
function rutinGorevDenetle(ayar, dizin, g, r, simdi = Date.now()) {
  let v;
  try { v = typeof g.rutin === 'string' ? JSON.parse(g.rutin) : g.rutin; } catch {}
  const tetik = Number(v?.tetik);
  if (!v || !r || r.id !== v.id) return 'rutin kaydı yok';
  if (!rutinGecerli(ayar, dizin, r)) return 'rutin imzası geçersiz';
  if (!r.acik) return 'rutin kapalı';
  if (r.onay_iste) return 'rutin onay istiyor';
  if (g.metin !== r.metin || g.baslik !== r.ad || g.kimden !== `Rutin · ${r.ad}` || (g.proje || null) !== null || (g.gerekenler || null) !== null
    || (g.model || null) !== (r.model || null) || (g.efor || null) !== (r.efor || null) || metinListe(g.kutuphane) !== metinListe(r.kutuphane)) return 'görev rutin kaydıyla uyuşmuyor';
  if (r.kime !== 'otomatik' && r.kime !== g.kime) return 'görev rutinin cihazına değil';
  if (!Number.isSafeInteger(tetik) || Math.abs(simdi - tetik) > OTOMATIK_TAZELIK) return 'tetik 30 dakikadan eski';
  if (v.elle ? !elleCalistirmaGecerli(ayar, dizin, r.id, tetik, v.elle) : !tetikMi(rutinTemizle(r).zaman, r.saat_dilimi, tetik)) return 'tetik rutinin takviminde değil';
  return null;
}

// Onaysız başlatma kararı: ayar açık; görev ekip imzalı ve taze (sunucu eski bir görevi yeniden
// gönderemesin) ya da imzalı rutin kaydına birebir uyan rutin görevi; ve bu imza / (rutin, tetik)
// bu dizinde daha önce kullanılmamış (aynı görev iki kez başlamasın).
// rutin: sunucudan alınan rutin kaydı (istemci.otomatikMi getirir). Rutin tetiğinin tazeliği bu makinenin
// saatiyle ölçülür (simdi), sunucunun bildirdiğiyle değil.
function otomatikBaslasinMi(ayar, dizin, g, durum, rutin = null, simdi = Date.now()) {
  if (!durum?.otomatik) return false;
  let anahtar;
  if (g.rutin) {
    if (rutinGorevDenetle(ayar, dizin, g, rutin, simdi)) return false;
    anahtar = `rutin:${rutin.id}:${JSON.parse(g.rutin).tetik}`;
  } else {
    if (!gorevEkiptenMi(ayar, g)) return false;
    if (Math.abs((durum.simdi || simdi) - Number(g.olusma || 0)) > OTOMATIK_TAZELIK) return false;
    anahtar = g.ekip_imza;
  }
  const f = path.join(dizin, 'otomatik.json');
  let liste = [];
  try { liste = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
  if (liste.includes(anahtar)) return false;
  liste.push(anahtar);
  fs.writeFileSync(f, JSON.stringify(liste.slice(-500)), { mode: 0o600 });
  return true;
}

// Windows'tan "Tam kilit" (kopru tam-kilit): niyet { v, tur: 'tam_kilit', id, zaman, kimden } makinenin ekip
// anahtarıyla imzalanır; Mac imzayı doğrulamadan SSH anahtarlarına dokunmaz (sunucu bu imzayı üretemez).
const tamKilitAlanlari = n => ({ v: n.v, tur: n.tur, id: n.id, zaman: n.zaman, kimden: n.kimden });
const tamKilitImzala = (ayar, n) => imzala(ayar, 'tam_kilit', tamKilitAlanlari(n));
const tamKilitGecerli = (ayar, n, imza) => !!n && n.tur === 'tam_kilit' && esitHex(tamKilitImzala(ayar, n), imza);

// Makineden makineye oturum komutu (gecmis, ad, surdur): masaüstünden başka makinedeki oturumu açarken/sürdürürken
// ortak ekip anahtarıyla imzalanır; hedef makinedeki servis doğrulayıp yürütür.
const komutAlanlari = n => ({
  v: n.v || 2, tur: n.tur, id: n.id, zaman: n.zaman, kimden: n.kimden || null, cihaz: n.cihaz || null,
  kullanici: varsayilanKullaniciMi(n) ? null : n.kullanici, oturum: n.oturum || null,
  metin: n.metin || null, ad: n.ad || null, yer: n.yer || null, model: n.model || null, efor: n.efor || null,
  chrome: n.chrome ? 1 : null,
});
const komutImzala = (ayar, n) => imzala(ayar, 'komut', komutAlanlari(n));
const komutGecerli = (ayar, n, imza) => !!n && ['gecmis', 'ad', 'surdur'].includes(n.tur) && esitHex(komutImzala(ayar, n), imza);

// Masaüstü bildirim merkezinden verilen izin ve görev başlatma onayı: aynı kullanıcının bilgisayarlarında
// duran ekip anahtarıyla (HMAC) imzalanır; alıcı makinedeki kanca ve servis imzayı doğrulamadan yürütmez.
const izinAlanlari = n => ({
  v: 2, tur: 'izin', id: n.id, izin: n.izin, karar: n.karar, ozet: n.ozet || null,
  kullanici: n.kullanici || VARSAYILAN_KULLANICI, zaman: Number(n.zaman),
  ...(n.mesaj ? { mesaj: n.mesaj } : {}), ...(n.cevaplar ? { cevaplar: n.cevaplar } : {}),
});
function izinImzala(ayar, v, simdi = Date.now()) {
  if (!anahtar(ayar)) return null;
  const n = izinAlanlari({
    ...v,
    id: v.id || crypto.randomBytes(8).toString('hex'),
    zaman: Number(v.zaman) || simdi,
  });
  const mac = imzala(ayar, 'izin', n);
  if (!mac) return null;
  const tam = { ...n, kaynak: 'ekip' };
  return { niyet: JSON.stringify(tam), imza: mac, nesne: tam };
}
const izinGecerli = (ayar, n, imza) => !!n && n.tur === 'izin' && n.v === 2 && esitHex(imzala(ayar, 'izin', izinAlanlari(n)), imza);

// Ortak pano (Mac ↔ Windows): içerik ekip anahtarından türetilen kullanıcıya özel AES-256-GCM anahtarıyla
// uçtan uca şifrelenir (12B IV + şifreli + 16B etiket) ve üst veri (id, cihaz, kullanici, tur, mime, boyut,
// şifreli baytların sha256 özeti, telefon, zaman) ekip HMAC imzasıyla imzalanır.
function panoAnahtari(ayar, kullanici = VARSAYILAN_KULLANICI) {
  const a = anahtar(ayar);
  return a ? crypto.createHmac('sha256', a).update(`bridg3-pano-aes-v1\n${kullanici || VARSAYILAN_KULLANICI}`).digest() : null;
}

function panoSifrele(ayar, veri, kullanici = VARSAYILAN_KULLANICI) {
  const k = panoAnahtari(ayar, kullanici);
  if (!k) return null;
  const ham = Buffer.isBuffer(veri) ? veri : Buffer.from(String(veri ?? ''), 'utf8');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([c.update(ham), c.final()]);
  const bayt = Buffer.concat([iv, enc, c.getAuthTag()]);
  return { sifreli: bayt.toString('base64'), ozet: ozetHex(bayt), bayt, boyut: ham.length };
}

function panoCoz(ayar, sifreli, kullanici = VARSAYILAN_KULLANICI) {
  const k = panoAnahtari(ayar, kullanici);
  if (!k || !sifreli) return null;
  try {
    const bayt = Buffer.isBuffer(sifreli) ? sifreli : Buffer.from(String(sifreli), 'base64');
    if (bayt.length < 28) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', k, bayt.subarray(0, 12));
    d.setAuthTag(bayt.subarray(bayt.length - 16));
    return Buffer.concat([d.update(bayt.subarray(12, bayt.length - 16)), d.final()]);
  } catch { return null; }
}

const panoAlanlari = p => ({ id: p.id, cihaz: p.cihaz, kullanici: varsayilanKullaniciMi(p) ? null : p.kullanici, tur: p.tur, mime: p.mime || null, boyut: Number(p.boyut), ozet: p.ozet, telefon: p.telefon ? 1 : null, zaman: Number(p.zaman) });
const panoImzala = (ayar, p) => imzala(ayar, 'pano', panoAlanlari(p));
function panoGecerli(ayar, p, sifreli = null) {
  if (!p || !p.imza || !esitHex(panoImzala(ayar, p), p.imza)) return false;
  if (sifreli !== null && sifreli !== undefined) {
    const bayt = Buffer.isBuffer(sifreli) ? sifreli : Buffer.from(String(sifreli), 'base64');
    if (ozetHex(bayt) !== p.ozet) return false;
  }
  return true;
}

module.exports = { otomatikBaslasinMi, rutinGorevDenetle, rutinImzala, rutinGecerli, rutinCalistirImzala, dogrudanImzala, dogrudanGecerli, gorevImzala, gorevEkiptenMi, kayitImzala, kayitGecerli, kayitGorunur, tamKilitImzala, tamKilitGecerli, komutImzala, komutGecerli, izinImzala, izinGecerli, panoAnahtari, panoSifrele, panoCoz, panoImzala, panoGecerli, ekipVar: ayar => !!anahtar(ayar) };
