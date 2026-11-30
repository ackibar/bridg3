'use strict';

// OpenRouter kredi okuyucu (Mac-OC ve Mac-OC2; Mac-OC2'nin Windows yuvası Win-OC).
// Anahtar yalnız yerel/ana süreçte işçinin kendi opencode auth.json dosyasından okunur;
// ASLA dönüş değerine, günlüğe, arayüze veya hata mesajına yazılmaz.
// Önbellek: 5 dakika. Hata olursa uydurma sayı dönmez ({ durum: 'okunamadi' }).

const fs = require('fs');
const os = require('os');
const path = require('path');
const opencodeArka = require('./opencode-arka');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const KREDI_URL = 'https://openrouter.ai/api/v1/credits';
const KREDI_ONBELLEK_MS = 5 * 60 * 1000;
const UYARI_ESIK_DOLAR = 2;
const KREDI_DOSYA = 'opencode-kredi.json';

const onbellek = new Map(); // anahtar -> { zaman, veri: { toplamKredi, toplamKullanim } }

function onbellekTemizle() {
  onbellek.clear();
}

function yolCoz(p, ev = os.homedir()) {
  if (!p || typeof p !== 'string') return null;
  const s = p.trim();
  if (!s) return null;
  return path.resolve(s.replace(/^~(?=$|[\\/])/, ev));
}

