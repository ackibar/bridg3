// Kütüphane dosya senkronu (yalnız eşleme dosyasının bulunduğu makinede; bugün Mac).
// Eşleme: <köprü dizini>/kutuphane-kaynak.json = [{ yol, kategori, ad, parcalar: [id…], mtime, sha256, kayip, yeni }].
// Her turda eşlemedeki dosyalar denetlenir: içerik değiştiyse yeniden bölünür ve aynı kimliklerle yazılır
// (parça artarsa yeni kimlik, azalırsa fazlası silinir). Silinen kaynak dosyanın kaydı silinmez,
// yalnız "kayip" işaretlenir. Sonradan hariç tutulan (ör. varsayılana eklenen önbellek) kaynak da silinmez:
// sunucudaki kaydı olduğu gibi kalır, yalnız artık yüklenmez/güncellenmez. Tam taramada (tara: true) ev dizinindeki bütün .md dosyaları aranır;
// hariç kuralına uymayan yeni dosya kategori ve adı türetilerek eklenir. Yeni kayıtlar eşlemeye
// "yeni" işaretiyle hemen yazılır: yükleme yarıda kalırsa sonraki tur kaldığı yerden sürer.
// Gizli anahtar kalıbı içeren dosya yüklenmez; günlüğe ve durum dosyasına yalnız yolu yazılır.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ESLEME = 'kutuphane-kaynak.json';
const HARIC = 'kutuphane-haric.json';
const DURUM = 'kutuphane-senkron.json';
const KILIT = 'kutuphane-senkron.kilit';
const KILIT_ESKI_MS = 10 * 60 * 1000;
const PARCA_SINIRI = 45000; // sunucu kayıt başına 50.000 karakter alır
const AZAMI_ICERIK = 50000;
const AZAMI_AD = 80;
const AZAMI_KATEGORI = 40;
const ISTEK_ARASI_MS = 100; // ilk yüklemede ~1300 kayıt: sunucuyu ve canlı yayını boğmasın
const KAYDET_HER = 25; // uzun turda eşleme bu kadar yüklemede bir diske yazılır (kaldığı yerden devam)
const SKILL_KATEGORI = "Skill'ler";

// Varsayılan hariçler. kutuphane-haric.json bunlara eklenir; "!girdi" varsayılanı kaldırır.
// Girdi türleri: "~/…" ya da mutlak yol → o dosya/klasör; "ad" → her düzeyde bu adlı klasör
// (* joker, büyük/küçük harf duyarsız); "a/b" → art arda gelen klasör adları (ör. go/pkg).
const VARSAYILAN_HARIC = [
  'node_modules', '.git', '.Trash', '.cache', '.npm',
  'venv*', '.venv', 'site-packages', '.cargo', '.rustup', 'go/pkg', 'Pods', 'build', '.gradle', '.vscode*',
  '~/.codex/.tmp', '~/.claude/plugins', '~/.claude-ikinci/plugins', '~/.codex/plugins', '~/.codex/computer-use',
  '~/Library',
  // Önbellekler (changelog.md kopyaları) ve worktree kopyaları (asılları ~/cihaz-koprusu altında).
  '~/.claude/cache', '~/.claude-ikinci/cache', '~/cihaz-koprusu-wt', '.claude/worktrees',
];

// macOS'ta Finder'ın Türkçe gösterdiği ev klasörleri.
const KLASOR_ADI = { Desktop: 'Masaüstü', Documents: 'Belgeler', Downloads: 'İndirilenler', Movies: 'Filmler', Music: 'Müzik', Pictures: 'Resimler', Public: 'Genel' };

// Değeri dosyaya giren gizli anahtar kalıpları. Bulunan dosya yüklenmez.
const GIZLI_KALIPLAR = [
  ['özel anahtar', /-----BEGIN [A-Z0-9 ]*PRIVATE KEY/],
  ['sk-ant-', /sk-ant-[A-Za-z0-9_-]{8,}/],
  ['sk-', /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}/],
  ['AKIA', /\bAKIA[0-9A-Z]{16}\b/],
  ['ghp_', /\bghp_[A-Za-z0-9]{20,}/],
  ['github_pat_', /\bgithub_pat_[A-Za-z0-9_]{20,}/],
  ['AIza', /\bAIza[0-9A-Za-z_-]{30,}/],
  ['xox[bp]-', /\bxox[bp]-[A-Za-z0-9-]{10,}/],
  ['parola', /\b(?:password|parola)\**["']?\s*:\s*\**\s*[`"']?[^\s`"',;]{3,}/i],
];
const gizliKalip = metin => (GIZLI_KALIPLAR.find(([, k]) => k.test(metin)) || [])[0] || null;

