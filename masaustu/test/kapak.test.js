// Kütüphane kapakları (sunucu/public/kapak.js, kapak-cizim.js) ve sanal ızgara yerleşimi (arayuz/bilesen/sanal-izgara.js):
// aynı belge hep aynı kapak, uzun ad satırlara bölünüp kırpılır, renk ailesi kategoriden, çizim DOM'suz üretilir.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const PUBLIC = path.join(__dirname, '..', '..', 'sunucu', 'public');
const kapak = () => import(pathToFileURL(path.join(PUBLIC, 'kapak.js')).href);
const cizim = () => import(pathToFileURL(path.join(PUBLIC, 'kapak-cizim.js')).href);
const sanal = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'sanal-izgara.js')).href);

test('kapak deterministik: aynı kategori + ad aynı model ve aynı HTML; boyut/tarih modeli değiştirmez', async () => {
  const { kapakModeli } = await kapak();
  const { kapakHtml } = await cizim();
  const k = { kategori: 'Hafıza', ad: 'ev/dolap-luca-fatura-kesme', boyut: 1834, guncel: 1792305406907 };
  const a = kapakModeli(k), b = kapakModeli({ ...k, boyut: 99, guncel: 1 });
  assert.deepEqual(a, b);
  for (const yon of ['dergi', 'kitap', 'blok']) assert.equal(kapakHtml(a, { yon, tur: 'Hafıza' }), kapakHtml(kapakModeli(k), { yon, tur: 'Hafıza' }));
  // Bilinen değerler: karma ya da kurallar değişirse bütün kapaklar değişir; bu test bunu yakalar.
  assert.equal(a.tohum, kapakModeli({ kategori: 'Hafıza', ad: 'ev/dolap-luca-fatura-kesme' }).tohum);
  assert.equal(a.aile, 'mor');
  assert.equal(a.tur, 'hafiza');
  assert.equal(a.baslik, 'dolap luca fatura kesme');
  assert.equal(a.ust, 'ev');
  assert.match(a.no, /^\d{3}$/);
  // Farklı belge (aynı kategori) farklı tohum ve doku.
  const c = kapakModeli({ kategori: 'Hafıza', ad: 'ev/adim-adim-tek-is' });
  assert.notEqual(c.tohum, a.tohum);
  assert.equal(c.aile, a.aile);
});

test('karma ve rastgele: Node ve tarayıcıda aynı (FNV-1a, mulberry32)', async () => {
  const { karma, rastgele } = await kapak();
  assert.equal(karma(''), 0x811c9dc5);
  assert.equal(karma('a'), 0xe40c292c); // FNV-1a 32 bit bilinen değer
  const r1 = rastgele(42), r2 = rastgele(42);
  for (let i = 0; i < 5; i++) { const x = r1(); assert.equal(x, r2()); assert.ok(x >= 0 && x < 1); }
});

test('uzun ad: en çok 4 satır, satırlar sığar, sonu "…"; tek uzun sözcük harf harf kırılır', async () => {
  const { kapakModeli, satirla, KADEMELER } = await kapak();
  const uzun = kapakModeli({ kategori: "Skill'ler", ad: 'agents/hyperframes-animation · blueprints · çok uzun bir başlık adı ki hiçbir kapağa sığmayacak kadar uzun gerçekten uzun' });
  assert.equal(uzun.boy, 'k');
  assert.equal(uzun.satirlar.length, 4);
  assert.equal(uzun.kesik, true);
  assert.match(uzun.satirlar[3], /…$/);
  assert.equal(uzun.ust, 'hyperframes-animation / blueprints'); // yolun son iki parçası
  const k = KADEMELER.find(x => x.boy === 'k');
  // Satır genişliği tahmini: her satır kademe genişliğini aşmaz (… dahil).
  const { satirlar } = satirla('abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz', { em: 5, satir: 2 });
  assert.equal(satirlar.length, 2);
  assert.ok(satirlar[0].length > 3 && satirlar[0].length < 12);
  assert.match(satirlar[1], /…$/);
  assert.ok(uzun.satirlar.every(s => s.length > 0 && s.length < k.em * 3));
  // Kısa ad büyük kademede, kırpılmadan.
  const kisa = kapakModeli({ kategori: 'Kurallar', ad: 'Kısa rapor' });
  assert.deepEqual([kisa.boy, kisa.kesik, kisa.satirlar], ['b', false, ['Kısa rapor']]);
});

test('ad çözümü: genel dosya adı ve kimlik parçaları başlık olmaz, ek olur', async () => {
  const { adCoz } = await kapak();
  assert.deepEqual(adCoz('gemini/builtin/skills/gm-customizations/SKILL'), { baslik: 'gm customizations', ust: 'builtin / skills', ek: 'SKILL' });
  assert.deepEqual(adCoz('gemini-cli/brain/da14f3b5-a867-4d28-b363-d314fe82fff6/.syste…/content ~0f37'), { baslik: 'brain', ust: 'gemini-cli', ek: 'content ~0f37' });
  assert.deepEqual(adCoz('hyperframes-animation · rules · context-sensitive-cursor'), { baslik: 'context sensitive cursor', ust: 'hyperframes-animation / rules', ek: '' });
  assert.equal(adCoz('').baslik, '—');
});

