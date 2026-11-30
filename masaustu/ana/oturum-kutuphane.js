// Oturum notlarından kalıcı bilgiyi Bridg3 kütüphanesine taşır (oturum-arsiv.js kullanır). Modelsiz, kuralla çalışır.
// Kütüphaneye yalnız KALICI değeri olanlar girer: kullanıcı kararları/kuralları ve tuzaklar. Geçici durum (kota, o günkü iş
// listesi, açık işler, ölçümler) girmez. Konu başına tek kayıt ("<proje> — kararlar ve tuzaklar"); aynı madde yeniden eklenmez,
// yeni maddeler varsa kayıt güncellenir. Yerel dizin (arsiv-kutuphane.json) hangi maddelerin yazıldığını tutar: sunucuya
// sormadan tekrar önlenir. Yazma işlevi (sunucu: istemci.kutuphaneYaz) dışarıdan verilir.
'use strict';

const fs = require('fs');
const path = require('path');
const { bolumle } = require('./oturum-not');

const DOSYA = 'arsiv-kutuphane.json';
const KATEGORI = 'Oturum notları';
const AZAMI_MADDE = 80;
const GECICI = /kota|limit(?:e|i)? (?:doldu|bitti)|bugün|şu an|bu tur|sıradaki|yarın|şimdilik|geçici|commit|push|oturum(?:u)? (?:kapat|aç)|\btodo\b/i;
const TUZAK = /tuzak|dikkat|sorun|hata|çalışmıyor|çalışmaz|olmaz|yapma|asla|kesin|şart|gerek|zorunlu|yasak|kural/i;
const madde = s => s.replace(/^\s*(?:[-*•>]+|\d+[.)])\s+/, '').trim();
const anahtarla = s => madde(s).toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const kelimeler = s => new Set(anahtarla(s).split(' ').filter(k => k.length > 2));

// İki madde aynı bilgi mi: aynı anahtar ya da kelime kümesi benzerliği ≥ 0.8.
function benzerMi(a, b) {
  const x = anahtarla(a), y = anahtarla(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const ka = kelimeler(a), kb = kelimeler(b);
  if (!ka.size || !kb.size) return false;
  let ortak = 0;
  for (const k of ka) if (kb.has(k)) ortak++;
  return ortak / (ka.size + kb.size - ortak) >= 0.8;
}

// Notun kalıcı maddeleri: kararlar (hepsi, geçici olmayanlar) + tuzak sözcüğü taşıyan "Ölçülmüş değerler / tuzaklar" satırları.
function kaliciMaddeler(not) {
  const { bolumler } = bolumle(not);
  const al = (satirlar, suz) => (satirlar || []).map(madde).filter(s => s.length >= 15 && s.length <= 320 && !/^yok\b/i.test(s) && !GECICI.test(s) && suz(s));
  return [...new Set([...al(bolumler.kararlar, () => true), ...al(bolumler.olculen, s => TUZAK.test(s))])];
}

function konuBasligi(cwd) {
  const proje = String(cwd || '').split(/[\\/]/).filter(Boolean).pop() || 'Genel';
  return `${proje} — kararlar ve tuzaklar`;
}

function oku(dizin) {
  try { const o = JSON.parse(fs.readFileSync(path.join(dizin, DOSYA), 'utf8')); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; }
}
function yaz(dizin, veri) {
  fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
  const hedef = path.join(dizin, DOSYA), gecici = `${hedef}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(gecici, JSON.stringify(veri), { mode: 0o600 });
  fs.renameSync(gecici, hedef);
}
const icerikYap = (konu, maddeler) => `# ${konu}\n\n${maddeler.map(m => `- ${m}`).join('\n')}\n`;

// Döner: { durum: 'eklendi' | 'guncellendi' | 'ayni' | 'yok' | 'hata', konu?, eklenen? }.
// yazIslev({ id, kategori, ad, icerik }) → { id } (sunucu kaydı); verilmezse (kütüphane bağlı değil) 'yok' döner.
async function kutuphaneyeEkle({ not, cwd }, { dizin, yazIslev, simdi = Date.now } = {}) {
  if (!yazIslev) return { durum: 'yok', neden: 'kutuphane-yok' };
  const yeni = kaliciMaddeler(not);
  if (!yeni.length) return { durum: 'yok', neden: 'kalici-yok' };
  const konu = konuBasligi(cwd);
  const veri = oku(dizin), kayit = veri[konu] || { id: null, maddeler: [] };
  const eklenecek = [];
  for (const m of yeni) if (![...kayit.maddeler, ...eklenecek].some(x => benzerMi(x, m))) eklenecek.push(m);
  if (!eklenecek.length) return { durum: 'ayni', konu };
  const maddeler = [...kayit.maddeler, ...eklenecek].slice(-AZAMI_MADDE);
  let r;
  try { r = await yazIslev({ id: kayit.id || undefined, kategori: KATEGORI, ad: konu, icerik: icerikYap(konu, maddeler) }); } catch (e) { return { durum: 'hata', neden: String(e.message || e).slice(0, 120) }; }
  veri[konu] = { id: r?.id || kayit.id || null, maddeler, zaman: simdi() };
  try { yaz(dizin, veri); } catch {}
  return { durum: kayit.id ? 'guncellendi' : 'eklendi', konu, eklenen: eklenecek.length };
}

module.exports = { kutuphaneyeEkle, kaliciMaddeler, konuBasligi, benzerMi, KATEGORI, DOSYA };
