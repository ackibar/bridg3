const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');
const motor = require('../ana/motor');
const altAjan = require('../ana/alt-ajan');

const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'durum-isciler.js')).href);
const sozluk = { 'masaustu.sohbet.isci_arka_plan': 'Arka planda çalışıyor', 'masaustu.sohbet.isci_gorev': 'Görev', 'masaustu.sohbet.isci_alt': 'Alt ajan',
  'masaustu.sohbet.isci_kapat': 'Kapat', 'masaustu.sohbet.adim_isci_daha': '+{n} işçi daha', 'masaustu.sohbet.adim_sn': '{n} sn',
  'masaustu.sohbet.adim_dk_sn': '{n} dk {s} sn' };
const t = (k, v = {}) => (sozluk[k] || k).replace(/\{(\w+)\}/g, (_, a) => v[a]);
const say = (h, s) => (h.match(new RegExp(s, 'g')) || []).length;

const AGENT = (id, arka = true) => ({ tur: 'arac', id, ad: 'Agent', ozet: 'Agent: araştır', alt: { tip: 'Explore', aciklama: 'Kodu tara', model: null, arka } });
const GOREV = (id, input = {}) => ({ tur: 'arac', id, ad: 'mcp__cihaz-koprusu__gorev_gonder', ozet: 'gorev_gonder', isci: { kim: input.kim, is: 'is' in input ? input.is : 'Dil temizliği', model: input.model, hesap: input.hesap } });

test('arka plan ajanı tur bitince de kalır; alt-bitti ile biter ve 3 sn sonra düşer', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, AGENT('a1'), 1000, { hesap: 'Hesap 1' });
  D.isciOlayUygula(d, { tur: 'bitti' }, 5000); // tur bitti: bu olay işçi listesini silmez
  let h = D.gorunum(d, { t, simdi: 9000 });
  assert.match(h, /Arka planda çalışıyor/); assert.match(h, /Explore/); assert.match(h, /Kodu tara/);
  assert.match(h, /Hesap 1/); assert.match(h, /class="isci-satir suren"/); assert.match(h, /8 sn/);
  assert.ok(!/data-kapat/.test(h), 'süren satırda kapatma yok');
  D.isciOlayUygula(d, { tur: 'alt-bitti', id: 'a1', durum: 'bitti' }, 10000);
  h = D.gorunum(d, { t, simdi: 10500 });
  assert.match(h, /class="isci-satir bitti"/); assert.match(h, /<svg[^>]*class="simge"/);
  assert.equal(D.solanlariAyikla(d, 12999).liste.length, 1, '3 sn dolmadan kalır');
  assert.equal(D.solanlariAyikla(d, 13000).liste.length, 0, '3 sn sonra düşer');
  assert.equal(D.gorunum(d, { t, simdi: 13000 }), '');
});

test('alt ajan hata ile biterse kırmızı "!" ile kalır; tıklanınca (isciKapat) kapanır', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, AGENT('a2'), 0);
  D.isciOlayUygula(d, { tur: 'alt-bitti', id: 'a2', durum: 'hata' }, 100);
  const h = D.gorunum(d, { t, simdi: 60000 });
  assert.match(h, /class="isci-satir hata" data-kapat="a2"/); assert.match(h, />!</);
  assert.equal(D.solanlariAyikla(d, 60000).liste.length, 1, 'hata satırı kendiliğinden düşmez');
  D.isciKapat(d, 'a2');
  assert.equal(D.gorunum(d, { t, simdi: 60000 }), '');
});

test('ön plan (arka: false) alt ajanı bu alanda görünmez', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, AGENT('a3', false), 0);
  assert.equal(d.liste.length, 0);
});

