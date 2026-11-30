#!/usr/bin/env node
// Claude Code hook betiği: her oturumun olaylarını köprü sunucusuna bildirir.
// "Dışarıdayım" açıkken izin isteklerini telefona sorar ve tur bitince telefondan
// gelecek mesajı bekleyip oturuma verir. Kapalıyken hiçbir şeyi bekletmez. Tur sürerken gelen telefon
// mesajı bir sonraki araç adımında (PostToolUse, additionalContext) verilir: async kanca bekleyen mesajı
// işaretler, senkron kanca (--ara) yalnız işaret varken çalışıp mesajı alır.
// Hangi köprü kimliğinin kullanılacağını KOPRU_DIZIN belirler (bkz. kopru.js kur).

const fs = require('fs');
process.umask(0o077); // köprünün yazdığı her dosya (log, istem, ekler) yalnız kullanıcıya açık
const os = require('os');
const path = require('path');
const { ayarOku, erisimBasliklari, AYAR_DIZINI } = require('../mcp/istemci');
const { ekleriIndir, ekMetni } = require('./ekler');

const IZIN_SURE = Number(process.env.KOPRU_IZIN_SURE || 1800) * 1000;
const BEKLE_SURE = Number(process.env.KOPRU_BEKLE_SURE || 1800) * 1000;
const UZAKTA_DOSYASI = path.join(AYAR_DIZINI, 'uzakta.json');
const uyu = ms => new Promise(r => setTimeout(r, ms));
const { maskele, gizliDosyaMi } = require('./maske');
const imza = require('./imza');
const { macBildir } = require('./denetim');
const oturumSahibi = require('./oturum-sahibi');
const yerelKullanici = require('./yerel-kullanici');
// Oturumun sahibi (bu makinedeki kayıt, yoksa yerel kullanıcı): telefonun mesajı ve izin kararı yalnız ondan ya da yöneticiden.
const sahipIzinli = (oturum, kullanici) => oturumSahibi.izinli(kullanici, oturumSahibi.sahibi(AYAR_DIZINI, oturum, yerelKullanici.makineYereli(AYAR_DIZINI)));
const kisalt = (s, n) => (s == null ? '' : String(s).length > n ? String(s).slice(0, n) + '…' : String(s));

const ayar = ayarOku();
const taban = (ayar.sunucu || '').replace(/\/+$/, '');

async function cagir(yontem, yol, govde, ms = 5000) {
  const y = await fetch(taban + yol, {
    method: yontem,
    headers: { authorization: `Bearer ${ayar.anahtar}`, ...erisimBasliklari(ayar), ...(govde ? { 'content-type': 'application/json' } : {}) },
    body: govde ? JSON.stringify(maskele(govde)) : undefined,
    signal: AbortSignal.timeout(ms),
  });
  const veri = await y.json().catch(() => ({}));
  if (!y.ok) throw Object.assign(new Error(veri.hata || `HTTP ${y.status}`), { kod: y.status });
  return veri;
}

// Arka plan servisi uzakta.json'u birkaç saniyede bir yazar. Dosya bayatsa (servis
// çalışmıyorsa) "burada" sayılır: kimse yokken bile oturumlar kilitlenmez.
function acilMi() {
  if (fs.existsSync(path.join(path.dirname(UZAKTA_DOSYASI), 'acil.kilit'))) return true;
  try { return !!JSON.parse(fs.readFileSync(UZAKTA_DOSYASI, 'utf8')).acil; } catch { return false; }
}

// Son 2 saniyede klavye/fare kullanıldıysa kullanıcı Mac başında. Mac'te boşta süresi doğrudan
// okunur (servisin uzakta.json'u birkaç saniyede bir yazılır, beklemek gecikme yaratıyordu).
function macBasinda() {
  if (process.platform === 'darwin') return require('./mac-basinda').macBasinda();
  try {
    const u = JSON.parse(fs.readFileSync(UZAKTA_DOSYASI, 'utf8'));
    return Date.now() - u.zaman < 15000 && Number(u.bosta) < 5;
  } catch { return false; }
}

