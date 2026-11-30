// ana/veri.js sınır testleri: boş/eksik/taşan girdiler, yuvarlama, 50 sonuç sınırı, kimlik süzme ve süreç hataları.
// Electron, ağ ve süreç sahtedir; gerçek sunucuya ya da köprü dizinine dokunulmaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const DIZIN = fs.mkdtempSync(path.join(os.tmpdir(), 'veri-sinir-'));
process.env.KOPRU_DIZIN = DIZIN; // ayar dosyası yok: bağlantı kurulmamış sayılır, ağa çıkılmaz
delete process.env.KOPRU_DIZIN_ZORLA; // işçi ortamında KOPRU_DIZIN'i ezer; test canlı dizine bakmasın

const veri = require('../ana/veri');

test.after(() => fs.rmSync(DIZIN, { recursive: true, force: true }));

function sahteCalistir({ cikti = '', kod = 0, hata = null } = {}) {
  const cagrilar = [];
  const calistir = (komut, arg, sec) => {
    cagrilar.push({ komut, arg, sec });
    const c = new EventEmitter();
    c.stdout = new EventEmitter();
    c.stderr = new EventEmitter();
    setImmediate(() => {
      if (hata) return c.emit('error', hata);
      if (cikti) c.stdout.emit('data', Buffer.from(cikti));
      c.emit('close', kod);
    });
    return c;
  };
  return { cagrilar, calistir };
}

const SIMDI = 1_800_000_000_000;

test('sonEylem: yalnız tek satırlık "son:" alanı okunur, boş raporda null', () => {
  for (const rapor of [undefined, null, '', 0, 123, '⏳ Çalışıyor · 12 adım']) {
    assert.equal(veri.sonEylem(rapor), null, String(rapor));
  }
  assert.equal(veri.sonEylem('⏳ Çalışıyor · 12 adım · son: Bash: npm test'), 'Bash: npm test');
  assert.equal(veri.sonEylem('son: a son: b'), 'a son: b');
  assert.equal(veri.sonEylem('son: '), null);
  assert.equal(veri.sonEylem('rapor\nson: Bash'), 'Bash');
});

test.todo('sonEylem: satır sonuyla biten raporda da son eylem bulunmalı ("son: Bash\\n" şu an null)');

test('kutuphaneAgaci: boş liste, eksik alan ve parça sayılmayan adlar', () => {
  assert.deepEqual(veri.kutuphaneAgaci(), []);
  assert.deepEqual(veri.kutuphaneAgaci(null), []);
  assert.deepEqual(veri.kutuphaneAgaci([]), []);

  const l = veri.kutuphaneAgaci([
    { id: 'a', kategori: 'K', ad: 'Ad (1/1)', boyut: 3 },
    { id: 'b', kategori: 'K', ad: 'Ad (0/2)', boyut: 4 },
    { id: 'c', kategori: 'K', ad: 'Ad (3/2)', boyut: 5 },
    { id: 'd', kategori: 'K', ad: 'Ad (1/2) ek', boyut: 6 },
    { id: 'e', kategori: 'K', ad: 'Ad (2/2)', boyut: 7 },
    { id: 'f', ad: 'yalın' },
  ]);
  for (const ad of ['Ad (1/1)', 'Ad (0/2)', 'Ad (3/2)', 'Ad (1/2) ek']) {
    const k = l.find(x => x.ad === ad);
    assert.ok(k, ad);
    assert.equal(k.parca, 0, `${ad} parça sayılmamalı`);
  }
  const belge = l.find(x => x.ad === 'Ad' && x.parca);
  assert.equal(belge.parca, 2);
  assert.deepEqual([...belge.idler], [undefined, 'e']);
  const yalin = l.find(x => x.ad === 'yalın');
  assert.deepEqual([yalin.kategori, yalin.boyut, yalin.parca], ['Genel', 0, 0]);
});

test('kutuphaneAgaci: aynı parça ve eksik parça sınırı', () => {
  const l = veri.kutuphaneAgaci([
    { id: 'p1', kategori: 'P', ad: 'R (1/3)', boyut: 10, guncel: 5 },
    { id: 'p1b', kategori: 'P', ad: 'R (1/3)', boyut: 2, guncel: 9 },
    { id: 'p3', kategori: 'P', ad: 'R (3/3)', boyut: 7, guncel: 4 },
  ]);
  assert.equal(l.length, 1);
  const r = l[0];
  assert.deepEqual([r.ad, r.parca, r.boyut, r.guncel], ['R', 3, 19, 9]);
  assert.deepEqual([...r.idler], ['p1b', undefined, 'p3']);
  assert.equal(r.id, 'p1', 'satır kimliği ilk kayıtta kalır');
  assert.equal('ilk' in r, false, 'geçici alan silinir');
});

test.todo('kutuphaneKaydi: eksik parça boşluğu (idler içinde undefined) "undefined" kimliğiyle ağa çıkmamalı');

