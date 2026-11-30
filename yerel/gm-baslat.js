'use strict';
// Gemini CLI işçisi (yuva ayarı tur 'gemini', yuva eki GM): resmi `gemini` CLI'ını başsız çalıştırır:
// `gemini -p '' --output-format json --approval-mode yolo [--model <ad>]`, istem stdin'den.
// Kullanıcının kendi Gemini CLI girişi (OAuth, ~/.gemini) kullanılır: HOME değiştirilmez, ~/.gemini'ye yazılmaz;
// GEMINI_API_KEY / GOOGLE_API_KEY ortamdan silinir ki ücretli API anahtarı değil abonelik girişi çalışsın.
// Maliyet ya da harcama kaydı yoktur (ücretli Gemini API işçisi ayrıdır: ga-baslat.js). Kota okunamaz: kotaBilgisi() null.
// Windows: npm'in gemini.cmd sarmalayıcısı kabuksuz başlatılamaz. Yanındaki paket betiği varsa doğrudan node ile,
// yoksa cmd.exe /d /s /c ile (sabit argümanlar kaçışlı; istem kabuğa hiç girmez, stdin'den gider) çalıştırılır.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const agac = require('./surec-agaci');
const sohbetDevam = require('./sohbet-devam');

const AZAMI_ESZAMANLI = 4;
const SURE_DK = 120;
const MODEL_BICIM = /^gemini-[\w.-]{1,60}$/i;
const KIMLIK = /^[\w.:-]{1,128}$/;
const calisanlar = new Map(); // görev kimliği → { dizin, surec, durduruldu }

// Görev metninin başına eklenen köprü kuralları (Codex işçisindeki gibi: başsız işçinin onay sorusu yok, sınır istemdedir).
const KURALLAR = [
  'Bridg3 / Cihaz Köprüsü görevi. Kimse ekranı izlemiyor; işi kendi başına bitir. Kurallar (KESİN):',
  '- Deploy yok (yayın, mağaza yüklemesi vb. yapma).',
  '- Canlı veritabanına dokunma.',
  '- Kanca dosyalarına dokunma: yerel/kanca.js, yerel/rapor-kanca.js ve CLI hook ayarları.',
  '- Commit yalnız kendi dalına; main\'e merge, push --force ya da başka dala commit yok.',
  '- rm -rf kullanma; silinecekleri çöp kutusuna taşı. Sır ve token yazdırma.',
  '- Bitince yanıtında kısa rapor ver: yapılanlar, değişen dosyalar, açık kalanlar.',
].join('\n');

// gemini yolu: ayar.gm_yol, yoksa PATH'teki 'gemini' (Windows'ta PATHEXT uzantılarıyla). Bulunamazsa null.
function geminiYolu(ayar = {}, { ortam = process.env, platform = process.platform, varMi = fs.existsSync } = {}) {
  if (typeof ayar?.gm_yol === 'string' && ayar.gm_yol.trim()) return ayar.gm_yol.trim();
  const p = platform === 'win32' ? path.win32 : path.posix;
  const ayrac = platform === 'win32' ? ';' : ':';
  const uzantilar = platform === 'win32' ? String(ortam.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean) : [''];
  for (const d of String(ortam.PATH || ortam.Path || '').split(ayrac).filter(Boolean)) {
    for (const u of uzantilar) {
      const aday = p.join(d, `gemini${u.toLowerCase()}`);
      try { if (varMi(aday)) return aday; } catch {}
    }
  }
  return null;
}

