// Görev başlatma onayı (gorev-onay.js): onay kuyruğu, ilk cevabın kazanması, süre dolunca görevin düşmemesi.
// Ağ, pencere ve zaman sahtedir. node --test yerel/gorev-onay.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const onay = require('./gorev-onay');
const imza = require('./imza');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gorev-onay-'));
const GOREV = { id: 'g1', kimden: 'Mac', kime: 'Mac-GM', baslik: 'Rapor yaz', metin: 'Haftalık raporu hazırla.', kullanici: 'yerel' };

// Sahte sunucu: izin kayıtları bellekte; telefon kararı test tarafından verilir (durumYaz).
function sahteSunucu() {
  const izinler = new Map(), cagrilar = [];
  let sayac = 0;
  return {
    izinler, cagrilar,
    async json(yontem, yol, govde) {
      cagrilar.push([yontem, yol]);
      if (yontem === 'POST' && yol === '/izin') { const id = `i${++sayac}`; izinler.set(id, { durum: 'bekliyor', govde }); return { id }; }
      const m = /^\/izin\/([\w-]+)(\/vazgec)?$/.exec(yol);
      const i = m && izinler.get(m[1]);
      if (!i) throw new Error('404 izin yok');
      if (m[2]) { if (i.durum === 'bekliyor') i.durum = 'gecti'; return { ok: true }; }
      return { durum: i.durum, niyet: i.niyet, imza: i.imza };
    },
    durumYaz(id, durum, ek = {}) { Object.assign(izinler.get(id), { durum }, ek); },
  };
}

// Sahte zaman: uyu() saati ilerletir; döngü gerçek beklemeden döner.
function sahteZaman(baslangic = 1_000_000) {
  const z = { t: baslangic, uyunan: 0, ek: [] };
  z.simdi = () => z.t;
  z.uyu = async ms => { z.t += ms; z.uyunan++; for (const f of z.ek.filter(x => x.sira === z.uyunan)) f.is(); };
  z.uyuncaYap = (sira, is) => z.ek.push({ sira, is });
  return z;
}

function sahtePencere() {
  const p = { acilan: [], iptal: 0 };
  p.fonksiyon = g => {
    let coz;
    const sonuc = new Promise(r => { coz = r; });
    const o = { sonuc, iptal() { p.iptal++; coz(''); }, coz };
    p.acilan.push(o);
    return o;
  };
  return p;
}

const niyetli = (izinId, karar, ozet, kullanici = 'yerel') => ({ niyet: 'ham', imza: 'imza', dogrula: () => ({ izin: izinId, karar, ozet, kullanici }) });

test('kuyruk: yaz tekrarlanınca aynı kaydı döner (telefon kaydı korunur); metin 300 karakterle sınırlı; bozuk kimlik reddedilir', () => {
  const d = gecici();
  const k = onay.kuyrugaYaz(d, { ...GOREV, metin: 'x'.repeat(900) }, 5);
  assert.equal(k.metin.length, 300);
  assert.equal(k.izin, null);
  onay.izinYaz(d, 'g1', 'i7');
  const tekrar = onay.kuyrugaYaz(d, GOREV, 99);
  assert.equal(tekrar.izin, 'i7');
  assert.equal(tekrar.zaman, 5);
  assert.throws(() => onay.kuyrugaYaz(d, { ...GOREV, id: '../kacak' }), /geçersiz/);
  assert.deepEqual(onay.bekleyenler(d, 6).map(x => x.id), ['g1']);
  assert.equal(onay.bekleyenVarMi([gecici(), d], 'g1'), true);
  assert.equal(onay.bekleyenVarMi([d], 'g2'), false);
});

