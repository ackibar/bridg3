// OpenCode (Mac-OC, Mac-OC2/Win-OC, Mac-OR) başsız işçi: görevi `opencode run -m <sağlayıcı/model> "<istem>"` ile worktree içinde yürütür.
// Çok sağlayıcılı model zinciri (ayar.opencode_modeller), sağlayıcı başına günlük/dakika sayaç ve 15 dk 429 soğuması.
// Her yuvanın sayacı kendi köprü dizinindedir. Mac-OC2 (ikinci OpenCode hesabı) opencode'u ayrı XDG_DATA_HOME ile çalıştırır
// (ayar.opencode_veri_dizini, varsayılan ~/.opencode-2/data): kimlik bilgisi <dizin>/opencode/auth.json, birinci hesapla karışmaz.
// Win-OC aynı ikinci hesabın Windows yuvasıdır: makinede tek OpenCode hesabı olduğundan varsayılan veri dizinini kullanır.
// Mac-OR yalnız OpenRouter ücretsiz modelleriyle çalışan ayrı işçidir: Mac-OC'nin OpenCode verisini (aynı OpenRouter
// anahtarı) kullanır, sayacı kendi köprü dizinindedir (~/.cihaz-koprusu-or); günlük ücretsiz kota (1000) onun.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { maskele } = require('./maske');
const sohbetDevam = require('./sohbet-devam');
const { adimNabzi } = require('../mcp/gorev-nabiz');
const yol = require('./yol');
const bekci = require('./arac-bekcisi');
const yerelModel = require('./yerel-model');

const AZAMI_ESZAMANLI = 2;
const VARSAYILAN_KOMUT = '/opt/homebrew/bin/opencode';
// İkinci OpenCode hesabının (havuz işçisi Mac-OC2) yuvaları; ayar.havuz_isci === 'Mac-OC2' başka adı da bağlar.
const IKINCI_HESAP_YUVALARI = ['Mac-OC2', 'Win-OC'];
// Kural A: ikinci OpenCode hesabı yalnız bizim kipinde (kendi kipinde tek hesap). Madde 3: kendi kipinde OpenRouter ve
// yerel işçi yuvası adla değil sağlayıcıyla tanınır (ortak/roller.cjs yuvaSaglayicisi: bağlantı ya da -OR / -YEREL eki).
const ROLLER = require('../ortak/roller.cjs');
const kendiKip = () => require('../ortak/kimlik.cjs').kendiPaketi();
const kendiSaglayici = ayar => (kendiKip() ? ROLLER.yuvaSaglayicisi({ ...(ayar || {}), tur: 'opencode' }) : null);
const ikinciHesapMi = ayar => !kendiKip() && (ayar?.havuz_isci === 'Mac-OC2' || IKINCI_HESAP_YUVALARI.includes(ayar?.cihaz));
// OpenRouter işçisinin (havuz işçisi Mac-OR) yuvaları; başka makinedeki yuva (ör. Win-OR) buraya eklenir.
const OPENROUTER_YUVALARI = ['Mac-OR'];
const YEREL_YUVALARI = ['Mac-Yerel'];
// Yerel model adı bizim kimlik dosyasından (ortak/kimlik-bizim.json yerelModel); kendi paketinde yok, liste boş kalır.
const YEREL_MODEL = require('../ortak/kimlik.cjs').bizimYerelModel();
const VARSAYILAN_MODELLER_YEREL = YEREL_MODEL.id ? [`yerel/${YEREL_MODEL.id}`] : [];
const yerelIsciMi = ayar => ayar?.havuz_isci === 'Mac-Yerel' || YEREL_YUVALARI.includes(ayar?.cihaz) || kendiSaglayici(ayar) === 'yerel';
// Bağlam 32k (kimlik-bizim.json yerelModel.baglam/cikti). Hafif yerel ajanla (yerel/yerel-opencode-ajan.json) ilk istem ~5,4 bin token;
// OpenCode'un varsayılan talimatı (~24 bin) 32k'ya sığmayıp özetleme döngüsüne giriyordu (9 Kas). Sınıra gelince OpenCode konuşmayı özetler.
const YEREL_PORT = YEREL_MODEL.sunucu?.port || 8090;
const YEREL_PROVIDER = { yerel: { npm: '@ai-sdk/openai-compatible', name: 'Yerel lamq', options: { baseURL: `http://127.0.0.1:${YEREL_PORT}/v1` }, models: YEREL_MODEL.id ? { [YEREL_MODEL.id]: { name: YEREL_MODEL.ad || YEREL_MODEL.id, limit: { context: YEREL_MODEL.baglam || 32768, output: YEREL_MODEL.cikti || 8192 } } } : {} } };
// Yalnız yerel işçiye özel hafif OpenCode ajanı (agent, agents, default_agent) ve ortam yalıtımı.
const YEREL_AJAN = require('./yerel-opencode-ajan.json');
const YEREL_AJAN_ADI = 'yerel';
const yerelOrtam = dizin => ({ XDG_CONFIG_HOME: path.join(dizin, 'opencode-ayar'), OPENCODE_DISABLE_CLAUDE_CODE: '1', OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_MODELS_FETCH: '1' });
const openrouterHesabiMi = ayar => ayar?.havuz_isci === 'Mac-OR' || OPENROUTER_YUVALARI.includes(ayar?.cihaz) || kendiSaglayici(ayar) === 'openrouter';
const openrouterModeliMi = m => String(m || '').trim().toLowerCase().startsWith('openrouter/');
const SOGUMA_SURESI_MS = 15 * 60 * 1000;
const SAYAC_DOSYA = 'opencode-sayac.json';
const CALISAN_DOSYA = 'opencode-calisan.json';

// Önce-ücretsiz zinciri rol ayarından (ortak/roller.cjs ucretsiz_zincir; roller.json yoksa gömülü "bizim düzen"). Gömülü:
// TEK_UCRETLI_MODEL = 'openrouter/deepseek/deepseek-v4.1-flash',
// YUVA_BIRINCIL_MODELLER = { A: 'opencode/deepseek-v4.1-flash-free', B: 'openrouter/thinkingmachines/inkling-small:free' }.
// Ücretli model yine yalnız ayar.opencode_ucretli === true ile zincire girer (modelZinciri); rol ayarı bunu açamaz.
const roller = require('../ortak/roller.cjs');
const ZINCIR = roller.ucretsizZincir();
const TEK_UCRETLI_MODEL = ZINCIR.ucretli_yedek_model;

const YUVALAR = ['A', 'B'];
const YUVA_BIRINCIL_MODELLER = ZINCIR.yuva_birincil;

// Ücretsiz modeller tek kaynaktan (ortak/modeller.json; masaüstü seçicisi de oradan okur).
const UCRETSIZ_MODELLER = require('../ortak/modeller.json').opencode.modeller.map(m => m[0]);
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

// Mac-OC zinciri: yalnız OpenCode Zen ücretsizleri. OpenRouter (aynı anahtar, aynı günlük kota) Mac-OR'un; ücretli
// yedek de OpenRouter'da olduğundan bu zincirde yok.
const VARSAYILAN_MODELLER = UCRETSIZ_MODELLER.filter(m => !openrouterModeliMi(m));

const VARSAYILAN_SINIRLAR = {
  openrouter: { gunluk: 1000, dakika: 20 },
};

// Mac-OC2 zinciri: önce tüm ücretsiz modeller, en sonda tek ücretli model (openrouter/deepseek/deepseek-v4.1-flash).
const VARSAYILAN_MODELLER_OC2 = [
  ...UCRETSIZ_MODELLER,
  TEK_UCRETLI_MODEL,
];

