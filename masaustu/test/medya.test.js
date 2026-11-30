const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('url');
const medya = require('../ana/medya');
const motor = require('../ana/motor');

const ORTAK = path.join(__dirname, '..', '..', 'sunucu', 'public');
registerHooks({ resolve: (s, b, sonraki) => (s.startsWith('/ortak/') ? { url: pathToFileURL(path.join(ORTAK, s.slice(7))).href, shortCircuit: true } : sonraki(s, b)) });
const medyaKarti = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'medya-karti.js')).href);

const geciciler = [];
test.after(() => geciciler.forEach(d => fs.rmSync(d, { recursive: true, force: true })));

// Geçici ağaç: izinli kök ve onun dışında bir klasör (gerçek yollarla; Mac'te /var → /private/var).
function agac() {
  const t = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'medya-')));
  geciciler.push(t);
  const kok = path.join(t, 'ev'), dis = path.join(t, 'dis');
  const yaz = (y, i = 'x') => { fs.mkdirSync(path.dirname(y), { recursive: true }); fs.writeFileSync(y, i); };
  yaz(path.join(kok, 'ses', '10-son.m4a')); yaz(path.join(kok, 'ses', '2-orta.wav')); yaz(path.join(kok, 'ses', '1-ilk.mp3'));
  yaz(path.join(kok, 'ses', 'not.txt')); yaz(path.join(kok, 'ses', '.gizli.mp3')); yaz(path.join(kok, 'ses', 'alt', 'derin.mp3'));
  yaz(path.join(kok, 'resim.png')); yaz(path.join(kok, 'gizli.txt'), 'sir');
  yaz(path.join(dis, 'disari.png')); yaz(path.join(dis, 'anahtar'));
  fs.symlinkSync(path.join(dis, 'disari.png'), path.join(kok, 'bag.png'));
  fs.symlinkSync(path.join(kok, 'gizli.txt'), path.join(kok, 'sahte.png'));
  fs.symlinkSync(dis, path.join(kok, 'dis-klasor'));
  return { t, kok, dis, o: { ev: kok, kokler: [kok] } };
}

test('adaylar: mutlak, ~/, tırnaklı (boşluklu), sondaki noktalama, Windows yolu', () => {
  const l = medya.adaylar('Şuna bak: ~/a/b.m4a, sonra "/tmp/x y/z.png" ve `C:\\Users\\a\\c.mp4`. Klasör: /tmp/b3/ses/.', '/Users/k');
  assert.ok(l.includes(path.join('/Users/k', 'a/b.m4a'))); // "~" ev dizinine path.join ile açılır (Windows'ta ters bölü)
  assert.ok(l.includes('/tmp/x y/z.png'));
  assert.ok(l.includes('C:\\Users\\a\\c.mp4'));
  assert.ok(l.includes('/tmp/b3/ses/'));
  assert.ok(!l.some(y => y.endsWith(',') || y.endsWith('.')));
  assert.deepEqual(medya.adaylar('https://ornek.com/a.png //yorum'), []);
  assert.ok(medya.adaylar('**/tmp/a.png** bitti').includes('/tmp/a.png'));
});

test('medyaBul: klasör yolu varsayılan olarak genişletilmez (yalnız açık dosya yolları kart olur)', () => {
  const { kok, o } = agac();
  assert.deepEqual(medya.medyaBul(`Devir notu: ~/ses ve ${kok}/ses/ klasörlerinde kayıtlar var.`, o), []);
  const l = medya.medyaBul(`Adaylar ${kok}/ses/ klasöründe. Ayrıca ~/resim.png ve ${kok}/ses/1-ilk.mp3`, o);
  assert.deepEqual(l.map(b => b.ad), ['resim.png', '1-ilk.mp3']);
});

test('medyaBul: klasorGenislet açık seçeneğiyle dosyalar ve klasörün ilk düzeyi; sıralı, gizlisiz, medya dışı yok, tekrarsız', () => {
  const { kok, o } = agac();
  const l = medya.medyaBul(`Adaylar ${kok}/ses/ klasöründe. Ayrıca ~/resim.png ve yine ${kok}/ses/1-ilk.mp3`, { ...o, klasorGenislet: true });
  assert.deepEqual(l.map(b => b.ad), ['1-ilk.mp3', '2-orta.wav', '10-son.m4a', 'resim.png']);
  assert.deepEqual(l.map(b => b.tur), ['ses', 'ses', 'ses', 'gorsel']);
  assert.equal(l[3].yol, path.join(kok, 'resim.png'));
  assert.ok(l.every(b => b.boyut === 1 && !('gercek' in b)));
});

test('medyaBul: bulunamayan dosya, medya dışı uzantı ve ".." atlanır', () => {
  const { kok, o } = agac();
  assert.deepEqual(medya.medyaBul(`${kok}/yok.png ${kok}/gizli.txt ${kok}/ses/../resim.png`, o), []);
});

test('güvenlik: sembolik bağla kök dışına çıkılamaz; medya adlı bağ medya olmayana gidemez', () => {
  const { kok, dis, o } = agac();
  assert.deepEqual(medya.medyaBul(`${kok}/bag.png ${kok}/sahte.png ${kok}/dis-klasor/ ${dis}/disari.png`, { ...o, klasorGenislet: true }), []);
  assert.equal(medya.izinliGercek(`${kok}/bag.png`, o), null);
  assert.equal(medya.izinliGercek(`${kok}/resim.png`, o), path.join(kok, 'resim.png'));
  assert.equal(medya.izinliGercek(`${kok}/ses/../resim.png`, o), null);
  assert.equal(medya.izinliGercek(`${kok}/a\0.png`, o), null);
});

