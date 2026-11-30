// Sohbet motoru: claude CLI'yi kalıcı bir oturumla sürer. Süreç bir kez açılır, mesajlar stdin'den
// stream-json olarak gider, yanıt stdout'tan stream-json olarak gelir; tur bitince süreç açık kalır.
// İzin istekleri --permission-prompt-tool stdio ile "control_request can_use_tool" olarak gelir,
// yanıtı "control_response" ile stdin'e yazılır (claude Agent SDK'nın kullandığı denetim protokolü).
// Model, efor ya da izin kipi değişince süreç kapanır ve aynı oturum --resume ile yeniden açılır.
// Elektron'a bağımlı değildir: test ve ileride telefon tarafı (servis) aynı modülü kullanabilir.

const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const { ekMetni } = require('./ekler');
const { sonucMetni } = require('./medya');
const altAjan = require('./alt-ajan');
const { t } = require('./dil');
const { telefonMesajiCoz, telefonOlaylariSuz } = require('../arayuz/bilesen/telefon-mesaj.js');

const MODELLER = ['opus', 'sonnet', 'haiku', 'fable'];
const EFORLAR = ['low', 'medium', 'high', 'xhigh', 'max'];
const KIPLER = ['auto', 'acceptEdits', 'default', 'plan'];
const OTURUM_KIMLIGI = /^[\w-]{1,64}$/;

// claude argümanları. Bayraklar "claude --help" (2.1.30x) ile doğrulandı. chrome: Claude in Chrome araçları (-p kipinde
// varsayılan gelmez; Ayarlar'dan kapatılabilir, kapalıysa bayrak hiç verilmez). --replay-user-messages: yazdığımız
// mesaj claude onu işlediği anda (tur arasında da) geri gelir; arayüz "Sırada" balonunu o noktaya taşır.
function argumanlar({ model, efor, kip, oturum, ekArg = [], chrome = true } = {}) {
  const a = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
    '--include-partial-messages', '--permission-prompt-tool', 'stdio', '--replay-user-messages'];
  if (chrome !== false) a.push('--chrome');
  a.push('--permission-mode', KIPLER.includes(kip) ? kip : 'auto');
  if (MODELLER.includes(model)) a.push('--model', model);
  if (EFORLAR.includes(efor)) a.push('--effort', efor);
  if (oturum) {
    if (!OTURUM_KIMLIGI.test(oturum)) throw new Error(t('masaustu.hata.oturum_gecersiz'));
    a.push('--resume', oturum);
  }
  return a.concat(ekArg);
}

// Araç çağrısının tek satırlık özeti: "Bash: npm test", "Read: C:\…\a.js".
function aracOzeti(ad, g = {}) {
  const ayrinti = g.command || g.file_path || g.path || g.pattern || g.url || g.query || g.description || g.prompt || g.questions?.[0]?.question || '';
  return `${ad}${ayrinti ? `: ${String(ayrinti).replace(/\s+/g, ' ').slice(0, 120)}` : ''}`;
}

