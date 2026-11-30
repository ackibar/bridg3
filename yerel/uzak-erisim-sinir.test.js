'use strict';

// Uzak erişim sınır testleri: açık/kapalı erişim, istek ömrü, bozuk ayar/yanıt,
// geçersiz adres, tam kilit ön koşulları ve betik üretimi. Ağ, ssh ve süreç başlatma sahte;
// üretim kodu değiştirilmez, gerçek bildirim gönderilmez (--kuru).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const uzak = require('./uzak-erisim');

const gecici = onek => fs.mkdtempSync(path.join(os.tmpdir(), onek));

function yanit(veri, { ok = true, status = 200, json } = {}) {
  return { ok, status, json: json || (async () => veri) };
}

// fetch sahtesi: yanıtlar sırayla döner, son yanıt tekrarlanır. Hatalar fırlatılır.
function sahteFetch(...yanitlar) {
  const cagrilar = [];
  let i = 0;
  global.fetch = async (url, secenek) => {
    cagrilar.push({ url: String(url), secenek });
    const y = yanitlar[Math.min(i++, yanitlar.length - 1)];
    if (y instanceof Error) throw y;
    return typeof y === 'function' ? y(url, secenek) : y;
  };
  return cagrilar;
}

// Konsol çıktısını toplar (kuru bağlanma mesajları, bildirim satırları).
function sessiz() {
  const eski = console.log;
  const satirlar = [];
  console.log = (...a) => satirlar.push(a.join(' '));
  return { satirlar, bitir: () => { console.log = eski; } };
}

let eskiFetch;
test.beforeEach(() => { eskiFetch = global.fetch; });
test.afterEach(() => { global.fetch = eskiFetch; });

const AYAR = { sunucu: 'https://ornek.invalid', anahtar: 'k1', cihaz: 'Mac' };

test('geçersiz --ne kullanım hatası verir ve ağa çıkmaz', async () => {
  let cagrildi = false;
  global.fetch = async () => { cagrildi = true; };
  await assert.rejects(uzak.iste(AYAR, ['--ne', 'yazici', '--kuru']), /kullanım: kopru erisim-iste/);
  assert.equal(cagrildi, false);
});

test('hedef verilmezse Mac için istek atar; açık erişimde hemen kuru bağlanır', async () => {
  const cagrilar = sahteFetch(yanit({ acik: true, adres: '100.64.12.34' }));
  const k = sessiz();
  try {
    await uzak.iste({ ...AYAR, cf_erisim: { id: 'kapı', gizli: 'gizli' } }, ['--ne', 'ekran', '--kuru']);
  } finally { k.bitir(); }
  assert.equal(cagrilar.length, 1);
  assert.equal(cagrilar[0].url, 'https://ornek.invalid/erisim/iste');
  assert.equal(cagrilar[0].secenek.method, 'POST');
  assert.equal(cagrilar[0].secenek.headers.authorization, 'Bearer k1');
  assert.equal(cagrilar[0].secenek.headers['x-kopru-kapi-id'], 'kapı');
  assert.equal(cagrilar[0].secenek.headers['content-type'], 'application/json');
  assert.ok(cagrilar[0].secenek.signal, 'istek zaman aşımı sinyali taşınır');
  assert.deepEqual(JSON.parse(cagrilar[0].secenek.body), { hedef: 'Mac', ne: 'ekran' });
  assert.match(k.satirlar.join('\n'), /Bağlanılacak .*100\.64\.12\.34/);
});

test('sunucu adresinin sondaki eğik çizgileri tekilleştirilir', async () => {
  const cagrilar = sahteFetch(yanit({ acik: true, adres: '100.64.0.9' }));
  const k = sessiz();
  try {
    await uzak.iste({ ...AYAR, sunucu: 'https://ornek.invalid///' }, ['--ne', 'ekran', '--kuru']);
  } finally { k.bitir(); }
  assert.equal(cagrilar[0].url, 'https://ornek.invalid/erisim/iste');
});

test('Tailscale aralığı dışındaki adres bağlanmadan reddedilir', async () => {
  sahteFetch(yanit({ acik: true, adres: '192.168.1.5' }));
  const k = sessiz();
  try {
    await assert.rejects(uzak.iste(AYAR, ['--ne', 'ekran', '--kuru']), /Tailscale adresi bilinmiyor/);
  } finally { k.bitir(); }
});

