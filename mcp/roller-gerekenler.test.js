// roller.json "gerekenler" kataloğu -> mcp/isci-sec.js GEREKENLER. Dosya yokken liste tabanla birebir aynı kalır.
// node --test mcp/roller-gerekenler.test.js — yalnız geçici dizin; ~/.cihaz-koprusu altına yazılmaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const GECICI = fs.mkdtempSync(path.join(os.tmpdir(), 'roller-gereken-'));
test.after(() => fs.rmSync(GECICI, { recursive: true, force: true }));

const BIZIM_TABAN = ['premiere', 'ame', 'whisper', 'ffmpeg', 'python3', 'node', 'gpu', 'mac', 'windows'];

// Ayrı süreç: modül önbelleği ve gerçek ev dizini karışmasın.
function surec(kod, dosya) {
  const env = { ...process.env, BRIDG3_ROLLER_DOSYA: dosya, HOME: GECICI };
  return JSON.parse(execFileSync(process.execPath, ['-e', kod], { cwd: __dirname, env, encoding: 'utf8' }));
}
const yaz = (ad, o) => { const f = path.join(GECICI, ad); fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o)); return f; };
const sablon = ek => ({ ...require('../ortak/roller-sablon/tek-claude.json'), ...ek });

test('dosya yokken: GEREKENLER tabanla aynı (bugünkü liste), mcp yüklenince de değişmez', () => {
  const I = require('./isci-sec');
  assert.deepEqual(I.GEREKENLER, I.TABAN_GEREKENLER);
  for (const k of BIZIM_TABAN) assert.ok(k in I.TABAN_GEREKENLER, k);
  const r = surec(`const R=require('../ortak/roller.cjs');R.etkin();const I=require('./isci-sec');console.log(JSON.stringify({g:I.GEREKENLER,t:I.TABAN_GEREKENLER,k:R.etkin().kaynak}))`, path.join(GECICI, 'yok.json'));
  assert.equal(r.k, 'gomulu');
  assert.deepEqual(r.g, r.t);
  assert.throws(() => I.gerekenlerTemizle(['blender']));
});

test('katalog verilince: yeni ad kabul edilir, görünen ad gelir, eşleşme araclar ile', () => {
  const f = yaz('ek.json', sablon({ gerekenler: { blender: 'Blender' }, roller: sablon().roller.map(r => r.id === 'genel' ? { ...r, gerekenler: ['blender'] } : r) }));
  const r = surec(`require('../ortak/roller.cjs').etkin();const I=require('./isci-sec');console.log(JSON.stringify({
    g:I.GEREKENLER.blender, t:I.gerekenlerTemizle(['blender','ffmpeg']), e:I.eksikGerekenler({araclar:['blender']},['blender']), y:I.eksikGerekenler({araclar:[]},['blender'])}))`, f);
  assert.deepEqual(r, { g: 'Blender', t: ['blender', 'ffmpeg'], e: [], y: ['blender'] });
});

test('mcp.js aynı katalogu kendi yükler (ekGerekenleriUygula)', () => {
  const I = require('./isci-sec');
  const ek = I.rollerGerekenleri(JSON.stringify(sablon({ gerekenler: { blender: 'Blender' } })));
  assert.deepEqual(ek, { blender: 'Blender' });
  const kaynak = fs.readFileSync(path.join(__dirname, 'mcp.js'), 'utf8');
  assert.match(kaynak, /ekGerekenleriUygula\(I\)/);
  assert.match(kaynak, /ekGerekenleriUygula\(yeni\)/);
});

test('geçersiz katalog yok sayılır, taban adı ezilemez; roller.cjs dosyayı reddeder', () => {
  const I = require('./isci-sec');
  assert.ok(I.ekGerekenHatalari({ ffmpeg: 'X' }).length);
  assert.ok(I.ekGerekenHatalari({ 'Bad Name': 'X' }).length);
  assert.ok(I.ekGerekenHatalari([]).length);
  assert.deepEqual(I.rollerGerekenleri('{bozuk'), {});
  assert.deepEqual(I.rollerGerekenleri({ surum: 1, roller: [], gerekenler: { ffmpeg: 'X' } }), {});
  I.gerekenlerAyarla({ ffmpeg: 'X' });
  assert.deepEqual(I.GEREKENLER, I.TABAN_GEREKENLER);
  I.gerekenlerAyarla({ blender: 'Blender' });
  assert.equal(I.GEREKENLER.blender, 'Blender');
  I.gerekenlerAyarla(null);
  assert.deepEqual(I.GEREKENLER, I.TABAN_GEREKENLER);
  const f = yaz('kotu.json', sablon({ gerekenler: { ffmpeg: 'X' } }));
  const r = surec(`const R=require('../ortak/roller.cjs');const y=R.yukle();R.etkin();const I=require('./isci-sec');console.log(JSON.stringify({k:y.kaynak,h:y.hatalar.length,esit:JSON.stringify(I.GEREKENLER)===JSON.stringify(I.TABAN_GEREKENLER)}))`, f);
  assert.deepEqual(r, { k: 'gomulu', h: 1, esit: true });
  // katalogda olmayan ad rolde kullanılamaz
  const f2 = yaz('bilinmeyen.json', sablon({ roller: sablon().roller.map(r => r.id === 'genel' ? { ...r, gerekenler: ['blender'] } : r) }));
  const r2 = surec(`console.log(JSON.stringify(require('../ortak/roller.cjs').yukle().kaynak))`, f2);
  assert.equal(r2, 'gomulu');
});