// Mac-OR zinciri: yalnız OpenRouter ücretsizleri, Inkling ilk, Nemotron yedek; ücretli model yok (ayar.opencode_modeller ezer).
const VARSAYILAN_MODELLER_OR = [
  YUVA_BIRINCIL_MODELLER.B,
  ...UCRETSIZ_MODELLER.filter(m => m !== YUVA_BIRINCIL_MODELLER.B && openrouterModeliMi(m) && /(:free|-free)$/i.test(m)),
];

// Ayrı opencode veri dizini (XDG_DATA_HOME) gereken yuvalar; ayar.opencode_veri_dizini bunu ezer.
// Gömülü: { 'Mac-OC2': '~/.opencode-2/data' } (roller.json'da OpenCode bağlantısının veri_dizini).
const VARSAYILAN_VERI_DIZINLERI = roller.veriDizinleri();

const IZINLI_KOMUTLAR = [
  'git status*',
  'git diff*',
  'git log*',
  'git add*',
  'git commit*',
  'ls*',
  'cat *',
  'grep *',
  'head *',
  'tail *',
  'node --test*',
  'npm test*',
  'npm run duman*',
  'node ortak/dil/kopyala.mjs*',
];

const KURALLAR = [
  'Bridg3 / Cihaz Köprüsü görevi. Kimse ekranı izlemiyor; işi kendi başına bitir. Kurallar (KESİN):',
  '- Deploy yok (wrangler deploy, yayın, mağaza yüklemesi vb. yapma).',
  '- Canlı D1 veritabanına dokunma (wrangler d1 execute --remote dahil hiçbir D1 komutu yok).',
  '- Kanca dosyalarına dokunma: yerel/kanca.js, yerel/rapor-kanca.js, opencode.json ve Claude/Codex hook ayarları.',
  "- Commit yalnız kendi dalına; main'e merge, push --force ya da başka dala commit yok.",
  "- rm -rf kullanma; silinecekleri ~/.Trash'e taşı. Sır ve token yazdırma.",
  '- İzin listesindeki komutlar dışında komut çalıştırma: tek tek basit komutlar (git status/diff/log/add/commit, ls, cat, grep, head, tail, node --test, npm test, npm run duman, node ortak/dil/kopyala.mjs). && ve | ile zincir kurma, echo/merge-base/rev-list gibi keşif komutları kullanma. masaustu/ değiştiyse commit öncesi masaustu klasöründe `npm run duman` çalıştır, 3/3 geçmeli; testler ve duman geçince HEMEN commit et, rapordan önce. Dosyaları okuma ve düzenleme araçlarıyla oku/düzenle. Çalışma klasörü görevde HAZIR verilir; worktree ya da dal açma, git geçmişini araştırma.',
].join('\n');

const calisanlar = new Map(); // gorevId → { id, dizin, surec, model, baslangic, durduruldu }

// OpenCode oturum başlığını "küçük model"le yazar; ayar verilmezse sağlayıcının ücretli bir modelini kendisi seçiyor
// (25 Eki: openrouter/google/gemini-nano-banana-2.1, her görevde ücretli çağrı). Başlık hep ücretsiz modelle yazılsın.
const KUCUK_MODEL = 'opencode/deepseek-v4.1-flash-free';

// Kendi kipinde başsız işçide Bridg3 MCP'nin rutin ve kütüphane yazma araçları kapalı (OpenCode araç adı <sunucu>_<araç>;
// asıl kapı mcp/alt-gorev.js). bizim kipinde dosya bugünküyle aynı.
function kapaliMcpAraclari(kendi = KIMLIK.kendiPaketi()) {
  if (!kendi) return null;
  const ad = KIMLIK.mcpAdi();
  return Object.fromEntries(['rutin_yaz', 'rutin_sil', 'kutuphane_yaz'].map(a => [`${ad}_${a}`, false]));
}

function izinYapilandirmasi(kucukModel = KUCUK_MODEL, yerel = false, { kendi } = {}) {
  const bash = { '*': 'deny' };
  for (const k of IZINLI_KOMUTLAR) bash[k] = 'allow';
  if (yerel) bash['swift test --filter*'] = 'allow';
  const araclar = kapaliMcpAraclari(kendi);
  return {
    $schema: 'https://opencode.ai/config.json',
    small_model: abonelikModeliMi(kucukModel) ? KUCUK_MODEL : kucukModel,
    ...(araclar ? { tools: araclar } : {}),
    permission: {
      edit: 'allow',
      external_directory: 'deny',
      webfetch: 'deny',
      websearch: 'deny',
      bash,
    },
  };
}

function izinDosyasiYaz(cwd, fsMod = fs) {
  if (!cwd) return null;
  const hedef = path.join(cwd, 'opencode.json');
  const icerik = JSON.stringify(izinYapilandirmasi(), null, 2) + '\n';
  fsMod.writeFileSync(hedef, icerik, { mode: 0o600 });
  return hedef;
}

// Windows'ta npm kurulumu %APPDATA%\npm\opencode.cmd verir; .cmd kabuksuz başlatılamaz, kabukla da çok satırlı istem
// bozulur. Bu yüzden önce paketin platform ikilisi (opencode.exe), yoksa .cmd (calistirmaKomutu node ile açar).
function komutYolu(ayar = {}, fsMod = fs, { platform = process.platform, ortam = process.env, ev = os.homedir() } = {}) {
  if (ayar?.opencode_yol) return String(ayar.opencode_yol);
  if (platform === 'win32') {
    const p = path.win32;
    const npm = p.join(ortam.APPDATA || p.join(ev, 'AppData', 'Roaming'), 'npm');
    const paket = p.join(npm, 'node_modules', 'opencode-ai');
    const adaylar = [
      ...['opencode-windows-x64', 'opencode-windows-x64-baseline', 'opencode-windows-arm64']
        .map(ad => p.join(paket, 'node_modules', ad, 'bin', 'opencode.exe')),
      p.join(ev, '.opencode', 'bin', 'opencode.exe'),
      p.join(ev, 'scoop', 'shims', 'opencode.exe'),
      p.join(npm, 'opencode.cmd'),
    ];
    for (const a of adaylar) { try { if (fsMod.existsSync(a)) return a; } catch {} }
    return 'opencode';
  }
  try { if (fsMod.existsSync(VARSAYILAN_KOMUT)) return VARSAYILAN_KOMUT; } catch {}
  return 'opencode';
}

// Çalıştırılacak program ve önek argümanlar (codex.js komutu ile aynı yol): Windows'ta .cmd yerine yanındaki
// opencode-ai paketinin bin/opencode başlatıcısı node ile çalıştırılır.
function calistirmaKomutu(komut, platform = process.platform, node = process.execPath, varMi = fs.existsSync) {
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(String(komut))) {
    const js = path.win32.join(path.win32.dirname(String(komut)), 'node_modules', 'opencode-ai', 'bin', 'opencode');
    if (varMi(js)) return { komut: node, on: [js] };
  }
  return { komut, on: [] };
}

// `opencode run --help`: opencode run [message..] -m <provider/model> [--format default|json] [--dir <yol>] [--title <baslik>]
// KESİN: --auto ya da dangerous bayrağı eklenmez.
function arglar(model, istem, secenek = {}) {
  const a = ['run'];
  if (secenek.format === 'json') a.push('--format', 'json');
  if (secenek.dir) a.push('--dir', String(secenek.dir));
  if (secenek.title) a.push('--title', String(secenek.title));
  if (secenek.oturum) a.push('-s', String(secenek.oturum));
  if (secenek.ajan) a.push('--agent', String(secenek.ajan));
  if (model) a.push('-m', String(model));
  if (istem != null) a.push(String(istem));
  return a;
}

function saglayiciAyir(modelTam) {
  const s = String(modelTam || '').trim();
  const i = s.indexOf('/');
  if (i <= 0) return { saglayici: 'opencode', model: s, tam: s ? `opencode/${s}` : '' };
  return { saglayici: s.slice(0, i).toLowerCase(), model: s.slice(i + 1), tam: s };
}

