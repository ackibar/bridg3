const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { izle } = require('../ana/bildirim-izle.js');
const { durumOku } = require('../ana/bekci-durum.js');

const mantik = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'baglam-cipi-mantik.js')).href);
const b = (id, tur, ek = {}) => ({ id, tur, baslik: `B ${id}`, govde: `G ${id}`, okundu: false, olusma: 1, guncel: 1, ...ek });

function kur({ odakta = false, ayar = {} } = {}) {
  const s = { liste: [], gonder: [], bildir: [] };
  const iz = izle({ liste: async () => ({ bildirimler: s.liste }), odakta: () => odakta, ayar: () => ayar,
    gonder: (k, v) => s.gonder.push([k, v]), bildir: (bas, gov) => s.bildir.push([bas, gov]) });
  return { s, iz };
}

test('bildirim-izle: ilk tarama yalnız hafızaya alır, yeni uyarı bildirilir', async () => {
  const { s, iz } = kur();
  s.liste = [b('a', 'bekci')];
  assert.deepEqual(await iz.tara(), []);
  assert.equal(s.bildir.length, 0);
  s.liste = [b('b', 'uyari'), b('a', 'bekci')];
  assert.equal((await iz.tara()).length, 1);
  assert.deepEqual(s.bildir, [['B b', 'G b']]);
  assert.equal(s.gonder[0][0], 'bildirimler');
  assert.deepEqual(await iz.tara(), []); // aynı uyarı ikinci kez çıkmaz
});

test('bildirim-izle: onay/gorev/oturum, okunmuş ve yerel satırlar atlanır', async () => {
  const { s, iz } = kur();
  await iz.tara();
  s.liste = [b('1', 'onay'), b('2', 'gorev'), b('3', 'oturum'), b('4', 'hata', { okundu: true }), b('5', 'hata', { yerelSohbet: true }), b('6', 'disk')];
  const yeni = await iz.tara();
  assert.deepEqual(yeni.map(x => x.id), ['6']);
});

test('bildirim-izle: pencere odaktaysa sistem bildirimi yok, arayüz olayı var; ayar kapalıysa hiçbiri', async () => {
  const odakli = kur({ odakta: true });
  await odakli.iz.tara();
  odakli.s.liste = [b('x', 'bekci')];
  await odakli.iz.tara();
  assert.equal(odakli.s.bildir.length, 0);
  assert.equal(odakli.s.gonder.length, 1);
  const kapali = kur({ ayar: { bildirimSunucu: false } });
  await kapali.iz.tara();
  kapali.s.liste = [b('x', 'bekci')];
  await kapali.iz.tara();
  assert.equal(kapali.s.bildir.length + kapali.s.gonder.length, 0);
});

test('bildirim-izle: disk uyarısı güncellenip okunmamışsa yeniden bildirilir', async () => {
  const { s, iz } = kur();
  s.liste = [b('disk:Mac', 'disk', { guncel: 5 })];
  await iz.tara();
  s.liste = [b('disk:Mac', 'disk', { guncel: 9 })];
  assert.equal((await iz.tara()).length, 1);
});

test('bekci-durum: sayac.jsonl son satırı ve .soguk zamanı; yoksa null', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bekci-'));
  assert.equal(durumOku({ dizin: d }).sonUyari, null);
  fs.writeFileSync(path.join(d, 'sayac.jsonl'), `${JSON.stringify({ t: 1000, bekci: 'yazma', oturum: 'o1' })}\nbozuk\n${JSON.stringify({ t: 2000, bekci: 'gorsel', oturum: 'o2' })}\n`);
  assert.deepEqual(durumOku({ dizin: d }).sonUyari, { tur: 'gorsel', t: 2000, oturum: 'o2' });
  fs.writeFileSync(path.join(d, 'o3.soguk'), '123');
  const u = durumOku({ dizin: d }).sonUyari;
  assert.equal(u.tur, 'soguk');
  assert.equal(u.oturum, 'o3');
});

test('bekciDurumBilgi: bağlam + önbellek + son uyarı birleşir', async () => {
  const { bekciDurumBilgi } = await mantik();
  const t = (k, o) => (o ? `${k}:${JSON.stringify(o)}` : k);
  const r = bekciDurumBilgi([{ token: 1000, onbellek: 'bitti' }, { token: 120000, onbellek: 'sicak', kalanDk: 30 }],
    { sonUyari: { tur: 'yazma', t: 0 } }, { t, simdi: 12 * 60000 });
  assert.match(r.metin, /masaustu\.bekci\.baglam:\{"boyut":"120k"\}/);
  assert.match(r.metin, /onbellek_sicak/);
  assert.match(r.metin, /tur_yazma/);
  assert.match(r.metin, /once_dk/);
  assert.match(r.metin, /12/);
  assert.equal(bekciDurumBilgi([], null, { t }).bos, true);
  assert.match(bekciDurumBilgi([], { sonUyari: null }, { t }).metin, /son_yok/);
});
