'use strict';
// Mac-GA işçisinin (Gemini API, token başına ücretli) harcama kaydı ve aylık bütçe kapısı.
// Kayıt: ~/.cihaz-koprusu/ga-harcama.jsonl, satır başına bir görev: { zaman, gorev_id, baslik, model, giris, onbellek, cikis, usd }.
// USD, gemini --output-format json çıktısındaki token sayılarından (giriş / önbellek / çıkış) aşağıdaki TEK fiyat
// tablosuyla hesaplanır. Bilinmeyen modelde limit boşa çıkmasın diye en pahalı fiyatla tahmini sayılır (tutar_bilinmiyor + tutar_tahmini).
// Ay yerel saate göre döner (ay başında sayaç sıfırlanır; eski satırlar dosyada kalır).
// Varsayılan aylık sınır 40 $ (Google AI Ultra aylık kredisi). Sınırda yeni iş alınmaz; %80'de ay başına bir kez uyarı.

const fs = require('fs');
const path = require('path');
const KIMLIK = require('../ortak/kimlik.cjs');

const VARSAYILAN_SINIR_USD = 40;
const UYARI_ORAN = 0.8;
const SON_GOREV = 5;
const dosyaAdi = 'ga-harcama.jsonl';
const bildirimAdi = 'ga-butce-bildirim.json';
const anaDizin = () => KIMLIK.veriKoku();

// Model başına 1 milyon token fiyatı (USD): TEK kaynak, buradan güncellenir.
// Önek eşleşmesi desteklenir (ör. gemini-2.5-flash-preview-05-20 → gemini-2.5-flash).
const FIYAT_TABLOSU = Object.freeze({
  'gemini-2.5-flash-lite': Object.freeze({ giris: 0.10, cikis: 0.40, onbellek: 0.01 }),
  'gemini-2.5-flash': Object.freeze({ giris: 0.30, cikis: 2.50, onbellek: 0.03 }),
  'gemini-2.5-pro': Object.freeze({ giris: 1.25, cikis: 10.00, onbellek: 0.125 }),
  'gemini-2.0-flash-lite': Object.freeze({ giris: 0.075, cikis: 0.30, onbellek: 0.01875 }),
  'gemini-2.0-flash': Object.freeze({ giris: 0.10, cikis: 0.40, onbellek: 0.025 }),
  'gemini-3-flash': Object.freeze({ giris: 0.50, cikis: 3.00, onbellek: 0.05 }),
  'gemini-3-pro': Object.freeze({ giris: 2.00, cikis: 12.00, onbellek: 0.20 }),
});

// Uzun önek önce eşleşsin (gemini-2.5-flash-lite, gemini-2.5-flash'tan önce).
const FIYAT_ANAHTARLARI = Object.keys(FIYAT_TABLOSU).sort((a, b) => b.length - a.length);

function fiyatBul(model, tablo = FIYAT_TABLOSU) {
  const m = String(model || '').trim().toLowerCase();
  if (!m) return null;
  if (tablo[m]) return tablo[m];
  const anahtarlar = tablo === FIYAT_TABLOSU ? FIYAT_ANAHTARLARI : Object.keys(tablo).sort((a, b) => b.length - a.length);
  const eslesen = anahtarlar.find(k => m === k || m.startsWith(`${k}-`) || m.startsWith(`${k}.`));
  if (eslesen) return tablo[eslesen];
  // Ara sürüm (ör. gemini-3.6-flash) → aile fiyatı (gemini-3-flash).
  const aile = m.match(/^gemini-(\d+)(?:\.\d+)?-(flash-lite|flash|pro)\b/);
  if (aile && tablo[`gemini-${aile[1]}-${aile[2]}`]) return tablo[`gemini-${aile[1]}-${aile[2]}`];
  return null;
}

// Hiç tanınmayan modelde limit boşa çıkmasın: tablodaki en pahalı fiyatla (tahmini) sayılır.
function enPahaliFiyat(tablo = FIYAT_TABLOSU) {
  return Object.values(tablo).reduce((a, f) => (!a || f.cikis > a.cikis ? f : a), null);
}

