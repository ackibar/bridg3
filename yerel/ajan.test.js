const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

function ajanYukle(gorev) {
  const ajan = require.resolve('./ajan');
  delete require.cache[ajan];
  const eski = Module._load;
  class SahteIstemci {
    constructor() {}
    async durum() { return { simdi: Date.now(), dosyalar: [], gorevler: [gorev] }; }
    async gorev() { return gorev; }
    async otomatikMi() { return true; }
    async gorevGuncelle() { gorev.durum = 'basladi'; }
  }
  Module._load = function (istek, ebeveyn, isMain) {
    if (istek === '../mcp/istemci') return { Istemci: SahteIstemci, gorevIstemi: () => 'istem' };
    return eski.call(this, istek, ebeveyn, isMain);
  };
  try { return require(ajan); } finally { Module._load = eski; }
}

function bekle() { return new Promise(resolve => setImmediate(resolve)); }

test('eski süreç işareti yeni süreçte görevi engellemez; aynı süreçte ikinci kez başlamaz', async () => {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'ajan-test-'));
  fs.writeFileSync(path.join(dizin, 'bildirilen.json'), JSON.stringify(['gorev:13']));
  const gorev = { id: '13', kime: 'cihaz', durum: 'bekliyor', kimden: 'x', baslik: 'başlık', metin: 'metin' };
  const ayar = { cihaz: 'cihaz' };
  const gunluk = () => {};
  let baslama = 0;

  const ilk = ajanYukle(gorev);
  await ilk.tur(dizin, ayar, gunluk, () => { baslama++; });
  await bekle();
  assert.equal(baslama, 1);

  gorev.durum = 'bekliyor';
  await ilk.tur(dizin, ayar, gunluk, () => { baslama++; });
  await bekle();
  assert.equal(baslama, 1);

  gorev.durum = 'bekliyor';
  const ikinci = ajanYukle(gorev);
  await ikinci.tur(dizin, ayar, gunluk, () => { baslama++; });
  await bekle();
  assert.equal(baslama, 2);
});

test('TUR_ADI: Gemini CLI yuvası adıyla anılır; eski terminal yolu kalmadı', () => {
  const ajan = require('./ajan');
  assert.equal(ajan.TUR_ADI.gemini, 'Gemini CLI');
  assert.equal(ajan.TUR_ADI.codex, 'Codex');
  for (const ad of ['agyModeli', 'agyKomutu', 'agyAc']) assert.equal(ajan[ad], undefined);
});

// --- Görev başlatma onayı (gorev-onay.js): Bridg3 kartı + telefon, cevapsız kalırsa görev düşmez ---

function onayAjani(gorev) {
  const ajan = require.resolve('./ajan');
  delete require.cache[ajan];
  const eski = Module._load;
  const kayit = { izinPost: 0, guncelleme: [], izin: { durum: 'bekliyor' } };
  class SahteIstemci {
    async durum() { return { simdi: Date.now(), dosyalar: [], gorevler: [gorev] }; }
    async gorev() { return gorev; }
    async otomatikMi() { return false; }
    async gorevGuncelle(id, durum, rapor) { kayit.guncelleme.push([durum, rapor]); gorev.durum = durum === 'basladi' ? 'basladi' : gorev.durum; }
    async json(yontem, yol) {
      if (yontem === 'POST' && yol === '/izin') { kayit.izinPost++; return { id: 'i1' }; }
      if (yol === '/izin/i1') return kayit.izin;
      return { ok: true };
    }
  }
  Module._load = function (istek, ebeveyn, isMain) {
    if (istek === '../mcp/istemci') return { Istemci: SahteIstemci, gorevIstemi: () => 'istem' };
    return eski.call(this, istek, ebeveyn, isMain);
  };
  try { return { ajan: require(ajan), kayit }; } finally { Module._load = eski; }
}

async function kadar(kosul, ms = 3000) {
  const son = Date.now() + ms;
  while (!kosul()) { if (Date.now() > son) throw new Error('zaman aşımı'); await new Promise(r => setTimeout(r, 10)); }
}

