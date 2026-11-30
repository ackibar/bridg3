// Alt ajan (Agent / Task aracı) olayları. Saf işlevler: motor.cevir canlı akıştaki (parent_tool_use_id) satırları, oturumlar.gecmis
// ise <oturum>/subagents/agent-*.jsonl dökümlerini buradan geçirir; ikisi de aynı arayüz olaylarını üretir.
// Olaylar ana karta `ust` (Agent aracının tool_use kimliği) ile bağlanır:
//   arac (alt: { tip, aciklama, model, istem, arka })  alt-arac  alt-metin  alt-arac-sonuc  alt-bitti  ve arac-sonuc (alt: { durum, sure, arac })
// Alt ajanın içindeki hiçbir olay 'metin' ya da 'arac-sonuc' turunda gitmez: ana/medya-secim.js yalnız onlara bakar, böylece
// alt ajanın okuduğu/ürettiği dosyalar ana sohbete medya kartı olarak dökülmez (içerik kartın içinde metin kalır).

const fs = require('fs');
const path = require('path');
const { sonucMetni } = require('./medya');

const ALT_ARACLAR = new Set(['Agent', 'Task']);
const ISTEM_SINIRI = 20000;
const ARA_METIN_SINIRI = 4000;
const ADIM_SONUCU_SINIRI = 400;
const KIMLIK = /^[\w-]{1,64}$/;

const altAracMi = ad => ALT_ARACLAR.has(ad);

// Havuz/görev gönderimi (gorev_gonder aracı, `kopru havuz ekle|dagit` komutu) için işçi künyesi: { kim, is, model, hesap }.
// Yalnız girdide gerçekten yazan alanlar gelir; hiçbiri yoksa null. Hesap, kime bir hesap adıysa ("Ek hesap", "Gemini"…) oradan alınır.
const HESAP_ADI = /^(hesap \d+|gemini|codex|opencode|claude max|claude teams)$/i;
// `kopru havuz …` ya da `node yerel/kopru.js havuz …`
const HAVUZ_KOMUTU = /\bkopru(?:\.js)?\s+havuz\s+(ekle|dagit)\b/;
const kisa = (v, n = 120) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
function isciKunye(ad, girdi = {}) {
  let kime, is, model, makine;
  if (/(^|__)gorev_gonder$/.test(ad)) { kime = girdi.kime; is = girdi.baslik; model = girdi.model; makine = girdi.makine; }
  else if (ad === 'Bash' && HAVUZ_KOMUTU.test(girdi.command || '')) {
    const bayrak = b => { const m = new RegExp(`${b}(?:=|\\s+)(?:"([^"]*)"|'([^']*)'|(\\S+))`).exec(girdi.command); return m ? (m[1] ?? m[2] ?? m[3]) : ''; };
    kime = bayrak('--kime'); is = bayrak('--baslik') || bayrak('--ad'); model = bayrak('--model');
  } else return null;
  kime = kisa(kime, 40);
  const hesap = HESAP_ADI.test(kime) ? kime : '';
  const k = { kim: hesap ? kisa(makine, 40) : (kime && kime !== 'otomatik' ? kime : ''), is: kisa(is), model: kisa(model, 40), hesap };
  for (const a of Object.keys(k)) if (!k[a]) delete k[a];
  // Havuz komutu künyesiz de izlenir (yalnız `havuz dagit`): satırlar sonuçtaki gönderilen işlerden açılır.
  return Object.keys(k).length || ad === 'Bash' ? k : null;
}

// Agent aracının girdisinden kart künyesi. Model yazılmadıysa (ana modeli devralır) null kalır; sonuçtan tamamlanır.
function altKunye(girdi = {}) {
  return {
    tip: String(girdi.subagent_type || 'general-purpose'),
    aciklama: String(girdi.description || '').replace(/\s+/g, ' ').trim().slice(0, 200),
    model: girdi.model ? String(girdi.model) : null,
    istem: String(girdi.prompt || '').slice(0, ISTEM_SINIRI),
    arka: !!girdi.run_in_background,
  };
}

