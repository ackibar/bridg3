// Sohbet bölümleri: devir (oturum-devir.js) aynı sohbet sayfasında sürer. Bir sohbetin altında birden çok bölüm (oturum kimliği)
// olabilir; ekrandaki mesajların kopyası Bridg3 kaydında tutulur, eski CLI kaydı silinse de (oturum-arsiv.js) görünür.
// Yer: <köprü dizini>/sohbet-bolumler.json  { <kök kimlik>: { baslik, cwd, bolumler: [{ id, saglayici, zaman, onceki?, notId? }], bekleyen? } }
// ve sohbet-bolumler/<kök>.jsonl (satır: { bolum, tur: 'ben' | 'metin', metin, timestamp }). Kopya yalnız kullanıcı mesajları ve yanıtlardır.
'use strict';

const fs = require('fs');
const path = require('path');

const DOSYA = 'sohbet-bolumler.json';
const KIMLIK = /^[\w.:-]{1,128}$/;
const AZAMI_SOHBET = 500;
const AZAMI_KOPYA = 4000; // sohbet başına en çok bu kadar mesaj satırı

function kur(dizin) {
  const dosya = path.join(dizin, DOSYA), kopyaDizin = path.join(dizin, 'sohbet-bolumler');
  const kopyaYolu = kok => path.join(kopyaDizin, `${String(kok).replace(/[^\w.-]/g, '_')}.jsonl`);

  function oku() {
    try { const o = JSON.parse(fs.readFileSync(dosya, 'utf8')); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; }
  }
  function yaz(veri) {
    const anahtarlar = Object.keys(veri);
    if (anahtarlar.length > AZAMI_SOHBET) for (const k of anahtarlar.slice(0, anahtarlar.length - AZAMI_SOHBET)) delete veri[k];
    fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
    const gecici = `${dosya}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(gecici, JSON.stringify(veri), { mode: 0o600 });
    fs.renameSync(gecici, dosya);
  }
  // id hangi sohbetin bölümü: { kok, sohbet } ya da null.
  function bul(id, veri = oku()) {
    if (!KIMLIK.test(String(id || ''))) return null;
    for (const [kok, s] of Object.entries(veri)) if (kok === id || (s.bolumler || []).some(b => b.id === id)) return { kok, sohbet: s };
    return null;
  }
  const son = s => (s.bolumler || []).at(-1) || null;

  function kopyaOku(kok) {
    let metin = '';
    try { metin = fs.readFileSync(kopyaYolu(kok), 'utf8'); } catch { return []; }
    const l = [];
    for (const satir of metin.split('\n')) { if (!satir) continue; try { l.push(JSON.parse(satir)); } catch {} }
    return l;
  }
  // Bölümün kopyasını yazar (aynı bölümün eski kopyası değişir).
  function kopyaYaz(kok, bolum, olaylar) {
    const diger = kopyaOku(kok).filter(x => x.bolum !== bolum);
    const yeni = (olaylar || []).filter(e => (e?.tur === 'ben' || e?.tur === 'metin') && e.metin).map(e => ({ bolum, tur: e.tur, metin: String(e.metin).slice(0, 8000), timestamp: e.timestamp || null }));
    const hepsi = [...diger, ...yeni].slice(-AZAMI_KOPYA);
    fs.mkdirSync(kopyaDizin, { recursive: true, mode: 0o700 });
    fs.writeFileSync(kopyaYolu(kok), hepsi.map(x => JSON.stringify(x)).join('\n') + (hepsi.length ? '\n' : ''), { mode: 0o600 });
  }

  // Devir başladı: eski bölümün mesajları kopyalanır, yeni bölümün kimliği ilk 'basladi' olayında gelir (bolumEkle).
  // bilgi: { eskiId, eskiSaglayici, yeniSaglayici, baslik, cwd, olaylar, notId }. Döner: kök kimlik.
  function devirBaslat({ eskiId, eskiSaglayici = null, yeniSaglayici = null, baslik = '', cwd = '', olaylar = [], notId = eskiId, simdi = Date.now() }) {
    if (!KIMLIK.test(String(eskiId || ''))) return null;
    const veri = oku(), var_ = bul(eskiId, veri);
    const kok = var_?.kok || eskiId;
    const s = var_?.sohbet || (veri[kok] = { baslik, cwd, bolumler: [{ id: eskiId, saglayici: eskiSaglayici, zaman: simdi }] });
    if (baslik && !s.baslik) s.baslik = baslik;
    s.bekleyen = { onceki: eskiId, notId, eskiSaglayici, yeniSaglayici, zaman: simdi };
    kopyaYaz(kok, eskiId, olaylar);
    yaz(veri);
    return kok;
  }
  // Yeni bölümün oturum kimliği geldi: bölüm kaydedilir. Döner: { kok, onceki } ya da (bekleyen yoksa) null.
  function bolumEkle(kok, yeniId, simdi = Date.now()) {
    if (!KIMLIK.test(String(yeniId || ''))) return null;
    const veri = oku(), s = veri[kok];
    if (!s?.bekleyen) return null;
    if (!s.bolumler.some(b => b.id === yeniId)) s.bolumler.push({ id: yeniId, saglayici: s.bekleyen.yeniSaglayici, zaman: simdi, onceki: s.bekleyen.onceki, notId: s.bekleyen.notId, eskiSaglayici: s.bekleyen.eskiSaglayici });
    const onceki = s.bekleyen.onceki;
    delete s.bekleyen;
    yaz(veri);
    return { kok, onceki };
  }
  // Yeni bölüm ilk yanıtını aldı (devir tuttu): bölüm işaretlenir.
  function tuttu(yeniId) {
    const veri = oku(), b = bul(yeniId, veri);
    const bolum = b?.sohbet.bolumler.find(x => x.id === yeniId);
    if (!bolum || bolum.tuttu) return false;
    bolum.tuttu = true;
    yaz(veri);
    return true;
  }
  // Sohbetin başlığı (listede ve açılışta); yoksa null.
  function baslikYaz(kok, baslik) {
    const veri = oku();
    if (!veri[kok] || !baslik) return;
    veri[kok].baslik = String(baslik).slice(0, 120);
    yaz(veri);
  }

  // Liste için: son bölümü olmayan (eski) bölüm kimlikleri; bunlar listede ayrı satır olmaz.
  function eskiBolumler() {
    const k = new Set();
    for (const s of Object.values(oku())) for (const b of (s.bolumler || []).slice(0, -1)) k.add(b.id);
    return k;
  }
  // Sohbet satırı bilgileri: id → { kok, baslik, cwd, sonId } (son bölümün kimliğiyle sorgulanır; liste satırı başlığı buradan).
  function sonBolumler() {
    const m = new Map();
    for (const [kok, s] of Object.entries(oku())) { const b = son(s); if (b && (s.bolumler || []).length > 1) m.set(b.id, { kok, baslik: s.baslik || '', cwd: s.cwd || '', sonId: b.id, bolumSayisi: s.bolumler.length }); }
    return m;
  }

  // Açılış olayları: eski bölümlerin kopyası + aralarda ayırıcı + son bölümün olayları. sonOlaylar: son bölümün (CLI / Claude) kaydındaki olaylar.
  function birlestir(id, sonOlaylar = []) {
    const veri = oku(), b = bul(id, veri);
    if (!b || (b.sohbet.bolumler || []).length < 2) return null;
    const kopya = kopyaOku(b.kok), bolumler = b.sohbet.bolumler, olaylar = [];
    bolumler.forEach((bolum, i) => {
      if (i > 0) olaylar.push({ tur: 'devir', onceki: bolumler[i - 1].id, notId: bolum.notId || bolumler[i - 1].id, eski: bolum.eskiSaglayici || bolumler[i - 1].saglayici || null, yeni: bolum.saglayici || null, zaman: bolum.zaman });
      if (i < bolumler.length - 1 || !sonOlaylar.length) for (const x of kopya) if (x.bolum === bolum.id) olaylar.push({ tur: x.tur, metin: x.metin, timestamp: x.timestamp });
    });
    return { olaylar: [...olaylar, ...sonOlaylar], baslik: b.sohbet.baslik || '', cwd: b.sohbet.cwd || '', sonId: son(b.sohbet).id, kok: b.kok };
  }

  return { dosya, oku, bul, devirBaslat, bolumEkle, tuttu, baslikYaz, eskiBolumler, sonBolumler, birlestir, kopyaOku, kopyaYaz };
}

module.exports = { kur, KIMLIK };