// Kural B: OpenCode işçisi abonelik girişini kullanmaz. anthropic/* ve openai/* modelleri (sağlayıcı abonelik eklentisiyle
// bağlanmış olabilir) zincire girmez; görevde istenirse görev reddedilir. auth.json okunmaz.
const ABONELIK_SAGLAYICILARI = Object.freeze(['anthropic', 'openai']);
function abonelikModeliMi(modelTam) {
  const s = String(modelTam || '').trim();
  return s.includes('/') && ABONELIK_SAGLAYICILARI.includes(saglayiciAyir(s).saglayici);
}

function ucretliModelMi(modelTam) {
  return String(modelTam || '').trim() === TEK_UCRETLI_MODEL;
}

function ucretsizModelMi(modelTam) {
  const m = String(modelTam || '').trim();
  if (!m || m === TEK_UCRETLI_MODEL) return false;
  if (m.endsWith(':free') || m.endsWith('-free') || UCRETSIZ_MODELLER.includes(m)) return true;
  const { saglayici } = saglayiciAyir(m);
  return saglayici !== 'openrouter';
}

function yuvaCoz(yuva) {
  if (yuva === 0 || yuva === '0' || yuva === 'A' || yuva === 'a') return 'A';
  if (yuva === 1 || yuva === '1' || yuva === 'B' || yuva === 'b') return 'B';
  return null;
}

function eszamanliSinir(ayar = {}, secenek = {}) {
  const ham = Number(secenek?.azamiEszamanli ?? ayar?.opencode_eszamanli);
  return Number.isFinite(ham) && ham >= 1 ? Math.floor(ham) : AZAMI_ESZAMANLI;
}

function calisanSayisi(dizin = null) {
  return [...calisanlar.values()].filter(x => !dizin || x.dizin === dizin).length;
}

function bosYuvaBul(dizin, tercihYuva = null) {
  const tercih = yuvaCoz(tercihYuva);
  if (tercih) return tercih;
  const dolu = new Set(
    [...calisanlar.values()]
      .filter(x => (!dizin || x.dizin === dizin) && x.yuva)
      .map(x => x.yuva)
  );
  for (const y of YUVALAR) {
    if (!dolu.has(y)) return y;
  }
  return 'A';
}

function opencodeModelKisa(modelTam) {
  const s = String(modelTam || '').trim();
  if (!s) return '';
  if (/\(ücretsiz\)|·\s*ücretli|\(free\)|·\s*paid/i.test(s)) return s;
  const ucretli = ucretliModelMi(s) || (s.toLowerCase().startsWith('openrouter/') && !ucretsizModelMi(s));
  const kucuk = s.toLowerCase();
  let ad = s;
  if (kucuk.includes('deepseek') && kucuk.includes('flash')) ad = 'DeepSeek Flash';
  else if (kucuk.includes('deepseek')) ad = 'DeepSeek';
  else if (kucuk.includes('inkling')) ad = 'Inkling';
  else if (kucuk.includes('nemotron')) ad = 'Nemotron';
  else if (kucuk.includes('minimax')) ad = 'MiniMax';
  else if (kucuk.includes('glm') && kucuk.includes('flash')) ad = 'GLM Flash';
  else if (kucuk.includes('big-pickle')) ad = 'Big Pickle';
  else {
    const son = s.split('/').pop().replace(/(:free|-free)$/i, '');
    ad = son.split(/[-_]+/).filter(Boolean).map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
  }
  return ucretli ? `${ad} · ücretli` : `${ad} (ücretsiz)`;
}

function modelZinciri(ayar = {}, tercihModel = null, yuva = null) {
  if (yerelIsciMi(ayar)) {
    const local = Array.isArray(ayar.opencode_modeller) ? ayar.opencode_modeller.map(String).filter(m => m.startsWith('yerel/')) : [];
    return local.length ? local : VARSAYILAN_MODELLER_YEREL.slice();
  }
  // Mac-OR yalnız OpenRouter modelleriyle çalışır: ayardaki ya da görevdeki başka sağlayıcı modeli atlanır.
  const orHesap = openrouterHesabiMi(ayar);
  const saglayiciUygun = m => !abonelikModeliMi(m) && (!orHesap || openrouterModeliMi(m));
  const ham = Array.isArray(ayar?.opencode_modeller)
    ? ayar.opencode_modeller.map(x => String(x || '').trim()).filter(Boolean).filter(saglayiciUygun)
    : [];
  const kaynak = ham.length
    ? ham
    : (ikinciHesapMi(ayar) ? VARSAYILAN_MODELLER_OC2
      : orHesap ? VARSAYILAN_MODELLER_OR : VARSAYILAN_MODELLER);
  const ucretsizler = [];
  const oncelik = tercihModel && String(tercihModel).includes('/') ? String(tercihModel).trim() : null;
  if (oncelik && ucretsizModelMi(oncelik) && saglayiciUygun(oncelik)) ucretsizler.push(oncelik);
  const yuvaKod = yuvaCoz(yuva ?? ayar?.yuva);
  // Mac-OR zinciri sıralıdır (Inkling ilk, Nemotron yedek); yuva B ikinci modelle başlatılmaz.
  if (!ucretsizler.length && yuvaKod && !orHesap) {
    const birincil = YUVA_BIRINCIL_MODELLER[yuvaKod];
    const kaynakUcretsiz = kaynak.filter(ucretsizModelMi);
    if (yuvaKod === 'B') {
      if (kaynak.includes(birincil) && birincil && ucretsizModelMi(birincil) && kaynakUcretsiz[0] !== birincil) {
        ucretsizler.push(birincil);
      } else if (kaynakUcretsiz[1]) {
        ucretsizler.push(kaynakUcretsiz[1]);
      }
    } else if (yuvaKod === 'A' && !ham.length && kaynak.includes(birincil) && ucretsizModelMi(birincil)) {
      ucretsizler.push(birincil);
    }
  }
  for (const m of kaynak) {
    if (ucretsizModelMi(m) && !ucretsizler.includes(m)) ucretsizler.push(m);
  }
  // KESİN (25 Eki): OpenRouter ücretli modeli kullanıcı onayı olmadan çalışmaz; onay ayar.opencode_ucretli === true.
  // Onay varken ücretli yedek varsayılan zincirde yalnız Mac-OC2'de; ayardaki listede açıkça ya da (Mac-OR dışında) ücretsizlerle gelir.
  const ucretliVar = ayar?.opencode_ucretli === true && (ham.length
    ? kaynak.includes(TEK_UCRETLI_MODEL) || (!orHesap && kaynak.some(m => UCRETSIZ_MODELLER.includes(m)))
    : ikinciHesapMi(ayar));
  return ucretliVar ? [...ucretsizler, TEK_UCRETLI_MODEL] : ucretsizler;
}

// opencode'un XDG_DATA_HOME'u: ayar.opencode_veri_dizini, yoksa yuvanın varsayılanı; ikisi de yoksa null (ortam aynen kalır).
function veriDizini(ayar = {}, ev = os.homedir()) {
  const ham = (typeof ayar?.opencode_veri_dizini === 'string' && ayar.opencode_veri_dizini.trim())
    || VARSAYILAN_VERI_DIZINLERI[ayar?.cihaz] || null;
  if (!ham) return null;
  const s = String(ham).trim();
  const evAltinda = s.startsWith('~/') || s.startsWith('~\\');
  return path.resolve(s === '~' ? ev : evAltinda ? path.join(ev, s.slice(2)) : s);
}

function sinirlarCoz(ayar = {}) {
  const ham = ayar?.opencode_sinirlar && typeof ayar.opencode_sinirlar === 'object' ? ayar.opencode_sinirlar : {};
  const sonuc = { openrouter: { ...VARSAYILAN_SINIRLAR.openrouter } };
  for (const [k, v] of Object.entries(ham)) {
    if (v && typeof v === 'object') {
      const g = Number(v.gunluk), d = Number(v.dakika);
      sonuc[k.toLowerCase()] = {
        gunluk: Number.isFinite(g) && g > 0 ? g : Infinity,
        dakika: Number.isFinite(d) && d > 0 ? d : Infinity,
      };
    }
  }
  return sonuc;
}