test('gönderilen görev: sonuçtaki id ile izlenir; bitti yeşil, hata kırmızı kalır', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, GOREV('g1', { kim: 'Mac-OC', model: 'deepseek', hesap: 'OpenCode' }), 0);
  assert.equal(d.liste.length, 0, 'sonuç gelmeden satır yok');
  D.isciOlayUygula(d, { tur: 'arac-sonuc', id: 'g1', gorev: { id: 'task-77', kime: 'Mac-OC', hesap: 'OpenCode' } }, 1000);
  let h = D.gorunum(d, { t, simdi: 2000 });
  assert.match(h, /Mac-OC/); assert.match(h, /Dil temizliği/); assert.match(h, /deepseek/); assert.match(h, /rozet oc/);
  D.gorevleriUygula(d, [{ id: 'task-77', durum: 'basladi' }], 2000);
  assert.match(D.gorunum(d, { t, simdi: 2500 }), /class="isci-satir suren"/, 'basladi hâlâ süren');
  D.gorevleriUygula(d, [{ id: 'task-77', durum: 'bitti' }], 3000);
  assert.match(D.gorunum(d, { t, simdi: 3100 }), /class="isci-satir bitti"/);
  assert.equal(D.solanlariAyikla(d, 6000).liste.length, 0);

  D.isciOlayUygula(d, GOREV('g2', { kim: 'Hesap 2' }), 0);
  D.isciOlayUygula(d, { tur: 'arac-sonuc', id: 'g2', gorev: { id: 'task-78', kime: 'Hesap 2' } }, 10);
  D.gorevleriUygula(d, [{ id: 'task-78', durum: 'reddedildi' }], 20);
  assert.match(D.gorunum(d, { t, simdi: 9000 }), /class="isci-satir hata" data-kapat="g2"/);
  assert.equal(D.solanlariAyikla(d, 9000).liste.length, 1, 'hata satırı kalır');
});

test('gorev_gonder sonucu hata ise ya da görev kimliği yoksa satır açılmaz', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, GOREV('g3', { kim: 'Mac' }), 0);
  D.isciOlayUygula(d, { tur: 'arac-sonuc', id: 'g3', hata: true }, 1);
  D.isciOlayUygula(d, GOREV('g4', { kim: 'Mac' }), 0);
  D.isciOlayUygula(d, { tur: 'arac-sonuc', id: 'g4' }, 1);
  assert.equal(d.liste.length, 0);
});

test('en çok 3 satır; fazlası "+N işçi daha"', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  for (const id of ['a', 'b', 'c', 'd', 'e']) D.isciOlayUygula(d, AGENT(id), 0);
  const h = D.gorunum(d, { t, simdi: 1000 });
  assert.equal(say(h, 'class="isci-satir'), 3);
  assert.match(h, /\+2 işçi daha/);
});

test('bilinmeyen alan gösterilmez: model ya da hesap yoksa rozet yok, iş yoksa yalnız tür', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, { tur: 'arac', id: 'x', ad: 'Agent', ozet: 'Agent', alt: { tip: '', aciklama: '', model: null, arka: true } }, 0);
  const h = D.gorunum(d, { t, simdi: 1000 });
  assert.match(h, /Alt ajan/); assert.ok(!/rozet/.test(h), 'rozet yok'); assert.ok(!/undefined|null/.test(h));
  D.isciOlayUygula(d, GOREV('y', { is: '' }), 0);
  D.isciOlayUygula(d, { tur: 'arac-sonuc', id: 'y', gorev: { id: 'task-9' } }, 1);
  const g = D.gorunum(d, { t, simdi: 2 });
  assert.match(g, /Görev/); assert.ok(!/undefined|null/.test(g));
});

test('kapandi: görev satırları temizlenir, arka plan alt ajanı kalır; tur bitişi temizlemez', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, AGENT('k'), 0);
  D.isciOlayUygula(d, { tur: 'bitti' }, 1);
  assert.equal(d.liste.length, 1);
  D.isciOlayUygula(d, { tur: 'kapandi' }, 2);
  assert.equal(d.liste.length, 1);
  assert.equal(d.liste[0].durum, 'suren');
});

test('senaryo: arac(arka) → bitti → kapandi → yeni tur → alt-bitti: ajan bitene dek alanda, sonra yeşil', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, AGENT('a1'), 0); D.isciOlayUygula(d, AGENT('a2'), 0);
  D.isciOlayUygula(d, { tur: 'arac-sonuc', id: 'a1' }, 1);
  D.isciOlayUygula(d, { tur: 'bitti' }, 2);
  D.isciOlayUygula(d, { tur: 'kapandi' }, 3);
  D.isciOlayUygula(d, { tur: 'basladi' }, 4);
  assert.equal(d.liste.length, 2, 'yeni tur başlarken silinmez');
  D.isciOlayUygula(d, { tur: 'alt-bitti', id: 'a1', durum: 'bitti' }, 5);
  assert.equal(d.liste.find(i => i.id === 'a1').durum, 'bitti');
  assert.equal(d.liste.find(i => i.id === 'a2').durum, 'suren');
});

