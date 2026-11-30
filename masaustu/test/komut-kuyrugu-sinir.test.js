const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const kk = require('../ana/komut-kuyrugu');
const kuyruk = require('../../yerel/masaustu-kuyruk');
const { trMetin } = require('../../yerel/dil');

const geciciDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kk-sinir-'));

function sahteUygulama({ etkin = 'yerel', acik = {}, benimOturumlar = [] } = {}) {
  const sohbetler = new Map();
  const kayit = { acilan: [], gonderilen: [], arayuz: [], bildirim: [], bildir: [], ad: [] };
  const oturumYap = (kimlik, cwd) => {
    const o = new EventEmitter();
    Object.assign(o, { kimlik, cwd, model: null, gonder: m => kayit.gonderilen.push([o.kimlik, m]), degistir: x => { o.model = x.model; return true; } });
    return o;
  };
  for (const [anahtar, oturum] of Object.entries(acik)) sohbetler.set(anahtar, { o: oturumYap(oturum, '/ev/proje'), baslik: 'Eski', kullanici: etkin });
  let sayac = 0;
  const d = {
    etkin, sohbetler, trMetin,
    ayar: () => ({ model: 'opus', efor: 'high' }),
    acikAnahtar: oturum => { for (const [a, s] of sohbetler) if (s.o.kimlik === oturum) return a; return null; },
    oturumBenimMi: oturum => benimOturumlar.includes(oturum),
    benimMi: s => s.kullanici === etkin,
    sohbetAc: o => { const anahtar = `y${++sayac}`; kayit.acilan.push(o); sohbetler.set(anahtar, { o: oturumYap(o.oturum, o.cwd), baslik: 'Yeni sohbet', kullanici: etkin }); return { anahtar }; },
    sohbet: a => sohbetler.get(a),
    calisanBildir: () => {},
    arayuz: o => kayit.arayuz.push(o),
    bildirim: (b, g) => kayit.bildirim.push([b, g]),
    adYaz: (oturum, ad) => { kayit.ad.push([oturum, ad]); return true; },
    bildir: (durum, ek) => { kayit.bildir.push([durum, ek]); return Promise.resolve(); },
  };
  return { d, kayit };
}

const durum = () => ({ etkin: 'yerel', acikAnahtar: () => null, oturumBenimMi: () => false });

test('alabilirMi: boş komut, tanınmayan tür ve oturum alanının sınırları', () => {
  const d = { etkin: 'yerel', acikAnahtar: () => null, oturumBenimMi: () => true };
  for (const k of [null, undefined, 0, '', {}, { tur: 'bilinmeyen' }, { tur: 'ad' }, { tur: 'ad', oturum: '' }, { tur: 'ad', oturum: 0 }]) {
    assert.equal(kk.alabilirMi(k, d, kuyruk), false);
  }
  assert.equal(kk.alabilirMi({ tur: 'yeni', kullanici: '' }, d, kuyruk), true);
  assert.equal(kk.alabilirMi({ tur: 'yeni', kullanici: 0 }, d, kuyruk), true);
  assert.equal(kk.alabilirMi({ tur: 'model' }, d, kuyruk), true);
  assert.equal(kk.alabilirMi({ tur: 'surdur', oturum: 'otB', acik: 'evet' }, d, kuyruk), false);
  assert.equal(kk.alabilirMi({ tur: 'surdur', oturum: 'otB', acik: 0 }, d, kuyruk), true);
  assert.equal(kk.alabilirMi({ tur: 'sikistir', oturum: 'otB' }, d, kuyruk), false);
  assert.equal(kk.alabilirMi({ tur: 'sikistir', oturum: 'otC' }, { ...d, acikAnahtar: o => (o === 'otC' ? 's1' : null) }, kuyruk), true);
});