// Agent aracının sonuç satırındaki toolUseResult (stream-json: tool_use_result): süre, araç sayısı, arka plan, model.
function altSonucu(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r) || !(r.agentId || r.status)) return null;
  const arka = !!r.isAsync || r.status === 'async_launched';
  const durum = arka ? 'arka' : r.status === 'failed' || r.status === 'error' ? 'hata' : 'bitti';
  return {
    durum,
    ...(Number.isFinite(r.totalDurationMs) ? { sure: r.totalDurationMs } : {}),
    ...(Number.isFinite(r.totalToolUseCount) ? { arac: r.totalToolUseCount } : {}),
    ...(r.resolvedModel ? { model: String(r.resolvedModel) } : {}),
    ...(typeof r.agentId === 'string' && KIMLIK.test(r.agentId) ? { ajan: r.agentId } : {}),
  };
}

// Alt ajanın tek bir döküm/akış satırı → olaylar. ust: ana kartın kimliği. Alt ajanın ilk istemi (kullanıcı metni) atlanır:
// o, Agent aracının girdisinde zaten vardır.
function altSatir(o, ust, aracOzeti) {
  const c = [];
  if (!o || !ust) return c;
  if (o.type === 'assistant') {
    for (const p of o.message?.content || []) {
      if (p.type === 'text' && p.text?.trim()) c.push({ tur: 'alt-metin', ust, metin: p.text.slice(0, ARA_METIN_SINIRI) });
      else if (p.type === 'tool_use') c.push({ tur: 'alt-arac', ust, id: p.id, ad: p.name, ozet: aracOzeti(p.name, p.input) });
    }
  } else if (o.type === 'user' && Array.isArray(o.message?.content)) {
    for (const p of o.message.content) {
      if (p.type !== 'tool_result') continue;
      const m = sonucMetni(p.content, ADIM_SONUCU_SINIRI).trim();
      c.push({ tur: 'alt-arac-sonuc', ust, id: p.tool_use_id, hata: !!p.is_error, ...(m ? { metin: m } : {}) });
    }
  }
  return c;
}

// Arka plan görevinin bitiş bildirimi (kullanıcı satırında ya da sistem olayında):
// <task-notification><tool-use-id>…</tool-use-id><status>completed</status><summary>…</summary>…
function bildirimCoz(metin) {
  const m = String(metin || '');
  if (!/^\s*<task-notification>/.test(m)) return null;
  const al = ad => (new RegExp(`<${ad}>([\\s\\S]*?)</${ad}>`).exec(m) || [])[1]?.trim() || '';
  const id = al('tool-use-id');
  if (!id) return null;
  const durum = al('status');
  return { tur: 'alt-bitti', id, durum: durum === 'completed' ? 'bitti' : 'hata', ozet: al('summary').slice(0, 400), ...(al('result') ? { metin: al('result').slice(0, ISTEM_SINIRI) } : {}) };
}

// gorev_gonder sonucu (MCP: JSON metni { id, kime, hesap?, makine? }) → yalnız görev künyesi; ayrıştırılamazsa null.
// Arayüz işçi takibi (bilesen/durum-isciler.js) için: metnin geri kalanı sohbete gitmez.
function gorevSonucu(metin) {
  let o = null;
  try { o = JSON.parse(String(metin || '')); } catch { return null; }
  if (!o || typeof o !== 'object' || o.id == null || !KIMLIK.test(String(o.id))) return null;
  const k = { id: String(o.id) };
  for (const a of ['kime', 'hesap', 'makine']) if (o[a]) k[a] = kisa(o[a], 40);
  return k;
}

