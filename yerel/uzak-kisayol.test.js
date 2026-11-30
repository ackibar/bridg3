'use strict';

// Windows kısayolları: Türkçe adlar PowerShell'e kayıpsız gider; eski kısayollar bilinen adlarla eski-kisayollar altına taşınır.

const test = require('node:test');
const assert = require('node:assert/strict');
const uzak = require('./uzak-erisim');

test('kısayol listesi ortam değişkeninde ASCII base64; çözülünce Türkçe harfler aynen döner', () => {
  const veri = { liste: [{ ad: 'Mac ekranına bağlan', aciklama: 'Mac: uzak erişim iste (açık) — ığüşöçİ' }], eski: ['Mac kurgu'] };
  const o = uzak.kisayolOrtami(veri);
  assert.match(o.KOPRU_KISAYOL, /^[A-Za-z0-9+/=]+$/);
  assert.deepEqual(JSON.parse(Buffer.from(o.KOPRU_KISAYOL, 'base64').toString('utf8')), veri);
});

test('eski kısayol listesi yalnız bilinen adlardır; betik UTF-8 çözer ve yalnız o dosyaları taşır', () => {
  assert.deepEqual(uzak.eskiAdlar('Mac').slice(0, 4), ['Mac kurgu', 'Mac ekrani', 'Mac ekranina baglan', 'Mac dosyalari']);
  assert.match(uzak.KISAYOL_BETIGI, /\[Text\.Encoding\]::UTF8/);
  assert.match(uzak.KISAYOL_BETIGI, /Move-Item -LiteralPath \$d -Destination \$h/);
  assert.doesNotMatch(uzak.KISAYOL_BETIGI, /Remove-Item|\*\.lnk/);
  assert.match(uzak.KISAYOL_BETIGI, /CreateShortcut\(\$g\)[\s\S]*Move-Item -LiteralPath \$g/, 'WScript.Shell Türkçe adı bozar: geçici adla kaydedip taşınır');
});

test('--kuru çıktısı eski kısayolları ve Türkçe adları gösterir', () => {
  const satirlar = [], eski = console.log;
  console.log = (...a) => satirlar.push(a.join(' '));
  try { uzak.kisayollar({ cihaz: 'Win' }, '/tmp/x', '/tmp/kopru.js', ['--kuru']); } finally { console.log = eski; }
  const cikti = satirlar.join('\n');
  assert.match(cikti, /Mac kurgu\.lnk/);
  assert.match(cikti, /Mac ekrani\.lnk/);
  assert.match(cikti, /Mac ekranına bağlan/);
});
