require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// Kota okuma: node --test yerel/kota-oku.test.js
// Uydurma örnek girdiler (gerçek hesap kimliği, belirteç ya da kişisel veri yok); dosyalar geçici dizinde.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ko = require('./kota-oku');

const SIMDI = 1_800_000_000_000;
const DK = 60000, SA = 60 * DK;
const iso = an => new Date(an).toISOString();

// .claude.json → cachedUsageUtilization biçimi (alanlar Claude Code'un önbelleğinden; değerler uydurma).
const onbellek = (z, ek = {}) => ({ cachedUsageUtilization: { fetchedAtMs: z, utilization: {
  five_hour: { utilization: 40, resets_at: iso(SIMDI + 2 * SA) },
  seven_day: { utilization: 55, resets_at: iso(SIMDI + 3 * 24 * SA) },
  seven_day_opus: null, seven_day_sonnet: null, ...ek } } });

test('Claude: pencere başına en taze kaynak seçilir; ölçüm yüzdesi 0-100', () => {
  const adaylar = ko.claudeAdaylari({
    claudeJson: onbellek(SIMDI - 2 * SA),
    oranDosya: { zaman: SIMDI - 5 * DK, pencereler: { five_hour: { yuzde: 62, sifirlanma: SIMDI + SA } } },
    limitDosya: { zaman: SIMDI - 50 * DK, rate_limits: { five_hour: { used_percentage: 58.4, resets_at: (SIMDI + SA) / 1000 }, seven_day: { used_percentage: 57, resets_at: (SIMDI + 3 * 24 * SA) / 1000 } } },
  });
  const k = ko.claudeKayitlari('Mac', adaylar, SIMDI);
  const bes = k.find(x => x.pencere === '5s'), hafta = k.find(x => x.pencere === 'hafta' && !x.kapsam);
  assert.deepEqual(bes, { hesap: 'Mac', kaynak: 'rate_limit_event', pencere: '5s', yuzde: 62, sifirlanma: SIMDI + SA, okunma: SIMDI - 5 * DK, tahmini: false });
  assert.deepEqual(hafta, { hesap: 'Mac', kaynak: 'durum-satiri', pencere: 'hafta', yuzde: 57, sifirlanma: SIMDI + 3 * 24 * SA, okunma: SIMDI - 50 * DK, tahmini: true }, '30 dk\'dan eski: tahmini');
  assert.ok(!k.some(x => x.hata));
});

test('Claude: model başına haftalık (limits weekly_scoped, yoksa seven_day_opus/sonnet)', () => {
  const kapsamli = ko.claudeAdaylari({ claudeJson: onbellek(SIMDI, { limits: [
    { kind: 'session', percent: 40 },
    { kind: 'weekly_scoped', percent: 12, resets_at: iso(SIMDI + SA), scope: { model: { id: null, display_name: 'Opus' } } }] } ) });
  assert.deepEqual(kapsamli.filter(a => a.kapsam).map(a => [a.kapsam, a.yuzde]), [['Opus', 12]]);
  const eski = ko.claudeAdaylari({ claudeJson: onbellek(SIMDI, { seven_day_sonnet: { utilization: 33.6, resets_at: iso(SIMDI + SA) } }) });
  assert.deepEqual(eski.filter(a => a.kapsam).map(a => [a.kapsam, a.yuzde]), [['Sonnet', 34]]);
});

test('Claude: sıfırlanması geçmiş pencere %0 tahmini; eksik pencere hata kaydı', () => {
  const adaylar = ko.claudeAdaylari({ claudeJson: { cachedUsageUtilization: { fetchedAtMs: SIMDI - 30 * SA, utilization: {
    five_hour: { utilization: 90, resets_at: iso(SIMDI - 25 * SA) }, seven_day: null } } } });
  const k = ko.claudeKayitlari('Mac-2', adaylar, SIMDI);
  assert.deepEqual(k[0], { hesap: 'Mac-2', kaynak: 'claude.json', pencere: '5s', yuzde: 0, sifirlanma: null, okunma: SIMDI - 30 * SA, tahmini: true });
  assert.equal(k[1].hesap, 'Mac-2');
  assert.equal(k[1].pencere, 'hafta');
  assert.match(k[1].hata, /ölçümü yok/);
  assert.deepEqual(ko.claudeKayitlari('X', [], SIMDI).map(x => x.pencere), ['5s', 'hafta']);
});

// Codex rollout-*.jsonl satırları (alan adları Codex CLI'nın token_count olayından; değerler uydurma).
const tc = (zaman, rl) => JSON.stringify({ timestamp: iso(zaman), type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: rl } });
const RL = { limit_id: 'codex', primary: { used_percent: 23.5, window_minutes: 300, resets_at: (SIMDI + SA) / 1000 },
  secondary: { used_percent: 41, window_minutes: 10080, resets_at: (SIMDI + 4 * 24 * SA) / 1000 }, plan_type: 'plus' };

