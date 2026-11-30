'use strict';
// Madde 4: kendi kipinde kota okuması. Claude (.claude.json önbelleği) ve Codex (oturum günlükleri) mevcut yerel okumayla,
// yuva adları kurulu yuvaların cihaz adından; Gemini CLI "okunamadi" (bilinmiyor). Kural C: giriş dosyaları okunmaz.
// Geçici ev: gelistirme/ev/kota-kendi (uydurma veriler; gerçek ~/.codex, ~/.gemini, ~/.claude'a dokunulmaz).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const KIMLIK = require('../ortak/kimlik.cjs');

const EV_KOK = path.join(__dirname, '..', '..', 'bridg3-tanitim', 'gelistirme', 'ev');
const geciciEv = ad => {
  const kok = fs.existsSync(EV_KOK) ? EV_KOK : path.join(__dirname, '.ev-deneme');
  const d = path.join(kok, ad);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(d, { recursive: true });
  return d;
};
async function kendiKipinde(fn) {
  const eski = process.env.BRIDG3_KIP;
  process.env.BRIDG3_KIP = 'kendi'; KIMLIK.sifirla();
  try { return await fn(); } finally { if (eski === undefined) delete process.env.BRIDG3_KIP; else process.env.BRIDG3_KIP = eski; KIMLIK.sifirla(); }
}
const SIMDI = 1_800_000_000_000, DK = 60000, SA = 60 * DK;
const iso = an => new Date(an).toISOString();
const yaz = (dosya, veri) => { fs.mkdirSync(path.dirname(dosya), { recursive: true }); fs.writeFileSync(dosya, typeof veri === 'string' ? veri : JSON.stringify(veri)); };

test('kendi kipi: Claude ve Codex yerel günlükten, Gemini CLI bilinmiyor; adlar yuva cihazından; giriş dosyası okunmaz', async () => {
  const ev = geciciEv('kota-kendi');
  await kendiKipinde(async () => {
    const ko = require('./kota-oku');
    yaz(path.join(KIMLIK.veriKoku(ev), 'ayar.json'), { cihaz: 'Studyo' });
    yaz(path.join(KIMLIK.kopruDizini('cx', ev), 'ayar.json'), { cihaz: 'Studyo-CX', tur: 'codex' });
    yaz(path.join(KIMLIK.kopruDizini('gm', ev), 'ayar.json'), { cihaz: 'Studyo-GM', tur: 'gemini' });
    yaz(path.join(ev, '.claude.json'), { cachedUsageUtilization: { fetchedAtMs: SIMDI - DK, utilization: {
      five_hour: { utilization: 40, resets_at: iso(SIMDI + 2 * SA) }, seven_day: { utilization: 55, resets_at: iso(SIMDI + 3 * 24 * SA) } } } });
    fs.mkdirSync(path.join(ev, '.claude'), { recursive: true });
    const rl = { primary: { used_percent: 23.5, window_minutes: 300, resets_at: (SIMDI + SA) / 1000 },
      secondary: { used_percent: 41, window_minutes: 10080, resets_at: (SIMDI + 4 * 24 * SA) / 1000 } };
    yaz(path.join(ev, '.codex', 'sessions', '2027', '01', '15', 'rollout-a.jsonl'),
      JSON.stringify({ timestamp: iso(SIMDI - DK), type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: rl } }) + '\n');
    // Giriş dosyaları (uydurma): okunmamalı.
    const giris = [path.join(ev, '.codex', 'auth.json'), path.join(ev, '.gemini', 'oauth_creds.json'), path.join(ev, '.claude', '.credentials.json')];
    for (const g of giris) yaz(g, { sahte: true });
    const okunan = [];
    const eskiOku = fs.readFileSync;
    fs.readFileSync = function (f, ...r) { if (giris.includes(String(f))) okunan.push(String(f)); return eskiOku.call(this, f, ...r); };
    try {
      const h = ko.varsayilanHesaplar({ ev, ortam: {}, platform: 'darwin', kendi: true });
      assert.equal(h.claude.length, 1);
      assert.equal(h.claude[0].hesap, 'Studyo');
      assert.equal(h.codex.hesap, 'Studyo-CX');
      assert.equal(h.codex.dizin, path.join(ev, '.codex'));
      assert.deepEqual(h.gemini, { hesap: 'Studyo-GM' });
      const k = await ko.oku({ hesaplar: { claude: h.claude, codex: h.codex, gemini: h.gemini, opencode: [] }, simdi: SIMDI });
      assert.deepEqual(k.map(x => [x.hesap, x.pencere || null, x.yuzde ?? null, x.durum || null]), [
        ['Studyo', '5s', 40, null], ['Studyo', 'hafta', 55, null],
        ['Studyo-CX', '5s', 23.5, null], ['Studyo-CX', 'hafta', 41, null],
        ['Studyo-GM', null, null, 'okunamadi']]);
      assert.deepEqual(okunan, []);
    } finally { fs.readFileSync = eskiOku; }
  });
});

test('kendi kipi: Codex / Gemini yuvası kurulu değilse sabit adla (Mac-CX, Mac-GM) hesap uydurulmaz', async () => {
  const ev = geciciEv('kota-kendi-bos');
  await kendiKipinde(async () => {
    const ko = require('./kota-oku');
    yaz(path.join(KIMLIK.veriKoku(ev), 'ayar.json'), { cihaz: 'Studyo' });
    const h = ko.varsayilanHesaplar({ ev, ortam: {}, platform: 'darwin', kendi: true });
    assert.equal(h.codex, null);
    assert.equal(h.gemini, null);
    assert.equal(h.claude[0].hesap, 'Studyo');
  });
});

test('kendi kipi: kotası bilinmeyen işçi elle sınırla (isci_sinirlari) sayaçtan değerlendirilir', () => {
  const G = require('./kural-e');
  const sayac = { 'Studyo-GM': [SIMDI - DK, SIMDI - 2 * DK] };
  const o = G.elleOlcumler({ isci_sinirlari: { 'Studyo-GM': { gunluk: 4, haftalik: 10 } } }, sayac, ['Studyo-GM'], SIMDI);
  assert.deepEqual(o.map(x => [x.hesap, x.pencere, x.yuzde, x.kaynak]), [['Studyo-GM', 'gun', 50, 'elle'], ['Studyo-GM', 'hafta', 20, 'elle']]);
});
