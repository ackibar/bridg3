// Görev "gerekenler"i: işçi eleme (isciSec), ekip imzası uyumu, sunucunun sakladığı biçim.
// node --test mcp/gerekenler.test.js  — sunucuya hiçbir şey gitmez (istemcinin json'u yakalanır).

const test = require('node:test');
const assert = require('node:assert/strict');
// Gerekçenin kodu (nedenler) hesap-secim.test.js'te ayrıca denetlenir; burada Türkçe metin.
const kodsuz = ({ nedenler, ...r }) => r;
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Istemci, isciSec, gerekenlerTemizle, yetenekEtiketleri, eksikGerekenler, gorevIstemi } = require('./istemci');
const ekip = require('./ekip');

const sunucu = () => import('../sunucu/src/yetenek.js');

const GB = 2 ** 30;
const MAC = { platform: 'darwin', cpu: { model: 'Apple M1 Max', cekirdek: 10 }, ram: 32 * GB, gpu: ['Apple M1 Max'], disk: { bos: 1.2e12 }, uygulamalar: { premiere: '2025', ame: '2025' }, araclar: ['ffmpeg', 'node'], whisper: ['mlx_whisper'] };
const PC1 = { platform: 'win32', cpu: { model: '11th Gen Intel(R) Core(TM) i5-11400H @ 2.70GHz', cekirdek: 12 }, ram: 32 * GB, gpu: ['NVIDIA GeForce RTX 3060 Laptop GPU'], uygulamalar: { premiere: '2026', ame: '2026' }, araclar: ['node'], whisper: [] };
const ESKI_LAPTOP = { platform: 'win32', cpu: { model: 'Intel(R) Core(TM) i7-8550U' }, gpu: ['Intel(R) UHD Graphics 620', 'AMD Radeon(TM) Graphics'], uygulamalar: {}, araclar: ['ffmpeg', 'node'], whisper: [] };

const SIMDI = 1_800_000_000_000;
// Mac ile Mac-GM aynı makine (aynı yetenek); Mac-2 aynı Mac'te ikinci hesap. "Eski" yetenek bildirmeyen eski servis.
function ortam({ cihazlar, kullanim } = {}) {
  return {
    durum: { cihazlar: cihazlar || [
      { ad: 'Mac', son: SIMDI, yetenek: MAC },
      { ad: 'Mac-2', son: SIMDI, yetenek: MAC },
      { ad: 'Mac-GM', son: SIMDI, yetenek: MAC },
      { ad: 'PC1', son: SIMDI, yetenek: PC1 },
      { ad: 'Laptop', son: SIMDI, yetenek: ESKI_LAPTOP },
      { ad: 'Eski', son: SIMDI },
      { ad: 'Studio', son: SIMDI - 3600e3, yetenek: { ...MAC, uygulamalar: { resolve: true } } }, // çevrimdışı
    ] },
    kullanim: { simdi: SIMDI, kullanim: kullanim || {
      Mac: { hesap: 'a', bes: { yuzde: 50 }, zaman: SIMDI },
      'Mac-2': { hesap: 'b', bes: { yuzde: 10 }, zaman: SIMDI },
      PC1: { hesap: 'c', bes: { yuzde: 30 }, zaman: SIMDI },
      Laptop: { hesap: 'd', bes: { yuzde: 5 }, zaman: SIMDI },
      Eski: { hesap: 'e', bes: { yuzde: 1 }, zaman: SIMDI },
    } },
  };
}

test('gerekenler temizlenir: eşanlamlılar, tekrar, metin biçimleri; bilinmeyen hata verir', () => {
  assert.deepEqual(gerekenlerTemizle(['Premiere', 'media encoder', 'AE', 'DaVinci', 'python', 'ame']), ['premiere', 'ame', 'after-effects', 'resolve', 'python3']);
  assert.deepEqual(gerekenlerTemizle('["ffmpeg","whisper"]'), ['ffmpeg', 'whisper']);
  assert.deepEqual(gerekenlerTemizle('gpu, ffmpeg'), ['gpu', 'ffmpeg']);
  assert.deepEqual(gerekenlerTemizle(undefined), []);
  assert.throws(() => gerekenlerTemizle(['premiere', 'photoshop']), /Bilinmeyen gereken: "photoshop"/);
});

test('GPU etiketi yalnız güçlü GPU\'da: tümleşik Intel UHD ve "AMD Radeon Graphics" sayılmaz', () => {
  assert.ok(yetenekEtiketleri(MAC).includes('gpu'));
  assert.ok(yetenekEtiketleri(PC1).includes('gpu'));
  assert.ok(!yetenekEtiketleri(ESKI_LAPTOP).includes('gpu'));
  assert.deepEqual(eksikGerekenler(ESKI_LAPTOP, ['ffmpeg', 'gpu', 'premiere']), ['gpu', 'premiere']);
  // Sunucudan metin olarak gelse de okunur; bozuksa hiçbir şeyi karşılamaz.
  assert.deepEqual(eksikGerekenler(JSON.stringify(PC1), ['premiere']), []);
  assert.deepEqual(eksikGerekenler('{bozuk', ['premiere']), ['premiere']);
});

