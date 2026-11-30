// Tek bildirim merkezi (sunucu): aynı kullanıcının bütün cihazlarından (Mac, Mac-2, Windows, işçiler)
// gelen bildirimler (görev bitti, onay bekliyor, izin, hata, kanca engeli, disk uyarısı) tek listede,
// cihaz rozetiyle; okundu durumu sunucuda eşit; onay bekleyenler mevcut ekip/imza akışıyla doğrudan
// onaylanabilir; telefon push kuralı (yalnız ana oturum) değişmez; Mac kapalıyken geçmiş sunucudan gelir.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { kullaniciOrtami } from './kullanici-ortam.mjs';

const require = createRequire(import.meta.url);
const ekip = require('../mcp/ekip.js');
const imzaMod = require('../yerel/imza.js');

test('bildirim merkezi: bütün cihazlardan bildirimler, cihaz rozeti, okundu eşitliği, doğrudan onay ve telefon push kuralı', async () => {
  const t = await kullaniciOrtami();
  try {
    const canTel = await t.telefon('Orhan iPhone', 'yerel');

    const ekipAnahtari = crypto.randomBytes(32).toString('hex');
    const ortakAyar = { ekip: ekipAnahtari };

    const mac = t.makine('Mac', { guvenilen: [canTel], ayar: ortakAyar });
    const mac2 = t.makine('Mac-2', { guvenilen: [canTel], ayar: ortakAyar });
    const win = t.makine('Windows', { guvenilen: [canTel], ayar: ortakAyar });
    const isci = t.makine('Mac-GM', { guvenilen: [canTel], ayar: ortakAyar });

    await mac.yokla();
    await mac2.yokla();
    await win.yokla();
    await isci.yokla();

    // 1. Ana oturum ('o-yerel-1') bittiğinde telefona push gider (yalnız ana oturum kuralı),
    // görev bittiğinde ise telefona push gitmez ama bildirim merkezine düşer.
    await mac.gonder('/olay', { oturum: 'o-yerel-1', olay: 'istem', metin: 'özelliği geliştir', cwd: '/Users/kullanici/proje', zaman: Date.now() }); // kullanıcının turu
    t.bildirimAl();
    await mac.gonder('/olay', {
      oturum: 'o-yerel-1',
      olay: 'bitti',
      cwd: '/Users/kullanici/proje',
      baslik: 'Özellik geliştirme',
      metin: 'Özellik tamamlandı.',
      kaynak: 'yerel',
      zaman: Date.now(),
    });
    assert.equal(t.bildirimAl().length, 1, 'ana oturum telefona push göndermeli');

    await win.gonder('/olay', {
      oturum: 'o-tel-1',
      olay: 'hata',
      cwd: 'C:\\Users\\kullanici\\uygulama',
      ad: 'Derleme',
      metin: 'TypeScript hatası',
      kaynak: 'telefon',
      zaman: Date.now(),
    });
    assert.equal(t.bildirimAl().length, 1, 'ana oturum hatası telefona push göndermeli');

    // 2. Görev oluşturma (onay bekleyen) ve görev bitişi (işçi cihaz rozetiyle; telefona push gitmez)
    t.bildirimAl();
    const g1 = await t.istek('POST', '/gorev', {
      anahtar: mac.anahtar,
      govde: { kimden: 'Mac', kime: 'Mac-GM', baslik: 'Testleri çalıştır', metin: 'npm test', kullanici: 'yerel' },
    });
    assert.equal(g1.kod, 200);
    const gorevId = g1.veri.id;

    // İkinci görev (havuz işi) Mac-2'de bitti olarak işaretlenir: telefona push gitmez ama bildirim merkezine düşer
    const g2 = await t.istek('POST', '/gorev', {
      anahtar: mac.anahtar,
      govde: { kimden: 'Mac', kime: 'Mac-2', baslik: 'Derleme kontrolü', metin: 'kontrol', kaynak: 'havuz', kullanici: 'yerel' },
    });
    await t.istek('POST', `/gorev/${g2.veri.id}`, {
      anahtar: mac2.anahtar,
      govde: { durum: 'bitti', rapor: 'Derleme temiz geçti.' },
    });
    assert.equal(t.bildirimAl().length, 0, 'işçi görevi telefona push göndermemeli (yalnız ana oturum kuralı)');

    // 3. Kanca engeli (bekci) ve disk uyarısı (/cihaz/yetenek üzerinden düşük disk ve /uyari üzerinden)
    await mac2.gonder('/uyari', { tur: 'bekci', metin: 'Mac-2 · Kanca engeli: rm -rf engellendi', kullanici: 'yerel' });
    await win.gonder('/cihaz/yetenek', {
      yetenek: {
        disk: { bos: 4.2, toplam: 100 },
      },
    });

    // 4. İzin isteği (Windows üzerindeki oturumdan)
    const izinYanit = await win.gonder('/izin', {
      oturum: 'o-tel-1',
      arac: 'Bash',
      ozet: 'git status',
    });
    const izinId = izinYanit.id;
    assert.ok(izinId);

    // 5. (kullanıcı ayrımı kalktı: tek ortak bildirim listesi)

    // 6. Mac kapalıyken Windows'tan bildirim listesi sorgulanır (geçmiş sunucudan gelir)
    const listeWin = await t.istek('GET', '/bildirimler?cihaz=Windows&dil=tr', {
      anahtar: win.anahtar,
    });
    assert.equal(listeWin.kod, 200);
    const bildirimler = listeWin.veri.bildirimler;
    assert.ok(bildirimler.length >= 6);

    // Cihaz rozetleri (Mac, Mac-2, Windows, Mac-GM) listede mevcut
    const cihazlar = new Set(bildirimler.map(b => b.cihaz));
    assert.ok(cihazlar.has('Mac'));
    assert.ok(cihazlar.has('Mac-2'));
    assert.ok(cihazlar.has('Windows'));
    assert.ok(cihazlar.has('Mac-GM'));

    // Türler kontrolü: onay, gorev, hata, bekci, disk
    const turler = new Set(bildirimler.map(b => b.tur));
    assert.ok(turler.has('onay'));
    assert.ok(turler.has('gorev'));
    assert.ok(turler.has('hata'));
    assert.ok(turler.has('bekci'));
    assert.ok(turler.has('disk'));

    // 7. Okundu bilgisinin cihazlar arası eşitliği:
    // Windows'ta bir bildirimi okundu yapınca Mac-2'den sorgulandığında da okundu görünür.
    const ilkOkunmamis = bildirimler.find(b => !b.okundu && b.tur === 'bekci');
    assert.ok(ilkOkunmamis);
    const okuYanit = await t.istek('POST', '/bildirimler/oku', {
      anahtar: win.anahtar,
      govde: { cihaz: 'Windows', kullanici: 'yerel', id: ilkOkunmamis.id },
    });
    assert.equal(okuYanit.kod, 200);

    const listeMac2 = await t.istek('GET', '/bildirimler?cihaz=Mac-2&kullanici=yerel', {
      anahtar: mac2.anahtar,
    });
    const guncelKayit = listeMac2.veri.bildirimler.find(b => b.id === ilkOkunmamis.id);
    assert.equal(guncelKayit.okundu, true, 'okundu durumu diğer cihazda da eşit olmalı');

    // 8. Listeden doğrudan izin onaylama (mevcut ekip imzası akışıyla)
    const izinBildirimi = listeMac2.veri.bildirimler.find(b => b.izinId === izinId);
    assert.ok(izinBildirimi);
    assert.equal(izinBildirimi.durum, 'bekliyor');

    const imzaliIzin = ekip.izinImzala(ortakAyar, {
      izin: izinId,
      karar: 'izin',
      ozet: izinBildirimi.ozetHash,
      kullanici: 'yerel',
    });
    const onayYanit = await t.istek('POST', '/bildirimler/onay', {
      anahtar: mac.anahtar,
      govde: {
        cihaz: 'Mac',
        kullanici: 'yerel',
        id: izinBildirimi.id,
        izinId,
        karar: 'izin',
        niyet: imzaliIzin.niyet,
        imza: imzaliIzin.imza,
      },
    });
    assert.equal(onayYanit.kod, 200);
    assert.equal(onayYanit.veri.durum, 'onaylandi');

    // İznin sahibi olan Windows cihazı /izin/:id sorguladığında imzayı yerel/imza.js ile doğrular (kanca.js'e dokunmadan)
    const izinDurum = await t.istek('GET', `/izin/${izinId}?cihaz=Windows`, { anahtar: win.anahtar });
    assert.equal(izinDurum.kod, 200);
    assert.equal(izinDurum.veri.durum, 'izin');
    const dogrulama = imzaMod.dogrula(win.dizin, izinDurum.veri.niyet, izinDurum.veri.imza, {
      turler: ['izin'],
      ayar: ortakAyar,
    });
    assert.equal(dogrulama.izin, izinId);
    assert.equal(dogrulama.karar, 'izin');
    assert.equal(dogrulama.ozet, izinBildirimi.ozetHash);
    assert.equal(dogrulama.kullanici, 'yerel');

    // 9. Listeden doğrudan görev onaylama (ekipImza ile)
    const gorevDetay = await t.istek('GET', `/gorev/${gorevId}?cihaz=Mac`, { anahtar: mac.anahtar });
    const ekipImza = ekip.gorevImzala(ortakAyar, gorevDetay.veri);
    const gorevOnayYanit = await t.istek('POST', '/bildirimler/onay', {
      anahtar: mac.anahtar,
      govde: {
        cihaz: 'Mac',
        kullanici: 'yerel',
        id: `gorev-onay:${gorevId}`,
        gorevId,
        karar: 'basla',
        ekipImza,
      },
    });
    assert.equal(gorevOnayYanit.kod, 200);
    assert.equal(gorevOnayYanit.veri.ok, true);

    const gorevSon = await t.istek('GET', `/gorev/${gorevId}?cihaz=Mac-GM`, { anahtar: isci.anahtar });
    assert.ok(gorevSon.veri.ekip_imza, 'göreve ekip imzası yazılmış olmalı');
    assert.equal(ekip.gorevEkiptenMi(ortakAyar, gorevSon.veri), true);
  } finally {
    t.kapat();
  }
});
