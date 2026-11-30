'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const calistir = (args, cwd, opts = {}) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], ...opts });
const evKisa = p => `~/${path.relative(os.homedir(), p)}`;
function depoYolu(depo = '~/cihaz-koprusu') { return path.resolve(depo.replace(/^~(?=\/)/, os.homedir())); }
function calismaDizini(depo, dal, home = os.homedir()) { return path.join(home, `${path.basename(depo)}-wt`, dal); }
function kuralMetni(depo, anaKural = path.join(KIMLIK.gelenKlasoru(), 'havuz-metin/_kural.txt')) {
  const yerel = path.join(depo, '.havuz-kural.txt');
  const dosya = path.basename(depo) === 'cihaz-koprusu' ? anaKural : yerel;
  return fs.existsSync(dosya) ? fs.readFileSync(dosya, 'utf8').trim() : '';
}
// Görev başlığı sözlüklerdeki her dilde ("ÇALIŞMA KLASÖRÜ (HAZIR):", "WORKING FOLDER (READY):" ...) tanınmalı;
// yoksa başlık ikinci kez eklenir. Önekler ortak/dil'deki her sözlük dosyasından okunur, okunamazsa bilinenler kullanılır.
const DIL_KOK = path.join(__dirname, '..', 'ortak', 'dil');
const baslikOnleri = new Map();
function gorevBaslikOnleri(dizin = DIL_KOK) {
  if (baslikOnleri.has(dizin)) return baslikOnleri.get(dizin);
  const onler = new Set(['ÇALIŞMA KLASÖRÜ (HAZIR):', 'WORKING FOLDER (READY):']);
  try {
    for (const dosya of fs.readdirSync(dizin)) {
      if (!dosya.endsWith('.js') || dosya.includes('.test.')) continue;
      const kaynak = fs.readFileSync(path.join(dizin, dosya), 'utf8');
      if (!/export\s+default\s*\{/.test(kaynak)) continue;
      for (const m of kaynak.matchAll(/"makine\.havuz\.gorev_baslik(?:_mevcut)?":\s*"([^"]+)"/g)) {
        const on = m[1].split('{')[0].trim();
        if (on) onler.add(on);
      }
    }
  } catch {}
  baslikOnleri.set(dizin, [...onler]);
  return baslikOnleri.get(dizin);
}
function gorevBasligiMi(satir, dizin = DIL_KOK) { return gorevBaslikOnleri(dizin).some(on => String(satir).startsWith(on)); }
function gorevMetni(metin, dizin, dal, kural = '', { mevcut = false, t, dilDizini = DIL_KOK } = {}) {
  const varsayilan = `ÇALIŞMA KLASÖRÜ (HAZIR): ${evKisa(dizin)} (${mevcut ? 'mevcut dal' : 'dal'} ${dal}). Tüm işi burada yap, buraya commit et.`;
  const anahtar = mevcut ? 'makine.havuz.gorev_baslik_mevcut' : 'makine.havuz.gorev_baslik';
  const baslik = t ? t(anahtar, { yol: evKisa(dizin), dal }) : varsayilan;
  const satirlar = String(metin == null ? '' : metin).split(/\r?\n/);
  if (satirlar.length && gorevBasligiMi(satirlar[0], dilDizini)) {
    if (!mevcut) return metin;
    const kalan = satirlar.slice(1).join('\n').trim();
    // Kural metni zaten eklenmişse tekrar eklenmez (metin başlıktan sonra kural + iş metni olarak durur).
    const kuralVar = !!kural && kalan.includes(kural);
    return [baslik, ...(kuralVar ? [] : [kural]), kalan].filter(Boolean).join('\n\n');
  }
  return [baslik, kural, metin].filter(Boolean).join('\n\n');
}
function worktreeKayitlari(depo, runner = calistir) {
  let metin = '';
  try { metin = String(runner(['worktree', 'list', '--porcelain'], depo) || ''); } catch { return []; }
  return metin.trim().split(/\r?\n\r?\n/).map(blok => {
    const satirlar = blok.split(/\r?\n/);
    const yol = (satirlar.find(s => s.startsWith('worktree ')) || '').slice(9);
    const dal = (satirlar.find(s => s.startsWith('branch ')) || '').slice(7);
    return { yol, dal };
  }).filter(x => x.yol && x.dal);
}
function ayniYol(a, b) {
  try { return fs.realpathSync(a) === fs.realpathSync(b); } catch { return path.resolve(a) === path.resolve(b); }
}
// Klasör bu deponun aynı adlı dalına bağlı bir worktree mi?
function mevcutDalWorktree({ depo, dal, runner = calistir, home = os.homedir() }) {
  const kok = path.resolve(depo), dizin = calismaDizini(kok, dal, home);
  if (!fs.existsSync(dizin)) return false;
  if (!worktreeKayitlari(kok, runner).some(w => w.dal === `refs/heads/${dal}` && ayniYol(w.yol, dizin))) return false;
  try { return runner(['branch', '--show-current'], dizin).trim() === dal; } catch { return false; }
}
function kademeDogrula(kademe, t = () => '--kademe yalnız ucuz|normal|guclu olabilir') {
  if (kademe !== undefined && !['ucuz', 'normal', 'guclu'].includes(kademe)) throw new Error(t('makine.havuz.kademe_hata'));
  return kademe;
}
function macOcUyarisi(kime, kademe, ayar = {}, t = (_, p) => `Uyarı: ${p.isci} için ${p.kademe} izinli değil; izinli kademeler: ${p.izinli}. Öneri: --kademe ${p.oneri}`) {
  const dagitici = require('./dagitici');
  if (!dagitici.opencodeIscisiMi(kime)) return '';
  kademe = kademe || 'normal';
  const izinli = dagitici.opencodeKademeler(ayar, {}, null, kime);
  if (izinli.includes(kademe)) return '';
  return t('makine.havuz.oc_uyari', { isci: kime, kademe, izinli: izinli.join(', '), oneri: izinli[0] });
}
function hazirlaDal({
  depo, dal, runner = calistir, home = os.homedir(), kayitlar = [],
  t = (key, p) => ({
    'makine.havuz.worktree_var': `Çalışma klasörü zaten var: ${p.yol}`,
    'makine.havuz.worktree_kirli': `Çalışma klasörü kirli (opencode.json dışında değişiklik); yeniden kullanılmadı: ${p.yol}\n${p.liste}`,
    'makine.havuz.dal_mesgul': `Bu dalda bekleyen/gönderilmiş görev var; çalışma klasörü yeniden kullanılmadı: ${p.yol}\n${p.gorevler}`,
  }[key]),
} = {}) {
  const kok = path.resolve(depo), dizin = calismaDizini(kok, dal, home);
  if (fs.existsSync(dizin)) {
    if (!mevcutDalWorktree({ depo: kok, dal, runner, home })) throw new Error(t('makine.havuz.worktree_var', { yol: evKisa(dizin) }));
    const kirli = durum(dizin, runner).split(/\r?\n/).filter(Boolean).filter(s => s.slice(3).trim().split(' -> ').pop() !== 'opencode.json');
    if (kirli.length) throw new Error(t('makine.havuz.worktree_kirli', { yol: evKisa(dizin), liste: kirli.join('\n') }));
    const mesgul = kayitlar.filter(r => ['bekliyor', 'gonderildi'].includes(r.durum) && (r.dal === dal || (r.proje ? ayniYol(r.proje, dizin) : false)));
    if (mesgul.length) {
      const gorevler = mesgul.map(r => `${String(r.id || '').slice(0, 8)} ${r.durum} ${r.baslik || ''}`.trim()).join('\n');
      throw new Error(t('makine.havuz.dal_mesgul', { yol: evKisa(dizin), gorevler }));
    }
    return dizin;
  }
  fs.mkdirSync(path.dirname(dizin), { recursive: true });
  let dalVar = false;
  try { runner(['rev-parse', '--verify', `refs/heads/${dal}`], kok); dalVar = true; } catch {}
  if (dalVar) runner(['worktree', 'add', dizin, dal], kok);
  else runner(['worktree', 'add', dizin, '-b', dal, 'HEAD'], kok);
  return dizin;
}
function durum(depo, runner = calistir) { return runner(['status', '--porcelain'], depo).trim(); }
function cakisanlar(depo, runner = calistir) {
  return runner(['diff', '--name-only', '--diff-filter=U'], depo).trim().split(/\r?\n/).filter(Boolean);
}
const AYLAR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
function devirTarihi(simdi = Date.now()) {
  const d = new Date(simdi);
  const kisa = `${d.getDate()} ${AYLAR[d.getMonth()]}`;
  return { uzun: `${kisa} ${d.getFullYear()}`, kisa };
}
// DEVIR.md'yi modelsiz günceller: en üstteki "Son güncelleme" satırı ve "## Süren iş" altındaki
// "<gün> birleşenler:" satırı (aynı gün varsa sonuna eklenir).
function devirMetni(metin, { dal, baslik = '', hash = '', simdi = Date.now() } = {}) {
  const { uzun, kisa } = devirTarihi(simdi);
  const satirlar = String(metin).replace(/\r\n/g, '\n').split('\n');
  const yeniSon = `Son güncelleme: ${uzun}, main/havuz-duzelt = ${String(hash || '').slice(0, 7)}.`;
  const son = satirlar.findIndex(s => /^Son güncelleme:/.test(s));
  if (son >= 0) satirlar[son] = yeniSon;
  else if (/^#\s/.test(satirlar[0] || '')) satirlar.splice(1, 0, '', yeniSon);
  else satirlar.unshift(yeniSon, '');
  const bas = satirlar.findIndex(s => s.trim() === '## Süren iş');
  if (bas < 0) return satirlar.join('\n');
  let bitis = satirlar.length;
  for (let i = bas + 1; i < satirlar.length; i++) if (/^##\s/.test(satirlar[i])) { bitis = i; break; }
  const ek = `${dal}${baslik ? ` (${baslik})` : ''}`;
  const gun = satirlar.findIndex((s, i) => i > bas && i < bitis && s.startsWith(`- ${kisa} birleşenler:`));
  if (gun >= 0) satirlar[gun] = `${satirlar[gun].replace(/\.\s*$/, '')}, ${ek}.`;
  else {
    let yer = bitis;
    while (yer > bas + 1 && !satirlar[yer - 1].trim()) yer--;
    satirlar.splice(yer, 0, `- ${kisa} birleşenler: ${ek}.`);
  }
  return satirlar.join('\n');
}
// Hata birleştirmeyi bozmaz: yalnız uyarı yazar, DEVIR.md'yi eski hâline döndürür.
function devirGuncelle({ depo, dal, baslik = '', hash = '', runner = calistir, simdi = Date.now(), yaz = console.warn, t = (_, p) => `Uyarı: DEVIR.md güncellenemedi: ${p.hata}` }) {
  try {
    const kok = depoYolu(depo), dosya = path.join(kok, 'DEVIR.md');
    if (!dal || !fs.existsSync(dosya)) return { atlandi: true };
    const once = fs.readFileSync(dosya, 'utf8');
    const sonra = devirMetni(once, { dal, baslik, hash, simdi });
    if (sonra === once) return { atlandi: true };
    fs.writeFileSync(dosya, sonra);
    try {
      runner(['add', 'DEVIR.md'], kok);
      runner(['commit', '-m', `DEVIR: ${dal} birleşti`], kok);
    } catch (e) {
      try { runner(['checkout', 'HEAD', '--', 'DEVIR.md'], kok); } catch {}
      throw e;
    }
    return { dosya, commit: String(runner(['rev-parse', 'HEAD'], kok) || '').trim() };
  } catch (e) {
    const hata = e.message || String(e);
    yaz(t('makine.havuz.devir_uyari', { hata }));
    return { hata };
  }
}
// logDosyasi: birleştirme komutlarının ve çıktısının yazıldığı dosya (kopru.js ~/Kopru-Gelen/log altını verir).
function birlestir({ dal, depo, kuru = false, runner = calistir, home = os.homedir(), logDosyasi, simdi = Date.now(), baslik = '', devir = true, t = (key, p) => ({
  'makine.havuz.worktree_yok': `Dal çalışma ağacı yok: ${p.yol}`,
  'makine.havuz.dal_kirli': `Dal çalışma ağacı kirli; birleştirme durduruldu:\n${p.liste}`,
  'makine.havuz.canli_kirli': `Canlı dal çalışma ağacı kirli; birleştirme durduruldu:\n${p.liste}`,
  'makine.havuz.cakisma': `Birleştirme çakışması:\n${p.liste}`,
}[key]) }) {
  const ozet = require('../mcp/rapor-ozet');
  const kayitlar = [];
  const calistirLog = (args, cwd, opts) => {
    try {
      const cikti = runner(args, cwd, opts);
      kayitlar.push(`$ git ${args.join(' ')}\n${String(cikti || '').trim()}\n`);
      return cikti;
    } catch (e) {
      kayitlar.push(`$ git ${args.join(' ')}\n(hata) ${e.message || e}\n${String(e.stderr || '').trim()}\n`);
      throw e;
    }
  };
  const bitir = sonuc => {
    if (logDosyasi) ozet.yaz(logDosyasi, `# Havuz birleştirme · ${dal}\n\n${kayitlar.join('\n')}`,
      { ekle: fs.existsSync(logDosyasi) });
    return { ...sonuc, ...(logDosyasi ? { log: logDosyasi } : {}) };
  };
  try {
    const kok = depoYolu(depo), hedefDal = path.basename(kok) === 'cihaz-koprusu' ? 'havuz-duzelt' : calistirLog(['branch', '--show-current'], kok).trim();
    const dizin = calismaDizini(kok, dal, home);
    if (!fs.existsSync(dizin)) throw new Error(t('makine.havuz.worktree_yok', { yol: evKisa(dizin) }));
    const kirli = durum(dizin, calistirLog);
    if (kirli) throw new Error(t('makine.havuz.dal_kirli', { liste: kirli }));
    const commit = calistirLog(['rev-parse', 'HEAD'], dizin).trim();
    if (kuru) return bitir({ kuru: true, dal, hedefDal, commit });
    const mevcutKir = durum(kok, calistirLog);
    if (mevcutKir) throw new Error(t('makine.havuz.canli_kirli', { liste: mevcutKir }));
    const canliDal = calistirLog(['branch', '--show-current'], kok).trim();
    if (canliDal !== hedefDal) calistirLog(['switch', hedefDal], kok);
    const canliKirli = durum(kok, calistirLog);
    if (canliKirli) throw new Error(t('makine.havuz.canli_kirli', { liste: canliKirli }));
    const onceki = calistirLog(['rev-parse', 'HEAD'], kok).trim();
    try { calistirLog(['merge', '--no-edit', dal], kok); }
    catch (e) {
      const sorun = cakisanlar(kok, calistirLog);
      // Çakışmada canlı depo yarım birleşme hâlinde (çakışma işaretli dosyalarla) kalmasın: geri al.
      try { calistirLog(['merge', '--abort'], kok); } catch { /* birleşme başlamadıysa geri alınacak bir şey yok */ }
      if (sorun.length) throw new Error(t('makine.havuz.cakisma', { liste: sorun.join('\n') }));
      throw e;
    }
    const sorun = cakisanlar(kok, calistirLog);
    if (sorun.length) {
      try { calistirLog(['merge', '--abort'], kok); } catch { /* yok */ }
      throw new Error(t('makine.havuz.cakisma', { liste: sorun.join('\n') }));
    }
    const birlesme = calistirLog(['rev-parse', 'HEAD'], kok).trim();
    // DEVIR.md ayrı küçük bir commit olarak girer; hata olursa birleştirme bozulmaz.
    const devirSonuc = devir === false ? null : devirGuncelle({
      depo: kok, dal, baslik, hash: birlesme, runner: calistirLog, simdi,
      yaz: uyari => kayitlar.push(`${uyari}\n`),
    });
    if (devirSonuc && devirSonuc.hata) kayitlar.push(`(uyarı) DEVIR.md güncellenemedi: ${devirSonuc.hata}\n`);
    return bitir({ kuru: false, dal, hedefDal, commit: birlesme, onceki, ...(devirSonuc ? { devir: devirSonuc } : {}) });
  } catch (e) {
    bitir({});
    throw e;
  }
}

// Test çıktısını sayar. node --test (TAP "# pass" ya da spec "ℹ pass"), mocha, duman ve unittest biçimleri tanınır.
// Hiçbir sayı okunamazsa (pass 0) güvenli tarafta kalınır: başarısız sayılır, main güncellenmez.
function sonucOku(label, metin, hataVar) {
  let pass, fail;
  if (label === 'duman') {
    const m = metin.match(/DUMAN TESTI (GECTI|KALDI) \((\d+)\/(\d+)\)/);
    pass = m && m[1] === 'GECTI' ? Number(m[2]) : 0;
    fail = m ? Number(m[3]) - (m[1] === 'GECTI' ? Number(m[2]) : 0) || (m[1] === 'GECTI' ? 0 : 1) : 0;
  } else if (/^Ran \d+ tests?/m.test(metin)) {
    pass = Number(metin.match(/^Ran (\d+) tests?/m)[1]);
    fail = /^OK\b/m.test(metin) ? 0 : Number(metin.match(/failures=(\d+)/)?.[1] || 0) + Number(metin.match(/errors=(\d+)/)?.[1] || 0) || 1;
    if (fail) pass = Math.max(0, pass - fail);
  } else {
    pass = Number(metin.match(/(?:#|ℹ) pass (\d+)/)?.[1] || metin.match(/(\d+) passing/)?.[1] || 0);
    fail = Number(metin.match(/(?:#|ℹ) fail (\d+)/)?.[1] || metin.match(/(\d+) failing/)?.[1] || 0);
  }
  if (hataVar && !fail) fail = 1;
  if (!pass && !fail) fail = 1;
  return { pass, fail };
}

function komutKos({ komut, cwd, label, run }) {
  try {
    const metin = String(run(komut, cwd) || '');
    return { label, ...sonucOku(label, metin, false), out: metin };
  } catch (e) {
    const metin = `${e.stdout || ''}\n${e.stderr || ''}`;
    return { label, ...sonucOku(label, metin, true), out: metin };
  }
}
// Commit kimliği git'in kendi yapılandırmasından (user.name ve user.email) gelir; ikisi de yoksa BRIDG3_GIT_YAZAR
// ("Ad <e-posta>"), o da yoksa nötr "Bridg3 <bridg3@localhost>".
function gitYazar(runner, cwd, env = process.env) {
  const oku = k => { try { return String(runner(['config', k], cwd) || '').trim(); } catch { return ''; } };
  if (oku('user.name') && oku('user.email')) return [];
  const m = /^(.+?)\s*<([^<>]+)>$/.exec(String(env.BRIDG3_GIT_YAZAR || '').trim());
  const [ad, eposta] = m ? [m[1], m[2]] : ['Bridg3', 'bridg3@localhost'];
  return ['-c', `user.name=${ad}`, '-c', `user.email=${eposta}`];
}
function dogrula({ depo, sadece, runner = calistir, run = (komut, cwd) => require('child_process').execFileSync('/bin/sh', ['-lc', komut + ' 2>&1'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), yaz = console.log, logDosyasi, simdi = Date.now(), t = (anahtar, p) => ({ 'makine.havuz.dogrula_log': `Tam günlük: ${p.yol}` }[anahtar]) }) {
  const ozet = require('../mcp/rapor-ozet');
  const kok = depoYolu(depo), cihazaAit = path.basename(kok) === 'cihaz-koprusu';
  const gunluk = [];
  const birlesimCommit = runner(['rev-parse', 'HEAD'], kok).trim();
  if (cihazaAit) {
    run('node ortak/dil/kopyala.mjs', kok);
    if (runner(['status', '--porcelain'], kok).trim()) {
      runner(['add', '-A'], kok);
      runner([...gitYazar(runner, kok), 'commit', '-m', 'Güncelle telefon dil dosyaları', '-m', 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>'], kok);
    }
  }
  const komutlar = cihazaAit ? [
    ['yerel', 'node --test yerel/*.test.js'], ['sunucu', 'node --test sunucu/*.test.*'],
    ['mcp', 'node --test mcp/*.test.*'], ['dil', 'node --test ortak/dil/*.test.*'],
    ['masaustu', 'npm test --prefix masaustu'], ['duman', 'npm run duman --prefix masaustu'],
  ] : (path.basename(kok) === '3d-istasyon' && fs.existsSync(path.join(kok, '.havuz-test')) ? [['havuz-test', 'sh ./.havuz-test']] : []);
  const sonuc = [];
  for (const [label, komut] of komutlar.filter(([l]) => !sadece || sadece.includes(l))) {
    const r = komutKos({ komut, cwd: kok, label, run }); sonuc.push(r);
    gunluk.push(`## ${label}\n$ ${komut}\n${String(r.out || '').trim()}\n`);
    yaz(`${label}: pass ${r.pass} fail ${r.fail}`);
    if (r.fail) {
      const satirlar = r.out.split(/\r?\n/).filter(s => /not ok|✖|Error|error:|AssertionError|^\s+at /.test(s));
      for (const satir of satirlar.length ? satirlar : r.out.split(/\r?\n/).filter(Boolean)) yaz(satir);
    }
  }
  const log = logDosyasi ? ozet.yaz(logDosyasi, `# Havuz testleri\n\n${gunluk.join('\n')}`, { ekle: fs.existsSync(logDosyasi) }) : null;
  if (log) yaz(t('makine.havuz.dogrula_log', { yol: log }));
  if (sonuc.some(x => x.fail)) return { sonuc, saglam: false, ...(log ? { log } : {}) };
  const saglamDosya = path.join(KIMLIK.kopruDizini('masaustu'), 'saglam', birlesimCommit.slice(0, 12));
  if (cihazaAit && fs.existsSync(saglamDosya)) {
    runner(['branch', '-f', 'main', 'HEAD'], kok);
    yaz(`main=${runner(['rev-parse', 'HEAD'], kok).trim()}`);
  }
  return { sonuc, saglam: true, ...(log ? { log } : {}) };
}

// Birleştirme sonrası doğrulama: duman tek başına kalırsa bir kez yeniden denenir; test kalırsa havuz-duzelt
// birleştirmeden önceki commit'e döndürülür (yalnız HEAD hâlâ bizim birleştirmemiz/devir commit'iyse).
function dogrulaGeriAl({ depo, onceki, yaz = console.log, runner = calistir, t = (k, p) => `Test kaldı (${p.testler}); birleştirme geri alındı: ${p.onceki}`, ...ek }) {
  const kok = depoYolu(depo);
  let r = dogrula({ depo, runner, yaz, t, ...ek });
  const kalan = x => x.sonuc.filter(s => s.fail).map(s => s.label);
  if (!r.saglam && kalan(r).join() === 'duman') r = dogrula({ depo, runner, yaz, t, ...ek, sadece: ['duman'] });
  if (r.saglam) return { ...r, geriAlindi: false };
  const testler = kalan(r).join(', ');
  if (onceki) runner(['reset', '--hard', onceki], kok);
  return { ...r, geriAlindi: Boolean(onceki), kalanTestler: testler, mesaj: t('makine.havuz.geri_alindi', { testler, onceki: onceki ? onceki.slice(0, 12) : '-' }) };
}

module.exports = { gitYazar, sonucOku, dogrulaGeriAl, depoYolu, calismaDizini, kuralMetni, gorevMetni, gorevBasligiMi, gorevBaslikOnleri, kademeDogrula, macOcUyarisi, hazirlaDal, mevcutDalWorktree, durum, cakisanlar, birlestir, dogrula, evKisa, devirMetni, devirGuncelle, devirTarihi };
