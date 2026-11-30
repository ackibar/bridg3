'use strict';

// OpenRouter şeridi: günlük 1000 ücretsiz istek hakkı için ortak sayaç ve arka plan özet zinciri.
// Sayaç OpenRouter işçisi Mac-OR'unkiyle aynı dosyadır (opencode-sayac.json, ~/.cihaz-koprusu-or): aynı anahtar, tek kota.
// Model çağırmaz; yalnız sayaç okur/yazar (hafif, kural tabanlı).

const os = require('os');
const path = require('path');
const arka = require('./opencode-arka');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const OR_MODEL = arka.YUVA_BIRINCIL_MODELLER?.B || 'openrouter/thinkingmachines/inkling-small:free';
// Günlük 1000 hakkın 950'sinde o gün OpenRouter atlanır (opencode-arka gunlukYaklasmaEsigi ile aynı eşik).
const GUNLUK_SINIR = 1000;
const ESIK = arka.gunlukYaklasmaEsigi ? arka.gunlukYaklasmaEsigi(GUNLUK_SINIR) : 950;

function sayacDizini(ev = os.homedir()) {
  return KIMLIK.kopruDizini('or', ev);
}

const openrouterMu = m => String(m || '').toLowerCase().startsWith('openrouter/');

// { gunluk, esik, uygun }: gün değişince sayaç kendiliğinden sıfırlanır (sayacOku gün anahtarına bakar).
function durum(dizin = sayacDizini(), simdi = Date.now()) {
  const s = arka.sayacOku(dizin, simdi);
  const k = s.saglayicilar?.openrouter;
  const gunluk = k?.gunluk || 0;
  const sogumada = Boolean(k?.sogumaBitis && k.sogumaBitis > simdi);
  return { gunluk, esik: ESIK, sinir: GUNLUK_SINIR, uygun: gunluk < ESIK && !sogumada };
}

// Özet işleri için zincir: OpenRouter Inkling uygunsa ilk, değilse (limit/soğuma) yalnız OpenCode ücretsiz zinciri.
function ozetZinciri(ucretsizler = [], { dizin, simdi = Date.now() } = {}) {
  const digerler = ucretsizler.filter(m => m !== OR_MODEL);
  let uygun = false;
  try { uygun = durum(dizin, simdi).uygun; } catch {}
  return uygun ? [OR_MODEL, ...digerler] : digerler;
}

// Çağrı sonucunu sayar: OpenRouter modeliyse istek artar; 429/limit hatasında sağlayıcı soğumaya alınır.
function sonucuSay(model, sonuc, { dizin = sayacDizini(), simdi = Date.now() } = {}) {
  if (!openrouterMu(model)) return;
  try {
    arka.sayacArtir(dizin, model, simdi);
    if (sonuc && sonuc.kod !== 0 && arka.sinirHatasiMi(`${sonuc.hata || ''} ${sonuc.cikti || ''}`)) {
      arka.sogumayaAl(dizin, model, simdi);
    }
  } catch {}
}

module.exports = { OR_MODEL, GUNLUK_SINIR, ESIK, sayacDizini, durum, ozetZinciri, sonucuSay, openrouterMu };
