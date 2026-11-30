// drive-kopru.js: Drive çağrısı hiç dönmese de ana süreç olay döngüsü bloklanmaz; tur süre sınırında atlanır, alt süreç
// yeniden başlar, turlar üst üste binmez, geri çekilme ve düzelme, kapanış süre sınırı. Hepsi geçici dizinde.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { fork } = require('child_process');
const { DriveKopru } = require('../ana/drive-kopru');
const { driveEsitleyici } = require('../ana/drive-esitle');

const ASILI = path.join(__dirname, 'yardimci', 'asili-isci.js');
const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'drive-kopru-'));
const A = 'aaaaaaaa-1111-2222-3333-444444444444';
const bekle = ms => new Promise(r => setTimeout(r, ms));

// Olay döngüsü gecikmesi ölçer (en büyük sapma, ms).
function gecikmeOlc() {
  let son = Date.now(), en = 0;
  const z = setInterval(() => { const n = Date.now(); en = Math.max(en, n - son - 20); son = n; }, 20);
  return () => { clearInterval(z); return en; };
}
const asiliBaslat = (tak = '') => () => fork(ASILI, [], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', TAK_OP: tak }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });

// Sahte alt süreç: davranis(m) true → yanıt verir, false → hiç dönmez.
function sahteBaslat(davranis) {
  const alt = [];
  const baslat = () => {
    const a = Object.assign(new EventEmitter(), { oldu: false });
    a.send = m => { if (davranis(m)) setImmediate(() => a.emit('message', { id: m.id, ok: true, sonuc: m.args })); };
    a.kill = () => { a.oldu = true; };
    alt.push(a);
    return a;
  };
  return { baslat, alt };
}

test('kopru: asılı Drive çağrısı süre sınırında atlanır, ana süreç bloklanmaz, alt süreç yeniden başlar', async () => {
  const k = new DriveKopru({ sureMs: 300, baslat: asiliBaslat(), bostaMs: 5000 });
  try {
    assert.deepEqual(await k.cagir('yanki', { x: 1 }), { x: 1 });
    const bitir = gecikmeOlc();
    const t0 = Date.now();
    await assert.rejects(k.cagir('tak', {}), { kod: 'drive_zaman_asimi' });
    const sure = Date.now() - t0;
    const gecikme = bitir();
    assert.ok(sure >= 250 && sure < 1500, `tur süre sınırında bitti (${sure} ms)`);
    assert.ok(gecikme < 150, `olay döngüsü bloklanmadı (en büyük gecikme ${gecikme} ms)`);
    assert.deepEqual(await k.cagir('yanki', { y: 2 }), { y: 2 }, 'sonraki çağrıda alt süreç yeniden başlar');
  } finally { k.kapat(); }
});

test('kopru: asılı fs ile eşitleyici turu atlanır; kapanış notu 3 sn sınırında bırakılır', async () => {
  const kok = gecici();
  const gecmis = { baslik: 'Kurgu', olaylar: [{ tur: 'ben', metin: 'kurguyu bitir' }, { tur: 'metin', metin: 'tamam' }] };
  const kur = takOp => {
    const kopru = new DriveKopru({ sureMs: 300, baslat: asiliBaslat(takOp), bostaMs: 5000 });
    const es = driveEsitleyici({ kopru, ayarAl: () => ({ driveKok: kok }), etkin: () => 'yerel', kullaniciAdi: () => 'Orhan', cihaz: () => 'Mac', makine: () => 'Mac',
      platform: 'darwin', ev: '/Users/kullanici', gecmis: () => gecmis, oturumBilgi: () => null, claudeDizinleri: () => [], notUret: async () => ({ not: 'n', kaynak: 'model' }) });
    return { kopru, es };
  };
  // Liste okuması asılı: kaldiginIsler hata ile döner, ana süreç akmaya devam eder.
  const a = kur('listele');
  try {
    const bitir = gecikmeOlc();
    const r = await a.es.kaldiginIsler();
    assert.equal(r.drive, false);
    assert.ok(r.hata);
    assert.ok(bitir() < 150, 'olay döngüsü bloklanmadı');
    assert.equal(a.kopru.geriCekildi(), true);
  } finally { a.kopru.kapat(); }
  // Kapanış: yazma asılı → 3 sn yerine kısa sınırla bırakılır, 0 döner.
  const b = kur('kapanisYaz');
  try {
    await b.es.kok();
    const bitir = gecikmeOlc();
    const t0 = Date.now();
    assert.equal(await b.es.kapanisNotlari([{ oturum: A, sahip: 'yerel', sahipAd: 'Orhan' }], { sureMs: 300 }), 0);
    assert.ok(Date.now() - t0 < 1500, 'kapanış süre sınırında bırakıldı');
    assert.ok(bitir() < 150);
  } finally { b.kopru.kapat(); }
  // Aynı kapanış Drive sağlıklıyken yazılır.
  const c = kur('');
  try {
    await c.es.kok();
    assert.equal(await c.es.kapanisNotlari([{ oturum: A, sahip: 'yerel', sahipAd: 'Orhan' }], { sureMs: 5000 }), 1);
    assert.ok(fs.existsSync(path.join(kok, 'Bridg3', 'Ortak', 'devam', `${A}.json`)));
  } finally { c.kopru.kapat(); }
});

test('kopru: aynı adlı tur sürerken yenisi başlamaz', async () => {
  const k = new DriveKopru({ baslat: sahteBaslat(() => true).baslat });
  let calisti = 0;
  const yavas = () => k.tek('md', async () => { calisti++; await bekle(60); return 'bitti'; });
  const [x, y] = await Promise.all([yavas(), yavas()]);
  assert.deepEqual([x, y], ['bitti', null]);
  assert.equal(calisti, 1);
  assert.equal(await yavas(), 'bitti', 'tur bitince yenisi başlar');
  k.kapat();
});

test('kopru: arka arkaya takılınca 1 → 2 → 5 dk geri çekilir, Drive düzelince normale döner', async () => {
  let simdi = 1_000_000, takili = true;
  const s = sahteBaslat(() => !takili);
  const k = new DriveKopru({ sureMs: 20, baslat: s.baslat, simdi: () => simdi });
  const dk = n => n * 60 * 1000;
  await assert.rejects(k.cagir('x', {}, { arka: true }), { kod: 'drive_zaman_asimi' });
  assert.equal(s.alt[0].oldu, true, 'takılan alt süreç sonlandırıldı');
  await assert.rejects(k.cagir('x', {}, { arka: true }), { kod: 'drive_geri_cekilme' });
  assert.equal(await k.tek('t', async () => 1), null, 'geri çekilmede tur başlamaz');
  simdi += dk(1) - 1; assert.equal(k.geriCekildi(), true);
  simdi += 1; assert.equal(k.geriCekildi(), false);
  await assert.rejects(k.cagir('x', {}, { arka: true }), { kod: 'drive_zaman_asimi' });
  simdi += dk(2) - 1; assert.equal(k.geriCekildi(), true);
  simdi += 1;
  await assert.rejects(k.cagir('x', {}, { arka: true }), { kod: 'drive_zaman_asimi' });
  simdi += dk(5) - 1; assert.equal(k.geriCekildi(), true);
  simdi += 1;
  await assert.rejects(k.cagir('x', {}, { arka: true }), { kod: 'drive_zaman_asimi' });
  simdi += dk(5) - 1; assert.equal(k.geriCekildi(), true, 'en çok 5 dk');
  // Kullanıcı eliyle çağrı geri çekilmede de denenir; Drive düzelmişse sayaç sıfırlanır.
  takili = false;
  assert.deepEqual(await k.cagir('x', { ok: 1 }), { ok: 1 });
  assert.equal(k.geriCekildi(), false);
  assert.deepEqual(await k.cagir('x', { ok: 2 }, { arka: true }), { ok: 2 });
  takili = true;
  await assert.rejects(k.cagir('x', {}, { arka: true }), { kod: 'drive_zaman_asimi' });
  simdi += dk(1); assert.equal(k.geriCekildi(), false, 'düzelmeden sonra yeniden 1 dk');
  k.kapat();
});

test('kopru: boşta alt süreç kapanır, sonraki çağrıda yeniden açılır', async () => {
  const s = sahteBaslat(() => true);
  const k = new DriveKopru({ baslat: s.baslat, bostaMs: 30 });
  await k.cagir('x', {});
  await bekle(80);
  assert.equal(s.alt[0].oldu, true);
  await k.cagir('x', {});
  assert.equal(s.alt.length, 2);
  k.kapat();
});