test('kuyruk: bekleyenler eskiden yeniye, bayat ve bozuk dosyalar sayılmaz; temizlik süpürür', () => {
  const d = gecici(), simdi = 10 * 86400000;
  onay.kuyrugaYaz(d, { ...GOREV, id: 'yeni' }, simdi - 1000);
  onay.kuyrugaYaz(d, { ...GOREV, id: 'eski' }, simdi - 5000);
  onay.kuyrugaYaz(d, { ...GOREV, id: 'bayat' }, simdi - 8 * 86400000);
  fs.writeFileSync(path.join(onay.klasor(d), 'bozuk.json'), '{');
  fs.writeFileSync(path.join(onay.klasor(d), 'sahipsiz.cevap'), '{"karar":"basla"}');
  assert.deepEqual(onay.bekleyenler(d, simdi).map(x => x.id), ['eski', 'yeni']);
  onay.temizlik(d, simdi);
  assert.deepEqual(fs.readdirSync(onay.klasor(d)).sort(), ['eski.json', 'yeni.json']);
});

test('cevap: ilk cevap kazanır, ikinci yazılmaz; bilinmeyen istek ve karar reddedilir', () => {
  const d = gecici();
  onay.kuyrugaYaz(d, GOREV);
  assert.equal(onay.cevapYaz(d, 'g1', 'tamam'), false);
  assert.equal(onay.cevapYaz(d, 'yok', 'basla'), false);
  assert.equal(onay.cevapYaz(d, 'g1', 'reddet'), true);
  assert.equal(onay.cevapYaz(d, 'g1', 'basla'), false);
  assert.equal(onay.cevapOku(d, 'g1'), 'reddet');
  onay.kaldir(d, 'g1');
  assert.equal(onay.cevapOku(d, 'g1'), null);
  assert.equal(onay.cevapYaz(d, 'g1', 'basla'), false, 'istek kalkınca geç gelen cevap yazılmaz');
});

test('izleyici işareti: taze ve yaşayan süreç geçerli; bayat, ölü ve silinmiş değil', () => {
  const d = gecici();
  assert.equal(onay.izleyiciAcikMi(d), false);
  onay.isaretYaz(d, { pid: 4242, simdi: 1000 });
  assert.equal(onay.izleyiciAcikMi(d, { simdi: 2000, yasiyor: () => true }), true);
  assert.equal(onay.izleyiciAcikMi(d, { simdi: 2000, yasiyor: () => false }), false);
  assert.equal(onay.izleyiciAcikMi(d, { simdi: 1000 + 4 * 60 * 1000, yasiyor: () => true }), false);
  assert.equal(onay.isaretSil(d, 1), false, 'başkasının işaretine dokunulmaz');
  assert.equal(onay.isaretSil(d, 4242), true);
  assert.equal(onay.izleyiciAcikMi(d, { simdi: 2000, yasiyor: () => true }), false);
});

test('sor: Bridg3 kartından gelen cevap kazanır; telefon kaydı vazgeçilir, istek dosyası silinir', async () => {
  const d = gecici(), s = sahteSunucu(), z = sahteZaman();
  z.uyuncaYap(2, () => onay.cevapYaz(d, 'g1', 'basla'));
  const c = await onay.sor({ dizin: d, istemci: s, g: GOREV, simdi: z.simdi, uyu: z.uyu, yoklamaMs: 100 });
  assert.equal(c, 'basla');
  assert.equal(s.izinler.get('i1').durum, 'gecti', 'telefondaki bekleyen onay kapandı');
  assert.deepEqual(fs.readdirSync(onay.klasor(d)), []);
  assert.equal(s.izinler.get('i1').govde.arac, 'GorevOnay');
  assert.equal(s.izinler.get('i1').govde.oturum, 'gorev-g1');
  assert.match(s.izinler.get('i1').govde.ozet, /^Rapor yaz\nMac → Mac-GM\n\nHaftalık raporu hazırla\.$/);
});

