'use strict';
// Mac-API işçisinin (Claude API, token başına ücretli) harcama kaydı ve aylık bütçe kapısı.
// Kayıt: ~/.cihaz-koprusu/api-harcama.jsonl, satır başına bir görev: { zaman, gorev_id, baslik, model, giris, cikis, usd }.
// usd, claude -p sonuç olayındaki total_cost_usd'dir; yoksa token × fiyattan UYDURULMAZ: usd 0 yazılır ve
// tutar_bilinmiyor: true işaretlenir. Ay yerel saate göre döner (ay başında sayaç sıfırlanır; eski satırlar dosyada kalır).
// Sınır doluysa işçi yeni iş almaz; çalışan görev yarıda kesilmez. %80'de ay başına bir kez Mac bildirimi.

const fs = require('fs');
const os = require('os');
const path = require('path');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const VARSAYILAN_SINIR_USD = 100;
const UYARI_ORAN = 0.8;
const SON_GOREV = 5;
const dosyaAdi = 'api-harcama.jsonl';
const bildirimAdi = 'api-butce-bildirim.json';
const anaDizin = () => KIMLIK.veriKoku();

// Yerel saatle "YYYY-MM".
function ayAnahtari(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
const sayi = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);

function sinirUsd(ayar) {
  const s = Number(ayar?.api_aylik_sinir_usd);
  return Number.isFinite(s) && s > 0 ? s : VARSAYILAN_SINIR_USD;
}

// claude -p stream-json "result" olayından kayıt satırı. Giriş = girdi + önbellek yazma + önbellek okuma tokenları.
function satirOlustur({ olay, gorevId, baslik, model, simdi = Date.now() }) {
  const u = olay?.usage || {};
  const giris = (sayi(u.input_tokens) || 0) + (sayi(u.cache_creation_input_tokens) || 0) + (sayi(u.cache_read_input_tokens) || 0);
  const cikis = sayi(u.output_tokens) || 0;
  const usd = sayi(olay?.total_cost_usd);
  const gercekModel = Object.keys(olay?.modelUsage || {}).find(m => /^claude-/.test(m));
  return {
    zaman: new Date(simdi).toISOString(),
    gorev_id: String(gorevId || ''),
    baslik: String(baslik || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    model: gercekModel || model || '',
    giris, cikis,
    usd: usd === null || usd < 0 ? 0 : usd,
    ...(usd === null || usd < 0 ? { tutar_bilinmiyor: true } : {}),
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

// %80 eşiği ay başına bir kez: true dönerse çağıran bildirimi gösterir. Durum dosyası yalnız ay anahtarını tutar.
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

module.exports = { VARSAYILAN_SINIR_USD, UYARI_ORAN, ayAnahtari, sinirUsd, satirOlustur, ekle, oku, ozet, butceDoldu, esikBildirimiGerekli, anaDizin };
