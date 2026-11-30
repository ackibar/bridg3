const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const motor = require('../ana/motor');
const altAjan = require('../ana/alt-ajan');
const oturumlar = require('../ana/oturumlar');
const { olayMedyasi } = require('../ana/medya-secim');

const yukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'alt-ajan-karti.js')).href);
const geciciler = [];
test.after(() => geciciler.forEach(d => fs.rmSync(d, { recursive: true, force: true })));
const gecici = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'alt-ajan-'))); geciciler.push(d); return d; };

const AGENT = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_A', name: 'Agent', input: { subagent_type: 'Explore', description: 'Kodu tara', model: 'sonnet', prompt: 'Şunu bul', run_in_background: false } }] } };
const sozluk = { 'masaustu.altajan.sn': '{n} sn', 'masaustu.altajan.dk_sn': '{n} dk {s} sn', 'masaustu.altajan.arac_sayisi': '{n} araç', 'masaustu.altajan.istem': 'İstem',
  'masaustu.altajan.tamamini_goster': 'Tamamını göster', 'masaustu.altajan.kisalt': 'Kısalt', 'masaustu.altajan.adimlar': 'Adımlar', 'masaustu.altajan.adim_yok': 'yok',
  'masaustu.altajan.arka_bilgi': 'arka', 'masaustu.altajan.sonuc': 'Sonuç', 'masaustu.altajan.durum_calisiyor': 'çalışıyor', 'masaustu.altajan.durum_arka': 'arka planda',
  'masaustu.altajan.durum_bitti': 'bitti', 'masaustu.altajan.durum_hata': 'hata', 'masaustu.altajan.durum_durdu': 'yarıda kaldı' };
const t = (k, v = {}) => (sozluk[k] || k).replace(/\{(\w+)\}/g, (_, a) => v[a]);

test('cevir: Agent aracı künyeyle gelir; parent_tool_use_id olan satırlar ana karta (ust) bağlanır', () => {
  const [arac] = motor.cevir(AGENT);
  assert.deepEqual(arac.alt, { tip: 'Explore', aciklama: 'Kodu tara', model: 'sonnet', istem: 'Şunu bul', arka: false });
  const ic = motor.cevir({ type: 'assistant', parent_tool_use_id: 'toolu_A', message: { content: [{ type: 'text', text: 'bakıyorum' }, { type: 'tool_use', id: 'toolu_B', name: 'Read', input: { file_path: '/a/b.js' } }] } });
  assert.deepEqual(ic, [{ tur: 'alt-metin', ust: 'toolu_A', metin: 'bakıyorum' }, { tur: 'alt-arac', ust: 'toolu_A', id: 'toolu_B', ad: 'Read', ozet: 'Read: /a/b.js' }]);
  const sonuc = motor.cevir({ type: 'user', parent_tool_use_id: 'toolu_A', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_B', content: 'dosya içeriği', is_error: false }] } });
  assert.deepEqual(sonuc, [{ tur: 'alt-arac-sonuc', ust: 'toolu_A', id: 'toolu_B', hata: false, metin: 'dosya içeriği' }]);
});

test('cevir: alt ajanın istemi, akan metni ve sidechain satırı ana akışa sızmaz', () => {
  assert.deepEqual(motor.cevir({ type: 'user', parent_tool_use_id: 'toolu_A', message: { content: [{ type: 'text', text: 'alt ajana verilen istem' }] } }), []);
  assert.deepEqual(motor.cevir({ type: 'stream_event', parent_tool_use_id: 'toolu_A', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'x' } } }), []);
  assert.deepEqual(motor.cevir({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'x' }] } }), []);
  assert.equal(motor.cevir({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'x' } } })[0].tur, 'parca');
});

