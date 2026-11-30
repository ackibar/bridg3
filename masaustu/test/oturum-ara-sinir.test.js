const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ara, katla, parcaCikar, mesajlar, _onbellek } = require('../ana/oturum-ara');

const AZAMI_SATIR = 512 * 1024;
const AZAMI_MESAJ = 20000;
const AZAMI_OTURUM_METNI = 4 * 1024 * 1024;

const satir = o => `${JSON.stringify(o)}\n`;
const ben = (m, uuid) => ({ type: 'user', ...(uuid ? { uuid } : {}), message: { role: 'user', content: m } });
const asistan = (m, uuid) => ({ type: 'assistant', ...(uuid ? { uuid } : {}), message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: m }] } });

function gecici(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ara-sinir-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}
function dosya(d, id, icerik) {
  const f = path.join(d, `${id}.jsonl`);
  fs.writeFileSync(f, icerik);
  return f;
}
const oturum = (id, dosyaYolu) => ({ id, dosya: dosyaYolu });

test('katla: boş, null ve sayısal girdiler metne çevrilir', () => {
  assert.equal(katla(), '');
  assert.equal(katla(null), '');
  assert.equal(katla(undefined), '');
  assert.equal(katla(0), '0');
  assert.equal(katla(false), 'false');
  assert.equal(katla(NaN), 'nan');
});

test('katla: Türkçe harf ve aksan sınırları', () => {
  assert.equal(katla('I'), 'i');
  assert.equal(katla('İ'), 'i');
  assert.equal(katla('ı'), 'i');
  assert.equal(katla('IŞIK ılık İİ'), 'isik ilik ii');
  assert.equal(katla('ÇĞÖŞÜÂçğöşüâ'), 'cgosuacgosua');
  assert.equal(katla('ß'), 'ß');
  assert.equal(katla('ẞ'), 'ß');
  assert.equal(katla('  A\tB\nC  '), '  a\tb\nc  ');
});

test('katla: her karakter için uzunluk korunur', () => {
  for (const m of ['', 'IŞIK ılık İnce', 'Çağrı ÖĞÜŞ âşık', 'Ünicode 漢字 😀 ß', 'a\u0307 İ\u0307', '👩‍👩‍👧‍👦', 'ẞ ǅ ǰ']) {
    assert.equal(katla(m).length, m.length, m);
  }
  assert.equal(katla('😀'), '😀');
  assert.equal(katla('漢字'), '漢字');
});

test('parcaCikar: kısa metinde ve tam sınırlarda üç nokta yok', () => {
  assert.equal(parcaCikar('kısa', 0, 4), 'kısa');
  assert.equal(parcaCikar('', 0, 0), '');
  const metin = 'a'.repeat(120);
  assert.equal(parcaCikar(metin, 28, 1).startsWith('…'), false, 'tam 28 önce sınırı');
  assert.equal(parcaCikar(metin, 29, 1).startsWith('…'), true);
  const son = 'b'.repeat(10 + 3 + 70);
  assert.equal(parcaCikar(son, 10, 3).endsWith('…'), false, 'tam son sınırı');
  assert.equal(parcaCikar(`${son}b`, 10, 3).endsWith('…'), true);
});

test('parcaCikar: boşluklar sadeleşir, sıfır pencere ve sınır dışı konum', () => {
  assert.equal(parcaCikar('  a\n\tb  ', 0, 1), 'a b');
  assert.equal(parcaCikar('0123456789', 3, 3, { once: 0, sonra: 0 }), '…345…');
  assert.equal(parcaCikar('abc', 5, 1, { once: 0, sonra: 0 }), '…');
  assert.equal(parcaCikar('abc', -2, 1), 'abc');
  assert.equal(parcaCikar('abcdef', 6, 0), 'abcdef');
});

test('mesajlar: eksik dosya boş döner ve önbelleğe yazılmaz', async t => {
  const d = gecici(t);
  const f = path.join(d, 'yok.jsonl');
  assert.deepEqual(await mesajlar(f), []);
  assert.equal(_onbellek.has(f), false);
});

test('mesajlar: yarım son satır yeni satır gelene kadar okunmaz', async t => {
  const d = gecici(t);
  const f = path.join(d, 'yarim.jsonl');
  const ikinci = JSON.stringify(ben('İKİNCİ', 'u2'));
  fs.writeFileSync(f, satir(ben('BİRİNCİ', 'u1')) + ikinci.slice(0, 10));
  assert.deepEqual((await mesajlar(f)).map(m => m.metin), ['BİRİNCİ']);
  fs.appendFileSync(f, ikinci.slice(10) + '\n');
  assert.deepEqual((await mesajlar(f)).map(m => m.metin), ['BİRİNCİ', 'İKİNCİ']);
});