test('süreç kapandı, yeni süreçte tur bitti ama haber yok: akıbet bilinmez, satır düşer; hata satırı kalır', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, AGENT('a1'), 0); D.isciOlayUygula(d, AGENT('a2'), 0);
  D.isciOlayUygula(d, { tur: 'alt-bitti', id: 'a2', durum: 'hata' }, 1);
  D.isciOlayUygula(d, { tur: 'kapandi' }, 2);
  D.isciOlayUygula(d, { tur: 'bitti' }, 3); // eski sürecin bitişi: yeni süreç henüz başlamadı
  assert.equal(d.liste.length, 2);
  D.isciOlayUygula(d, { tur: 'basladi' }, 4);
  D.isciOlayUygula(d, { tur: 'bitti' }, 5);
  assert.deepEqual(d.liste.map(i => i.id), ['a2']);
});

test('geçmişten açılış: bitmiş arka plan ajanı gösterilmez; süreç canlıysa ve bitiş yoksa (durdu) satır kalır', async () => {
  const D = await yukle(); const d1 = D.yeniIsciler();
  D.isciOlayUygula(d1, AGENT('h1'), 0, { gecmis: true });
  D.isciOlayUygula(d1, { tur: 'alt-bitti', id: 'h1', durum: 'bitti' }, 0, { gecmis: true, canli: true });
  assert.equal(d1.liste.length, 0, 'tamamlanmış ajan geçmişte kalır');

  const d2 = D.yeniIsciler();
  D.isciOlayUygula(d2, AGENT('h2'), 0, { gecmis: true });
  D.isciOlayUygula(d2, { tur: 'alt-bitti', id: 'h2', durum: 'durdu', sure: 4000 }, 10000, { gecmis: true, canli: true });
  assert.equal(d2.liste.length, 1); assert.equal(d2.liste[0].bas, 6000, 'süre dökümden yaklaşık');
  assert.match(D.gorunum(d2, { t, simdi: 10000 }), /Explore/);

  const d3 = D.yeniIsciler();
  D.isciOlayUygula(d3, AGENT('h3'), 0, { gecmis: true });
  D.isciOlayUygula(d3, { tur: 'alt-bitti', id: 'h3', durum: 'durdu', sure: 1 }, 10, { gecmis: true, canli: false });
  assert.equal(d3.liste.length, 0, 'süreç yoksa kalmaz');
});

test('ön plan ve geçmiş olayları birlikte: kayıt yalnız canlı akışta eklenir', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, { tur: 'arac', id: 'r', ad: 'Agent', ozet: 'x', alt: { tip: 't', aciklama: 'a', model: null, arka: false } }, 0);
  assert.equal(d.liste.length, 0);
});

test('sade ayarında alan çizilmez ve izlenmez (binder)', async () => {
  const D = await yukle();
  let ayar = 'sade';
  const b = D.durumIsciler({ t, ayar: () => ayar, simdi: () => 0 });
  const g = {};
  b.olay(g, AGENT('s1'));
  assert.equal(b.html(g), '');
  assert.equal(b.gorevIzleniyor(g), false);
  ayar = 'adimlar';
  b.olay(g, AGENT('s2'));
  assert.match(b.html(g), /Explore/);
  b.kapat(g, 's2');
  assert.equal(b.html(g), '');
});