// Token sayılarından USD hesaplar. Model tabloda yoksa null döner.
// giris: toplam giriş (önbellekten okunan dahil olabilir; onbellek <= giris ise önbellek dışı = giris - onbellek).
function tutarHesapla({ model, giris = 0, cikis = 0, onbellek = 0 }, tablo = FIYAT_TABLOSU) {
  const f = fiyatBul(model, tablo);
  if (!f) return null;
  const g = Math.max(0, Number(giris) || 0);
  const c = Math.max(0, Number(cikis) || 0);
  const o = Math.max(0, Number(onbellek) || 0);
  const tazeGiris = o <= g ? g - o : g;
  const ham = (tazeGiris * f.giris + o * (f.onbellek ?? f.giris) + c * f.cikis) / 1e6;
  return Math.round(ham * 1e6) / 1e6;
}

// Yerel saatle "YYYY-MM".
function ayAnahtari(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
const sayi = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);

function sinirUsd(ayar) {
  const s = Number(ayar?.ga_aylik_sinir_usd);
  return Number.isFinite(s) && s > 0 ? s : VARSAYILAN_SINIR_USD;
}

// gemini --output-format json çıktısını çözümler (başta/sonda log satırı olsa bile son JSON nesnesini bulur).
function ciktiCoz(hamMetin) {
  const s = String(hamMetin || '').trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch {}
  const bas = s.indexOf('{'), son = s.lastIndexOf('}');
  if (bas >= 0 && son > bas) {
    try { return JSON.parse(s.slice(bas, son + 1)); } catch {}
  }
  return null;
}

// Gemini CLI JSON çıktısından model bazlı token dökümünü çıkarır.
// Desteklenen biçimler:
// 1) stats.models.<model>.tokens = { input|prompt, candidates|output, cached, thoughts }
// 2) usage = { input_tokens|promptTokenCount, output_tokens|candidatesTokenCount, cached_tokens|cachedContentTokenCount, thoughts_tokens|thoughtsTokenCount }
function tokenDokumu(cikti, yedekModel = '') {
  const modeller = cikti?.stats?.models;
  if (modeller && typeof modeller === 'object' && Object.keys(modeller).length) {
    const kalemler = [];
    for (const [m, bilgi] of Object.entries(modeller)) {
      const tk = bilgi?.tokens || bilgi || {};
      const giris = sayi(tk.prompt) ?? sayi(tk.input) ?? sayi(tk.input_tokens) ?? 0;
      const onbellek = sayi(tk.cached) ?? sayi(tk.cached_tokens) ?? 0;
      const cikis = (sayi(tk.candidates) ?? sayi(tk.output) ?? sayi(tk.output_tokens) ?? 0) + (sayi(tk.thoughts) ?? sayi(tk.thoughts_tokens) ?? 0);
      kalemler.push({ model: m, giris, onbellek, cikis });
    }
    return kalemler;
  }
  const u = cikti?.usage || cikti?.usageMetadata || null;
  if (u && typeof u === 'object') {
    const giris = sayi(u.input_tokens) ?? sayi(u.promptTokenCount) ?? sayi(u.prompt) ?? 0;
    const onbellek = sayi(u.cached_tokens) ?? sayi(u.cachedContentTokenCount) ?? sayi(u.cached) ?? 0;
    const cikis = (sayi(u.output_tokens) ?? sayi(u.candidatesTokenCount) ?? sayi(u.candidates) ?? 0)
      + (sayi(u.thoughts_tokens) ?? sayi(u.thoughtsTokenCount) ?? sayi(u.thoughts) ?? 0);
    return [{ model: cikti?.model || yedekModel || '', giris, onbellek, cikis }];
  }
  return [];
}