test('mesajlar: yalnız yarım satır içeren dosya boştur', async t => {
  const d = gecici(t);
  const f = dosya(d, 'sadece-yarim', JSON.stringify(ben('YARIM', 'u1')).slice(0, 20));
  assert.deepEqual(await mesajlar(f), []);
  assert.equal(_onbellek.get(f).konum, 0);
});

test('mesajlar: değişmeyen dosyada aynı dizi döner', async t => {
  const d = gecici(t);
  const f = dosya(d, 'ayni', satir(ben('AYNI', 'u1')));
  const a = await mesajlar(f);
  const b = await mesajlar(f);
  assert.strictEqual(a, b);
});

test('mesajlar: büyüme eklenen kısmı okur, küçülme önbelleği sıfırlar', async t => {
  const d = gecici(t);
  const f = dosya(d, 'buyu', satir(ben('BİR', 'u1')));
  await mesajlar(f);
  fs.appendFileSync(f, satir(ben('İKİ', 'u2')));
  assert.deepEqual((await mesajlar(f)).map(m => m.metin), ['BİR', 'İKİ']);
  fs.writeFileSync(f, satir(ben('BİR', 'u1')));
  assert.deepEqual((await mesajlar(f)).map(m => m.metin), ['BİR']);
  assert.equal(_onbellek.get(f).mesajlar.length, 1);
});

test.todo('mesajlar: aynı boyutta değişen döküm yeniden okunmuyor (boyut aynı, mtime değişik) — üretim kodu düzeltilmeli');

function tamSatir(hedef, metinBas) {
  const o = ben(metinBas, 'u1');
  const fark = hedef - JSON.stringify(o).length;
  assert.ok(fark >= 0);
  o.message.content = metinBas + 'x'.repeat(fark);
  const s = JSON.stringify(o);
  assert.equal(s.length, hedef);
  return s;
}

test('mesajlar: satır sınırında tam uzunluk okunur, bir fazlası atlanır', async t => {
  const d = gecici(t);
  const tam = dosya(d, 'tam', `${tamSatir(AZAMI_SATIR, 'KENAR')}\n`);
  const fazla = dosya(d, 'fazla', `${tamSatir(AZAMI_SATIR + 1, 'FAZLA')}\n`);
  const l = await mesajlar(tam);
  assert.equal(l.length, 1);
  assert.ok(l[0].metin.startsWith('KENAR'));
  assert.equal(l[0].metin.length, AZAMI_MESAJ);
  assert.deepEqual(await mesajlar(fazla), []);
  assert.equal((await ara('kenar', [oturum('tam', tam)])).length, 1);
});

test('mesajlar: satır sınırı bayt değil karakter sayar', async t => {
  const d = gecici(t);
  const f = dosya(d, 'cok-bayt', satir(ben('Ş'.repeat(300000), 'u1')));
  assert.ok(fs.statSync(f).size > AZAMI_SATIR, 'baytça sınırın üstünde');
  const l = await mesajlar(f);
  assert.equal(l.length, 1);
  assert.equal(l[0].metin.length, AZAMI_MESAJ);
});

test('mesajlar: mesaj metni tam 20000 karakterde kesilir', async t => {
  const d = gecici(t);
  const tam = dosya(d, 'metin-tam', satir(ben('a'.repeat(AZAMI_MESAJ - 5) + 'KENAR', 'u1')));
  const fazla = dosya(d, 'metin-fazla', satir(ben('a'.repeat(AZAMI_MESAJ - 4) + 'KENAR', 'u2')));
  const l = await mesajlar(tam);
  assert.equal(l[0].metin.length, AZAMI_MESAJ);
  assert.ok(l[0].katli.endsWith('kenar'));
  const l2 = await mesajlar(fazla);
  assert.equal(l2[0].metin.length, AZAMI_MESAJ);
  assert.equal(l2[0].katli.includes('kenar'), false);
});

test('mesajlar: oturum metni sınırında eşitlik geçerli, sonraki mesaj okunmaz', async t => {
  const d = gecici(t);
  const dolgu = 'x'.repeat(AZAMI_MESAJ);
  const satirlar = [];
  for (let i = 0; i < 209; i++) satirlar.push(satir(asistan(dolgu, `d${i}`)));
  const kalan = AZAMI_OTURUM_METNI - 209 * AZAMI_MESAJ;
  satirlar.push(satir(asistan('TAMSINIR' + 'z'.repeat(kalan - 8), 'tam')));
  satirlar.push(satir(asistan('ESITSONRASI', 'esit')));
  satirlar.push(satir(asistan('GORUNMEZ', 'son')));
  const f = dosya(d, 'birikim', satirlar.join(''));
  const l = await mesajlar(f);
  assert.equal(l.length, 211);
  assert.equal((await ara('tamsinir', [oturum('birikim', f)])).length, 1);
  assert.equal((await ara('esitsonrasi', [oturum('birikim', f)])).length, 1);
  assert.deepEqual(await ara('gorunmez', [oturum('birikim', f)]), []);
});

