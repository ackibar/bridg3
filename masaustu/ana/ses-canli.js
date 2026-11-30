// Canlı sesle yazma: arayüz kayıt sürerken kısa WAV parçaları (16 kHz mono) gönderir, burada yerel whisper.cpp yazıya döker.
// Yol: whisper-server (model bir kez yüklenir, ~0,65 sn/istek) varsa o; yoksa whisper-cli (~1 sn/istek, her seferinde
// model yükler). İkisi de yoksa canlı yok, arayüz bugünkü toplu yola (ses.js desifre) düşer.
// Silero VAD modeli (ggml-silero-*.bin) varsa açılır: whisper sessizlikte "Altyazı M.K." gibi uydurmaz.
// Sunucu ilk istekte açılır, BOS_SURE boyunca istek gelmezse kapanır (bellekte ~790 MB tutar).

const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { t } = require('./dil');
const { dilSec, IPUCU } = require('./ses');

const SINIR = 4 * 1024 * 1024; // ~2 dk 16 kHz WAV; arayüz parçaları 20 sn'yi geçmez
const BOS_SURE = 120000;
const BEKCI = '"$0" "$@" & c=$!; trap \'kill $c 2>/dev/null\' EXIT; trap \'exit 0\' TERM INT; '
  + 'while kill -0 $PPID 2>/dev/null && kill -0 $c 2>/dev/null; do sleep 1; done';
const MODEL_DIZINI = path.join(os.homedir(), '.cache', 'whisper-cpp');

// whisper'ın sessizlikte/gürültüde bilinen uydurmaları (altyazı imzaları, kapanış cümleleri); tek başına gelirse atılır.
const UYDURMA = [
  /^altyaz[ıi](\s|$)/i, /^([iİ]zlediğiniz|dinlediğiniz) için teşekkür(ler| ederim)\.?$/i, /^abone olmay[ıi] unutmay[ıi]n/i,
  /^thank(s| you) for watching/i, /^subtitles? by\b/i, /^\[?(müzik|music|sessizlik|silence|blank_audio)\]?\.?$/i, /^\.+$/, /^-+$/,
];
const uydurmaMi = metin => UYDURMA.some(d => d.test(String(metin || '').trim()));
const temizle = metin => {
  const m = String(metin || '').replace(/\[BLANK_AUDIO\]/gi, ' ').replace(/\s+/g, ' ').trim();
  return uydurmaMi(m) ? '' : m;
};

// Araçlar ve modeller; bulunamayan null. whisper-cli olmadan canlı yok.
function araclar({ model, cli, sunucu, vad } = {}) {
  const ilk = (...a) => a.find(y => y && fs.existsSync(y)) || null;
  const bin = ad => ilk(`/opt/homebrew/bin/${ad}`, `/usr/local/bin/${ad}`);
  model ||= path.join(MODEL_DIZINI, 'ggml-large-v3-turbo-q5_0.bin');
  if (!fs.existsSync(model)) return null;
  cli = cli === undefined ? bin('whisper-cli') : cli;
  sunucu = sunucu === undefined ? bin('whisper-server') : sunucu;
  if (vad === undefined) {
    let adlar = [];
    try { adlar = fs.readdirSync(MODEL_DIZINI).filter(a => /^ggml-silero.*\.bin$/.test(a)).sort(); } catch {}
    vad = adlar.length ? path.join(MODEL_DIZINI, adlar.at(-1)) : null;
  }
  return cli || sunucu ? { model, cli, sunucu, vad } : null;
}

const bosPort = () => new Promise((ok, red) => {
  const s = net.createServer().once('error', red);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); });
});

