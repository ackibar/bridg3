// Claude dışı hesapların canlı sohbeti (Codex, OpenCode, Gemini CLI): bu makinede kurulu CLI her
// mesajda bir kez çalışır, çıktısı motor.js Oturum'unun olaylarıyla (basladi, parca, metin, arac, arac-sonuc, bitti)
// arayüze akar; sonraki mesaj aynı CLI oturumunu sürdürür (codex exec resume <id>, opencode run -s <id>,
// gemini --resume <id>; yerel/sohbet-devam.js'teki bayraklar). Arayüz için motor.Oturum ile aynı yüzü taşır:
// gonder, durdur, kapat, degistir, izinYanit, soruYanit, sorular, mesgul, kimlik. Çalışırken gelen mesaj sıraya girer.
// Döngü bekçisi (yerel/arac-bekcisi.js) korunur: aynı araç aynı argümanla art arda eşikten fazla çağrılırsa süreç durur.
// Elektron'a bağımlı değildir; spawnFn ve yollar testte verilir (test/cli-oturum.test.js).

const { EventEmitter } = require('events');
const { t } = require('./dil');
const { spawn } = require('child_process');
const path = require('path');

const TURLER = ['codex', 'opencode', 'gemini'];
const KIMLIK = /^[\w.:-]{1,128}$/;

// İlk mesajın başına giden kısa kurallar (işçi kurallarının sohbet karşılığı; kullanıcı ekranda izliyor).
const KURALLAR = require('fs').readFileSync(path.join(__dirname, 'cli-oturum-istem.txt'), 'utf8').trim();

const kisalt = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// Gemini CLI model adı: yalnız "gemini-" ile başlayan geçerli ad (yerel/gm-baslat.js MODEL_BICIM); efor yok.
const GEMINI_MODEL = /^gemini-[\w.-]{1,60}$/i;
const geminiModelAdi = model => (typeof model === 'string' && GEMINI_MODEL.test(model) ? model : null);

// Komut ve argümanlar. o: { tur, yol, istem, model, efor, oturum, cwd, liste (modeller.json), ortakGit }
function komutArglari(o) {
  const gecerli = m => typeof m === 'string' && /^[\w.:/-]{1,100}$/.test(m);
  const oturum = KIMLIK.test(String(o.oturum || '')) ? o.oturum : null;
  if (o.tur === 'codex') {
    const a = ['exec', '--json', '-C', o.cwd, '-s', 'workspace-write', '--skip-git-repo-check', '--color', 'never'];
    if (o.ortakGit) a.push('--add-dir', o.ortakGit);
    if (gecerli(o.model) && /^(gpt|o\d|codex)/i.test(o.model)) a.push('-m', o.model);
    if ((o.liste?.codex?.eforlar || []).includes(o.efor)) a.push('-c', `model_reasoning_effort=${o.efor}`);
    if (oturum) a.push('resume', oturum);
    a.push('-');
    return { arglar: a, stdin: o.istem };
  }
  if (o.tur === 'opencode') {
    const a = ['run', '--format', 'json'];
    if (gecerli(o.model)) a.push('-m', o.model);
    if (oturum) a.push('-s', oturum);
    a.push(o.istem);
    return { arglar: a, stdin: null };
  }
  // gemini: Gemini CLI başsız kip (yolo; istem stdin'den, -p '' ile birleşir; akış satır satır stream-json).
  const a = ['-p', '', '--output-format', 'stream-json', '--approval-mode', 'yolo'];
  const m = geminiModelAdi(o.model);
  if (m) a.push('--model', m);
  if (oturum) a.push('--resume', oturum);
  return { arglar: a, stdin: o.istem };
}