test('gerçek gorev_gonder sonucu: motor → isaretle → işçi künyesi ve yalnız görev kimliği', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  const ids = new Set(); const isciIds = new Set();
  const [arac] = motor.cevir({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tu1', name: 'mcp__cihaz-koprusu__gorev_gonder', input: { kime: 'Hesap 2', baslik: 'Durum', model: 'sonnet', makine: 'Mac' } }] } });
  altAjan.isaretle(arac, ids, isciIds);
  D.isciOlayUygula(d, arac, 0, { hesap: '' });
  const metin = JSON.stringify({ id: 'task-55', kime: 'Hesap 2', hesap: 'Hesap 2', makine: 'Mac', gizli: 'uzun içerik' }, null, 2);
  const [sonuc] = motor.cevir({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: metin }] } });
  const ae = altAjan.isaretle(sonuc, ids, isciIds);
  assert.deepEqual(ae.gorev, { id: 'task-55', kime: 'Hesap 2', hesap: 'Hesap 2', makine: 'Mac' });
  D.isciOlayUygula(d, ae, 100);
  const h = D.gorunum(d, { t, simdi: 200 });
  assert.match(h, /Mac/); assert.match(h, /Durum/); assert.match(h, /sonnet/); assert.match(h, /Hesap 2/);
  assert.ok(!/uzun içerik/.test(h));
});

test('gorevSonucu: JSON değilse ya da kimliği yoksa null; kimlik ve kısa alanlar alınır', () => {
  assert.equal(altAjan.gorevSonucu('Hata: kota doldu'), null);
  assert.equal(altAjan.gorevSonucu('{"kime":"Mac"}'), null);
  assert.equal(altAjan.gorevSonucu('{"id":"a b"}'), null);
  assert.deepEqual(altAjan.gorevSonucu('{"id":"t-1","kime":"Gemini","yabanci":"x"}'), { id: 't-1', kime: 'Gemini' });
});

// Havuz: sohbet Bash ile `node yerel/kopru.js havuz ekle … && … havuz dagit` çalıştırır; dagit gönderilenleri gorevId ile yazar.
const bashOlay = (id, command) => motor.cevir({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } })[0];
const bashSonuc = (id, metin, hata = false) => motor.cevir({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: metin, is_error: hata }] } })[0];
const DAGIT_CIKTI = 'Eklendi: h-9 Dil temizliği\n' + JSON.stringify([
  { isci: 'Mac-2', id: 'h-9', baslik: 'Dil temizliği', model: null, gorevId: 'task-71', hesap: 'Hesap 2' },
  { isci: 'Mac-OC', id: 'h-8', baslik: 'Test yaz', model: 'deepseek', gorevId: 'task-72', hesap: 'opencode' },
], null, 2);

test('havuz dagit: Bash sonucu satır açar, görev yoklaması bitirir, yeşil tik ve solma; hata satırı kalır', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  const ids = new Set(), isciIds = new Set();
  const arac = bashOlay('b1', 'cd ~/cihaz-koprusu && node yerel/kopru.js havuz ekle --kime Mac-2 --baslik "Dil temizliği" --metin-dosya /tmp/a.txt && node yerel/kopru.js havuz dagit');
  assert.deepEqual(arac.isci, { kim: 'Mac-2', is: 'Dil temizliği' });
  altAjan.isaretle(arac, ids, isciIds);
  D.isciOlayUygula(d, arac, 0);
  const ae = altAjan.isaretle(bashSonuc('b1', DAGIT_CIKTI), ids, isciIds);
  assert.equal(ae.gorev, undefined);
  assert.deepEqual(ae.havuz, [{ id: 'task-71', kime: 'Mac-2', is: 'Dil temizliği', hesap: 'Hesap 2', kayit: 'h-9' }, { id: 'task-72', kime: 'Mac-OC', is: 'Test yaz', model: 'deepseek', hesap: 'opencode', kayit: 'h-8' }]);
  assert.deepEqual(ae.eklenen, ['h-9']);
  delete ae.eklenen; // bu test yalnız dağıtımı sınar (eşleme aşağıda)
  D.isciOlayUygula(d, ae, 100);
  let h = D.gorunum(d, { t, simdi: 1000 });
  assert.equal(say(h, 'isci-satir suren'), 2);
  assert.match(h, /Mac-2/); assert.match(h, /Dil temizliği/); assert.match(h, /Hesap 2/); assert.match(h, /Mac-OC/); assert.match(h, /deepseek/);
  // Yoklama: işçi gerçek modeli bildirir, sonra biri biter, öbürü hata verir.
  D.gorevleriUygula(d, [{ id: 'task-71', durum: 'basladi', model: 'claude-sonnet-4-6' }], 2000);
  assert.equal(d.liste[0].k.model, 'claude-sonnet-4-6');
  D.gorevleriUygula(d, [{ id: 'task-71', durum: 'bitti' }, { id: 'task-72', durum: 'hata' }], 5000);
  h = D.gorunum(d, { t, simdi: 5500 });
  assert.match(h, /class="isci-satir bitti"/); assert.match(h, /<svg[^>]*class="simge"/); assert.match(h, /class="isci-satir hata" data-kapat="b1:task-72"/);
  assert.equal(D.solanlariAyikla(d, 8000).liste.length, 1, 'yeşil satır 3 sn sonra düşer, hata satırı kalır');
  D.isciKapat(d, 'b1:task-72');
  assert.equal(D.gorunum(d, { t, simdi: 9000 }), '');
});