// Bölme kuralı: başlık (#, ##, ###) öncesinden ya da boş satır sonrasından bölünür, bloklar
// PARCA_SINIRI'nı aşmadan art arda birleştirilir. Parçaların art arda eklenmesi metnin kendisidir.
function metniBol(metin) {
  const parcalar = [];
  let simdiki = '';
  for (const blok of metin.split(/(?=^#{1,3} )|(?<=\n\n)/m)) {
    if (simdiki && simdiki.length + blok.length > PARCA_SINIRI) { parcalar.push(simdiki); simdiki = ''; }
    simdiki += blok;
    // Boş satırsız dev blok sunucu sınırını aşarsa düz kesilir.
    while (simdiki.length > AZAMI_ICERIK) { parcalar.push(simdiki.slice(0, PARCA_SINIRI)); simdiki = simdiki.slice(PARCA_SINIRI); }
  }
  if (simdiki || !parcalar.length) parcalar.push(simdiki);
  return parcalar;
}

// Ad AZAMI_AD'ı aşmasın: temel ad kısaltılır, "(i/n)" eki korunur. Bütün parçalarda temel ad aynı
// kalsın diye en uzun ek ("(n/n)") hesaba katılır.
function kirp(s, n) {
  if (s.length <= n) return s;
  let c = '';
  for (const h of s) { if (c.length + h.length > n - 1) break; c += h; }
  return c.trimEnd() + '…';
}
function parcaAdlari(ad, n) {
  if (n === 1) return [kirp(ad, AZAMI_AD)];
  const temel = kirp(ad, AZAMI_AD - ` (${n}/${n})`.length);
  return Array.from({ length: n }, (_, i) => `${temel} (${i + 1}/${n})`);
}
// Uzun göreli yolda dosya adı korunur, ortası kısalır: "a/b/…/dosya".
function adKisalt(ad, n) {
  if (ad.length <= n) return ad;
  const i = Math.max(ad.lastIndexOf('/'), ad.lastIndexOf(' · '));
  const kuyruk = i > 0 ? ad.slice(i) : '';
  if (!kuyruk || kuyruk.length > n - 8) return kirp(ad, n);
  return kirp(ad.slice(0, i), n - kuyruk.length) + kuyruk;
}

// Fetch'in kendi süre sınırı yok; takılan istek turu (ve servisteki sonraki turları) bekletmesin.
const ISTEK_MS = 30000;
const sureli = (p, ms = ISTEK_MS) => Promise.race([p, new Promise((_, ret) => setTimeout(() => ret(new Error('sunucu yanıt vermedi')), ms).unref())]);
const bekle = ms => new Promise(r => setTimeout(r, ms));

const ozet = metin => crypto.createHash('sha256').update(metin).digest('hex');
// Yeni parçanın kimliği yoldan ve sıradan türetilir: yarıda kalan tur yeniden denendiğinde aynı kayda yazar.
const yeniKimlik = (yol, i) => ozet(`kutuphane-parca\n${yol}\n${i}`).slice(0, 16);
// Kişi kaynağında (kutuphane-kisi.js) kimlik kişiyle tuzlanır: aynı dosya önceden birinci hesaba yüklenmişse çakışmasın.
const kimlikUret = (s, yol, i) => yeniKimlik(s.kimlikOn ? `${s.kimlikOn}:${yol}` : yol, i);

const jsonOku = (f, v) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return v; } };
function atomikYaz(dosya, veri) {
  const gecici = `${dosya}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(gecici, JSON.stringify(veri, null, 1) + '\n', { mode: 0o600 });
  fs.renameSync(gecici, dosya);
}

// Servis ile elle komut aynı anda yazmasın. Uzun turda kilit tazelenir (eski sayılıp alınmasın).
function kilitle(dizin) {
  const f = path.join(dizin, KILIT);
  try { if (Date.now() - fs.statSync(f).mtimeMs > KILIT_ESKI_MS) fs.rmSync(f, { force: true }); } catch {}
  try { fs.writeFileSync(f, String(process.pid), { flag: 'wx', mode: 0o600 }); } catch { return null; }
  const birak = () => fs.rmSync(f, { force: true });
  birak.tazele = () => { try { const t = new Date(); fs.utimesSync(f, t, t); } catch {} };
  return birak;
}

// --- Hariç kuralları ---
const evYolu = (s, ev) => (s === '~' ? ev : s.startsWith('~/') || s.startsWith('~\\') ? path.join(ev, s.slice(2)) : s);
const joker = s => new RegExp(`^${s.split('*').map(x => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i');

// liste: dosyadaki girdiler. Döner: { yollar: [mutlak], adlar: [RegExp], diziler: [[RegExp…]], girdiler: [etkin liste] }.
function haricKurallari(liste, ev = os.homedir()) {
  const dosya = (Array.isArray(liste) ? liste : []).map(String).map(s => s.trim()).filter(Boolean);
  const kaldir = new Set(dosya.filter(s => s.startsWith('!')).map(s => s.slice(1)));
  const girdiler = [...new Set([...VARSAYILAN_HARIC.filter(h => !kaldir.has(h)), ...dosya.filter(s => !s.startsWith('!'))])];
  const k = { yollar: [], adlar: [], diziler: [], girdiler };
  for (const g of girdiler) {
    const y = evYolu(g, ev);
    if (path.isAbsolute(y)) k.yollar.push(path.resolve(y));
    else if (/[\\/]/.test(g)) k.diziler.push(g.split(/[\\/]+/).filter(Boolean).map(joker));
    else k.adlar.push(joker(g));
  }
  return k;
}
const altinda = (yol, ust) => yol === ust || yol.startsWith(ust.endsWith(path.sep) ? ust : ust + path.sep);
// Klasör hariç mi: yol kuralı ya da (ev içinde) son klasör adları ad/dizi kuralına uyuyor mu.
function dizinHaric(k, d, ev = os.homedir()) {
  if (k.yollar.some(y => altinda(d, y))) return true;
  const p = (altinda(d, ev) ? path.relative(ev, d) : d).split(path.sep).filter(Boolean);
  if (!p.length) return false;
  if (k.adlar.some(r => r.test(p[p.length - 1]))) return true;
  return k.diziler.some(dz => dz.length <= p.length && dz.every((r, i) => r.test(p[p.length - dz.length + i])));
}
// Dosya hariç mi: kendisi bir yol kuralında ya da üst klasörlerinden biri hariç.
function harictir(k, yol, ev = os.homedir()) {
  if (k.yollar.some(y => altinda(yol, y))) return true;
  if (!altinda(yol, ev)) return false;
  for (let d = path.dirname(yol); d !== ev && altinda(d, ev); d = path.dirname(d)) if (dizinHaric(k, d, ev)) return true;
  return false;
}

// Ev dizinindeki .md dosyaları (hariç klasörlere inilmez, sembolik bağ izlenmez). Okunamayan
// klasörler (ör. macOS gizlilik izni) ayrıca döner. Döngüyü bloklamasın diye eşzamansızdır.
async function mdDosyalari(ev, k) {
  const dosyalar = [], okunamayan = [], yigin = [ev];
  while (yigin.length) {
    const d = yigin.pop();
    let girdiler;
    try { girdiler = await fs.promises.readdir(d, { withFileTypes: true }); } catch { if (d !== ev) okunamayan.push(d); continue; }
    for (const g of girdiler) {
      const tam = path.join(d, g.name);
      if (g.isDirectory()) { if (!dizinHaric(k, tam, ev)) yigin.push(tam); }
      else if (g.isFile() && /\.md$/i.test(g.name) && !k.yollar.some(y => altinda(tam, y))) dosyalar.push(tam);
    }
  }
  return { dosyalar: dosyalar.sort(), okunamayan: okunamayan.sort() };
}

// --- Kategori ve ad ---
// Claude proje klasörü adı ("-Users-kullanici-cihaz-koprusu") → "cihaz-koprusu"; ev dizininin kendisi → "ev".
function projeAdi(klasor, ev) {
  const kodlu = ev.replace(/[^A-Za-z0-9]/g, '-');
  if (klasor === kodlu) return 'ev';
  if (klasor.startsWith(kodlu + '-')) return klasor.slice(kodlu.length + 1);
  return klasor.replace(/^-+/, '') || klasor;
}

// Dosyanın kategorisi, kategori kökü ve ad türü. tur: skill | hafiza | duz.
function kategoriBul(yol, ev = os.homedir()) {
  const s = path.relative(ev, yol).split(path.sep);
  const kok = (...p) => path.join(ev, ...p);
  if (s.length === 1) return { kategori: 'Ev dizini', kok: ev, tur: 'duz' };
  if (s[0] === '.claude' && s[1] === 'skills') return { kategori: SKILL_KATEGORI, kok: kok('.claude', 'skills'), tur: 'skill' };
  // Kural A: ikinci hesap dizini yalnız bizim kipinde ayrı kategori olur.
  const ikinci = require('../ortak/roller.cjs').ikinciHesapAcikMi();
  if (ikinci && s[0] === '.claude-ikinci' && s[1] === 'skills') return { kategori: "Skill'ler (ikinci hesap)", kok: kok('.claude-ikinci', 'skills'), tur: 'skill' };
  if (s[0] === '.claude' && s[1] === 'plans') return { kategori: 'Planlar', kok: kok('.claude', 'plans'), tur: 'duz' };
  for (const [ust, kategori] of [['.claude', 'Hafıza'], ...(ikinci ? [['.claude-ikinci', 'Hafıza (ikinci hesap)']] : [])]) {
    if (s[0] === ust && s[1] === 'projects' && s[3] === 'memory' && s.length > 4) return { kategori, kok: kok(ust, 'projects', s[2], 'memory'), tur: 'hafiza', proje: projeAdi(s[2], ev) };
  }
  if (s[0] === '.agents' || s[0] === '.cursor') return { kategori: "Skill'ler (diğer araçlar)", kok: kok(s[0]), tur: 'skill', onek: s[0].slice(1) };
  if (s[0] === '.codex' && s[1] === 'skills') return { kategori: "Skill'ler (diğer araçlar)", kok: kok('.codex', 'skills'), tur: 'skill', onek: 'codex' };
  if (s[0] === '.gemini') return { kategori: 'Gemini', kok: kok('.gemini'), tur: 'duz' };
  return { kategori: kirp(KLASOR_ADI[s[0]] || s[0], AZAMI_KATEGORI), kok: kok(s[0]), tur: 'duz' };
}

const uzantisiz = p => p.replace(/\.md$/i, '');
// Skill adı: SKILL.md bulunan en yakın üst klasörün adı; o klasördeki başka dosya "skill · alt · dosya"
// (references/ ve scripts/ öneki düşer; bugünkü skill kayıtlarıyla aynı biçim). Döner: { temel, kuyruk, dizin }.
function skillAdi(yol, kok, skillMi = d => fs.existsSync(path.join(d, 'SKILL.md'))) {
  for (let d = path.dirname(yol); altinda(d, kok) && d !== kok; d = path.dirname(d)) {
    if (!skillMi(d)) continue;
    const ic = uzantisiz(path.relative(d, yol)).split(path.sep);
    if (ic.length === 1 && ic[0] === 'SKILL') return { temel: path.basename(d), kuyruk: '', dizin: d };
    if (ic.length > 1 && ['references', 'scripts'].includes(ic[0])) ic.shift();
    return { temel: path.basename(d), kuyruk: ` · ${ic.join(' · ')}`, dizin: d };
  }
  return { temel: uzantisiz(path.relative(kok, yol)).split(path.sep).join('/'), kuyruk: '', dizin: null };
}

// Kategori ve ham ad (kısaltma ve benzersizlik adBenzersiz'de). Skill dosyasında çakışma eki skill adının
// arkasına gelir ve skill klasöründen türer: aynı skill'in bütün dosyaları aynı eki alır ("docs ~ab12 · x").
function kategoriVeAd(yol, ev = os.homedir(), skillMi) {
  const k = kategoriBul(yol, ev);
  let temel, kuyruk = '', anahtar = yol;
  if (k.tur === 'skill') {
    const s = skillAdi(yol, k.kok, skillMi);
    temel = (k.onek ? `${k.onek}/` : '') + s.temel; kuyruk = s.kuyruk; anahtar = s.dizin || yol;
  } else if (k.tur === 'hafiza') temel = `${k.proje}/${uzantisiz(path.relative(k.kok, yol)).split(path.sep).join('/')}`;
  else temel = uzantisiz(path.relative(k.kok, yol)).split(path.sep).join('/');
  temel ||= path.basename(yol);
  return { kategori: k.kategori, ad: temel + kuyruk, temel, kuyruk, anahtar };
}

// Kategori içinde benzersiz ad: kullanılıyorsa yoldan (anahtar) türetilen kısa ek (" ~a1b2"); kuyruk varsa
// ek temel adın arkasına girer. sinir: büyük dosyada "(i/n)" ekine yer kalsın diye daha kısa.
function adBenzersiz(temel, anahtar, kullanimda, sinir = AZAMI_AD, kuyruk = '') {
  let aday = adKisalt(temel + kuyruk, sinir);
  const h = ozet(anahtar);
  for (let n = 4; kullanimda(aday) && n <= 16; n += 2) {
    const ek = ` ~${h.slice(0, n)}`;
    aday = kuyruk ? adKisalt(temel + ek + kuyruk, sinir) : adKisalt(temel, sinir - ek.length) + ek;
  }
  return aday;
}

// Bir kaynağın sunucudaki parçaları dosyayla aynı mı (taban kaydı yokken ilk turda).
async function sunucudaAyni(istemci, e, parcalar, adlar) {
  if (e.parcalar.length !== parcalar.length) return false;
  for (const [i, id] of e.parcalar.entries()) {
    const k = await sureli(istemci.kutuphaneKaydi(id)).catch(h => (/^404 /.test(h.message) ? null : Promise.reject(h)));
    if (!k || k.kategori !== e.kategori || k.ad !== adlar[i] || k.icerik !== parcalar[i]) return false;
  }
  return true;
}

// Tam tarama: eşlemede olmayan .md dosyaları → yeni girdiler. Sunucudaki adlar (telefondan eklenenler
// dahil) çakışma denetimine katılır; liste alınamazsa yeni dosya eklenmez (409'a düşmesin).
async function yenileriBul(s, esleme, kurallar, satirlar, gizliler) {
  const { istemci, ev } = s;
  const { dosyalar, okunamayan } = await mdDosyalari(ev, kurallar);
  for (const d of okunamayan) satirlar.push({ tur: 'okunamadi', metin: d });
  const bilinen = new Set(esleme.map(e => path.resolve(e.yol)));
  const adaylar = dosyalar.filter(f => !bilinen.has(f));
  if (!adaylar.length) return { tarandi: dosyalar.length };
  let sunucu;
  try { sunucu = await sureli(istemci.kutuphane()); } catch (h) {
    satirlar.push({ tur: 'hata', metin: `kütüphane listesi alınamadı, yeni dosyalar sonraki taramaya kaldı: ${h.message}` });
    return { tarandi: dosyalar.length, hata: true };
  }
  const kullanilan = new Map(); // kategori\nad → kimlik (eşlemedekiler için null)
  const tut = (kat, ad, id = null) => kullanilan.set(`${kat}\n${ad}`, id);
  // Ad benzersizliği kişi başına: öbür kişinin paylaşılan kayıtları çakışma sayılmaz.
  const ben = istemci.kutup?.kullanici;
  for (const k of Array.isArray(sunucu) ? sunucu : []) if (!ben || !k.kullanici || k.kullanici === ben) tut(k.kategori, k.ad, k.id);
  for (const e of esleme) { tut(e.kategori, e.ad); for (const a of parcaAdlari(e.ad, Math.max(1, e.parcalar?.length || 1))) tut(e.kategori, a); }
  const skillOnbellek = new Map();
  const skillMi = d => { if (!skillOnbellek.has(d)) skillOnbellek.set(d, fs.existsSync(path.join(d, 'SKILL.md'))); return skillOnbellek.get(d); };
  let eklenen = 0;
  for (const yol of adaylar) {
    let st, metin;
    try { st = fs.statSync(yol); metin = fs.readFileSync(yol, 'utf8'); } catch { continue; }
    if (!metin.trim()) continue;
    const kalip = gizliKalip(metin);
    if (kalip) { gizliler.push(yol); satirlar.push({ tur: 'gizli', metin: yol }); continue; }
    const { kategori: bulunan, temel, kuyruk, anahtar } = kategoriVeAd(yol, ev, skillMi);
    const kategori = s.kokKategori && path.dirname(yol) === ev ? s.kokKategori : bulunan;
    // Yarıda kalmış eski bir yüklemenin kaydı (aynı yoldan türeyen kimlik) çakışma sayılmaz.
    const benim = new Set(Array.from({ length: Math.ceil(metin.length / 20000) + 2 }, (_, i) => kimlikUret(s, yol, i)));
    const kullanimda = a => { const k = `${kategori}\n${a}`; return kullanilan.has(k) && !benim.has(kullanilan.get(k)); };
    const ad = adBenzersiz(temel, anahtar, kullanimda, metin.length > PARCA_SINIRI ? AZAMI_AD - 8 : AZAMI_AD, kuyruk);
    tut(kategori, ad);
    esleme.push({ yol, kategori, ad, parcalar: [], yeni: true });
    eklenen++;
  }
  return { tarandi: dosyalar.length, eklenen };
}

// Bir tur. s: { dizin, istemci, gunluk, kuru, tara (ev dizinini tara), ev, yollar (yalnız bunlar),
// aralik (istekler arası ms), simdi, ekHaric (taranmayacak ek klasörler: kişi kaynakları), kokKategori (ev kökündeki
// dosyaların kategorisi), kimlikOn (kimlik tuzu) }. Son üçü kişi kaynakları içindir (kutuphane-kisi.js).
// Döner: { satirlar: [{ tur, metin }], degisiklik, hatalar, tarandi } ya da { yok: true } (eşleme yok).
// tur: yeni | degisti | kayip | geri | bos | gizli | okunamadi | hata
async function tur(s) {
  s = { gunluk: () => {}, kuru: false, tara: false, ev: os.homedir(), yollar: null, aralik: ISTEK_ARASI_MS, ...s };
  const { dizin, istemci, kuru, yollar } = s;
  const gunluk = kuru ? () => {} : s.gunluk; // deneme hiçbir dosyaya (günlük dahil) yazmaz
  const dosya = path.join(dizin, ESLEME);
  if (!fs.existsSync(dosya)) return { yok: true };
  const birak = kuru ? Object.assign(() => {}, { tazele() {} }) : kilitle(dizin);
  if (!birak) return { satirlar: [], degisiklik: 0, hatalar: 0, mesgul: true };
  const satirlar = [], gizliler = [];
  let degisiklik = 0, hatalar = 0, yazilacak = false, istekSayisi = 0, yuklenen = 0, tarama = null;
  // Hız sınırı: her yazma/silme isteğinden önce (ilki hariç) bekler.
  const iste = async p => { if (istekSayisi++ && s.aralik) await bekle(s.aralik); return sureli(p()); };
  try {
    let esleme = JSON.parse(fs.readFileSync(dosya, 'utf8'));
    if (!Array.isArray(esleme)) throw new Error(`${ESLEME} bir liste değil`);
    const kurallar = haricKurallari(jsonOku(path.join(dizin, HARIC), []), s.ev);
    for (const y of s.ekHaric || []) kurallar.yollar.push(path.resolve(y));
    const kaydet = () => { if (!kuru) { atomikYaz(dosya, esleme); birak.tazele(); } };

    if (s.tara && !yollar) {
      tarama = await yenileriBul(s, esleme, kurallar, satirlar, gizliler);
      if (tarama.eklenen) kaydet(); // adlar sabitlensin: yarıda kalırsa aynı adlarla sürer
      for (const y of gizliler) gunluk('kütüphane: gizli bilgi kalıbı, yüklenmedi:', y);
    }

    const at = new Set();
    for (const e of esleme) {
      const yol = path.resolve(e.yol);
      if (yollar && !yollar.includes(yol)) continue;
      const etiket = `${e.kategori} / ${e.ad}`;
      const st = fs.statSync(yol, { throwIfNoEntry: false });
      // Henüz yüklenmemiş yeni girdi: dosyası gittiyse ya da sonradan hariç tutulduysa eşlemeden çıkar.
      if (e.yeni && (!st?.isFile() || harictir(kurallar, yol, s.ev))) { at.add(e); continue; }
      // Yüklenmiş ama sonradan hariç tutulmuş kaynak: sunucudaki kaydı silinmez, eşlemede kalır (tarama yeniden
      // eklemesin), yalnız artık güncellenmez. Hariç kaldırılırsa ("!girdi") kaldığı yerden sürer.
      if (harictir(kurallar, yol, s.ev)) continue;
      if (!st?.isFile()) {
        if (!e.kayip) {
          satirlar.push({ tur: 'kayip', metin: `${etiket} ← ${e.yol}` });
          if (!kuru) { gunluk('kütüphane kaynağı yok (kayıt korunuyor):', etiket, e.yol); e.kayip = true; yazilacak = true; }
        }
        continue;
      }
      if (e.kayip) {
        satirlar.push({ tur: 'geri', metin: etiket });
        if (!kuru) { delete e.kayip; yazilacak = true; }
      }
      if (e.sha256 && e.mtime === st.mtimeMs) continue;
      const metin = fs.readFileSync(yol, 'utf8');
      const sha = ozet(metin);
      if (sha === e.sha256) { if (!kuru) { e.mtime = st.mtimeMs; yazilacak = true; } continue; }
      if (!metin.trim()) { if (e.yeni) at.add(e); else satirlar.push({ tur: 'bos', metin: etiket }); continue; }
      if (gizliKalip(metin)) {
        // Sunucudaki eski sürüm (varsa) kalır; yeni içerik yüklenmez.
        if (!gizliler.includes(yol)) { gizliler.push(yol); satirlar.push({ tur: 'gizli', metin: e.yol }); gunluk('kütüphane: gizli bilgi kalıbı, yüklenmedi:', e.yol); }
        if (e.yeni) at.add(e);
        continue;
      }

      const parcalar = metniBol(metin), adlar = parcaAdlari(e.ad, parcalar.length);
      try {
        // İlk tur: taban (mtime, sha256) yoksa sunucudaki parçalarla karşılaştırılır; aynıysa yazılmaz.
        if (!e.sha256 && e.parcalar?.length && await sunucudaAyni(istemci, e, parcalar, adlar)) {
          if (!kuru) { Object.assign(e, { mtime: st.mtimeMs, sha256: sha }); yazilacak = true; }
          continue;
        }
        const eski = e.parcalar || [];
        const kimlikler = parcalar.map((_, i) => eski[i] || kimlikUret(s, yol, i));
        const fazla = eski.slice(parcalar.length);
        satirlar.push({ tur: eski.length ? 'degisti' : 'yeni', metin: `${etiket} → ${parcalar.length} parça${eski.length && eski.length !== parcalar.length ? ` (önce ${eski.length})` : ''}${fazla.length ? `, ${fazla.length} silinecek` : ''}${eski.length ? '' : ` ← ${e.yol}`}`, kategori: e.kategori });
        degisiklik++;
        if (kuru) continue;
        for (const [i, icerik] of parcalar.entries()) await iste(() => istemci.kutuphaneYaz({ id: kimlikler[i], kategori: e.kategori, ad: adlar[i], icerik }));
        for (const id of fazla) await iste(() => istemci.kutuphaneSil(id));
        Object.assign(e, { parcalar: kimlikler, mtime: st.mtimeMs, sha256: sha });
        delete e.yeni;
        yazilacak = true;
        if (++yuklenen % KAYDET_HER === 0) kaydet();
        gunluk('kütüphane güncellendi:', etiket, `${parcalar.length} parça`);
      } catch (h) {
        // Ağ ya da sunucu hatası: eşleme eski kalır, sonraki turda yeniden denenir.
        hatalar++;
        satirlar.push({ tur: 'hata', metin: `${etiket}: ${h.message}` });
        gunluk('kütüphane senkron hatası:', etiket, h.message);
      }
    }
    if (at.size) { esleme = esleme.filter(e => !at.has(e)); yazilacak = true; }
    if (!kuru && yazilacak) atomikYaz(dosya, esleme);
    const bekleyen = esleme.filter(e => e.yeni).length;
    if (!kuru) {
      const once = jsonOku(path.join(dizin, DURUM), {}) || {};
      // Kısmi turda (yalnız bilinen dosyalar) önceki taramanın gizli listesi korunur.
      const gizli = tarama ? gizliler : [...new Set([...(once.gizli || []), ...gizliler])];
      atomikYaz(path.join(dizin, DURUM), { son: s.simdi || Date.now(), degisiklik, hatalar, tarama: tarama ? s.simdi || Date.now() : once.tarama || null, tarandi: tarama ? tarama.tarandi : once.tarandi, bekleyen, gizli });
      // Telefonun "… önce eşitlendi" satırı ve tek canlı haber ({kaynak: 'kutuphane'}; yazılan varsa) için; eski sunucuda
      // uç yoksa sessizce geçilir. Hatalı ya da kısmi turda damga değişmez (kismi) ama yazılan varsa haber yine gider.
      const yazilan = Math.max(0, degisiklik - hatalar), kismi = !!(hatalar || yollar);
      if (istemci.kutuphaneEsitlendi && (!kismi || yazilan)) await sureli(istemci.kutuphaneEsitlendi({ degisiklik: yazilan, ...(kismi ? { kismi } : {}) })).catch(() => {});
      if (!yollar) await araDoldur(istemci);
    }
    return { satirlar, degisiklik, hatalar, bekleyen, tarandi: tarama?.tarandi };
  } finally { birak(); }
}

// Türkçe arama sütunu (sunucu goc-023): göçten önce yüklenmiş kayıtlar parça parça doldurulur. Eski sunucuda
// uç yoksa (404) ya da ağ hatasında sessizce geçilir; sonraki tur sürdürür.
const DOLDUR_TUR = 200;
async function araDoldur(istemci) {
  if (!istemci.kutuphaneAraDoldur) return;
  for (let i = 0; i < DOLDUR_TUR; i++) {
    const r = await sureli(istemci.kutuphaneAraDoldur()).catch(() => null);
    if (!r?.dolduruldu || !r.kalan) return;
  }
}

// Elle ekleme: eşlemeye yazar, sonra yalnız o dosya için bir tur.
async function ekle(s, yol, { kategori = 'Diğer', ad } = {}) {
  const tam = path.resolve(yol);
  if (!fs.statSync(tam, { throwIfNoEntry: false })?.isFile()) throw new Error(`Dosya yok: ${tam}`);
  if (gizliKalip(fs.readFileSync(tam, 'utf8'))) throw new Error(`Dosyada gizli bilgi kalıbı var, eklenmedi: ${tam}`);
  const dosya = path.join(s.dizin, ESLEME);
  ad = String(ad || path.basename(tam, path.extname(tam))).trim();
  kategori = String(kategori).trim();
  if (!ad || !kategori) throw new Error('Kategori ve ad boş olamaz.');
  if (kategori.length > AZAMI_KATEGORI) throw new Error('Kategori en çok 40 karakter olabilir.');
  const birak = kilitle(s.dizin);
  if (!birak) throw new Error('Başka bir senkron sürüyor; biraz sonra yeniden deneyin.');
  try {
    const esleme = jsonOku(dosya, []);
    if (esleme.some(e => path.resolve(e.yol) === tam)) throw new Error(`Bu dosya zaten eşlemede: ${tam}`);
    if (esleme.some(e => e.kategori === kategori && e.ad === ad)) throw new Error(`"${kategori} / ${ad}" adı kullanımda; --ad ile başka ad verin.`);
    esleme.push({ yol: tam, kategori, ad, parcalar: [] });
    atomikYaz(dosya, esleme);
  } finally { birak(); }
  return tur({ ...s, yollar: [tam] });
}

function durum(dizin, ev = os.homedir()) {
  const esleme = jsonOku(path.join(dizin, ESLEME), null);
  if (!Array.isArray(esleme)) return null;
  const kategoriler = {};
  for (const e of esleme) if (!e.yeni) kategoriler[e.kategori] = (kategoriler[e.kategori] || 0) + 1;
  return {
    kaynak: esleme.length,
    parca: esleme.reduce((t, e) => t + (e.parcalar?.length || 0), 0),
    bekleyen: esleme.filter(e => e.yeni).length,
    kategoriler,
    kayip: esleme.filter(e => e.kayip),
    haric: haricKurallari(jsonOku(path.join(dizin, HARIC), []), ev).girdiler,
    son: jsonOku(path.join(dizin, DURUM), null),
  };
}

module.exports = {
  tur, ekle, durum, jsonOku, metniBol, parcaAdlari, kategoriBul, kategoriVeAd, adBenzersiz, adKisalt, haricKurallari, harictir, dizinHaric, mdDosyalari, gizliKalip,
  ESLEME, HARIC, DURUM, SKILL_KATEGORI, PARCA_SINIRI, AZAMI_AD, VARSAYILAN_HARIC,
};
