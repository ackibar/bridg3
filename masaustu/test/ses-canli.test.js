const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const { sesCanli, araclar, temizle } = require('../ana/ses-canli');

const saf = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'ses-canli.js')).href);

test('ornekleyici: 48 kHz → 16 kHz, parçalar arası kayıpsız; wavYap 16 bit mono başlık', async () => {
  const { ornekleyici, wavYap } = await saf();
  const o = ornekleyici(48000);
  const a = o(new Float32Array(4800).fill(0.5)), b = o(new Float32Array(4801).fill(-0.5));
  assert.equal(a.length + b.length, 3200);
  assert.ok(Math.abs(a[0] - 0.5) < 1e-6 && Math.abs(b.at(-1) + 0.5) < 1e-6);
  const w = wavYap(new Float32Array([0, 1, -1]));
  const v = new DataView(w.buffer);
  assert.equal(Buffer.from(w.subarray(0, 4)).toString(), 'RIFF');
  assert.equal(v.getUint32(24, true), 16000);
  assert.equal(v.getUint16(22, true), 1);
  assert.deepEqual([v.getInt16(44, true), v.getInt16(46, true), v.getInt16(48, true)], [0, 32767, -32768]);
});

test('plan: sessizlik gönderilmez, duraklamada kesinleşir, 20 sn sınırında en sessiz yerden kesilir', async () => {
  const { plan, esikBul } = await saf();
  const S = 0.001, K = 0.2, d = (s, k) => [...Array(s).fill(S), ...Array(k).fill(K)];
  assert.equal(esikBul([S, S, S, K]), 0.01);
  assert.deepEqual(plan(Array(5).fill(S), 0.01), { tur: 'bekle' });
  assert.deepEqual(plan(Array(30).fill(S), 0.01), { tur: 'at', kare: 27 });
  assert.deepEqual(plan(d(15, 5), 0.01), { tur: 'at', kare: 12 }, 'baştaki uzun sessizlik atılır');
  assert.deepEqual(plan(d(2, 10), 0.01), { tur: 'ara' }, 'konuşma sürüyor');
  assert.deepEqual(plan([...d(0, 30), ...Array(5).fill(S)], 0.01), { tur: 'kesin', kare: 33 }, '0,5 sn duraklama');
  assert.deepEqual(plan([...d(0, 8), ...Array(5).fill(S)], 0.01), { tur: 'ara' }, 'kısa sözde 0,5 sn yetmez');
  assert.deepEqual(plan([...d(0, 8), ...Array(10).fill(S)], 0.01), { tur: 'kesin', kare: 11 }, 'kısa söz 1 sn susunca');
  assert.deepEqual(plan([...d(0, 20), ...Array(7).fill(S), ...Array(6).fill(K)], 0.01), { tur: 'kesin', kare: 23 }, 'araya düşmüş duraklama da kesinleşir');
  assert.deepEqual(plan([...d(0, 20), ...Array(3).fill(S), ...Array(6).fill(K)], 0.01), { tur: 'ara' }, 'kısa nefes bölmez');
  const uzun = Array(200).fill(K); uzun[185] = 0.05;
  assert.deepEqual(plan(uzun, 0.01), { tur: 'kesin', kare: 186 });
});

test('canliYaz: imleçte yerinde güncellenir, kullanıcı metni korunur, elle bozulursa sona eklenir', async () => {
  const { canliYaz, canliMetin } = await saf();
  let r = canliYaz('Bunu incele', { bas: 11, onceki: '' }, 'merhaba', 7);
  assert.equal(r.deger, 'Bunu incele merhaba');
  assert.equal(r.araBas, 12); assert.equal(r.imlec, 19);
  r = canliYaz(r.deger, r, canliMetin(['Merhaba dünya.'], 'nasıl'), 5);
  assert.equal(r.deger, 'Bunu incele Merhaba dünya. nasıl');
  assert.equal(r.deger.slice(r.araBas, r.imlec), 'nasıl');
  // Kullanıcı başa yazdı: canlı metin bulunur, yerinde güncellenir.
  r = canliYaz('Lütfen ' + r.deger, r, 'Merhaba dünya. Nasılsın?', 0);
  assert.equal(r.deger, 'Lütfen Bunu incele Merhaba dünya. Nasılsın?');
  // Ortaya yazınca boşluk eklenir.
  r = canliYaz('ab cd', { bas: 2, onceki: '' }, 'X');
  assert.equal(r.deger, 'ab X cd');
  // Canlı metni elle değiştirdi: dokunulmaz, kopuk.
  r = canliYaz('Merhaba dostum', { bas: 0, onceki: 'Merhaba dünya' }, 'Merhaba dünya ve');
  assert.equal(r.kopuk, true);
  assert.equal(r.deger, 'Merhaba dostum Merhaba dünya ve');
  assert.equal(canliMetin(['a', ' '], ''), 'a');
});