test('mesajlar: yalnız kullanıcı ve asistan metinleri taranır', async t => {
  const d = gecici(t);
  const f = dosya(d, 'suz', [
    satir({ type: 'system', subtype: 'init', session_id: 'x' }),
    satir({ type: 'assistant', isSidechain: true, uuid: 's', message: { content: [{ type: 'text', text: 'YANZINCIR' }] } }),
    satir({ type: 'user', isReplay: true, uuid: 'r', message: { content: 'YANKI' } }),
    satir({ type: 'user', uuid: 'a', parent_tool_use_id: 't1', message: { content: [{ type: 'text', text: 'ALTAAJAN' }] } }),
    satir({ type: 'user', uuid: 't', message: { content: [{ type: 'tool_result', content: 'ARACSONUCU' }] } }),
    satir({ type: 'assistant', uuid: 'h', message: { content: [{ type: 'thinking', thinking: 'DUSUNCE' }] } }),
    'bozuk json\n',
    '\n',
    satir(asistan('GÖRÜNÜR', 'm')),
  ].join(''));
  assert.deepEqual((await mesajlar(f)).map(m => m.metin), ['GÖRÜNÜR']);
  for (const q of ['yanzincir', 'yanki', 'altaajan', 'aracsonucu', 'dusunce', 'bozuk']) {
    assert.deepEqual(await ara(q, [oturum('suz', f)]), [], q);
  }
});

test('mesajlar: araç sonucuyla aynı satırdaki kullanıcı metni taranır', async t => {
  const d = gecici(t);
  const f = dosya(d, 'karisik', satir({ type: 'user', uuid: 'k1', message: { content: [
    { type: 'tool_result', tool_use_id: 't1', content: 'gizli' },
    { type: 'text', text: 'KARIŞIK METİN' },
  ] } }));
  assert.deepEqual((await mesajlar(f)).map(m => [m.metin, m.ben]), [['KARIŞIK METİN', true]]);
  assert.deepEqual(await ara('gizli', [oturum('karisik', f)]), []);
  assert.equal((await ara('karisik', [oturum('karisik', f)]))[0].uuid, 'k1');
});

test('mesajlar: CRLF ve çok baytlı karakterler iki parçada yazılsa da okunur', async t => {
  const d = gecici(t);
  const f = path.join(d, 'crlf.jsonl');
  fs.writeFileSync(f, JSON.stringify(ben('İLK SATIR', 'u1')) + '\r\n');
  assert.deepEqual((await mesajlar(f)).map(m => m.metin), ['İLK SATIR']);
  const ikinci = JSON.stringify(ben('ŞİMDİ 😀', 'u2')) + '\r\n';
  const kes = Math.floor(ikinci.length / 2);
  fs.appendFileSync(f, ikinci.slice(0, kes));
  assert.deepEqual((await mesajlar(f)).map(m => m.metin), ['İLK SATIR']);
  fs.appendFileSync(f, ikinci.slice(kes));
  assert.deepEqual((await mesajlar(f)).map(m => m.metin), ['İLK SATIR', 'ŞİMDİ 😀']);
});

test('ara: boş sorgu ve sınır azami değerleri', async t => {
  const d = gecici(t);
  const f = dosya(d, 'sorgu', satir(ben('FİYAT TABLOSU 750', 'u1')));
  const l = [oturum('sorgu', f)];
  for (const q of ['', ' ', '\n\t', null, undefined]) assert.deepEqual(await ara(q, l), [], String(q));
  assert.deepEqual(await ara('fiyat', l, { azami: 0 }), []);
  assert.deepEqual(await ara('fiyat', l, { azami: -1 }), []);
  assert.equal((await ara('fiyat', l, { azami: 1 })).length, 1);
  assert.equal((await ara('  FİYAT   TABLOSU ', l)).length, 1);
});

test('ara: kelimeler aynı mesajda olmalı, adet mesaj sayısıdır', async t => {
  const d = gecici(t);
  const f = dosya(d, 'adet', [
    satir(ben('elma', 'u1')),
    satir(asistan('ELMA ELMA', 'u2')),
    satir(asistan('armut', 'u3')),
    satir(ben('elma armut', 'u4')),
  ].join(''));
  const l = [oturum('adet', f)];
  assert.deepEqual((await ara('elma armut', l)).map(x => [x.uuid, x.ben, x.adet]), [['u4', true, 1]]);
  const tek = await ara('elma', l);
  assert.deepEqual(tek.map(x => [x.uuid, x.ben, x.adet]), [['u4', true, 3]]);
  assert.match(tek[0].parca, /elma armut/);
  const f2 = dosya(d, 'asistan', satir(asistan('SADECE YANIT', 'a1')));
  const r2 = await ara('sadece', [oturum('asistan', f2)]);
  assert.equal(r2[0].ben, false);
  assert.equal(r2[0].uuid, 'a1');
});