test('sor: telefonun reddi kazanır (imzasız da olur); Bridg3 kartı için istek silinir, vazgeçme çağrılmaz', async () => {
  const d = gecici(), s = sahteSunucu(), z = sahteZaman();
  z.uyuncaYap(1, () => s.durumYaz('i1', 'red'));
  const c = await onay.sor({ dizin: d, istemci: s, g: GOREV, simdi: z.simdi, uyu: z.uyu, yoklamaMs: 100 });
  assert.equal(c, 'reddet');
  assert.deepEqual(fs.readdirSync(onay.klasor(d)), [], 'istek silindi: Bridg3 kartı kapanır');
  assert.equal(onay.cevapYaz(d, 'g1', 'basla'), false, 'kart geç tıklanırsa cevap geçmez');
  assert.ok(!s.cagrilar.some(([, y]) => y.endsWith('/vazgec')));
});

test('sor: telefonun imzalı başlat kararı geçer; imza özete, isteğe ve kullanıcıya bağlı', async () => {
  const d = gecici(), s = sahteSunucu(), z = sahteZaman();
  const ozet = imza.ozetHex(onay.ozetle(onay.temizle(GOREV)));
  z.uyuncaYap(1, () => s.durumYaz('i1', 'izin', { niyet: 'ham', imza: 'imza' }));
  const c = await onay.sor({ dizin: d, istemci: s, g: GOREV, simdi: z.simdi, uyu: z.uyu, yoklamaMs: 100, dogrula: niyetli('i1', 'izin', ozet).dogrula });
  assert.equal(c, 'basla');
  // Başka isteğe, başka metne bağlı imzalar yok sayılır.
  for (const [ad, n] of [['başka istek', niyetli('i9', 'izin', ozet)], ['başka metin', niyetli('i1', 'izin', 'x')], ['başka karar', niyetli('i1', 'red', ozet)]]) {
    const d2 = gecici(), s2 = sahteSunucu(), z2 = sahteZaman(), g2 = { ...GOREV, id: 'g2' };
    z2.uyuncaYap(1, () => s2.durumYaz('i1', 'izin', { niyet: 'ham', imza: 'imza' }));
    const c2 = await onay.sor({ dizin: d2, istemci: s2, g: g2, simdi: z2.simdi, uyu: z2.uyu, yoklamaMs: 100, sureMs: 1000, dogrula: n.dogrula });
    assert.equal(c2, '', ad);
  }
});

test('sor: imzasız başlat kararı yok sayılır; telefon kaydı kapatılır, görev düşmez', async () => {
  const d = gecici(), s = sahteSunucu(), z = sahteZaman(), gunluk = [];
  z.uyuncaYap(1, () => s.durumYaz('i1', 'izin')); // niyet yok
  const c = await onay.sor({ dizin: d, istemci: s, g: GOREV, simdi: z.simdi, uyu: z.uyu, yoklamaMs: 100, sureMs: 1000, gunluk: (...p) => gunluk.push(p.join(' ')) });
  assert.equal(c, '');
  assert.ok(gunluk.some(x => /yok sayıldı/.test(x)));
  assert.ok(onay.kaydiOku(d, 'g1'), 'istek hâlâ duruyor');
});

test('sor: ilk cevap kazanır; kazanandan sonra gelen cevap geçmez', async () => {
  const d = gecici(), s = sahteSunucu(), z = sahteZaman();
  // Telefon "reddet" der; aynı turda Bridg3 "başlat" yazmış olsa da Bridg3 önce okunur: sıra Bridg3 → pencere → telefon.
  z.uyuncaYap(1, () => { s.durumYaz('i1', 'red'); onay.cevapYaz(d, 'g1', 'basla'); });
  const c = await onay.sor({ dizin: d, istemci: s, g: GOREV, simdi: z.simdi, uyu: z.uyu, yoklamaMs: 100 });
  assert.equal(c, 'basla');
  // Telefon önce kazanırsa sonradan gelen kart cevabı yazılamaz.
  const d2 = gecici(), s2 = sahteSunucu(), z2 = sahteZaman();
  z2.uyuncaYap(1, () => s2.durumYaz('i1', 'red'));
  assert.equal(await onay.sor({ dizin: d2, istemci: s2, g: GOREV, simdi: z2.simdi, uyu: z2.uyu, yoklamaMs: 100 }), 'reddet');
  assert.equal(onay.cevapYaz(d2, 'g1', 'basla'), false);
});