function uzaktaMi() {
  if (acilMi()) return false; // acil açıkken telefona hiçbir şey sorulmaz, telefondan hiçbir şey gelmez
  if (process.env.KOPRU_UZAKTA === '1') return true;
  try {
    const u = JSON.parse(fs.readFileSync(UZAKTA_DOSYASI, 'utf8'));
    return u.uzakta && !u.acil && Date.now() - u.zaman < 60000;
  } catch { return false; }
}

function aracOzeti(ad, g = {}) {
  if (ad === 'Bash') return g.command;
  if (['Read', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(ad)) return g.file_path || g.notebook_path;
  if (ad === 'Grep' || ad === 'Glob') return `${g.pattern || ''}${g.path ? ' · ' + g.path : ''}`;
  if (ad === 'WebFetch') return g.url;
  if (ad === 'WebSearch') return g.query;
  if (ad === 'Agent' || ad === 'Task') return g.description;
  return JSON.stringify(g);
}

// İzin kartında gösterilecek ayrıntı: komut/dosya ve düzenlemenin kendisi.
function izinAyrintisi(ad, g = {}) {
  if (ad === 'Edit') return `${g.file_path}\n\n- ${kisalt(g.old_string, 1200)}\n+ ${kisalt(g.new_string, 1200)}`;
  if (ad === 'Write') return `${g.file_path}\n\n${kisalt(g.content, 2000)}`;
  if (ad === 'Bash') return `${g.command}${g.description ? '\n\n# ' + g.description : ''}`;
  if (ad === 'ExitPlanMode') return kisalt(g.plan, 20000);
  if (ad === 'AskUserQuestion') return (g.questions || []).map(q => `${q.question}\n${(q.options || []).map(o => `• ${o.label}`).join('\n')}`).join('\n\n');
  return kisalt(aracOzeti(ad, g), 3500);
}

// Dosya düzenlemesinin özeti (telefondaki "bu turda neler değişti" kartı için): dosya, eklenen ve
// silinen satır sayısı (yaklaşık: eski/yeni metnin satırları) ve kısaltılmış fark.
function degisim(ad, g = {}) {
  const d = degisimHam(ad, g);
  // Gizli dosyaların (.env, anahtar dosyaları…) içeriği gönderilmez; yalnız adı ve satır sayısı.
  if (d && gizliDosyaMi(d.d)) d.f = '(gizli dosya: içerik gönderilmedi)';
  return d;
}

function degisimHam(ad, g = {}) {
  const satir = s => (s ? String(s).replace(/\n$/, '').split('\n').length : 0);
  const fark = (eski, yeni) => [...(eski ? String(eski).split('\n').map(x => `- ${x}`) : []), ...(yeni ? String(yeni).split('\n').map(x => `+ ${x}`) : [])].join('\n');
  if (ad === 'Edit') return { d: g.file_path, a: satir(g.new_string), s: satir(g.old_string), f: kisalt(fark(g.old_string, g.new_string), 3000) };
  if (ad === 'MultiEdit') {
    const e = g.edits || [];
    return { d: g.file_path, a: e.reduce((t, x) => t + satir(x.new_string), 0), s: e.reduce((t, x) => t + satir(x.old_string), 0), f: kisalt(e.map(x => fark(x.old_string, x.new_string)).join('\n…\n'), 3000) };
  }
  if (ad === 'Write') return { d: g.file_path, a: satir(g.content), s: 0, yeni: true, f: kisalt(fark('', g.content), 3000) };
  if (ad === 'NotebookEdit') return { d: g.notebook_path, a: satir(g.new_source), s: 0, f: kisalt(fark('', g.new_source), 3000) };
  return null;
}

// Çıkmadan önce yazının boşaltılması beklenir (macOS'ta borular eş zamansız).
const yaz = nesne => new Promise(r => process.stdout.write(JSON.stringify(nesne), r));

function temel(g, olay, ek = {}) {
  return {
    cihaz: ayar.cihaz, oturum: g.session_id, olay, cwd: g.cwd, zaman: Date.now(),
    kaynak: process.env.KOPRU_KOMUT ? 'telefon' : (process.env.CLAUDE_CODE_ENTRYPOINT || null), ...ek,
  };
}

function telefonMesaji(mesajlar) {
  return `[Kullanıcıdan telefonla gelen mesaj]\n\n${mesajlar.join('\n\n---\n\n')}`;
}

async function izinIste(g) {
  if (!uzaktaMi()) return;
  let id;
  // Telefonun onayı, telefonda gösterilen metnin (sunucuya gönderilen maskeli özetin) özetine bağlıdır.
  const ozet = izinAyrintisi(g.tool_name, g.tool_input);
  const ozetOzeti = imza.ozetHex(String(maskele(ozet) || '').trim());
  try {
    ({ id } = await cagir('POST', '/izin', {
      cihaz: ayar.cihaz, oturum: g.session_id, cwd: g.cwd, arac: g.tool_name, ozet,
      sorular: g.tool_name === 'AskUserQuestion' ? g.tool_input?.questions : undefined,
    }));
  } catch { return; } // sunucuya ulaşılamazsa normal izin penceresi açılır
  const vazgec = () => cagir('POST', `/izin/${id}/vazgec`, {}, 3000).catch(() => {});
  for (const s of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(s, () => vazgec().finally(() => process.exit(0)));
  const son = Date.now() + IZIN_SURE;
  while (Date.now() < son) {
    await uyu(1000);
    if (!uzaktaMi()) return vazgec();
    let i;
    try { i = await cagir('GET', `/izin/${id}`); } catch { continue; }
    // Güvenilen telefon varsa karar yalnız onun imzasıyla geçer: imza bu izne, bu karara ve telefonda
    // görülen metne bağlı olmalı. Geçmezse karar yok sayılır ve Mac'teki izin penceresi açılır.
    const guvenli = imza.zorunlu(AYAR_DIZINI);
    let n = null;
    if (guvenli && ['izin', 'hep', 'red'].includes(i.durum) && i.niyet) {
      try {
        n = imza.dogrula(AYAR_DIZINI, i.niyet, i.imza, { turler: ['izin'], yas: 3600 * 1000 });
        if (n.izin !== id || n.karar !== i.durum || (n.karar !== 'red' && n.ozet !== ozetOzeti) || !sahipIzinli(g.session_id, n.kullanici)) n = null;
      } catch { n = null; }
    }
    if (guvenli && (i.durum === 'izin' || i.durum === 'hep') && !n) {
      macBildir('Köprü imzasız izin kararını yok saydı', g.tool_name);
      return vazgec();
    }
    if (i.durum === 'izin' || i.durum === 'hep') macBildir(`Telefondan izin verildi (${ayar.cihaz})`, `${g.tool_name}: ${kisalt(ozet, 100)}`);
    if (i.durum === 'izin') {
      // Soru cevaplandıysa cevaplar aracın girdisine yazılır (Claude Code'un soru penceresinin yaptığı gibi).
      const cevaplar = n?.cevaplar || null; // yalnız imzalı niyetteki cevaplar
      return yaz({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: {
        behavior: 'allow', ...(cevaplar ? { updatedInput: { ...g.tool_input, answers: cevaplar } } : {}),
      } } });
    }
    // "Hep izin ver": Claude'un önerdiği kuralları uygular ("Yes, don't ask again" ile aynı).
    if (i.durum === 'hep') {
      return yaz({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: {
        // Telefondan verilen "hep izin ver" yalnız bu oturumda geçerli; kalıcı ayara yazılmaz.
        behavior: 'allow', ...(g.permission_suggestions?.length ? { updatedPermissions: g.permission_suggestions.map(o => ({ ...o, destination: 'session' })) } : {}),
      } } });
    }
    if (i.durum === 'red') {
      return yaz({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: {
        // İmzasız redde (sunucunun yazabileceği) gerekçe metni Claude'a iletilmez.
        behavior: 'deny', message: n?.mesaj ? `Kullanıcı telefondan reddetti: ${n.mesaj}` : 'Kullanıcı telefondan reddetti.',
      } } });
    }
    if (i.durum !== 'bekliyor') return;
  }
  return vazgec();
}

