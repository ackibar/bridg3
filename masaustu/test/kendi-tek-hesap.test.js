// Kural A (kendi kipinde tek hesap) ve Kural E5 (alt süreç ortamında giriş tokenı yok): masaüstü ana süreç tarafı.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { hesaplariCoz, hesapOrtami } = require('../ana/hesaplar');
const { CliOturum, TURLER } = require('../ana/cli-oturum');
const { TOKEN_DEGISKENLERI } = require('../../ortak/cli-ortam.cjs');

const EV = path.join(path.sep, 'ev', 'yerel');
const K1 = path.join(EV, '.cihaz-koprusu'), K2 = path.join(EV, '.cihaz-koprusu-2');
const SAHTE = Object.fromEntries(TOKEN_DEGISKENLERI.map(k => [k, 'sahte']));

test('Kural A: kendi kipinde ek hesap dizini olsa da hesap listesi tektir; bizim kipinde iki hesap', () => {
  const ayar = { [K1]: { cihaz: 'Ana' }, [K2]: { cihaz: 'Ana-2' } };
  const o = { env: {}, ev: EV, ayarOku: d => ayar[d] || {}, varMi: () => true };
  assert.deepEqual(hesaplariCoz({ ...o, kendi: true }).map(h => h.no), [1]);
  assert.deepEqual(hesaplariCoz({ ...o, kendi: true, env: { KOPRU_DIZIN_2: K2 } }).map(h => h.no), [1]);
  assert.deepEqual(hesaplariCoz({ ...o, kendi: false }).map(h => h.no), [1, 2]);
});

test('Kural E5: hesap ortamı (claude -p, devam notu, kurulum) token taşımaz; API anahtarı kalır', () => {
  const o = hesapOrtami({ no: 1, kopru: K1, claude: null }, { ...SAHTE, ANTHROPIC_API_KEY: 'k', PATH: '/bin' }, EV);
  for (const k of TOKEN_DEGISKENLERI) assert.equal(k in o, false, k);
  assert.equal(o.ANTHROPIC_API_KEY, 'k');
  assert.equal(o.PATH, '/bin');
});

test('Kural E5: CLI oturumu (claude / codex / gemini) ortamında token yok', () => {
  for (const tur of TURLER) {
    const c = new CliOturum({ tur, ortam: { ...SAHTE, PATH: '/bin' } });
    for (const k of TOKEN_DEGISKENLERI) assert.equal(k in c.ortam, false, `${tur} ${k}`);
  }
});

test('Kural A: oturum devrinde kendi kipinde hesap 2 kabul edilmez; bizimde edilir', () => {
  const { secimTemizle } = require('../ana/oturum-devir');
  assert.deepEqual(secimTemizle({ hesap: 2 }, { tekHesap: true }), {});
  assert.deepEqual(secimTemizle({ hesap: 1 }, { tekHesap: true }), { hesap: 1 });
  assert.deepEqual(secimTemizle({ hesap: 2 }, { tekHesap: false }), { hesap: 2 });
});

test('Kural A: yönetici devrinde ek hesap hedefi kendi kipinde geçersiz', () => {
  const { devirKur } = require('../ana/yonetici-devir');
  const ortak = { yonetici: {}, dizin: path.join(path.sep, 'yok'), gonder: async () => ({}), oturumaYaz: () => {}, onayla: async () => false };
  const k = devirKur({ ...ortak, tekHesap: true }).baslat({ anahtar: 'a', hedef: 'ekhesap' });
  assert.equal(k.ok, false);
  const b = devirKur({ ...ortak, tekHesap: false, kurallarVar: () => false }).baslat({ anahtar: 'a', hedef: 'ekhesap' });
  assert.equal(b.ok, false);
  assert.notEqual(b.neden, k.neden, 'bizimde hedef geçerli, başka sebeple (kurallar yok) durur');
});

test('Madde 3: kendi kipinde hesap türünün işçileri roller/yuva listesinden (sabit ad yok)', () => {
  const { turIscileri, gizliHesapMi } = require('../ana/kullanim');
  const liste = [{ ad: 'Studyo', saglayici: 'claude', yonetici: true }, { ad: 'Studyo-CX', saglayici: 'codex' }, { ad: 'Studyo-OC', saglayici: 'opencode' }, { ad: 'Studyo-OR', saglayici: 'openrouter' }];
  assert.deepEqual(turIscileri('codex', { kendi: true, liste }), ['Studyo-CX']);
  assert.deepEqual(turIscileri('opencode', { kendi: true, liste }), ['Studyo-OC', 'Studyo-OR']);
  assert.deepEqual(turIscileri('codex', { kendi: false }), ['Mac-CX']);
  assert.equal(gizliHesapMi({ id: 'codex', tur: 'codex' }, ['Studyo-CX'], { kendi: true, liste }), true);
  assert.equal(gizliHesapMi({ id: 'codex', tur: 'codex' }, ['Mac-CX'], { kendi: true, liste }), false);
});

test('Madde 3 + Kural A: arayüz kartları kendi kipinde girdi.isciListesi ile; ek hesap ve sabit adlar yok', async () => {
  const { pathToFileURL } = require('url');
  const m = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-mantik.js')).href);
  const hm = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'havuz-mantik.js')).href);
  m.gizliIsciAyarla([]);
  const isciListesi = [
    { ad: 'Studyo', saglayici: 'claude', yonetici: true },
    { ad: 'Studyo-CX', saglayici: 'codex', havuz: true },
    { ad: 'Studyo-GM', saglayici: 'gemini', havuz: true },
    { ad: 'Studyo-OC', saglayici: 'opencode', havuz: true },
    { ad: 'Studyo-2', saglayici: 'claude', havuz: true },
  ];
  const r = m.isciKartlari({ simdi: Date.now(), kendi: true, isciListesi });
  assert.equal(r.yonetici.id, 'Studyo');
  assert.deepEqual(r.isciler.map(k => [k.id, k.ad]), [['Studyo-CX', 'Codex'], ['Studyo-GM', 'Gemini'], ['Studyo-OC', 'OpenCode']]);
  assert.deepEqual(hm.HAVUZ_ISCILER, ['Studyo-CX', 'Studyo-GM', 'Studyo-OC']);
  assert.deepEqual(hm.OPENCODE_ISCILER, ['Studyo-OC']);
  assert.equal(hm.tekHesapMi(), true);
  const b = m.isciKartlari({ simdi: Date.now() });
  assert.ok(b.isciler.some(k => k.id === 'Mac-2'), 'bizim sabit liste aynen');
  assert.ok(hm.HAVUZ_ISCILER.includes('Mac-2'));
  assert.equal(hm.tekHesapMi(), false);
});

test('Madde 3: ana süreç kendi kipinde işçi listesini gönderir (kaynak denetimi)', () => {
  const s = require('fs').readFileSync(path.join(__dirname, '..', 'ana', 'isciler.js'), 'utf8');
  assert.match(s, /kendiKip \? \{ kendi: true, isciListesi: require\('..\/..\/ortak\/roller.cjs'\).isciListesi\(\{ kendi: true \}\)/);
});
