// Bildirim seviyesi (telefon Ayarlar > Bildirimler): KESİN KURAL gereği yalnız 3 temel durum bildirim üretir.
// node --test sunucu/bildirim-seviye.test.mjs — Worker kodu geçici SQLite ile Node'da çalışır (kullanici-ortam.mjs); ağ yok.

import test from 'node:test';
import assert from 'node:assert/strict';
import { kullaniciOrtami } from './kullanici-ortam.mjs';
import { bildirimKarari } from './src/bildirim-kural.js';
import { telefonaPushIzinli } from './src/push.js';

test('push kaynağı: görev durumları (devir dahil) telefona push üretmez', () => {
  assert.equal(telefonaPushIzinli({ tur: 'gorev', kaynak: 'devir' }), false);
  assert.equal(telefonaPushIzinli({ tur: 'gorev', kaynak: 'havuz' }), false);
});

test('kural: olay × seviye tablosu (KESİN kural)', () => {
  const tablo = [
    // [veri, onemli, hepsi, kapali]
    // 1. Claude izin/onay istediğinde:
    [{ tur: 'izin' }, 'sesli', 'sesli', 'yok'],
    [{ tur: 'gorev-onay' }, 'sesli', 'sesli', 'yok'],
    [{ tur: 'soru' }, 'sesli', 'sesli', 'yok'],
    [{ tur: 'rutin', onay_iste: true }, 'sesli', 'sesli', 'yok'],

    // 2. Kullanıcının KENDİ açtığı ana oturum bittiğinde ya da soru sorduğunda:
    [{ tur: 'yanit' }, 'sesli', 'sesli', 'yok'],
    [{ tur: 'bitti' }, 'sesli', 'sesli', 'yok'],
    [{ tur: 'yanit', isci: true }, 'yok', 'yok', 'yok'],
    [{ tur: 'bitti', isci: true }, 'yok', 'yok', 'yok'],

    // 3. Bir şey bozulduğunda (arıza, hata, güvenlik, acil durdurma):
    [{ tur: 'hata' }, 'sesli', 'sesli', 'sesli'],
    [{ tur: 'komut' }, 'sesli', 'sesli', 'sesli'],
    [{ tur: 'gorev-hata' }, 'sesli', 'sesli', 'sesli'],
    [{ tur: 'guvenlik' }, 'sesli', 'sesli', 'sesli'],
    [{ tur: 'test' }, 'sesli', 'sesli', 'sesli'],
    [{ tur: 'kapat' }, 'sesli', 'sesli', 'sesli'],

    // Yasaklı türler: hiçbir seviyede bildirim üretmez:
    [{ tur: 'yazi' }, 'yok', 'yok', 'yok'],
    [{ tur: 'ara' }, 'yok', 'yok', 'yok'],
    [{ tur: 'bekci' }, 'yok', 'yok', 'yok'],
    [{ tur: 'ozet' }, 'yok', 'yok', 'yok'],
    [{ tur: 'basladi' }, 'yok', 'yok', 'yok'],
    [{ tur: 'kapandi' }, 'yok', 'yok', 'yok'],
    [{ tur: 'gorev' }, 'yok', 'yok', 'yok'],
    [{ tur: 'dosya' }, 'yok', 'yok', 'yok'],
    [{ tur: 'rutin' }, 'yok', 'yok', 'yok'],
    [{ tur: 'onbellek' }, 'yok', 'yok', 'yok'],
    [{ tur: 'limit' }, 'yok', 'yok', 'yok'],
  ];
  for (const [v, ...beklenen] of tablo) {
    assert.deepEqual(['onemli', 'hepsi', 'kapali'].map(s => bildirimKarari(v, s)), beklenen, JSON.stringify(v));
  }
  assert.equal(bildirimKarari({ tur: 'basladi' }, undefined), 'yok', 'seviye seçilmemişse "Yalnız önemli"');
  assert.equal(bildirimKarari({ tur: 'basladi' }, 'bilinmeyen'), 'yok');
});

