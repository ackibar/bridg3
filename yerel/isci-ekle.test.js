'use strict';
// İşçi ekle (Madde 1), Kural D (şirket başına tek bağlantı), Kural B (OpenCode abonelik eklentisi / modeli) ve MCP kaydı
// birleştirme (Madde 2). Yan etkisiz: geçici ev, sahte sunucu (cagir/katil), sahte servisKur; gerçek ~/.codex, ~/.gemini'ye
// ve servise dokunulmaz. Takım BRIDG3_KIP=bizim ile çalışır; kendi kipi { kendi: true } ya da kısa süreli kip değişimiyle.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const KIMLIK = require('../ortak/kimlik.cjs');
const S = require('../ortak/sirket.cjs');
const I = require('./isci-ekle');

const EV_KOK = path.join(__dirname, '..', '..', 'bridg3-tanitim', 'gelistirme', 'ev');
const geciciEv = ad => {
  const kok = fs.existsSync(EV_KOK) ? EV_KOK : path.join(__dirname, '.ev-deneme');
  const d = path.join(kok, ad);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const yaz = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o, null, 2)); };
const oku = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const anaYol = ev => path.join(KIMLIK.veriKoku(ev), 'ayar.json');
const yuvaYol = (ek, ev) => path.join(KIMLIK.kopruDizini(ek, ev), 'ayar.json');
const ANA = { sunucu: 'https://ornek.invalid', anahtar: 'ana-anahtar', cihaz: 'Studyo', claude_yol: '/x/claude' };

test('sirket: sağlayıcı ve adres eşlemesi', () => {
  assert.equal(S.sirketSaglayici('claude'), 'anthropic');
  assert.equal(S.sirketSaglayici('claude-api'), 'anthropic');
  assert.equal(S.sirketSaglayici('codex'), 'openai');
  assert.equal(S.sirketSaglayici('gemini'), 'google');
  assert.equal(S.sirketSaglayici('gemini-api'), 'google');
  for (const s of ['opencode', 'openrouter', 'yerel', '', undefined, 'toString']) assert.equal(S.sirketSaglayici(s), null);
  assert.equal(S.sirketAdres('https://api.openai.com/v1'), 'openai');
  assert.equal(S.sirketAdres('api.anthropic.com'), 'anthropic');
  assert.equal(S.sirketAdres('https://generativelanguage.googleapis.com/v1beta/openai'), 'google');
  for (const a of ['https://openrouter.ai/api/v1', 'https://api.groq.com/openai/v1', 'https://api.deepseek.com', 'https://api.mistral.ai/v1',
    'http://localhost:11434/v1', 'http://127.0.0.1:1234/v1', 'https://api.openai.com.ornek.invalid', 'bozuk adres']) assert.equal(S.sirketAdres(a), null, a);
  assert.equal(S.baglantiSirketi({ saglayici: 'openrouter', adres: 'https://api.openai.com/v1' }), 'openai');
  assert.equal(S.baglantiSirketi({ saglayici: 'opencode' }), null);
});

test('sirket: cakismalar ilkini tutar, cakisan aynı şirketi bulur', () => {
  const r = S.cakismalar([{ id: 'A', saglayici: 'claude' }, { id: 'B', saglayici: 'codex' }, { id: 'C', saglayici: 'claude-api' },
    { id: 'D', saglayici: 'openrouter', adres: 'https://api.openai.com' }, { id: 'E', saglayici: 'opencode' }]);
  assert.deepEqual(r.etkin.map(x => x.id), ['A', 'B', 'E']);
  assert.deepEqual(r.kapatilacak.map(x => [x.id, x.sirket, x.ilk]), [['C', 'anthropic', 'A'], ['D', 'openai', 'B']]);
  assert.deepEqual(S.cakisan({ saglayici: 'gemini-api' }, [{ id: 'G', saglayici: 'gemini' }]), { sirket: 'google', ad: 'Google', mevcut: 'G' });
  assert.equal(S.cakisan({ saglayici: 'opencode' }, [{ id: 'G', saglayici: 'gemini' }]), null);
  assert.equal(S.cakisan({ id: 'G', saglayici: 'gemini' }, [{ id: 'G', saglayici: 'gemini' }]), null, 'kendisi çakışma değil');
});

