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