test('cevir: Agent sonucu süre, araç sayısı, model ve arka plan bilgisini taşır; arka plan bitişi bildirimden gelir', () => {
  const [s] = motor.cevir({ type: 'user', tool_use_result: { status: 'completed', agentId: 'a1', totalDurationMs: 90159, totalToolUseCount: 13, resolvedModel: 'claude-sonnet-5-5' }, message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_A', content: [{ type: 'text', text: 'özet' }] }] } });
  assert.deepEqual(s.alt, { durum: 'bitti', sure: 90159, arac: 13, model: 'claude-sonnet-5-5', ajan: 'a1' });
  const [b] = motor.cevir({ type: 'user', toolUseResult: { isAsync: true, status: 'async_launched', agentId: 'a2' }, message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_A', content: 'launched' }] } });
  assert.equal(b.alt.durum, 'arka');
  assert.deepEqual(motor.cevir({ type: 'user', message: { content: '<task-notification>\n<task-id>x</task-id>\n<tool-use-id>toolu_A</tool-use-id>\n<status>completed</status>\n<summary>Bitti</summary>\n</task-notification>' } }),
    [{ tur: 'alt-bitti', id: 'toolu_A', durum: 'bitti', ozet: 'Bitti' }]);
  assert.deepEqual(motor.cevir({ type: 'system', subtype: 'task_notification', tool_use_id: 'toolu_A', status: 'failed', summary: 'patladı' }),
    [{ tur: 'alt-bitti', id: 'toolu_A', durum: 'hata', ozet: 'patladı' }]);
});

// --- Geçmişten yükleme ---
function oturumKur({ meta = true, arka = false, sonYanit = true } = {}) {
  const kok = gecici();
  const proje = path.join(kok, 'projects', '-p'); const id = 'oturum-1';
  fs.mkdirSync(path.join(proje, id, 'subagents'), { recursive: true });
  const ana = [
    { type: 'user', message: { role: 'user', content: 'merhaba' } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_A', name: 'Agent', input: { subagent_type: 'Explore', description: 'Tara', prompt: 'P', run_in_background: arka } }] } },
    { type: 'user', toolUseResult: arka ? { isAsync: true, status: 'async_launched', agentId: 'abc' } : { status: 'completed', agentId: 'abc', totalDurationMs: 5000, totalToolUseCount: 1 }, message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_A', content: [{ type: 'text', text: 'sonuç metni' }] }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'tamam' }] } },
  ];
  fs.writeFileSync(path.join(proje, `${id}.jsonl`), ana.map(o => JSON.stringify(o)).join('\n') + '\n');
  const alt = [
    { type: 'user', isSidechain: true, agentId: 'abc', timestamp: '2026-10-20T10:00:00.000Z', message: { role: 'user', content: 'P' } },
    { type: 'assistant', isSidechain: true, agentId: 'abc', timestamp: '2026-10-20T10:00:02.000Z', message: { content: [{ type: 'text', text: 'önce okurum' }, { type: 'tool_use', id: 'toolu_B', name: 'Read', input: { file_path: '/x/a.png' } }] } },
    { type: 'user', isSidechain: true, agentId: 'abc', timestamp: '2026-10-20T10:00:03.000Z', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_B', content: 'resim: /x/a.png' }] } },
    ...(sonYanit ? [{ type: 'assistant', isSidechain: true, agentId: 'abc', timestamp: '2026-10-20T10:00:10.000Z', message: { content: [{ type: 'text', text: 'son rapor' }] } }] : []),
  ];
  fs.writeFileSync(path.join(proje, id, 'subagents', 'agent-abc.jsonl'), alt.map(o => JSON.stringify(o)).join('\n') + '\n');
  if (meta) fs.writeFileSync(path.join(proje, id, 'subagents', 'agent-abc.meta.json'), JSON.stringify({ agentType: 'Explore', description: 'Tara', toolUseId: 'toolu_A' }));
  return { dizin: path.join(kok, 'projects'), id };
}

test('gecmis: alt ajan adımları subagents/ dökümünden Agent kartına eklenir (meta.toolUseId ile eşleşir)', () => {
  const { dizin, id } = oturumKur();
  const turler = oturumlar.gecmis(id, { dizin }).olaylar.map(e => e.tur);
  assert.deepEqual(turler, ['ben', 'arac', 'alt-metin', 'alt-arac', 'alt-arac-sonuc', 'alt-metin', 'arac-sonuc', 'metin']);
  const o = oturumlar.gecmis(id, { dizin }).olaylar;
  assert.ok(o.filter(e => e.tur.startsWith('alt-')).every(e => e.ust === 'toolu_A'));
  assert.equal(o.find(e => e.tur === 'alt-arac').ozet, 'Read: /x/a.png');
});

test('gecmis: meta.json yoksa ana dökümdeki Agent sonucunun agentId\'siyle eşleşir; alt ajan dizini yoksa ana akış aynen gelir', () => {
  const { dizin, id } = oturumKur({ meta: false });
  assert.ok(oturumlar.gecmis(id, { dizin }).olaylar.some(e => e.tur === 'alt-arac' && e.ust === 'toolu_A'));
  fs.rmSync(path.join(dizin, '-p', id), { recursive: true });
  assert.deepEqual(oturumlar.gecmis(id, { dizin }).olaylar.map(e => e.tur), ['ben', 'arac', 'arac-sonuc', 'metin']);
});

test('gecmis: arka plan ajanı bitmişse alt-bitti sonuçla, yarıda kalmışsa durdu olarak gelir', () => {
  const a = oturumKur({ arka: true });
  const bitti = oturumlar.gecmis(a.id, { dizin: a.dizin }).olaylar.find(e => e.tur === 'alt-bitti');
  assert.deepEqual(bitti, { tur: 'alt-bitti', id: 'toolu_A', durum: 'bitti', sure: 10000, arac: 1, metin: 'son rapor' });
  const b = oturumKur({ arka: true, sonYanit: false });
  assert.equal(oturumlar.gecmis(b.id, { dizin: b.dizin }).olaylar.find(e => e.tur === 'alt-bitti').durum, 'durdu');
});

// --- Medya sızmaması ---
test('medya: alt ajan olayları ve Agent sonucu medya kartı üretmez; ana asistanın kendi metni üretir', () => {
  const kok = gecici();
  const resim = path.join(kok, 'uretilen.png'); fs.writeFileSync(resim, 'x');
  const sec = { gosterilen: new Set(), turBaslangic: Date.now() - 1000, ev: kok, kokler: [kok] };
  const metin = `ürettim: ${resim}`;
  for (const e of [{ tur: 'alt-arac-sonuc', ust: 'A', id: 'B', metin }, { tur: 'alt-metin', ust: 'A', metin }, { tur: 'alt-bitti', id: 'A', metin }]) assert.deepEqual(olayMedyasi(e, sec), []);
  const ids = new Set();
  altAjan.isaretle(motor.cevir(AGENT)[0], ids);
  const sonuc = altAjan.isaretle({ tur: 'arac-sonuc', id: 'toolu_A', metin }, ids);
  assert.equal(sonuc.altAjan, true);
  assert.deepEqual(olayMedyasi(sonuc, sec), []);
  assert.equal(olayMedyasi({ tur: 'arac-sonuc', id: 'baska', metin }, { ...sec, gosterilen: new Set() }).length, 1); // sıradan araç sonucu eskisi gibi
  assert.equal(olayMedyasi({ tur: 'metin', metin }, { ...sec, gosterilen: new Set() }).length, 1);
});

// --- Kart durumu ve katlanma ---
test('kart: olaylarla dolar; araç sayısı, süre ve durum güncellenir; biten kart arka plana dönmez', async () => {
  const { yeniKart, kartUygula, aracSayisi, sureMetni, kartBitti } = await yukle();
  const k = yeniKart(motor.cevir(AGENT)[0], 1000);
  assert.equal(k.durum, 'calisiyor');
  kartUygula(k, { tur: 'alt-arac', ust: 'toolu_A', id: 'B', ad: 'Read', ozet: 'Read: /a' }, 2000);
  kartUygula(k, { tur: 'alt-metin', ust: 'toolu_A', metin: 'düşünce' }, 2000);
  kartUygula(k, { tur: 'alt-arac-sonuc', ust: 'toolu_A', id: 'B', hata: true, metin: 'yok' }, 3000);
  assert.deepEqual([aracSayisi(k), k.ogeler[0].durum, k.ogeler[0].cikti], [1, 'hata', 'yok']);
  assert.equal(sureMetni(k, t, 66000), '1 dk 5 sn');
  kartUygula(k, { tur: 'arac-sonuc', id: 'toolu_A', hata: false, metin: 'bitti raporu', alt: { durum: 'bitti', sure: 4000, arac: 1, model: 'claude-sonnet-5-5' } }, 5000);
  assert.deepEqual([k.durum, k.sonuc, kartBitti(k), sureMetni(k, t)], ['bitti', 'bitti raporu', true, '4 sn']);
  kartUygula(k, { tur: 'arac-sonuc', id: 'toolu_A', alt: { durum: 'arka' } }, 6000);
  assert.equal(k.durum, 'bitti');
});

test('kart: arka plan ajanı "arka planda" gösterir, bildirim gelince biter', async () => {
  const { yeniKart, kartUygula, kartHtml } = await yukle();
  const e = motor.cevir({ ...AGENT, message: { content: [{ ...AGENT.message.content[0], input: { ...AGENT.message.content[0].input, run_in_background: true } }] } })[0];
  const k = yeniKart(e, 0);
  kartUygula(k, { tur: 'arac-sonuc', id: 'toolu_A', metin: 'Async agent launched', alt: { durum: 'arka' } }, 10);
  assert.equal(k.durum, 'arka');
  assert.equal(k.sonuc, '', 'başlatma iletisi sonuç sayılmaz');
  assert.match(kartHtml(k, t, 10), /arka planda/);
  kartUygula(k, { tur: 'alt-bitti', id: 'toolu_A', durum: 'bitti', ozet: 'Rapor hazır' }, 20);
  assert.deepEqual([k.durum, k.sonuc], ['bitti', 'Rapor hazır']);
});

test('kart: başlıkta tür, açıklama, model, durum, süre ve araç sayısı; kapalıyken gövde yok, açılınca istem/adımlar/sonuç; HTML kaçışlı', async () => {
  const { yeniKart, kartUygula, kartHtml, katla } = await yukle();
  const k = yeniKart({ id: 'toolu_A', alt: { tip: 'Explore', aciklama: 'Kodu <tara>', model: 'claude-sonnet-5-5', istem: 'Şunu bul', arka: false } }, 0);
  kartUygula(k, { tur: 'alt-arac', ust: 'toolu_A', id: 'B', ad: 'Bash', ozet: 'Bash: ls "x"' });
  const kapali = kartHtml(k, t, 3000);
  for (const s of ['Explore', 'Kodu &lt;tara&gt;', 'sonnet-5-5', 'çalışıyor', '3 sn', '1 araç']) assert.ok(kapali.includes(s), s);
  assert.ok(!kapali.includes('alt-govde'));
  katla(k);
  const acik = kartHtml(k, t, 3000);
  assert.ok(acik.includes('alt-govde') && acik.includes('Şunu bul') && acik.includes('Bash: ls &quot;x&quot;'));
});

test('kart: uzun istem kısaltılır, "tamamını göster" ile açılır; açık kart canlı güncellemede açık kalır', async () => {
  const { altKartYoneticisi, ISTEM_KISA } = await yukle();
  const uzun = 'x'.repeat(ISTEM_KISA + 500);
  const el = { innerHTML: '', dataset: {} };
  const y = altKartYoneticisi({ ekle: () => el, t, aralik: null });
  y.ac({ id: 'toolu_A', alt: { tip: 'general-purpose', aciklama: 'a', istem: uzun } });
  const hedef = (sec, id = 'toolu_A') => ({ closest: s => (s === '.alt-kart' ? { dataset: { altId: id } } : s === sec ? {} : null) });
  assert.equal(y.tikla(hedef('[data-alt-katla]')), true); // aç
  assert.ok(el.innerHTML.includes('data-alt-istem') && !el.innerHTML.includes(uzun));
  y.tikla(hedef('[data-alt-istem]'));
  assert.ok(el.innerHTML.includes(uzun) && el.innerHTML.includes('Kısalt'));
  assert.equal(y.olay({ tur: 'alt-arac', ust: 'toolu_A', id: 'B', ad: 'Read', ozet: 'Read: /z' }), true);
  assert.ok(el.innerHTML.includes('alt-govde') && el.innerHTML.includes('Read: /z'), 'güncelleme açık kartı kapatmaz');
  y.tikla(hedef('[data-alt-katla]')); // kapat
  assert.ok(!el.innerHTML.includes('alt-govde'));
  assert.equal(y.tikla(hedef('[data-alt-katla]', 'baska')), false);
  assert.equal(y.olay({ tur: 'alt-metin', ust: 'bilinmeyen', metin: 'x' }), false);
  y.turBitti();
  assert.ok(el.innerHTML.includes('bitti'));
});

test('altGecmis: büyük alt ajan dökümünde yalnız son 256 KB okunur (hafiflik m.8)', () => {
  const d = gecici(), f = path.join(d, 'agent-buyuk.jsonl');
  const erken = { type: 'assistant', timestamp: '2026-10-20T10:00:00Z', message: { content: [{ type: 'text', text: 'ERKEN-ADIM' }] } };
  const dolgu = Array.from({ length: 6000 }, () => JSON.stringify({ type: 'user', timestamp: '2026-10-20T10:01:00Z', message: { content: 'dolgu '.repeat(20) } })).join('\n');
  const gec = { type: 'assistant', timestamp: '2026-10-20T11:00:00Z', message: { content: [{ type: 'text', text: 'SON-ADIM' }] } };
  fs.writeFileSync(f, `${JSON.stringify(erken)}\n${dolgu}\n${JSON.stringify(gec)}\n`);
  assert.ok(fs.statSync(f).size > 256 * 1024, 'döküm kırpma sınırından büyük');
  const oku = fs.readSync; let basla = Infinity;
  fs.readSync = function (fd, b, o, n, pos) { basla = Math.min(basla, pos); return oku.call(this, fd, b, o, n, pos); };
  try {
    const g = altAjan.altGecmis(f, 'toolu_A', motor.aracOzeti);
    assert.ok(basla > 0, 'dosyanın başına kadar okunmaz');
    assert.match(g.metin, /SON-ADIM/);
    assert.ok(!JSON.stringify(g.olaylar).includes('ERKEN-ADIM'), 'kırpılan eski adımlar gelmez');
  } finally { fs.readSync = oku; }
});
