// Kendi sunucun: dışarıdan bağlanma (tünel). Yalnız köprü ayarında sunucu_modu 'yerel' iken yerel-sunucu.js çağırır;
// bu ayar yoksa (bizim Cloudflare kurulumumuz) hiçbir işlev çalışmaz, hiçbir şey indirilmez.
//
// Neden: telefon uygulaması https://localhost içinde açılır; yerel ağdaki http://<ip>:47321'e istek atamaz (karışık içerik).
// cloudflared (Cloudflare, Apache-2.0, masaustu/ana/ucuncu/LISANSLAR.txt) yerel sunucuya https adresi verir; telefon evde de
// dışarıda da bu adresi kullanır.
//
// Türler (köprü ayar.json → tunel: { tur, adres, token_sifreli | token }):
//   hizli  (varsayılan): hesapsız "quick tunnel" → https://<rastgele>.trycloudflare.com; her açılışta adres değişir.
//   kalici: kullanıcının kendi ücretsiz Cloudflare hesabındaki adlandırılmış tünel; token ile çalışır, adres sabit (ayar.adres).
//   tailscale: kullanıcının kendi kurduğu Tailscale (gömülmez, indirilmez; tunel-tailscale.js); https yoksa adres verilmez.
//   kapali: tünel yok (yalnız yerel ağ).
// Token: Electron safeStorage varsa şifreli (token_sifreli, base64), yoksa düz (token; dosya 0600). Süreç argümanına
// yazılmaz (ps'te görünmesin): cloudflared TUNNEL_TOKEN ortam değişkeninden okur. Günlüğe giden her satır temizle()'den geçer.
//
// İkili dosya repoda yok. Aranan yerler: (a) paket içi <resources>/bin/<ikiliAdi> (paketleme koyar), (b) kullanıcı veri
// klasörü <userData>/bin/<ikiliAdi>. İkisi de yoksa ilk kullanımda GitHub resmi sürümünden (SURUM sabit) bir kez indirilir,
// SHA-256 tutmazsa atılır.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { spawn } = require('child_process');

// Sabit sürüm. SHA-256: GitHub'ın varlık özeti (releases API "digest"). Darwin .tgz'lerde sürüm notundaki değer
// noterlik sonrası yeniden yüklenen dosyayla tutmuyor; indirilen dosyanın özeti "digest" alanıdır.
const SURUM = '2026.11.0';
const KAYNAK = `https://github.com/cloudflare/cloudflared/releases/download/${SURUM}/`;
const IKILILER = {
  'darwin-arm64': { varlik: 'cloudflared-darwin-arm64.tgz', sha256: '8c2f90277ef06a6080bb40b964d33f09f1188102f8798f2e344174b6cf41accf', tgz: true },
  'darwin-x64': { varlik: 'cloudflared-darwin-amd64.tgz', sha256: '8a59d51120cebbe902f0a8d6e1b7a7fd4f9a5bb4dcb3e0f05872483e75e7db6b', tgz: true },
  'win32-x64': { varlik: 'cloudflared-windows-amd64.exe', sha256: 'd5c1d82031da6253dcdcff64c944cd0fe063016edeb2e4fd088075fc9bd52d0a', tgz: false },
};
const TURLER = ['hizli', 'kalici', 'tailscale', 'kapali'];

const ikiliAdi = (platform = process.platform, arch = process.arch) => `cloudflared-${platform}-${arch}${platform === 'win32' ? '.exe' : ''}`;
const destekliMi = (platform = process.platform, arch = process.arch) => Object.hasOwn(IKILILER, `${platform}-${arch}`);

// --- Ayar ---

// Kopru ayarından tünel ayarı. sunucu_modu 'yerel' değilse her zaman kapali. Döner: { tur, adres, tokenVar }.
function ayarCoz(kopruAyar) {
  if (kopruAyar?.sunucu_modu !== 'yerel') return { tur: 'kapali', adres: '', tokenVar: false };
  const t = kopruAyar.tunel && typeof kopruAyar.tunel === 'object' ? kopruAyar.tunel : {};
  const tur = TURLER.includes(t.tur) ? t.tur : 'hizli';
  return { tur, adres: adresTemizle(t.adres) || '', tokenVar: !!(t.token_sifreli || t.token) };
}

// Kalıcı adres: "https://bridg3.ornek.com" ya da "bridg3.ornek.com" → "https://bridg3.ornek.com"; geçersizse null.
function adresTemizle(a) {
  const s = String(a ?? '').trim().replace(/\/+$/, '');
  if (!s) return null;
  const u = /^https?:\/\//i.test(s) ? s.replace(/^http:/i, 'https:') : `https://${s}`;
  return /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i.test(u) ? u.toLowerCase() : null;
}