test('cubukDuzeyleri: sessizlikte hepsi 0; konuşma bandında düzey verir', async () => {
  const { cubukDuzeyleri } = await saf();
  const f = new Uint8Array(256).fill(230);
  assert.deepEqual(cubukDuzeyleri(f, 48000, 5, true), [0, 0, 0, 0, 0]);
  assert.deepEqual(cubukDuzeyleri(f, 48000, 5), [1, 1, 1, 1, 1]);
  assert.deepEqual(cubukDuzeyleri(new Uint8Array(256).fill(50), 48000, 5), [0, 0, 0, 0, 0]);
});

test('temizle: whisper uydurmaları ve boş ses imleri atılır', () => {
  assert.equal(temizle(' Altyazı M.K.\n'), '');
  assert.equal(temizle('İzlediğiniz için teşekkürler.'), '');
  assert.equal(temizle('[BLANK_AUDIO]'), '');
  assert.equal(temizle(' Merhaba\n dünya '), 'Merhaba dünya');
});

const WAV = () => { const b = Buffer.alloc(44 + 32); b.write('RIFF', 0); return b; };

test('sesCanli: sunucu yolu; sunucu açılamazsa whisper-cli yoluna düşer; WAV olmayan reddedilir', { skip: process.platform === 'win32' && 'sahte whisper-cli kabuk betiği; Windows canlı sesi toplu çevirmeye düşer' }, async () => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'ses-canli-test-'));
  const yaz = (ad, govde) => { const y = path.join(dizin, ad); fs.writeFileSync(y, govde, { mode: 0o755 }); return y; };
  const model = yaz('model.bin', 'x');
  // Sahte whisper-cli: argümanları yazdırır (dil ve vad doğrulanır).
  const cli = yaz('whisper-cli', '#!/bin/sh\necho " cli: $*"\n');
  const sunucuBin = yaz('whisper-server', '#!/bin/sh\nsleep 30\n');
  try {
    // Sunucu: sahte fetch; bir kez hazır, sonra çeviri.
    const istekler = [];
    const getir = async (url, o) => {
      istekler.push(url);
      if (url.endsWith('/inference')) return { ok: true, json: async () => ({ text: ` merhaba (${o.body.get('language')}) ${o.body.get('prompt').startsWith('Claude') ? 'ipuçlu' : ''}\n` }) };
      return { ok: true };
    };
    const a = araclar({ model, cli, sunucu: sunucuBin, vad: null });
    const s = sesCanli(a, { fetch: getir, bosSure: 50 });
    assert.equal(s.durum().yol, 'sunucu');
    assert.deepEqual(await s.cevir(WAV(), 'tr-TR'), { metin: 'merhaba (tr) ipuçlu' });
    assert.ok(istekler.some(u => u.endsWith('/inference')));
    await new Promise(r => setTimeout(r, 120));
    assert.equal(s.durum().sunucu, false, 'boşta kalınca sunucu kapanır');
    await assert.rejects(s.cevir(Buffer.from('webm'), 'tr'), /ses dosyası/);
    s.kapat();

    // Sunucu yanıt vermiyor → cli.
    const bozuk = sesCanli(araclar({ model, cli, sunucu: sunucuBin, vad: '/v/silero.bin' }), { acilisSiniri: 300, fetch: async () => { throw new Error('bağlanamadı'); } });
    const r = await bozuk.cevir(WAV(), 'en-US');
    assert.match(r.metin, /^cli: -m .*model\.bin -l en -nt -np --prompt Claude.* --vad -vm \/v\/silero\.bin$/);
    assert.equal(bozuk.durum().yol, 'cli');
    bozuk.kapat();
    assert.equal(araclar({ model: path.join(dizin, 'yok.bin'), cli, sunucu: null }), null);
    assert.equal(araclar({ model, cli: null, sunucu: null }), null);
  } finally { fs.rmSync(dizin, { recursive: true, force: true }); }
});