test('Codex: son rate_limits\'li token_count olayı; pencere türü window_minutes\'tan', () => {
  const metin = [tc(SIMDI - 20 * DK, { ...RL, primary: { ...RL.primary, used_percent: 5 } }), tc(SIMDI - 2 * DK, RL),
    JSON.stringify({ type: 'event_msg', payload: { type: 'agent_message' } }), tc(SIMDI - DK, null), '{bozuk'].join('\n');
  const k = ko.codexAyristir(metin, 'Mac-CX', SIMDI);
  assert.deepEqual(k, [
    { hesap: 'Mac-CX', kaynak: 'codex-gunluk', pencere: '5s', kapsam: 'primary', yuzde: 23.5, sifirlanma: SIMDI + SA, okunma: SIMDI - 2 * DK, tahmini: false },
    { hesap: 'Mac-CX', kaynak: 'codex-gunluk', pencere: 'hafta', kapsam: 'secondary', yuzde: 41, sifirlanma: SIMDI + 4 * 24 * SA, okunma: SIMDI - 2 * DK, tahmini: false },
  ]);
  const ay = ko.codexAyristir(tc(SIMDI, { primary: { used_percent: 15, window_minutes: 43200, resets_at: (SIMDI + SA) / 1000 }, secondary: null }), 'Mac-CX', SIMDI);
  assert.deepEqual(ay.map(x => [x.pencere, x.yuzde]), [['ay', 15]]);
  assert.equal(ko.codexAyristir('', 'Mac-CX', SIMDI), null);
  assert.equal(ko.pencereAdi(90), '90dk');
});

test('Gemini CLI: kota okunamaz, tek kayıt "okunamadi" (bilinmiyor)', () => {
  assert.deepEqual(ko.geminiKayitlari('Mac-GM'), [{ hesap: 'Mac-GM', durum: 'okunamadi', hata: 'okunamadı', yuzde: null }]);
});

test('oku: geçici dizindeki sahte dosyalardan uçtan uca; tablo yazdırılır', async () => {
  const ev = fs.mkdtempSync(path.join(os.tmpdir(), 'kota-oku-'));
  try {
    const c1 = path.join(ev, '.claude'), cx = path.join(ev, '.codex');
    fs.mkdirSync(c1);
    fs.writeFileSync(path.join(ev, '.claude.json'), JSON.stringify(onbellek(SIMDI - DK)));
    const gun = path.join(cx, 'sessions', '2027', '01', '15');
    fs.mkdirSync(gun, { recursive: true });
    fs.writeFileSync(path.join(gun, 'rollout-a.jsonl'), tc(SIMDI - DK, RL) + '\n');
    const hesaplar = { claude: [{ hesap: 'Mac', dizin: c1, claudeJson: path.join(ev, '.claude.json') },
      { hesap: 'Mac-2', dizin: path.join(ev, 'yok'), claudeJson: path.join(ev, 'yok', '.claude.json') }],
    codex: { hesap: 'Mac-CX', dizin: cx }, gemini: { hesap: 'Mac-GM' } };
    const k = await ko.oku({ hesaplar, simdi: SIMDI });
    assert.deepEqual(k.map(x => [x.hesap, x.pencere || null, x.hata ? 'hata' : x.yuzde]), [
      ['Mac', '5s', 40], ['Mac', 'hafta', 55], ['Mac-2', '5s', 'hata'], ['Mac-2', 'hafta', 'hata'],
      ['Mac-CX', '5s', 23.5], ['Mac-CX', 'hafta', 41], ['Mac-GM', null, 'hata']]);
    const t = ko.tablo(k, SIMDI);
    assert.match(t, /^Hesap\s+Pencere/);
    assert.match(t, /Mac-CX\s+hafta\s+secondary\s+%41/);
    // Günlük bulunamayan Codex dizini
    const yok = await ko.oku({ hesaplar: { codex: { hesap: 'Mac-CX', dizin: path.join(ev, 'yok') } }, simdi: SIMDI });
    assert.match(yok[0].hata, /rate_limits bulunamadı/);

    // Mac-OC günlük sayaç penceresi ("Mac-OC" "gun")
    const ocDizin = path.join(ev, '.cihaz-koprusu-oc');
    const oc = require('./opencode-arka');
    oc.sayacArtir(ocDizin, 'openrouter/thinkingmachines/inkling-small:free', SIMDI);
    oc.sayacArtir(ocDizin, 'groq/llama-3.3-70b', SIMDI);
    const ocKayit = await ko.oku({ hesaplar: { opencode: { hesap: 'Mac-OC', dizin: ocDizin } }, simdi: SIMDI });
    assert.equal(ocKayit.length, 1);
    assert.equal(ocKayit[0].hesap, 'Mac-OC');
    assert.equal(ocKayit[0].pencere, 'gun');
    assert.equal(ocKayit[0].istekSayisi, 1);
    assert.equal(ocKayit[0].toplamIstek, 2);
    assert.deepEqual(ocKayit[0].saglayicilar, { openrouter: 1, groq: 1 });
    assert.match(ko.tablo(ocKayit, SIMDI), /Mac-OC\s+gun/);
  } finally { fs.rmSync(ev, { recursive: true, force: true }); }
});