test('havuz: künyesiz `havuz dagit` de izlenir; ilgisiz Bash, planla ve hatalı çıktı satır açmaz', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  const ids = new Set(), isciIds = new Set();
  const uygula = (id, command, metin, hata) => {
    const a = bashOlay(id, command); altAjan.isaretle(a, ids, isciIds); D.isciOlayUygula(d, a, 0);
    const ae = altAjan.isaretle(bashSonuc(id, metin, hata), ids, isciIds); D.isciOlayUygula(d, ae, 10); return ae;
  };
  // İlgisiz Bash: çıktısı aynı JSON olsa da izlenmez.
  assert.equal(uygula('b2', 'cat /tmp/dagit.json', DAGIT_CIKTI).havuz, undefined);
  // planla: gorevId yok (henüz gönderilmedi).
  assert.equal(uygula('b3', 'node yerel/kopru.js havuz planla', '[{"isci":"Mac-2","id":"h-1","baslik":"x","model":"varsayılan"}]').havuz, undefined);
  // Hata dönen komut.
  uygula('b4', 'node yerel/kopru.js havuz dagit', DAGIT_CIKTI.replace(/^Eklendi.*\n/, ''), true);
  assert.equal(d.liste.length, 0);
  // Künyesiz dagit: satırlar çıktıdan.
  const ae = uygula('b5', 'kopru havuz dagit', '[\n  {"isci":"Mac-OC","id":"h-2","baslik":"Rapor","model":"gpt-5","gorevId":"task-80"}\n]');
  assert.deepEqual(ae.havuz, [{ id: 'task-80', kime: 'Mac-OC', is: 'Rapor', model: 'gpt-5', kayit: 'h-2' }]);
  assert.match(D.gorunum(d, { t, simdi: 100 }), /Mac-OC/);
  // Gizli işçinin (varsayılan Codex) satırı görünmez.
  const gz = D.yeniIsciler(); gz.liste.push({ id: 'g1', tur: 'gorev', durum: 'suren', bas: 0, k: { kim: 'Mac-CX', is: 'x' } });
  assert.equal(D.gorunum(gz, { t, simdi: 100 }), '');
  assert.equal(altAjan.havuzSonucu('[]'), null);
  assert.equal(altAjan.havuzSonucu('Hata: kota doldu'), null);
  assert.equal(altAjan.havuzSonucu('[{"isci":"Mac-2","gorevId":"a b"}]'), null);
});

