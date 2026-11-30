// Claude dışı canlı sohbetlerin (cli-oturum.js) kalıcı kaydı: sol paneldeki geçmiş listesinde görünür, uygulama kapanıp
// açılınca da kalır; tıklanınca açılır ve sonraki mesaj aynı CLI oturumunu sürdürür (resume / -s / --conversation).
// Yer: <köprü dizini>/cli-sohbetler/<kimlik>.json (sağlayıcı, hedef, başlık, klasör, model) ve <kimlik>.jsonl (mesajlar).
// Mesajlar Claude dökümüyle aynı satır biçiminde yazılır: oturum araması (oturum-ara.js, dosya önbelleği) ve geçmiş
// okuyucu (motor.cevir) değişmeden çalışır.

const fs = require('fs');
const path = require('path');
const { cevir } = require('./motor');

const KIMLIK = /^[\w.:-]{1,128}$/;
const AZAMI_LISTE = 80;

function kur(kok) {
  const dizin = path.join(kok, 'cli-sohbetler');
  const ad = id => String(id).replace(/[^\w.-]/g, '_');
  const meta = id => path.join(dizin, `${ad(id)}.json`);
  const dokum = id => path.join(dizin, `${ad(id)}.jsonl`);
  const hazirla = () => fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });

  function bul(id) {
    if (!KIMLIK.test(String(id || ''))) return null;
    try { const m = JSON.parse(fs.readFileSync(meta(id), 'utf8')); return m && m.id === id ? m : null; } catch { return null; }
  }
  // Meta yazar/günceller (alanlar birleşir).
  function yaz(id, alanlar = {}) {
    if (!KIMLIK.test(String(id || ''))) return null;
    hazirla();
    const m = { ...(bul(id) || { id, olusma: Date.now() }), ...alanlar, id, guncel: Date.now() };
    fs.writeFileSync(meta(id), JSON.stringify(m), { mode: 0o600 });
    return m;
  }
  // Mesaj ekler: tur 'ben' (kullanıcı) ya da 'metin' (model yanıtı).
  function ekle(id, tur, metin) {
    const s = String(metin || '').trim();
    if (!s || !KIMLIK.test(String(id || ''))) return;
    hazirla();
    const satir = tur === 'ben'
      ? { type: 'user', message: { role: 'user', content: s }, timestamp: new Date().toISOString() }
      : { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: s }] }, timestamp: new Date().toISOString() };
    fs.appendFileSync(dokum(id), `${JSON.stringify(satir)}\n`, { mode: 0o600 });
    yaz(id);
  }
  // Geçmiş listesi satırları (oturumlar.listele ile aynı alanlar + saglayici, hedef).
  function listele() {
    let l = [];
    try { l = fs.readdirSync(dizin).filter(a => a.endsWith('.json')); } catch { return []; }
    const sonuc = [];
    for (const a of l) {
      try {
        const m = JSON.parse(fs.readFileSync(path.join(dizin, a), 'utf8'));
        if (!m?.id || !fs.existsSync(dokum(m.id))) continue;
        sonuc.push({ id: m.id, baslik: m.baslik || m.id, cwd: m.cwd || '', model: m.model || null, guncel: m.guncel || 0,
          saglayici: m.saglayici, hedef: m.hedef || null, dosya: dokum(m.id), cli: true, olusma: m.olusma || 0 });
      } catch {}
    }
    return sonuc.sort((x, y) => y.guncel - x.guncel).slice(0, AZAMI_LISTE);
  }
  // Açılış için olaylar ({ olaylar, cwd, baslik, saglayici, hedef }); kayıt yoksa null.
  function gecmis(id) {
    const m = bul(id);
    if (!m) return null;
    const olaylar = [];
    let metin = '';
    try { metin = fs.readFileSync(dokum(id), 'utf8'); } catch {}
    for (const satir of metin.split('\n')) {
      if (!satir.trim()) continue;
      let o; try { o = JSON.parse(satir); } catch { continue; }
      for (const e of cevir(o)) if (e.tur === 'ben' || e.tur === 'metin') olaylar.push({ ...e, timestamp: o.timestamp });
    }
    return { olaylar, cwd: m.cwd || '', baslik: m.baslik || '', saglayici: m.saglayici, hedef: m.hedef || null, model: m.model || null };
  }
  // Kaydı siler (oturum-arsiv.js: nota çevrildikten sonra). Yalnız bu klasördeki <kimlik>.json / .jsonl dosyaları.
  function sil(id) {
    if (!KIMLIK.test(String(id || ''))) return false;
    let silindi = false;
    for (const d of [meta(id), dokum(id)]) { try { fs.rmSync(d, { force: true }); silindi = true; } catch {} }
    return silindi;
  }
  // Silme adayları için hafif liste (üst sınırsız, dökümün içi okunmaz): [{ id, baslik, cwd, guncel, dosya, saglayici }].
  function tumu() {
    let l = [];
    try { l = fs.readdirSync(dizin).filter(a => a.endsWith('.json')); } catch { return []; }
    const sonuc = [];
    for (const a of l) {
      try {
        const m = JSON.parse(fs.readFileSync(path.join(dizin, a), 'utf8'));
        if (!m?.id) continue;
        let guncel = m.guncel || 0;
        try { guncel = Math.max(guncel, fs.statSync(dokum(m.id)).mtimeMs); } catch {}
        sonuc.push({ id: m.id, baslik: m.baslik || m.id, cwd: m.cwd || '', guncel, dosya: dokum(m.id), saglayici: m.saglayici });
      } catch {}
    }
    return sonuc;
  }
  return { dizin, bul, yaz, ekle, listele, gecmis, sil, tumu };
}

module.exports = { kur };