test('yurut yeni: istem yoksa başlık korunur, uzun istem 60 karaktere kırpılır', async () => {
  const bos = sahteUygulama();
  await kk.yurut({ id: 'k0', tur: 'yeni' }, bos.d);
  assert.deepEqual(bos.kayit.gonderilen, [[null, undefined]]);
  assert.equal(bos.d.sohbetler.get('y1').baslik, 'Yeni sohbet');
  assert.equal(bos.kayit.arayuz[0].baslik, 'Yeni sohbet');
  assert.equal(bos.kayit.bildirim[0][1], ': ');

  const uzun = sahteUygulama();
  await kk.yurut({ id: 'k1', tur: 'yeni', istem: `  ${'a'.repeat(61)}\n${'b'.repeat(80)}  ` }, uzun.d);
  assert.equal(uzun.d.sohbetler.get('y1').baslik, 'a'.repeat(60));
  assert.equal(uzun.kayit.bildirim[0][1].length, 2 + 120);
});

test('yurut yeni: açık oturumun özel başlığı istemle ezilmez', async () => {
  const { d } = sahteUygulama({ acik: { s1: 'otA' } });
  d.sohbetler.get('s1').baslik = 'Özel başlık';
  await kk.yurut({ id: 'k2', tur: 'yeni', oturum: 'otA', istem: 'yeni istem' }, d);
  assert.equal(d.sohbetler.get('s1').baslik, 'Özel başlık');
});

test.todo('yurut yeni: yalnız boşluktan oluşan istem sohbet başlığını boşaltmamalı (şu an "" yazıyor)');

test('yurut ad: boş ad başlığı korur; oturum yokken adYaz sonucu durumu belirler', async () => {
  const acik = sahteUygulama({ acik: { s1: 'otA' } });
  await kk.yurut({ id: 'a0', tur: 'ad', oturum: 'otA', ad: '' }, acik.d);
  assert.equal(acik.d.sohbetler.get('s1').baslik, 'Eski');
  assert.deepEqual(acik.kayit.ad, [['otA', '']]);
  assert.deepEqual(acik.kayit.bildir.at(-1), ['bitti', { sonuc: null }]);

  const yazan = sahteUygulama();
  yazan.d.adYaz = () => true;
  await kk.yurut({ id: 'a1', tur: 'ad', oturum: 'otB', ad: 'X' }, yazan.d);
  assert.deepEqual(yazan.kayit.bildir.at(-1), ['bitti', { sonuc: null }]);

  const bulamayan = sahteUygulama();
  bulamayan.d.adYaz = () => false;
  await kk.yurut({ id: 'a2', tur: 'ad', oturum: 'otB', ad: 'X' }, bulamayan.d);
  assert.equal(bulamayan.kayit.bildir.at(-1)[0], 'hata');
  assert.equal(bulamayan.kayit.bildir.at(-1)[1].sonucKod.k, 'neden.oturum_kaydi_yok');

  const oturumsuz = sahteUygulama();
  await kk.yurut({ id: 'a3', tur: 'ad', ad: 'X' }, oturumsuz.d);
  assert.deepEqual(oturumsuz.kayit.ad, []);
  assert.equal(oturumsuz.kayit.bildir.at(-1)[0], 'hata');
});

test('yurut model: sahip olunan oturum yoksa değişiklik ve calisanBildir olmaz', async () => {
  const { d, kayit } = sahteUygulama({ acik: { s1: 'otA', s2: 'otB' } });
  d.sohbetler.get('s1').kullanici = 'sema';
  d.sohbetler.get('s2').kullanici = 'sema';
  let bildirildi = 0;
  d.calisanBildir = () => { bildirildi += 1; };
  await kk.yurut({ id: 'm0', tur: 'model', model: 'sonnet' }, d);
  assert.equal(bildirildi, 0);
  assert.equal(d.sohbetler.get('s1').o.model, null);
  assert.deepEqual(kayit.bildir.at(-1)[1].sonucKod, { k: 'neden.model_gonderildi', d: { n: 0, model: 'sonnet' } });
});

