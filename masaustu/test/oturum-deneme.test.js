'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { arsivKur } = require('../ana/oturum-arsiv');
const duzen = require('../ana/oturum-duzen');

const SAAT = 3600 * 1000;

function kur() {
  const k = fs.mkdtempSync(path.join(os.tmpdir(), 'deneme-'));
  const kok = path.join(k, 'projects'), dizin = path.join(k, 'ayar');
  fs.mkdirSync(path.join(kok, 'p1'), { recursive: true });
  fs.mkdirSync(dizin, { recursive: true });
  const t = { simdi: 1000 * SAAT, acik: new Set(), sabit: new Set(), silinen: [], kok, dizin };
  t.a = arsivKur({
    dizin, devirDizini: path.join(k, 'devir'), kokler: () => [kok], acik: () => t.acik, sabit: () => t.sabit, simdi: () => t.simdi,
    silindi: l => { t.silinen.push(...l); duzen.unut(dizin, l); }, uret: async () => ({ hata: 'model-yok' }),
  });
  t.oturum = (id, saatOnce, kullanici) => {
    const d = path.join(kok, 'p1', `${id}.jsonl`), s = [];
    for (let i = 0; i < kullanici; i++) {
      s.push(JSON.stringify({ type: 'user', message: { role: 'user', content: `mesaj ${i} yeterince uzun` }, timestamp: '2026-01-01T00:00:00Z' }));
      s.push(JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: `yanıt ${i}` }] }, timestamp: '2026-01-01T00:00:01Z' }));
    }
    fs.writeFileSync(d, s.join('\n') + '\n');
    const z = (t.simdi - saatOnce * SAAT) / 1000;
    fs.utimesSync(d, z, z);
    return d;
  };
  return t;
}

test('değersiz kuralı: ≤3 mesaj ve 2 saatten eski silinir, 4 mesajlı ve yeni kalır', () => {
  const t = kur();
  const az = t.oturum('az', 3, 3), cok = t.oturum('cok', 3, 4), yeni = t.oturum('yeni', 1, 1);
  const r = t.a.degersizSil(t.a.degersizAdaylar());
  assert.strictEqual(r.silinen, 1);
  assert.ok(!fs.existsSync(az));
  assert.ok(fs.existsSync(cok));
  assert.ok(fs.existsSync(yeni));
});

test('açık ve sabitlenmiş oturum korunur', () => {
  const t = kur();
  const acik = t.oturum('acik', 5, 1), sabit = t.oturum('sabit', 5, 1), diger = t.oturum('diger', 5, 1);
  t.acik.add('acik'); t.sabit.add('sabit');
  const adaylar = t.a.degersizAdaylar();
  assert.deepStrictEqual(adaylar.map(a => a.id), ['diger']);
  // aday listesi alındıktan sonra açılan oturum silme anında yeniden denetlenir
  t.acik.add('diger');
  t.a.degersizSil(adaylar);
  assert.ok(fs.existsSync(acik) && fs.existsSync(sabit) && fs.existsSync(diger));
});

test('otomatik tur 2 saatlik ve 3 mesajlı deneme oturumlarını silmez (yalnız düğme siler)', async () => {
  const t = kur();
  const d = [t.oturum('taze', 3, 1), t.oturum('uc', 3, 3), t.oturum('eski-uc', 24 * 8, 3)];
  assert.ok(t.a.degersizAdaylar().length >= 3);
  const r = await t.a.tur({ gun: 7 });
  assert.strictEqual(r.degersiz, 0);
  assert.deepStrictEqual(t.silinen, []);
  assert.ok(d.every(y => fs.existsSync(y)));
});

test('boşalan grup kalkar, dolu grup kalır', () => {
  const t = kur();
  t.oturum('a1', 3, 1); t.oturum('a2', 3, 1); t.oturum('b1', 3, 5);
  let v = duzen.uygula(undefined, { tur: 'grup-ekle', ad: 'ornek', oturum: 'a1' });
  const ornek = v.sonGrup;
  v = duzen.uygula(v, { tur: 'grup-tasi', oturum: 'a2', grup: ornek });
  v = duzen.uygula(v, { tur: 'grup-ekle', ad: 'is', oturum: 'b1' });
  fs.writeFileSync(path.join(t.dizin, 'oturum-duzen.json'), JSON.stringify({ surum: 1, kullanicilar: { yerel: v } }));
  t.a.degersizSil(t.a.degersizAdaylar());
  const son = duzen.oku(t.dizin, 'yerel');
  assert.deepStrictEqual(son.gruplar.map(g => g.ad), ['is']);
  assert.deepStrictEqual(Object.keys(son.oturumGrubu), ['b1']);
});

test('sabitKimlikleri tüm kullanıcıları birleştirir', () => {
  const t = kur();
  fs.writeFileSync(path.join(t.dizin, 'oturum-duzen.json'), JSON.stringify({ surum: 1, kullanicilar: { yerel: { sabitler: ['x1'] }, ali: { sabitler: ['x2'] } } }));
  assert.deepStrictEqual([...duzen.sabitKimlikleri(t.dizin)].sort(), ['x1', 'x2']);
});