test('Kural D: kendi kipinde aynı şirketin ikinci bağlantısı pasif, bizim kipinde serbest', () => {
  const ev = geciciEv('asama3-kural-d');
  yaz(anaYol(ev), ANA);
  // Claude Code bağlı → Claude API pasif; Gemini CLI bağlı → Gemini API pasif; Codex ve OpenCode serbest.
  yaz(yuvaYol('gm', ev), { anahtar: 'k', cihaz: 'Studyo-GM', tur: 'gemini' });
  const kendi = I.durum({ ev, roller: null, kendi: true, eklentiler: [], algilanan: [{ id: 'gemini', bulundu: true, giris: true }] });
  const satir = id => kendi.find(x => x.id === id);
  assert.equal(satir('claude').bagli, true);
  assert.equal(satir('gemini').bagli, true);
  assert.equal(satir('gemini').bulundu, true);
  assert.deepEqual(satir('claude-api').engel, { kod: 'sirket', sirketAd: 'Anthropic' });
  assert.deepEqual(satir('gemini-api').engel, { kod: 'sirket', sirketAd: 'Google' });
  assert.equal(satir('codex').engel, null);
  assert.equal(satir('opencode').engel, null);
  assert.equal(I.engelMetni({ kod: 'sirket', sirketAd: 'Anthropic' }), 'Anthropic zaten bağlı; değiştirmek için önce onu kaldır.');
  const bizim = I.durum({ ev, roller: null, kendi: false, eklentiler: [] });
  assert.equal(bizim.find(x => x.id === 'claude-api').engel, null, 'bizim kipi bozulmaz');
  // API bayrağı açıksa API bağlı sayılır, CLI satırı pasif olur.
  yaz(anaYol(ev), { ...ANA, claude_yol: undefined, api_isci_acik: true });
  const k2 = I.durum({ ev, roller: null, kendi: true, eklentiler: [] });
  assert.equal(k2.find(x => x.id === 'claude-api').bagli, true);
  assert.equal(I.engel('claude-api', { ev, roller: null, kendi: true, eklentiler: [] }), null, 'bağlı olanın kendisi engellenmez');
});

test('Kural D: rol eşlemeleri (havuzsuz bağlantı) ayrı işçi sayılmaz', () => {
  const ev = geciciEv('asama3-kural-d-rol');
  yaz(anaYol(ev), ANA);
  const roller = { baglantilar: [{ id: 'd1', rol: 'yonetici', saglayici: 'claude' }, { id: 'd2', rol: 'genel', saglayici: 'claude' }] };
  assert.deepEqual(I.bagliListesi({ ev, roller }).map(x => x.id), ['Studyo']);
  const uyumlu = { baglantilar: [{ id: 'Uyumlu', rol: 'genel', saglayici: 'openrouter', adres: 'https://api.openai.com/v1', havuz: {} }] };
  assert.equal(I.engel('codex', { ev, roller: uyumlu, kendi: true, eklentiler: [] }).kod, 'sirket', 'api.openai.com adresli bağlantı OpenAI sayılır');
});

test('Kural D: açılışta iki bağlantı varsa ikincisi kapatılır, bildirim bir kez', () => {
  const ev = geciciEv('asama3-cakisma');
  yaz(anaYol(ev), { ...ANA, api_isci_acik: true, ga_isci_acik: true });
  yaz(yuvaYol('gm', ev), { anahtar: 'k', cihaz: 'Studyo-GM', tur: 'gemini' });
  const env = { BRIDG3_ROLLER_DOSYA: path.join(ev, 'roller.json') };
  assert.deepEqual(I.cakismaCoz({ ev, env, kendi: false }), [], 'bizim kipinde dokunulmaz');
  const k = I.cakismaCoz({ ev, env, kendi: true });
  assert.deepEqual(k.map(x => [x.saglayici, x.sirketAd, x.ilk]), [['claude-api', 'Anthropic', 'Studyo'], ['gemini-api', 'Google', 'Studyo-GM']]);
  const ana = oku(anaYol(ev));
  assert.equal(ana.api_isci_acik, false);
  assert.equal(ana.ga_isci_acik, false);
  assert.deepEqual(I.cakismaCoz({ ev, env, kendi: true }), [], 'ikinci açılışta yeni bildirim yok');
});