test('Windows senaryosu (path.win32, ev = C:\\Users\\ornek): hesap adları ayar.json\'dan gelir, kurulu olmayan Codex/OpenCode satırı üretilmez, Gemini okunamazsa "okunamadı" döner', async () => {
  const winEv = 'C:\\Users\\ornek';
  const wp = path.win32;
  const ayar1 = wp.join(winEv, '.cihaz-koprusu', 'ayar.json');
  const ayar2 = wp.join(winEv, '.cihaz-koprusu-2', 'ayar.json');
  const ayarGm = wp.join(winEv, '.cihaz-koprusu-gm', 'ayar.json');
  const dosyalar = new Map([
    [ayar1, JSON.stringify({ cihaz: 'Win' })],
    [ayar2, JSON.stringify({ cihaz: 'Win-2' })],
    [ayarGm, JSON.stringify({ cihaz: 'Win-GM' })],
  ]);
  const sahteFs = {
    existsSync: p => dosyalar.has(p) || p === wp.join(winEv, '.claude') || p === wp.join(winEv, '.claude-ikinci') || p === wp.join(winEv, '.gemini'),
    readFileSync: p => {
      if (!dosyalar.has(p)) throw new Error('ENOENT');
      return dosyalar.get(p);
    },
  };

  const h = ko.varsayilanHesaplar(winEv, {}, { platform: 'win32', fs: sahteFs });
  assert.deepEqual(h.claude, [
    { hesap: 'Win', dizin: 'C:\\Users\\ornek\\.claude', claudeJson: 'C:\\Users\\ornek\\.claude.json' },
    { hesap: 'Win-2', dizin: 'C:\\Users\\ornek\\.claude-ikinci', claudeJson: 'C:\\Users\\ornek\\.claude-ikinci\\.claude.json' },
  ]);
  assert.equal(h.codex, null, 'Windows\'ta .codex yokken Codex hesabı null olmalı');
  assert.deepEqual(h.opencode, [], 'Windows\'ta OpenCode kurulu değilken boş dizi olmalı');
  assert.deepEqual(h.gemini, { hesap: 'Win-GM' });

  // Geçici dizinde Windows hesaplarıyla oku() testi: Codex ve OpenCode satırı hiç çıkmaz, Gemini "okunamadı" döner
  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'kota-win-'));
  try {
    const c1 = path.join(gecici, '.claude'), c2 = path.join(gecici, '.claude-ikinci');
    fs.mkdirSync(c1);
    fs.mkdirSync(c2);
    fs.writeFileSync(path.join(gecici, '.claude.json'), JSON.stringify(onbellek(SIMDI - DK)));
    fs.writeFileSync(path.join(c2, '.claude.json'), JSON.stringify(onbellek(SIMDI - 2 * DK, {
      five_hour: { utilization: 25, resets_at: iso(SIMDI + 2 * SA) },
      seven_day: { utilization: 50, resets_at: iso(SIMDI + 4 * 24 * SA) },
    })));
    const winHesaplar = {
      claude: [
        { hesap: 'Win', dizin: c1, claudeJson: path.join(gecici, '.claude.json') },
        { hesap: 'Win-2', dizin: c2, claudeJson: path.join(c2, '.claude.json') },
      ],
      codex: h.codex,
      gemini: h.gemini,
      opencode: h.opencode,
    };
    const kayitlar = await ko.oku({ hesaplar: winHesaplar, simdi: SIMDI });
    assert.deepEqual(kayitlar.map(x => [x.hesap, x.pencere || null, x.durum || x.yuzde]), [
      ['Win', '5s', 40],
      ['Win', 'hafta', 55],
      ['Win-2', '5s', 25],
      ['Win-2', 'hafta', 50],
      ['Win-GM', null, 'okunamadi'],
    ]);
    assert.ok(!kayitlar.some(x => x.hesap === 'Mac-CX' || x.hesap === 'Win-CX' || x.hesap === 'Mac-OC'), 'kurulu olmayan araç satırı yok');
    const winAg = kayitlar.find(x => x.hesap === 'Win-GM');
    assert.equal(winAg.hata, 'okunamadı');
    const t = ko.tablo(kayitlar, SIMDI);
    assert.match(t, /Win-GM.*okunamadı/);
    assert.doesNotMatch(t, /hata:/, 'Windows Gemini okunamadığında "hata:" satırı yerine "okunamadı" gösterilir');
  } finally {
    fs.rmSync(gecici, { recursive: true, force: true });
  }
});