// Kullanıcı metninden claude'un eklediği iç etiketleri atar (döküm okunurken).
const kullaniciMetni = m => String(m || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
// Kullanıcı metni olayı; durdurma notu ("[Request interrupted by user…]") bilgi satırı olur.
const benOlayi = m => (/^\[Request interrupted by user/.test(m) ? { tur: 'bilgi', metin: t('masaustu.sohbet.durduruldu') } : { tur: 'ben', metin: m });

function kullaniciBlokOlayi(ham, sadeceTelefon = false) {
  const tel = telefonMesajiCoz(ham);
  if (tel.telefon) {
    if (tel.bos) return null;
    return { tur: 'ben', metin: tel.metin, telefon: true, etiket: tel.etiket };
  }
  if (sadeceTelefon) return null;
  const m = kullaniciMetni(ham);
  if (!m || m.startsWith('<')) return null;
  return benOlayi(m);
}

// Tek bir stream-json (ya da ~/.claude/projects döküm) satırını arayüz olaylarına çevirir. Saf işlev.
// Döner: [{ tur, ... }]. tur: basladi, parca, dusunuyor, metin, arac, arac-sonuc, ben, ben-islendi, bilgi, izin, izin-iptal, bitti, limit;
// alt ajan: alt-arac, alt-metin, alt-arac-sonuc, alt-bitti (ana/alt-ajan.js). ust: alt ajan dökümünden okurken ana kartın kimliği.
function cevir(o, { ust: dokumUst = null } = {}) {
  if (!o || typeof o !== 'object') return [];
  const ust = dokumUst || o.parent_tool_use_id || null;
  const c = [];
  switch (o.type) {
    case 'system':
      if (o.subtype === 'init') c.push({ tur: 'basladi', oturum: o.session_id, model: o.model || null, cwd: o.cwd || null });
      else if (o.subtype === 'hook_response' && (o.decision === 'block' || o.hook_decision === 'block')) c.push({ tur: 'kanca-blok', neden: String(o.reason || o.block_reason || ''), kanca: String(o.hook_name || o.hookName || '') });
      else if (o.subtype === 'task_notification' && o.tool_use_id) c.push({ tur: 'alt-bitti', id: o.tool_use_id, durum: o.status === 'completed' ? 'bitti' : 'hata', ozet: String(o.summary || '').slice(0, 400) });
      else if (o.subtype === 'local_command_stdout') c.push({ tur: 'komut-cikti', metin: String(o.content || '').trim().slice(0, 1200) });
      else if (o.subtype === 'compact_boundary') c.push({ tur: 'kompakt-bitti' });
      break;
    case 'stream_event': {
      if (ust) break; // alt ajanın akan metni ana akışa karışmaz (adımlar tam satırdan gelir)
      const e = o.event || {};
      if (e.type === 'content_block_start' && e.content_block?.type === 'thinking') c.push({ tur: 'dusunuyor' });
      if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta' && e.delta.text) c.push({ tur: 'parca', metin: e.delta.text });
      if (e.type === 'content_block_delta' && e.delta?.type === 'thinking_delta') c.push({ tur: 'dusunuyor' });
      break;
    }
    case 'assistant': {
      if (ust) { c.push(...altAjan.altSatir(o, ust, aracOzeti)); break; } // alt ajanın içi ana akışa girmez, kartına gider
      if (o.isSidechain) break;
      for (const p of o.message?.content || []) {
        if (p.type === 'text' && p.text?.trim()) c.push({ tur: 'metin', metin: p.text });
        else if (p.type === 'thinking') c.push({ tur: 'dusunuyor' });
        else if (p.type === 'tool_use') c.push({ tur: 'arac', id: p.id, ad: p.name, ozet: aracOzeti(p.name, p.input), ...(altAjan.altAracMi(p.name) ? { alt: altAjan.altKunye(p.input) } : {}), ...(altAjan.isciKunye(p.name, p.input) ? { isci: altAjan.isciKunye(p.name, p.input) } : {}) });
      }
      break;
    }
    case 'user': {
      if (ust) { c.push(...altAjan.altSatir(o, ust, aracOzeti)); break; }
      if (o.isSidechain) break;
      // Bizim yazdığımız mesajın yankısı: arayüz onu zaten çizdi, yalnız işlendiği yer bildirilir.
      if (o.isReplay) { c.push({ tur: 'ben-islendi' }); break; }
      const sadeceTelefon = !!o.isMeta;
      const icerik = o.message?.content;
      if (typeof icerik === 'string') {
        const bildirim = altAjan.bildirimCoz(icerik);
        if (bildirim) { c.push(bildirim); break; }
        const olay = kullaniciBlokOlayi(icerik, sadeceTelefon);
        if (olay) c.push(olay);
        break;
      }
      for (const p of icerik || []) {
        // metin: sonuçta geçen medya yolları için (ana/medya.js); ana süreç arayüze göndermeden atar.
        if (p.type === 'tool_result' && !sadeceTelefon) { const m = sonucMetni(p.content); const alt = altAjan.altSonucu(o.tool_use_result ?? o.toolUseResult); c.push({ tur: 'arac-sonuc', id: p.tool_use_id, hata: !!p.is_error, ...(m ? { metin: m } : {}), ...(alt ? { alt } : {}) }); }
        else if (p.type === 'text') { const olay = kullaniciBlokOlayi(p.text, sadeceTelefon); if (olay) c.push(olay); }
      }
      break;
    }
    case 'attachment': {
      const ham = o.rendered?.[0]?.content || '';
      const be = o.attachment?.blockingError || o.attachment?.hookSpecificOutput;
      // Telefondan gelen mesaj da kanca engeli olarak gelir; engel kartı değil telefon balonu (feedback kopyasıyla tekilleşir).
      const telefonMu = telefonMesajiCoz(ham || String(be?.blockingError || '')).telefon;
      if (!telefonMu && (o.attachment?.type === 'hook_blocking_error' || be?.decision === 'block')) {
        c.push({ tur: 'kanca-blok', neden: String(be?.blockingError || be?.reason || o.rendered?.[0]?.content || ''), kanca: String(be?.hookName || be?.hook_name || '') });
        break;
      }
      const olay = kullaniciBlokOlayi(ham, true);
      if (olay) c.push(olay);
      break;
    }
    case 'control_request':
      if (o.request?.subtype === 'can_use_tool') {
        const r = o.request;
        c.push({ tur: 'izin', id: o.request_id, arac: r.tool_name, ozet: aracOzeti(r.display_name || r.tool_name, r.input), aciklama: r.description || '', girdi: r.input || {},
          // Claude'un seçenekli sorusu: arayüz izin kartı yerine soru kartı çizer, cevap soruSatiri ile döner.
          ...(r.tool_name === 'AskUserQuestion' && Array.isArray(r.input?.questions) ? { sorular: r.input.questions } : {}) });
      }
      break;
    case 'control_cancel_request':
      c.push({ tur: 'izin-iptal', id: o.request_id });
      break;
    case 'result':
      c.push({ tur: 'bitti', hata: !!o.is_error, sonuc: typeof o.result === 'string' ? o.result : '', maliyet: o.total_cost_usd ?? null, sure: o.duration_ms ?? null, oturum: o.session_id || null });
      break;
    case 'rate_limit_event':
      c.push({ tur: 'limit', bilgi: o.rate_limit_info || {} });
      break;
  }
  // Döküm ve stream-json metadata'sı mesaj olayına aktarılır.
  for (const e of c) if (e.tur === 'ben' || e.tur === 'metin') {
    if (o.uuid) e.uuid = o.uuid;
    if (o.timestamp) e.timestamp = o.timestamp;
  }
  return telefonOlaylariSuz(c);
}

// Parça parça gelen stdout'u satırlara böler; yarım satır sonraki parçayı bekler.
function satirBolucu(isle) {
  let kalan = '';
  return parca => {
    const s = (kalan + parca).split('\n');
    kalan = s.pop();
    for (const satir of s) {
      if (!satir.trim()) continue;
      let o;
      try { o = JSON.parse(satir); } catch { continue; }
      isle(o);
    }
  };
}

// Kullanıcı mesajı (stream-json girişi). Ekler yol olarak metnin sonuna yazılır.
function kullaniciSatiri(metin, ekler = []) {
  const icerik = String(metin || '').trim() + ekMetni(ekler.map(e => (typeof e === 'string' ? e : e.yol)));
  return JSON.stringify({ type: 'user', message: { role: 'user', content: icerik.trim() } }) + '\n';
}

// İzin yanıtı. karar: 'izin' | 'red'.
function izinSatiri(istekId, karar, girdi) {
  const yanit = karar === 'izin' ? { behavior: 'allow', updatedInput: girdi || {} } : { behavior: 'deny', message: t('masaustu.sohbet.kullanici_reddetti') };
  return JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: istekId, response: yanit } }) + '\n';
}