// Tur bitiminde beklerken Mac'te (terminal / VS Code) yazılan mesaj oturum dökümüne
// "queue-operation enqueue" satırı olarak düşer. Yalnız beklemeye başladıktan sonra eklenen
// baytlara bakılır; döküm okunamazsa hiç tetiklenmez (eski davranış).
function yerelMesajIzleyici(dokum) {
  if (!dokum) return () => false;
  let konum;
  try { konum = fs.statSync(dokum).size; } catch { return () => false; }
  return () => {
    try {
      const boy = fs.statSync(dokum).size;
      if (boy <= konum) return false;
      const fd = fs.openSync(dokum, 'r');
      const tampon = Buffer.alloc(boy - konum);
      fs.readSync(fd, tampon, 0, tampon.length, konum);
      fs.closeSync(fd);
      konum = boy;
      return tampon.toString('utf8').includes('"operation":"enqueue"');
    } catch { return false; }
  };
}

// rapor-kanca.js görev raporunu verecekse işaret bırakır: telefonu beklemeyi bırak ki rapor oturuma geçsin.
function raporHazir(oturum) {
  const f = path.join(AYAR_DIZINI, 'rapor-hazir', String(oturum).replace(/[^\w-]/g, ''));
  if (!fs.existsSync(f)) return false;
  try { fs.unlinkSync(f); } catch {}
  return true;
}