test('Kural B: abonelik giriş eklentisi OpenCode eklemesini engeller; auth.json okunmaz', () => {
  const ev = geciciEv('asama3-kural-b');
  yaz(anaYol(ev), ANA);
  assert.deepEqual(I.abonelikEklentileri({ ev }), []);
  yaz(path.join(ev, '.config', 'opencode', 'opencode.jsonc'), '// yorum\n{ "plugin": ["opencode-anthropic-auth@1", "baska-eklenti"], }\n');
  yaz(path.join(ev, '.local', 'share', 'opencode', 'auth.json'), '{ bozuk ');
  const okunan = [];
  const asil = fs.readFileSync;
  fs.readFileSync = function (f, ...a) { okunan.push(String(f)); return asil.call(this, f, ...a); };
  let l;
  try { l = I.abonelikEklentileri({ ev }); } finally { fs.readFileSync = asil; }
  assert.deepEqual(l, ['opencode-anthropic-auth@1']);
  assert.ok(!okunan.some(f => /auth\.json$/.test(f)), 'auth.json okunmadı');
  const e = I.engel('opencode', { ev, roller: null, kendi: true });
  assert.equal(e.kod, 'eklenti');
  assert.match(I.engelMetni(e), /abonelik giriş eklentisi/);
  yaz(path.join(ev, '.config', 'opencode', 'opencode.jsonc'), '{ "plugin": ["opencode-openai-codex-auth", "x-chatgpt-giris"] }');
  assert.deepEqual(I.abonelikEklentileri({ ev }), ['opencode-openai-codex-auth', 'x-chatgpt-giris']);
});

// Kendi kipinin gömülü düzeni (tek-claude) kullanıcı dosyası olarak: takım bizim kipinde çalışsa da roller kendi kipindeki gibi.
function sahteBaglam(ev) {
  yaz(path.join(ev, 'roller.json'), require('../ortak/roller.cjs').gomuluHazirla('tek-claude'));
  const cagrilar = { davet: [], katil: [], servis: [], log: [] };
  return {
    cagrilar,
    d: {
      ev, env: { BRIDG3_ROLLER_DOSYA: path.join(ev, 'roller.json') }, kendi: true,
      cagir: async (ayar, yontem, yol, govde) => { cagrilar.davet.push({ anahtar: ayar.anahtar, yontem, yol, govde }); return { kod: 'DAVET-KOD', bitis: 1 }; },
      katil: async (ayar, kod) => { cagrilar.katil.push({ sunucu: ayar.sunucu, kod }); return { anahtarlar: Object.fromEntries(cagrilar.davet.at(-1).govde.cihazlar.map(a => [a, `gizli-${a}`])) }; },
      servisKur: dizinler => cagrilar.servis.push(dizinler),
      ayarliDizinler: () => [KIMLIK.veriKoku(ev)],
      turAyari: (s, ayar) => { ayar.deneme_tur = s.tur; return ayar; },
      mcpKaydet: async s => ({ durum: `sahte-${s.tur}` }),
      log: m => cagrilar.log.push(m),
      simdi: new Date('2026-11-30T10:00:00Z'),
    },
  };
}

test('isci-ekle: davet ve katılma içte, yuva + tur + roller + servis; anahtar yazılmaz', async () => {
  const ev = geciciEv('asama3-ekle');
  yaz(anaYol(ev), ANA);
  const { d, cagrilar } = sahteBaglam(ev);
  const r = await I.ekle('codex', d);
  assert.equal(r.ad, 'Studyo-CX');
  assert.deepEqual(cagrilar.davet, [{ anahtar: 'ana-anahtar', yontem: 'POST', yol: '/makine/davet', govde: { cihazlar: ['Studyo-CX'] } }]);
  assert.deepEqual(cagrilar.katil, [{ sunucu: ANA.sunucu, kod: 'DAVET-KOD' }]);
  const y = oku(yuvaYol('cx', ev));
  assert.equal(y.anahtar, 'gizli-Studyo-CX');
  assert.equal(y.cihaz, 'Studyo-CX');
  assert.equal(y.tur, 'codex');
  assert.equal(y.deneme_tur, 'codex');
  assert.equal(y.sunucu, ANA.sunucu);
  assert.ok(!cagrilar.log.join('\n').includes('gizli-') && !cagrilar.log.join('\n').includes('DAVET-KOD'), 'sır günlüğe yazılmaz');
  const roller = oku(path.join(ev, 'roller.json'));
  assert.deepEqual(roller.baglantilar.find(b => b.id === 'Studyo-CX'), { id: 'Studyo-CX', rol: 'genel', saglayici: 'codex', yuvalar: ['Studyo-CX'] });
  assert.deepEqual(cagrilar.servis, [[KIMLIK.veriKoku(ev), KIMLIK.kopruDizini('cx', ev)]]);
  // İkinci kez: yeniden davet yok (Kural A: ikinci hesap yok, aynı yuva).
  await I.ekle('codex', d);
  assert.equal(cagrilar.davet.length, 1);
  // API: havuz.ucretli true.
  const api = await I.ekle('gemini-api', d);
  assert.equal(api.ad, 'Studyo-GA');
  assert.deepEqual(oku(path.join(ev, 'roller.json')).baglantilar.find(b => b.id === 'Studyo-GA').havuz, { ucretli: true });
});