test('sor: süre dolunca görev düşmez: "" döner, istek dosyası ve telefon kaydı yerinde; yeniden sorulunca aynı kayıt (yeni bildirim yok)', async () => {
  const d = gecici(), s = sahteSunucu(), z = sahteZaman();
  const c = await onay.sor({ dizin: d, istemci: s, g: GOREV, simdi: z.simdi, uyu: z.uyu, yoklamaMs: 100, sureMs: 1000 });
  assert.equal(c, '');
  assert.deepEqual(onay.bekleyenler(d, z.simdi()).map(x => x.id), ['g1'], 'onay listede durmaya devam eder');
  assert.equal(s.izinler.get('i1').durum, 'bekliyor');
  assert.ok(!s.cagrilar.some(([, y]) => y.endsWith('/vazgec')));
  // Sonraki tur: aynı isteğe bağlanır, ikinci /izin POST'u yok.
  const c2 = await onay.sor({ dizin: d, istemci: s, g: GOREV, simdi: z.simdi, uyu: z.uyu, yoklamaMs: 100, sureMs: 1000 });
  assert.equal(c2, '');
  assert.equal(s.cagrilar.filter(([y, yol]) => y === 'POST' && yol === '/izin').length, 1);
  // Cevap sonradan gelir: görev yine de başlar.
  z.uyuncaYap(z.uyunan + 1, () => onay.cevapYaz(d, 'g1', 'basla'));
  assert.equal(await onay.sor({ dizin: d, istemci: s, g: GOREV, simdi: z.simdi, uyu: z.uyu, yoklamaMs: 100, sureMs: 5000 }), 'basla');
});

test('sor: sunucu telefon kaydını düşürdüyse (gecti) yenisi açılır; sunucuya ulaşılamıyorsa Bridg3 yine çalışır', async () => {
  const d = gecici(), s = sahteSunucu(), z = sahteZaman();
  await onay.sor({ dizin: d, istemci: s, g: GOREV, simdi: z.simdi, uyu: z.uyu, yoklamaMs: 100, sureMs: 500 });
  s.durumYaz('i1', 'gecti'); // iki saat sonra sunucu kaydı düşürür
  await onay.sor({ dizin: d, istemci: s, g: GOREV, simdi: z.simdi, uyu: z.uyu, yoklamaMs: 100, sureMs: 500 });
  assert.equal(s.izinler.size, 2);
  assert.equal(onay.kaydiOku(d, 'g1').izin, 'i2');
  // Sunucu kapalı.
  const d2 = gecici(), z2 = sahteZaman();
  const kapali = { async json() { throw new Error('ağ yok'); } };
  z2.uyuncaYap(2, () => onay.cevapYaz(d2, 'g1', 'reddet'));
  assert.equal(await onay.sor({ dizin: d2, istemci: kapali, g: GOREV, simdi: z2.simdi, uyu: z2.uyu, yoklamaMs: 100 }), 'reddet');
});

