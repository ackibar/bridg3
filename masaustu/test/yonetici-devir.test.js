require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { devirKur, ZAMAN_ASIMI_MS } = require('../ana/yonetici-devir');
const { baglamIzle } = require('../ana/baglam-izle');
const yonetici = require('../../yerel/yonetici');
const { t } = require('../ana/dil');

const SIMDI = new Date('2026-10-20T11:32:00Z').getTime();

// Sahte saat: bekle() zamanı ilerletir; notYaz verilirse o kadar bakıştan sonra not dosyası oluşur.
function kurulum({ notYaz = 2, not = 'Karar: X\nAçık iş: Y\n', onay = true, gonderHata, onayEtki } = {}) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'devir-'));
  fs.writeFileSync(path.join(dizin, '_yonetici-kurallari.txt'), 'Kurallar\n');
  let saat = SIMDI, bakis = 0;
  const yazilan = [], bildirimler = [], gonderilen = [], onaylar = [];
  const d = devirKur({
    yonetici, dizin,
    kurallarVar: () => fs.existsSync(path.join(dizin, '_yonetici-kurallari.txt')),
    gonder: async o => { if (gonderHata) throw new Error(gonderHata); gonderilen.push(o); return { id: 'g1' }; },
    oturumaYaz: (a, m) => yazilan.push({ a, m }),
    onayla: async yone => { onaylar.push(yone); if (onayEtki) onayEtki(dizin); return onay; },
    bildir: (b, g) => bildirimler.push({ b, g }),
    bekle: async ms => {
      saat += ms; bakis += 1;
      if (notYaz != null && bakis === notYaz) {
        const adi = fs.readdirSync(dizin).find(x => x.startsWith('not-')) || `not-${yonetici.zamanDamgasi(new Date(SIMDI))}.txt`;
        fs.writeFileSync(path.join(dizin, adi), not);
      }
    },
    saat: () => saat,
    paketSecenek: { havuzOzet: 'ozet', dallar: [] },
  });
  return { d, dizin, yazilan, bildirimler, gonderilen, onaylar };
}

