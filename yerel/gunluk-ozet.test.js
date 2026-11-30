'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const go = require('./gunluk-ozet');

const SAAT = 3600 * 1000;
const simdi = Date.UTC(2026, 9, 19, 18, 5); // 19 Eki 2026 21:05 İstanbul
const g = (baslik, kime, durum, saatOnce, ek = {}) => ({ id: baslik, baslik, kime, durum, guncel: simdi - saatOnce * SAAT, olusma: simdi - (saatOnce + 1) * SAAT, ...ek });
const gorevler = [
  g('Altyazı düzeltmesi', 'Mac-2', 'bitti', 3),
  g('Render kuyruğu', 'Mac-CX', 'bitti', 20),
  g('Eski iş', 'Mac-2', 'bitti', 30), // 24 saatten eski
  g('Kota okuma', 'Mac-GM', 'reddedildi', 5),
  g('Havuz işi', 'Mac-2', 'iptal', 6),
  g('Takılan iş', 'Mac-CX', 'basladi', 5), // 2 saatten uzun kıpırdamamış → yarıda
  g('Süren iş', 'Mac-2', 'basladi', 0.5), // çalışıyor
  g('Günlük özet · 18 Ekim', 'Mac', 'bitti', 1), // önceki özet sayılmaz
  g('Bekleyen', 'Mac-2', 'bekliyor', 1),
];
const hafta = (hesap, yuzde, kalanGun, ek = {}) => ({ hesap, pencere: 'hafta', yuzde, sifirlanma: simdi + kalanGun * 86400000, okunma: simdi, kaynak: 'test', ...ek });
const olcumler = [
  hafta('Mac-2', 75, 5), // 2 gün geçti: çizgi 92×2/7≈26 → çok önde
  hafta('Mac-CX', 10, 3.5), // çizgi 46 → geride
  hafta('Mac-CX', 5, 3.5, { pencere: 'hafta' }),
  { hesap: 'Mac-GM', pencere: '5s', yuzde: 30, sifirlanma: simdi + SAAT, okunma: simdi },
];

test('görevler son 24 saate göre ayrılır, özet görevleri ve eski işler sayılmaz', () => {
  const a = go.gorevleriAyir(gorevler, simdi);
  assert.deepEqual(a.biten.map(x => x.baslik), ['Altyazı düzeltmesi', 'Render kuyruğu']);
  assert.deepEqual(a.reddedilen.map(x => x.baslik), ['Kota okuma', 'Havuz işi']);
  assert.deepEqual(a.yarida.map(x => x.baslik), ['Takılan iş']);
  assert.deepEqual(a.calisan.map(x => x.baslik), ['Süren iş']);
});

test('havuzda yalnız bekleyenler sayılır', () => {
  assert.equal(go.havuzBekleyen([{ durum: 'bekliyor' }, { durum: 'gonderildi' }, { durum: 'bekliyor' }, { durum: 'bitti' }]), 2);
  assert.equal(go.havuzBekleyen(undefined), 0);
});

test('onay bekleyen dallar: main dışı, main\'de olmayan commit\'i olan worktree dalları', () => {
  const cagrilar = [];
  const git = (arg, cwd) => {
    cagrilar.push(arg.join(' '));
    assert.equal(cwd, '/depo');
    if (arg[0] === 'worktree') return 'worktree /depo\nHEAD a\nbranch refs/heads/main\n\nworktree /wt/a\nHEAD b\nbranch refs/heads/ozet\n\nworktree /wt/b\nHEAD c\nbranch refs/heads/bos\n\nworktree /wt/c\nHEAD d\ndetached\n\nworktree /wt/d\nHEAD e\nbranch refs/heads/cok\n';
    return { 'main..ozet': '2\n', 'main..bos': '0\n', 'main..cok': '5\n' }[arg[2]];
  };
  assert.deepEqual(go.bekleyenDallar('/depo', git), [{ dal: 'cok', commit: 5 }, { dal: 'ozet', commit: 2 }]);
  assert.ok(!cagrilar.some(c => c.includes('main..main')));
});

test('git başarısız olursa dal listesi boş döner', () => {
  assert.deepEqual(go.bekleyenDallar('/yok', () => { throw new Error('git yok'); }), []);
});

test('kota satırı: hesap başına vites ve hedef çizgisine göre önde/geride', () => {
  const k = go.kotaSatirlari(olcumler, {}, simdi);
  const al = h => k.find(x => x.hesap === h);
  assert.equal(k.length, 3);
  assert.match(al('Mac-2').yon, /önünde/);
  assert.match(al('Mac-CX').yon, /gerisinde/);
  assert.equal(al('Mac-2').hafta, 75);
  assert.equal(al('Mac-GM').hafta, null);
  assert.equal(al('Mac-GM').bes, 30);
  assert.equal(al('Mac-GM').yon, null);
});

test('hesap başına hedef ayarı çizgiyi değiştirir', () => {
  const o = [hafta('Mac-CX', 46, 3.5)];
  assert.equal(go.kotaSatirlari(o, {}, simdi)[0].yon, 'hedef çizgisinde');
  assert.match(go.kotaSatirlari(o, { vites_hesaplar: { 'Mac-CX': { hedef: 50 } } }, simdi)[0].yon, /hedefin/);
});

