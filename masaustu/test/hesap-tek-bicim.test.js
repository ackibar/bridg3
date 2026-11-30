// "NEREDE ÇALIŞSIN?" seçicisi: her hesap tek satır, aynı biçim; yerel Claude hesabı iki kez görünmez (bilesen/hesap-secim.js).
const test = require('node:test');
const assert = require('node:assert');
const yukle = () => import('../arayuz/bilesen/hesap-secim.js');

// cihazlar.hesap: hesabın görünen adı (ana/veri.js yuvaAdi)
const cihazlar = [
  { ad: 'Mac', hesap: 'Claude Max', makine: 'Mac', ben: true },
  { ad: 'Mac-2', hesap: 'Claude Teams', makine: 'Mac' },
  { ad: 'Win', hesap: 'Claude Max', makine: 'Win' },
  { ad: 'Win-2', hesap: 'Claude Teams', makine: 'Win' },
  { ad: 'Mac-GM', hesap: 'Gemini', makine: 'Mac' },
  { ad: 'Win-GM', hesap: 'Gemini', makine: 'Win' },
  { ad: 'Mac-CX', hesap: 'Codex', makine: 'Mac' },
  { ad: 'Mac-OC', hesap: 'OpenCode', makine: 'Mac' },
  { ad: 'Win-CX', hesap: 'Codex Win', makine: 'Win' },
];
const hesaplar = [
  { id: 'max', ad: 'Claude Max', tur: 'claude', cihazlar: ['Mac', 'Win'], acik: ['Mac', 'Win'], ben: true },
  { id: 'teams', ad: 'Claude Teams', tur: 'claude', cihazlar: ['Mac-2', 'Win-2'], acik: ['Mac', 'Win'] },
  { id: 'gemini', ad: 'Gemini', tur: 'gemini', cihazlar: ['Mac-GM', 'Win-GM'], acik: ['Mac', 'Win'] },
  { id: 'codex', ad: 'Codex', tur: 'codex', cihazlar: ['Mac-CX'], acik: ['Mac'] },
  { id: 'opencode', ad: 'OpenCode', tur: 'opencode', cihazlar: ['Mac-OC'], acik: ['Mac'] },
  { id: 'codex2', ad: 'Codex Win', tur: 'codex', cihazlar: ['Win-CX'], acik: ['Win'] },
];
const yereller = [{ no: 1, cihaz: 'Mac' }, { no: 2, cihaz: 'Mac-2' }];

test('iki yerel hesapta her hesap bir kez, yerel değerle ve aynı biçimde', async () => {
  const m = await yukle();
  const l = m.hedefSatirlari({ hesaplar, cihazlar, yereller, cok: true });
  assert.equal(l.length, hesaplar.length); // ayrı "bu makine" satırı yok
  assert.deepEqual(l.map(x => x[0]), ['yerel:1', 'yerel:2', 'gemini', 'codex', 'opencode', 'codex2']);
  assert.deepEqual(l.map(x => x[1]), ['Claude Max · Mac, Win', 'Claude Teams · Mac, Win', 'Gemini · Mac, Win', 'Codex · Mac', 'OpenCode · Mac',
    'Codex Win · Win']);
  assert.ok(l.every(x => x.length === 3 && typeof x[2] === 'string')); // her satır hesap kimliğiyle (aynı nokta)
  assert.equal(new Set(l.map(x => x[1].split(' · ')[0])).size, l.length);
});

test('tek hesapta yerel satır hesabın kendisi; sunucu bilmiyorsa yine tek satır', async () => {
  const m = await yukle();
  const l = m.hedefSatirlari({ hesaplar: hesaplar.slice(0, 1), cihazlar: cihazlar.slice(0, 1), yereller: [], cok: false });
  assert.deepEqual(l, [['yerel', 'Claude Max · Mac, Win', 'max']]);
  assert.deepEqual(m.hedefSatirlari({ hesaplar: [], cihazlar: [], yereller: [], yerelAd: () => 'Hesap 1 · Mac' }), [['yerel', 'Hesap 1 · Mac', null]]);
  // kapalı hesapta yerel makine yine yazılır
  const k = m.hedefSatirlari({ hesaplar: [{ ...hesaplar[3], acik: [] }], cihazlar, yereller: [], kapali: '(k)' });
  assert.deepEqual(k.find(x => x[2] === 'codex'), ['codex', 'Codex · Mac', 'codex']);
});

test('bu makinedeki Claude dışı hesap canlı CLI sohbeti olur, başka makinedeki olmaz', async () => {
  const m = await yukle();
  assert.equal(m.yerelMakine(cihazlar), 'Mac');
  assert.equal(m.yerelCliTuru('codex', hesaplar, cihazlar), 'codex');
  assert.equal(m.yerelCliTuru('opencode', hesaplar, cihazlar), 'opencode');
  assert.equal(m.yerelCliTuru('gemini', hesaplar, cihazlar), 'gemini');
  assert.equal(m.yerelCliTuru('codex2', hesaplar, cihazlar), null); // yalnız Windows'ta: görev yolu
  assert.equal(m.yerelCliTuru('max', hesaplar, cihazlar), null); // Claude kendi yolundan
  assert.equal(m.yerelCliTuru('otomatik', hesaplar, cihazlar), null);
  assert.equal(m.yerelCliTuru('codex', hesaplar, cihazlar.map(c => ({ ...c, ben: false }))), null);
});