test('isci-ekle: Kural D reddi, Claude ana yuva, bilinmeyen ve katılmamış bilgisayar', async () => {
  const ev = geciciEv('asama3-ekle-ret');
  const { d, cagrilar } = sahteBaglam(ev);
  await assert.rejects(I.ekle('codex', d), e => e.kod === 'kurulmamis');
  yaz(anaYol(ev), ANA);
  await assert.rejects(I.ekle('claude', d), e => e.kod === 'ana');
  await assert.rejects(I.ekle('claude-2', d), e => e.kod === 'bilinmeyen');
  await assert.rejects(I.ekle('claude-api', d), e => e.kod === 'sirket' && /Anthropic zaten bağlı/.test(e.message));
  assert.equal(cagrilar.davet.length, 0, 'reddedilen eklemede sunucuya gidilmez');
  const bizim = await I.ekle('claude-api', { ...d, kendi: false });
  assert.equal(bizim.ad, 'Studyo-API', 'bizim kipinde şirket kuralı yok');
});

test('isci-kaldir: yuva kenara alınır, roller bağlantısı silinir, API bayrağı kapanır', async () => {
  const ev = geciciEv('asama3-kaldir');
  yaz(anaYol(ev), { ...ANA, claude_yol: undefined });
  const { d, cagrilar } = sahteBaglam(ev);
  await I.ekle('claude-api', d);
  const a = oku(anaYol(ev)); a.api_isci_acik = true; yaz(anaYol(ev), a);
  const r = await I.kaldir('claude-api', d);
  assert.equal(r.durum, 'kaldirildi');
  assert.ok(!fs.existsSync(yuvaYol('api', ev)));
  assert.ok(fs.readdirSync(KIMLIK.kopruDizini('api', ev)).some(f => f.startsWith('ayar.json.kaldirildi-')));
  assert.ok(!oku(path.join(ev, 'roller.json')).baglantilar.some(b => b.id === 'Studyo-API'));
  assert.equal(oku(anaYol(ev)).api_isci_acik, false);
  assert.deepEqual(cagrilar.servis.at(-1), [KIMLIK.veriKoku(ev)]);
  assert.equal((await I.kaldir('claude-api', d)).durum, 'yok');
  await assert.rejects(I.kaldir('claude', d), e => e.kod === 'ana');
});

test('MCP kaydı: Gemini settings.json birleştirilir (yedek, kalan korunur, bozuk dosyaya yazılmaz)', () => {
  const ev = geciciEv('asama3-gemini-mcp');
  const dizin = KIMLIK.kopruDizini('gm', ev);
  const dosya = path.join(ev, '.gemini', 'settings.json');
  yaz(dosya, { theme: 'Koyu', mcpServers: { baska: { command: 'x' } } });
  const r = I.geminiMcpKaydet({ ev, dizin, node: '/n/node', ad: 'deneme-mcp', simdi: new Date('2026-11-30T10:00:00Z') });
  assert.equal(r.durum, 'eklendi');
  assert.ok(r.yedek && fs.existsSync(r.yedek));
  const o = oku(dosya);
  assert.equal(o.theme, 'Koyu');
  assert.deepEqual(o.mcpServers.baska, { command: 'x' });
  const t = o.mcpServers['deneme-mcp'];
  assert.equal(t.command, '/n/node');
  assert.deepEqual(t.args, [path.join(dizin, 'mcp', 'mcp.js')]);
  assert.equal(t.env.KOPRU_DIZIN, dizin);
  assert.equal(t.trust, true);
  assert.deepEqual(t.excludeTools, ['rutin_yaz', 'rutin_sil', 'kutuphane_yaz']);
  assert.equal(I.geminiMcpKaydet({ ev, dizin, ad: 'deneme-mcp' }).durum, 'var');
  yaz(dosya, '{ bozuk');
  assert.equal(I.geminiMcpKaydet({ ev, dizin, ad: 'deneme-mcp' }).durum, 'bozuk');
  assert.equal(fs.readFileSync(dosya, 'utf8'), '{ bozuk', 'bozuk dosyaya yazılmadı');
});