test('kategori etiketi: Türkçe harf varsa Türkçe, yoksa İngilizce büyütülür', async () => {
  const { kapakModeli } = await kapak();
  assert.equal(kapakModeli({ kategori: '.cline', ad: 'x' }).etiket, '.CLINE');
  assert.equal(kapakModeli({ kategori: 'Hafıza', ad: 'x' }).etiket, 'HAFIZA');
  assert.equal(kapakModeli({ kategori: 'Proje: Defter Uygulaması', ad: 'x' }).etiket, 'PROJE: DEFTER UYGULAMASI');
});

test('renk ailesi kategoriden; tür addan ve kategoriden', async () => {
  const { aileBul, turBul, AILELER, aileRenkleri } = await kapak();
  assert.equal(aileBul("Skill'ler"), 'mavi');
  assert.equal(aileBul("Skill'ler (ikinci hesap)"), 'mavi');
  assert.equal(aileBul('Hafıza (ikinci hesap)'), 'mor');
  assert.equal(aileBul('Proje: Gece Kanalı'), 'yesil');
  assert.equal(aileBul('Planlar'), 'hardal');
  assert.ok(AILELER[aileBul('rastgele-bir-kategori')]);
  assert.equal(aileBul('videos'), aileBul('videos'));
  assert.equal(turBul('Gemini', 'skills/x/SKILL'), 'skill');
  assert.equal(turBul('Uygulamalar', 'vize-rehberi/CLAUDE'), 'talimat');
  assert.equal(turBul('dev', 'agents/aso-specialist'), 'ajan');
  assert.equal(turBul('Belgeler', 'notlar'), 'belge');
  // Her aile koyu ve açık tema tonu verir (light-dark).
  for (const a of Object.keys(AILELER)) for (const v of Object.values(aileRenkleri(a))) assert.match(v, /^light-dark\(oklch\([^)]+\), oklch\([^)]+\)\)$/);
});

test('çizim: metin kaçışlı, üç yön ve mini kapak; CSS her aile ve kademe için', async () => {
  const { kapakModeli, AILELER, KADEMELER } = await kapak();
  const { kapakHtml, kapakCss, dokuArkaplani } = await cizim();
  const m = kapakModeli({ kategori: '<b>x</b>', ad: 'a/"<img>"' });
  const h = kapakHtml(m, { yon: 'dergi', tur: 'Belge', tarih: '1 Eki 2026', boyut: '2 KB' });
  assert.ok(!h.includes('<img>') && !h.includes('<b>x'));
  assert.match(h, /class="kapak k-dergi k-\w+" data-boy="[bok]"/);
  assert.match(kapakHtml(m, { yon: 'kitap' }), /k-sirt/);
  assert.match(kapakHtml(m, { yon: 'blok' }), /k-moduller/);
  assert.match(kapakHtml(m, { mini: true }), /k-mini/);
  const css = kapakCss();
  for (const a of Object.keys(AILELER)) assert.ok(css.includes(`.k-${a}{`));
  for (const k of KADEMELER) assert.ok(css.includes(`[data-boy="${k.boy}"]`));
  assert.match(css, /font-family: 'Geologica'/);
  for (const tip of ['nokta', 'cizgi', 'izgara', 'yay']) assert.ok(dokuArkaplani({ ...m.desen, tip }).includes('var(--k-doku)'));
});

test('sanal ızgara yerleşimi: sütun sayısı genişlikten, başlık + kart satırları, ilk görünür satır', async () => {
  const { yerlesim, ilkSatir, OLCU } = await sanal();
  const ogeler = n => Array.from({ length: n }, (_, i) => ({ id: String(i) }));
  const g = [{ baslik: 'A', ogeler: ogeler(10) }, { baslik: 'B', ogeler: ogeler(3) }, { baslik: 'Boş', ogeler: [] }];
  const iz = yerlesim(g, { mod: 'izgara', genislik: 900 });
  assert.equal(iz.sutun, 4);
  // A: başlık + 3 satır (4+4+2), B: başlık + 1 satır; boş grup atlanır.
  assert.deepEqual(iz.satirlar.map(s => s.tur), ['baslik', 'izgara', 'izgara', 'izgara', 'baslik', 'izgara']);
  assert.equal(iz.satirlar[3].ogeler.length, 2);
  const son = iz.satirlar[iz.satirlar.length - 1];
  assert.equal(iz.toplam, son.y + son.h);
  assert.ok(Math.abs(iz.satirlar[1].h - (iz.kart * 4 / 3 + OLCU.izgara.bosluk)) < 1e-9);
  const li = yerlesim(g, { mod: 'liste', genislik: 900 });
  assert.equal(li.satirlar.length, 2 + 13);
  assert.equal(ilkSatir(li.satirlar, 0), 0);
  assert.equal(ilkSatir(li.satirlar, OLCU.baslik + OLCU.liste.satir * 2 + 1), 3);
  // 1300 belge: yerleşim hızlı ve tek sütunda bile doğru.
  const buyuk = yerlesim([{ baslik: null, ogeler: ogeler(1300) }], { mod: 'izgara', genislik: 100 });
  assert.equal(buyuk.sutun, 1);
  assert.equal(buyuk.satirlar.length, 1300);
});