// cmd.exe için argüman kaçışı (masaustu/ana/kurulum.js winArguman ile aynı kural).
const CMD_OZEL = /([()\][%!^"`<>&|;, *?])/g;
function winArguman(a) {
  const s = `"${String(a).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`.replace(CMD_OZEL, '^$1');
  return s.replace(CMD_OZEL, '^$1');
}

// Başlatılacak komut. Windows'ta .cmd/.bat: paket betiği (node_modules/@google/gemini-cli/dist/index.js) varsa node ile,
// yoksa cmd.exe /d /s /c. Döner: { komut, arglar, secenek }.
function komutHazirla(yol, arglar, { platform = process.platform, node = process.execPath, varMi = fs.existsSync, comspec = process.env.ComSpec || 'cmd.exe' } = {}) {
  if (platform !== 'win32' || !/\.(cmd|bat)$/i.test(String(yol))) return { komut: yol, arglar, secenek: {} };
  const js = path.win32.join(path.win32.dirname(yol), 'node_modules', '@google', 'gemini-cli', 'dist', 'index.js');
  try { if (node && varMi(js)) return { komut: node, arglar: [js, ...arglar], secenek: {} }; } catch {}
  const satir = [String(yol).replace(CMD_OZEL, '^$1'), ...arglar.map(winArguman)].join(' ');
  return { komut: comspec, arglar: ['/d', '/s', '/c', `"${satir}"`], secenek: { windowsVerbatimArguments: true } };
}

// Model: görevin modeli (tam Gemini adı), yoksa ayar.gm_model; ikisi de geçersizse null (CLI'ın varsayılanı).
// Takma adlar (opus/sonnet/haiku) Claude'a özgüdür, burada kullanılmaz.
const modelAdi = (ayar = {}, g = {}) => [g?.model, ayar?.gm_model].find(m => typeof m === 'string' && MODEL_BICIM.test(m)) || null;

function arglar(ayar = {}, g = {}, devamOturum = null) {
  const a = ['-p', '', '--output-format', 'json', '--approval-mode', 'yolo'];
  const m = modelAdi(ayar, g);
  if (m) a.push('--model', m);
  if (devamOturum && KIMLIK.test(String(devamOturum))) a.push('--resume', String(devamOturum));
  return a;
}

// Çocuk sürecin ortamı: normal HOME, abonelik girişi; API anahtarları silinir.
function ortamKur(taban, dizin, gorevId) {
  const o = { ...taban, KOPRU_DIZIN: dizin, KOPRU_GOREV: gorevId, NO_COLOR: '1' };
  for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'CLAUDE_CONFIG_DIR']) delete o[k];
  return require('../ortak/cli-ortam.cjs').tokenlariSil(o); // Kural E5
}

// --output-format json çıktısı: tek JSON nesnesi (öncesinde uyarı satırları olabilir).
function ciktiCoz(metin) {
  const s = String(metin || '').trim();
  if (!s) return null;
  try { return JSON.parse(s); } catch {}
  const i = s.indexOf('{'), j = s.lastIndexOf('}');
  if (i >= 0 && j > i) { try { return JSON.parse(s.slice(i, j + 1)); } catch {} }
  return null;
}

