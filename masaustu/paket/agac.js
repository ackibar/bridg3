// Paketli Bridg3.app'in uygulama ağacı (Contents/Resources/app): kaynaktan yüklemek yerine depo düzeni içeri gömülür, böylece
// kodun yol varsayımları (masaustu/ana → ../../eklenti, ../../yerel, ../../sunucu/public, ../../simge) değişmeden çalışır ve
// kaynak klasörü silinse de uygulama açılır. Yalnız çalışan parçalar girer: test, deneme, duman, fixture ve belgeler girmez.
// node_modules'tan yalnız çalışma zamanı bağımlılıkları (node-pty: Mac ön derlemeleri, xterm) alınır; electron zaten uygulamanın kendisidir.
// Köke paket.json yazılır (sürüm, commit, zaman, mimari): paketli kipin işareti (ana/ilk-kurulum.js) ve son sağlam kopyanın adı (ana/saglam.js).
//   node masaustu/paket/agac.js <hedef-dizin> [--tur kendi]   (paket-mac.sh çağırır; hedef boş olmalı ya da yoksa oluşturulur)
// --platform win32 --pty <dizin>: Windows paketi (paket-win.sh). node-pty'den Mac ön derlemeleri girmez; yerine --pty ile verilen,
// özeti doğrulanmış win32-x64 ön derlemesi (paket/node-pty-al.js) prebuilds/win32-x64'e konur. paket.json'a platform: 'win32' yazılır.
// --tur kendi: üçüncü kişiye dağıtılan "kendi kurulumu" paketi; paket.json'a tur: 'kendi' yazılır (ortak/kimlik.cjs bunu okur:
// ayrı uygulama kimliği/userData, kişiye özel adresler boş, ek bölümler kapalı, ilk açılışta sihirbaz).

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const DEPO = path.resolve(__dirname, '..', '..');
// sunucu/src + sema.sql + package.json (type: module): yerel sunucu (mac-sunucu/sunucu.mjs) Worker kodunu buradan içe alır; eksikse
// kendi kurulumunda sunucu ERR_MODULE_NOT_FOUND ile açılmaz.
const GIRDILER = ['masaustu/ana', 'masaustu/arayuz', 'masaustu/package.json', 'ortak', 'mcp', 'yerel', 'sunucu/public', 'sunucu/src', 'sunucu/sema.sql', 'sunucu/package.json', 'simge', 'mac-sunucu'];
const MODULLER = [
  ['node-pty', ['package.json', 'LICENSE', 'lib', 'prebuilds/darwin-arm64', 'prebuilds/darwin-x64']],
  ['@xterm/xterm', ['package.json', 'LICENSE', 'lib', 'css']],
  ['@xterm/addon-fit', ['package.json', 'LICENSE', 'lib']],
];
// Yerel sunucunun (mac-sunucu/sunucu.mjs, kendi kurulumunda masaüstü başlatır) tek bağımlılığı: ws. GIRDILER node_modules'u atladığı
// için ayrıca mac-sunucu/node_modules'tan alınır; yoksa sunucu ERR_MODULE_NOT_FOUND ile açılmaz, telefon adımı hiç hazır olmaz.
const SUNUCU_MODULLER = [
  ['ws', ['package.json', 'LICENSE', 'index.js', 'wrapper.mjs', 'browser.js', 'lib']],
];
const ATLANAN_AD = new Set(['node_modules', '.git', '.DS_Store', 'fixtures', 'test', 'deneme']);
const ATLANAN_DESEN = /\.test\.(m?js)$|\.map$|\.tsbuildinfo$/;