test('ara: kimliksiz mesajda uuid null döner', async t => {
  const d = gecici(t);
  const f = dosya(d, 'uudsuz', satir(ben('KİMLİKSİZ')));
  assert.equal((await ara('kimliksiz', [oturum('uudsuz', f)]))[0].uuid, null);
});

test('ara: dosyası olmayan oturum atlanır, sıra korunur, azami keser', async t => {
  const d = gecici(t);
  const a = dosya(d, 'a', satir(ben('ORTAK', 'a1')));
  const b = dosya(d, 'b', satir(ben('ORTAK', 'b1')));
  const l = [null, {}, { id: 'bos', dosya: '' }, oturum('a', a), oturum('yok', path.join(d, 'yok.jsonl')), oturum('b', b)];
  assert.deepEqual((await ara('ortak', l)).map(x => x.oturum), ['a', 'b']);
  assert.deepEqual((await ara('ortak', l, { azami: 1 })).map(x => x.oturum), ['a']);
  assert.deepEqual((await ara('ortak', l, { azami: 2 })).map(x => x.oturum), ['a', 'b']);
});

test('ara: yeni satır tamamlanmadan eklenen mesaj görünmez', async t => {
  const d = gecici(t);
  const f = dosya(d, 'buyume', satir(ben('ESKİ', 'u1')));
  const l = [oturum('buyume', f)];
  assert.equal((await ara('eski', l)).length, 1);
  const s = satir(ben('YENİ BELİRTEÇ', 'u2'));
  fs.appendFileSync(f, s.slice(0, -1));
  assert.deepEqual(await ara('belirtec', l), []);
  fs.appendFileSync(f, '\n');
  assert.deepEqual((await ara('belirtec', l)).map(x => x.uuid), ['u2']);
});

test('ara: sorgudaki özel karakterler düz metin gibi aranır', async t => {
  const d = gecici(t);
  const f = dosya(d, 'ozel', satir(ben('Fiyat (KDV dahil) 100$ a.b [x] *y*', 'u1')));
  const l = [oturum('ozel', f)];
  for (const q of ['(kdv', '100$', 'a.b', '[x]', '*y*', 'dahil)']) {
    assert.equal((await ara(q, l)).length, 1, q);
  }
  for (const q of ['a.*b', 'axb', '\\d']) assert.deepEqual(await ara(q, l), [], q);
  assert.deepEqual(await ara('fiyat', []), [], 'boş oturum listesi');
});

test('ara: mesajın yalnız ilk 20000 karakteri aranır', async t => {
  const d = gecici(t);
  const sinirda = dosya(d, 'sinirda', satir(ben('a'.repeat(AZAMI_MESAJ - 7) + 'KENAR7', 'u1')));
  const disinda = dosya(d, 'disinda', satir(ben('a'.repeat(AZAMI_MESAJ) + 'GIZLISON', 'u2')));
  const r = await ara('kenar7', [oturum('sinirda', sinirda)]);
  assert.equal(r.length, 1);
  assert.match(r[0].parca, /KENAR7/);
  assert.deepEqual(await ara('gizlison', [oturum('disinda', disinda)]), []);
});

test('ara: kelimeler farklı mesajlarda eşleşmez, sıra önemsiz', async t => {
  const d = gecici(t);
  const f = dosya(d, 'dagilan', [satir(ben('elma', 'u1')), satir(asistan('armut', 'u2'))].join(''));
  const l = [oturum('dagilan', f)];
  assert.deepEqual(await ara('elma armut', l), []);
  assert.equal((await ara('elma', l)).length, 1);
  const f2 = dosya(d, 'birlikte', satir(ben('elma ve armut', 'u3')));
  assert.deepEqual((await ara('armut elma', [oturum('birlikte', f2)])).map(x => x.uuid), ['u3']);
});

test('mesajlar: sonradan oluşan dosya okunur, önbellek temizlenir', async t => {
  const d = gecici(t);
  const f = path.join(d, 'sonra.jsonl');
  assert.deepEqual(await mesajlar(f), []);
  assert.equal(_onbellek.has(f), false);
  fs.writeFileSync(f, satir(ben('SONRADAN', 'u1')));
  assert.deepEqual((await mesajlar(f)).map(m => m.metin), ['SONRADAN']);
  assert.equal(_onbellek.get(f).konum, fs.statSync(f).size);
});
