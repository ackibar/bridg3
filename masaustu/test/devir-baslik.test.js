// Devir zinciri: devam oturumunun başlığı eski oturumunkidir, listede yalnız en yeni halka görünür (oturumlar.js),
// model başlığı eski başlığı ezmez (oturum-dizini.js baslikUygula), sabit devam oturumuna geçer (oturum-duzen.js devirEsle).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const oturumlar = require('../ana/oturumlar');
const { baslikUygula } = require('../ana/oturum-dizini');
const oturumDuzen = require('../ana/oturum-duzen');

const satir = o => JSON.stringify(o);
const notMesaji = (eski, govde) => `---\noturum: ${eski}\ncwd: /Users/kullanici\ntarih: 2026-10-24\ndurum: acik\n---\n${govde}`;
const dokumMetni = (ilk, ek = []) => [satir({ type: 'user', cwd: '/Users/kullanici', message: { content: ilk } }), ...ek.map(satir)].join('\n') + '\n';
function dokum(kok, id, ilk, { ek = [], zaman } = {}) {
  const d = path.join(kok, '-Users-kullanici');
  fs.mkdirSync(d, { recursive: true });
  const f = path.join(d, `${id}.jsonl`);
  fs.writeFileSync(f, dokumMetni(ilk, ek));
  if (zaman) fs.utimesSync(f, zaman / 1000, zaman / 1000);
  return f;
}
const yamlMi = b => /^(---|oturum:|cwd:|tarih:|durum:)/.test(String(b || '').trim());

test('ozetCikar: YAML ön bilgili ilk mesaj eski oturumun başlığını alır', () => {
  const oz = oturumlar.ozetCikar(dokumMetni(notMesaji('aaa-1', '# Devir: Not başlığı\n## Hedef\nhedef')), {
    eskiOzet: id => (id === 'aaa-1' ? { baslik: 'Rapor arayüzü', ozel: true } : null),
  });
  assert.equal(oz.baslik, 'Rapor arayüzü');
  assert.equal(oz.devam, true);
  assert.equal(oz.onceki, 'aaa-1');
  assert.deepEqual(oz.oncekiler, ['aaa-1']);
  assert.equal(oz.zincirOzel, true);
});

test('ozetCikar: eski bulunamazsa "# Devir:" satırı, o da yoksa "## Hedef" altındaki ilk satır; "---" asla', () => {
  const a = oturumlar.ozetCikar(dokumMetni(notMesaji('yok-1', '# Devir: Premiere reels kurgusu\n\n## Hedef\nbaşka')), { eskiOzet: () => null });
  assert.equal(a.baslik, 'Premiere reels kurgusu');
  const b = oturumlar.ozetCikar(dokumMetni(notMesaji('yok-2', '\n## Hedef\nBridg3 kalan işleri\n\n## Kararlar\n- x')));
  assert.equal(b.baslik, 'Bridg3 kalan işleri');
  assert.equal(b.devam, true);
  // Giriş satırlı biçim (sohbet-devri.js ilk_mesaj): giriş satırı da başlık olmaz.
  const c = oturumlar.ozetCikar(dokumMetni(`Önceki oturumdan devir notu; buradan devam et:\n\n${notMesaji('yok-3', '## Hedef\nAltyazı düzeltmesi')}`));
  assert.equal(c.baslik, 'Altyazı düzeltmesi');
  // Oturum alanı olmayan ön bilgi de her zaman atlanır.
  const d = oturumlar.ozetCikar(dokumMetni('---\ncwd: /x\n---\nAsıl istek'));
  assert.equal(d.baslik, 'Asıl istek');
  assert.equal(d.devam, undefined);
  for (const oz of [a, b, c, d]) { assert.ok(!yamlMi(oz.baslik), oz.baslik); assert.ok(!yamlMi(oz.ilkBaslik)); }
  // Devam oturumunun kendi custom-title'ı (elle ad) yine üstündür.
  const e = oturumlar.ozetCikar(dokumMetni(notMesaji('aaa-1', '# Devir: x'), [{ type: 'custom-title', customTitle: 'Elle ad' }]), { eskiOzet: () => ({ baslik: 'Eski' }) });
  assert.equal(e.baslik, 'Elle ad');
  assert.equal(e.varsayilan, 'Eski');
});