// Kendi kurulumu paketine girmeyen kişiye özel veri dosyaları (yerine yalın karşılıkları kullanılır, ortak/kimlik.cjs).
const KENDI_DISI = ['masaustu/ana/oturum-kategori-sozluk.json', 'ortak/kimlik-bizim.json', 'sunucu/src/istasyon-adres.js'];
// Kendi paketinde dışarıda kalan ama içe alınan (import) dosyaların yerine yazılan yalın karşılıklar.
const KENDI_YERINE = { 'sunucu/src/istasyon-adres.js': 'export const ISTASYON_ADRESLERI = {};\n' };
// Kendi paketinde içeriği süzülerek yazılan dosyalar (depo içeriği -> paketteki içerik). bizim-duzen.json: ortak/roller.cjs kendi
// paketinde de kademe ve ücretsiz zincir model adlarını buradan alır; bize özel işçi/hesap/model satırları (yerel model, Gemini CLI
// bağlantıları, dağıtım sırası) pakete girmez. Yerine tek-claude rolleri + genel kataloglar yazılır; roller.dogrula ile geçerli kalır.
const KENDI_DONUSUM = {
  'ortak/roller-sablon/bizim-duzen.json': (icerik, depo) => {
    const b = JSON.parse(icerik);
    const t = JSON.parse(fs.readFileSync(path.join(depo, 'ortak', 'roller-sablon', 'tek-claude.json'), 'utf8'));
    return JSON.stringify({
      surum: b.surum, sablon: 'bizim-duzen',
      _aciklama: 'Genel katalog: kademe modelleri, ücretsiz zincir ve yasak paketleri. Roller tek Claude düzeninden.',
      roller: t.roller, baglantilar: t.baglantilar,
      kademe_modelleri: b.kademe_modelleri, yasak_paketleri: b.yasak_paketleri, ucretsiz_zincir: b.ucretsiz_zincir,
      dagitim: { ucuz_once: [] },
    }, null, 2) + '\n';
  },
};
const suzgec = y => !ATLANAN_AD.has(path.basename(y)) && !ATLANAN_DESEN.test(y);
const kendiSuzgec = depo => { const disi = new Set(KENDI_DISI.map(g => path.join(depo, g))); return y => suzgec(y) && !disi.has(y); };