test('güvenlik: kök klasörün kendisi listelenmez (ev dizini "~/" geçince her şey gelmez)', () => {
  const { kok, o } = agac();
  assert.deepEqual(medya.medyaBul(`Ev dizini ~/ ve ${kok}`, { ...o, klasorGenislet: true }), []);
});

// path.resolve platforma bağlı olduğundan beklentiler de aynı biçimde çözülür (Windows'ta "/Users/k" → "C:\Users\k").
test('kokler: ev, /tmp, /private/tmp, /Volumes (gerçek yollarıyla, yinelenmeden); Windows yalnız ev ve geçici', () => {
  const r = y => path.resolve(y);
  const gercek = y => (y === r('/tmp') ? r('/private/tmp') : y);
  const l = medya.kokler({ ev: '/Users/k', realpathFn: gercek, platform: 'darwin' });
  assert.ok(['/Users/k', '/private/tmp', '/Volumes'].every(k => l.includes(r(k))));
  assert.equal(l.filter(k => k === r('/private/tmp')).length, 1);
  const w = medya.kokler({ ev: '/Users/k', realpathFn: gercek, platform: 'win32' });
  assert.ok(w.includes(r('/Users/k')) && w.includes(gercek(r(os.tmpdir()))));
  assert.ok(!w.includes(r('/Volumes')) && !w.includes(r('/private/tmp')));
});

test('Windows: C:\\ yolu aday olur, ev ve geçici klasör kökleri kabul edilir', { skip: process.platform !== 'win32' }, () => {
  const { kok } = agac(); // os.tmpdir() altında: C:\...\medya-xxx\ev
  const yol = path.join(kok, 'resim.png');
  assert.ok(/^[A-Za-z]:\\/.test(yol));
  assert.deepEqual(medya.adaylar(`bak \`${yol}\` ve ${yol}.`), [yol]);
  const b = medya.medyaBul(`bak ${yol}`, { ev: os.homedir() }); // varsayılan kökler: ev + geçici
  assert.equal(b.length, 1);
  assert.equal(b[0].tur, 'gorsel');
  assert.ok(medya.kokler().length >= 1 && medya.kokler().some(k => k.toLowerCase() === fs.realpathSync(os.tmpdir()).toLowerCase()));
});

test('sunulabilir: gerçek yol izinli uzantıda değilse null', () => {
  const { kok } = agac();
  assert.equal(medya.sunulabilir(`${kok}/resim.png`, ['png']), path.join(kok, 'resim.png'));
  assert.equal(medya.sunulabilir(`${kok}/sahte.png`, ['png']), null);
  assert.equal(medya.sunulabilir(`${kok}/yok.png`, ['png']), null);
});

test('araç sonucunun metni: dize ya da metin parçaları; motor arac-sonuc olayına koyar', () => {
  assert.equal(medya.sonucMetni('a /tmp/x.png'), 'a /tmp/x.png');
  assert.equal(medya.sonucMetni([{ type: 'text', text: 'a' }, { type: 'image' }, { type: 'text', text: 'b' }]), 'a\nb');
  assert.equal(medya.sonucMetni(null), '');
  assert.equal(medya.sonucMetni('x'.repeat(30000)).length, 20000);
  assert.deepEqual(motor.cevir({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: '/tmp/a.png' }] } }),
    [{ tur: 'arac-sonuc', id: 't1', hata: false, metin: '/tmp/a.png' }]);
});

test('medyaKartlari: mesaj başına en çok 6 kart görünür; fazlası "+N dosya daha" olarak katlanır ve tıklanınca açılır', async () => {
  globalThis.window ??= { kopru: { platform: 'darwin' } };
  const { AZAMI_KART, medyaKartlari, dahaGoster } = await medyaKarti();
  assert.equal(AZAMI_KART, 6);
  const oge = (i, tur = 'video') => ({ yol: `/tmp/v${i}.mp4`, ad: `v${i}.mp4`, boyut: 1024, tur, etiket: 'MP4' });

  const altiHtml = medyaKartlari([1, 2, 3, 4, 5, 6].map(i => oge(i)));
  assert.ok(!altiHtml.includes('data-mk-daha'), '6 kartta katlama düğmesi yok');
  assert.equal((altiHtml.match(/class="mk-video"[^>]*hidden/g) || []).length, 0);

  const dokuzHtml = medyaKartlari([1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => oge(i)));
  assert.match(dokuzHtml, /data-mk-daha[^>]*>\+3 dosya daha</);
  assert.equal((dokuzHtml.match(/<div class="mk-video"[^>]*hidden>/g) || []).length, 3);
  assert.equal((dokuzHtml.match(/<video data-src=/g) || []).length, 3);
  assert.equal((dokuzHtml.match(/<video src=/g) || []).length, 6);

  // Tıklanınca gizli kartlar açılır, data-src → src taşınır ve düğme kalkar.
  const gizliler = [{ hidden: true }, { hidden: true }, { hidden: true }];
  const medyalar = [{ dataset: { src: 'medya://dosya/v7.mp4' } }, { dataset: { src: 'medya://dosya/v8.mp4' } }, { dataset: { src: 'medya://dosya/v9.mp4' } }];
  let dugmeSilindi = false;
  const kart = { querySelectorAll: s => (s === '[hidden]' ? gizliler : s === '[data-src]' ? medyalar : []) };
  dahaGoster(kart, { remove() { dugmeSilindi = true; } });
  assert.ok(gizliler.every(n => n.hidden === false));
  assert.ok(medyalar.every(m => m.src?.startsWith('medya://') && !('src' in m.dataset)));
  assert.equal(dugmeSilindi, true);
});

