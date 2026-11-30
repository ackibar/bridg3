// İstasyon özetleri: Mac yollar (POST /istasyon), telefon son bilinen değeri alır (GET /t/istasyonlar); yalnız beklenen
// alanlar; hata gelince eski özet ve saati kalır; kargolanacak sipariş artınca bildirim.
// node --test sunucu/istasyon.test.mjs — geçici SQLite (kullanici-ortam.mjs), ağ yok.

import test from 'node:test';
import assert from 'node:assert/strict';
import { kullaniciOrtami } from './kullanici-ortam.mjs';
import { ozetTemizle, bildirimFarki } from './src/istasyon-ozet.js';

const TEZGAH = { ay: '2026-10', stok: { toplam: 48, satista: 30, tezgahta: 6 }, buAy: { satis: 6, yatan: 4120.5, kdvHaric: 3433.75 },
  siparis: { kargoBekliyor: 2, kargoda: 1, teslim: 0, odeme: 1, iade: 0 }, gizli: 'sizmasin' };
const YAYIN = { markalar: [{ ad: 'Ornek Lab', id: 'x', kanallar: [{ tur: 'instagram', durum: 'bagli', ad: '@ornek' }, { tur: 'tiktok', durum: 'incelemede' }] }],
  harcama: [{ bugun: 0, otuz: 812.4, para: 'TRY', aktif: 2, hesap: 'gizli hesap' }], onay: 1 };

async function kur() {
  const t = await kullaniciOrtami();
  const yerel = await t.telefon('Telefon');
  const mac = t.makine('Mac', { guvenilen: [yerel] });
  await mac.yokla();
  return { t, yerel, mac };
}

test('saf süzgeç: yalnız beklenen alanlar, sayılar sayı; bilinmeyen istasyon null', () => {
  const z = ozetTemizle('tezgah', { ...TEZGAH, stok: { toplam: '-3', satista: 'x', tezgahta: 2 } });
  assert.deepEqual(z.stok, { toplam: 0, satista: 0, tezgahta: 2 });
  assert.equal(z.gizli, undefined);
  const y = ozetTemizle('yayin', YAYIN);
  assert.deepEqual(y.markalar[0].kanallar, [{ tur: 'instagram', durum: 'bagli' }, { tur: 'tiktok', durum: 'incelemede' }]);
  assert.deepEqual(y.harcama, [{ bugun: 0, otuz: 812.4, aktif: 2, para: 'TRY' }]);
  assert.equal(ozetTemizle('baska', {}), null);
  assert.deepEqual(bildirimFarki('tezgah', ozetTemizle('tezgah', TEZGAH), { kargo: 1 }).bildir, [{ k: 'kargo', n: 2 }]);
  assert.deepEqual(bildirimFarki('tezgah', ozetTemizle('tezgah', TEZGAH), { kargo: 2 }).bildir, []);
});

test('Mac yollar, telefon alır; hata gelince son bilinen özet ve saati kalır', async () => {
  const { t, yerel, mac } = await kur();
  try {
    const zaman = Date.now() - 60000;
    await mac.gonder('/istasyon', { istasyonlar: [
      { ad: 'tezgah', ozet: TEZGAH, zaman },
      { ad: 'yayin', ozet: YAYIN, zaman },
      { ad: 'bilinmeyen', ozet: {} },
    ] });
    let r = await yerel.api('GET', '/istasyonlar');
    assert.equal(r.kod, 200);
    assert.deepEqual(r.veri.istasyonlar.map(i => i.ad), ['yayin', 'tezgah']);
    const tz = r.veri.istasyonlar[1];
    assert.equal(tz.ozet.siparis.kargoBekliyor, 2);
    assert.equal(tz.zaman, zaman);
    assert.equal(tz.cihaz, 'Mac');
    assert.equal(JSON.stringify(r.veri).includes('sizmasin') || JSON.stringify(r.veri).includes('gizli hesap'), false);

    await mac.gonder('/istasyon', { istasyonlar: [{ ad: 'tezgah', ozet: null, hata: 'anahtar' }] });
    r = await yerel.api('GET', '/istasyonlar');
    const sonra = r.veri.istasyonlar.find(i => i.ad === 'tezgah');
    assert.equal(sonra.hata, 'anahtar');
    assert.equal(sonra.zaman, zaman);
    assert.equal(sonra.ozet.stok.toplam, 48);

  } finally { t.kapat(); }
});

test('kargolanacak sipariş artınca bildirim gitmez (KESİN kural: yalnız izin/tur bitişi/arıza)', async () => {
  const { t, mac } = await kur();
  try {
    t.bildirimAl();
    const yolla = n => mac.gonder('/istasyon', { istasyonlar: [{ ad: 'tezgah', ozet: { ...TEZGAH, siparis: { ...TEZGAH.siparis, kargoBekliyor: n } } }] });
    await yolla(2);
    await new Promise(r => setTimeout(r, 50));
    assert.equal(t.bildirimAl().length, 0);
  } finally { t.kapat(); }
});
