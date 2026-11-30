// Sözlük denetimleri: tr ve en aynı anahtarları taşır, boş değer yok, değişkenler iki dilde aynı; telefon kopyası
// kaynakla aynı; arayüz dosyalarında sözlük dışında Türkçe karakterli metin kalmamış. node --test ortak/dil/dil.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tr from './tr.js';
import en from './en.js';
import { cevirici, dilCoz, dilAyarla, t, tarih, yerelKod, kodluCevir, kodluMetin, gerekceMetni } from './dil.js';
import { kalanSatirlar } from './tara.mjs';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const DEPO = path.join(BURASI, '..', '..');

const degiskenler = v => new Set([...(typeof v === 'object' ? Object.values(v) : [v]).join(' ').matchAll(/\{(\w+)\}/g)].map(m => m[1]));

test('tr ve en sözlüklerinde aynı anahtarlar var; boş değer yok; değişkenler aynı', () => {
  const a = Object.keys(tr), b = Object.keys(en);
  assert.deepEqual(a.filter(k => !(k in en)), [], 'en.js eksik anahtar');
  assert.deepEqual(b.filter(k => !(k in tr)), [], 'tr.js eksik anahtar');
  assert.ok(a.length > 50);
  for (const [ad, s] of [['tr', tr], ['en', en]]) {
    for (const [k, v] of Object.entries(s)) {
      assert.match(k, /^[a-z0-9_]+(\.[a-z0-9_]+)+$/, `${ad}: anahtar biçimi ${k}`);
      if (typeof v === 'object') {
        assert.ok(typeof v.other === 'string' && v.other.trim(), `${ad}: ${k} çoğulda other yok`);
        for (const [c, m] of Object.entries(v)) {
          assert.ok(['zero', 'one', 'two', 'few', 'many', 'other'].includes(c), `${ad}: ${k}.${c}`);
          assert.ok(typeof m === 'string' && m.trim(), `${ad}: ${k}.${c} boş`);
        }
      } else assert.ok(typeof v === 'string' && v.trim(), `${ad}: ${k} boş`);
    }
  }
  for (const k of a) assert.deepEqual([...degiskenler(en[k])].sort(), [...degiskenler(tr[k])].sort(), `değişkenler farklı: ${k}`);
});

test('İngilizce sözlükte Türkçe karakter, emoji ve ünlem yok', () => {
  // dil.tr ("Türkçe") ve dil.baslik ("Dil / Language") seçicide kendi dilinde yazılır.
  const istisna = new Set(['dil.tr', 'dil.baslik']);
  for (const [k, v] of Object.entries(en)) {
    if (istisna.has(k)) continue;
    const m = typeof v === 'object' ? Object.values(v).join(' ') : v;
    assert.doesNotMatch(m, /[çğıöşüÇĞİÖŞÜ]/, `Türkçe karakter: ${k}`);
    assert.doesNotMatch(m, /\p{Extended_Pictographic}/u, `emoji: ${k}`);
    assert.doesNotMatch(m.replace(/<[^>]*>/g, ''), /!(?!=)/, `ünlem: ${k}`);
  }
});

test('telefon kopyası (sunucu/public/dil) kaynakla aynı: node ortak/dil/kopyala.mjs', () => {
  for (const f of ['dil.js', 'tr.js', 'en.js']) {
    assert.equal(fs.readFileSync(path.join(DEPO, 'sunucu', 'public', 'dil', f), 'utf8'), fs.readFileSync(path.join(BURASI, f), 'utf8'), f);
  }
});

test('ortak/gorsel.json kopyası sunucu/public altında (masaüstü arayüzü /ortak/gorsel.json diye içe aktarır)', () => {
  assert.equal(fs.readFileSync(path.join(DEPO, 'sunucu', 'public', 'gorsel.json'), 'utf8'), fs.readFileSync(path.join(DEPO, 'ortak', 'gorsel.json'), 'utf8'));
});

