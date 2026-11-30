// Flow kredi tahmini: model başına video başına kredi tablosu sabittir; ayar.json'daki "flow_kredi" ({ "veo31-fast": 20, ... })
// değerleri değiştirir (Flow'un kendi tablosu değişirse koda dokunmadan). Model kimlikleri Stüdyo'nun Flow modelleriyle aynıdır.

const { mt } = require('./dil');

const VARSAYILAN = { 'veo31-fast': 20, 'veo31': 100 }; // Veo hızlı / Veo kalite
const MODELLER = Object.keys(VARSAYILAN);
const VARSAYILAN_MODEL = 'veo31-fast';

// Geçerli tablo: varsayılan + ayar.flow_kredi (yalnız bilinen modeller; pozitif sayı olmayan değer hatadır, sessizce yok sayılmaz).
function tablo(ayar) {
  const t = { ...VARSAYILAN };
  for (const [m, v] of Object.entries(ayar?.flow_kredi || {})) {
    if (!MODELLER.includes(m)) continue;
    if (!(Number.isFinite(Number(v)) && Number(v) > 0)) throw new Error(mt(ayar, 'makine.flow.hata.kredi_ayar', { model: m }));
    t[m] = Math.round(Number(v));
  }
  return t;
}

// { model, adet, birim, toplam }: adet × model kredisi.
function hesapla(model, adet, ayar) {
  const birim = tablo(ayar)[model];
  if (!birim) throw new Error(mt(ayar, 'makine.flow.hata.model', { model, gecerli: MODELLER.join(', ') }));
  return { model, adet, birim, toplam: birim * adet };
}

module.exports = { VARSAYILAN, MODELLER, VARSAYILAN_MODEL, tablo, hesapla };