test('yurut sikistir: eksik ve boş istem /compact olur', async () => {
  const eksik = sahteUygulama({ acik: { s1: 'otA' } });
  await kk.yurut({ id: 'c0', tur: 'sikistir', oturum: 'otA' }, eksik.d);
  assert.deepEqual(eksik.kayit.gonderilen.at(-1), ['otA', '/compact']);
  assert.deepEqual(eksik.kayit.arayuz.at(-1), { tur: 'sikistir', anahtar: 's1', istem: '/compact' });

  const bos = sahteUygulama({ acik: { s1: 'otA' } });
  await kk.yurut({ id: 'c1', tur: 'sikistir', oturum: 'otA', istem: '' }, bos.d);
  assert.deepEqual(bos.kayit.gonderilen.at(-1), ['otA', '/compact']);
});

test('yurut yeni: kimlik hazırsa hemen bildirilir, değilse olayda oturum gelince dinleme biter', async () => {
  const hazir = sahteUygulama();
  hazir.d.sohbetAc = o => {
    const ot = new EventEmitter();
    Object.assign(ot, { kimlik: 'hazir', cwd: o.cwd, gonder() {}, degistir() {} });
    hazir.d.sohbetler.set('s1', { o: ot, baslik: 'Yeni sohbet', kullanici: 'yerel' });
    return { anahtar: 's1' };
  };
  await kk.yurut({ id: 'b0', tur: 'yeni', istem: 'a' }, hazir.d);
  assert.deepEqual(hazir.kayit.bildir.at(-1), ['calisiyor', { oturum: 'hazir' }]);
  assert.equal(hazir.d.sohbetler.get('s1').o.listenerCount('olay'), 0);

  const gec = sahteUygulama();
  await kk.yurut({ id: 'b2', tur: 'yeni', istem: 'a' }, gec.d);
  const o = gec.d.sohbetler.get('y1').o;
  assert.equal(o.listenerCount('olay'), 1);
  o.emit('olay', { tur: 'baska' });
  o.emit('olay', { tur: 'basladi' });
  o.emit('olay', { tur: 'basladi', oturum: '' });
  assert.equal(o.listenerCount('olay'), 1);
  assert.equal(gec.kayit.bildir.filter(b => b[0] === 'calisiyor' && b[1].oturum).length, 0);
  o.emit('olay', { tur: 'basladi', oturum: 'sonunda' });
  assert.equal(o.listenerCount('olay'), 0);
  assert.deepEqual(gec.kayit.bildir.at(-1), ['calisiyor', { oturum: 'sonunda' }]);
  o.emit('olay', { tur: 'basladi', oturum: 'tekrar' });
  assert.equal(gec.kayit.bildir.at(-1)[1].oturum, 'sonunda');
});

test('yurut: sohbet açılamazsa hata yukarı fırlar; tanınmayan tür undefined döner', async () => {
  const { d } = sahteUygulama();
  d.sohbetAc = () => { throw new Error('pencere yok'); };
  await assert.rejects(kk.yurut({ id: 'e0', tur: 'yeni', istem: 'a' }, d), /pencere yok/);
  assert.equal(await kk.yurut({ id: 'e1', tur: 'bilinmeyen' }, sahteUygulama().d), undefined);
});

test('izleyici: bozuk ve tanınmayan komut dosyaları bırakılır, geçerli olan işlenir', async () => {
  const dizin = geciciDizin();
  const yurutulen = [];
  const iz = kk.izleyici({ dizin, kuyruk, durum, yurut: async k => { yurutulen.push(k.id); }, izle: () => null, aralik: () => null });
  fs.mkdirSync(kuyruk.klasor(dizin), { recursive: true });
  fs.writeFileSync(path.join(kuyruk.klasor(dizin), 'bozuk.json'), '{bozuk');
  fs.writeFileSync(path.join(kuyruk.klasor(dizin), 'gecersiz.json'), JSON.stringify({ id: 'g1', tur: 'yok' }));
  const gecerli = kuyruk.yaz(dizin, { id: 'g2', tur: 'yeni', istem: 'a' });
  await iz.tara();
  iz.durdur();
  assert.deepEqual(yurutulen, ['g2']);
  assert.ok(!fs.existsSync(gecerli));
  assert.ok(fs.existsSync(path.join(kuyruk.klasor(dizin), 'bozuk.json')));
  assert.ok(fs.existsSync(path.join(kuyruk.klasor(dizin), 'gecersiz.json')));
});