function jsonOku(dosya) {
  try { return JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch { return null; }
}

function jsonYaz(dosya, veri) {
  try {
    fs.mkdirSync(path.dirname(dosya), { recursive: true, mode: 0o700 });
    const tmp = `${dosya}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(veri, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, dosya);
  } catch {}
}

// İşçinin opencode auth.json aday yolları (Mac-OC ve Mac-OC2 ayrı veri dizinlerini kullanır). Veri dizini yuvaya
// göre seçilir (opencode-arka ile aynı kural): Win-OC, Mac-OC2 hesabı olsa da o makinenin varsayılan dizinindedir.
function authYollari({ isci = 'Mac-OC', ayar = null, ev = os.homedir(), authYolu = null } = {}) {
  const ozel = yolCoz(authYolu || ayar?.opencode_auth_yolu, ev);
  if (ozel) return [ozel];
  const veriDizini = opencodeArka.veriDizini({ ...(ayar || {}), cihaz: ayar?.cihaz || isci }, ev);
  if (veriDizini) {
    return [
      path.join(veriDizini, 'opencode', 'auth.json'),
      path.join(veriDizini, 'auth.json'),
    ];
  }
  return [
    path.join(ev, '.local', 'share', 'opencode', 'opencode', 'auth.json'),
    path.join(ev, '.local', 'share', 'opencode', 'auth.json'),
  ];
}

// auth.json nesnesinden OpenRouter anahtarını çıkarır (yalnız süreç içi kullanım; dışarı sızdırılmaz).
function anahtarCikar(auth) {
  if (!auth || typeof auth !== 'object') return null;
  const aday = auth.openrouter ?? auth['openrouter.ai'] ?? auth.OpenRouter ?? null;
  if (typeof aday === 'string' && aday.trim()) return aday.trim();
  if (aday && typeof aday === 'object') {
    for (const k of ['key', 'apiKey', 'api_key', 'token', 'access']) {
      if (typeof aday[k] === 'string' && aday[k].trim()) return aday[k].trim();
    }
  }
  return null;
}

// Kural C: kendi kipinde (KIMLIK.kendiPaketi) başka aracın giriş dosyası (opencode auth.json) okunmaz, içindeki anahtar
// başka yere gönderilmez; kredi bilinmiyor kalır. Bu okuma yalnız bizim kipinde sürer.
const authOkunurMu = kendi => !(typeof kendi === 'boolean' ? kendi : require('../ortak/kimlik.cjs').kendiPaketi());
function anahtarBul(secenek) {
  if (!authOkunurMu(secenek?.kendi)) return { anahtar: null, yol: null };
  for (const yol of authYollari(secenek)) {
    const icerik = jsonOku(yol);
    const a = anahtarCikar(icerik);
    if (a) return { anahtar: a, yol };
  }
  return { anahtar: null, yol: null };
}

function gunlukHarcamaHesapla(dizin, toplamKullanim, simdi = Date.now()) {
  const b = opencodeArka.bugun(simdi);
  if (!dizin) return 0;
  const dosya = path.join(dizin, KREDI_DOSYA);
  const mevcut = jsonOku(dosya);
  let ilkKullanim = Number(mevcut?.ilkKullanim);
  if (!mevcut || mevcut.gun !== b || !Number.isFinite(ilkKullanim) || toplamKullanim < ilkKullanim) {
    ilkKullanim = toplamKullanim;
    jsonYaz(dosya, { gun: b, ilkKullanim, guncelleme: simdi });
  }
  return Math.max(0, Math.round((toplamKullanim - ilkKullanim) * 10000) / 10000);
}

async function krediOku(secenek = {}) {
  const {
    isci = 'Mac-OC',
    dizin = null,
    ev = os.homedir(),
    simdi = Date.now(),
    fetchFn = globalThis.fetch,
    onbellekMs = KREDI_ONBELLEK_MS,
  } = secenek;
  const ayar = secenek.ayar || (dizin ? jsonOku(path.join(dizin, 'ayar.json')) : null) || {};
  const sayac = dizin ? opencodeArka.sayacOku(dizin, simdi) : { ucretli: 0 };
  const ucretliIstek = Math.max(0, Number(sayac?.ucretli) || 0);

  if (!authOkunurMu(secenek.kendi)) return { durum: 'okunamadi', ucretliIstek };
  const { anahtar, yol } = anahtarBul({ isci, ayar, ev, authYolu: secenek.authYolu, kendi: secenek.kendi });
  if (!anahtar || typeof fetchFn !== 'function') {
    return { durum: 'okunamadi', ucretliIstek };
  }

  const onbellekAnahtari = `${dizin || isci}::${yol || ''}`;
  const sakli = onbellek.get(onbellekAnahtari);
  if (sakli && onbellekMs > 0 && simdi - sakli.zaman < onbellekMs && sakli.zaman <= simdi) {
    const { toplamKredi, toplamKullanim } = sakli.veri;
    const kalan = Math.max(0, Math.round((toplamKredi - toplamKullanim) * 10000) / 10000);
    const bugunHarcanan = gunlukHarcamaHesapla(dizin, toplamKullanim, simdi);
    return {
      durum: 'tamam',
      toplamKredi,
      toplamKullanim,
      kalan,
      bugunHarcanan,
      ucretliIstek,
      uyari: kalan < UYARI_ESIK_DOLAR,
    };
  }

  try {
    const yanit = await fetchFn(KREDI_URL, {
      method: 'GET',
      headers: { Authorization: `Bearer ${anahtar}` },
      signal: AbortSignal?.timeout ? AbortSignal.timeout(8000) : undefined,
    });
    if (!yanit || !yanit.ok) return { durum: 'okunamadi', ucretliIstek };
    const govde = await yanit.json();
    const veri = govde?.data && typeof govde.data === 'object' ? govde.data : govde;
    const toplamKredi = Number(veri?.total_credits);
    const toplamKullanim = Number(veri?.total_usage);
    if (!Number.isFinite(toplamKredi) || !Number.isFinite(toplamKullanim)) {
      return { durum: 'okunamadi', ucretliIstek };
    }
    onbellek.set(onbellekAnahtari, { zaman: simdi, veri: { toplamKredi, toplamKullanim } });
    const kalan = Math.max(0, Math.round((toplamKredi - toplamKullanim) * 10000) / 10000);
    const bugunHarcanan = gunlukHarcamaHesapla(dizin, toplamKullanim, simdi);
    return {
      durum: 'tamam',
      toplamKredi,
      toplamKullanim,
      kalan,
      bugunHarcanan,
      ucretliIstek,
      uyari: kalan < UYARI_ESIK_DOLAR,
    };
  } catch {
    return { durum: 'okunamadi', ucretliIstek };
  }
}

async function hepsiniOku(secenek = {}) {
  const ev = secenek.ev || (secenek.anaDizin ? path.dirname(secenek.anaDizin) : os.homedir());
  const ocDizin = secenek.ocDizin || KIMLIK.kopruDizini('oc', ev);
  const oc2Dizin = secenek.oc2Dizin || KIMLIK.kopruDizini('oc2', ev);
  // Windows'ta Mac-OC2 hesabı Win-OC yuvasıyla .cihaz-koprusu-oc'dedir: kredi o hesabın adıyla döner.
  if (opencodeArka.ikinciHesapMi(jsonOku(path.join(ocDizin, 'ayar.json')))) {
    return { 'Mac-OC2': await krediOku({ ...secenek, isci: 'Mac-OC2', dizin: ocDizin, ev }) };
  }
  const [oc, oc2] = await Promise.all([
    krediOku({ ...secenek, isci: 'Mac-OC', dizin: ocDizin, ev }),
    krediOku({ ...secenek, isci: 'Mac-OC2', dizin: oc2Dizin, ev }),
  ]);
  return { 'Mac-OC': oc, 'Mac-OC2': oc2 };
}

module.exports = {
  KREDI_URL,
  KREDI_ONBELLEK_MS,
  UYARI_ESIK_DOLAR,
  KREDI_DOSYA,
  authYollari,
  krediOku,
  hepsiniOku,
  onbellekTemizle,
};
