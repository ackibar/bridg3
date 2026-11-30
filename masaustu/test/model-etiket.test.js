const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');
const altAjan = require('../ana/alt-ajan');

const modul = ad => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', ad)).href);
const sozluk = { 'masaustu.sohbet.isci_arka_plan': 'Arka planda çalışıyor', 'masaustu.sohbet.isci_gorev': 'Görev', 'masaustu.sohbet.isci_alt': 'Alt ajan',
  'masaustu.sohbet.isci_kapat': 'Kapat', 'masaustu.sohbet.adim_isci_daha': '+{n} işçi daha', 'masaustu.sohbet.adim_sn': '{n} sn',
  'masaustu.sohbet.adim_dk_sn': '{n} dk {s} sn' };
const t = (k, v = {}) => (sozluk[k] || k).replace(/\{(\w+)\}/g, (_, a) => v[a]);

test('model adı kısaltılır: sağlayıcı öneki, -free ve efor eki atılır; Claude sürümü okunur; boş ad boş döner', async () => {
  const { modelEtiket } = await modul('model-etiket.js');
  assert.equal(modelEtiket('opencode/deepseek-v4.1-flash-free'), 'deepseek-v4.1-flash');
  assert.equal(modelEtiket('claude-sonnet-5-5-medium'), 'sonnet 5.5');
  assert.equal(modelEtiket('claude-opus-5-5-medium'), 'opus 5.5');
  assert.equal(modelEtiket('claude-haiku-5-5'), 'haiku 5.5');
  assert.equal(modelEtiket('gpt-6-luna'), 'gpt-6-luna', 'tanınmayan ad uydurulmadan aynen kalır');
  assert.equal(modelEtiket(''), '');
  assert.equal(modelEtiket(undefined), '');
});

test('hesap rozeti sınıfı: Claude Max mavi, Claude Teams mor, Codex, Gemini ve OpenCode sakin renk, Hesap N sıra rengi', async () => {
  const { hesapSinifi } = await modul('durum-adimlar.js');
  assert.equal(hesapSinifi('Claude Max'), 'h1');
  assert.equal(hesapSinifi('Claude Teams'), 'h2');
  assert.equal(hesapSinifi('Hesap 2'), 'h2');
  assert.equal(hesapSinifi('Codex'), 'cx');
  assert.equal(hesapSinifi('OpenCode'), 'oc');
  assert.equal(hesapSinifi('Gemini'), 'gm');
  assert.equal(hesapSinifi(''), '');
});

test('Claude Teams işçisi: ad satırda bir kez yazılır (makine adı), hesap rozeti mor (h2)', async () => {
  const D = await modul('durum-isciler.js'); const d = D.yeniIsciler();
  const kunye = altAjan.isciKunye('mcp__cihaz-koprusu__gorev_gonder', { kime: 'Claude Teams', baslik: 'Rapor yaz', makine: 'Mac' });
  assert.deepEqual(kunye, { kim: 'Mac', is: 'Rapor yaz', hesap: 'Claude Teams' });
  D.isciOlayUygula(d, { tur: 'arac', id: 'g3', isci: kunye }, 0);
  D.isciOlayUygula(d, { tur: 'arac-sonuc', id: 'g3', gorev: { id: 'task-90', kime: 'Claude Teams', hesap: 'Claude Teams' } }, 10);
  const h = D.gorunum(d, { t, simdi: 20 });
  assert.equal(h.split('Claude Teams').length - 1, 1, 'hesap adı bir kez geçer');
  assert.match(h, /isci-ad">Mac</); assert.match(h, /rozet h2">Claude Teams</);
});

test('gerçek model: yoklamadaki görev kaydının modeli satıra yazılır ve kısaltılarak gösterilir; tam ad başlıkta', async () => {
  const D = await modul('durum-isciler.js'); const d = D.yeniIsciler();
  D.isciOlayUygula(d, { tur: 'arac', id: 'g4', isci: { kim: 'Mac', is: 'Test', hesap: 'Claude Max' } }, 0);
  D.isciOlayUygula(d, { tur: 'arac-sonuc', id: 'g4', gorev: { id: 'task-91', kime: 'Claude Max' } }, 10);
  D.gorevleriUygula(d, [{ id: 'task-91', durum: 'basladi', model: 'claude-opus-5-5-medium' }], 30);
  const h = D.gorunum(d, { t, simdi: 40 });
  assert.match(h, /rozet" title="claude-opus-5-5-medium">opus 5\.5</);
  assert.match(h, /rozet h1">Claude Max</);
});
