const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const oturumlar = require('../ana/oturumlar');
const veri = require('../ana/veri');

function dokum(dizin, proje, id, satirlar, zaman) {
  const d = path.join(dizin, proje);
  fs.mkdirSync(d, { recursive: true });
  const f = path.join(d, `${id}.jsonl`);
  fs.writeFileSync(f, satirlar.map(s => JSON.stringify(s)).join('\n') + '\n');
  if (zaman) fs.utimesSync(f, zaman / 1000, zaman / 1000);
  return f;
}

test('listele: en yeni önce, başlık ilk kullanıcı mesajından, görevde "Başlık:" satırından', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'projeler-'));
  dokum(kok, 'C--a', 'eski', [{ type: 'user', cwd: 'C:\\a', message: { content: 'Eski iş\nayrıntı' } }], Date.now() - 60000);
  dokum(kok, 'C--b', 'yeni', [
    { type: 'queue-operation' },
    { type: 'user', cwd: 'C:\\b', message: { content: '[Cihaz Köprüsü] "Mac" cihazından görev #1\nBaşlık: Masaüstü uygulaması\n\nmetin' } },
    { type: 'assistant', message: { model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'Tamam' }] } },
  ]);
  dokum(kok, 'C--c', 'bos', [{ type: 'queue-operation' }]);
  const l = oturumlar.listele({ dizin: kok });
  assert.deepEqual(l.map(o => o.id), ['yeni', 'eski']);
  assert.equal(l[0].baslik, 'Masaüstü uygulaması');
  assert.equal(l[0].cwd, 'C:\\b');
  assert.equal(l[0].model, 'claude-haiku-5-5');
  assert.equal(l[1].baslik, 'Eski iş');
});

test('gecmis: döküm akış olaylarına çevrilir; geçersiz kimlik reddedilir', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'projeler-'));
  dokum(kok, 'p', 'o1', [
    { type: 'user', message: { content: 'Selam' } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name: 'Read', input: { file_path: 'a.js' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't' }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Okudum.' }] } },
    { type: 'attachment' },
  ]);
  const g = oturumlar.gecmis('o1', { dizin: kok });
  assert.deepEqual(g.olaylar.map(e => e.tur), ['ben', 'arac', 'arac-sonuc', 'metin']);
  assert.throws(() => oturumlar.gecmis('../x', { dizin: kok }), /geçersiz/);
  assert.throws(() => oturumlar.gecmis('yok', { dizin: kok }), /bulunamadı/);
});

test('kütüphane: "Ad (i/n)" parçaları tek satır, bütün parçalar sırayla', () => {
  const l = veri.kutuphaneAgaci([
    { id: 'p2', kategori: 'Proje', ad: 'Rehber (2/3)', boyut: 10 },
    { id: 'a', kategori: 'Kurallar', ad: 'Kısa rapor', boyut: 5 },
    { id: 'p1', kategori: 'Proje', ad: 'Rehber (1/3)', boyut: 10 },
    { id: 'p3', kategori: 'Proje', ad: 'Rehber (3/3)', boyut: 10 },
    { id: 'z', kategori: 'Proje', ad: 'Bağımsız (1/1)', boyut: 1 },
  ]);
  assert.deepEqual(l.map(k => [k.kategori, k.ad, k.parca]), [['Kurallar', 'Kısa rapor', 0], ['Proje', 'Bağımsız (1/1)', 0], ['Proje', 'Rehber', 3]]);
  const r = l.find(k => k.ad === 'Rehber');
  assert.deepEqual(r.idler, ['p1', 'p2', 'p3']);
  assert.equal(r.id, 'p1');
  assert.equal(r.boyut, 30);
});

test('kütüphane araması: bulunan parça belgenin tek satırına eşlenir, eski sunucunun bütün listesi yok sayılır', () => {
  const satirlar = veri.kutuphaneAgaci([
    { id: 'p1', kategori: 'Proje', ad: 'Rehber (1/2)', boyut: 10 },
    { id: 'p2', kategori: 'Proje', ad: 'Rehber (2/2)', boyut: 10 },
    { id: 'a', kategori: 'Hafıza', ad: 'ev/MEMORY', boyut: 5 },
  ]);
  const r = veri.kutuphaneEslestir(satirlar, [{ id: 'p2', eslesme: 'ikinci parçada' }, { id: 'a' }, { id: 'p1', eslesme: 'ilk' }, { id: 'yok' }]);
  assert.deepEqual(r.map(k => [k.ad, k.parca, k.eslesme]), [['Rehber', 2, 'ikinci parçada'], ['ev/MEMORY', 0, null]]);
  assert.deepEqual(veri.kutuphaneEslestir(satirlar, Array.from({ length: 60 }, (_, i) => ({ id: `x${i}` }))), []);
});

