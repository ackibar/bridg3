// Kendi sunucun (köprü ayar.json'da sunucu_modu: 'yerel'): masaüstü uygulaması köprü sunucusunu (mac-sunucu/sunucu.mjs)
// kendisi başlatır, yerel ağdaki cihazları 6 rakamlı kod / QR ile eşleştirir, yeni cihaz için izin sorar.
// Bu ayar yoksa (bizim Cloudflare kurulumumuz) bu dosyanın hiçbir işlevi çağrılmaz: ana.js yalnız etkinMi() doğruysa bağlar.
//
// Veri: <köprü dizini>/yerel-sunucu (ya da BRIDG3_YEREL_SUNUCU_DIZIN): ayar.json, kopru.db, dosya/, kimlik.json.
// Port: 47321 boşsa o (telefon 6 rakamla bu portu arar), değilse boş bir port; seçilen ayar.json'a yazılır.
// Sunucu uçları: mac-sunucu/eslesme.mjs; yeni cihaz tarafı: sunucu/public/yerel-eslesme.js.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { yerelAdresler } = require('../../ortak/yerel-ag.cjs');

// Tercih edilen port ve doluysa sıradakilerin denenip denenmeyeceği ortak/kimlik.cjs'ten (bizim kurulumda 47321, doluysa boş port;
// kendi kurulumu paketinde 47321, doluysa önce 47322..47330: aynı Mac'teki öbür kurulum 47321'i tutuyor olabilir).
const DURUM = require('../../ortak/kimlik.cjs').durumKimligi();
const TERCIH_PORT = DURUM.yerelPort;
const SIRALI_DENEME = 9;
const DEPO = path.join(__dirname, '..', '..');
const SUNUCU_BETIK = path.join(DEPO, 'mac-sunucu', 'sunucu.mjs');

const etkinMi = kopruAyar => kopruAyar?.sunucu_modu === 'yerel';
const veriDizini = (ayarDizini, env = process.env) => env.BRIDG3_YEREL_SUNUCU_DIZIN || path.join(ayarDizini, 'yerel-sunucu');
const okuJson = (f, v) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return v; } };
const b64url = b => Buffer.from(b).toString('base64url');

// Port boş mu: dinlemeyi dene. host: sunucunun dinleyeceği adres (yerel ağ için 0.0.0.0; testte 127.0.0.1).
const portBosMu = (port, host) => new Promise(r => {
  const s = net.createServer().once('error', () => r(false)).listen(port, host, () => s.close(() => r(true)));
});
async function bosPortBul({ tercih = TERCIH_PORT, host = '0.0.0.0', onceki, sirali = DURUM.portSirali } = {}) {
  for (const p of [onceki, tercih].filter(Boolean)) if (await portBosMu(p, host)) return p;
  if (sirali) for (let p = tercih + 1; p <= tercih + SIRALI_DENEME && p <= 65535; p++) if (await portBosMu(p, host)) return p;
  return new Promise((r, h) => { const s = net.createServer().once('error', h).listen(0, host, () => { const p = s.address().port; s.close(() => r(p)); }); });
}