test('zincir A→B→C: listede yalnız C, A\'nın başlığıyla; eski oturumlar silinmez ve oncekiler alanında', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'devir-zincir-'));
  const s = Date.now();
  dokum(kok, 'a1', 'Bridg3 oturum listesi temizliği\nayrıntı', { zaman: s - 30000 });
  dokum(kok, 'b1', notMesaji('a1', '# Devir: B notu'), { zaman: s - 20000 });
  dokum(kok, 'c1', notMesaji('b1', '## Hedef\nC hedefi'), { zaman: s - 10000 });
  dokum(kok, 'z1', 'Başka iş', { zaman: s - 40000 });
  const l = oturumlar.listele({ dizin: kok });
  assert.deepEqual(l.map(o => o.id), ['c1', 'z1']);
  assert.equal(l[0].baslik, 'Bridg3 oturum listesi temizliği');
  assert.deepEqual(l[0].oncekiler, ['b1', 'a1']);
  assert.equal(l[0].kok, 'a1');
  // Dizin taraması bütün halkaları görür; eski dökümler yerinde.
  assert.deepEqual(oturumlar.listele({ dizin: kok, devamGizle: false }).map(o => o.id).sort(), ['a1', 'b1', 'c1', 'z1']);
  assert.ok(oturumlar.bul('a1', kok) && oturumlar.bul('b1', kok));
  // Açılan geçmişin başlığı da aynı.
  assert.equal(oturumlar.gecmis('c1', { dizin: kok }).baslik, 'Bridg3 oturum listesi temizliği');
  // A sonradan yeniden adlandırılırsa C'nin başlığı (bellekte olsa da) güncellenir.
  fs.appendFileSync(oturumlar.bul('a1', kok), satir({ type: 'custom-title', customTitle: 'Liste sadeleştirme' }) + '\n');
  fs.utimesSync(oturumlar.bul('a1', kok), (s - 30000) / 1000, (s - 30000) / 1000);
  const l2 = oturumlar.listele({ dizin: kok });
  assert.equal(l2[0].baslik, 'Liste sadeleştirme');
  assert.equal(l2[0].zincirOzel, true);
});

test('zincir: eski halka bulunamazsa notun başlığı; döngü sonsuza gitmez', () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'devir-zincir-'));
  const s = Date.now();
  dokum(kok, 'b2', notMesaji('silinmis', '# Devir: B kendi notu'), { zaman: s - 20000 });
  dokum(kok, 'c2', notMesaji('b2', '# Devir: C notu'), { zaman: s - 10000 });
  dokum(kok, 'x1', notMesaji('y1', '# Devir: X'), { zaman: s - 5000 });
  dokum(kok, 'y1', notMesaji('x1', '# Devir: Y'), { zaman: s - 6000 });
  const l = oturumlar.listele({ dizin: kok });
  const c = l.find(o => o.id === 'c2');
  assert.equal(c.baslik, 'B kendi notu');
  assert.ok(!l.some(o => o.id === 'b2'));
  for (const o of l) assert.ok(o.baslik && !yamlMi(o.baslik));
});

test('baslikUygula: devam oturumu kendi satırıdır; kökün başlığı ona yazılmaz, elle ad korunur', () => {
  const satirlar = [
    { id: 'c1', devam: true, kok: 'a1', baslik: 'Eski ilk mesaj', varsayilan: 'Eski ilk mesaj', ilkBaslik: 'Eski ilk mesaj' },
    { id: 'c2', devam: true, kok: 'a2', baslik: 'Elle ad', varsayilan: 'Elle ad', zincirOzel: true },
    { id: 'c3', devam: true, kok: 'a3', baslik: 'Eski', varsayilan: 'Eski' },
  ];
  const index = {
    c1: { baslik: 'Devam modeli', kelimeler: ['a', 'b'] }, a1: { baslik: 'Kök modeli' },
    c2: { baslik: 'Model' }, a2: { baslik: 'Kök' },
    c3: { baslik: 'Kendi modeli' },
  };
  const r = baslikUygula(satirlar, index);
  assert.equal(r[0].baslik, 'Devam modeli', 'kök başlığı aktarılmaz');
  assert.equal(r[0].baslikTur, 'model');
  assert.deepEqual(r[0].kelimeler, ['a', 'b']);
  assert.equal(r[2].baslik, 'Kendi modeli');
});

test('devirEsle: eski oturumun sabiti (sırasıyla), etiketi ve grubu devam oturumuna geçer', () => {
  const k = { sabitler: ['x', 'a1', 'y'], etiketler: { b1: ['mavi'] }, gruplar: [{ id: 'g1', ad: 'İş' }], oturumGrubu: { a1: 'g1' } };
  const { duzen, tasinan } = oturumDuzen.devirEsle(k, [{ yeni: 'c1', eskiler: ['b1', 'a1'] }]);
  assert.deepEqual(duzen.sabitler, ['x', 'c1', 'y']);
  assert.deepEqual(duzen.etiketler, { c1: ['mavi'] });
  assert.deepEqual(duzen.oturumGrubu, { c1: 'g1' });
  assert.deepEqual(tasinan, ['c1']);
  // Taşınacak bir şey yoksa dosyaya dokunulmaz.
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'duzen-'));
  assert.deepEqual(oturumDuzen.devirTasi(dizin, [{ yeni: 'c9', eskiler: ['a9'] }], 'yerel'), []);
  assert.equal(fs.existsSync(path.join(dizin, 'oturum-duzen.json')), false);
  oturumDuzen.degistir(dizin, { tur: 'sabitle', oturum: 'a9', acik: true }, 'yerel');
  assert.deepEqual(oturumDuzen.devirTasi(dizin, [{ yeni: 'c9', eskiler: ['a9'] }], 'yerel'), ['c9']);
  assert.deepEqual(oturumDuzen.oku(dizin, 'yerel').sabitler, ['c9']);
});
