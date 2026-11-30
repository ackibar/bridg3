'use strict';

const UZUN_MS = { gun: 86400000, hafta: 7 * 86400000, ay: 30 * 86400000 };
const DURUM = { dur: [0, 'ucuz'], dusuk: [1, 'ucuz'], normal: [2, 'normal'], yuksek: [3, 'guclu'] };

// Uzun pencerenin hedef çizgisine göre sapması (yüzde puanı): + önde (çok harcanmış), − geride. Çizgi: geçen oran × hedef.
function sapma(uzun, hedef, simdi = Date.now()) {
  const uzunluk = UZUN_MS[uzun.pencere];
  const kalanMs = uzun.sifirlanma == null ? null : Math.max(0, uzun.sifirlanma - simdi);
  const gecenOran = kalanMs == null ? 0 : Math.max(0, Math.min(1, (uzunluk - kalanMs) / uzunluk));
  return { fark: uzun.yuzde - gecenOran * hedef, kalanMs, uzunluk };
}

function karar(olcumler, ayar = {}, simdi = Date.now()) {
  const hesaplar = [...new Set((olcumler || []).map(x => x.hesap).filter(x => x && x !== 'Mac'))];
  return hesaplar.map(hesap => {
    // Hesap başına ayar genel ayarı ezer: ayar.vites_hesaplar = { "Mac-CX": { kip: "tam", hedef: 100 } }.
    const oz = (ayar.vites_hesaplar && typeof ayar.vites_hesaplar === 'object' && ayar.vites_hesaplar[hesap]) || {};
    const hedefHam = oz.hedef ?? ayar.vites_hedef;
    const hedef = Number.isFinite(Number(hedefHam)) && hedefHam !== null ? Math.min(100, Number(hedefHam)) : 92;
    const kipHam = oz.kip ?? ayar.vites_kip;
    const kip = ['otomatik', 'sakin', 'tam'].includes(kipHam) ? kipHam : 'otomatik';
    const m = (olcumler || []).filter(x => x.hesap === hesap && !x.hata && Number.isFinite(Number(x.yuzde)));
    const scopes = [...new Set(m.map(x => x.kapsam || ''))];
    if (!scopes.length) scopes.push('');
    return scopes.map(kapsam => {
      const mm = m.filter(x => (x.kapsam || '') === kapsam);
      const uzun = mm.filter(x => ['gun', 'hafta', 'ay'].includes(x.pencere)).sort((a, b) => (b.okunma || 0) - (a.okunma || 0))[0];
      const kisa = mm.filter(x => x.pencere === '5s').sort((a, b) => (b.okunma || 0) - (a.okunma || 0))[0];
      let vites = 'normal', gerekce = 'Kota dengeli';
      if (uzun) {
        if (uzun.yuzde >= hedef) { vites = 'dur'; gerekce = `Hedef kota (%${hedef}) doldu`; }
        else {
          const { fark, kalanMs, uzunluk } = sapma(uzun, hedef, simdi);
          if (fark > 10) { vites = 'dusuk'; gerekce = 'Kota zamanın önünde'; }
          else if (fark < -10) { vites = 'yuksek'; gerekce = 'Kota kullanımının gerisinde'; }
          else { vites = 'normal'; gerekce = 'Kota kullanımı dengeli'; }
          if (kalanMs != null && kalanMs <= uzunluk * 0.25 && hedef - uzun.yuzde > kalanMs / uzunluk * hedef) {
            vites = 'yuksek'; gerekce = 'Pencere sonunda kota kaldı';
          }
        }
      } else {
        const hatali = (olcumler || []).some(x => x.hesap === hesap && x.hata && (x.pencere === 'hafta' || x.pencere === 'ay'));
        if (kisa?.yuzde >= 90) { vites = 'dur'; gerekce = '5s kotası dolu'; }
        else if (kisa?.yuzde >= 75) { vites = 'dusuk'; gerekce = `${hatali ? 'Haftalık okunamadı; ' : ''}5s kotası yüksek`; }
        else { vites = 'normal'; gerekce = hatali ? 'Haftalık okunamadı; 5s ölçümü' : 'Uzun pencere ölçümü yok; 5s ölçümü'; }
        if (hatali && vites === 'yuksek') vites = 'normal';
      }
      if (kip === 'sakin' && vites !== 'dur') { vites = 'normal'; gerekce = 'Sakin kip'; }
      if (kip === 'tam' && vites !== 'dur') { vites = 'yuksek'; gerekce = 'Tam kip'; }
      if (uzun && uzun.yuzde >= hedef) { vites = 'dur'; gerekce = `Hedef kota (%${hedef}) doldu`; }
      if (kisa?.yuzde >= 90) { vites = 'dur'; gerekce = '5s kotası dolu'; }
      else if (kisa?.yuzde >= 75 && vites !== 'dur' && vites !== 'dusuk') { vites = 'dusuk'; gerekce = `${gerekce}; 5s kotası yüksek`; }
      if (mm.some(x => x.tahmini) && vites === 'yuksek') { vites = 'normal'; gerekce += '; tahmini ölçüm, temkinli'; }
      const model = kip === 'sakin' && vites !== 'dur' ? 'ucuz' : DURUM[vites][1];
      const eszamanli = DURUM[vites][0];
      return { hesap, ...(kapsam ? { kapsam } : {}), vites, eszamanli, model, gerekce };
    });
  }).flat();
}

function tablo(kararlar) {
  const satirlar = [['Hesap', 'Kapsam', 'Vites', 'Eşzamanlı', 'Model', 'Gerekçe'], ...(kararlar || []).map(x => [x.hesap, x.kapsam || '', x.vites, String(x.eszamanli), x.model, x.gerekce])];
  const gen = satirlar[0].map((_, i) => Math.max(...satirlar.map(s => s[i].length)));
  return satirlar.map(s => s.map((h, i) => h.padEnd(gen[i])).join('  ').trimEnd()).join('\n');
}

module.exports = { karar, tablo, sapma };