class CliOturum extends EventEmitter {
  // o: { tur, cwd, model, efor, kip, oturum, ortam, depo (repo kökü), yol (CLI yolu), spawnFn, liste }
  constructor(o = {}) {
    super();
    if (!TURLER.includes(o.tur)) throw new Error(t('masaustu.hata.cli_saglayici', { tur: o.tur }));
    this.tur = o.tur;
    this.cwd = o.cwd || process.cwd();
    this.model = o.model || null;
    this.efor = o.efor || null;
    this.kip = o.kip || 'auto';
    this.kimlik = o.oturum || null;
    this.ortam = { ...(o.ortam || process.env), NO_COLOR: '1' };
    delete this.ortam.CLAUDE_CONFIG_DIR;
    require(path.join(__dirname, '..', '..', 'ortak', 'cli-ortam.cjs')).tokenlariSil(this.ortam); // Kural E5
    this.depo = o.depo || path.join(__dirname, '..', '..');
    this.yolVerilen = o.yol || null;
    this.spawnFn = o.spawnFn || spawn;
    this.liste = o.liste || require(path.join(this.depo, 'ortak', 'modeller.json'));
    this.surec = null;
    this.mesgul = false;
    this.sira = [];
    this.izinler = new Map(); // CLI'lar izin sormaz; arayüz yüzü için boş
    this.ilk = !this.kimlik;
  }

  get acik() { return !!this.surec; }

  yerel(ad) { return require(path.join(this.depo, 'yerel', ad)); }

  yol() {
    if (this.yolVerilen) return this.yolVerilen;
    if (this.tur === 'codex') return this.yerel('codex-ayar.js').codexBul({});
    if (this.tur === 'opencode') return this.yerel('opencode-arka.js').komutYolu({});
    return this.yerel('gm-baslat.js').geminiYolu({});
  }

  gonder(metin, ekler = []) {
    const m = String(metin || '').trim();
    if (!m && !ekler.length) throw new Error(t('masaustu.hata.bos_mesaj'));
    const ekMetni = ekler.length ? `\n\nEkli dosyalar:\n${ekler.map(e => `- ${e.yol || e}`).join('\n')}` : '';
    const tam = `${m}${ekMetni}`;
    if (this.surec) { this.sira.push(tam); return; } // arayüz "Sırada" balonunu kendisi çizer
    this.calistir(tam);
  }

