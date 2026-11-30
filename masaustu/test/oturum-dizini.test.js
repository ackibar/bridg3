const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dizin = require('../ana/oturum-dizini');

const satir = o => `${JSON.stringify(o)}\n`;
function dokum(kok, id, satirlar) {
  const d = path.join(kok, '-p-proje');
  fs.mkdirSync(d, { recursive: true });
  const f = path.join(d, `${id}.jsonl`);
  fs.writeFileSync(f, satirlar.map(satir).join(''));
  return f;
}
const ben = (m, uuid) => ({ type: 'user', uuid, cwd: '/p/proje', message: { role: 'user', content: m } });
const yanit = (m, uuid) => ({ type: 'assistant', uuid, message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: m }] } });
const gecerli = model => ({ kod: 0, cikti: `{"ozet":"${model} ile kısa özet.","kelimeler":["bir","iki","üç","dört","beş"]}` });

test('oturum-dizini: 10 dk sessizlik ve %30 büyüme eşiği; süren oturum ve taze kayıt atlanır', () => {
  const simdi = 1_000_000_000;
  const eski = simdi - dizin.SESSIZ_MS;
  const o = { id: 'bir', dosya: '/x/bir.jsonl', guncel: eski, boyut: 100 };
  assert.equal(dizin.adaylariSuz([{ ...o, guncel: eski + 1 }], { simdi }).length, 0, '9 dk 59 sn sessiz');
  assert.equal(dizin.adaylariSuz([o], { simdi }).length, 1, '10 dk sessiz');
  const kayit = { bir: { ozet: 'özet', kelimeler: ['a', 'b', 'c', 'd', 'e'], boyut: 100, zaman: 1 } };
  assert.equal(dizin.adaylariSuz([{ ...o, boyut: 129 }], { index: kayit, simdi }).length, 0, '%29 büyüme');
  assert.equal(dizin.adaylariSuz([{ ...o, boyut: 130 }], { index: kayit, simdi }).length, 1, '%30 büyüme yeniden üretir');
  assert.equal(dizin.adaylariSuz([o], { index: kayit, simdi }).length, 0, 'değişmeyen döküm');
  assert.equal(dizin.adaylariSuz([{ ...o, boyut: 99 }], { index: kayit, simdi }).length, 1, 'küçülen döküm yeniden üretir');
  const basarisiz = new Map([['bir', simdi - 1000]]);
  assert.equal(dizin.adaylariSuz([o], { simdi, basarisiz }).length, 0, 'model hatasından sonra bekler');
  assert.equal(dizin.adaylariSuz([o], { simdi: simdi + dizin.YENIDEN_DENEME_MS, basarisiz }).length, 1, 'bekleme bitince yeniden dener');
});

test('oturum-dizini: modele giden metin maskelenir ve ~6000 karakterle sınırlanır', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'dizin-maske-'));
  const f = dokum(kok, 'gizli', [
    ben('İstanbul ağı için parola: parolam1234 ve API_KEY=sk-ant-test-xxxxxxxxxxxxxxxxxxx', 'u1'),
    yanit('Tamam, kurulumu tamamladım.', 'a1'),
    ben('Son durum nedir?', 'u2'),
    yanit('Ağ hazır; yarın test edeceğiz.', 'a2'),
    ...Array.from({ length: 40 }, (_, i) => yanit(`Uzun yanıt ${i}: ${'x'.repeat(500)}`, `a${i + 3}`)),
  ]);
  const metin = dizin.girdiCikar(f);
  assert.ok(metin.length <= dizin.AZAMI_GIRDI);
  assert.ok(!metin.includes('parolam1234'), 'parola maskelendi');
  assert.ok(!metin.includes('sk-ant-test-xxxxxxxxxxxxxxxxxxx'), 'anahtar maskelendi');
  assert.match(metin, /«gizli»/);
  assert.match(metin, /İlk istek:/);
  assert.match(metin, /Son durum nedir/);
});