test('kapalı erişimde istek ömrü dolunca yanıt yok hatası verir', async () => {
  const cagrilar = sahteFetch(yanit({ acik: false, id: 'istek-1', omur: -5000 }));
  const k = sessiz();
  try {
    await assert.rejects(uzak.iste(AYAR, ['--ne', 'ekran', '--kuru']), /Mac yanıt vermedi/);
  } finally { k.bitir(); }
  assert.equal(cagrilar.length, 1, 'ömür dolduğunda durum sorgusu yapılmaz');
});

test('telefondan reddedilen istek hata olarak döner', async () => {
  const cagrilar = sahteFetch(
    yanit({ acik: false, id: 'istek-2', omur: 0 }),
    yanit({ durum: 'reddedildi' }),
  );
  const k = sessiz();
  try {
    await assert.rejects(uzak.iste(AYAR, ['--ne', 'ekran', '--kuru']), /Telefondan reddedildi/);
  } finally { k.bitir(); }
  assert.equal(cagrilar.length, 2, 'bir durum sorgusu yapılır');
  assert.equal(cagrilar[1].secenek.method, 'GET');
  assert.equal(cagrilar[1].url, 'https://ornek.invalid/erisim/istek/istek-2');
});

test('HTTP hatasında sunucunun hata metni korunur', async () => {
  sahteFetch(yanit({ hata: 'Anahtar geçersiz' }, { ok: false, status: 403 }));
  const k = sessiz();
  try {
    await assert.rejects(uzak.iste(AYAR, ['--ne', 'ekran', '--kuru']), /Anahtar geçersiz/);
  } finally { k.bitir(); }
});

test('HTTP hatasında gövde yoksa durum kodu gösterilir', async () => {
  sahteFetch(yanit(null, { ok: false, status: 500, json: async () => { throw new Error('boş'); } }));
  const k = sessiz();
  try {
    await assert.rejects(uzak.iste(AYAR, ['--ne', 'ekran', '--kuru']), /HTTP 500/);
  } finally { k.bitir(); }
});

test('dosya erişimi onay beklemez, tek istek atar ve Gezgin komutunu yazar', async () => {
  const cagrilar = sahteFetch(yanit({ bilgi: 'SMB hazır', adres: '100.64.5.6' }));
  const k = sessiz();
  try {
    await uzak.iste(AYAR, ['--ne', 'dosya', '--kuru']);
  } finally { k.bitir(); }
  assert.equal(cagrilar.length, 1);
  assert.equal(JSON.parse(cagrilar[0].secenek.body).ne, 'dosya');
  const cikti = k.satirlar.join('\n');
  assert.match(cikti, /Mac dosyaları/);
  assert.match(cikti, /explorer\.exe/);
  assert.match(cikti, /100\.64\.5\.6/);
});

test('bozuk ayar (sunucu yok) ağa çıkmadan hata verir', async () => {
  let cagrildi = false;
  global.fetch = async () => { cagrildi = true; };
  const k = sessiz();
  try {
    await assert.rejects(uzak.iste({ anahtar: 'k1' }, ['--ne', 'ekran', '--kuru']), TypeError);
  } finally { k.bitir(); }
  assert.equal(cagrildi, false);
});

test('ekip anahtarı yokken tam kilit isteği ağa çıkmadan reddedilir', async () => {
  let cagrildi = false;
  global.fetch = async () => { cagrildi = true; };
  await assert.rejects(uzak.tamKilitIste({ ...AYAR, ekip: 'kisa' }, gecici('uzak-kilit-'), ['--kuru']), /ekip anahtarı yok/);
  assert.equal(cagrildi, false);
});

test('tam kilit --kuru imzalı gövdeyi yazar, acil kilidi diske koymaz', async () => {
  const d = gecici('uzak-kilit-kuru-');
  const k = sessiz();
  try {
    await uzak.tamKilitIste({ ...AYAR, ekip: 'a'.repeat(64) }, d, ['--kuru']);
  } finally { k.bitir(); }
  const satir = k.satirlar.find(s => s.startsWith('(kuru) POST /acil '));
  assert.ok(satir, 'kuru istek yazılır');
  const govde = JSON.parse(satir.slice('(kuru) POST /acil '.length));
  assert.equal(govde.cihaz, 'Mac');
  assert.equal(govde.acik, true);
  assert.equal(govde.tam.niyet.tur, 'tam_kilit');
  assert.equal(govde.tam.niyet.kimden, 'Mac');
  assert.match(govde.tam.imza, /^[0-9a-f]{64}$/);
  assert.equal(fs.existsSync(path.join(d, 'acil.kilit')), false);
});