  calistir(metin) {
    const yol = this.yol();
    this.mesgul = true;
    if (!yol) {
      this.mesgul = false;
      this.emit('olay', { tur: 'bitti', hata: true, sonuc: t('masaustu.hata.cli_yok', { tur: this.tur }), oturum: this.kimlik });
      return;
    }
    const istem = this.ilk ? `${KURALLAR}\n\n${metin}` : metin;
    let ortakGit = null;
    if (this.tur === 'codex') try { ortakGit = this.yerel('codex.js').ortakGitDizini(this.cwd); } catch {}
    const { arglar, stdin } = komutArglari({ tur: this.tur, yol, istem, model: this.model, efor: this.efor, oturum: this.kimlik, cwd: this.cwd, liste: this.liste, ortakGit });
    const ortam = { ...this.ortam };
    if (this.tur === 'opencode') {
      try { ortam.OPENCODE_CONFIG_CONTENT = JSON.stringify(this.yerel('opencode-arka.js').izinYapilandirmasi()); } catch {}
    }
    let komut = yol, son = arglar, ek = {};
    if (this.tur === 'gemini') {
      // API anahtarı ortamdan çıkar: Gemini CLI kendi girişini (OAuth) kullanır, ücretli anahtara düşmez.
      delete ortam.GEMINI_API_KEY; delete ortam.GOOGLE_API_KEY;
      try { const h = this.yerel('gm-baslat.js').komutHazirla(yol, arglar); komut = h.komut; son = h.arglar; ek = h.secenek || {}; } catch {}
    }
    const s = this.spawnFn(komut, son, { cwd: this.cwd, env: ortam, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...ek });
    this.surec = s;
    const bekciMod = this.yerel('arac-bekcisi.js');
    const tur = { bekci: new bekciMod.DonguBekcisi(), metin: '', son: '', hata: '', stderr: '', basarisiz: false, dongu: null, araclar: new Set(), adimlar: new Map() };
    this.tur_ = tur;
    s.stdin?.on?.('error', () => {});
    if (stdin != null) s.stdin?.end?.(stdin); else s.stdin?.end?.();
    let tampon = '';
    s.stdout.setEncoding?.('utf8');
    s.stdout.on('data', p => {
      tampon += p;
      let i;
      while ((i = tampon.indexOf('\n')) >= 0) {
        const satir = tampon.slice(0, i); tampon = tampon.slice(i + 1);
        let o; try { o = JSON.parse(satir); } catch { continue; }
        for (const e of this.cevir(o, tur)) this.emit('olay', e);
        if (tur.dongu && !tur.durduruldu) { tur.durduruldu = true; try { s.kill('SIGTERM'); } catch {} }
      }
    });
    s.stderr?.on('data', p => { tur.stderr = (tur.stderr + p).slice(-4000); });
    s.on('error', e => { tur.hata = e.message; });
    s.on('close', kod => {
      if (this.surec !== s) return;
      this.surec = null;
      if (tampon.trim()) { try { for (const e of this.cevir(JSON.parse(tampon), tur)) this.emit('olay', e); } catch {} }
      if (tur.metin) { this.emit('olay', { tur: 'metin', metin: tur.metin }); tur.metin = ''; }
      for (const id of tur.araclar) this.emit('olay', { tur: 'arac-sonuc', id, hata: !!(tur.dongu || tur.iptal) });
      const hata = tur.iptal ? '' : tur.dongu || (kod !== 0 || tur.basarisiz ? kisalt(tur.hata || tur.stderr || t('masaustu.hata.cli_cikis', { tur: this.tur, kod }), 1500) : '');
      if (!hata && !tur.iptal) this.ilk = false;
      this.mesgul = false;
      this.emit('olay', { tur: 'bitti', hata: !!hata, sonuc: hata, oturum: this.kimlik });
      if (this.sira.length && !this.kapaliMi) { this.emit('olay', { tur: 'ben-islendi' }); this.calistir(this.sira.shift()); }
    });
  }

  basladi(id) {
    if (!id || !KIMLIK.test(String(id)) || id === this.kimlik) return [];
    this.kimlik = String(id);
    return [{ tur: 'basladi', oturum: this.kimlik, model: this.model }];
  }