test('uçtan uca: KESİN kural, işçi susar, hepsi kuralı delmez, kapalıda yalnız güvenlik/arıza', async () => {
  const t = await kullaniciOrtami({ sema: false });
  try {
    const tel = await t.telefon('Orhan telefonu', 'yerel');
    const mac = t.makine('Mac', { guvenilen: [tel] });
    await mac.yokla();
    const olay = (oturum, olay, ek = {}) => mac.gonder('/olay', { oturum, olay, cwd: '/ev/proje', zaman: Date.now(), ...ek });
    const giden = () => t.bildirimAl().map(b => [b.veri.tur, b.veri.sessiz]);
    t.bildirimAl();

    // Masaüstü oturumu: açıldı gitmez; ara mesaj gitmez; tur bitişi, yanıt bekleme, hata ve izin sesli gider; kapandı gitmez.
    await olay('o1', 'basladi');
    assert.deepEqual(giden(), []);
    // Tur sonu yalnız kullanıcının açtığı turdan gider: tur 'istem'le açılır.
    await olay('o1', 'istem', { metin: 'şuna bak' });
    await olay('o1', 'yazi', { metin: 'bakıyorum' });
    assert.deepEqual(giden(), [], 'ara mesaj push üretmez');
    await olay('o1', 'bitti', { metin: 'bitti' });
    assert.deepEqual(giden(), [['bitti', false]], 'kullanıcının ana oturum bitişi sesli gider');
    await olay('o1', 'istem', { metin: 'devam' });
    await olay('o1', 'bitti', { metin: 'sorum var', bekleyecek: true });
    await olay('o1', 'hata', { metin: 'patladı' });
    await mac.gonder('/izin', { oturum: 'o1', arac: 'Bash', ozet: 'ls', cwd: '/ev/proje' });
    assert.deepEqual(giden(), [['yanit', false], ['hata', false], ['izin', false]]);
    await olay('o1', 'kapandi');
    assert.deepEqual(giden(), []);

    // Görev ve işçi oturumu telefona push üretmez; görev listesi/canlı akış çalışmaya devam eder.
    const g = (await tel.api('POST', '/gorev', { kimden: 'Win', kime: 'Mac', baslik: 'Rapor', metin: 'yaz', kaynak: 'havuz' })).veri.id;
    t.bildirimAl();
    await mac.gonder(`/gorev/${g}`, { durum: 'basladi' });
    await mac.gonder(`/gorev/${g}/nabiz`, { oturum: 'o-isci' });
    await olay('o-isci', 'yazi', { metin: 'adım' });
    await olay('o-isci', 'bitti', { metin: 'son', bekleyecek: true });
    await mac.gonder(`/gorev/${g}`, { durum: 'bitti', rapor: 'tamam' });
    assert.deepEqual(giden(), [], 'işçi bitişi veya görev durumu push üretmez');

    // Rutin durum push'ları susturulur (onay_iste hariç)
    const { herkeseBildir } = await import('./src/push.js');
    await herkeseBildir(t.env, { tur: 'rutin', etiket: 'rutin-test', baslik: 'Rutin', govde: 'bitti' });
    assert.deepEqual(giden(), []);

    // Hepsi seçeneği kuralı delmez: eski kayıtta "hepsi" yazsa bile yalnız temel kurallar geçerlidir (açıldı gitmez, ara mesaj gitmez)
    assert.equal((await tel.api('POST', '/bildirim', { tercih: { seviye: 'hepsi' } })).kod, 200);
    await olay('o2', 'basladi');
    await olay('o2', 'istem', { metin: 'yap' });
    await olay('o2', 'yazi', { metin: 'ilerliyor' });
    assert.deepEqual(giden(), [], 'hepsi seviyesinde bile basladi veya ara mesaj gitmez');
    await olay('o2', 'bitti', { metin: 'tamam' });
    assert.deepEqual(giden(), [['bitti', false]]);

    // Kapalı: yalnız arıza ve güvenlik gider; oturum ve izin gitmez.
    assert.equal((await tel.api('POST', '/bildirim', { tercih: { seviye: 'kapali' } })).kod, 200);
    await olay('o2', 'istem', { metin: 'sor' });
    await olay('o2', 'bitti', { metin: 'tamam', bekleyecek: true });
    await mac.gonder('/izin', { oturum: 'o2', arac: 'Bash', ozet: 'ls', cwd: '/ev/proje' });
    assert.deepEqual(giden(), [], 'kapalı seviyede izin ve soru bildirim üretmez');
    assert.equal((await tel.api('POST', '/acil', {})).kod, 200);
    assert.deepEqual(giden(), [['guvenlik', false]], 'kapalı seviyede güvenlik bildirimi kesilmez');
    await olay('o2', 'hata', { metin: 'servis hatası' });
    assert.deepEqual(giden(), [['hata', false]], 'kapalı seviyede hata/arıza bildirimi kesilmez');

    // Geçersiz seviye saklanmaz (varsayılana döner).
    assert.equal((await tel.api('POST', '/bildirim', { tercih: { seviye: 'cok' } })).kod, 200);
    assert.deepEqual(JSON.parse(t.sql('SELECT bildirim FROM telefonlar WHERE id = ?', tel.id)[0].bildirim), {});
  } finally { t.kapat(); }
});