test('geçersiz uzunluktaki ekip anahtarı ekip anahtarı sayılmaz', async () => {
  await assert.rejects(
    uzak.tamKilitIste({ ...AYAR, ekip: 'a'.repeat(63) }, gecici('uzak-kilit-kisa-'), ['--kuru']),
    /ekip anahtarı yok/,
  );
});

test("macOnarBetigi geçerli host'u kabuğa gömmeden kullanır, enjeksiyonu mac'e düşürür", () => {
  assert.match(uzak.macOnarBetigi({ mac_ssh: 'mac-mini.local' }), /ssh\.exe[^\n]*'mac-mini\.local'/);
  for (const kotu of ['mac; echo pwn', 'mac$(id)', 'a'.repeat(65), '', null]) {
    const betik = uzak.macOnarBetigi({ mac_ssh: kotu });
    assert.match(betik, /'mac'/, `geçersiz host (${String(kotu)}) mac'e düşer`);
    assert.doesNotMatch(betik, /pwn|\$\(id\)/);
  }
  const betik = uzak.macOnarBetigi({});
  assert.match(betik, /Bridg3/);
  assert.match(betik, /guvenli-yeniden-baslat/);
  assert.match(betik, /--zorla/);
  assert.match(betik, /çalışan görev/);
});

test('TAM_KILIT_ONAY çıkış kodlarını ve Windows Hello kapısını korur', () => {
  assert.match(uzak.TAM_KILIT_ONAY, /Bridg3: Tam kilit/);
  assert.match(uzak.TAM_KILIT_ONAY, /UserConsentVerifier/);
  assert.match(uzak.TAM_KILIT_ONAY, /exit 3/);
  assert.match(uzak.TAM_KILIT_ONAY, /exit 4/);
  assert.match(uzak.TAM_KILIT_ONAY, /exit 1/);
  assert.match(uzak.TAM_KILIT_ONAY, /exit 0/);
});

test('bomluYaz BOM ekler, satır sonlarını CRLF yapar ve Türkçeyi korur', () => {
  const d = gecici('uzak-bom-');
  const f = path.join(d, 'betik.ps1');
  try {
    uzak.bomluYaz(f, 'satır\nikinci\r\nüçüncü');
    const b = fs.readFileSync(f);
    assert.deepEqual([...b.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
    assert.equal(b.subarray(3).toString('utf8'), 'satır\r\nikinci\r\nüçüncü');
    assert.doesNotMatch(b.subarray(3).toString('utf8'), /\r\r\n/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

// Bulgu (üretim kodu değiştirilmedi): TAILSCALE_IP son sekizlileri 255 ile sınırlamaz,
// yani "100.64.999.999" geçerli sayılıp bağlanma denemesine girer.
test.todo('Tailscale adresinde 255 üstü sekizli reddedilmeli (100.64.999.999 şu an kabul ediliyor)');

test('evSahibi Mac dışında açık hata verir', async () => {
  const eskiPlatform = process.platform;
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  try {
    await assert.rejects(uzak.evSahibi(gecici('uzak-ev-'), AYAR, 'durum', ['--kuru']), /yalnız Mac'te/);
  } finally {
    Object.defineProperty(process, 'platform', { value: eskiPlatform, configurable: true });
  }
});

test('kısayol listesi base64 ile gidiş-dönüş: Türkçe harfler korunur', () => {
  const veri = { liste: [{ ad: 'Mac ekranına bağlan', aciklama: 'Mac: dosyaları Gezgin\'de aç — ığüşöçİ' }], eski: ['Mac ekranina baglan'] };
  const b64 = uzak.kisayolKodla(veri);
  assert.match(b64, /^[A-Za-z0-9+/=]+$/);
  assert.deepEqual(uzak.kisayolCoz(b64), veri);
});

test('kisayollar --kuru: eski adlar taşınacaklar olarak listelenir, yeni adlar listede değildir', () => {
  const satirlar = [];
  const eski = console.log;
  console.log = (...a) => satirlar.push(a.join(' '));
  try { uzak.kisayollar({ cihaz: 'Win' }, gecici('ks-'), '/x/kopru.js', ['--kuru']); } finally { console.log = eski; }
  const cikti = satirlar.join('\n');
  assert.match(cikti, /eski-kisayollar/);
  assert.match(cikti, /Mac kurgu\.lnk/);
  assert.match(cikti, /Mac ekranina baglan\.lnk/);
  assert.ok(!uzak.eskiAdlar('Mac').includes('Mac ekranına bağlan'));
  assert.ok(!uzak.eskiAdlar('Mac').includes("Mac'i onar"));
});
