// Sohbet isteğindeki bilinen medya araçlarını görev seçimine taşır.
export function gorevGerekenleri(metin = '', ekler = []) {
  const ekMetni = (Array.isArray(ekler) ? ekler : []).map(e => (typeof e === 'string' ? e : e?.ad || e?.yol || '')).join(' ');
  const s = `${metin || ''} ${ekMetni}`.toLocaleLowerCase('tr');
  const g = new Set();
  if (/premiere|\.prproj|media encoder|\bame\b|proxy|proxy(?:le|si)/i.test(s)) {
    g.add('premiere');
    if (/render|proxy|media encoder|\bame\b|ciktisi|cikti/i.test(s)) g.add('ame');
  }
  if (/after\s*effects|\.aep\b/i.test(s)) g.add('after-effects');
  if (/davinci|resolve|\.drp\b/i.test(s)) g.add('resolve');
  if (/ffmpeg|kodla|transkod|video\s*donustur|video\s*d\u00f6n\u00fc\u015ft\u00fcr|h\.?26[45]|prores/i.test(s)) g.add('ffmpeg');
  if (/whisper|yaziya\s*dok|yaz\u0131ya\s*d\u00f6k|desifre|de\u015fifre|transkripsiyon|altyazi|altyaz\u0131/i.test(s)) g.add('whisper');
  if (/\bgpu\b|ekran\s*karti|ekran\s*kart\u0131|\bcuda\b|\bnvenc\b|\bvram\b/i.test(s)) g.add('gpu');
  if (/\bgoogle\s+flow\b|\blabs\.google\/flow\b|\bflow\s*(?:ile|uzerinde|\u00fczerinde|sahne|video|klip)\b|\bflow['\u2019]?(?:da|ta|dan|ya)\b/i.test(s)) g.add('mac');
  return [...g];
}