test('MCP kaydı: OpenCode yapılandırmasının "mcp" anahtarına birleştirilir (JSONC yorumları korunur)', () => {
  const ev = geciciEv('asama3-opencode-mcp');
  const dizin = KIMLIK.kopruDizini('oc', ev);
  assert.equal(I.opencodeAyarYolu(ev), path.join(ev, '.config', 'opencode', 'opencode.json'));
  const yeni = I.opencodeMcpKaydet({ ev, dizin, node: '/n/node', ad: 'deneme-mcp' });
  assert.equal(yeni.durum, 'eklendi');
  assert.deepEqual(oku(yeni.dosya).mcp['deneme-mcp'].command, ['/n/node', path.join(dizin, 'mcp', 'mcp.js')]);
  const jsonc = path.join(ev, '.config', 'opencode', 'opencode.jsonc');
  yaz(jsonc, '{\n  // benim ayarım\n  "theme": "x",\n  "mcp": { "baska": { "type": "local", "command": ["y"] } }\n}\n');
  const r = I.opencodeMcpKaydet({ ev, dizin, node: '/n/node', ad: 'deneme-mcp' });
  assert.equal(r.dosya, jsonc);
  assert.equal(r.durum, 'eklendi');
  const metin = fs.readFileSync(jsonc, 'utf8');
  assert.match(metin, /\/\/ benim ayarım/);
  const o = JSON.parse(require('./chrome-mcp-ayar').jsoncYorumTemizle(metin));
  assert.ok(o.mcp.baska && o.mcp['deneme-mcp'].enabled === true);
  assert.equal(o.mcp['deneme-mcp'].environment.KOPRU_DIZIN, dizin);
  assert.equal(I.opencodeMcpKaydet({ ev, dizin, ad: 'deneme-mcp' }).durum, 'var');
  yaz(jsonc, '{ "mcp": ');
  assert.equal(I.opencodeMcpKaydet({ ev, dizin, ad: 'deneme-mcp' }).durum, 'bozuk');
});

test('Codex onay politikası: kendi kipinde gorev_gonder onaysız ve KOPRU_GOREV geçirilir; bizimde değişmez', () => {
  const cx = require('./codex-ayar');
  const kendi = cx.mcpBolumu('/k/d', '/n/node', { kendi: true });
  assert.match(kendi, /tools\.gorev_gonder\]\napproval_mode = "approve"/);
  assert.match(kendi, /env_vars = \["KOPRU_GOREV"\]/);
  assert.ok(kendi.indexOf('env_vars') < kendi.indexOf('.env]'), 'env_vars ana tabloda');
  const bizim = cx.mcpBolumu('/k/d', '/n/node', { kendi: false });
  assert.doesNotMatch(bizim, /tools\.gorev_gonder\]/);
  assert.doesNotMatch(bizim, /env_vars/);
  assert.ok(!cx.ONAYSIZ_ARACLAR.includes('gorev_gonder'));
});

test('Kural B çalışma anı: OpenCode zincirine anthropic/* ve openai/* girmez, görev reddedilir', async () => {
  const oc = require('./opencode-arka');
  assert.equal(oc.abonelikModeliMi('anthropic/claude-x'), true);
  assert.equal(oc.abonelikModeliMi('openai/gpt-x'), true);
  assert.equal(oc.abonelikModeliMi('openrouter/openai/gpt-x'), false, 'OpenRouter anahtarla bağlanır');
  assert.equal(oc.abonelikModeliMi('opencode/big-pickle'), false);
  const z = oc.modelZinciri({ opencode_modeller: ['anthropic/claude-x', 'openai/gpt-x', 'opencode/big-pickle', 'groq/llama-x'] }, 'anthropic/claude-y');
  assert.ok(!z.some(m => /^(anthropic|openai)\//.test(m)), z.join(','));
  assert.ok(z.includes('opencode/big-pickle'));
  const guncellenen = [];
  const r = await oc.baslat({ g: { id: 'g-b1', model: 'openai/gpt-x' }, ayar: {}, dizin: geciciEv('asama3-kural-b-calisma'),
    istek: { gorevGuncelle: async (id, durum, rapor) => guncellenen.push([id, durum, rapor]) } });
  assert.equal(r.durum, 'reddedildi');
  assert.equal(guncellenen[0][1], 'reddedildi');
  assert.match(guncellenen[0][2], /openai\/gpt-x/);
});

test('OpenCode onay politikası: kendi kipinde rutin ve kütüphane yazma araçları kapalı; bizimde dosya aynı', () => {
  const oc = require('./opencode-arka');
  assert.equal(oc.izinYapilandirmasi(undefined, false, { kendi: false }).tools, undefined);
  const t = oc.izinYapilandirmasi(undefined, false, { kendi: true }).tools;
  const ad = KIMLIK.mcpAdi();
  assert.deepEqual(t, { [`${ad}_rutin_yaz`]: false, [`${ad}_rutin_sil`]: false, [`${ad}_kutuphane_yaz`]: false });
  assert.equal(oc.izinYapilandirmasi('anthropic/claude-x').small_model.startsWith('anthropic/'), false);
});
