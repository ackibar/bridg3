const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const kk = require('../ana/komut-kuyrugu');
const kuyruk = require('../../yerel/masaustu-kuyruk');
const { trMetin } = require('../../yerel/dil');

const geciciDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'komut-kuyrugu-'));

// Sahte uygulama: sohbetler (anahtar → { o, baslik }), açılan ve gönderilenler kaydedilir.
function sahteUygulama({ acik = {} } = {}) {
  const sohbetler = new Map();
  const kayit = { acilan: [], gonderilen: [], arayuz: [], bildirim: [], bildir: [], ad: [] };
  const oturumYap = (kimlik, cwd) => {
    const o = new EventEmitter();
    Object.assign(o, { kimlik, cwd, model: null, gonder: m => kayit.gonderilen.push([o.kimlik, m]), degistir: x => { o.model = x.model; return true; } });
    return o;
  };
  for (const [anahtar, oturum] of Object.entries(acik)) sohbetler.set(anahtar, { o: oturumYap(oturum, '/ev/proje'), baslik: 'Eski' });
  let sayac = 0;
  const d = {
    sohbetler, trMetin,
    ayar: () => ({ model: 'opus', efor: 'high' }),
    acikAnahtar: oturum => { for (const [a, s] of sohbetler) if (s.o.kimlik === oturum) return a; return null; },
    benimMi: s => !s.baskaHesap,
    sohbetAc: o => { const anahtar = `y${++sayac}`; kayit.acilan.push(o); sohbetler.set(anahtar, { o: oturumYap(o.oturum, o.cwd), baslik: 'Yeni sohbet' }); return { anahtar }; },
    sohbet: a => sohbetler.get(a),
    calisanBildir: () => {},
    arayuz: o => kayit.arayuz.push(o),
    bildirim: (b, g) => kayit.bildirim.push([b, g]),
    adYaz: (oturum, ad) => { kayit.ad.push([oturum, ad]); return true; },
    bildir: (durum, ek) => { kayit.bildir.push([durum, ek]); return Promise.resolve(); },
  };
  return { d, kayit };
}

test('alabilirMi: tür kuralları', () => {
  const { d } = sahteUygulama({ acik: { s1: 'otA' } });
  assert.strictEqual(kk.alabilirMi({ tur: 'yeni' }, d, kuyruk), true);
  assert.strictEqual(kk.alabilirMi({ tur: 'surdur', oturum: 'otA' }, d, kuyruk), true); // uygulamada açık
  assert.strictEqual(kk.alabilirMi({ tur: 'surdur', oturum: 'otB', acik: false }, d, kuyruk), true); // kapalı: --resume
  assert.strictEqual(kk.alabilirMi({ tur: 'surdur', oturum: 'otB', acik: true }, d, kuyruk), false); // başka yerde açık
  assert.strictEqual(kk.alabilirMi({ tur: 'sikistir', oturum: 'otA' }, d, kuyruk), true);
  assert.strictEqual(kk.alabilirMi({ tur: 'sikistir', oturum: 'otB' }, d, kuyruk), false);
  assert.strictEqual(kk.alabilirMi({ tur: 'ad', oturum: 'otB' }, d, kuyruk), true);
  assert.strictEqual(kk.alabilirMi({ tur: 'ad', oturum: null }, d, kuyruk), false);
});

test('yurut yeni: sohbet açılır, istem gönderilir, arayüz ve bildirim, oturum belli olunca calisiyor+oturum', async () => {
  const { d, kayit } = sahteUygulama();
  await kk.yurut({ id: 'k1', tur: 'yeni', cwd: '/ev/p', istem: 'testleri çalıştır\nayrıntı', model: null, efor: 'max' }, d);
  assert.deepStrictEqual(kayit.acilan, [{ oturum: null, cwd: '/ev/p', model: 'opus', efor: 'max', kip: 'auto' }]);
  assert.deepStrictEqual(kayit.gonderilen, [[null, 'testleri çalıştır\nayrıntı']]);
  assert.strictEqual(kayit.arayuz[0].tur, 'yeni');
  assert.strictEqual(kayit.arayuz[0].baslik, 'testleri çalıştır');
  assert.strictEqual(kayit.bildirim.length, 1);
  assert.strictEqual(kayit.bildir[0][0], 'calisiyor');
  assert.strictEqual(kayit.bildir[0][1].sonucKod.k, 'neden.masaustu_gonderildi');
  d.sohbetler.get('y1').o.emit('olay', { tur: 'basladi', oturum: 'yeniOt' });
  assert.deepStrictEqual(kayit.bildir[1], ['calisiyor', { oturum: 'yeniOt' }]);
});