test('oturum-dizini: özet ve kelimelerde Türkçe aksan/büyük-küçük harf duyarsız arar', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'dizin-ara-'));
  dizin.kaydet(kok, 'bir', { ozet: 'İstanbul ofisinin ağ kurulumu tamamlandı.', kelimeler: ['İstanbul', 'Çağrı', 'Wi-Fi', 'Bridg3', 'kurulum'], boyut: 1, zaman: 1 });
  const l = [{ id: 'bir' }, { id: 'iki' }];
  let r = dizin.ara('istanbul', l, { dizin: kok });
  assert.equal(r.length, 1);
  assert.equal(r[0].oturum, 'bir');
  assert.match(r[0].parca, /İstanbul/);
  r = dizin.ara('ISTANBUL cagri', l, { dizin: kok });
  assert.equal(r.length, 1, 'aksansız ve büyük harfli sorgu');
  r = dizin.ara('bridg3', l, { dizin: kok });
  assert.equal(r.length, 1, 'yalnız kelimede geçen özel ad');
  assert.match(r[0].parca, /Bridg3/);
  assert.deepEqual(dizin.ara('yok', l, { dizin: kok }), []);
  assert.deepEqual(dizin.ara('  ', l, { dizin: kok }), []);
});

test('oturum-dizini: model hatasında sıradakine geçer, hepsi başarısızsa sessizce null döner', async () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'dizin-model-'));
  const f = dokum(kok, 'bir', [ben('Kısa bir iş.', 'u1'), yanit('Bitti.', 'a1')]);
  const oturum = { id: 'bir', dosya: f, boyut: 321 };
  const modeller = ['m1', 'm2', 'm3'];
  let cagrilar = [];
  const r = await dizin.uret(oturum, {
    modeller,
    calistir: async ({ model }) => { cagrilar.push(model); if (model === 'm1') throw new Error('ağ'); return model === 'm2' ? gecerli(model) : { kod: 1, cikti: '' }; },
    simdi: () => 77,
  });
  assert.deepEqual(cagrilar, ['m1', 'm2'], 'ilk hata → ikinci model');
  assert.equal(r.ozet, 'm2 ile kısa özet.');
  assert.equal(r.boyut, 321);
  assert.equal(r.zaman, 77);
  assert.ok(r.kelimeler.length >= 5);

  cagrilar = [];
  const yok = await dizin.uret(oturum, {
    modeller,
    calistir: async ({ model }) => { cagrilar.push(model); return { kod: 1, cikti: 'bozuk' }; },
  });
  assert.equal(yok, null);
  assert.deepEqual(cagrilar, modeller, 'sıra korunur, hepsi denenir');
});

test('oturum-dizini: bozuk/kural dışı model çıktısı sıradaki modele bırakır; JSON kod bloğundan da okunur', async () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'dizin-json-'));
  const f = dokum(kok, 'bir', [ben('Bir iş.', 'u1')]);
  const oturum = { id: 'bir', dosya: f, boyut: 10 };
  let cagrilar = [];
  const r = await dizin.uret(oturum, {
    modeller: ['m1', 'm2'],
    calistir: async ({ model }) => {
      cagrilar.push(model);
      if (model === 'm1') return { kod: 0, cikti: '{"ozet":"var","kelimeler":["a"]}' };
      return { kod: 0, cikti: '{"type":"step","part":{"text":"düşünüyor"}}\nİşte:\n```json\n{"ozet":"Geçerli özet.","kelimeler":["a","b","c","d","e","f"]}\n```' };
    },
  });
  assert.deepEqual(cagrilar, ['m1', 'm2']);
  assert.equal(r.ozet, 'Geçerli özet.');
  assert.deepEqual(r.kelimeler, ['a', 'b', 'c', 'd', 'e', 'f']);
});

test('oturum-dizini: arka plan turu kaydı atomik yazar, sonraki turda aynı oturumu yeniden işlemez', async () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'dizin-kur-'));
  const f = dokum(kok, 'bir', [ben('Bir iş.', 'u1')]);
  const simdi = 5_000_000_000;
  let cagri = 0;
  const l = [{ id: 'bir', dosya: f, guncel: simdi - dizin.SESSIZ_MS, boyut: 42 }];
  const k = dizin.kur({
    dizin: kok, oturumlar: () => l, simdi: () => simdi, ilkMs: 1_000_000,
    calistir: async () => { cagri++; return gecerli('m1'); },
  });
  const r = await k.bir();
  assert.equal(r.ozet, 'm1 ile kısa özet.');
  assert.equal(cagri, 1);
  assert.deepEqual(Object.keys(k.oku()), ['bir']);
  assert.equal(await k.bir(), null);
  assert.equal(cagri, 1, 'dizin kaydı varken tekrar modele gitmez');
  assert.ok(fs.existsSync(path.join(kok, dizin.DOSYA)));
});