const cihazAdi = () => os.hostname().replace(/\.(local|lan)$/i, '').replace(/[^\p{L}\p{N} _.'-]/gu, '-').slice(0, 32) || 'Bilgisayar';

// Sunucu ayarını hazırlar (yoksa yaratır): yönetim jetonu, bildirim anahtarları (VAPID), port, yerel ağ dinleme.
async function hazirla({ dizin, ad = cihazAdi(), host = '0.0.0.0', tercih = TERCIH_PORT }) {
  fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
  const dosya = path.join(dizin, 'ayar.json');
  const ayar = okuJson(dosya, {});
  if (!ayar.yonetim_jetonu) ayar.yonetim_jetonu = crypto.randomBytes(32).toString('hex');
  if (!ayar.vapid_ozel) {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const j = privateKey.export({ format: 'jwk' });
    ayar.vapid_ozel = JSON.stringify({ kty: j.kty, crv: j.crv, x: j.x, y: j.y, d: j.d });
    ayar.vapid_acik = b64url(publicKey.export({ format: 'der', type: 'spki' }).subarray(-65));
  }
  ayar.port = await bosPortBul({ tercih, host, onceki: ayar.port });
  ayar.yerel_eslesme = true;
  ayar.dinle = host;
  ayar.ad = ayar.ad || ad;
  // Önceki açılışın tünel adresi (hızlı tünelde) artık geçersiz: tünel açılınca yenisi yazılır.
  ayar.tunel_adresi = '';
  fs.writeFileSync(dosya, JSON.stringify(ayar, null, 2), { mode: 0o600 });
  return ayar;
}

// Yönetim istemcisi: yalnız 127.0.0.1, yönetim jetonuyla.
function yonetici({ port, jeton, fetch: f = globalThis.fetch }) {
  const cagir = async (yol, govde) => {
    const y = await f(`http://127.0.0.1:${port}${yol}`, {
      method: govde ? 'POST' : 'GET',
      headers: { authorization: `Bearer ${jeton}`, ...(govde ? { 'content-type': 'application/json' } : {}) },
      body: govde ? JSON.stringify(govde) : undefined,
    });
    const d = await y.json().catch(() => ({}));
    if (!y.ok) { const e = new Error(d.hata || `HTTP ${y.status}`); e.kod = d.hata; throw e; }
    return d;
  };
  return {
    kod: () => cagir('/yerel/kod', {}),
    bekleyen: () => cagir('/yerel/bekleyen'),
    karar: (id, izin) => cagir('/yerel/karar', { id, izin: izin === true }),
    cihazlar: () => cagir('/yerel/cihazlar'),
    kaldir: (tur, id) => cagir('/yerel/kaldir', { tur, id }),
    kendim: () => cagir('/yerel/kendim', {}),
    kimlik: () => cagir('/yerel/kimlik'),
    tunel: adres => cagir('/yerel/tunel', { adres: adres || '' }),
  };
}

// QR: qrcode-generator (MIT, masaustu/ana/ucuncu) ile kendi SVG'miz; koyu arayüzde açık zemin (okutulabilsin diye).
function qrSvg(metin, { kenar = 4 } = {}) {
  const qrcode = require('./ucuncu/qrcode-generator');
  const q = qrcode(0, 'M');
  q.addData(metin);
  q.make();
  const n = q.getModuleCount(), b = n + kenar * 2;
  let yol = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) yol += `M${x + kenar} ${y + kenar}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${b} ${b}" shape-rendering="crispEdges"><rect width="${b}" height="${b}" fill="#fff"/><path d="${yol}" fill="#000"/></svg>`;
}

// Köprünün kendi bağlantısı: köprü ayarında sunucu yoksa ya da zaten bu yerel sunucuysa (port değişmiş olabilir) yazılır.
// Bulut sunucusuna bağlı bir köprünün ayarına dokunulmaz.
async function kendiniBagla({ ayarDizini, port, yonet }) {
  const dosya = path.join(ayarDizini, 'ayar.json');
  const a = okuJson(dosya, {});
  const taban = `http://127.0.0.1:${port}`;
  const yerelMi = !a.sunucu || /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(a.sunucu);
  if (!yerelMi) return { atlandi: true };
  if (a.sunucu === taban && a.anahtar && a.cihaz) return { ayni: true };
  const k = a.anahtar && a.cihaz && a.sunucu ? null : await yonet.kendim();
  fs.mkdirSync(ayarDizini, { recursive: true, mode: 0o700 });
  fs.writeFileSync(dosya, JSON.stringify({ ...a, sunucu: taban, ...(k ? { anahtar: k.anahtar, cihaz: k.cihaz } : {}) }, null, 2), { mode: 0o600 });
  return { yazildi: true };
}

// Bekleyen istekleri yoklar; her yeni istek için bir kez sor(istek) çağrılır, dönen karar sunucuya iletilir.
function bekleyenIzle({ yonet, sor, aralik = 2000, zamanla = setTimeout, iptal = clearTimeout }) {
  const sorulan = new Set();
  let z = null, dur = false;
  const tur = async () => {
    try {
      for (const b of await yonet.bekleyen()) {
        if (sorulan.has(b.id)) continue;
        sorulan.add(b.id);
        Promise.resolve(sor(b)).then(izin => (izin === null || izin === undefined ? null : yonet.karar(b.id, izin === true))).catch(() => {});
      }
    } catch {}
    if (!dur) z = zamanla(tur, aralik);
  };
  z = zamanla(tur, 0);
  return { durdur: () => { dur = true; if (z) iptal(z); }, tur };
}

// Sunucu süreci: çökerse artan beklemeyle yeniden başlar (en çok 30 sn).
function sureciYonet({ node, dizin, gunluk = () => {}, spawnFn = spawn }) {
  let c = null, dur = false, bekleme = 1000, z = null;
  const basla = () => {
    if (dur) return;
    const t0 = Date.now();
    c = spawnFn(node, [SUNUCU_BETIK], { env: { ...process.env, KOPRU_SUNUCU_DIZIN: dizin, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    c.stdout?.on('data', d => gunluk(String(d)));
    c.stderr?.on('data', d => gunluk(String(d)));
    c.on('exit', kod => {
      c = null;
      if (dur) return;
      if (Date.now() - t0 > 60e3) bekleme = 1000;
      gunluk(`yerel-sunucu cikis ${kod}; yeniden ${bekleme} ms`);
      z = setTimeout(basla, bekleme);
      bekleme = Math.min(bekleme * 2, 30e3);
    });
  };
  basla();
  return { durdur: () => { dur = true; clearTimeout(z); try { c?.kill(); } catch {} }, calisiyor: () => !!c };
}

async function hazirBekle(port, { fetch: f = globalThis.fetch, sure = 15e3 } = {}) {
  const bitis = Date.now() + sure;
  while (Date.now() < bitis) {
    try { const y = await f(`http://127.0.0.1:${port}/bagla/kimlik`); if (y.ok) return true; } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  return false;
}

// Tünel adresini sunucuya iletir: ayar.json'a yazılır (sunucu yeniden başlarsa okur) ve /yerel/tunel ile bellekteki adres
// güncellenir, bağlı telefonlara "adres değişti" haberi gider (mac-sunucu/sunucu.mjs tunelDegisti). Sunucu o an kapalıysa
// birkaç kez yeniden denenir.
function tunelAdresiIlet({ dizin, yonet, adres, gunluk = () => {}, deneme = 5, bekle = ms => new Promise(r => setTimeout(r, ms)) }) {
  const dosya = path.join(dizin, 'ayar.json');
  const a = okuJson(dosya, null);
  if (a) fs.writeFileSync(dosya, JSON.stringify({ ...a, tunel_adresi: adres || '' }, null, 2), { mode: 0o600 });
  return (async () => {
    for (let i = 0; i < deneme; i++) {
      try { await yonet.tunel(adres || ''); return true; } catch (e) { if (i === deneme - 1) gunluk(`tunel-ilet ${e.message}`); }
      await bekle(1000 * (i + 1));
    }
    return false;
  })();
}

// Köprü ayarından tünel ayarı ve (kalıcıda) çözülmüş token. Token yalnız bellekte, günlüğe yazılmaz.
function tunelAyari(ayarDizini, safeStorage) {
  const k = okuJson(path.join(ayarDizini, 'ayar.json'), {});
  const tunel = require('./tunel');
  const ayar = tunel.ayarCoz(k);
  return { ayar, token: ayar.tur === 'kalici' ? tunel.tokenCoz(k.tunel, safeStorage) : null };
}

// Masaüstüne bağlar. sor(istek) → true/false/null (izin penceresi). Döner: { yonet, durdur, port, dizin } ya da null.
// Tünel: tunelDizini (indirilen cloudflared), kaynakDizini (paketteki resources), safeStorage (token), tunelHaber(durum) arayüze.
async function baslat({ ayarDizini, node, sor, gunluk, env = process.env, host = '0.0.0.0', tercih = TERCIH_PORT,
  tunelDizini, kaynakDizini, safeStorage, tunelHaber = () => {}, tunelSecenek = {} }) {
  if (!node) { gunluk?.('yerel-sunucu node-yok'); return null; }
  const dizin = veriDizini(ayarDizini, env);
  const ayar = await hazirla({ dizin, host, tercih });
  const surec = sureciYonet({ node, dizin, gunluk });
  const yonet = yonetici({ port: ayar.port, jeton: ayar.yonetim_jetonu });
  const tunel = require('./tunel');
  let izle = null;
  if (await hazirBekle(ayar.port)) {
    try { await kendiniBagla({ ayarDizini, port: ayar.port, yonet }); } catch (e) { gunluk?.(`yerel-sunucu kendini-bagla ${e.message}`); }
    izle = bekleyenIzle({ yonet, sor });
  } else gunluk?.('yerel-sunucu acilmadi');
  const tunelAc = () => {
    const { ayar: ta, token } = tunelAyari(ayarDizini, safeStorage);
    return tunel.baslat({ port: ayar.port, ayar: ta, token, kaynakDizini, ikiliDizini: tunelDizini || path.join(dizin, 'bin'), gunluk: m => gunluk?.(m),
      adresDegisti: a => { tunelAdresiIlet({ dizin, yonet, adres: a, gunluk: m => gunluk?.(m) }); },
      durumDegisti: d => tunelHaber(d), ...tunelSecenek }).catch(e => { gunluk?.(`tunel ${e.message}`); return null; });
  };
  tunelAc();
  return {
    yonet, port: ayar.port, dizin,
    kod: async () => { const k = await yonet.kod(); return { ...k, qr_svg: qrSvg(k.qr), dis_adres: k.dis_adres || '' }; },
    // tur/kalici_adres/tokenVar: ayardaki seçim; durum/adres/neden: tünelin şu anki hali. Token hiç dönmez.
    tunelDurum: () => { const a = tunelAyari(ayarDizini, safeStorage).ayar; return { ...tunel.durum(), tur: a.tur, kalici_adres: a.adres, tokenVar: a.tokenVar, port: ayar.port }; },
    // yama: { tur, adres?, token? }. Token yanıtta geri dönmez.
    tunelAyarla: async yama => {
      try { tunel.ayarYaz({ ayarDizini, yama, safeStorage }); } catch (e) { const h = new Error(e.message); h.kod = e.message; throw h; }
      await tunelAc();
      return tunelAyari(ayarDizini, safeStorage).ayar;
    },
    durdur: () => { izle?.durdur(); surec.durdur(); tunel.durdur(); },
  };
}

// IPC kanalları (yalnız etkinken bağlanır). sunucu(): baslat() sonucu ya da null (henüz açılmadı).
// Arayüzden açılabilen sabit bağlantılar (başka adres açılmaz).
const DIS_BAGLANTILAR = { tailscale: 'https://tailscale.com/download', cloudflare: 'https://one.dash.cloudflare.com/' };

function ipcBagla({ h, sunucu, hata, ac = () => {} }) {
  const s = () => { const x = sunucu(); if (!x) throw new Error(hata('masaustu.yerel.hazir_degil')); return x; };
  h('yerel-kod', () => s().kod());
  h('yerel-bekleyen', () => s().yonet.bekleyen());
  h('yerel-karar', (id, izin) => s().yonet.karar(String(id || ''), izin === true));
  h('yerel-cihazlar', () => s().yonet.cihazlar());
  h('yerel-kaldir', (tur, id) => s().yonet.kaldir(tur === 'telefon' ? 'telefon' : 'bilgisayar', String(id || '')));
  h('yerel-tunel', () => s().tunelDurum());
  h('yerel-tunel-ac', ad => { if (Object.hasOwn(DIS_BAGLANTILAR, ad)) return ac(DIS_BAGLANTILAR[ad]); return false; });
  h('yerel-tunel-ayar', async yama => {
    const y = yama && typeof yama === 'object' ? yama : {};
    try {
      return await s().tunelAyarla({ tur: String(y.tur || ''), ...(y.adres !== undefined ? { adres: String(y.adres) } : {}), ...(y.token !== undefined ? { token: String(y.token) } : {}) });
    } catch (e) { throw new Error(hata(`masaustu.tunel.hata.${e.kod || 'kayit'}`)); }
  });
}

module.exports = { TERCIH_PORT, etkinMi, veriDizini, bosPortBul, hazirla, yonetici, qrSvg, kendiniBagla, bekleyenIzle, sureciYonet, baslat, ipcBagla, cihazAdi, tunelAdresiIlet, tunelAyari, DIS_BAGLANTILAR };