// Depodaki commit (kısa) ve girdilerde değişiklik varsa "-kirli"; git yoksa null.
function commitAl(depo, calistir = execFileSync) {
  try {
    const sha = String(calistir('git', ['-C', depo, 'rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).trim();
    if (!/^[0-9a-f]{7,40}$/.test(sha)) return null;
    const kirli = String(calistir('git', ['-C', depo, 'status', '--porcelain', '--', ...GIRDILER], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).trim();
    return kirli ? `${sha}-kirli` : sha;
  } catch { return null; }
}

function agacKur({ depo = DEPO, hedef, simdi = Date.now, commit = commitAl(depo), mimari = process.arch, tur = null, platform = 'darwin', pty = null, fsMod = fs } = {}) {
  if (tur !== null && tur !== 'kendi') throw new Error(`bilinmeyen paket türü: ${tur}`);
  if (platform !== 'darwin' && platform !== 'win32') throw new Error(`bilinmeyen platform: ${platform}`);
  if (platform === 'win32' && (mimari !== 'x64' || !pty)) throw new Error('win32 paketi yalnız x64 ve --pty ön derleme klasörüyle kurulur');
  if (platform === 'win32' && !fsMod.existsSync(path.join(pty, 'pty.node'))) throw new Error(`win32 ön derlemesi eksik: ${pty}`);
  if (!hedef) throw new Error('hedef dizin gerekli');
  if (fsMod.existsSync(hedef) && fsMod.readdirSync(hedef).length) throw new Error(`hedef boş değil: ${hedef}`);
  fsMod.mkdirSync(hedef, { recursive: true });
  const filtre = tur === 'kendi' ? kendiSuzgec(depo) : suzgec;
  const kopyala = (kaynak, yer) => { fsMod.mkdirSync(path.dirname(yer), { recursive: true }); fsMod.cpSync(kaynak, yer, { recursive: true, filter: filtre, dereference: true }); };
  for (const g of GIRDILER) {
    const k = path.join(depo, g);
    if (!fsMod.existsSync(k)) throw new Error(`paketlenecek yok: ${g}`);
    kopyala(k, path.join(hedef, g));
  }
  const modulKok = path.join(depo, 'masaustu', 'node_modules');
  for (const [ad, parcalar] of MODULLER) {
    for (const p of parcalar) {
      // x64 paketinde arm64 ön derlemesi (Mach-O arm64 .node) bulunmaz; arm64 paketi eskisi gibi iki ön derlemeyi de taşır.
      if (mimari === 'x64' && p === 'prebuilds/darwin-arm64') continue;
      if (platform === 'win32' && p.startsWith('prebuilds/darwin-')) continue;
      const k = path.join(modulKok, ad, p);
      if (!fsMod.existsSync(k)) throw new Error(`bağımlılık eksik: ${ad}/${p} (masaustu'nde npm ci)`);
      kopyala(k, path.join(hedef, 'masaustu', 'node_modules', ad, p));
    }
  }
  const sunucuModulKok = path.join(depo, 'mac-sunucu', 'node_modules');
  for (const [ad, parcalar] of SUNUCU_MODULLER) {
    for (const p of parcalar) {
      const k = path.join(sunucuModulKok, ad, p);
      if (!fsMod.existsSync(k)) throw new Error(`bağımlılık eksik: ${ad}/${p} (mac-sunucu'da npm ci)`);
      kopyala(k, path.join(hedef, 'mac-sunucu', 'node_modules', ad, p));
    }
  }
  if (tur === 'kendi') {
    for (const [g, icerik] of Object.entries(KENDI_YERINE)) fsMod.writeFileSync(path.join(hedef, g), icerik);
    for (const [g, donustur] of Object.entries(KENDI_DONUSUM)) {
      const yer = path.join(hedef, g);
      if (fsMod.existsSync(yer)) fsMod.writeFileSync(yer, donustur(fsMod.readFileSync(path.join(depo, g), 'utf8'), depo));
    }
  }
  if (platform === 'win32') {
    // .pdb hata ayıklama dosyaları büyüktür ve çalışmaya gerekmez.
    fsMod.cpSync(pty, path.join(hedef, 'masaustu', 'node_modules', 'node-pty', 'prebuilds', 'win32-x64'),
      { recursive: true, filter: y => !/\.pdb$/i.test(y) && path.basename(y) !== '.tamam' });
  }
  const surum = JSON.parse(fsMod.readFileSync(path.join(depo, 'masaustu', 'package.json'), 'utf8')).version;
  const bilgi = { surum, commit, zaman: simdi(), mimari, ...(tur ? { tur } : {}), ...(platform === 'win32' ? { platform } : {}) };
  fsMod.writeFileSync(path.join(hedef, 'paket.json'), JSON.stringify(bilgi, null, 2));
  return bilgi;
}

module.exports = { agacKur, commitAl, GIRDILER, MODULLER, SUNUCU_MODULLER, KENDI_DISI, KENDI_YERINE, KENDI_DONUSUM };

if (require.main === module) {
  const a = process.argv.slice(2);
  const i = a.indexOf('--tur');
  const tur = i >= 0 ? a[i + 1] : null;
  const m = a.indexOf('--mimari');
  const mimari = m >= 0 ? a[m + 1] : process.arch;
  const pl = a.indexOf('--platform');
  const platform = pl >= 0 ? a[pl + 1] : 'darwin';
  const pt = a.indexOf('--pty');
  const pty = pt >= 0 ? path.resolve(a[pt + 1]) : null;
  const hedef = a.find((x, j) => !x.startsWith('--') && !['--tur', '--mimari', '--platform', '--pty'].includes(a[j - 1]));
  try { const b = agacKur({ hedef: path.resolve(hedef || ''), tur, mimari, platform, pty }); console.log(`paket agaci hazir: surum ${b.surum}, commit ${b.commit || '-'}, ${b.mimari}${b.tur ? `, ${b.tur}` : ''}`); }
  catch (h) { console.error(h.message); process.exit(1); }
}