test('özet metni tek ekran, Türkçe, en çok 12 satır; ilk iki satır bildirimdir', async () => {
  const dallar = Array.from({ length: 9 }, (_, i) => ({ dal: `dal-${i}`, commit: 9 - i }));
  const o = await go.uret({ ayar: {}, simdi, gorevler, havuz: [{ durum: 'bekliyor' }, { durum: 'bekliyor' }, { durum: 'bekliyor' }], dallar, olcumler });
  const satirlar = o.metin.split('\n');
  assert.ok(satirlar.length <= 12);
  assert.match(o.baslik, /^Günlük özet · 19 Ekim/);
  assert.equal(satirlar[0], 'Son 24 saat: 2 görev bitti, 2 reddedildi/iptal, 1 yarıda.');
  assert.equal(satirlar[1], 'Onay bekleyen 9 dal, havuzda 3 iş, 1 görev çalışıyor.');
  assert.ok(satirlar[0].length + satirlar[1].length < 200);
  assert.match(o.metin, /Biten: Altyazı düzeltmesi \(Mac-2\); Render kuyruğu \(Mac-CX\)/);
  assert.match(o.metin, /Sorunlu: Kota okuma \(Mac-GM\) red; Havuz işi \(Mac-2\) iptal; Takılan iş \(Mac-CX\) yarıda/);
  assert.match(o.metin, /Onay: dal-0 \(9\), dal-1 \(8\), dal-2 \(7\), dal-3 \(6\) \+5/);
  assert.match(o.metin, /Mac-2: %75 uzun, hedefin %\d+ önünde → \w+/);
  assert.match(o.metin, /Mac-GM: %30 5s → /);
});

test('hiçbir şey olmadıysa kısa özet', async () => {
  const o = await go.uret({ ayar: {}, simdi, gorevler: [], havuz: [], dallar: [], olcumler: [] });
  assert.equal(o.metin, 'Son 24 saat: 0 görev bitti.\nOnay bekleyen 0 dal, havuzda 0 iş.');
});

test('çok hesapta kota satırları 12 satırı aşmaz', () => {
  const kota = Array.from({ length: 20 }, (_, i) => ({ hesap: `H${i}`, hafta: 10, yon: null, vites: 'normal' }));
  const o = go.ozetMetni({ gorevler: go.gorevleriAyir(gorevler, simdi), kota, simdi });
  assert.equal(o.metin.split('\n').length, 12);
  assert.match(o.metin, /\(\+\d+ hesap\)$/);
});

test('zaman: 21:00\'den sonra bir kez; kapalıysa, gönderildiyse ya da çok geçse yok', () => {
  const dokuz = Date.UTC(2026, 9, 19, 18, 0); // 21:00 İstanbul
  assert.equal(go.zamaniGeldi({}, 0, simdi), dokuz);
  assert.equal(go.zamaniGeldi({}, dokuz, simdi), null); // aynı tetik gönderildi
  assert.equal(go.zamaniGeldi({ gunluk_ozet: false }, 0, simdi), null);
  assert.equal(go.zamaniGeldi({}, 0, Date.UTC(2026, 9, 19, 17, 59)), null); // saat gelmedi (önceki gün tetiği 3 saatten eski)
  assert.equal(go.zamaniGeldi({}, 0, Date.UTC(2026, 9, 19, 22, 0)), null); // 3 saatten fazla geç kalındı
  assert.equal(go.zamaniGeldi({ gunluk_ozet_saat: '22:30' }, 0, Date.UTC(2026, 9, 19, 19, 45)), Date.UTC(2026, 9, 19, 19, 30));
  assert.equal(go.zamaniGeldi({ gunluk_ozet_saat: 'bozuk' }, 0, simdi), dokuz); // geçersiz saat varsayılana döner
  assert.equal(go.zamaniGeldi({}, dokuz, Date.UTC(2026, 9, 20, 18, 1)), Date.UTC(2026, 9, 20, 18, 0)); // ertesi gün yeniden
});

test('son tetik dosyaya yazılıp okunur', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ozet-'));
  assert.equal(go.sonTetikOku(d), 0);
  go.sonTetikYaz(d, 123);
  assert.equal(go.sonTetikOku(d), 123);
});

test('gönderim: kendine görev açar, başladı ve bitti yapar; rapor özetin kendisidir', async () => {
  const olaylar = [];
  const ist = {
    cihaz: 'Mac',
    async gorevGonder(x) { olaylar.push(['gonder', x]); return { id: 'g1' }; },
    async gorevGuncelle(id, durum, rapor) { olaylar.push([durum, id, rapor]); },
  };
  const id = await go.gonder(ist, { baslik: 'Günlük özet · 19 Ekim', metin: 'a\nb' });
  assert.equal(id, 'g1');
  assert.equal(olaylar[0][1].kime, 'Mac');
  assert.equal(olaylar[0][1].baslik, 'Günlük özet · 19 Ekim');
  assert.match(olaylar[0][1].metin, /işlem gerekmez/);
  assert.deepEqual(olaylar.slice(1), [['basladi', 'g1', null], ['bitti', 'g1', 'a\nb']]);
});

test('gönderim: işçi görevi önce aldıysa (409) hata fırlar, bitti yazılmaz', async () => {
  const olaylar = [];
  const ist = {
    cihaz: 'Mac',
    async gorevGonder() { return { id: 'g2' }; },
    async gorevGuncelle(id, durum) { olaylar.push(durum); if (durum === 'basladi') throw new Error('409 hata.gorev_baslamis'); },
  };
  await assert.rejects(go.gonder(ist, { baslik: 'x', metin: 'y' }), /409/);
  assert.deepEqual(olaylar, ['basladi']);
});