// Ara teslim işareti: async PostToolUse kancası sunucuda bu oturum için bekleyen mesaj gördüğünde bırakır.
// Klasör yalnız işaret varken durur: senkron kancanın kabuk denetimi ([ -d ]) boşken node başlatmaz.
const ARA_DIZINI = path.join(AYAR_DIZINI, 'ara-bekleyen');
const araIsareti = oturum => path.join(ARA_DIZINI, String(oturum).replace(/[^\w-]/g, '') || '_');
function isaretKoy(oturum) {
  // Başka oturum son işareti silip klasörü kaldırırken yazılırsa bir kez daha denenir.
  for (let i = 0; i < 2; i++) {
    try { fs.mkdirSync(ARA_DIZINI, { recursive: true }); fs.writeFileSync(araIsareti(oturum), String(Date.now())); return; } catch {}
  }
}
function isaretSil(oturum) {
  try { fs.unlinkSync(araIsareti(oturum)); } catch {}
  try { fs.rmdirSync(ARA_DIZINI); } catch {} // boş değilse (başka oturumun işareti) kalır
}
// Çöken/kapanmadan biten oturumun işareti klasörü sürekli dolu tutmasın.
function bayatIsaretleriSil() {
  try {
    for (const ad of fs.readdirSync(ARA_DIZINI)) {
      const f = path.join(ARA_DIZINI, ad);
      try { if (Date.now() - fs.statSync(f).mtimeMs > 6 * 3600 * 1000) fs.unlinkSync(f); } catch {}
    }
    fs.rmdirSync(ARA_DIZINI);
  } catch {}
}

// Telefondan gelen mesajları oturuma verilecek metinlere çevirir (tur sonu ve ara teslim ortak).
// Güvenilen telefon varsa yalnız onun bu oturum için imzaladığı 'mesaj' niyetleri, imzalı içerikleriyle
// geçer; imzasız, başka türden ya da başka oturumun mesajı atılır. Ekler indirilir, teslim sunucuya
// bildirilir. Döner: metinler dizisi ya da (geçen mesaj yoksa) null.
async function mesajlariHazirla(g, mesajlar) {
  if (!Array.isArray(mesajlar) || !mesajlar.length) return null;
  if (imza.zorunlu(AYAR_DIZINI)) {
    mesajlar = mesajlar.map(m => {
      try {
        const n = imza.dogrula(AYAR_DIZINI, m.niyet, m.imza, { turler: ['mesaj'], yas: 6 * 3600 * 1000 });
        if (n.tur !== 'mesaj' || n.id !== m.id || typeof n.oturum !== 'string' || n.oturum !== g.session_id || !sahipIzinli(g.session_id, n.kullanici)) return null;
        const ekler = (Array.isArray(n.ekler) ? n.ekler : []).slice(0, 10).map(e => ({ id: String(e.id), ozet: String(e.ozet || ''), ad: (m.ekler || []).find(x => x.id === e.id)?.ad || 'ek' }));
        return { metin: typeof n.metin === 'string' ? n.metin : '', ekler };
      } catch { return null; }
    }).filter(Boolean);
    if (!mesajlar.length) { macBildir('Köprü imzasız mesajı yok saydı', path.basename(g.cwd || '')); return null; }
  }
  macBildir(`Telefondan mesaj (${ayar.cihaz} · ${path.basename(g.cwd || '')})`, mesajlar.map(m => m.metin || 'Ek').join(' | '));
  const metinler = [], bildirimler = [];
  for (const m of mesajlar) {
    const yollar = await ekleriIndir(ayar, m.ekler).catch(() => []);
    metinler.push((m.metin || '') + ekMetni(yollar));
    const ozet = m.ekler?.length ? `${m.metin ? `${m.metin} · ` : ''}Ek: ${m.ekler.map(e => e.ad).join(', ')}` : m.metin;
    bildirimler.push(cagir('POST', '/mesaj/teslim', { oturum: g.session_id, metin: ozet }).catch(() => {}));
  }
  await Promise.all(bildirimler);
  return metinler;
}