test('izleyici: yürütme hatası günlüğe düşer, dosya silinir ve sonraki komut işlenir', async () => {
  const dizin = geciciDizin();
  const gunluk = [], yurutulen = [];
  const iz = kk.izleyici({
    dizin, kuyruk, durum, gunluk: (...p) => gunluk.push(p), izle: () => null, aralik: () => null,
    yurut: async k => { yurutulen.push(k.id); if (k.id === 'h1') throw new Error('patladı'); },
  });
  kuyruk.yaz(dizin, { id: 'h1', tur: 'yeni', istem: 'a' });
  kuyruk.yaz(dizin, { id: 'h2', tur: 'yeni', istem: 'b' });
  await iz.tara();
  iz.durdur();
  assert.deepEqual(yurutulen, ['h1', 'h2']);
  assert.deepEqual(gunluk, [['yurut-hata', 'h1', 'patladı']]);
  assert.deepEqual(kuyruk.bekleyenler(dizin), []);
});

test('izleyici: sahiplenemeyen komut yürütülmez ve dosyası korunur', async () => {
  const dizin = geciciDizin();
  let n = 0;
  const sahte = {
    klasor: () => dizin, bekleyenler: () => ['a.json'], oku: () => ({ id: 'a', tur: 'yeni' }),
    sahiplen: () => null, bayatTemizle: () => {}, kullaniciUygun: () => true,
  };
  const iz = kk.izleyici({ dizin, kuyruk: sahte, durum, yurut: async () => { n += 1; }, izle: () => null, aralik: () => null });
  fs.writeFileSync(path.join(dizin, 'a.json'), '{}');
  await iz.tara();
  iz.durdur();
  assert.equal(n, 0);
  assert.ok(fs.existsSync(path.join(dizin, 'a.json')));
});

test('izleyici: çalışırken gelen tarama bayrak bırakır, yeni komut aynı turda işlenir', async () => {
  const dizin = geciciDizin();
  kuyruk.yaz(dizin, { id: 't1', tur: 'yeni', istem: 'a' });
  const yurutulen = [];
  let iz;
  iz = kk.izleyici({
    dizin, kuyruk, durum, izle: () => null, aralik: () => null,
    yurut: async k => {
      yurutulen.push(k.id);
      if (k.id === 't1') { kuyruk.yaz(dizin, { id: 't2', tur: 'yeni', istem: 'b' }); await iz.tara(); }
    },
  });
  await iz.tara();
  iz.durdur();
  assert.deepEqual(yurutulen, ['t1', 't2']);
});

test('izleyici: durdur sonrası tarama dosya bırakır, kapalı izleyici yeni iş almaz', async () => {
  const dizin = geciciDizin();
  const iz = kk.izleyici({ dizin, kuyruk, durum, yurut: async () => {}, izle: () => null, aralik: () => null });
  iz.durdur();
  iz.durdur();
  const dosya = kuyruk.yaz(dizin, { id: 'd1', tur: 'yeni', istem: 'a' });
  assert.equal(await iz.tara(), undefined);
  assert.ok(fs.existsSync(dosya));
});

