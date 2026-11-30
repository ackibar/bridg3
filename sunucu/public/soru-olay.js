// Oturum akışındaki Claude sorusu (AskUserQuestion) olayı: soru metni ve numaralı seçenekler (ekranlar.js olayHtml).
// İki biçim gelir (yerel/kanca.js): izin olayı "AskUserQuestion: <soru>\n• <seçenek>…" (sorular boş satırla ayrılır) ve
// araç adımı "AskUserQuestion: {"questions":[…" (300 karakterde kesilmiş JSON; okunabilen sorular ve seçenekler alınır).
// Döner: [{ soru, baslik, secenekler: [etiket] }] ya da null (soru olayı değil).

const ONEK = 'AskUserQuestion:';
const metinCoz = s => { try { return JSON.parse(`"${s}"`); } catch { return s; } };

export function soruOlayi(metin) {
  const m = String(metin ?? '');
  if (!m.startsWith(ONEK)) return null;
  const govde = m.slice(ONEK.length).trim();
  if (govde.startsWith('{')) {
    // Kesik JSON: "header", "question" ve "label" alanları sırayla okunur; seçenek son sorunun altına girer.
    const l = [];
    let baslik = '';
    for (const x of govde.matchAll(/"(question|header|label)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
      const d = metinCoz(x[2]);
      // Başlık sorunun önünde ya da arkasında gelebilir (alan sırası Claude'un girdisine bağlı).
      if (x[1] === 'header') { const son = l.at(-1); if (son && !son.baslik && !son.secenekler.length) son.baslik = d; else baslik = d; }
      else if (x[1] === 'question') { l.push({ soru: d, baslik, secenekler: [] }); baslik = ''; }
      else l.at(-1)?.secenekler.push(d);
    }
    return l.length ? l : null;
  }
  const l = govde.split(/\n\s*\n/).map(b => {
    const satirlar = b.split('\n').map(s => s.trim()).filter(Boolean);
    return { soru: satirlar.filter(s => !s.startsWith('•')).join(' '), baslik: '', secenekler: satirlar.filter(s => s.startsWith('•')).map(s => s.slice(1).trim()) };
  }).filter(q => q.soru || q.secenekler.length);
  return l.length ? l : null;
}