// Yapıştırılan metinden token: Cloudflare panosu "cloudflared service install eyJ..." komutunu gösterir; komutun tamamı da olur.
function tokenAyikla(metin) {
  const s = String(metin ?? '').trim();
  const m = s.match(/eyJ[A-Za-z0-9+/_-]{30,}={0,2}/g);
  if (m) return m[m.length - 1];
  return /^[A-Za-z0-9+/_-]{40,4096}={0,2}$/.test(s) ? s : null;
}

function tokenSifrele(token, safeStorage) {
  if (safeStorage?.isEncryptionAvailable?.()) return { token_sifreli: safeStorage.encryptString(token).toString('base64') };
  return { token };
}
function tokenCoz(tunelAyar, safeStorage) {
  if (tunelAyar?.token_sifreli) {
    try { return safeStorage?.isEncryptionAvailable?.() ? safeStorage.decryptString(Buffer.from(tunelAyar.token_sifreli, 'base64')) : null; } catch { return null; }
  }
  return typeof tunelAyar?.token === 'string' ? tunelAyar.token : null;
}

// Köprü ayar.json'a tünel ayarını yazar (öbür alanlara dokunmaz). yama: { tur?, adres?, token? (düz metin; '' siler) }.
// Döner: ayarCoz sonucu. Hata: Error(kod) — 'tur_gecersiz' | 'adres_gecersiz' | 'token_gecersiz' | 'kalici_eksik'.
function ayarYaz({ ayarDizini, yama = {}, safeStorage }) {
  const dosya = path.join(ayarDizini, 'ayar.json');
  let a = {};
  try { a = JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch {}
  const eski = a.tunel && typeof a.tunel === 'object' ? a.tunel : {};
  const yeni = { tur: TURLER.includes(eski.tur) ? eski.tur : 'hizli', adres: eski.adres || '' };
  if (eski.token_sifreli) yeni.token_sifreli = eski.token_sifreli;
  else if (eski.token) yeni.token = eski.token;
  if (yama.tur !== undefined) { if (!TURLER.includes(yama.tur)) throw new Error('tur_gecersiz'); yeni.tur = yama.tur; }
  if (yama.adres !== undefined) {
    const ad = yama.adres === '' ? '' : adresTemizle(yama.adres);
    if (ad === null) throw new Error('adres_gecersiz');
    yeni.adres = ad;
  }
  if (yama.token !== undefined) {
    delete yeni.token; delete yeni.token_sifreli;
    if (yama.token !== '') {
      const tk = tokenAyikla(yama.token);
      if (!tk) throw new Error('token_gecersiz');
      Object.assign(yeni, tokenSifrele(tk, safeStorage));
    }
  }
  if (yeni.tur === 'kalici' && (!yeni.adres || !(yeni.token || yeni.token_sifreli))) throw new Error('kalici_eksik');
  fs.mkdirSync(ayarDizini, { recursive: true, mode: 0o700 });
  fs.writeFileSync(dosya, JSON.stringify({ ...a, tunel: yeni }, null, 2), { mode: 0o600 });
  try { fs.chmodSync(dosya, 0o600); } catch {} // var olan dosyada mode yazımda uygulanmaz; token içerebilir
  return ayarCoz({ ...a, tunel: yeni });
}

// --- Günlük ve stderr ---

// Günlüğe giden metinden gizli değerleri siler: verilen tokenlar, "--token <x>", uzun "eyJ..." dizileri, TUNNEL_TOKEN=.
function temizle(metin, gizliler = []) {
  let s = String(metin ?? '');
  for (const g of gizliler) if (g && g.length >= 8) s = s.split(g).join('***');
  return s.replace(/(--token[=\s]+)\S+/gi, '$1***').replace(/(TUNNEL_TOKEN=)\S+/g, '$1***').replace(/eyJ[A-Za-z0-9+/_-]{20,}={0,2}/g, '***');
}

// cloudflared çıktısından hızlı tünel adresi (api.trycloudflare.com istek adresidir, alınmaz). Yoksa null.
function adresAyikla(metin) {
  for (const m of String(metin ?? '').matchAll(/https:\/\/([a-z0-9-]+)\.trycloudflare\.com\b/gi)) {
    if (m[1].toLowerCase() !== 'api') return `https://${m[1].toLowerCase()}.trycloudflare.com`;
  }
  return null;
}
// Kalıcı tünelde bağlantı kuruldu satırı (cloudflared: "Registered tunnel connection connIndex=0 ...").
const baglandiMi = metin => /Registered tunnel connection/i.test(String(metin ?? ''));

// cloudflared argümanları. Token argümanda değil, ortamda (TUNNEL_TOKEN).
function argumanlar(tur, port) {
  if (tur === 'hizli') return ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`];
  if (tur === 'kalici') return ['tunnel', '--no-autoupdate', 'run'];
  return null;
}

// --- İkili dosya: bulma ve indirme ---

function ikiliBul({ kaynakDizini, ikiliDizini, platform = process.platform, arch = process.arch, varMi = f => fs.existsSync(f) }) {
  const ad = ikiliAdi(platform, arch);
  for (const d of [kaynakDizini && path.join(kaynakDizini, 'bin'), ikiliDizini]) {
    if (d && varMi(path.join(d, ad))) return path.join(d, ad);
  }
  // Windows paketi (paket-win.sh) ikiliyi resources\bin\cloudflared.exe adıyla koyar.
  if (platform === 'win32' && kaynakDizini) {
    const exe = path.join(kaynakDizini, 'bin', 'cloudflared.exe');
    if (varMi(exe)) return exe;
  }
  return null;
}

// Küçük tar okuyucu: .tgz içindeki "cloudflared" dosyasını çıkarır (yalnız düz dosya, ustar başlığı).
function tarDosyaAl(tar, aranan = 'cloudflared') {
  let i = 0;
  while (i + 512 <= tar.length) {
    const bas = tar.subarray(i, i + 512);
    if (bas.every(b => b === 0)) break;
    const ad = bas.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
    const onek = bas.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '');
    const boy = parseInt(bas.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8);
    const tip = String.fromCharCode(bas[156] || 48);
    const tam = (onek ? `${onek}/${ad}` : ad).replace(/^\.\//, '');
    i += 512;
    if ((tip === '0' || tip === '\0') && path.posix.basename(tam) === aranan) return Buffer.from(tar.subarray(i, i + boy));
    i += Math.ceil(boy / 512) * 512;
  }
  return null;
}

const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');

// İndirir, SHA-256 doğrular, çıkarır, <ikiliDizini>/<ikiliAdi> olarak yazar (önce geçici ad, sonra yeniden adlandırma).
// fetch: testte sahte. Döner: dosya yolu. Hata: Error('desteklenmiyor' | 'indirilemedi' | 'ozet_tutmadi' | 'arsiv_bozuk').
async function indir({ ikiliDizini, platform = process.platform, arch = process.arch, fetch: f = globalThis.fetch, gunluk = () => {}, tablo = IKILILER }) {
  const bilgi = tablo[`${platform}-${arch}`];
  if (!bilgi) throw new Error('desteklenmiyor');
  const url = KAYNAK + bilgi.varlik;
  gunluk(`tunel indiriliyor ${url}`);
  let govde;
  try {
    const y = await f(url, { redirect: 'follow' });
    if (!y.ok) throw new Error(`HTTP ${y.status}`);
    govde = Buffer.from(await y.arrayBuffer());
  } catch (e) { gunluk(`tunel indirilemedi ${e.message}`); throw new Error('indirilemedi'); }
  if (sha256(govde) !== bilgi.sha256) { gunluk('tunel ozet tutmadi'); throw new Error('ozet_tutmadi'); }
  let ikili = govde;
  if (bilgi.tgz) {
    try { ikili = tarDosyaAl(zlib.gunzipSync(govde)); } catch { ikili = null; }
    if (!ikili?.length) throw new Error('arsiv_bozuk');
  }
  fs.mkdirSync(ikiliDizini, { recursive: true, mode: 0o700 });
  const hedef = path.join(ikiliDizini, ikiliAdi(platform, arch));
  const gecici = `${hedef}.indiriliyor-${process.pid}`;
  fs.writeFileSync(gecici, ikili, { mode: 0o755 });
  fs.renameSync(gecici, hedef);
  gunluk(`tunel indirildi ${SURUM}`);
  return hedef;
}

// --- Süreç ---

// Tek cloudflared sürecini yönetir: adresi yakalar, çökerse artan beklemeyle (1 sn → en çok 60 sn) yeniden başlatır,
// 60 sn'den uzun yaşadıysa bekleme sıfırlanır. adresDegisti(adres|''), durumDegisti(durum).
function surecYonet({ ikili, tur, port, token = null, adres: kaliciAdres = '', spawnFn = spawn, env = process.env,
  gunluk = () => {}, adresDegisti = () => {}, durumDegisti = () => {}, zamanla = setTimeout, iptal = clearTimeout,
  simdi = Date.now, ilkBekleme = 1000, enCok = 60e3, kararli = 60e3 }) {
  const arg = argumanlar(tur, port);
  if (!arg) throw new Error('tur_gecersiz');
  const gizli = token ? [token] : [];
  const yaz = m => gunluk(temizle(m, gizli).trim().slice(0, 300));
  let c = null, dur = false, bekleme = ilkBekleme, z = null, adres = '', durum = 'aciliyor', yenidenSayisi = 0;
  const durumYap = d => { if (d !== durum) { durum = d; durumDegisti(d); } };
  const adresYap = a => { if (a !== adres) { adres = a; adresDegisti(a); } };

  const basla = () => {
    if (dur) return;
    const t0 = simdi();
    durumYap('aciliyor');
    const ortam = { ...env };
    delete ortam.TUNNEL_TOKEN;
    if (tur === 'kalici') ortam.TUNNEL_TOKEN = token;
    try {
      c = spawnFn(ikili, arg, { env: ortam, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) { yaz(`tunel baslamadi ${e.message}`); return cikti(null); }
    let tampon = '';
    const oku = d => {
      const s = String(d);
      tampon = (tampon + s).slice(-4096);
      for (const satir of s.split('\n')) if (satir.trim()) yaz(`cloudflared ${satir}`);
      if (tur === 'hizli') { const a = adresAyikla(tampon); if (a) { adresYap(a); durumYap('acik'); } }
      else if (baglandiMi(tampon)) { adresYap(kaliciAdres); durumYap('acik'); }
    };
    c.stdout?.on('data', oku);
    c.stderr?.on('data', oku);
    // 'error' (ör. ikili açılamadı) sonrası 'exit' gelmeyebilir: ikisinden ilki sayılır.
    const bu = c;
    let bitti = false;
    const bitir = kod => { if (bitti) return; bitti = true; if (c === bu) cikti(kod, t0); };
    c.on('error', e => { yaz(`tunel hata ${e.message}`); bitir(null); });
    c.on('exit', kod => bitir(kod));
  };
  function cikti(kod, t0 = simdi()) {
    c = null;
    if (dur) return;
    // Hızlı tünelin adresi süreçle ölür; kalıcıda adres aynı kalır ama şimdilik ulaşılmaz.
    adresYap('');
    durumYap('yeniden');
    if (simdi() - t0 > kararli) bekleme = ilkBekleme;
    yaz(`tunel cikis ${kod}; yeniden ${bekleme} ms`);
    yenidenSayisi++;
    z = zamanla(basla, bekleme);
    bekleme = Math.min(bekleme * 2, enCok);
  }
  basla();
  return {
    tur,
    adres: () => adres,
    durum: () => durum,
    yenidenSayisi: () => yenidenSayisi,
    calisiyor: () => !!c,
    durdur() {
      dur = true;
      if (z) iptal(z);
      const s = c; c = null;
      try { s?.kill(); } catch {}
      durum = 'kapali';
    },
  };
}

// --- Modül düzeyi (yerel-sunucu.js kullanır) ---

let etkin = null; // surecYonet sonucu
let son = { tur: 'kapali', durum: 'kapali', adres: '', neden: '' };
let indirme = null; // aynı anda tek indirme

function durumAl() { return { ...son, adres: etkin?.adres() || son.adres || '', surum: SURUM }; }


// Tüneli (yeniden) başlatır. ayar: ayarCoz sonucu; token: çözülmüş token (kalıcıda). Önceki tünel, yenisi adres alınca
// (ya da açılamazsa) kapanır: kalıcı adrese geçerken bağlı telefon eski tünelden "adres değişti" haberini alabilsin.
// Döner: { tur } ya da null (kapalı / desteklenmeyen platform / ikili yok).
async function baslat({ port, ayar, token = null, kaynakDizini, ikiliDizini, gunluk = () => {}, adresDegisti = () => {}, durumDegisti = () => {},
  fetch: f, spawnFn, platform = process.platform, arch = process.arch, ortam, ts = {} }) {
  const onceki = etkin;
  tsKapat();
  const bitirOnceki = () => { if (onceki && onceki !== etkin) { try { onceki.durdur(); } catch {} } };
  const guncelle = ek => { son = { ...son, ...ek }; durumDegisti(durumAl()); };
  if (!ayar || ayar.tur === 'kapali' || !port) {
    etkin = null; bitirOnceki();
    son = { tur: 'kapali', durum: 'kapali', adres: '', neden: '' };
    adresDegisti('');
    durumDegisti(durumAl());
    return null;
  }
  if (ayar.tur === 'kalici' && (!token || !ayar.adres)) { etkin = null; bitirOnceki(); guncelle({ tur: 'kalici', durum: 'hata', adres: '', neden: 'kalici_eksik' }); adresDegisti(''); return null; }
  if (ayar.tur === 'tailscale') return tailscaleBaslat({ port, gunluk, adresDegisti, durumDegisti, bitirOnceki, ts, guncelle });
  if (!destekliMi(platform, arch)) { guncelle({ tur: ayar.tur, durum: 'hata', neden: 'desteklenmiyor' }); return null; }
  let ikili = ikiliBul({ kaynakDizini, ikiliDizini, platform, arch });
  if (!ikili) {
    guncelle({ tur: ayar.tur, durum: 'indiriliyor', neden: '' });
    try {
      indirme = indirme || indir({ ikiliDizini, platform, arch, fetch: f, gunluk });
      ikili = await indirme;
    } catch (e) { guncelle({ durum: 'hata', neden: e.message }); return null; } finally { indirme = null; }
  }
  son = { tur: ayar.tur, durum: 'aciliyor', adres: '', neden: '' };
  let yeni = null;
  yeni = surecYonet({ ikili, tur: ayar.tur, port, token, adres: ayar.adres, spawnFn, env: ortam || process.env, gunluk,
    adresDegisti: a => { if (yeni !== etkin) return; son.adres = a; adresDegisti(a); if (a) bitirOnceki(); durumDegisti(durumAl()); },
    durumDegisti: d => { if (yeni !== etkin) return; son.durum = d; durumDegisti(durumAl()); } });
  etkin = yeni;
  // Yeni tünel 60 sn'de adres alamazsa eskisi yine kapanır (iki süreç birlikte kalmasın).
  if (onceki) setTimeout(bitirOnceki, 60e3).unref?.();
  return { tur: ayar.tur };
}

// Tailscale: süreç yok; serve kaydı açılır, hata varsa 60 sn'de bir yeniden denenir (kullanıcı Tailscale'i açınca kendiliğinden).
let tsNesne = null, tsZaman = null, tsNesil = 0;
function tsKapat() { tsNesil++; clearTimeout(tsZaman); tsZaman = null; try { tsNesne?.kapat?.(); } catch {} tsNesne = null; }
async function tailscaleBaslat({ port, gunluk, adresDegisti, durumDegisti, bitirOnceki, ts, guncelle }) {
  const tailscale = require('./tunel-tailscale');
  etkin = null;
  guncelle({ tur: 'tailscale', durum: 'aciliyor', adres: '', neden: '' });
  const nesil = tsNesil;
  const dene = async () => {
    tsZaman = null;
    let r;
    try { r = await tailscale.ac({ yerelPort: port, gunluk, ...ts }); } catch (e) { r = { durum: 'hata', neden: 'tailscale_serve_hata' }; gunluk(`tailscale ${e.message}`); }
    if (nesil !== tsNesil || son.tur !== 'tailscale') { r.kapat?.(); return; }
    if (r.durum === 'acik') {
      tsNesne = r;
      bitirOnceki();
      son = { tur: 'tailscale', durum: 'acik', adres: r.adres, neden: '' };
      adresDegisti(r.adres);
      durumDegisti(durumAl());
      return;
    }
    // https yoksa http adresi verilmez: telefon bağlanamaz, ekranda açıkça yazar.
    son = { tur: 'tailscale', durum: 'hata', adres: '', neden: r.neden };
    adresDegisti('');
    durumDegisti(durumAl());
    tsZaman = setTimeout(dene, ts.yenidenMs || 60e3);
    tsZaman.unref?.();
  };
  await dene();
  return { tur: 'tailscale' };
}

function durdur() {
  tsKapat();
  try { etkin?.durdur(); } catch {}
  etkin = null;
  son = { tur: son.tur, durum: 'kapali', adres: '', neden: '' };
}
const adres = () => etkin?.adres() || (son.tur === 'tailscale' ? son.adres : '') || '';

module.exports = {
  SURUM, KAYNAK, IKILILER, TURLER, ikiliAdi, destekliMi, ayarCoz, adresTemizle, tokenAyikla, tokenSifrele, tokenCoz, ayarYaz,
  temizle, adresAyikla, baglandiMi, argumanlar, ikiliBul, tarDosyaAl, indir, surecYonet, baslat, durdur, adres, durum: durumAl,
};
