// VS Code eklentisinin görev nabzı: başlatılan görev "basladi" kaldıkça nabız gider, bitince/reddedilince durur.
// node --test mcp/gorev-nabiz.test.js  — sunucuya hiçbir şey gitmez (sahte istemci ve zamanlayıcı).

const test = require('node:test');
const assert = require('node:assert/strict');
const { GorevNabzi, NABIZ_MS } = require('./gorev-nabiz');

function kur({ durum = 'basladi', hata } = {}) {
  const zamanlar = new Map();
  let sira = 0, saat = 0;
  const gorevler = { a: { id: 'a', durum } };
  const nabizlar = [];
  const ist = {
    gorev: async id => { if (hata) throw new Error(hata); return gorevler[id]; },
    gorevNabiz: async id => { nabizlar.push(id); return { ok: true }; },
  };
  const n = new GorevNabzi(() => ist, {
    zamanla: (f, ms) => { const k = ++sira; zamanlar.set(k, { f, ms }); return k; },
    temizle: k => zamanlar.delete(k),
    simdi: () => saat,
  });
  return { n, zamanlar, gorevler, nabizlar, ileri: ms => { saat += ms; }, tikla: () => Promise.all([...zamanlar.values()].map(z => z.f())) };
}

test('5 dakikada bir nabız; aynı görev iki kez başlatılsa da tek zamanlayıcı', async () => {
  const s = kur();
  s.n.basla('a'); s.n.basla('a');
  assert.equal(s.zamanlar.size, 1);
  assert.equal([...s.zamanlar.values()][0].ms, NABIZ_MS);
  assert.equal(NABIZ_MS, 5 * 60 * 1000);
  await s.tikla(); await s.tikla();
  assert.deepEqual(s.nabizlar, ['a', 'a']);
});

test('görev bitince ya da reddedilince nabız durur (sunucudan okunan durum)', async () => {
  for (const d of ['bitti', 'reddedildi', 'iptal']) {
    const s = kur();
    s.n.basla('a');
    s.gorevler.a.durum = d;
    await s.tikla();
    assert.deepEqual(s.nabizlar, []);
    assert.equal(s.zamanlar.size, 0, d);
    assert.equal(s.n.izlenen.size, 0);
  }
});

test('yoklamada "basladi" dışı görülen görevin nabzı hemen durur; başka görevler etkilenmez', () => {
  const s = kur();
  s.n.basla('a'); s.n.basla('b');
  s.n.durumGordu({ id: 'a', durum: 'basladi' });
  assert.equal(s.zamanlar.size, 2);
  s.n.durumGordu({ id: 'a', durum: 'bitti' });
  s.n.durumGordu({ id: 'c', durum: 'bitti' });
  assert.deepEqual([...s.n.izlenen.keys()], ['b']);
  assert.equal(s.zamanlar.size, 1);
});

test('ağ hatasında nabız sürer; 404/403 olunca durur', async () => {
  const s = kur({ hata: 'fetch failed' });
  s.n.basla('a');
  await s.tikla();
  assert.equal(s.n.izlenen.size, 1);
  const y = kur({ hata: '404 görev yok' });
  y.n.basla('a');
  await y.tikla();
  assert.equal(y.n.izlenen.size, 0);
});

test('pencere kapanınca (hepsiniDurdur) ve 24 saati aşınca nabız durur', async () => {
  const s = kur();
  s.n.basla('a'); s.n.basla('b');
  s.n.hepsiniDurdur();
  assert.equal(s.zamanlar.size, 0);
  const u = kur();
  u.n.basla('a');
  u.ileri(25 * 3600e3);
  await u.tikla();
  assert.deepEqual(u.nabizlar, []);
  assert.equal(u.n.izlenen.size, 0);
});

test('istemci yokken (kurulum silinmiş) tik sessizce geçer', async () => {
  const n = new GorevNabzi(() => null, { zamanla: () => 1, temizle: () => {} });
  n.basla('a');
  await n.tik('a');
  assert.equal(n.izlenen.size, 1);
});