test('havuz: dagit başka sohbetlerin işlerini de gönderse yalnız bu sohbetin eklediği işler görünür', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  const ids = new Set(), isciIds = new Set();
  const uygula = (id, command, metin, hata) => {
    const a = bashOlay(id, command); altAjan.isaretle(a, ids, isciIds); D.isciOlayUygula(d, a, 0);
    D.isciOlayUygula(d, altAjan.isaretle(bashSonuc(id, metin, hata), ids, isciIds), 10);
  };
  // Önce ayrı bir `havuz ekle` (aynı oturum), sonra dagit; h-8 başka sohbetten bekleyen iş.
  uygula('e1', 'node yerel/kopru.js havuz ekle --baslik "Dil temizliği" --metin-dosya /tmp/a.txt', 'Eklendi: h-9 Dil temizliği');
  assert.equal(d.liste.length, 0, 'ekleme satır açmaz');
  uygula('e2', 'node yerel/kopru.js havuz dagit', DAGIT_CIKTI.replace(/^Eklendi.*\n/, ''));
  assert.deepEqual(d.liste.map(i => i.gorevId), ['task-71']);
  // Dagit hata dönse de (`ekle && dagit`) ekleme sayılır.
  uygula('e3', 'kopru havuz ekle --baslik x --metin-dosya /tmp/b.txt && kopru havuz dagit', 'Eklendi: h-7 x\nHata: kota', true);
  assert.ok(d.eklenen.has('h-7'));
  // Sohbet hiç eklemediyse eşleme kurulamaz: gönderilenlerin hepsi görünür (eski davranış).
  const d2 = D.yeniIsciler();
  for (const e of [bashOlay('e4', 'kopru havuz dagit'), bashSonuc('e4', DAGIT_CIKTI.replace(/^Eklendi.*\n/, ''))]) D.isciOlayUygula(d2, altAjan.isaretle(e, ids, isciIds), 0);
  assert.deepEqual(d2.liste.map(i => i.gorevId), ['task-71', 'task-72']);
  assert.deepEqual(altAjan.havuzEklenen('Eklendi: h-1 a\nUyarı\nEklendi: h-2 b'), ['h-1', 'h-2']);
  assert.equal(altAjan.havuzEklenen('Eklendi:'), null);
});

test('geçmişten yükleme: gönderilen görev/havuz satırı yoklamaya dek gizli; sürüyorsa döner, bitmişse ya da listede yoksa düşer', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  // ana.js gecmis: tek isciler kümesiyle işaretlenir; dökümde araç sonucu metni de vardır.
  const ids = new Set(), isciIds = new Set();
  const olaylar = [
    bashOlay('h1', 'kopru havuz ekle --baslik "Dil temizliği" --metin-dosya /tmp/a.txt && kopru havuz dagit'),
    bashSonuc('h1', DAGIT_CIKTI.replace('Eklendi: h-9 Dil temizliği', 'Eklendi: h-9 Dil temizliği\nEklendi: h-8 Test yaz')),
    GOREV('g1'), { tur: 'arac-sonuc', id: 'g1', hata: false, metin: '{"id":"task-60","kime":"Gemini"}' },
    GOREV('g2'), { tur: 'arac-sonuc', id: 'g2', hata: false, metin: '{"id":"task-50","kime":"Gemini"}' },
  ].map(e => altAjan.isaretle(e, ids, isciIds));
  for (const e of olaylar) D.isciOlayUygula(d, e, 100000, { gecmis: true });
  assert.equal(d.liste.length, 4);
  assert.equal(D.gorunum(d, { t, simdi: 100000 }), '', 'yoklamadan önce uydurma sürüyor yok');
  const b = D.durumIsciler({ t, ayar: () => 'adimlar', simdi: () => 100000 });
  assert.equal(b.gorevIzleniyor({ arkaIsci: d }), true, 'yoklama gizli satırlar için de çalışır');
  // task-71 sürüyor, task-72 bitmiş, task-60 hata vermiş; task-50 son 24 saatin listesinde yok.
  D.gorevleriUygula(d, [{ id: 'task-71', durum: 'basladi', olusma: 40000 }, { id: 'task-72', durum: 'bitti' }, { id: 'task-60', durum: 'hata' }], 104000);
  assert.deepEqual(d.liste.map(i => [i.gorevId, i.durum]), [['task-71', 'suren']]);
  const h = D.gorunum(d, { t, simdi: 104000 });
  assert.equal(say(h, 'isci-satir suren'), 1); assert.match(h, /Dil temizliği/); assert.match(h, /1 dk 4 sn/, 'süre görevin oluşmasından');
  // Sonraki yoklamada biterse canlı satır gibi yeşil tikle düşer.
  D.gorevleriUygula(d, [{ id: 'task-71', durum: 'bitti' }], 110000);
  assert.match(D.gorunum(d, { t, simdi: 110500 }), /class="isci-satir bitti"/);
});

test('havuz: sade ayarında satır açılmaz ve yoklama izlemez', async () => {
  const D = await yukle();
  const b = D.durumIsciler({ t, ayar: () => 'sade', simdi: () => 0 });
  const g = {};
  b.olay(g, { tur: 'arac', id: 'b6', ad: 'Bash', isci: {} });
  b.olay(g, { tur: 'arac-sonuc', id: 'b6', havuz: [{ id: 'task-90', kime: 'Mac-2', is: 'x' }] });
  assert.equal(b.html(g), ''); assert.equal(b.gorevIzleniyor(g), false);
});