test('gerekenler yoksa seçim doluluk kuralıyla: en boş Claude hesabı', () => {
  const { durum, kullanim } = ortam();
  assert.deepEqual(kodsuz(isciSec('Mac', durum, kullanim)), { ad: 'Eski', neden: 'en boş (%1 dolu)' });
});

test('gerekenleri karşılamayan işçi elenir; kalanlar arasında en boşu seçilir', () => {
  const { durum, kullanim } = ortam();
  // Premiere: Mac-2 (%10), PC1 (%30), Mac-GM (kullanım yok). Eski ve Laptop elenir.
  assert.deepEqual(kodsuz(isciSec('Mac', durum, kullanim, ['premiere'])), { ad: 'Mac-2', neden: 'en boş uygun hesap (%10 dolu) · Premiere var' });
  // Whisper yalnız Mac'in kendi makinesinde: Mac-2 (aynı makine, başka hesap).
  assert.equal(isciSec('PC1', durum, kullanim, ['whisper']).ad, 'Mac-2');
  // GPU + ffmpeg: Laptop'ta GPU yok, PC1'de ffmpeg yok → Mac makinesi.
  assert.equal(isciSec('PC1', durum, kullanim, ['gpu', 'ffmpeg']).ad, 'Mac-2');
});

test('gönderenle aynı hesap artık elenmez (hesap başına tek kota); Claude hesapları doluysa Gemini yuvasına düşer', () => {
  const { durum, kullanim } = ortam();
  kullanim.kullanim['Mac-2'].hesap = 'a'; // Mac ile aynı hesap, %50
  kullanim.kullanim.PC1.bes.yuzde = 95; // dolu
  assert.deepEqual(kodsuz(isciSec('Mac', durum, kullanim, ['premiere'])), { ad: 'Mac-2', neden: 'en boş uygun hesap (%50 dolu) · Premiere var' });
  kullanim.kullanim.Mac.bes.yuzde = 92;
  assert.deepEqual(kodsuz(isciSec('Mac', durum, kullanim, ['premiere'])), { ad: 'Mac-GM', neden: 'Claude hesapları dolu (Hesap 1 %92, Hesap 4 %95) · Premiere var' });
});

test('hiçbir işçi karşılamıyorsa açık hata', () => {
  const { durum, kullanim } = ortam({ cihazlar: [{ ad: 'Mac', son: SIMDI, yetenek: MAC }, { ad: 'Laptop', son: SIMDI, yetenek: ESKI_LAPTOP }] });
  assert.deepEqual(isciSec('Mac', durum, kullanim, ['premiere']), { hata: 'Premiere olan çevrimiçi makine yok' });
  // Yetenek bildirmeyen işçi adıyla belirtilir; çevrimdışı işçi sayılmaz.
  const o = ortam();
  assert.deepEqual(isciSec('Mac', o.durum, o.kullanim, ['resolve']), { hata: 'DaVinci Resolve olan çevrimiçi makine yok (yetenek bildirmeyen: Eski)' });
  assert.deepEqual(isciSec('Mac', o.durum, o.kullanim, ['premiere', 'after-effects']), { hata: 'Premiere + After Effects olan çevrimiçi makine yok (yetenek bildirmeyen: Eski)' });
  // Karşılayan tek yuva gönderenle aynı hesapta: eskiden hata, şimdi o yuva seçilir. Hesabı doluysa açık hata.
  const t = ortam({ cihazlar: [{ ad: 'Mac', son: SIMDI, yetenek: MAC }, { ad: 'Mac-2', son: SIMDI, yetenek: MAC }] });
  t.kullanim.kullanim['Mac-2'].hesap = 'a';
  assert.equal(isciSec('Mac', t.durum, t.kullanim, ['whisper']).ad, 'Mac-2');
  t.kullanim.kullanim.Mac.bes.yuzde = 95;
  assert.deepEqual(isciSec('Mac', t.durum, t.kullanim, ['whisper']), { hata: 'Claude hesapları dolu (Hesap 1 %95); çevrimiçi yedek işçi yok.' });
});

// Gerekenler alanı eklenmeden önceki imzalanan alanlar (mcp/ekip.js'in eski hali).
function eskiImza(ayar, g) {
  const kanonik = v => Array.isArray(v) ? `[${v.map(kanonik).join(',')}]`
    : v && typeof v === 'object' ? `{${Object.keys(v).filter(k => v[k] !== undefined && v[k] !== null).sort().map(k => `${JSON.stringify(k)}:${kanonik(v[k])}`).join(',')}}`
    : JSON.stringify(v);
  const alanlar = { kimden: g.kimden, kime: g.kime, baslik: g.baslik, metin: g.metin, proje: g.proje || null, kutuphane: g.kutuphane || null, model: g.model || null, efor: g.efor || null };
  return crypto.createHmac('sha256', Buffer.from(ayar.ekip, 'hex')).update(`bridg3-ekip-v1\ngorev\n${kanonik(alanlar)}`).digest('hex');
}