const kisalt = (s, n) => { const t = String(s || '').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// Gemini CLI'ın model çağırmadan okunabilen yerel kota bilgisi yok: kota "bilinmiyor".
const kotaBilgisi = () => null;

async function calistir({
  dizin, ayar = {}, g, istem, cwd, bildir, gunluk = () => {},
  spawnFn = spawn, tabanOrtam = process.env, platform = process.platform, varMi = fs.existsSync, node = process.execPath,
  oldurmeMs = agac.OLDURME_BEKLEME_MS, kapanisMs = agac.KAPANIS_BEKLEME_MS,
}) {
  if ([...calisanlar.values()].filter(c => c.dizin === dizin).length >= AZAMI_ESZAMANLI) {
    bildir('hata', { sonuc: `Gemini CLI işçisinde aynı anda en çok ${AZAMI_ESZAMANLI} görev çalışır; sonra yeniden gönder.` });
    return null;
  }
  const yol = geminiYolu(ayar, { ortam: tabanOrtam, platform, varMi });
  if (!yol) { bildir('hata', { sonuc: 'gemini bulunamadı (ayar.gm_yol ya da PATH). Kurulum: npm i -g @google/gemini-cli, sonra gemini ile giriş yap.' }); return null; }
  const devamOturum = sohbetDevam.oturumu(dizin, g, 'gemini');
  const k = komutHazirla(yol, arglar(ayar, g, devamOturum), { platform, node, varMi });
  const grup = agac.grupMu(spawnFn, spawn);
  const surec = agac.grupla(spawnFn(k.komut, k.arglar, {
    cwd: cwd || os.homedir(), env: ortamKur(tabanOrtam, dizin, g.id), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false,
    ...k.secenek, ...agac.grupSecenegi(grup, platform),
  }), grup);
  const kayit = { dizin, surec, durduruldu: false, oldurmeMs };
  calisanlar.set(g.id, kayit);
  gunluk(dizin, 'Gemini CLI başladı', g.id, modelAdi(ayar, g) || '-', 'pid', surec.pid || '-');
  bildir('calisiyor', {});

  surec.stdin?.on?.('error', () => {});
  surec.stdin?.end?.(`${KURALLAR}\n\n${String(istem ?? g.metin ?? '')}`);

  const dk = Math.min(120, Math.max(1, Number(ayar.gm_sure_dk) || SURE_DK));
  return new Promise(coz => {
    let stdout = '', stderr = '', bitti = false;
    const zaman = setTimeout(() => { kayit.zamanAsimi = true; agac.surecDurdur(surec, oldurmeMs); }, dk * 60000);
    zaman.unref?.();
    surec.stdout?.on('data', d => { stdout = (stdout + d).slice(-2000000); });
    surec.stderr?.on('data', d => { stderr = (stderr + d).slice(-8000); });
    let kapanisTemizle = () => {};
    const tamamla = (kod, err) => {
      if (bitti) return;
      bitti = true;
      clearTimeout(zaman);
      kapanisTemizle();
      calisanlar.delete(g.id);
      const cikti = ciktiCoz(stdout);
      if (cikti?.session_id) sohbetDevam.kaydet(dizin, g.id, 'gemini', cikti.session_id);
      gunluk(dizin, 'Gemini CLI bitti', g.id, 'kod', kod);
      if (kayit.durduruldu) { bildir('hata', { sonuc: 'Gemini CLI oturumu durduruldu.' }); return coz({ kod, durduruldu: true, cikti }); }
      if (kayit.zamanAsimi) { bildir('hata', { sonuc: `Gemini CLI ${dk} dakikada bitmedi, durduruldu.` }); return coz({ kod, zamanAsimi: true, cikti }); }
      if (err) { bildir('hata', { sonuc: err.message }); return coz({ kod: -1, hata: err.message, cikti }); }
      if (kod === 0 && !cikti?.error) {
        const yanit = String(cikti?.response ?? stdout ?? '').trim();
        bildir('bitti', { sonuc: kisalt(yanit, 4000) || 'Gemini CLI bitti (yanıt yok).' });
        return coz({ kod, cikti, yanit });
      }
      const hata = String(cikti?.error?.message || stderr || stdout || `gemini çıkış kodu ${kod}`).trim();
      bildir('hata', { sonuc: kisalt(hata, 2000) });
      return coz({ kod, hata, cikti });
    };
    surec.on('error', e => tamamla(-1, e));
    surec.on('close', kod => tamamla(kod, null));
    // Ana süreç çıktı ama borular torunda açık kaldıysa 'close' gelmez: kısa beklemeden sonra görev biter.
    kapanisTemizle = agac.kapanisBekle(surec, kod => tamamla(kod, null), kapanisMs);
  });
}

function durdur(dizin) {
  for (const c of calisanlar.values()) if (c.dizin === dizin) { c.durduruldu = true; agac.surecDurdur(c.surec, c.oldurmeMs); }
}

module.exports = {
  AZAMI_ESZAMANLI, KURALLAR, MODEL_BICIM, geminiYolu, komutHazirla, winArguman, modelAdi, arglar, ortamKur, ciktiCoz, kotaBilgisi,
  calistir, durdur, calisanlar, agaciOldur: agac.agaciOldur,
};
