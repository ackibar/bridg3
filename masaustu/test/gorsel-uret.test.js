// Görsel üretim yardımcıları: sonuç JSON ayrıştırması, boş metinde düğmenin pasifliği ve görev başlığı.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

describe('gorsel-uret', () => {
  it('geçerli görsel sonuç JSON dizgesini ve görev nesnesini ayrıştırır', async () => {
    const { gorselSonucuCoz } = await import('../arayuz/bilesen/gorsel-uret.js');
    const json = JSON.stringify({
      tur: 'gorsel',
      dosyalar: ['/Users/kullanici/Kopru-Gelen/gorseller/1-kedi/cikti-1.png', '/Users/kullanici/Kopru-Gelen/gorseller/1-kedi/cikti-2.webp'],
    });
    const dogrudan = gorselSonucuCoz(json);
    assert.equal(dogrudan.tamam, true);
    assert.deepEqual(dogrudan.dosyalar, [
      '/Users/kullanici/Kopru-Gelen/gorseller/1-kedi/cikti-1.png',
      '/Users/kullanici/Kopru-Gelen/gorseller/1-kedi/cikti-2.webp',
    ]);
    assert.equal(dogrudan.hata, null);

    const gorevden = gorselSonucuCoz({ id: 'g1', durum: 'bitti', rapor: json });
    assert.equal(gorevden.tamam, true);
    assert.equal(gorevden.dosyalar.length, 2);

    const sonuctan = gorselSonucuCoz({ id: 'g2', durum: 'bitti', sonuc: json });
    assert.equal(sonuctan.tamam, true);
    assert.equal(sonuctan.dosyalar.length, 2);
  });

  it('bozuk JSON ve geçersiz türde tamam: false döner', async () => {
    const { gorselSonucuCoz } = await import('../arayuz/bilesen/gorsel-uret.js');
    const bozuk = gorselSonucuCoz('{bozuk json');
    assert.equal(bozuk.tamam, false);
    assert.deepEqual(bozuk.dosyalar, []);
    assert.equal(bozuk.hata, '{bozuk json');

    const bos = gorselSonucuCoz('');
    assert.equal(bos.tamam, false);
    assert.deepEqual(bos.dosyalar, []);

    const baskaTur = gorselSonucuCoz(JSON.stringify({ tur: 'metin', dosyalar: ['/a.png'] }));
    assert.equal(baskaTur.tamam, false);
    assert.deepEqual(baskaTur.dosyalar, []);

    const reddedilen = gorselSonucuCoz({ durum: 'reddedildi', rapor: 'Çalıştırılamadı: araç bulunamadı' });
    assert.equal(reddedilen.tamam, false);
    assert.equal(reddedilen.hata, 'Çalıştırılamadı: araç bulunamadı');
  });

  it('boş dosya listesinde tamam: false döner', async () => {
    const { gorselSonucuCoz } = await import('../arayuz/bilesen/gorsel-uret.js');
    const bosListe = gorselSonucuCoz(JSON.stringify({ tur: 'gorsel', dosyalar: [] }));
    assert.equal(bosListe.tamam, false);
    assert.deepEqual(bosListe.dosyalar, []);
    assert.equal(bosListe.hata, 'bos_liste');

    const yalnizBosluk = gorselSonucuCoz(JSON.stringify({ tur: 'gorsel', dosyalar: ['   ', null, 42] }));
    assert.equal(yalnizBosluk.tamam, false);
    assert.deepEqual(yalnizBosluk.dosyalar, []);
  });

  it('metin boş ya da yalnız boşlukken düğme pasif, metin varken etkindir', async () => {
    const { gorselDugmesiPasifMi } = await import('../arayuz/bilesen/gorsel-uret.js');
    assert.equal(gorselDugmesiPasifMi(''), true);
    assert.equal(gorselDugmesiPasifMi('   \n\t '), true);
    assert.equal(gorselDugmesiPasifMi(null), true);
    assert.equal(gorselDugmesiPasifMi(undefined), true);
    assert.equal(gorselDugmesiPasifMi('sisli dağ manzarası'), false);
    assert.equal(gorselDugmesiPasifMi('sisli dağ manzarası', true), true);
  });

  it('görev başlığını "[GÖRSEL] <ilk 40 harf>" biçiminde üretir', async () => {
    const { gorselBasligi, gorselMi, dosyaAdi } = await import('../arayuz/bilesen/gorsel-uret.js');
    assert.equal(gorselBasligi('kırmızı bisiklet'), '[GÖRSEL] kırmızı bisiklet');
    const uzun = '1234567890123456789012345678901234567890_FAZLA_KISIM';
    const baslik = gorselBasligi(uzun);
    assert.equal(baslik, '[GÖRSEL] 1234567890123456789012345678901234567890');
    assert.equal(gorselMi({ baslik }), true);
    assert.equal(gorselMi({ baslik: 'Normal görev' }), false);
    assert.equal(dosyaAdi('/Users/kullanici/Kopru-Gelen/gorseller/1/resim.png'), 'resim.png');
  });
});