// Gerçek döküm (2. tur): Agent girdisinde run_in_background YOK; arka plan olduğu yalnız sonuçtaki async_launched'dan bilinir.
const ASENKRON = id => ({ tur: 'arac-sonuc', id, hata: false, alt: { durum: 'arka', ajan: 'af772c3b21f354b9c' } });
const TN = (id, durum = 'bitti') => ({ tur: 'alt-bitti', id, durum });

test('canlı akış: run_in_background yazmayan Agent, async_launched sonucuyla satır olur; tur/⌘R/yeni tur silmez; task_notification bitirir', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, AGENT('a1', false), 1000);
  assert.equal(d.liste.length, 0, 'sonuç gelene dek ön plan sayılır');
  D.isciOlayUygula(d, ASENKRON('a1'), 1100);
  D.isciOlayUygula(d, { tur: 'bitti' }, 2000);
  D.isciOlayUygula(d, { tur: 'basladi' }, 3000); // yeni tur
  D.isciOlayUygula(d, { tur: 'bitti' }, 4000);
  assert.deepEqual(d.liste.map(i => [i.id, i.durum]), [['a1', 'suren']]);
  D.isciOlayUygula(d, TN('a1'), 5000);
  assert.equal(d.liste[0].durum, 'bitti');
});

test('ön plan Agent (sonuç async değil) satır açmaz; adaylar sonuçla temizlenir', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, AGENT('f1', false), 1);
  D.isciOlayUygula(d, { tur: 'arac-sonuc', id: 'f1', alt: { durum: 'bitti' } }, 2);
  assert.equal(d.liste.length, 0); assert.equal(d.adayi.size, 0);
});

test('geçmişten yükleme: bitiş yoksa (durdu) süreç canlıysa satır, değilse yok; task_notification ile bitmişse yok', async () => {
  const D = await yukle();
  const dizi = son => [AGENT('g1', false), son, ASENKRON('g1')];
  const durdu = { tur: 'alt-bitti', id: 'g1', durum: 'durdu', sure: 4000 };
  const uygula = (olaylar, opt) => { const d = D.yeniIsciler(); for (const e of olaylar) D.isciOlayUygula(d, e, 10000, opt); return d.liste.map(i => [i.id, i.durum]); };
  assert.deepEqual(uygula(dizi(durdu), { gecmis: true, canli: true }), [['g1', 'suren']]);
  assert.deepEqual(uygula(dizi(durdu), { gecmis: true }), [], 'süreç yoksa uydurma sürüyor yok');
  assert.deepEqual(uygula([...dizi(durdu), TN('g1')], { gecmis: true, canli: true }), [], 'bitiş haberi varsa satır yok');
});

test('gecmisiZenginlestir: async_launched sonucu olan Agent için de alt-bitti üretilir', () => {
  const olaylar = [AGENT('z1', false), ASENKRON('z1')];
  const harita = { arac: new Map([['z1', { dosya: '/yok.jsonl' }]]), ajan: new Map() };
  const fsm = { readFileSync: () => '', statSync: () => ({ mtimeMs: 0 }), existsSync: () => true };
  const s = altAjan.gecmisiZenginlestir(olaylar, harita, () => '', { fsm });
  assert.ok(s.some(e => e.tur === 'alt-bitti' && e.id === 'z1'));
});