test('izleyici: izleme hatası ve izle/setInterval dönüşünün boş olması çökertmez', async () => {
  const hatali = new EventEmitter();
  let kapandi = 0;
  hatali.close = () => { kapandi += 1; };
  const gorulen = [];
  const iz = kk.izleyici({
    dizin: geciciDizin(), kuyruk, durum, yurut: async () => {}, aralik: () => null,
    izle: (d, geri) => { gorulen.push([d, typeof geri]); return hatali; },
  });
  assert.equal(hatali.listenerCount('error'), 1);
  hatali.emit('error', new Error('izleme koptu'));
  iz.durdur();
  assert.equal(kapandi, 1);

  assert.doesNotThrow(() => {
    const s = kk.izleyici({ dizin: geciciDizin(), kuyruk, durum, yurut: async () => {}, izle: () => { throw new Error('yok'); }, aralik: () => null });
    s.durdur();
  });
  assert.doesNotThrow(() => {
    const s = kk.izleyici({ dizin: geciciDizin(), kuyruk, durum, yurut: async () => {}, izle: () => undefined, aralik: () => undefined });
    s.durdur();
  });
});

test('izleyici: yoklama aralığı YOKLAMA_MS (15 sn) ve zamanlayıcı unref edilir', () => {
  const zaman = setInterval(() => {}, 1e9);
  const asilUnref = zaman.unref.bind(zaman);
  let unrefed = false;
  zaman.unref = () => { unrefed = true; return asilUnref(); };
  let ms = null;
  const iz = kk.izleyici({ dizin: geciciDizin(), kuyruk, durum, yurut: async () => {}, izle: () => null, aralik: (fn, m) => { ms = m; return zaman; } });
  assert.equal(kk.YOKLAMA_MS, 15000);
  assert.equal(ms, kk.YOKLAMA_MS);
  assert.equal(unrefed, true);
  iz.durdur();
});

test('izleyici: açılışta eski .alindi ve .tmp dosyaları temizlenir, yenisi kalır', async () => {
  const dizin = geciciDizin();
  const klasor = kuyruk.klasor(dizin);
  fs.mkdirSync(klasor, { recursive: true });
  const eski = ['eski.alindi', '.eski.1.tmp'].map(f => path.join(klasor, f));
  const yeni = path.join(klasor, 'yeni.alindi');
  for (const f of eski) fs.writeFileSync(f, 'x');
  fs.writeFileSync(yeni, 'x');
  const gecmis = (Date.now() - 20 * 60000) / 1000;
  for (const f of eski) fs.utimesSync(f, gecmis, gecmis);
  const iz = kk.izleyici({ dizin, kuyruk, durum, yurut: async () => {}, izle: () => null, aralik: () => null });
  await iz.tara();
  iz.durdur();
  for (const f of eski) assert.equal(fs.existsSync(f), false);
  assert.equal(fs.existsSync(yeni), true);
});

function sahteKur({ ayar = {}, adYazHatasi = false, acik = {}, benim = [] } = {}) {
  const depo = geciciDizin();
  const dizin = geciciDizin();
  const yaz = (rel, icerik) => {
    const p = path.join(depo, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, icerik);
  };
  yaz('yerel/masaustu-kuyruk.js', `module.exports = require(${JSON.stringify(path.resolve(__dirname, '../../yerel/masaustu-kuyruk.js'))});`);
  yaz('yerel/dil.js', "module.exports = { trMetin: (k, d) => 'T:' + k };");
  yaz('yerel/izleyici.js', `module.exports = { adYaz: () => { ${adYazHatasi ? "throw new Error('kayıt yok')" : 'return true'}; } };`);
  yaz('mcp/istemci.js', `
    module.exports = { Istemci: class {
      constructor(ayar, d) { this.ayar = ayar; this.d = d; }
      json(m, p, g) {
        (global.__kkIstekler ||= []).push([m, p, g]);
        return global.__kkAgHatasi ? Promise.reject(new Error('ağ')) : Promise.resolve({ ok: true });
      }
    } };
  `);
  global.__kkIstekler = [];
  global.__kkAgHatasi = false;
  const kayit = { gonderilen: [], acilan: [] };
  const { d } = sahteUygulama({ acik, benimOturumlar: benim });
  d.sohbetAc = o => { kayit.acilan.push(o); const anahtar = `y${kayit.acilan.length}`; d.sohbetler.set(anahtar, { o: Object.assign(new EventEmitter(), { kimlik: null, cwd: o.cwd, gonder: m => kayit.gonderilen.push(m), degistir: () => true }), baslik: 'Yeni sohbet', kullanici: 'yerel' }); return { anahtar }; };
  const o = {
    veri: { DEPO: depo, AYAR_DIZINI: dizin, ayarOku: () => ayar },
    etkin: () => 'yerel', ayar: d.ayar, acikAnahtar: d.acikAnahtar, oturumBenimMi: d.oturumBenimMi,
    sohbetler: d.sohbetler, sohbetAc: d.sohbetAc, sohbet: d.sohbet, benimMi: d.benimMi,
    calisanBildir: () => {}, arayuz: () => {}, bildirim: () => {},
  };
  const iz = kk.kur(o);
  return { iz, dizin, o, kayit };
}

