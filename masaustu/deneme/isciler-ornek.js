// Geliştirme aracı: işçiler panelinin ekran görüntüleri için gerçekçi örnek veri ve deneme sürücüsü adımları üretir.
// Kullanım: node isciler-ornek.js <hedef-dizin>  →  veri-a.json, veri-b.json (BRIDG3_SAHTE_ISCILER), adimlar-a.json, adimlar-b.json
// (BRIDG3_DENEME). Çalıştırma örneği ve ortam değişkenleri: masaustu/README.md "İşçiler paneli ekran görüntüsü".
// A: genel bakış (koyu, sonra açık tema). B: aynı veri, ama Ek hesabın 5 saatlik kotası dolu (üç oturumu sürüyor).
// Vites kararları örnektir (yerel/vites.js başka dalda; gerçek uygulamada veri yoksa rozet çizilmez).

const fs = require('fs');
const path = require('path');

const DK = 60000, SA = 3600000, GUN = 86400000;

function veri(simdi, { dolu = false } = {}) {
  const c = (ad, hesap, makine, ek = {}) => ({ ad, hesap, makine, cevrimici: true, son: simdi - 20000, ...ek });
  const g = (id, kime, baslik, model, dk, ek = {}) => ({ id, kime, baslik, durum: 'basladi', model, olusma: simdi - dk * DK, takili: false, ...ek });
  const o = (hesap, pencere, yuzde, sifirlanma, ek = {}) => ({ hesap, kaynak: 'ornek', pencere, yuzde, sifirlanma, okunma: simdi - 2 * DK, tahmini: false, ...ek });
  return {
    kurulu: true, simdi, agyModel: 'gemini-4-argon-medium',
    cihazlar: [
      c('Mac', 'Hesap 1', 'Mac'), c('Mac-2', 'Hesap 2', 'Mac'), c('Mac-CX', 'Codex', 'Mac'), c('Mac-GM', 'Gemini', 'Mac'),
      c('Win', 'Hesap 1', 'Win', { cevrimici: false, son: simdi - 3 * SA }), c('Win-2', 'Hesap 2', 'Win', { cevrimici: false, son: simdi - 26 * SA }),
      c('Win-GM', 'Gemini', 'Win', { cevrimici: false, son: simdi - 2 * GUN }),
    ],
    gorevler: [
      g('g1', 'Mac', 'Telefon: Kütüphane ekranına kapakları uygula', 'sonnet', 38),
      g('g2', 'Mac-2', 'Bridg3: İşçiler paneli tasarımı', 'opus', 9),
      g('g3', 'Mac-2', 'Kota okuma: Codex günlük sınırı testleri', 'sonnet', 24),
      g('g4', 'Mac-2', 'Çeviri: ortak/dil en sözlüğü gözden geçirme', 'haiku', 3),
      g('g6', 'Mac-GM', 'Belgeler: kurulum adımlarını sadeleştir', null, 52),
      g('g7', 'Mac-GM', 'Android: bildirim kanalı simgeleri', null, 6),
    ],
    kota: [
      o('Mac', '5s', 38, simdi + 97 * DK), o('Mac', 'hafta', 71, simdi + 5 * GUN),
      o('Mac-2', '5s', dolu ? 100 : 82, simdi + (dolu ? 48 : 130) * DK), o('Mac-2', 'hafta', 64, simdi + 4 * GUN),
      o('Mac-2', 'hafta', 52, simdi + 4 * GUN, { kapsam: 'Opus' }),
      o('Mac-CX', '5s', 12, simdi + 212 * DK, { kapsam: 'primary' }), { hesap: 'Mac-CX', pencere: 'hafta', hata: 'Codex günlüklerinde haftalık pencere yok' },
      o('Mac-GM', '5s', 45, simdi + 190 * DK, { kapsam: 'Argon', tahmini: true, okunma: simdi - 50 * DK }), o('Mac-GM', 'hafta', 22, simdi + 6 * GUN, { kapsam: 'Argon' }),
    ],
    vites: [
      { hesap: 'Mac-2', vites: dolu ? 'dur' : 'dusuk', eszamanli: dolu ? 0 : 1, gerekce: dolu ? '5s kotası dolu' : 'Kota zamanın önünde' },
      { hesap: 'Mac-CX', vites: 'yuksek', eszamanli: 3, gerekce: 'Kota kullanımının gerisinde' },
      { hesap: 'Mac-GM', vites: 'normal', eszamanli: 2, gerekce: 'Kota kullanımı dengeli' },
    ],
  };
}

const ac = 'document.querySelector("[data-bolum=isciler]").click()';
const adimlar = {
  // Yakalama bir kare geriden gelebiliyor: her kare iki kez alınır (ikincisi kalır).
  a: [{ bekle: 6000 }, { boyut: [1360, 1240] }, { yakin: 0.75 }, { js: ac }, { bekle: 2000 }, { foto: '1-koyu' }, { bekle: 800 }, { foto: '1-koyu' },
    { js: 'document.documentElement.classList.add("tema-acik")' }, { bekle: 1500 }, { foto: '2-acik' }, { bekle: 800 }, { foto: '2-acik' }, { cik: true }],
  b: [{ bekle: 6000 }, { boyut: [1360, 1240] }, { yakin: 0.75 }, { js: ac }, { bekle: 2000 }, { foto: '3-bir-isci-dolu' }, { bekle: 800 }, { foto: '3-bir-isci-dolu' }, { cik: true }],
};

if (require.main === module) {
  const hedef = path.resolve(process.argv[2] || '.');
  fs.mkdirSync(hedef, { recursive: true });
  const simdi = Date.now();
  for (const [ad, secenek] of [['a', {}], ['b', { dolu: true }]]) {
    fs.writeFileSync(path.join(hedef, `veri-${ad}.json`), JSON.stringify(veri(simdi, secenek), null, 1));
    fs.writeFileSync(path.join(hedef, `adimlar-${ad}.json`), JSON.stringify(adimlar[ad]));
  }
  console.log('yazıldı:', hedef);
}

module.exports = { veri, adimlar };