test('onay cevapsız kalırsa görev düşmez: reddedilmez, istek durur, sonraki turda aynı isteğe bağlanır; cevap gelince başlar', async () => {
  const gorevOnay = require('./gorev-onay');
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'ajan-onay-')), onayDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'ajan-onay-ana-'));
  gorevOnay.isaretYaz(onayDizini); // Bridg3 açık: gerçek osascript penceresi açılmaz
  const gorev = { id: '21', kime: 'cihaz', durum: 'bekliyor', kimden: 'Mac', baslik: 'Rapor', metin: 'metin', kullanici: 'yerel' };
  const { ajan, kayit } = onayAjani(gorev);
  ajan.onayDizinAyarla(onayDizini);
  const gunluk = [];
  const ayar = { cihaz: 'cihaz', onay_sure_sn: 0.05 };
  let baslama = 0;
  const tur = () => ajan.tur(dizin, ayar, (_d, ...p) => gunluk.push(p.join(' ')), () => { baslama++; });

  await tur();
  await kadar(() => gunluk.some(x => /görev onay bekliyor/.test(x)));
  assert.equal(baslama, 0);
  assert.deepEqual(kayit.guncelleme, [], 'görev reddedilmedi, başlamadı');
  assert.ok(gorevOnay.kaydiOku(onayDizini, '21'), 'onay kuyrukta (Bridg3) ve telefonda duruyor');
  assert.equal(kayit.izinPost, 1);

  // Sonraki tur: aynı isteğe yeniden bağlanır (görev yeniden sorulur), yeni telefon kaydı açılmaz.
  await tur();
  await kadar(() => gunluk.filter(x => /görev onay bekliyor/.test(x)).length >= 2);
  assert.equal(kayit.izinPost, 1);
  assert.equal(baslama, 0);

  // Kullanıcı sonradan Bridg3'te Başlat der: görev başlar, istek temizlenir.
  await tur();
  assert.equal(gorevOnay.cevapYaz(onayDizini, '21', 'basla'), true);
  await kadar(() => baslama === 1);
  assert.deepEqual(kayit.guncelleme.map(x => x[0]), ['basladi']);
  assert.equal(gorevOnay.kaydiOku(onayDizini, '21'), null);
});

test('onay: Bridg3 / telefon Reddet derse görev reddedilir ve istek temizlenir', async () => {
  const gorevOnay = require('./gorev-onay');
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'ajan-onay-')), onayDizini = fs.mkdtempSync(path.join(os.tmpdir(), 'ajan-onay-ana-'));
  gorevOnay.isaretYaz(onayDizini);
  const gorev = { id: '22', kime: 'cihaz', durum: 'bekliyor', kimden: 'Mac', baslik: 'Rapor', metin: 'metin' };
  const { ajan, kayit } = onayAjani(gorev);
  ajan.onayDizinAyarla(onayDizini);
  kayit.izin = { durum: 'red' }; // telefon reddetti
  let baslama = 0;
  await ajan.tur(dizin, { cihaz: 'cihaz' }, () => {}, () => { baslama++; });
  await kadar(() => kayit.guncelleme.length === 1);
  assert.equal(kayit.guncelleme[0][0], 'reddedildi');
  assert.equal(baslama, 0);
  assert.equal(gorevOnay.kaydiOku(onayDizini, '22'), null);
});