// Soru cevabı (AskUserQuestion): izin verilir ve girdiye answers eklenir: { "<soru metni>": "<etiket>" }; çoklu seçim
// ve "Diğer" metni ", " ile birleşir (claude 2.1.296 stream-json ile doğrulandı; telefondaki soru kartıyla aynı biçim).
function soruSatiri(istekId, girdi, cevaplar) {
  return JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: istekId, response: { behavior: 'allow', updatedInput: { ...(girdi || {}), answers: cevaplar } } } }) + '\n';
}
// Yalnız sorulan soruların cevapları geçer; boş cevap atılır. Hiç cevap yoksa null.
function cevaplariTemizle(sorular, cevaplar) {
  const metinler = new Set((Array.isArray(sorular) ? sorular : []).map(q => q?.question).filter(x => typeof x === 'string'));
  const c = {};
  for (const [k, v] of Object.entries(cevaplar && typeof cevaplar === 'object' ? cevaplar : {})) {
    const d = (Array.isArray(v) ? v.join(', ') : String(v ?? '')).trim().slice(0, 4000);
    if (metinler.has(k) && d) c[k] = d;
  }
  return Object.keys(c).length ? c : null;
}

let sayac = 0;
const durdurSatiri = () => JSON.stringify({ type: 'control_request', request_id: `durdur-${Date.now()}-${++sayac}`, request: { subtype: 'interrupt' } }) + '\n';