test('yurut surdur: açık oturuma gönderilir (yeni süreç açılmaz); kapalıysa --resume ile açılır', async () => {
  const { d, kayit } = sahteUygulama({ acik: { s1: 'otA' } });
  await kk.yurut({ id: 'k2', tur: 'surdur', oturum: 'otA', istem: 'devam' }, d);
  assert.strictEqual(kayit.acilan.length, 0);
  assert.deepStrictEqual(kayit.gonderilen, [['otA', 'devam']]);
  assert.deepStrictEqual(kayit.bildir.at(-1), ['calisiyor', { oturum: 'otA' }]);
  await kk.yurut({ id: 'k3', tur: 'surdur', oturum: 'otB', cwd: '/ev/q', istem: 'sürdür' }, d);
  assert.strictEqual(kayit.acilan[0].oturum, 'otB');
});

test('yurut ad / model / sikistir', async () => {
  const { d, kayit } = sahteUygulama({ acik: { s1: 'otA', s2: 'otB' } });
  d.sohbetler.get('s2').baskaHesap = true; // öbür hesabın sohbeti: modeli değişmez
  await kk.yurut({ id: 'a1', tur: 'ad', oturum: 'otA', ad: 'Yeni ad' }, d);
  assert.strictEqual(d.sohbetler.get('s1').baslik, 'Yeni ad');
  assert.deepStrictEqual(kayit.ad, [['otA', 'Yeni ad']]);
  assert.deepStrictEqual(kayit.bildir.at(-1), ['bitti', { sonuc: null }]);
  await kk.yurut({ id: 'm1', tur: 'model', model: 'sonnet' }, d);
  assert.strictEqual(d.sohbetler.get('s1').o.model, 'sonnet');
  assert.strictEqual(d.sohbetler.get('s2').o.model, null);
  assert.deepStrictEqual(kayit.bildir.at(-1)[1].sonucKod, { k: 'neden.model_gonderildi', d: { n: 1, model: 'sonnet' } });
  await kk.yurut({ id: 'c1', tur: 'sikistir', oturum: 'otA', istem: '/compact kısa' }, d);
  assert.deepStrictEqual(kayit.gonderilen.at(-1), ['otA', '/compact kısa']);
  assert.strictEqual(kayit.bildir.at(-1)[0], 'bitti');
});

test('izleyici: komutu sahiplenir, yürütür ve siler', async () => {
  const dizin = geciciDizin();
  const benim = kuyruk.yaz(dizin, { id: 'i1', tur: 'yeni', istem: 'a' });
  const yurutulen = [];
  const iz = kk.izleyici({
    dizin, kuyruk, durum: () => ({ acikAnahtar: () => null }),
    yurut: async k => { yurutulen.push(k.id); }, izle: () => null, aralik: () => null,
  });
  await iz.tara();
  iz.durdur();
  assert.deepStrictEqual(yurutulen, ['i1']);
  assert.ok(!fs.existsSync(benim) && !fs.existsSync(benim.replace('.json', '.alindi')));
});

test('izleyici: iki örnek aynı anda tarasa da komut bir kez yürütülür', async () => {
  const dizin = geciciDizin();
  kuyruk.yaz(dizin, { id: 'r1', tur: 'yeni', istem: 'a' });
  let n = 0;
  const yap = () => kk.izleyici({ dizin, kuyruk, durum: () => ({ acikAnahtar: () => null }),
    yurut: async () => { n++; }, izle: () => null, aralik: () => null });
  const a = yap(), b = yap();
  await Promise.all([a.tara(), b.tara()]);
  a.durdur(); b.durdur();
  assert.strictEqual(n, 1);
});