// --- Kural E1 hesap başına (kendi kipi): kapı sunucu durumunu görür; sunucu hesabı dolu derse görev ertelenir ---
test('E1 hesap dolu: kapı /durum abonelikIsleri alır; "basladi" 409 abonelik_dolu ise oturum açılmaz, görev onaylı ertelenir', async () => {
  const ev = path.join(__dirname, '..', '..', 'bridg3-tanitim', 'gelistirme', 'ev');
  const dizin = path.join(fs.existsSync(ev) ? ev : path.join(__dirname, '.ev-deneme'), 'ajan-e1');
  fs.rmSync(dizin, { recursive: true, force: true }); fs.mkdirSync(dizin, { recursive: true });
  const gorev = { id: 'e1', kime: 'Ev-CX', durum: 'bekliyor', kimden: 'x', baslik: 'b', metin: 'm' };
  const kayit = { dolu: true, otomatik: true, ekler: [], kapiDurum: [] };
  const ajan = require.resolve('./ajan');
  delete require.cache[ajan];
  const eski = Module._load;
  class SahteIstemci {
    async durum() { return { simdi: Date.now(), dosyalar: [], gorevler: [gorev], abonelikIsleri: { 'openai:codex': { 'Is-CX': 1 } } }; }
    async gorev() { return { ...gorev }; }
    async otomatikMi() { return kayit.otomatik; }
    async gorevGuncelle(id, durum, rapor, ek) {
      kayit.ekler.push(ek);
      if (durum === 'basladi' && kayit.dolu) throw Object.assign(new Error('409 abonelik dolu'), { durum: 409, kod: 'abonelik_dolu' });
      gorev.durum = durum;
    }
  }
  Module._load = function (istek, ebeveyn, isMain) {
    if (istek === '../mcp/istemci') return { Istemci: SahteIstemci, gorevIstemi: () => 'istem' };
    return eski.call(this, istek, ebeveyn, isMain);
  };
  let A;
  try { A = require(ajan); } finally { Module._load = eski; }
  const limit = require('./limit');
  const ayar = { cihaz: 'Ev-CX', tur: 'codex' };
  let baslama = 0;
  const sec = { kapi: (g, bekleyen, r) => { kayit.kapiDurum.push(r?.abonelikIsleri); return null; }, baslatEki: () => ({ abonelik: 'openai:codex', sinir: 1 }) };

  await A.tur(dizin, ayar, () => {}, () => { baslama++; }, null, sec);
  await bekle(); await bekle();
  assert.deepEqual(kayit.kapiDurum[0], { 'openai:codex': { 'Is-CX': 1 } }, 'kapı sunucu sayımını görür');
  assert.deepEqual(kayit.ekler[0], { abonelik: 'openai:codex', sinir: 1 }, '"basladi" hesabı ve sınırı taşır');
  assert.equal(baslama, 0, 'hesap doluyken oturum açılmaz');
  assert.equal(gorev.durum, 'bekliyor');
  assert.equal(limit.ertelenenler(dizin).e1?.onayli, true, 'onaylanmış görev ertelenir');

  // Süre dolunca ve hesap boşalınca onay yeniden sorulmadan başlar.
  kayit.dolu = false; kayit.otomatik = false;
  limit.ertele(dizin, 'e1', Date.now() - 1, { ...limit.ertelenenler(dizin).e1 });
  await A.tur(dizin, ayar, () => {}, () => { baslama++; }, null, sec);
  await bekle(); await bekle();
  assert.equal(baslama, 1);
  assert.equal(gorev.durum, 'basladi');
  assert.equal(limit.ertelenenler(dizin).e1, undefined);
});

test('E1: baslatEki verilmezse (bizim kipi, API yuvası) "basladi" isteği ek alan taşımaz', async () => {
  const gorev = { id: 'b1', kime: 'cihaz', durum: 'bekliyor', kimden: 'x', baslik: 'b', metin: 'm' };
  const argler = [];
  const ajan = require.resolve('./ajan');
  delete require.cache[ajan];
  const eski = Module._load;
  class SahteIstemci {
    async durum() { return { simdi: Date.now(), dosyalar: [], gorevler: [gorev] }; }
    async gorev() { return { ...gorev }; }
    async otomatikMi() { return true; }
    async gorevGuncelle(...a) { argler.push(a); gorev.durum = a[1]; }
  }
  Module._load = function (istek, ebeveyn, isMain) {
    if (istek === '../mcp/istemci') return { Istemci: SahteIstemci, gorevIstemi: () => 'istem' };
    return eski.call(this, istek, ebeveyn, isMain);
  };
  let A;
  try { A = require(ajan); } finally { Module._load = eski; }
  const ev = path.join(__dirname, '..', '..', 'bridg3-tanitim', 'gelistirme', 'ev');
  const dizin = path.join(fs.existsSync(ev) ? ev : path.join(__dirname, '.ev-deneme'), 'ajan-e1-bizim');
  fs.rmSync(dizin, { recursive: true, force: true }); fs.mkdirSync(dizin, { recursive: true });
  await A.tur(dizin, { cihaz: 'cihaz', tur: 'codex' }, () => {}, () => {});
  await bekle();
  assert.equal(argler.length, 1);
  assert.equal(argler[0][1], 'basladi');
  assert.equal(argler[0][3], undefined);
});