const TUR_OLAYI = new Set(['parca', 'dusunuyor', 'metin', 'arac', 'izin']);

class Oturum extends EventEmitter {
  // o: { claude (yol), cwd, model, efor, kip, oturum (sürdürülecek kimlik), ortam, ekArg, chrome, spawnFn }
  constructor(o = {}) {
    super();
    this.claude = o.claude || 'claude';
    this.cwd = o.cwd || process.cwd();
    this.model = o.model || null;
    this.efor = o.efor || null;
    this.kip = o.kip || 'auto';
    this.kimlik = o.oturum || null;
    this.ortam = o.ortam || process.env;
    this.ekArg = o.ekArg || [];
    this.chrome = o.chrome !== false;
    this.spawnFn = o.spawnFn || spawn;
    this.surec = null;
    this.mesgul = false;
    this.izinler = new Map(); // istek kimliği → girdi (izin verilince aynen geri yollanır)
    this.hata = '';
    this.sonTelefonMesaji = null;
  }

  get acik() { return !!this.surec; }

  baslat() {
    if (this.surec) return;
    const arg = argumanlar({ model: this.model, efor: this.efor, kip: this.kip, oturum: this.kimlik, ekArg: this.ekArg, chrome: this.chrome });
    // windowsHide: claude bir konsol uygulamasıdır, arka planda pencere açmasın.
    const s = this.spawnFn(this.claude, arg, { cwd: this.cwd, env: this.ortam, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    this.surec = s;
    this.hata = '';
    s.stdout.setEncoding?.('utf8');
    s.stdout.on('data', satirBolucu(o => this.satirIsle(o)));
    s.stderr?.on('data', p => { this.hata = (this.hata + p).slice(-4000); });
    s.stdin.on('error', () => {});
    s.on('error', e => { this.hata = e.message; });
    s.on('close', kod => {
      if (this.surec !== s) return;
      this.surec = null;
      const yarida = this.mesgul;
      this.mesgul = false;
      for (const id of this.izinler.keys()) this.emit('olay', { tur: 'izin-iptal', id });
      this.izinler.clear();
      this.emit('olay', { tur: 'kapandi', kod, hata: kod && !this.kapatiliyor ? this.hata.trim().slice(-1500) : '', yarida });
      this.kapatiliyor = false;
    });
  }

  satirIsle(o) {
    for (const e of cevir(o)) {
      if (e.tur === 'ben' && e.telefon) {
        if (this.sonTelefonMesaji === e.metin) continue;
        this.sonTelefonMesaji = e.metin;
      } else if (e.tur === 'ben' || e.tur === 'metin' || e.tur === 'parca' || e.tur === 'bitti' || e.tur === 'kapandi') {
        this.sonTelefonMesaji = null;
      }
      if (e.tur === 'basladi' && e.oturum) this.kimlik = e.oturum;
      if (e.tur === 'izin') this.izinler.set(e.id, e.girdi);
      if (e.tur === 'izin-iptal') this.izinler.delete(e.id);
      if (e.tur === 'bitti') { this.mesgul = false; if (e.oturum) this.kimlik = e.oturum; }
      // Çalışırken gönderilen mesaj claude'da sıraya girer; tur bitince yeni tur başlar ve yeniden meşgul olur.
      else if (!this.mesgul && TUR_OLAYI.has(e.tur)) this.mesgul = true;
      this.emit('olay', e);
    }
  }

  yaz(satir) { if (!this.surec) this.baslat(); this.surec.stdin.write(satir); }

  // Meşgulken de yazar: claude CLI stream-json girişindeki mesajı sıraya alır.
  gonder(metin, ekler = []) {
    if (!String(metin || '').trim() && !ekler.length) throw new Error(t('masaustu.hata.bos_mesaj'));
    this.mesgul = true;
    this.sonTelefonMesaji = null;
    this.yaz(kullaniciSatiri(metin, ekler));
  }

  izinYanit(id, karar) {
    if (!this.izinler.has(id) || !this.surec) return false;
    const girdi = this.izinler.get(id);
    this.izinler.delete(id);
    this.surec.stdin.write(izinSatiri(id, karar, girdi));
    return true;
  }

  // Soru isteğinin cevabı. cevaplar: { "<soru metni>": "<cevap>" }.
  soruYanit(id, cevaplar) {
    if (!this.izinler.has(id) || !this.surec) return false;
    const girdi = this.izinler.get(id);
    const c = cevaplariTemizle(girdi?.questions, cevaplar);
    if (!c) throw new Error(t('masaustu.soru.cevap_yok'));
    this.izinler.delete(id);
    this.surec.stdin.write(soruSatiri(id, girdi, c));
    return true;
  }
  // Bekleyen soru isteğinin soruları (pencere yenilenince soru kartı yeniden çizilir); soru değilse null.
  sorular(id) { const q = this.izinler.get(id)?.questions; return Array.isArray(q) ? q : null; }

  durdur() { if (this.surec && this.mesgul) this.surec.stdin.write(durdurSatiri()); }

  kapat() {
    if (!this.surec) return;
    this.kapatiliyor = true;
    const s = this.surec;
    try { s.stdin.end(); } catch {}
    setTimeout(() => { if (s.exitCode === null && s.signalCode === null) try { s.kill(); } catch {} }, 3000).unref?.();
  }

  // Model / efor / kip değişikliği: süreç kapanır, sonraki mesajda aynı oturum --resume ile açılır.
  degistir({ model, efor, kip } = {}) {
    let degisti = false;
    if (model !== undefined && model !== this.model) { this.model = model; degisti = true; }
    if (efor !== undefined && efor !== this.efor) { this.efor = efor; degisti = true; }
    if (kip !== undefined && kip !== this.kip) { this.kip = kip; degisti = true; }
    if (degisti && this.surec && !this.mesgul) this.kapat();
    return degisti;
  }
}

// Aynı claude oturumu için açık süreç: [anahtar, { o: Oturum }] çiftlerinden kimliği eşleşenin anahtarı (yoksa null).
// Pencere yenilenince arayüz eski anahtarı kaybetse de aynı oturum ikinci kez açılmaz.
function acikOturum(sohbetler, kimlik) {
  if (!kimlik) return null;
  for (const [anahtar, s] of sohbetler) if (s.o.kimlik === kimlik) return anahtar;
  return null;
}

module.exports = { Oturum, acikOturum, argumanlar, cevir, aracOzeti, satirBolucu, kullaniciSatiri, izinSatiri, soruSatiri, cevaplariTemizle, MODELLER, EFORLAR, KIPLER };
