export const TELEFON_ETIKETI = 'Telefondan';
export const TELEFON_BASLIGI = '[Kullan\u0131c\u0131dan telefonla gelen mesaj]';

const KANCA_DESEN = /(?:^|\r?\n)\s*Stop hook (?:feedback|blocking error)\b[^\n]*(?:\r?\n(?!\s*\[Kullan\u0131c\u0131dan)[^\n]*)?\r?\n?\s*\[Kullan\u0131c\u0131dan telefonla gelen mesaj\](?!["'])/i;

function sistemEtiketleriniTemizle(metin) {
  return metin
    .replace(/<system-reminder>([\s\S]*?)<\/system-reminder>/gi, (_, ic) =>
      ic.includes(TELEFON_BASLIGI) ? ic : ''
    )
    .trim();
}

export function telefonMesajiCoz(ham) {
  const kaynak = String(ham ?? '');
  if (!kaynak || !kaynak.includes(TELEFON_BASLIGI)) {
    return { telefon: false, bos: false, metin: kaynak };
  }

  const temiz = sistemEtiketleriniTemizle(kaynak);
  const m = KANCA_DESEN.exec(temiz);
  if (!m) {
    return { telefon: false, bos: false, metin: kaynak };
  }

  const oncesi = temiz.slice(0, m.index).trim();
  if (oncesi) {
    return { telefon: false, bos: false, metin: kaynak };
  }

  let govde = temiz.slice(m.index + m[0].length);
  const ikinci = KANCA_DESEN.exec(govde);
  if (ikinci) {
    govde = govde.slice(0, ikinci.index);
  }
  govde = govde.replace(/<\/?system-reminder>/gi, '').trim();

  if (!govde) {
    return { telefon: true, bos: true, metin: '', etiket: TELEFON_ETIKETI };
  }

  return {
    telefon: true,
    bos: false,
    metin: govde,
    etiket: TELEFON_ETIKETI
  };
}

export function telefonOlayiCoz(girdi) {
  if (typeof girdi === 'string') {
    const r = telefonMesajiCoz(girdi);
    if (!r.telefon) return { tur: 'ben', metin: girdi };
    if (r.bos) return null;
    return { tur: 'ben', metin: r.metin, telefon: true, etiket: r.etiket };
  }
  if (!girdi || typeof girdi !== 'object') return girdi;
  if (girdi.telefon) {
    const metin = String(girdi.metin ?? '').trim();
    if (!metin) return null;
    return { ...girdi, metin, telefon: true, etiket: girdi.etiket || TELEFON_ETIKETI };
  }
  if (girdi.tur && girdi.tur !== 'ben') return girdi;
  const r = telefonMesajiCoz(girdi.metin);
  if (!r.telefon) return girdi;
  if (r.bos) return null;
  return {
    ...girdi,
    tur: girdi.tur || 'ben',
    metin: r.metin,
    telefon: true,
    etiket: r.etiket
  };
}

export function telefonOlaylariSuz(girdiler) {
  if (!Array.isArray(girdiler)) return [];
  const sonuc = [];
  let sonTelefonMetni = null;

  for (const g of girdiler) {
    const o = telefonOlayiCoz(g);
    if (!o) continue;
    if (o.telefon) {
      if (sonTelefonMetni === o.metin) continue;
      sonTelefonMetni = o.metin;
      sonuc.push(o);
      continue;
    }
    if (o.tur === 'ben' || o.tur === 'metin' || o.tur === 'parca' || o.tur === 'bitti' || o.tur === 'kapandi') {
      sonTelefonMetni = null;
    }
    sonuc.push(o);
  }

  return sonuc;
}