// Gemini JSON çıktısından harcama satırı oluşturur.
function satirOlustur({ cikti, gorevId, baslik, model, simdi = Date.now(), tablo = FIYAT_TABLOSU }) {
  const kalemler = tokenDokumu(cikti, model);
  let giris = 0, onbellek = 0, cikis = 0, usd = 0;
  let bilinmiyor = kalemler.length === 0;
  for (const k of kalemler) {
    giris += k.giris;
    onbellek += k.onbellek;
    cikis += k.cikis;
    let t = tutarHesapla(k, tablo);
    if (t === null) {
      bilinmiyor = true;
      const f = enPahaliFiyat(tablo);
      t = f ? tutarHesapla({ ...k, model: '__tahmin__' }, { __tahmin__: f }) : 0;
    }
    usd += t;
  }
  usd = Math.round(usd * 1e6) / 1e6;
  const gercekModel = kalemler[0]?.model || cikti?.model || model || '';
  return {
    zaman: new Date(simdi).toISOString(),
    gorev_id: String(gorevId || ''),
    baslik: String(baslik || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    model: gercekModel,
    giris, onbellek, cikis,
    usd,
    ...(bilinmiyor ? { tutar_bilinmiyor: true, tutar_tahmini: true } : {}),
  };
}

function ekle(satir, dizin = anaDizin()) {
  fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
  fs.appendFileSync(path.join(dizin, dosyaAdi), JSON.stringify(satir) + '\n', { mode: 0o600 });
}

function oku(dizin = anaDizin()) {
  let metin = '';
  try { metin = fs.readFileSync(path.join(dizin, dosyaAdi), 'utf8'); } catch { return []; }
  const l = [];
  for (const s of metin.split('\n')) {
    if (!s.trim()) continue;
    try { const o = JSON.parse(s); if (o && typeof o === 'object' && Date.parse(o.zaman)) l.push(o); } catch {}
  }
  return l;
}

// Bu ayın özeti: { ay, kullanilan, sinir, yuzde, doldu, uyari, bilinmeyen, son: [{ baslik, model, usd, bilinmiyor }] }.
function ozet(ayar, simdi = Date.now(), dizin = anaDizin()) {
  const ay = ayAnahtari(simdi), sinir = sinirUsd(ayar);
  const satirlar = oku(dizin).filter(s => ayAnahtari(Date.parse(s.zaman)) === ay);
  const kullanilan = satirlar.reduce((n, s) => n + (sayi(s.usd) || 0), 0);
  const yuzde = Math.min(100, Math.round(kullanilan / sinir * 100));
  return {
    ay, kullanilan: Math.round(kullanilan * 1e4) / 1e4, sinir, yuzde,
    doldu: kullanilan >= sinir, uyari: kullanilan >= sinir * UYARI_ORAN,
    bilinmeyen: satirlar.filter(s => s.tutar_bilinmiyor).length,
    son: satirlar.slice(-SON_GOREV).reverse().map(s => ({ baslik: s.baslik || '', model: s.model || '', usd: sayi(s.usd) || 0, bilinmiyor: !!s.tutar_bilinmiyor })),
  };
}
const butceDoldu = (ayar, simdi, dizin) => ozet(ayar, simdi, dizin).doldu;

// %80 eşiği ay başına bir kez: özet dönerse çağıran bildirimi gösterir.
function esikBildirimiGerekli(ayar, simdi = Date.now(), dizin = anaDizin()) {
  const o = ozet(ayar, simdi, dizin);
  if (!o.uyari) return null;
  const f = path.join(dizin, bildirimAdi);
  let d = {};
  try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
  if (d.ay === o.ay) return null;
  try { fs.mkdirSync(dizin, { recursive: true, mode: 0o700 }); fs.writeFileSync(f, JSON.stringify({ ay: o.ay }), { mode: 0o600 }); } catch {}
  return o;
}

module.exports = {
  VARSAYILAN_SINIR_USD, UYARI_ORAN, FIYAT_TABLOSU,
  fiyatBul, tutarHesapla, ciktiCoz, tokenDokumu,
  ayAnahtari, sinirUsd, satirOlustur, ekle, oku, ozet, butceDoldu, esikBildirimiGerekli, anaDizin,
};
