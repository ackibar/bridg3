const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');
const motor = require('../ana/motor');
const altAjan = require('../ana/alt-ajan');

const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'durum-adimlar.js')).href);
const sozluk = { 'masaustu.sohbet.adim_dusunuyor': 'Düşünüyor', 'masaustu.sohbet.adim_dusundu': 'Düşündü', 'masaustu.sohbet.adim_yaziyor': 'Cevabı yazıyor',
  'masaustu.sohbet.adim_yazdi': 'Cevap yazıldı', 'masaustu.sohbet.adim_onay': 'Onayın gerek · {arac}', 'masaustu.sohbet.adim_goster': 'Göster ↓',
  'masaustu.sohbet.adim_sn': '{n} sn', 'masaustu.sohbet.adim_dk_sn': '{n} dk {s} sn', 'masaustu.sohbet.adim_isci_daha': '+{n} işçi daha' };
const t = (k, v = {}) => (sozluk[k] || k).replace(/\{(\w+)\}/g, (_, a) => v[a]);
const say = (h, s) => (h.match(new RegExp(s, 'g')) || []).length;

test('arac başlar, sonuç gelince yeşil tikli ve süreli biter', async () => {
  const D = await yukle(); const d = D.yeniDurum();
  D.olayUygula(d, { tur: 'arac', id: 'a1', ozet: 'Read: DEVIR.md' }, 1000);
  let h = D.gorunum(d, { t, simdi: 3000 });
  assert.match(h, /adim simdi/); assert.match(h, /data-bas="1000"/); assert.match(h, /2 sn/);
  D.olayUygula(d, { tur: 'arac-sonuc', id: 'a1' }, 1800);
  h = D.gorunum(d, { t, simdi: 9000 });
  assert.match(h, /adim bitti/); assert.match(h, /<svg[^>]*class="simge"/); assert.match(h, /0,8 sn/); assert.ok(!/data-bas/.test(h)); assert.ok(!/ilerleme/.test(h));
});

test('düşünüyor → yazıyor: süren adım değişir, metin gelince biter; tur bitince temizlenir', async () => {
  const D = await yukle(); const d = D.yeniDurum();
  D.olayUygula(d, { tur: 'dusunuyor' }, 0);
  assert.match(D.gorunum(d, { t, simdi: 1000 }), /Düşünüyor/);
  D.olayUygula(d, { tur: 'parca', metin: 'a' }, 2000);
  D.olayUygula(d, { tur: 'dusunuyor' }, 2100); // yazarken düşünme olayı yazıyor adımını bozmaz
  const h = D.gorunum(d, { t, simdi: 3000 });
  assert.match(h, /Cevabı yazıyor/); assert.match(h, /Düşündü/);
  D.olayUygula(d, { tur: 'metin', metin: 'tam' }, 4000);
  assert.match(D.gorunum(d, { t, simdi: 5000 }), /Cevap yazıldı/);
  D.olayUygula(d, { tur: 'bitti' }, 6000);
  assert.deepEqual(d.adimlar, []);
});

test('en çok 3 satır görünür; fazladan süren işçiler "+N işçi daha" olur', async () => {
  const D = await yukle(); const d = D.yeniDurum();
  for (let i = 1; i <= 3; i++) D.olayUygula(d, { tur: 'arac', id: `w${i}`, ozet: 'x', isci: { kim: `Mac-${i}`, is: `İş ${i}` } }, i);
  for (let i = 1; i <= 3; i++) D.olayUygula(d, { tur: 'arac', id: `r${i}`, ozet: `Read: dosya${i}` }, 10 + i);
  let h = D.gorunum(d, { t, simdi: 20 });
  assert.equal(say(h, 'class="adim '), 3);
  assert.match(h, /\+3 işçi daha/);
  D.olayUygula(d, { tur: 'arac-sonuc', id: 'w1' }, 21);
  assert.match(D.gorunum(d, { t, simdi: 22 }), /\+2 işçi daha/);
  const d2 = D.yeniDurum();
  for (let i = 1; i <= 5; i++) D.olayUygula(d2, { tur: 'arac', id: `r${i}`, ozet: `Read: d${i}` }, i);
  h = D.gorunum(d2, { t, simdi: 9 });
  assert.equal(say(h, 'class="adim '), 3); assert.ok(!/işçi daha/.test(h)); assert.ok(!/d2/.test(h));
});

test('alt ajan: kim, ne iş, model, hesap yalnız olayda varsa görünür', async () => {
  const D = await yukle(); const d = D.yeniDurum();
  D.olayUygula(d, { tur: 'arac', id: 'ag', ozet: 'Agent: x', alt: { tip: 'Explore', aciklama: 'Kodu tara', model: 'sonnet' } }, 0, { hesap: 'Hesap 2' });
  let h = D.gorunum(d, { t, simdi: 1000 });
  assert.match(h, /isci-ad">Explore/); assert.match(h, /Kodu tara/); assert.match(h, />sonnet</); assert.match(h, /rozet h2">Hesap 2/);
  const d2 = D.yeniDurum();
  D.olayUygula(d2, { tur: 'arac', id: 'ag', ozet: 'Agent', alt: { tip: 'general-purpose', aciklama: '', model: null } }, 0);
  h = D.gorunum(d2, { t, simdi: 1000 });
  assert.ok(!/rozet/.test(h)); assert.match(h, /general-purpose/);
  D.olayUygula(d2, { tur: 'alt-bitti', id: 'ag', durum: 'bitti' }, 2000);
  assert.match(D.gorunum(d2, { t, simdi: 3000 }), /adim bitti/);
});