test('ana oturum satırı: tur başlayınca var, bitince yok; model oturumun gerçek modelinden; sade ayarında hiç yok', async () => {
  const D = await yukle();
  let simdi = 1000, ayar = 'adimlar';
  const a = D.durumIsciler({ t: (k, v) => (k === 'masaustu.sohbet.isci_ana' ? 'Ana oturum' : t(k, v)), ayar: () => ayar, hesapAdi: () => 'Mac-2', simdi: () => simdi });
  const g = { mesgul: false };
  assert.equal(a.html(g), '', 'tur yokken alan boş');
  a.olay(g, { tur: 'basladi', model: 'claude-opus-5-5' });
  g.mesgul = true; simdi = 4000;
  let h = a.html(g);
  assert.match(h, /Arka planda çalışıyor/); assert.match(h, /Ana oturum/); assert.match(h, /opus 5\.5/); assert.match(h, /Mac-2/);
  assert.match(h, /class="isci-satir suren"/);
  g.mesgul = false;
  assert.equal(a.html(g), '', 'tur bitince satır kalkar');
  g.mesgul = true; simdi = 5000;
  assert.match(a.html(g), /Ana oturum/); assert.match(a.html(g), /0 sn|0,0 sn|\b0 sn/);
  ayar = 'sade';
  assert.equal(a.html(g), '', 'sade ayarında alan hiç görünmez');
});

test('ana oturum satırı: model bilinmiyorsa etiket boş, işçi satırı yine ayrı kalır', async () => {
  const D = await yukle();
  const a = D.durumIsciler({ t, ayar: () => 'adimlar', simdi: () => 1000 });
  const g = { mesgul: true };
  a.olay(g, AGENT('x1'));
  const h = a.html(g);
  assert.equal(say(h, 'class="isci-satir'), 2); assert.ok(!/class="rozet"/.test(h.split('isci-satir')[1]));
  g.mesgul = false;
  assert.equal(say(a.html(g), 'class="isci-satir'), 1, 'alt ajan tur bitince kalır');
});

test('ana oturum modeli: yeni turda eski model görünmez; tur bitince model temizlenir', async () => {
  const D = await yukle();
  let simdi = 1000;
  const a = D.durumIsciler({ t: (k, v) => (k === 'masaustu.sohbet.isci_ana' ? 'Ana oturum' : t(k, v)), ayar: () => 'adimlar', simdi: () => simdi });
  const g = { mesgul: false };
  a.olay(g, { tur: 'basladi', model: 'claude-opus-5-5' });
  g.mesgul = true;
  assert.match(a.html(g), /opus 5\.5/);
  a.olay(g, { tur: 'bitti' }); g.mesgul = false;
  assert.equal(g.anaModel, null, 'tur bitince model temizlenir');
  a.olay(g, { tur: 'basladi' }); g.mesgul = true; simdi = 2000;
  const h = a.html(g);
  assert.match(h, /Ana oturum/); assert.ok(!/opus/.test(h), 'modelsiz yeni turda eski model çıkmaz');
});

test('ana oturum süresi: tur bitince sade ayarında da sıfırlanır; sonraki tur eskiden saymaz', async () => {
  const D = await yukle();
  let simdi = 1000, ayar = 'adimlar';
  const a = D.durumIsciler({ t: (k, v) => (k === 'masaustu.sohbet.isci_ana' ? 'Ana oturum' : t(k, v)), ayar: () => ayar, simdi: () => simdi });
  const g = { mesgul: true };
  a.html(g);
  assert.equal(g.anaBas, 1000, 'tur başlangıcı tutulur');
  g.mesgul = false; ayar = 'sade'; simdi = 5000;
  a.html(g);
  assert.equal(g.anaBas, null, 'tur sürmüyorsa sade ayarında da sıfırlanır');
  ayar = 'adimlar'; g.mesgul = true; simdi = 9000;
  const h = a.html(g);
  assert.match(h, />0 sn</, 'yeni tur 0 sn ile başlar');
});

test('izin reddiyle hiç başlamayan arka plan ajanı "sürüyor" kalmaz; başlayan ajan kalır', async () => {
  const D = await yukle(); const d = D.yeniIsciler();
  D.isciOlayUygula(d, AGENT('r1'), 0);
  D.isciOlayUygula(d, { tur: 'arac-sonuc', id: 'r1', hata: true, metin: 'Permission for this action was denied' }, 100);
  assert.equal(d.liste.length, 0, 'reddedilen başlatma listeden düşer');
  D.isciOlayUygula(d, AGENT('r2'), 0);
  D.isciOlayUygula(d, { tur: 'arac-sonuc', id: 'r2', hata: false, alt: { durum: 'arka', ajan: 'a0123456789abcdef' } }, 100);
  assert.equal(d.liste.length, 1, 'arka planda başlayan ajan kalır');
  assert.equal(d.liste[0].durum, 'suren');
});
