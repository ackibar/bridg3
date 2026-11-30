// Flow görev metni şablonu (Mac yöneticisine giden görev): istek (istem, görseller, adet, model, tahmini kredi) ve KESİN kurallar.
// Metin parçaları sözlüktedir (makine.flow.*); burada yalnız birleştirilir. Çıktı klasörü: Drive "Ortak/Flow/<YYYY-AA-GG>-<konu>/"
// (Drive yolu alıcıda ~/Library/CloudStorage/ altında aranır; yoksa ~/Kopru-Gelen/Flow/<tarih>-<konu>/).

const path = require('path');
const { mt } = require('./dil');

const iki = n => String(n).padStart(2, '0');
const tarih = (simdi = new Date()) => `${simdi.getFullYear()}-${iki(simdi.getMonth() + 1)}-${iki(simdi.getDate())}`;

// Klasör adı için güvenli konu: yol ayracı ve dosya adında yasak karakterler atılır, boşluk "-" olur.
function konuAdi(konu) {
  const s = String(konu ?? '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]|\.{2,}/g, ' ').trim().replace(/\s+/g, '-').replace(/^[.-]+/, '').slice(0, 60).replace(/[\ud800-\udbff]$/, '').replace(/[-.]+$/, '');
  return s || 'flow';
}
const klasorAdi = (konu, simdi) => `${tarih(simdi)}-${konuAdi(konu)}`;
const modelAdi = (ayar, model) => mt(ayar, `makine.flow.model.${String(model).replace(/-/g, '_')}`);
const baslik = (ayar, { konu, adet, model }) => mt(ayar, Number(adet) === 1 ? 'makine.flow.baslik_tek' : 'makine.flow.baslik', { konu: konuAdi(konu), adet, model: modelAdi(ayar, model) });

// g: { istem, gorseller: [yol], adet, model, konu, kredi: { birim, toplam } }
function gorevMetni(ayar, g, simdi = new Date()) {
  const klasor = klasorAdi(g.konu, simdi);
  const K = (k, d) => mt(ayar, `makine.flow.${k}`, d);
  return [
    K('giris', { konu: konuAdi(g.konu) }),
    '',
    K('kurallar_baslik'),
    ...['insan', 'captcha', 'kisi', 'cikti'].map(a => `- ${K(`kural_${a}`, { klasor })}`),
    '',
    K('istek_baslik'),
    K('model', { model: modelAdi(ayar, g.model), id: g.model }),
    K('adet', { adet: g.adet }),
    K('kredi', { adet: g.adet, birim: g.kredi.birim, toplam: g.kredi.toplam }),
    g.gorseller.length ? [K('gorseller_baslik'), ...g.gorseller.map(y => `- ${path.basename(y)}`)].join('\n') : K('gorsel_yok'),
    K('istem'),
    g.istem,
    '',
    K('bitis'),
  ].join('\n');
}

module.exports = { tarih, konuAdi, klasorAdi, baslik, gorevMetni };