// Async PostToolUse: araç adımını bildirir. Async kancanın çıktısı tur ortasında Claude'a verilmediği
// için mesaj burada alınmaz; sunucu yalnız bekleyen mesaj sayısını döner, varsa işaret bırakılır.
// Eski sunucu 'bekleyen' dönmez: işaret olmaz, mesaj tur sonunda (Stop) verilir.
async function aracSonrasi(g) {
  const d = degisim(g.tool_name, g.tool_input);
  const [olay, ek] = d ? ['degisim', { metin: JSON.stringify(d) }]
    : ['arac', { metin: kisalt(`${g.tool_name}: ${aracOzeti(g.tool_name, g.tool_input) || ''}`, 300) }];
  let r;
  try { r = await cagir('POST', '/olay', temel(g, olay, ek)); } catch { return; }
  if (Number(r?.bekleyen) > 0) isaretKoy(g.session_id);
  else if (r && 'bekleyen' in r) isaretSil(g.session_id);
}

// Senkron PostToolUse (--ara): yalnız işaret varken başlar. Mesaj tur bitmeden, araç sonucunun yanında
// Claude'a ulaşır. Alt ajanın araç adımında ve acilde alınmaz, işaret kalır: mesaj alt ajana değil ana
// oturuma gitsin (ana oturumun sonraki adımında ya da tur sonunda verilir).
async function araTeslim(g) {
  if (!fs.existsSync(araIsareti(g.session_id))) return bayatIsaretleriSil();
  if (g.agent_id || acilMi()) return;
  let r;
  try { r = await cagir('GET', `/mesaj?oturum=${encodeURIComponent(g.session_id)}&ara_teslim=1`, null, 10000); } catch { return; } // işaret kalır, sonraki adımda yeniden denenir
  // Mesajlar artık 'iletildi': işaret hemen silinir (bu arada gelen yeni mesajın işaretini silmemek için önce).
  isaretSil(g.session_id);
  const metinler = await mesajlariHazirla(g, r.mesajlar);
  if (metinler) await yaz({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: telefonMesaji(metinler) } });
}

async function turBitti(g) {
  isaretSil(g.session_id); // bekleyen mesaj tur sonunda verilir
  // Hesaplar arası görev oturumu (KOPRU_TUR_BEKLE=0) bitince kimse yanıt yazmaz: beklemeden kapanır.
  const bekleyecek = uzaktaMi() && process.env.KOPRU_TUR_BEKLE !== '0';
  let r;
  try {
    r = await cagir('POST', '/olay', temel(g, 'bitti', { metin: g.last_assistant_message, bekleyecek }));
  } catch { return; }
  const teslim = async mesajlar => {
    const metinler = await mesajlariHazirla(g, mesajlar);
    if (metinler) await yaz({ decision: 'block', reason: telefonMesaji(metinler) });
  };
  if (r.mesajlar?.length && !acilMi()) return teslim(r.mesajlar);
  if (!bekleyecek) return;
  const son = Date.now() + BEKLE_SURE;
  const yerelMesaj = yerelMesajIzleyici(g.transcript_path);
  while (Date.now() < son) {
    // Mac başında klavye/fare kullanılıyorsa (kip "hep" olsa da) beklemeyi bırak: VS Code "çalışıyor"da takılmasın.
    if (macBasinda()) break;
    await uyu(1000);
    if (!uzaktaMi()) break;
    // Kullanıcı Mac'te yazdıysa telefonu beklemeyi bırak: mesajı sırada bekletmeden oturuma geçsin.
    if (yerelMesaj()) break;
    if (raporHazir(g.session_id)) break;
    let m;
    try { m = await cagir('GET', `/mesaj?oturum=${encodeURIComponent(g.session_id)}`); } catch { continue; }
    if (m.mesajlar?.length) return teslim(m.mesajlar);
    if (m.birak) break;
  }
  // Beklemekten vazgeçildi: oturum "yanıt bekliyor"dan "bitti"ye döner.
  await cagir('POST', '/olay', temel(g, 'bitti', { metin: null })).catch(() => {});
}