test('t(): değişken, çoğul, eksik anahtar; dil seçimi Türkçe dışını İngilizce açar', () => {
  const e = cevirici('en'), r = cevirici('tr');
  assert.equal(e('zaman.dk', { n: 5 }), '5 min');
  assert.equal(e('zaman.gun', { n: 1 }), '1 day');
  assert.equal(e('zaman.gun', { n: 2 }), '2 days');
  assert.equal(r('zaman.gun', { n: 2 }), '2 gün');
  assert.equal(e('boyle.bir.anahtar.yok'), 'boyle.bir.anahtar.yok');
  assert.equal(cevirici('de')('ortak.vazgec'), tr['ortak.vazgec']);
  assert.equal(dilCoz('oto', 'tr-TR'), 'tr');
  assert.equal(dilCoz('oto', 'tr'), 'tr');
  assert.equal(dilCoz(undefined, 'en-GB'), 'en');
  assert.equal(dilCoz('oto', 'de-DE'), 'en');
  assert.equal(dilCoz('tr', 'en-US'), 'tr');
  assert.equal(dilCoz('en', 'tr-TR'), 'en');
  dilAyarla('en');
  assert.equal(t('ortak.vazgec'), 'Cancel');
  assert.equal(tarih(Date.UTC(2026, 9, 18, 12)), 'Oct 18');
  dilAyarla('tr');
  assert.equal(t('ortak.vazgec'), 'Vazgeç');
  assert.equal(tarih(Date.UTC(2026, 9, 18, 12)), '18 Eki');
  assert.equal(yerelKod('en'), 'en-US');
});

test('arayüz dosyalarında sözlük dışında Türkçe karakterli metin kalmamış (istisnalar: tara.mjs)', () => {
  const kalan = kalanSatirlar();
  assert.deepEqual(kalan, [], `${kalan.length} satır sözlüğe taşınmamış`);
});

test('veri olarak gelen kodlu metin: etkin dilde; iç içe ve dizi değişken; bilinmeyen kodda eski Türkçe metin', () => {
  const en = cevirici('en');
  assert.equal(kodluCevir({ k: 'neden.terminal_reddi', d: { ad: 'Orhan' } }, { ceviri: en }), 'On this machine, the terminal is open only to Orhan.');
  assert.equal(kodluMetin('eski metin', { k: 'neden.yok_boyle' }), 'eski metin');
  assert.equal(kodluMetin('Telefondan durduruldu.', null), 'Telefondan durduruldu.');
  const s = { neden: 'Claude hesapları dolu (Hesap 1 %92, Hesap 2 %95) · makine sabit',
    nedenler: [{ k: 'secim.neden.claude_dolu', d: { ozet: [{ k: 'secim.neden.hesap_yuzde', d: { ad: 'Hesap 1', dolu: 92 } }, { k: 'secim.neden.hesap_yuzde', d: { ad: 'Hesap 2', dolu: 95 } }] } }, { k: 'secim.neden.sabit' }] };
  assert.equal(gerekceMetni(s, { ceviri: cevirici('tr') }), s.neden);
  assert.equal(gerekceMetni(s, { ceviri: en, ad: a => a.replace('Hesap', 'Account'), haric: ['secim.neden.sabit'] }), 'Claude accounts are full (Account 1 92%, Account 2 95%)');
  assert.equal(gerekceMetni({ neden: 'eski', nedenler: [{ k: 'secim.neden.bilinmeyen' }] }), 'eski');
});

test('ortak/modeller.json kopyası sunucu/public altında (model seçicisi /ortak/modeller.json okur)', () => {
  assert.equal(fs.readFileSync(path.join(DEPO, 'sunucu', 'public', 'modeller.json'), 'utf8'), fs.readFileSync(path.join(DEPO, 'ortak', 'modeller.json'), 'utf8'));
});

test('sözlükte ve arayüz dosyalarında emoji kalmamış (makine.cli.* hariç)', () => {
  const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2300}-\u{2317}\u{2319}-\u{2324}\u{2326}-\u{23FF}\u{FE0F}]/gu;
  const bulunan = [];
  for (const [dil, sozluk] of [['tr', tr], ['en', en]]) {
    for (const [k, v] of Object.entries(sozluk)) {
      if (k.startsWith('makine.cli.')) continue;
      const m = typeof v === 'object' ? Object.values(v).join(' ') : v;
      const e = m.match(EMOJI);
      if (e) bulunan.push(`${dil}:${k}:${e.join('')}`);
    }
  }
  for (const dizin of ['sunucu/public', 'masaustu']) {
    const tam = path.join(DEPO, dizin);
    for (const f of fs.readdirSync(tam, { recursive: true })) {
      const rel = path.join(dizin, f).split(path.sep).join('/');
      if (rel.includes('node_modules') || rel.startsWith('sunucu/public/dil/') || rel.startsWith('masaustu/test/')) continue;
      if (!/\.(js|mjs|html|css)$/.test(rel)) continue;
      const p = path.join(DEPO, rel);
      if (!fs.statSync(p).isFile()) continue;
      const e = fs.readFileSync(p, 'utf8').match(EMOJI);
      if (e) bulunan.push(`${rel}:${e.join('')}`);
    }
  }
  assert.deepEqual(bulunan, []);
});