test('sor: yedek pencere yalnız Bridg3 kapalıyken, görev başına bir kez; cevabı geçerlidir', async () => {
  // Bridg3 açık (taze işaret): pencere açılmaz.
  const d = gecici(), s = sahteSunucu(), z = sahteZaman(), p = sahtePencere();
  onay.isaretYaz(d, { simdi: z.simdi() }); // pid: bu test süreci (yaşıyor)
  const sor = (dizin, istemci, zaman, ek = {}) => onay.sor({ dizin, istemci, g: GOREV, simdi: zaman.simdi, uyu: zaman.uyu, yoklamaMs: 100, sureMs: 1000, pencere: p.fonksiyon, ...ek });
  assert.equal(await sor(d, s, z), '');
  assert.equal(p.acilan.length, 0, 'Bridg3 açıkken osascript penceresi yok');
  // Bridg3 kapalı (işaret yok): pencere açılır, cevabı geçer, telefon kaydı vazgeçilir.
  const d2 = gecici(), s2 = sahteSunucu(), z2 = sahteZaman(), bildirilen = new Set();
  z2.uyuncaYap(1, () => p.acilan[0].coz('basla'));
  assert.equal(await sor(d2, s2, z2, { sureMs: 5000, bildirilen }), 'basla');
  assert.equal(p.acilan.length, 1);
  assert.equal(s2.izinler.get('i1').durum, 'gecti');
  // Süre dolunca pencere kapatılır; yeniden sorulunca (aynı süreç) tekrar açılmaz.
  const d3 = gecici(), s3 = sahteSunucu(), z3 = sahteZaman(), b3 = new Set(), once = p.iptal;
  assert.equal(await sor(d3, s3, z3, { bildirilen: b3 }), '');
  assert.equal(p.acilan.length, 2);
  assert.equal(p.iptal, once + 1);
  assert.equal(await sor(d3, s3, z3, { bildirilen: b3 }), '');
  assert.equal(p.acilan.length, 2, 'aynı görev için ikinci pencere yok');
});

test('sor: görev başka yerden başladı / iptal oldu → artik, istek ve telefon kaydı temizlenir', async () => {
  const d = gecici(), s = sahteSunucu(), z = sahteZaman();
  let durum = 'bekliyor';
  z.uyuncaYap(3, () => { durum = 'basladi'; });
  const c = await onay.sor({ dizin: d, istemci: s, g: GOREV, simdi: z.simdi, uyu: z.uyu, yoklamaMs: 5000, sureMs: 600000, gorevDurumu: async () => durum });
  assert.equal(c, 'artik');
  assert.deepEqual(fs.readdirSync(onay.klasor(d)), []);
  assert.equal(s.izinler.get('i1').durum, 'gecti');
});

test('telefonKarari: red imzasız geçer; başlat imzasızsa gecersiz; bekliyor null; ekip imzalı masaüstü onayı geçer', () => {
  assert.equal(onay.telefonKarari('d', 'i1', null, 'o', 'yerel'), null);
  assert.equal(onay.telefonKarari('d', 'i1', { durum: 'bekliyor' }, 'o', 'yerel'), null);
  assert.equal(onay.telefonKarari('d', 'i1', { durum: 'red' }, 'o', 'yerel'), 'reddet');
  assert.equal(onay.telefonKarari('d', 'i1', { durum: 'izin' }, 'o', 'yerel'), 'gecersiz');
  assert.equal(onay.telefonKarari('d', 'i1', { durum: 'izin', niyet: 'x', imza: 'y' }, 'o', 'yerel', () => { throw new Error('kötü imza'); }), 'gecersiz');
  assert.equal(onay.telefonKarari('d', 'i1', { durum: 'hep', niyet: 'x', imza: 'y' }, 'o', 'yerel', () => ({ izin: 'i1', karar: 'hep', ozet: 'o', kullanici: 'yerel' })), 'basla');

  // Masaüstü bildirim merkezinden ekip anahtarıyla imzalanan izin kararı gerçek imza.dogrula ile doğrulanır
  const ekip = require('../mcp/ekip');
  const d = gecici();
  const ayar = { ekip: 'a1b2c3d4'.repeat(8) };
  fs.writeFileSync(path.join(d, 'ayar.json'), JSON.stringify(ayar));
  const ozet = imza.ozetHex(onay.ozetle(onay.temizle(GOREV)));
  const imzali = ekip.izinImzala(ayar, { izin: 'i1', karar: 'izin', ozet, kullanici: 'yerel' });
  assert.equal(onay.telefonKarari(d, 'i1', { durum: 'izin', niyet: imzali.niyet, imza: imzali.imza }, ozet, 'yerel'), 'basla');
});
