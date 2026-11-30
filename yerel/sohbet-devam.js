// Sohbetten gelen ardışık görevler aynı CLI oturumunu sürdürür. Masaüstü seçicisi aynı sohbetteki sonraki mesajı
// önceki görevin işçisine, metnin sonuna "[[bridg3-devam:<önceki görev>]]" işaretiyle gönderir (sunucu şeması
// değişmesin diye metinde). İşçi, önceki görevin oturum kimliğini <köprü>/sohbet-oturumlari.json'dan bulup
// sağlayıcının kendi sürdürme bayrağıyla açar: codex exec resume <id>, opencode run -s <id>, gemini --resume <id>,
// claude --resume <id>. Kayıt yoksa görev yeni oturumla (işaretsiz metinle) çalışır.
const fs = require('fs');
const path = require('path');

const DOSYA = 'sohbet-oturumlari.json';
const AZAMI = 300;
const ISARET = /\n*\[\[bridg3-devam:([\w-]{1,64})\]\]\s*$/;
const KIMLIK = /^[\w.:-]{1,128}$/;

// { metin (işaretsiz), devam (önceki görev id | null) }
function ayir(metin) {
  const s = String(metin ?? '');
  const m = ISARET.exec(s);
  return m ? { metin: s.slice(0, m.index), devam: m[1] } : { metin: s, devam: null };
}
const isaretle = (metin, oncekiGorev) => `${metin}\n\n[[bridg3-devam:${oncekiGorev}]]`;

function oku(dizin) {
  try { const o = JSON.parse(fs.readFileSync(path.join(dizin, DOSYA), 'utf8')); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}
function kaydet(dizin, gorevId, tur, oturum) {
  if (!dizin || !gorevId || !KIMLIK.test(String(oturum || ''))) return;
  const o = oku(dizin);
  o[gorevId] = { tur, oturum: String(oturum), zaman: Date.now() };
  const anahtarlar = Object.keys(o).sort((a, b) => (o[a].zaman || 0) - (o[b].zaman || 0));
  while (anahtarlar.length > AZAMI) delete o[anahtarlar.shift()];
  try { fs.writeFileSync(path.join(dizin, DOSYA), JSON.stringify(o), { mode: 0o600 }); } catch {}
}
// Görevin sürdüreceği oturum (aynı sağlayıcıdan), yoksa null.
function oturumu(dizin, g, tur) {
  if (!g?.devam) return null;
  const k = oku(dizin)[g.devam];
  return k && k.tur === tur && KIMLIK.test(k.oturum) ? k.oturum : null;
}
// Görev nesnesini hazırlar: işareti metinden çıkarır, g.devam'ı yazar (ajan.js turunda bir kez).
function hazirla(g) {
  if (!g || g.devam !== undefined) return g;
  const { metin, devam } = ayir(g.metin);
  g.metin = metin; g.devam = devam;
  return g;
}

module.exports = { DOSYA, ayir, isaretle, oku, kaydet, oturumu, hazirla };