// --- İlerleme nabzı (servisin arka plan görev oturumu): adım değişince, en sık 10 sn'de bir; 5 dk yalnız yedek ---
const { adimNabzi, ADIM_MS } = require('./gorev-nabiz');

function saat() {
  let simdi = 0, sira = 0;
  const z = new Map();
  return {
    zamanla: (f, ms) => { const k = ++sira; z.set(k, { f, an: simdi + ms }); return k; },
    temizle: k => z.delete(k),
    simdi: () => simdi,
    // ms ilerlet: zamanı gelenler sırayla çalışır.
    ileri(ms) {
      const hedef = simdi + ms;
      for (;;) {
        const [k, s] = [...z].filter(([, s]) => s.an <= hedef).sort((a, b) => a[1].an - b[1].an)[0] || [];
        if (!k) break;
        z.delete(k); simdi = s.an; s.f();
      }
      simdi = hedef;
    },
  };
}

test('adım değişince nabız hemen gider; arada gelen adımlar 10 sn içinde tek nabızda (son hali) birleşir', () => {
  const s = saat(), giden = [];
  const n = adimNabzi(m => giden.push([s.simdi(), m]), { ...s });
  assert.equal(ADIM_MS, 10 * 1000);
  n.adim('1 adım');
  assert.deepEqual(giden, [[0, '1 adım']]);
  s.ileri(2000); n.adim('2 adım');
  s.ileri(2000); n.adim('3 adım');
  assert.equal(giden.length, 1, 'en sık sınırı');
  s.ileri(6000);
  assert.deepEqual(giden.at(-1), [10000, '3 adım'], '10. saniyede son hal');
  s.ileri(60000);
  assert.equal(giden.length, 2, 'değişmeyen adım yeniden gitmez');
  n.adim('3 adım');
  assert.equal(giden.length, 2, 'aynı ilerleme yinelenmez');
  n.adim('4 adım');
  assert.deepEqual(giden.at(-1), [70000, '4 adım'], 'sınır dolduysa hemen');
});

test('saatte en çok 360 adım nabzı: sürekli değişen ilerleme 10 sn aralığı aşmaz', () => {
  const s = saat(), giden = [];
  const n = adimNabzi(m => giden.push(s.simdi()), { ...s });
  for (let i = 0; i < 3600; i++) { n.adim(`${i} adım`); s.ileri(1000); }
  assert.ok(giden.length <= 361 && giden.length >= 359, String(giden.length));
  for (let i = 1; i < giden.length; i++) assert.ok(giden[i] - giden[i - 1] >= ADIM_MS);
});

test('adım değişmezse 5 dakikada bir yedek nabız; dur() sonrası hiçbir şey gitmez', () => {
  const s = saat(), giden = [];
  const n = adimNabzi(m => giden.push([s.simdi(), m]), { ...s });
  s.ileri(NABIZ_MS);
  assert.deepEqual(giden, [[NABIZ_MS, null]], 'ilk yedek (henüz adım yok)');
  n.adim('1 adım'); // yedek az önce gitti: en sık sınırı ondan da sayılır
  assert.equal(giden.length, 1);
  s.ileri(ADIM_MS);
  assert.deepEqual(giden.at(-1), [NABIZ_MS + ADIM_MS, '1 adım']);
  s.ileri(NABIZ_MS - 1);
  assert.equal(giden.length, 2, 'yedek son nabızdan sayılır');
  s.ileri(1);
  assert.deepEqual(giden.at(-1), [2 * NABIZ_MS + ADIM_MS, '1 adım']);
  n.adim('2 adım'); // sınır içinde: bekler
  n.dur();
  s.ileri(10 * NABIZ_MS);
  assert.equal(giden.length, 3);
  n.adim('3 adım');
  assert.equal(giden.length, 3);
});

test('gönderim hatası nabzı bozmaz', () => {
  const s = saat();
  let sayi = 0;
  const n = adimNabzi(() => { sayi++; throw new Error('ağ'); }, { ...s });
  n.adim('a'); s.ileri(ADIM_MS); n.adim('b');
  const m = adimNabzi(() => { sayi++; return Promise.reject(new Error('ağ')); }, { ...s });
  m.adim('a');
  assert.equal(sayi, 3);
});