// a: araclar() sonucu. Döner: { durum, cevir(wav, dil, onceki), kapat }.
function sesCanli(a, { bosSure = BOS_SURE, acilisSiniri = 15000, fetch: getir = globalThis.fetch } = {}) {
  let sunucu = null, zamanlayici = null, sunucuBozuk = !a?.sunucu;

  async function sunucuAc() {
    if (sunucu) return sunucu.hazir;
    const port = await bosPort();
    const arg = ['-m', a.model, '--host', '127.0.0.1', '--port', String(port), '-nt'];
    if (a.vad) arg.push('--vad', '-vm', a.vad);
    // Sunucu uygulamayla birlikte ölsün: sh bekçisi Bridg3 (PPID) kapanınca ya da çökünce (app.exit, SIGKILL) onu da kapatır.
    const cocuk = process.platform === 'win32'
      ? spawn(a.sunucu, arg, { stdio: 'ignore', windowsHide: true })
      : spawn('/bin/sh', ['-c', BEKCI, a.sunucu, ...arg], { stdio: 'ignore' });
    const s = sunucu = { cocuk, adres: `http://127.0.0.1:${port}` };
    const bitti = () => { if (sunucu === s) sunucu = null; };
    cocuk.once('exit', bitti).once('error', bitti);
    s.hazir = (async () => {
      for (const son = Date.now() + acilisSiniri; Date.now() < son;) { // model yüklemesi ~0,4 sn; disk soğuksa daha uzun
        if (sunucu !== s) throw new Error(t('masaustu.hata.whisper_sunucu'));
        try { if ((await getir(s.adres + '/')).ok) return s; } catch {}
        await new Promise(r => setTimeout(r, 100));
      }
      throw new Error(t('masaustu.hata.whisper_sunucu'));
    })();
    s.hazir.catch(() => { kapat(); sunucuBozuk = true; });
    return s.hazir;
  }

  function kapat() {
    clearTimeout(zamanlayici);
    const s = sunucu;
    sunucu = null;
    try { s?.cocuk.kill(); } catch {}
  }

  async function sunucuyla(wav, dil, ipucu) {
    const s = await sunucuAc();
    const form = new FormData();
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'ses.wav');
    form.append('language', dil);
    form.append('prompt', ipucu);
    form.append('response_format', 'json');
    const y = await getir(s.adres + '/inference', { method: 'POST', body: form, signal: AbortSignal.timeout(60000) });
    if (!y.ok) throw new Error(`whisper-server HTTP ${y.status}`);
    return (await y.json())?.text || '';
  }

  async function cliyle(wav, dil, ipucu) {
    const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-canli-'));
    try {
      const dosya = path.join(dizin, 'ses.wav');
      fs.writeFileSync(dosya, wav);
      const arg = ['-m', a.model, '-l', dil, '-nt', '-np', '--prompt', ipucu, '-f', dosya];
      if (a.vad) arg.push('--vad', '-vm', a.vad);
      return await new Promise((ok, red) => execFile(a.cli, arg, { timeout: 60000, maxBuffer: 4 * 1024 * 1024 }, (h, cikti) => (h ? red(h) : ok(cikti))));
    } finally { fs.rmSync(dizin, { recursive: true, force: true }); }
  }

  // wav: 16 kHz mono WAV baytları. Önceki metin ipucuna konmaz: kısa parçada whisper onu kopyalıyor.
  async function cevir(wav, dil) {
    const veri = Buffer.from(wav || []);
    if (veri.length < 44 || veri.toString('ascii', 0, 4) !== 'RIFF') throw new Error(t('masaustu.hata.ses_bekleniyor'));
    if (veri.length > SINIR) throw new Error(t('masaustu.hata.kayit_uzun'));
    const d = dilSec(dil), ipucu = IPUCU;
    clearTimeout(zamanlayici);
    let ham;
    try {
      if (sunucuBozuk) ham = await cliyle(veri, d, ipucu);
      else {
        try { ham = await sunucuyla(veri, d, ipucu); }
        catch (e) { if (!a.cli) throw e; sunucuBozuk = true; kapat(); ham = await cliyle(veri, d, ipucu); }
      }
    } finally { if (sunucu) zamanlayici = setTimeout(kapat, bosSure); }
    return { metin: temizle(ham) };
  }

  // isit: kayıt başlarken sunucuyu önceden aç (ilk ara sonuç ~0,4 sn erken gelir); kullanılmazsa BOS_SURE sonra kapanır.
  function durum(isit) {
    if (isit && a && !sunucuBozuk && !sunucu) sunucuAc().then(() => { clearTimeout(zamanlayici); zamanlayici = setTimeout(kapat, bosSure); }, () => {});
    return { canli: !!a, sunucu: !!sunucu, yol: !a ? null : sunucuBozuk ? 'cli' : 'sunucu', vad: !!a?.vad };
  }

  return { durum, cevir, kapat };
}

module.exports = { sesCanli, araclar, temizle, uydurmaMi };