test("hesaplar: aynı hesabı kullanan yuvalar tek kartta (tek kota); Hesap 1 Mac'teki, bu makineninki işaretli", () => {
  const z = Date.now();
  const k = { Mac: { hesap: 'h1', zaman: z, bes: { yuzde: 3 } }, Win: { hesap: 'h1', zaman: z - 1000, bes: { yuzde: 9 } }, 'Mac-2': { hesap: 'h2', zaman: z, bes: { yuzde: 5 } } };
  const c = ['Mac', 'Win', 'Mac-2', 'Mac-GM', 'Eski'].map(ad => ({ ad, son: z }));
  const h = veri.hesaplar(k, c, 'Win');
  assert.deepEqual(h.liste.map(x => [x.ad, x.cihazlar.join(','), x.ben]), [['Hesap 1', 'Mac,Win', true], ['Hesap 2', 'Mac-2', false], ['Gemini', 'Mac-GM', false]]);
  assert.equal(h.liste[0].bes.yuzde, 3, 'en yeni ölçüm');
  assert.deepEqual(h.liste[0].acik, ['Mac', 'Win']);
  assert.deepEqual(h.bilgisiz, ['Eski']);
  // Sunucunun verdiği adlar kullanılır.
  assert.deepEqual(veri.hesaplar(k, c, 'Win', [{ id: 'h2', ad: 'İş', tur: 'claude', sira: 1 }]).liste.map(x => x.ad), ['İş', 'Hesap 2', 'Gemini']);
});

test('erisimIste: kopru.js erisim-iste çağrılır, gizli pencere ayarı geçirilmez', async () => {
  let cagri;
  const { EventEmitter } = require('events');
  const calistir = (komut, arg, sec) => { cagri = { komut, arg, sec }; const c = new EventEmitter(); setImmediate(() => c.emit('close', 0)); return c; };
  await veri.erisimIste('ekran', { kopruJs: '/k/yerel/kopru.js', calistir });
  assert.deepEqual(cagri.arg, ['/k/yerel/kopru.js', 'erisim-iste', '--hedef', 'Mac', '--ne', 'ekran']);
  assert.equal(cagri.sec.windowsHide, false);
  assert.equal(cagri.sec.detached, undefined);
  assert.equal(cagri.sec.env.ELECTRON_RUN_AS_NODE, '1');
  await assert.rejects(veri.erisimIste('dosya', { calistir }), /geçersiz/);
});

test('baglamOlc: usage toplamı (input + cache_read + cache_creation) ve compact_boundary sayımı', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'baglam-olc-'));
  const f = dokum(kok, 'p', 'o-olc', [
    { type: 'user', message: { content: 'Başla' } },
    { type: 'assistant', message: { usage: { input_tokens: 1000, cache_read_input_tokens: 5000, cache_creation_input_tokens: 200 } } },
    { type: 'system', subtype: 'compact_boundary' },
    { type: 'assistant', message: { usage: { input_tokens: 2000, cache_read_input_tokens: 10000, cache_creation_input_tokens: 0 } } },
  ]);
  const olcu = oturumlar.baglamOlc(f);
  assert.equal(olcu.token, 12000);
  assert.equal(olcu.sikistirma, 1);

  // Dosyaya ekleme yapıldığında artımlı okuma doğru çalışır
  fs.appendFileSync(f, JSON.stringify({ type: 'system', subtype: 'compact_boundary' }) + '\n');
  fs.appendFileSync(f, JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 3000, cache_read_input_tokens: 20000, cache_creation_input_tokens: 100 } } }) + '\n');
  const olcu2 = oturumlar.baglamOlc(f);
  assert.equal(olcu2.token, 23100);
  assert.equal(olcu2.sikistirma, 2);
});

test('gecmis: döküm tamamı readFileSync ile okunmaz, blok blok akıtılır (hafiflik m.8)', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'projeler-'));
  dokum(kok, 'p', 'akis', [
    { type: 'user', message: { content: 'Selam' } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Merhaba.' }] } },
  ]);
  const oku = fs.readFileSync;
  fs.readFileSync = () => { throw new Error('tam dosya okuması yasak'); };
  try {
    const g = oturumlar.gecmis('akis', { dizin: kok });
    assert.deepEqual(g.olaylar.map(e => e.tur), ['ben', 'metin']);
    assert.equal(g.baslik, 'Selam');
  } finally { fs.readFileSync = oku; }
});