async function main() {
  let metin = '';
  for await (const parca of process.stdin) metin += parca;
  if (!taban || !ayar.anahtar || !ayar.cihaz) return;
  // "kopru kapat": köprü tamamen kapalı, sunucuya hiçbir şey gönderilmez ("kopru ac" açar).
  if (fs.existsSync(path.join(AYAR_DIZINI, 'kapali'))) return;
  // Ev klasöründe açılan oturumda ~/.claude/settings.json proje ayarı olarak da yüklenir; ikinci
  // hesabın oturumunda iki hesabın hook'u birden çalışır. Yalnız oturumun hesabına ait olan çalışsın.
  const etkin = path.resolve(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'));
  const benim = path.resolve(ayar.claude_dizin || path.join(os.homedir(), '.claude'));
  if (etkin !== benim) return;
  const g = JSON.parse(metin || '{}');
  if (!g.session_id) return;
  // Senkron ara teslim kancası yalnız PostToolUse'ta, yalnız işaret varken iş yapar.
  if (process.argv.includes('--ara')) return g.hook_event_name === 'PostToolUse' ? araTeslim(g) : undefined;
  const gonder = (olay, ek) => cagir('POST', '/olay', temel(g, olay, ek)).catch(() => {});
  switch (g.hook_event_name) {
    case 'SessionStart':
      // Sahip ilk kayıtta belirlenir (servisin / masaüstünün verdiği KOPRU_KULLANICI, yoksa makinenin yerel kullanıcısı).
      oturumSahibi.kaydet(AYAR_DIZINI, g.session_id, process.env.KOPRU_KULLANICI || yerelKullanici.makineYereli(AYAR_DIZINI).kullanici);
      return gonder('basladi', { baslik: g.session_title || null });
    case 'UserPromptSubmit': {
      // Alt ajanların ve diğer oturumların iç mesajları kullanıcı mesajı değildir: telefona gönderilmez.
      const istem = (g.prompt || '').trim();
      if (/^(<agent-message|<task-notification|Another Claude session sent a message)/.test(istem)) return;
      // Sistem/ajan mesajları (<...> ile başlar) oturum başlığı olmasın.
      const ilk = istem.split('\n')[0];
      return gonder('istem', { metin: g.prompt, baslik: ilk && !ilk.startsWith('<') ? kisalt(ilk, 80) : null });
    }
    case 'PostToolUse': return aracSonrasi(g);
    case 'Notification':
      if (g.notification_type === 'permission_prompt') return gonder('onay', { metin: g.message });
      if (g.notification_type === 'idle_prompt') return gonder('bosta');
      return;
    case 'PermissionRequest': return izinIste(g);
    case 'Stop': return turBitti(g);
    case 'StopFailure': return gonder('hata', { metin: [g.error, g.last_assistant_message].filter(Boolean).join('\n\n') });
    case 'SessionEnd': isaretSil(g.session_id); return gonder('kapandi', { metin: g.reason });
  }
}

// Testler (kanca.test.js) betiği çalıştırmadan işlevleri yükler.
if (require.main === module) main().catch(() => {}).finally(() => process.exit(0));
else module.exports = { mesajlariHazirla, aracSonrasi, araTeslim, telefonMesaji, araIsareti, ARA_DIZINI, sahipIzinli };