test('akış: mesaj → not bekleme → paket → onay → gönderim, sonra yonetici.json güncellenir', async () => {
  const k = kurulum();
  const r = k.d.baslat({ anahtar: 'ak1', hedef: 'gemini' });
  assert.equal(r.ok, true);
  assert.equal(k.yazilan.length, 1);
  assert.equal(k.yazilan[0].a, 'ak1');
  assert.match(k.yazilan[0].m, /Gemini'ye devrediyoruz/);
  assert.match(k.yazilan[0].m, /not-2026-10-20-\d{4}\.txt/);
  assert.match(k.yazilan[0].m, /en çok 60 satır/);
  assert.equal(k.onaylar.length, 0, 'not gelmeden onay sorulmaz');
  await r.bitti;
  assert.deepEqual(k.onaylar, ["Gemini'ye"]);
  assert.equal(k.gonderilen.length, 1);
  assert.equal(k.gonderilen[0].kime, 'Mac-GM');
  assert.match(k.bildirimler.at(-1).g, /Gemini.*gönderildi.*g1/);
  assert.equal(yonetici.kimOku(k.dizin).hesap, 'Mac-GM');
});

test('onay penceresi açıkken not büyürse "gönderildi" denmez, hata bildirilir', async () => {
  const k = kurulum({ onayEtki: dizin => {
    const adi = fs.readdirSync(dizin).find(x => x.startsWith('not-'));
    fs.writeFileSync(path.join(dizin, adi), 'Karar: X\n'.repeat(8000));
  } });
  await k.d.baslat({ anahtar: 'a', hedef: 'codex' }).bitti;
  assert.equal(k.gonderilen.length, 0);
  assert.doesNotMatch(k.bildirimler.at(-1).g, /gönderildi/);
  assert.match(k.bildirimler.at(-1).g, /Gönderilmedi.*KB/);
});

test('onay verilmezse paket gönderilmez', async () => {
  const k = kurulum({ onay: false });
  await k.d.baslat({ anahtar: 'a', hedef: 'codex' }).bitti;
  assert.equal(k.gonderilen.length, 0);
  assert.match(k.bildirimler.at(-1).g, /onaylanmadı/);
  assert.equal(yonetici.kimOku(k.dizin).hesap, yonetici.VARSAYILAN_HESAP);
});

test('zaman aşımı: not 10 dk içinde gelmezse onay sorulmaz, gönderim olmaz', async () => {
  const k = kurulum({ notYaz: null });
  await k.d.baslat({ anahtar: 'a', hedef: 'ekhesap' }).bitti;
  assert.equal(k.onaylar.length, 0);
  assert.equal(k.gonderilen.length, 0);
  assert.match(k.bildirimler.at(-1).g, /10 dakika/);
  assert.ok(ZAMAN_ASIMI_MS === 600000);
});

test('gizli satır: gönderme yok, onay sorulmaz, satır numarası bildirilir', async () => {
  const k = kurulum({ not: 'Karar: X\nparola: abc\n' });
  await k.d.baslat({ anahtar: 'a', hedef: 'ekhesap' }).bitti;
  assert.equal(k.onaylar.length, 0);
  assert.equal(k.gonderilen.length, 0);
  assert.match(k.bildirimler.at(-1).g, /gizli/);
});

test('40 KB aşımı: gönderme yok', async () => {
  const k = kurulum({ not: 'x'.repeat(41 * 1024) });
  await k.d.baslat({ anahtar: 'a', hedef: 'ekhesap' }).bitti;
  assert.equal(k.onaylar.length, 0);
  assert.equal(k.gonderilen.length, 0);
  assert.match(k.bildirimler.at(-1).g, /40 KB/);
});

test('gönderim hatası bildirilir, akış kilitlenmez', async () => {
  const k = kurulum({ gonderHata: 'ağ yok' });
  await k.d.baslat({ anahtar: 'a', hedef: 'ekhesap' }).bitti;
  assert.match(k.bildirimler.at(-1).g, /ağ yok/);
  assert.equal(k.d.baslat({ anahtar: 'a', hedef: 'ekhesap' }).ok, true);
});

test('geçersiz hedef, kurallar yok ve eşzamanlı ikinci devir reddedilir', async () => {
  const k = kurulum();
  assert.equal(k.d.baslat({ anahtar: 'a', hedef: 'Mac' }).ok, false);
  const r = k.d.baslat({ anahtar: 'a', hedef: 'codex' });
  assert.equal(k.d.baslat({ anahtar: 'a', hedef: 'gemini' }).neden, t('masaustu.devir.suruyor'));
  await r.bitti;
  fs.unlinkSync(path.join(k.dizin, '_yonetici-kurallari.txt'));
  const y = k.d.baslat({ anahtar: 'a', hedef: 'codex' });
  assert.equal(y.ok, false);
  assert.equal(k.yazilan.length, 1, 'kurallar yokken oturuma mesaj gitmez');
});

test('baglam-izle: yonetici eylemi açık oturumda devret.baslat çağırır; kapalı oturumda reddeder', () => {
  const cagrilar = [];
  const izleyici = baglamIzle({
    tumOturumlar: () => [], durumu: () => ({}), acikAnahtar: o => (o === 'acik' ? 'ak' : null),
    devret: { baslat: o => { cagrilar.push(o); return { ok: true }; } },
    zamanlayici: () => ({ unref() {} }), gunluk: () => {},
  });
  assert.deepEqual(izleyici.eylem({ oturum: 'acik', eylem: 'yonetici', hedef: 'codex' }), { ok: true });
  assert.deepEqual(cagrilar, [{ anahtar: 'ak', hedef: 'codex' }]);
  assert.equal(izleyici.eylem({ oturum: 'kapali', eylem: 'yonetici', hedef: 'codex' }).ok, false);
  assert.equal(cagrilar.length, 1);
});

test('arayüz mantığı: geriAlinabilirEylem hedefi eyleme taşır', async () => {
  const { geriAlinabilirEylem } = await import('../arayuz/bilesen/baglam-cipi-mantik.js');
  const gelen = [];
  await new Promise(tamam => geriAlinabilirEylem({ oturum: 'o1', eylem: 'yonetici', hedef: 'codex', sureMs: 1,
    baglamApi: { eylem: async o => { gelen.push(o); return { ok: true }; } }, onBitti: tamam }));
  assert.deepEqual(gelen, [{ oturum: 'o1', eylem: 'yonetici', hedef: 'codex' }]);
});