test('kutuphaneEslestir: 50 sonuç sınırı, tekrar ve parça eşlemesi', () => {
  const satirlar = veri.kutuphaneAgaci([
    { id: 'a', kategori: 'K', ad: 'Tek' },
    { id: 'p1', kategori: 'K', ad: 'Belge (1/2)' },
    { id: 'p2', kategori: 'K', ad: 'Belge (2/2)' },
  ]);
  assert.deepEqual(veri.kutuphaneEslestir(satirlar, null), []);
  assert.deepEqual(veri.kutuphaneEslestir(satirlar, 'x'), []);
  assert.deepEqual(veri.kutuphaneEslestir(satirlar, Array.from({ length: 51 }, (_, i) => ({ id: `x${i}` }))), []);
  assert.deepEqual(veri.kutuphaneEslestir(satirlar, Array.from({ length: 50 }, (_, i) => ({ id: `x${i}` }))), []);

  const r = veri.kutuphaneEslestir(satirlar, [
    { id: 'p2' }, { id: 'p1', eslesme: 'ilk' }, { id: 'a' }, { id: 'p2', eslesme: 'ikinci' }, { id: 'yok' },
  ]);
  assert.deepEqual(r.map(k => [k.ad, k.parca, k.eslesme]), [['Belge', 2, 'ilk'], ['Tek', 0, null]]);
  assert.equal(veri.kutuphaneEslestir(satirlar, [{ id: 'p1', eslesme: 'x' }, { id: 'p1' }])[0].eslesme, 'x');
});

test('hesaplar: veri yokken boş liste; hesabı bilinmeyen yuva ayrı', () => {
  assert.deepEqual(veri.hesaplar({}, [], null, null, SIMDI), { liste: [], bilgisiz: [], tum: [] });
  const kullanim = { Mac: { hesap: 'h1', zaman: SIMDI, bes: { yuzde: 10 } } };
  const cihazlar = [{ ad: 'Mac', son: SIMDI }, { ad: 'Eski', son: SIMDI }];
  const h = veri.hesaplar(kullanim, cihazlar, 'Mac', null, SIMDI);
  assert.deepEqual(h.liste.map(x => x.ad), ['Hesap 1']);
  assert.deepEqual(h.bilgisiz, ['Eski']);
});

test('kutuphaneKaydi/kutuphaneAra: boş ve geçersiz girişler ağa çıkmaz', async () => {
  const bos = { kategori: undefined, ad: '', icerik: '' };
  assert.deepEqual(await veri.kutuphaneKaydi([]), bos);
  assert.deepEqual(await veri.kutuphaneKaydi(['', '../x', 'a b', 'a/b', 'x'.repeat(65)]), bos);
  assert.deepEqual(await veri.kutuphaneAra(''), []);
  assert.deepEqual(await veri.kutuphaneAra('   '), []);
  assert.deepEqual(await veri.kutuphaneAra(null), []);
});

test('erisimIste: hedef 1–40 karakter ve yalnız harf/rakam/boşluk/_/-', async () => {
  const s = sahteCalistir({ cikti: 'ok' });
  await veri.erisimIste('ekran', { hedef: 'A', calistir: s.calistir });
  await veri.erisimIste('ekran', { hedef: 'A'.repeat(40), calistir: s.calistir });
  await veri.erisimIste('ekran', { hedef: 'Çağrı Makinesi_2-X', calistir: s.calistir });
  assert.equal(s.cagrilar.length, 3);
  assert.deepEqual(s.cagrilar[1].arg.slice(-5), ['erisim-iste', '--hedef', 'A'.repeat(40), '--ne', 'ekran']);

  for (const hedef of ['', 'A'.repeat(41), 'a.b', 'a/b', 'a!', 'a\nb']) {
    await assert.rejects(veri.erisimIste('ekran', { hedef, calistir: s.calistir }), /hedef geçersiz/, JSON.stringify(hedef));
  }
  for (const ne of ['', 'dosya', 'kurgu', 'ekran ', null]) {
    await assert.rejects(veri.erisimIste(ne, { hedef: 'Mac', calistir: s.calistir }), /erişim türü geçersiz/, String(ne));
  }
  assert.equal(s.cagrilar.length, 3, 'geçersiz girişte süreç başlamaz');
});

test('erisimIste: sıfır dışı çıkış kodu ve süreç hatası reddedilir', async () => {
  const basarisiz = sahteCalistir({ cikti: 'ilk satır\nson satır', kod: 3 });
  await assert.rejects(veri.erisimIste('ekran', { hedef: 'Mac', calistir: basarisiz.calistir }), /son satır/);
  const hatali = sahteCalistir({ hata: new Error('başlatılamadı') });
  await assert.rejects(veri.erisimIste('ekran', { hedef: 'Mac', calistir: hatali.calistir }), /başlatılamadı/);
});

test('tamKilit: Windows dışında süreç başlamaz; iptal çıktıları', async () => {
  for (const platform of ['darwin', 'linux', '']) {
    const s = sahteCalistir();
    await assert.rejects(veri.tamKilit({ platform, calistir: s.calistir }), /Windows/);
    assert.equal(s.cagrilar.length, 0);
  }
  for (const [cikti, iptal] of [['Vazgeçildi\n', true], ['Canceled.\n', true], ['tamam\n', false]]) {
    const s = sahteCalistir({ cikti });
    const r = await veri.tamKilit({ platform: 'win32', calistir: s.calistir });
    assert.equal(!!r.iptal, iptal, cikti.trim());
    if (!iptal) assert.deepEqual(r, { ok: true, cikti: 'tamam' });
  }
});

test('acilMi: yalnız acil.kilit dosyası varken true', () => {
  const kilit = path.join(DIZIN, 'acil.kilit');
  assert.equal(veri.acilMi(), false);
  fs.writeFileSync(kilit, '');
  assert.equal(veri.acilMi(), true);
  fs.rmSync(kilit);
  assert.equal(veri.acilMi(), false);
});

test('kurulu/sunucuDurumu: ayar yokken ağa çıkmaz', async () => {
  assert.equal(veri.kurulu(), false);
  assert.deepEqual(await veri.sunucuDurumu(), { kurulu: false });
});