function istemci() {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-gerek-'));
  const ayar = { sunucu: 'http://127.0.0.1:9', anahtar: 'x', cihaz: 'Mac', ekip: crypto.randomBytes(32).toString('hex') };
  fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify(ayar));
  const k = new Istemci(ayar, dizin);
  k.giden = [];
  k.json = async (yontem, yol, govde) => { k.giden.push({ yontem, yol, govde }); return { id: '0123456789abcdef' }; };
  return { k, ayar };
}

// Sunucunun görevi sakladığı biçim (sunucu/src/index.js gorevOlustur).
async function sakla(govde) {
  const { gerekenlerListesi } = await sunucu();
  return { ...govde, kutuphane: govde.kutuphane ? JSON.stringify(govde.kutuphane) : null, proje: govde.proje || null, gerekenler: gerekenlerListesi(govde.gerekenler), id: '0123456789abcdef', olusma: SIMDI };
}

test('imza uyumu: gerekenler olmayan eski görev imzası hâlâ geçerli', async () => {
  const { k, ayar } = istemci();
  const g = { kimden: 'Mac', kime: 'PC1', baslik: 'Eski görev', metin: 'Bir şey yap', proje: null, kutuphane: null, model: 'sonnet', efor: null };
  const satir = { ...g, ekip_imza: eskiImza(ayar, g), gerekenler: null }; // göç sonrası sütun boş
  assert.equal(ekip.gorevEkiptenMi(ayar, satir), true);
  assert.equal(ekip.gorevEkiptenMi(ayar, { ...satir, gerekenler: undefined }), true); // göç öncesi sunucu
  // Yeni istemcinin gerekensiz görevi de eski biçimle aynı imzayı üretir.
  await k.gorevGonder({ kime: 'PC1', baslik: 'Eski görev', metin: 'Bir şey yap', model: 'sonnet' });
  assert.equal(k.giden[0].govde.ekip_imza, eskiImza(ayar, g));
  assert.equal(k.giden[0].govde.gerekenler, undefined);
});

test('imza: gerekenler imzalanır, sunucunun sakladığı biçimle doğrulanır, değiştirilirse geçersiz', async () => {
  const { k, ayar } = istemci();
  await k.gorevGonder({ kime: 'PC1', baslik: 'Render', metin: 'AME ile render et', gerekenler: ['Media Encoder', 'premiere', 'ame'] });
  const { govde } = k.giden[0];
  assert.deepEqual(govde.gerekenler, ['ame', 'premiere']);
  const satir = await sakla(govde);
  assert.equal(satir.gerekenler, '["ame","premiere"]');
  assert.equal(ekip.gorevEkiptenMi(ayar, satir), true);
  assert.equal(ekip.gorevEkiptenMi(ayar, { ...satir, gerekenler: '["ame"]' }), false);
  assert.equal(ekip.gorevEkiptenMi(ayar, { ...satir, gerekenler: null }), false);
  assert.notEqual(govde.ekip_imza, eskiImza(ayar, satir));
  // İşçinin istemi gerekenleri söyler.
  assert.match(gorevIstemi(satir), /^Gerekenler: AME, Premiere /m);
  assert.doesNotMatch(gorevIstemi({ ...satir, gerekenler: null }), /Gerekenler/);
});

test('sunucu: gerekenler biçimi ve yetenek temizliği', async () => {
  const { gerekenlerListesi, yetenekTemizle, yetenekOku } = await sunucu();
  assert.equal(gerekenlerListesi(['premiere', 'premiere', 'Kötü Ad', 'ame', 3]), '["premiere","ame"]');
  assert.equal(gerekenlerListesi([]), null);
  assert.equal(gerekenlerListesi('premiere'), null);
  assert.equal(yetenekTemizle('metin'), null);
  const y = yetenekTemizle({ ...MAC, zaman: SIMDI, fazla: 'x', gpu: ['Apple M1 Max', 'a\u0000b'], uygulamalar: { premiere: '2025', 'Kötü': true, ame: false } });
  assert.deepEqual(Object.keys(y).sort(), ['araclar', 'cpu', 'disk', 'gpu', 'platform', 'ram', 'uygulamalar', 'v', 'whisper', 'zaman']);
  assert.deepEqual([y.gpu, y.uygulamalar], [['Apple M1 Max'], { premiere: '2025' }]);
  // Saklanıp okunan yetenek aynı etiketleri verir.
  assert.deepEqual(yetenekEtiketleri(yetenekOku(JSON.stringify(yetenekTemizle(MAC)))), yetenekEtiketleri(MAC));
});