// `kopru havuz dagit` sonucu (Bash çıktısı; önünde "Eklendi: …" ya da uyarı satırları olabilir): gönderilenlerin JSON dizisi
// [{ isci, id, baslik, model, gorevId, hesap? }] → [{ id: gorevId, kime, is, model?, hesap?, kayit? }]. Gönderilen yoksa null.
// kayit: havuz kaydının kimliği; arayüz yalnız bu sohbetin eklediği işleri göstermek için `havuz ekle` çıktısıyla eşler.
function havuzSonucu(metin) {
  const m = String(metin || ''), bas = m.search(/^\[/m), son = m.lastIndexOf(']');
  if (bas < 0 || son < bas) return null;
  let l = null;
  try { l = JSON.parse(m.slice(bas, son + 1)); } catch { return null; }
  if (!Array.isArray(l)) return null;
  const c = l.filter(x => x && x.gorevId != null && KIMLIK.test(String(x.gorevId))).map(x => {
    const k = { id: String(x.gorevId), kime: kisa(x.isci, 40), is: kisa(x.baslik), model: x.model ? kisa(x.model, 40) : '', hesap: kisa(x.hesap, 40),
      kayit: x.id != null && KIMLIK.test(String(x.id)) ? String(x.id) : '' };
    for (const a of Object.keys(k)) if (!k[a]) delete k[a];
    return k;
  });
  return c.length ? c : null;
}

// `kopru havuz ekle` çıktısındaki "Eklendi: <kimlik> <başlık>" satırlarından havuz kaydı kimlikleri; yoksa null.
function havuzEklenen(metin) {
  const c = [...String(metin || '').matchAll(/^Eklendi: ([\w-]{1,64}) /gm)].map(m => m[1]);
  return c.length ? c : null;
}

// Ana akışa giderken: Agent aracının sonucu 'alt' işaretlenir; ana süreç böyle bir sonucu medya taramasına sokmaz ve
// metnini arayüze kart içeriği olarak yollar. ids: bu sohbette görülen Agent araç kimlikleri (arac olayı eklenir).
// isciIds: işçi künyeli (gorev_gonder / havuz) araç kimlikleri; sonucu gelince olaya yalnız görev künyesi (gorev, havuz, eklenen) eklenir.
function isaretle(e, ids, isciIds = new Set()) {
  if (e?.tur === 'arac' && e.alt) ids.add(e.id);
  else if (e?.tur === 'arac' && e.isci) isciIds.add(e.id);
  else if (e?.tur === 'arac-sonuc' && ids.has(e.id)) return { ...e, altAjan: true };
  else if (e?.tur === 'arac-sonuc' && isciIds.has(e.id)) {
    const gorev = gorevSonucu(e.metin);
    if (gorev) return { ...e, gorev };
    const havuz = havuzSonucu(e.metin), eklenen = havuzEklenen(e.metin);
    return havuz || eklenen ? { ...e, ...(havuz ? { havuz } : {}), ...(eklenen ? { eklenen } : {}) } : e;
  }
  return e;
}

// ---- Geçmiş: <oturum>/subagents/agent-<kimlik>.jsonl (+ .meta.json: { agentType, description, toolUseId, model? }) ----

const altDizini = oturumDosyasi => path.join(oturumDosyasi.replace(/\.jsonl$/, ''), 'subagents');

// Alt ajan dökümlerini eşler. Döner: { arac: Map(toolUseId → kayıt), ajan: Map(agentId → kayıt) }, kayıt: { ajan, dosya, meta }.
// Birincil eşleme meta.json'daki toolUseId; meta yoksa ana dökümdeki Agent sonucunun agentId'si (arac-sonuc olayı alt.ajan).
function altDosyalari(oturumDosyasi, { fsm = fs } = {}) {
  const dizin = altDizini(oturumDosyasi);
  const h = { arac: new Map(), ajan: new Map() };
  let adlar = [];
  try { adlar = fsm.readdirSync(dizin).filter(a => /^agent-[\w-]+\.jsonl$/.test(a)); } catch { return h; }
  for (const a of adlar) {
    const ajan = a.slice(6, -6);
    let meta = {};
    try { meta = JSON.parse(fsm.readFileSync(path.join(dizin, `${a.slice(0, -6)}.meta.json`), 'utf8')) || {}; } catch {}
    const kayit = { ajan, dosya: path.join(dizin, a), meta };
    h.ajan.set(ajan, kayit);
    if (meta.toolUseId) h.arac.set(String(meta.toolUseId), kayit);
  }
  return h;
}

// Alt ajan dökümünün sonu: büyük dosyada yalnız son ALT_SON_BOYUT bayt okunur (kart için son adımlar yeter).
const ALT_SON_BOYUT = 256 * 1024;
function sonSatirlar(fsm, dosya, boyutSinir = ALT_SON_BOYUT) {
  const st = fsm.statSync(dosya);
  const n = Math.min(st.size, boyutSinir), bas = st.size - n;
  const fd = fsm.openSync(dosya, 'r'), b = Buffer.alloc(n);
  try { if (n) fsm.readSync(fd, b, 0, n, bas); } finally { fsm.closeSync(fd); }
  const satirlar = b.toString('utf8').split('\n');
  if (bas > 0) satirlar.shift(); // kırpılmış ilk satır atılır
  return satirlar;
}

// Tek alt ajan dökümü → { olaylar, sure, arac, bitti, metin }. bitti: son asistan satırı araç çağrısı değil, düz yanıt.
function altGecmis(dosya, ust, aracOzeti, { fsm = fs } = {}) {
  const olaylar = [];
  let ilk = null, son = null, sonAsistan = null, arac = 0;
  let satirlar = [];
  try { satirlar = sonSatirlar(fsm, dosya); } catch { return { olaylar, sure: null, arac: 0, bitti: false, metin: '' }; }
  for (const satir of satirlar) {
    let o;
    try { o = JSON.parse(satir); } catch { continue; }
    const z = Date.parse(o.timestamp);
    if (Number.isFinite(z)) { ilk ??= z; son = z; }
    if (o.type === 'assistant') sonAsistan = o;
    for (const e of altSatir(o, ust, aracOzeti)) { if (e.tur === 'alt-arac') arac++; olaylar.push(e); }
  }
  const parcalar = sonAsistan?.message?.content || [];
  const bitti = !!sonAsistan && !parcalar.some(p => p.type === 'tool_use');
  const metin = bitti ? parcalar.filter(p => p.type === 'text').map(p => p.text).join('\n').slice(0, ISTEM_SINIRI) : '';
  return { olaylar, sure: ilk !== null && son !== null ? son - ilk : null, arac, bitti, metin };
}

// Geçmiş olaylarına alt ajan ayrıntısını ekler: her Agent kartından (arac olayı) sonra alt ajanın adımları, arka plan
// ajanı için bitiş durumu (alt-bitti). olaylar: ana dökümün olayları; harita: altDosyalari sonucu.
function gecmisiZenginlestir(olaylar, harita, aracOzeti, { fsm = fs } = {}) {
  if (!harita.arac.size && !harita.ajan.size) return olaylar;
  const sonucAjani = new Map();
  const asenkron = new Set(); // girdide run_in_background yazmasa da sonucu async_launched olan ajanlar
  for (const e of olaylar) if (e.tur === 'arac-sonuc' && e.alt) { if (e.alt.ajan) sonucAjani.set(e.id, e.alt.ajan); if (e.alt.durum === 'arka') asenkron.add(e.id); }
  const sonuc = [];
  for (const e of olaylar) {
    sonuc.push(e);
    if (e.tur !== 'arac' || !e.alt) continue;
    const k = harita.arac.get(e.id) || harita.ajan.get(sonucAjani.get(e.id));
    if (!k) continue;
    const g = altGecmis(k.dosya, e.id, aracOzeti, { fsm });
    sonuc.push(...g.olaylar);
    if (e.alt.arka || asenkron.has(e.id)) sonuc.push({ tur: 'alt-bitti', id: e.id, durum: g.bitti ? 'bitti' : 'durdu', ...(g.sure !== null ? { sure: g.sure } : {}), arac: g.arac, ...(g.metin ? { metin: g.metin } : {}) });
  }
  return sonuc;
}

module.exports = { altAracMi, altKunye, isciKunye, altSonucu, altSatir, bildirimCoz, isaretle, gorevSonucu, havuzSonucu, havuzEklenen, altDosyalari, altGecmis, gecmisiZenginlestir, ISTEM_SINIRI };