const gunAnahtari = (simdi = Date.now()) => new Date(simdi).toISOString().slice(0, 10);
const yarinGeceYarisi = (simdi = Date.now()) => {
  const d = new Date(simdi);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
};

function sayacDosyasi(dizin) {
  return path.join(dizin || KIMLIK.kopruDizini('oc'), SAYAC_DOSYA);
}

function sayacYaz(dizin, veri) {
  const hedef = sayacDosyasi(dizin);
  fs.mkdirSync(path.dirname(hedef), { recursive: true, mode: 0o700 });
  const gecici = `${hedef}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(gecici, JSON.stringify(veri, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(gecici, hedef);
  } catch (e) {
    try { fs.unlinkSync(gecici); } catch {}
    throw e;
  }
}

function sayacKilitli(dizin, fn) {
  const hedef = sayacDosyasi(dizin);
  const klasor = path.dirname(hedef);
  fs.mkdirSync(klasor, { recursive: true, mode: 0o700 });
  const kilit = `${hedef}.kilit`;
  const bitis = Date.now() + 10000;
  for (;;) {
    try { fs.mkdirSync(kilit); break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { if (Date.now() - fs.statSync(kilit).mtimeMs > 5000) { fs.rmdirSync(kilit); continue; } } catch {}
      if (Date.now() > bitis) break;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15);
    }
  }
  try { return fn(); } finally { try { fs.rmdirSync(kilit); } catch {} }
}

function sayacOku(dizin, simdi = Date.now()) {
  const bugun = gunAnahtari(simdi);
  let ham = null;
  try { ham = JSON.parse(fs.readFileSync(sayacDosyasi(dizin), 'utf8')); } catch {}
  const ayniGun = ham && ham.gun === bugun;
  const saglayicilar = {};
  for (const [ad, s] of Object.entries(ham?.saglayicilar || {})) {
    if (!s || typeof s !== 'object') continue;
    const sonDk = Array.isArray(s.dakikaIstekleri) ? s.dakikaIstekleri.filter(t => Number(t) > simdi - 60000) : [];
    const sogumaBitis = Number(s.sogumaBitis) > simdi ? Number(s.sogumaBitis) : null;
    saglayicilar[ad.toLowerCase()] = {
      gunluk: ayniGun ? Math.max(0, Number(s.gunluk) || 0) : 0,
      dakika: sonDk.length,
      dakikaIstekleri: sonDk,
      sogumaBitis,
    };
  }
  const modeller = {};
  const modelIstekleri = {};
  for (const [m, kayit] of Object.entries(ham?.modeller || {})) {
    const gunluk = ayniGun
      ? Math.max(0, Number(typeof kayit === 'number' ? kayit : (kayit?.gunluk ?? kayit?.istek ?? 0)) || 0)
      : 0;
    const sogumaBitis = Number(kayit?.sogumaBitis) > simdi ? Number(kayit.sogumaBitis) : null;
    if (gunluk > 0 || sogumaBitis) {
      modeller[m] = { gunluk, istek: gunluk, ...(sogumaBitis ? { sogumaBitis } : { sogumaBitis: null }) };
      if (gunluk > 0) modelIstekleri[m] = gunluk;
    }
  }
  if (ayniGun && ham?.modelIstekleri && typeof ham.modelIstekleri === 'object') {
    for (const [m, sayi] of Object.entries(ham.modelIstekleri)) {
      const n = Math.max(0, Number(sayi) || 0);
      if (n > 0 && !modeller[m]) {
        modeller[m] = { gunluk: n, istek: n, sogumaBitis: null };
        modelIstekleri[m] = n;
      }
    }
  }
  const toplam = Object.values(saglayicilar).reduce((n, s) => n + s.gunluk, 0);
  const ucretli = ayniGun ? Math.max(0, Number(ham?.ucretli) || 0) : 0;
  const ucretsiz = ayniGun ? Math.max(0, Number(ham?.ucretsiz ?? (toplam - ucretli)) || 0) : 0;
  return {
    gun: bugun,
    toplam,
    ucretsiz,
    ucretli,
    sonModel: typeof ham?.sonModel === 'string' ? ham.sonModel : null,
    sonUcretli: ayniGun ? Boolean(ham?.sonUcretli) : false,
    guncellenme: Number(ham?.guncellenme) || simdi,
    saglayicilar,
    modeller,
    modelIstekleri,
  };
}

function sayacArtir(dizin, modelVeyaSaglayici, simdi = Date.now()) {
  return sayacKilitli(dizin, () => {
    const s = sayacOku(dizin, simdi);
    const { saglayici, tam } = String(modelVeyaSaglayici || '').includes('/')
      ? saglayiciAyir(modelVeyaSaglayici)
      : { saglayici: String(modelVeyaSaglayici || 'opencode').toLowerCase(), tam: null };
    const mevcut = s.saglayicilar[saglayici] || { gunluk: 0, dakika: 0, dakikaIstekleri: [], sogumaBitis: null };
    const sonDk = [...mevcut.dakikaIstekleri.filter(t => t > simdi - 60000), simdi];
    s.saglayicilar[saglayici] = {
      gunluk: mevcut.gunluk + 1,
      dakika: sonDk.length,
      dakikaIstekleri: sonDk,
      sogumaBitis: mevcut.sogumaBitis,
    };
    s.toplam = Object.values(s.saglayicilar).reduce((n, x) => n + x.gunluk, 0);
    if (tam) {
      s.sonModel = tam;
      const mMevcut = s.modeller[tam] || { gunluk: 0, istek: 0, sogumaBitis: null };
      const yeniSayi = (Number(mMevcut.gunluk ?? mMevcut.istek) || 0) + 1;
      s.modeller[tam] = { gunluk: yeniSayi, istek: yeniSayi, sogumaBitis: mMevcut.sogumaBitis || null };
      s.modelIstekleri = { ...(s.modelIstekleri || {}), [tam]: yeniSayi };
      if (ucretliModelMi(tam)) {
        s.ucretli = (Number(s.ucretli) || 0) + 1;
        s.sonUcretli = true;
      } else {
        s.ucretsiz = (Number(s.ucretsiz) || 0) + 1;
        s.sonUcretli = false;
      }
    } else {
      s.ucretsiz = (Number(s.ucretsiz) || 0) + 1;
    }
    s.guncellenme = simdi;
    try { sayacYaz(dizin, s); } catch {}
    return s;
  });
}

function sogumayaAl(dizin, saglayiciVeyaModel, simdi = Date.now(), sureMs = SOGUMA_SURESI_MS, { yalnizModel = false } = {}) {
  return sayacKilitli(dizin, () => {
    const s = sayacOku(dizin, simdi);
    const bitis = simdi + sureMs;
    const girdi = String(saglayiciVeyaModel || '').trim();
    const { saglayici, tam } = girdi.includes('/') ? saglayiciAyir(girdi) : { saglayici: girdi.toLowerCase(), tam: null };
    if (tam) {
      const mMevcut = s.modeller[tam] || { gunluk: 0, istek: 0, sogumaBitis: null };
      s.modeller[tam] = { ...mMevcut, sogumaBitis: bitis };
    }
    if (!yalnizModel && saglayici) {
      const mevcut = s.saglayicilar[saglayici] || { gunluk: 0, dakika: 0, dakikaIstekleri: [], sogumaBitis: null };
      s.saglayicilar[saglayici] = { ...mevcut, sogumaBitis: bitis };
    }
    s.guncellenme = simdi;
    try { sayacYaz(dizin, s); } catch {}
    return bitis;
  });
}

function gunlukYaklasmaEsigi(gunlukSinir) {
  if (!Number.isFinite(gunlukSinir)) return Infinity;
  return gunlukSinir >= 100 ? gunlukSinir - Math.floor(gunlukSinir * 0.05) : gunlukSinir;
}

function saglayiciUygunMu(dizin, saglayiciAdi, ayar = {}, simdi = Date.now()) {
  const saglayici = String(saglayiciAdi || '').toLowerCase();
  const s = sayacOku(dizin, simdi);
  const kayit = s.saglayicilar[saglayici] || { gunluk: 0, dakika: 0, dakikaIstekleri: [], sogumaBitis: null };
  if (kayit.sogumaBitis && kayit.sogumaBitis > simdi) {
    return { uygun: false, neden: 'soguma', sogumaBitis: kayit.sogumaBitis };
  }
  const sinir = sinirlarCoz(ayar)[saglayici] || { gunluk: Infinity, dakika: Infinity };
  const esik = gunlukYaklasmaEsigi(sinir.gunluk);
  if (kayit.gunluk >= esik) {
    return { uygun: false, neden: 'gunluk_sinir', gunluk: kayit.gunluk, sinir: sinir.gunluk };
  }
  if (kayit.dakika >= sinir.dakika) {
    return { uygun: false, neden: 'dakika_sinir', dakika: kayit.dakika, sinir: sinir.dakika };
  }
  return { uygun: true, gunluk: kayit.gunluk, dakika: kayit.dakika, sinir };
}

function modelUygunMu(dizin, modelTam, ayar = {}, simdi = Date.now()) {
  const { saglayici, tam } = saglayiciAyir(modelTam);
  const s = sayacOku(dizin, simdi);
  if (s.modeller[tam]?.sogumaBitis > simdi) {
    return { uygun: false, neden: 'model_soguma', sogumaBitis: s.modeller[tam].sogumaBitis };
  }
  return saglayiciUygunMu(dizin, saglayici, ayar, simdi);
}

const SINIR_HATASI_RE = /\b429\b|too many requests|rate[ _-]?limit|quota exceeded|insufficient_quota|resource_exhausted|credits? exhausted|free-models-per-(day|min)|daily limit|usage limit|limit reached|overloaded/i;
const BAGLI_DEGIL_RE = /api[_ -]?key.*(expired|invalid|missing|not found)|no api[_ -]?key|not authenticated|unauthorized|\b401\b|\b403\b|provider.*not (found|configured|connected)|model.*not found|providernotfound|modelnotfound|provideriniterror|missing credentials|authentication failed|unknown provider/i;

const sinirHatasiMi = metin => SINIR_HATASI_RE.test(String(metin || ''));
const bagliDegilHatasiMi = metin => BAGLI_DEGIL_RE.test(String(metin || ''));

// Görev metnindeki çalışma klasörü yolunu çözer (POSIX ve Windows biçimleri; ~ genişletilir).
function calismaYeriCoz(baslik, ev = os.homedir()) {
  return yol.coz(yol.metindenYol(baslik), ev);
}

function istemOlustur(g) {
  return `${KURALLAR}\n\n[Cihaz Köprüsü] "${g.kimden || 'Mac'}" cihazından görev #${g.id}\nBaşlık: ${g.baslik}\n\n${g.metin}`;
}