test('oturum-dizini: tur seyrek ve tur başına en çok 2 yeni/değişen oturum; değişmeyene model çağrısı yok', async () => {
  assert.equal(dizin.ARALIK_MS, 300000);
  assert.equal(dizin.TURDA_AZAMI, 2);
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'dizin-parti-'));
  const simdi = 6_000_000_000;
  const l = Array.from({ length: 4 }, (_, i) => ({
    id: `o${i}`, dosya: dokum(kok, `o${i}`, [ben(`İş ${i}.`, `u${i}`)]), guncel: simdi - dizin.SESSIZ_MS, boyut: 42,
  }));
  let cagri = 0;
  const k = dizin.kur({
    dizin: kok, oturumlar: () => l, simdi: () => simdi, ilkMs: 1_000_000, modeller: ['m1'],
    calistir: async () => { cagri++; return gecerli('m1'); },
  });
  await k.bir();
  assert.equal(cagri, 2, 'ilk turda en çok 2 oturum');
  assert.equal(Object.keys(k.oku()).length, 2);
  await k.bir();
  assert.equal(cagri, 4, 'kalanlar sonraki tura');
  await k.bir();
  assert.equal(cagri, 4, 'hepsi yazıldıysa modele hiç gidilmez');
});

test('ücretli model listeye girmez ve çağrılmaz', async () => {
  const l = dizin.ucretsizModeller();
  assert.ok(l.length > 0);
  assert.ok(!l.includes('openrouter/deepseek/deepseek-v4.1-flash'));
  const r = await dizin.varsayilanCalistir({ model: 'openrouter/deepseek/deepseek-v4.1-flash', istem: 'x' });
  assert.equal(r.kod, -1);
});

test('model yalnız metin üretir: araçlar kapalı', () => {
  const y = dizin.YAPILANDIRMA;
  for (const a of ['bash', 'edit', 'write', 'read', 'webfetch', 'task']) assert.equal(y.tools[a], false);
  assert.equal(y.permission.bash, 'deny');
});

test('başlık üretimi de aynı ücretsiz modele gider (small_model)', () => {
  const y = dizin.yapilandirmaOlustur('opencode/deepseek-v4.1-flash-free');
  assert.equal(y.small_model, 'opencode/deepseek-v4.1-flash-free');
  assert.equal(y.tools.bash, false);
  assert.equal(dizin.YAPILANDIRMA.small_model, undefined);
});

test('boyutu olmayan (CLI) oturum: dosya boyutu ölçülür, büyümeden yeniden üretilmez', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'od-cli-'));
  const f = dokum(kok, 'cli-1', [{ type: 'user', message: { role: 'user', content: 'merhaba' } }]);
  const boyut = fs.statSync(f).size;
  const o = { id: 'cli-1', dosya: f, guncel: 0, cli: true };
  assert.equal(dizin.adaylariSuz([o], { index: {}, simdi: Date.now() }).length, 1);
  const index = { 'cli-1': { ozet: 'a', kelimeler: [], boyut } };
  assert.equal(dizin.adaylariSuz([o], { index, simdi: Date.now() }).length, 0);
});

test('oturum-dizini: acik() false iken tur modele hiç gitmez, açılınca aynı tur çalışır (kendi paketi gizlilik ayarı)', async () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'dizin-acik-'));
  const f = dokum(kok, 'bir', [ben('Bir iş.', 'u1')]);
  const simdi = 7_000_000_000;
  let cagri = 0, acik = false;
  const k = dizin.kur({
    dizin: kok, oturumlar: () => [{ id: 'bir', dosya: f, guncel: simdi - dizin.SESSIZ_MS, boyut: 42 }], simdi: () => simdi, ilkMs: 1_000_000,
    acik: () => acik, calistir: async () => { cagri++; return gecerli('m1'); },
  });
  assert.equal(await k.bir(), null);
  assert.equal(cagri, 0, 'kapalıyken model çağrısı yok');
  assert.deepEqual(k.oku(), {});
  acik = true;
  assert.ok(await k.bir());
  assert.equal(cagri, 1);
});
