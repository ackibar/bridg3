import test from 'node:test';
import assert from 'node:assert/strict';
import { saatMetni } from './src/push.js';

test('saat bildirimleri sınırları ve hassas metin temizliğini uygular', () => {
  const v = saatMetni({ tur: 'izin', baslik: 'Ornekapp ve daha uzun bir ad · Bash', govde: '/Users/kullanici/proje/uzun.js 123e4567-e89b-12d3-a456-426614174000 ```secret```' });
  assert.ok(v.baslik.length <= 40);
  assert.ok(v.govde.length <= 90);
  assert.doesNotMatch(JSON.stringify(v), /\/Users\/|123e4567|secret|```/);
  assert.equal(v.baslik, 'Ornekapp ve daha uzun bir ad');
  assert.equal(v.govde, 'İzin');
  assert.equal(saatMetni({ tur: 'izin', baslik: 'Sema · proje · Bash', govde: 'npm test' }).baslik, 'Sema · proje');
  assert.equal(saatMetni({ tur: 'izin', baslik: 'proje · Bash', govde: 'npm test' }).govde, 'İzin: npm test');
  // Emoji kalkınca sahip öneki "Sema · proje" gibi iki parçada kullanici alanından anlaşılır.
  assert.equal(saatMetni({ tur: 'izin', kullanici: 'sema', baslik: 'Sema · proje', govde: 'npm test' }).baslik, 'Sema · proje');
  assert.equal(saatMetni({ tur: 'izin', baslik: 'proje · Bash', govde: 'npm test' }).baslik, 'proje');
  assert.equal(saatMetni({ tur: 'yanit', baslik: 'project · Mac', govde: 'Please choose a deployment target' }, 'en').govde, 'Please choose a deployment target');
  const uzun = saatMetni({ tur: 'izin', kullanici: 'sema', baslik: 'Sema · '.concat('çok uzun proje adı '.repeat(8)), govde: 'x'.repeat(120) });
  assert.ok(uzun.baslik.length <= 40);
  assert.ok(uzun.govde.length <= 90);
  assert.match(uzun.baslik, /^Sema · /);
  assert.match(uzun.baslik, /…$/);
});