const ansiTemizle = s => String(s || '').replace(/\x1b\[[0-9;]*m/g, '');

function olayIsle(satir, is) {
  const temiz = ansiTemizle(satir).trim();
  if (!temiz) return;
  let o = null;
  try { o = JSON.parse(temiz); } catch {}
  if (o && typeof o === 'object') {
    if (o.type === 'error' || o.error) {
      const h = o.error?.message || o.message || (typeof o.error === 'string' ? o.error : JSON.stringify(o.error));
      if (h) is.hatalar.push(String(h));
      return;
    }
    const parcaMetin = o.part?.text ?? o.text ?? o.result ?? (o.item?.type === 'agent_message' ? o.item.text : null);
    if (typeof parcaMetin === 'string' && parcaMetin.trim()) {
      is.metinSatirlari.push(parcaMetin.trim());
      is.sonMetin = is.metinSatirlari.join('\n').trim();
      is.sonAdim = 'Yanıt üretiliyor';
    }
    const arac = o.part?.tool || o.tool || o.name || (o.item?.type === 'command_execution' ? o.item.command : null);
    if (arac) is.sonAdim = `Araç: ${String(arac).slice(0, 80)}`;
    if (o.part?.type === 'tool' && o.part.tool && o.part.callID !== is.sonCagri) {
      is.sonCagri = o.part.callID;
      aracKaydet(is, o.part.tool, o.part.state?.input ?? null);
    }
    return;
  }
  if (/^>\s*\S+\s*·\s*/.test(temiz)) return;
  const aracSatiri = bekci.satirdanArac(temiz);
  if (aracSatiri) { aracKaydet(is, aracSatiri.ad, aracSatiri.arg); is.sonAdim = `Araç: ${aracSatiri.ad.slice(0, 80)}`; return; }
  if (/^Error:\s*/i.test(temiz) || /^(Provider|Model|API|Auth)\w*Error/i.test(temiz)) {
    is.hatalar.push(temiz.replace(/^Error:\s*/i, '').trim());
    return;
  }
  const adim = /^[→←$]\s*(.+)/.exec(temiz);
  if (adim) { is.sonAdim = adim[1].trim().slice(0, 100); return; }
  is.metinSatirlari.push(temiz);
  is.sonMetin = is.metinSatirlari.join('\n').trim();
}

// Araç çağrısı: yan etki işaretlenir; aynı çağrı art arda eşikten fazlaysa süreç durdurulur (döngü bekçisi).
function aracKaydet(is, ad, arg) {
  if (!is.bekci) is.bekci = new bekci.DonguBekcisi();
  const s = is.bekci.kaydet(ad, arg);
  if (is.bekci.yanEtki) is.yanEtki = true;
  if (s.dongu && !is.dongu) {
    is.dongu = bekci.DONGU_MESAJI(s.arac, s.sayi);
    surecDurdur(is.surec);
  }
}

// OpenCode araç/MCP alt süreçleri açar: süreç grubu öldürme yardımcıları ortak modülde (surec-agaci.js).
const { KAPANIS_BEKLEME_MS, grupMu, grupSecenegi, grupla, agaciOldur, surecDurdur } = require('./surec-agaci');

function calisanKaydet(dizin) {
  if (!dizin) return;
  const liste = [...calisanlar.values()].filter(x => x.dizin === dizin)
    .map(x => ({ id: x.id, yuva: x.yuva || 'A', pid: x.surec?.pid || null, model: x.model, baslangic: x.baslangic }));
  const hedef = path.join(dizin, CALISAN_DOSYA);
  const gecici = `${hedef}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
    fs.writeFileSync(gecici, JSON.stringify(liste), { mode: 0o600 });
    fs.renameSync(gecici, hedef);
  } catch {
    try { fs.unlinkSync(gecici); } catch {}
  }
}

async function gorevGuncelle(istek, id, durum, rapor) {
  if (typeof istek === 'function') return istek('POST', '/gorev/guncelle', { id, durum, rapor: maskele(rapor) });
  if (istek?.gorevGuncelle) return istek.gorevGuncelle(id, durum, maskele(rapor));
}

async function gorevOku(istek, id) {
  if (typeof istek === 'function') return istek('GET', `/gorev/${encodeURIComponent(id)}`);
  if (istek?.gorev) return istek.gorev(id);
  return null;
}

// Oturum kimliği metin çıktısında yok: oturum görev kimliğiyle adlandırılır, bitince `opencode session list` ile bulunur.
const oturumBasligi = id => `bridg3-${String(id).replace(/[^\w-]/g, '')}`;
function oturumBul(komut, ortam, baslik, calistir = require('child_process').execFile) {
  return new Promise(coz => {
    calistir(komut, ['session', 'list', '--format', 'json', '-n', '30'], { env: ortam, timeout: 20000, maxBuffer: 2 * 1024 * 1024 }, (e, cikti) => {
      if (e) return coz(null);
      try { coz((JSON.parse(String(cikti)) || []).find(o => o?.title === baslik)?.id || null); } catch { coz(null); }
    });
  });
}

function tekModelDene({ komut, model, istem, cwd, ortam, baslat = spawn, is, nabiz, oturum = null, baslik = null, modelYaz = null, caffeinate = false, ajan = null }) {
  return new Promise(coz => {
    is.metinSatirlari = [];
    is.sonMetin = '';
    is.hatalar = [];
    is.bekci = new bekci.DonguBekcisi();
    let stderr = '', tampon = '', hataTampon = '';
    const grup = grupMu(baslat, spawn);
    const calistir = calistirmaKomutu(komut);
    const surec = grupla(baslat(calistir.komut, [...calistir.on, ...arglar(model, istem, { oturum, title: oturum ? null : baslik, ajan })], { cwd, env: ortam, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...grupSecenegi(grup) }), grup);
    is.surec = surec;
    if (caffeinate && surec.pid) { try { is.caffeinate = baslat('caffeinate', ['-i', '-w', String(surec.pid)], { stdio: 'ignore' }); } catch {} }
    is.model = model;
    modelYaz?.(model); // gerçek model (zincirde değişebilir): arayüz satırına yazılır
    calisanKaydet(is.dizin);
    surec.stdout?.on('data', d => {
      tampon += d;
      let i;
      while ((i = tampon.indexOf('\n')) >= 0) {
        const s = tampon.slice(0, i); tampon = tampon.slice(i + 1);
        olayIsle(s, is);
        if (is.sonAdim) nabiz.adim(is.sonAdim);
      }
    });
    // Düz metin kipinde araç satırları stderr'e de düşer: satır satır bekçiye verilir (hata metnine eklenmez).
    surec.stderr?.on('data', d => {
      stderr = (stderr + d).slice(-4000);
      hataTampon += d;
      let i;
      while ((i = hataTampon.indexOf('\n')) >= 0) {
        const s = hataTampon.slice(0, i); hataTampon = hataTampon.slice(i + 1);
        const a = bekci.satirdanArac(s);
        if (a) aracKaydet(is, a.ad, a.arg);
      }
      if (hataTampon.length > 8000) hataTampon = hataTampon.slice(-8000);
    });
    surec.on('error', e => { is.hatalar.push(e.message); });
    let bitirildi = false, kapanisT = null;
    // Ana süreç çıktı ama borular başka süreçte açık kaldıysa 'close' gelmez: grup öldürülür, kısa süre sonra kapanır.
    surec.on('exit', kod => {
      if (kapanisT || bitirildi) return;
      kapanisT = setTimeout(() => { agaciOldur(surec, 'SIGKILL'); bitir(kod); }, KAPANIS_BEKLEME_MS);
      kapanisT.unref?.();
    });
    surec.on('close', kod => bitir(kod));
    const bitir = kod => {
      if (bitirildi) return;
      bitirildi = true;
      clearTimeout(kapanisT);
      agaciOldur(surec, 'SIGKILL');
      if (tampon.trim()) olayIsle(tampon, is);
      const birlesikHata = [...is.hatalar, ansiTemizle(stderr).trim()].filter(Boolean).join('\n').trim();
      coz({ kod, sonMetin: is.sonMetin, hata: birlesikHata, yanEtki: !!is.bekci?.yanEtki, aracSayisi: is.bekci?.toplam || 0 });
    };
  });
}

async function baslat(arg1, arg2, arg3 = {}) {
  const nesne = arg1 && typeof arg1 === 'object' && ('g' in arg1 || 'ayar' in arg1 || 'dizin' in arg1);
  const g = nesne ? arg1.g : arg1;
  const istek = nesne ? (arg1.istek || (arg1.dizin && arg1.ayar ? new (require('../mcp/istemci').Istemci)(arg1.ayar, arg1.dizin) : null)) : arg2;
  const secenek = nesne ? arg1 : arg3;
  const ayar = secenek.ayar || {};
  const dizin = secenek.dizin || KIMLIK.kopruDizini('oc');
  const gunluk = secenek.gunluk || (() => {});
  const bildir = secenek.bildir || null;
  const simdiFn = secenek.simdi || (() => Date.now());
  const azami = eszamanliSinir(ayar, secenek);
  const modelYaz = m => istek?.gorevModeli?.(g.id, m)?.catch?.(() => {});

  if (!g?.id) throw new Error('Görev kimliği gerekli.');
  if (abonelikModeliMi(g.model)) {
    const mesaj = `OpenCode işçisi ${g.model} modelini çalıştırmaz: anthropic/* ve openai/* abonelik girişiyle bağlanmış olabilir. Ücretsiz (opencode/*), yerel ya da API anahtarlı bir model seçin.`;
    await gorevGuncelle(istek, g.id, 'reddedildi', mesaj).catch(() => {});
    bildir?.('hata', { sonuc: mesaj });
    return { id: g.id, durum: 'reddedildi', neden: mesaj };
  }
  let yerelSunucu = null;
  if (yerelIsciMi(ayar)) {
    const gate = yerelModel.baslamaUygunMu((secenek.olcumAl || yerelModel.olcumAl)(), ayar, { now: secenek.now || new Date(), kademe: g.kademe || (secenek.kademeBul || (id => require('./havuz').kademeBul(KIMLIK.kopruDizini(''), id)))(g.id) || 'normal' });
    if (!gate.uygun) {
      await gorevGuncelle(istek, g.id, 'reddedildi', `Mac-Yerel bekliyor: ${gate.neden}`).catch(() => {});
      return { id: g.id, durum: 'bekliyor', neden: gate.neden };
    }
  }
  const yuvadaCalisan = calisanSayisi(dizin);
  if (yuvadaCalisan >= azami) {
    const mesaj = `OpenCode eşzamanlı görev sınırında (aynı anda en çok ${azami} görev).`;
    await gorevGuncelle(istek, g.id, 'reddedildi', mesaj).catch(() => {});
    throw new Error(mesaj);
  }

  const cozulmus = calismaYeriCoz(g.proje) || calismaYeriCoz(g.baslik) || calismaYeriCoz(g.metin);
  if (cozulmus && [...calisanlar.values()].some(x => x.worktree && yol.ayniYol(x.worktree, cozulmus))) {
    const mesaj = `OpenCode aynı çalışma klasöründe eşzamanlı görev çalıştıramaz: ${cozulmus}`;
    await gorevGuncelle(istek, g.id, 'reddedildi', mesaj).catch(() => {});
    throw new Error(mesaj);
  }
  if (yerelIsciMi(ayar)) {
    yerelSunucu = secenek.sunucu || yerelModel.sunucuYasamDongusu({ spawn: secenek.sunucuSpawn, fetch: secenek.fetch, dizin });
    const baslangic = await yerelSunucu.sunucuBaslat();
    if (!baslangic.basladi) {
      await gorevGuncelle(istek, g.id, 'reddedildi', `Mac-Yerel bekliyor: ${baslangic.neden}`).catch(() => {});
      return { id: g.id, durum: 'bekliyor', neden: baslangic.neden };
    }
  }
  const cwd = secenek.calismaYeri || (cozulmus && fs.existsSync(cozulmus) ? cozulmus : (secenek.cwd || secenek.varsayilanCwd || process.cwd()));
  try { if (fs.existsSync(cwd)) izinDosyasiYaz(cwd); } catch {}

  const yuva = bosYuvaBul(dizin, secenek.yuva ?? g.yuva ?? ayar.yuva);
  const komut = secenek.komut || komutYolu(ayar);
  const istem = secenek.istem || istemOlustur(g);
  const yerel = yerelIsciMi(ayar);
  if (yerel) { try { fs.mkdirSync(yerelOrtam(dizin).XDG_CONFIG_HOME, { recursive: true }); } catch {} }
  const ortam = {
    ...process.env,
    KOPRU_DIZIN: dizin,
    KOPRU_GOREV: g.id,
    OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...izinYapilandirmasi(yerel && VARSAYILAN_MODELLER_YEREL[0] ? VARSAYILAN_MODELLER_YEREL[0] : ucretsizModelMi(ayar.opencode_kucuk_model) ? ayar.opencode_kucuk_model : KUCUK_MODEL, yerel), ...(yerel ? { provider: YEREL_PROVIDER, ...YEREL_AJAN } : {}) }),
    ...(yerel ? yerelOrtam(dizin) : {}),
    ...(veriDizini(ayar) ? { XDG_DATA_HOME: veriDizini(ayar) } : {}),
    ...(secenek.ortam || {}),
  };

  const is = { id: g.id, dizin, yuva, worktree: cozulmus || null, surec: null, model: null, sonAdim: 'Başlatıldı', sonMetin: '', metinSatirlari: [], hatalar: [], durduruldu: false, baslangic: simdiFn() };
  is.yerelBekciDurdurdu = false;
  calisanlar.set(g.id, is);
  calisanKaydet(dizin);
  bildir?.('calisiyor', { yuva });

  const nabiz = adimNabzi(ilerleme => {
    if (typeof istek === 'function') return istek('POST', '/gorev/nabiz', { id: g.id, ilerleme });
    if (istek?.gorevNabiz) return istek.gorevNabiz(g.id, ilerleme, null);
  }, { aralik: secenek.nabizAralikMs ?? 10000, yedek: secenek.nabizYedekMs ?? 5 * 60000 });

  const zincir = modelZinciri(ayar, g.model, yuva);
  // Görev başına toplam süre sınırı (ayar.opencode_sure_dk, yoksa ayar.gorev_sure_dk, varsayılan 20 dk).
  const sureDk = yerel ? Math.max(45, Number(ayar.yerel_sure_sn) / 60 || 120) /* yerelde süre önemli değil (kullanıcı); okuma işi 45 dk yetmedi */ : bekci.sureDk(ayar, 'opencode_sure_dk');
  const sureZamanlayici = setTimeout(() => {
    is.zamanAsimi = `OpenCode görevi ${sureDk} dakikalık süre sınırını aştı; durduruldu.`;
    surecDurdur(is.surec);
  }, secenek.sureMs ?? sureDk * 60000);
  sureZamanlayici.unref?.();
  const bekciyleBitir = async (m, neden) => {
    gunluk(dizin, 'opencode görevi bekçi tarafından bitirildi', g.id, m, neden.slice(0, 160));
    const guncel = await gorevOku(istek, g.id).catch(() => null);
    if (!guncel || ['bekliyor', 'alindi', 'basladi', 'suruyor'].includes(guncel.durum)) {
      await gorevGuncelle(istek, g.id, 'reddedildi', neden).catch(() => {});
      bildir?.('hata', { sonuc: neden });
    }
    return { durum: 'reddedildi', yuva, model: m, hata: neden };
  };
  // Aynı sohbetin sonraki mesajı önceki OpenCode oturumunu sürdürür (yerel/sohbet-devam.js).
  const devamOturum = sohbetDevam.oturumu(dizin, g, 'opencode');

  let yerelBekci = null, caffeine = null;
  const bitti = (async () => {
    let denenenSayisi = 0, sonHata = '', sinirVeyaAtlandi = false;
    try {
      if (yerel) yerelBekci = setInterval(async () => {
        if (is.yerelBekciDurdurdu) return;
        const olcum = (secenek.olcumAl || yerelModel.olcumAl)();
        const karar = yerelModel.bekciKarari(olcum, ayar);
        if (karar.karar !== 'durdur') return;
        is.yerelBekciDurdurdu = true;
        is.yerelBekciNeden = karar.neden;
        // Ölçüm değerleri de yazılır: eşiklerin gerçek kullanıma göre ayarlanabilmesi için.
        gunluk(dizin, 'Mac-Yerel bekçisi durdurdu', g.id, karar.neden,
          `ram ${Number(olcum?.ramGb).toFixed(1)} GB, basınç ${olcum?.pressure}`);
        surecDurdur(is.surec);
      }, secenek.bekciAralikMs ?? 5000);
      for (let idx = 0; idx < zincir.length; idx++) {
        if (is.durduruldu) break;
        const m = zincir[idx];
        const an = simdiFn();
        const uygunluk = modelUygunMu(dizin, m, ayar, an);
        if (!uygunluk.uygun) {
          sinirVeyaAtlandi = true;
          gunluk(dizin, 'opencode model atlandı', g.id, m, uygunluk.neden);
          continue;
        }
        denenenSayisi++;
        const { saglayici } = saglayiciAyir(m);
        const r = await tekModelDene({ komut, model: m, istem, cwd, ortam, baslat: secenek.baslat || spawn, is, nabiz, oturum: devamOturum, baslik: oturumBasligi(g.id), modelYaz, caffeinate: yerel, ajan: yerel ? YEREL_AJAN_ADI : null });
        if (r.kod === 0 && devamOturum) sohbetDevam.kaydet(dizin, g.id, 'opencode', devamOturum);
        if (r.kod === 0 && !devamOturum && !secenek.baslat) oturumBul(komut, ortam, oturumBasligi(g.id)).then(id => id && sohbetDevam.kaydet(dizin, g.id, 'opencode', id)).catch(() => {});
        if (is.yerelBekciDurdurdu) {
          const neden = is.yerelBekciNeden;
          gunluk(dizin, 'Mac-Yerel görev beklemeye alındı', g.id, neden);
          await gorevGuncelle(istek, g.id, 'reddedildi', `Mac-Yerel bekliyor: ${neden}`).catch(() => {});
          bildir?.('bekliyor', { sonuc: neden });
          return { durum: 'bekliyor', yuva, neden };
        }
        if (is.durduruldu) break;
        if (is.dongu) return await bekciyleBitir(m, `${is.dongu} (${m})`);
        if (is.zamanAsimi) return await bekciyleBitir(m, `${is.zamanAsimi} (${m})`);
        // Model yan etkili araç çağırdıktan sonra düştüyse (sınır hatası dahil) görev sıradaki modelle baştan
        // çalıştırılmaz: aynı yan etkiler tekrarlanır (22 Eki chrome_ac olayı). Araçsız düşüşte zincir sürer.
        if (r.yanEtki && (r.kod !== 0 || sinirHatasiMi(r.hata) || bagliDegilHatasiMi(r.hata))) {
          if (r.kod !== 0 || sinirHatasiMi(r.hata)) sayacArtir(dizin, m, simdiFn());
          const h = (r.hata || r.sonMetin || `çıkış kodu ${r.kod}`).slice(0, 600);
          return await bekciyleBitir(m, `OpenCode modeli (${m}) yan etkili araç çağırdıktan sonra hata verdi; aynı yan etkileri tekrarlamamak için görev sıradaki modele devredilmedi. Hata: ${h}`);
        }

        const tamCikti = `${r.hata}\n${r.sonMetin}`.trim();
        if (bagliDegilHatasiMi(r.hata) || (r.kod !== 0 && bagliDegilHatasiMi(tamCikti))) {
          sinirVeyaAtlandi = true;
          sonHata = r.hata || r.sonMetin || 'sağlayıcı bağlı değil';
          gunluk(dizin, 'opencode sağlayıcı bağlı değil, atlanıyor', g.id, m, sonHata.slice(0, 120));
          continue;
        }

        sayacArtir(dizin, m, simdiFn());

        if (sinirHatasiMi(r.hata) || (r.kod !== 0 && sinirHatasiMi(tamCikti))) {
          sinirVeyaAtlandi = true;
          sonHata = r.hata || r.sonMetin || '429 sınır hatası';
          const baskaAyniSaglayiciVar = zincir.slice(idx + 1).some(x => saglayiciAyir(x).saglayici === saglayici);
          sogumayaAl(dizin, m, simdiFn(), SOGUMA_SURESI_MS, { yalnizModel: baskaAyniSaglayiciVar });
          gunluk(dizin, 'opencode model sınırda, sıradakine geçiliyor', g.id, m);
          continue;
        }

        if (r.kod === 0) {
          const ucretli = ucretliModelMi(m);
          if (ucretli) gunluk(dizin, 'opencode ücretli model kullanıldı', g.id, m);
          const guncel = await gorevOku(istek, g.id).catch(() => null);
          const bazRapor = r.sonMetin || `(${m} ile tamamlandı)`;
          const rapor = ucretli && !/\bücretli\b/i.test(bazRapor) ? `${bazRapor} [ücretli]` : bazRapor;
          if (!guncel || ['bekliyor', 'alindi', 'basladi', 'suruyor'].includes(guncel.durum)) {
            await gorevGuncelle(istek, g.id, 'bitti', rapor).catch(() => {});
            bildir?.('bitti', { sonuc: rapor, ucretli, model: m, yuva });
          } else if (ucretli && guncel.durum === 'bitti') {
            const mevcutRapor = String(guncel.rapor || guncel.sonuc || bazRapor).trim();
            if (!/\bücretli\b/i.test(mevcutRapor)) {
              await gorevGuncelle(istek, g.id, 'bitti', `${mevcutRapor} [ücretli]`).catch(() => {});
            }
            bildir?.('bitti', { sonuc: rapor, ucretli: true, model: m, yuva });
          }
          return { durum: 'bitti', yuva, model: m, ucretli, sonuc: r.sonMetin };
        }

        sonHata = r.hata || r.sonMetin || `çıkış kodu ${r.kod}`;
        if (idx < zincir.length - 1) {
          gunluk(dizin, 'opencode model hata verdi, sıradakine geçiliyor', g.id, m, sonHata.slice(0, 120));
          continue;
        }
        const guncel = await gorevOku(istek, g.id).catch(() => null);
        if (!guncel || ['bekliyor', 'alindi', 'basladi', 'suruyor'].includes(guncel.durum)) {
          const hataMesaj = `OpenCode hatası (${m}): ${sonHata.slice(0, 1000)}`;
          await gorevGuncelle(istek, g.id, 'reddedildi', hataMesaj).catch(() => {});
          bildir?.('hata', { sonuc: hataMesaj });
        }
        return { durum: 'reddedildi', yuva, model: m, hata: sonHata };
      }

      if (is.durduruldu) {
        await gorevGuncelle(istek, g.id, 'reddedildi', 'OpenCode görevi durduruldu.').catch(() => {});
        return { durum: 'durduruldu', yuva };
      }

      const bekleMesaj = `OpenCode model zincirindeki tüm modeller sınırda veya kullanılamıyor${sonHata ? ` (${sonHata.slice(0, 200)})` : ''}; görev bekliyor durumuna alındı.`;
      await gorevGuncelle(istek, g.id, 'bekliyor', bekleMesaj).catch(() => {});
      bildir?.('sinir', { sifirlanma: simdiFn() + SOGUMA_SURESI_MS, metin: bekleMesaj });
      return { durum: 'bekliyor', yuva, neden: 'zincir_dolu', denenenSayisi, sinirVeyaAtlandi };
    } finally {
      clearTimeout(sureZamanlayici);
      if (yerelBekci) clearInterval(yerelBekci);
      if (is.caffeinate) try { is.caffeinate.kill('SIGTERM'); } catch {}
      if (yerelSunucu) await yerelSunucu.sunucuDurdur().catch(() => {});
      nabiz.dur();
      calisanlar.delete(g.id);
      calisanKaydet(dizin);
    }
  })();

  return { id: g.id, yuva, model: is.model || zincir[0] || null, cwd, bitti };
}

function durdur(dizinVeyaId, gorevId) {
  if (gorevId || calisanlar.has(dizinVeyaId)) {
    const id = gorevId || dizinVeyaId;
    const is = calisanlar.get(id);
    if (!is) return false;
    is.durduruldu = true;
    surecDurdur(is.surec);
    return true;
  }
  let n = 0;
  for (const is of calisanlar.values()) {
    if (!dizinVeyaId || is.dizin === dizinVeyaId) {
      is.durduruldu = true;
      surecDurdur(is.surec);
      n++;
    }
  }
  return n > 0;
}

const yasiyorMu = pid => {
  if (!pid || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
};

async function yarimKalanlar(dizin, istemci, gunluk = () => {}, kontrol = yasiyorMu) {
  const f = path.join(dizin, CALISAN_DOSYA);
  let liste = [];
  try { liste = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return 0; }
  if (!Array.isArray(liste) || !liste.length) return 0;
  const kalan = [];
  let n = 0;
  for (const k of liste) {
    if (!k?.id || calisanlar.has(k.id)) { kalan.push(k); continue; }
    if (k.pid && kontrol(k.pid)) { kalan.push(k); continue; }
    try {
      const g = await gorevOku(istemci, k.id);
      if (g && ['alindi', 'basladi', 'suruyor'].includes(g.durum)) {
        await gorevGuncelle(istemci, k.id, 'reddedildi', 'OpenCode oturumu servis yeniden başlarken yarıda kaldı.');
        gunluk(dizin, 'yarım kalan opencode görevi kapatıldı', k.id);
        n++;
      }
    } catch {}
  }
  try {
    if (kalan.length) fs.writeFileSync(f, JSON.stringify(kalan), { mode: 0o600 });
    else fs.unlinkSync(f);
  } catch {}
  return n;
}

module.exports = { oturumBul, oturumBasligi, abonelikModeliMi, kapaliMcpAraclari,
  AZAMI_ESZAMANLI,
  VARSAYILAN_KOMUT,
  IKINCI_HESAP_YUVALARI,
  ikinciHesapMi,
  OPENROUTER_YUVALARI,
  YEREL_YUVALARI,
  VARSAYILAN_MODELLER_YEREL,
  yerelIsciMi,
  YEREL_PROVIDER,
  YEREL_AJAN,
  yerelOrtam,
  openrouterHesabiMi,
  openrouterModeliMi,
  TEK_UCRETLI_MODEL,
  YUVALAR,
  YUVA_BIRINCIL_MODELLER,
  UCRETSIZ_MODELLER,
  VARSAYILAN_MODELLER,
  VARSAYILAN_MODELLER_OC2,
  VARSAYILAN_MODELLER_OR,
  gunlukYaklasmaEsigi,
  VARSAYILAN_VERI_DIZINLERI,
  VARSAYILAN_SINIRLAR,
  SOGUMA_SURESI_MS,
  IZINLI_KOMUTLAR,
  KURALLAR,
  izinYapilandirmasi,
  izinDosyasiYaz,
  komutYolu,
  calistirmaKomutu,
  arglar,
  saglayiciAyir,
  ucretliModelMi,
  ucretsizModelMi,
  yuvaCoz,
  eszamanliSinir,
  agaciOldur,
  surecDurdur,
  calisanSayisi,
  bosYuvaBul,
  opencodeModelKisa,
  modelZinciri,
  veriDizini,
  sinirlarCoz,
  gunAnahtari,
  bugun: gunAnahtari,
  sayacYaz,
  sayacOku,
  sayacArtir,
  sogumayaAl,
  saglayiciUygunMu,
  modelUygunMu,
  sinirHatasiMi,
  bagliDegilHatasiMi,
  calismaYeriCoz,
  istemOlustur,
  olayIsle,
  yarinGeceYarisi,
  baslat,
  durdur,
  yarimKalanlar,
  calisanlar,
};