test('kur: sunucu eksikse komut yürür, ağ çağrısı yapılmaz', async () => {
  const s = sahteKur({ ayar: {} });
  kuyruk.yaz(s.dizin, { id: 's1', tur: 'yeni', istem: 'a' });
  await s.iz.tara();
  s.iz.durdur();
  assert.deepEqual(s.kayit.gonderilen, ['a']);
  assert.deepEqual(global.__kkIstekler, []);
});

test('kur: bildirim kimliği, cihazı, durumu ve kullanıcıyı taşır; ağ hatası yutulur', async () => {
  const s = sahteKur({ ayar: { sunucu: 'https://s', anahtar: 'k', cihaz: 'Mac' }, benim: ['otX'] });
  global.__kkAgHatasi = true;
  kuyruk.yaz(s.dizin, { id: 's2', tur: 'ad', oturum: 'otX', ad: 'Başlık', kullanici: 'yerel' });
  await s.iz.tara();
  s.iz.durdur();
  assert.equal(global.__kkIstekler.length, 1);
  const [m, p, g] = global.__kkIstekler[0];
  assert.equal(m, 'POST');
  assert.equal(p, '/komut/s2');
  assert.deepEqual(g, { cihaz: 'Mac', durum: 'bitti', sonuc: null, kullanici: 'yerel' });
});

test('kur: yürütme hatası hata durumu olarak bildirilir ve yeniden fırlatılır', async () => {
  const s = sahteKur({ ayar: { sunucu: 'https://s', anahtar: 'k', cihaz: 'Mac' } });
  s.o.sohbetAc = () => { throw new Error('pencere yok'); };
  kuyruk.yaz(s.dizin, { id: 's3', tur: 'yeni', istem: 'a' });
  await s.iz.tara();
  s.iz.durdur();
  assert.equal(global.__kkIstekler.length, 1);
  assert.equal(global.__kkIstekler[0][2].durum, 'hata');
  assert.equal(global.__kkIstekler[0][2].sonuc, 'pencere yok');
  assert.deepEqual(kuyruk.bekleyenler(s.dizin), []);
});

test('kur: adYaz fırlatırsa yutulur ve oturum kaydı yok hatası bildirilir', async () => {
  const s = sahteKur({ ayar: { sunucu: 'https://s', anahtar: 'k', cihaz: 'Mac' }, adYazHatasi: true, benim: ['otY'] });
  kuyruk.yaz(s.dizin, { id: 's4', tur: 'ad', oturum: 'otY', ad: 'X' });
  await s.iz.tara();
  s.iz.durdur();
  assert.equal(global.__kkIstekler.length, 1);
  assert.equal(global.__kkIstekler[0][2].durum, 'hata');
  assert.equal(global.__kkIstekler[0][2].sonucKod.k, 'neden.oturum_kaydi_yok');
});