test('havuz/görev gönderimi: isci alanları satırda; hesap rengi sınıfı', async () => {
  const D = await yukle(); const d = D.yeniDurum();
  D.olayUygula(d, { tur: 'arac', id: 'g', ozet: 'gorev_gonder', isci: { kim: 'Mac-OC', is: 'Dil temizliği', model: 'deepseek', hesap: 'OpenCode' } }, 0);
  const h = D.gorunum(d, { t, simdi: 1000 });
  assert.match(h, /Mac-OC/); assert.match(h, /Dil temizliği/); assert.match(h, /deepseek/); assert.match(h, /rozet oc">OpenCode/);
});

test('izin beklerken turuncu "Onayın gerek" + kaydırma bağlantısı; karar gelince kalkar', async () => {
  const D = await yukle(); const d = D.yeniDurum();
  D.olayUygula(d, { tur: 'izin', id: 'p1', arac: 'Bash' }, 0);
  let h = D.gorunum(d, { t, simdi: 1000 });
  assert.match(h, /adim onay/); assert.match(h, /Onayın gerek · Bash/); assert.match(h, /data-izin-git="p1"/);
  D.olayUygula(d, { tur: 'izin-karar', id: 'p1', karar: 'izin' }, 2000);
  assert.ok(!/onay/.test(D.gorunum(d, { t, simdi: 3000 })));
});

test('olay yokken (uzakta çalışıyor vb.) verilen yazı tek süren satır olur', async () => {
  const D = await yukle(); const d = D.yeniDurum();
  const h = D.gorunum(d, { t, simdi: 5000, yazi: 'Mac-2 üzerinde çalışıyor…' });
  assert.match(h, /Mac-2 üzerinde/); assert.equal(say(h, 'class="adim '), 1);
});

test('süre yazısı: 0,8 sn · 12 sn · 1 dk 12 sn; İngilizce ondalık nokta', async () => {
  const D = await yukle();
  assert.equal(D.sureYazi(800, t), '0,8 sn'); assert.equal(D.sureYazi(12400, t), '12 sn'); assert.equal(D.sureYazi(72000, t), '1 dk 12 sn'); assert.equal(D.sureYazi(800, t, '.'), '0.8 sn');
});

test('katman: ayar "sade" iken ciz false döner (eski görünüm), "adimlar" iken yeni görünüm ve ayar anında geçerli', async () => {
  const D = await yukle();
  let ayar = 'sade';
  const g = { gosterge: { querySelectorAll: () => [], isConnected: true }, el: {}, durumYazi: '' };
  const ds = D.durumAdimlari({ t, ayar: () => ayar, simdi: () => 1000 });
  ds.olay(g, { tur: 'arac', id: 'a', ozet: 'Read: x' });
  assert.equal(ds.ciz(g), false); assert.equal(g.adimTik ?? null, null);
  ayar = 'adimlar';
  const eski = global.setInterval; global.setInterval = () => 7; global.CSS = { escape: x => x };
  try { assert.equal(ds.ciz(g), true); } finally { global.setInterval = eski; }
  assert.equal(g.gosterge.className, 'durum-adimlar'); assert.match(g.gosterge.innerHTML, /Read: x/);
  ayar = 'sade';
  const sil = global.clearInterval; let silindi = false; global.clearInterval = () => { silindi = true; };
  try { assert.equal(ds.ciz(g), false); } finally { global.clearInterval = sil; }
  assert.ok(silindi);
});

test('kaynak: gorev_gonder ve kopru havuz komutundan işçi künyesi; alanı olmayan araçtan yok', () => {
  const a = altAjan.isciKunye('mcp__cihaz-koprusu__gorev_gonder', { kime: 'Hesap 2', baslik: 'Durum', model: 'sonnet', makine: 'Mac' });
  assert.deepEqual(a, { kim: 'Mac', is: 'Durum', model: 'sonnet', hesap: 'Hesap 2' });
  assert.deepEqual(altAjan.isciKunye('Bash', { command: 'kopru havuz ekle --kime Mac-OC --baslik "Dil temizliği" --model deepseek' }), { kim: 'Mac-OC', is: 'Dil temizliği', model: 'deepseek' });
  assert.equal(altAjan.isciKunye('Read', { file_path: 'a' }), null);
  assert.equal(altAjan.isciKunye('mcp__cihaz-koprusu__gorev_gonder', { kime: 'otomatik' }), null);
  const [e] = motor.cevir({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name: 'mcp__cihaz-koprusu__gorev_gonder', input: { kime: 'Gemini', baslik: 'Fiyat' } }] } });
  assert.deepEqual(e.isci, { is: 'Fiyat', hesap: 'Gemini' });
});

test('ayar: durumGosterge yalnız adimlar | sade kabul eder', () => {
  const { IZINLI } = require('../ana/ayar');
  assert.ok(IZINLI.includes('durumGosterge'));
});