  // Bir JSON satırı → arayüz olayları.
  cevir(o, tur) {
    const c = [];
    if (!o || typeof o !== 'object') return c;
    const arac = (id, ad, ozet, arg) => {
      if (tur.araclar.has(id)) return;
      tur.araclar.add(id);
      if (tur.metin) { c.push({ tur: 'metin', metin: tur.metin }); tur.metin = ''; }
      c.push({ tur: 'arac', id, ad, ozet: kisalt(ozet || ad, 160) });
      const d = tur.bekci.kaydet(ad, arg);
      if (d.dongu && !tur.dongu) { tur.dongu = this.yerel('arac-bekcisi.js').DONGU_MESAJI(d.arac, d.sayi); c.push({ tur: 'bilgi', metin: tur.dongu }); }
    };
    const aracBitti = (id, hata) => { if (tur.araclar.delete(id)) c.push({ tur: 'arac-sonuc', id, hata: !!hata }); };
    if (this.tur === 'codex') {
      const codex = this.yerel('codex.js');
      if (o.type === 'thread.started') c.push(...this.basladi(o.thread_id));
      const i = o.item;
      if (o.type === 'item.started' && i) {
        const a = codex.aracCagrisi(o);
        if (a) arac(String(i.id || `cx-${tur.araclar.size}`), a.ad, codex.ilerlemeMetni(o), a.arg);
      } else if (o.type === 'item.completed' && i) {
        if (i.type === 'agent_message' && i.text) c.push({ tur: 'metin', metin: String(i.text) });
        else aracBitti(String(i.id), i.status === 'failed' || (i.exit_code != null && i.exit_code !== 0));
      } else if (o.type === 'turn.failed') { tur.basarisiz = true; tur.hata = codex.hataMetni(o.error?.message); }
      else if (o.type === 'error' && !tur.hata) tur.hata = codex.hataMetni(o.message);
      return c;
    }
    if (this.tur === 'opencode') {
      c.push(...this.basladi(o.sessionID || o.part?.sessionID));
      const p = o.part || {};
      if (o.type === 'error' || o.error) {
        tur.basarisiz = true;
        tur.hata = String(o.error?.data?.message || o.error?.message || o.message || (typeof o.error === 'string' ? o.error : JSON.stringify(o.error)));
      } else if (o.type === 'text' && p.text?.trim()) c.push({ tur: 'metin', metin: p.text });
      else if ((o.type === 'tool_use' || p.type === 'tool') && p.tool) {
        const id = String(p.callID || p.id);
        arac(id, p.tool, `${p.tool}${p.state?.title ? `: ${p.state.title}` : ''}`, p.state?.input ?? null);
        if (['completed', 'error'].includes(p.state?.status)) aracBitti(id, p.state.status === 'error');
      }
      return c;
    }
    // Gemini CLI stream-json: init, message (delta), tool_use, tool_result, error, result
    if (o.type === 'init') c.push(...this.basladi(o.session_id));
    else if (o.type === 'message' && o.role === 'assistant' && typeof o.content === 'string') {
      if (o.delta) { tur.akti = true; tur.metin += o.content; c.push({ tur: 'parca', metin: o.content }); }
      else if (o.content.trim()) { if (tur.metin) tur.metin = ''; c.push({ tur: 'metin', metin: o.content.trim() }); }
    } else if (o.type === 'tool_use' && o.tool_name) {
      const id = String(o.tool_id || `gm-${tur.araclar.size}`);
      const p = o.parameters || {};
      const hedef = p.command || p.url || p.path || p.file_path || p.absolute_path || p.dir_path || '';
      arac(id, o.tool_name, `${o.tool_name}${hedef ? `: ${hedef}` : ''}`, p);
    } else if (o.type === 'tool_result' && o.tool_id) aracBitti(String(o.tool_id), o.status !== 'success');
    else if (o.type === 'error' && o.severity !== 'warning' && !tur.hata) tur.hata = String(o.message || '');
    else if (o.type === 'result') {
      if (o.status && o.status !== 'success') { tur.basarisiz = true; tur.hata = String(o.error?.message || o.error || o.status); }
      else if (tur.metin.trim()) { c.push({ tur: 'metin', metin: tur.metin.trim() }); tur.metin = ''; }
    }
    return c;
  }

  // Durdurma: süren tur kesilir, sıradakiler atılır.
  durdur() {
    this.sira = [];
    if (!this.surec) return;
    if (this.tur_) this.tur_.iptal = true;
    const s = this.surec;
    try { s.kill('SIGTERM'); } catch {}
    setTimeout(() => { if (s.exitCode === null && s.signalCode === null) try { s.kill('SIGKILL'); } catch {} }, 5000).unref?.();
  }

  kapat() { this.kapaliMi = true; this.durdur(); }

  degistir({ model, efor, kip } = {}) {
    let degisti = false;
    if (model !== undefined && model !== this.model) { this.model = model; degisti = true; }
    if (efor !== undefined && efor !== this.efor) { this.efor = efor; degisti = true; }
    if (kip !== undefined && kip !== this.kip) { this.kip = kip; degisti = true; }
    return degisti;
  }

  izinYanit() { return false; }
  soruYanit() { return false; }
  sorular() { return null; }
}

module.exports = { CliOturum, komutArglari, geminiModelAdi, TURLER, KURALLAR };
