// Seçicide görünen hesap bu makinedeki yerel bir yuvadaysa sohbeti o Claude
// hesabının CLAUDE_CONFIG_DIR'iyle canlı aç.
export function yerelHesapNo(kime, hesaplar, cihazlar, yereller) {
  const secilen = (hesaplar || []).find(h => h.id === kime);
  if (!secilen) return null;
  const yuva = (cihazlar || []).find(c => c.hesap === secilen.ad);
  if (!yuva) return null;
  const yerel = (yereller || []).find(h => h.cihaz && h.cihaz === yuva.ad)
    // Makine adına düşmek yalnız yuva makinenin kendisiyse; Mac-CX/Mac-OC/Mac-GM
    // da makinesi "Mac" diye hesap 1'e eşlenip yerel Claude'da açılıyordu.
    || (yuva.ad === yuva.makine ? (yereller || []).find(h => h.cihaz && h.cihaz === yuva.makine) : null);
  return yerel?.no ?? null;
}

export function yerelHesapHedef(no, hesaplar, cihazlar, yereller) {
  const yerel = (yereller || []).find(h => h.no === Number(no));
  if (!yerel?.cihaz) return null;
  const yuva = (cihazlar || []).find(c => c.ad === yerel.cihaz);
  return (hesaplar || []).find(h => h.ad === yuva?.hesap)?.id ?? null;
}

// Canlı sohbetle çalışan Claude dışı sağlayıcılar (ana/cli-oturum.js TURLER ile aynı).
export const CLI_TURLERI = ['codex', 'opencode', 'gemini'];

// Bu makinenin adı ("Mac"): cihaz listesinde ben işaretli yuvanın makinesi.
export const yerelMakine = (cihazlar = []) => (cihazlar || []).find(c => c?.ben)?.makine || null;

// Hesap bu makinede çalışan bir Claude dışı hesapsa türü (canlı CLI sohbeti), değilse null.
export function yerelCliTuru(kime, hesaplar, cihazlar) {
  const h = (hesaplar || []).find(x => x.id === kime);
  if (!h || !CLI_TURLERI.includes(h.tur)) return null;
  const m = yerelMakine(cihazlar);
  if (!m) return null;
  return (cihazlar || []).some(c => (h.cihazlar || []).includes(c.ad) && (c.makine || c.ad) === m) ? h.tur : null;
}

// "NEREDE ÇALIŞSIN?" seçicisi: her hesap tek satır, aynı biçimde ([değer, ad, hesapKimliği]). Bu makinedeki Claude
// hesabı ayrı "bu makine" satırı olmaz; hesabın kendi satırı yerel değeri ("yerel" / "yerel:<no>") taşır ve makine
// listesinin başında bu makine yazar. Sunucunun bilmediği yerel hesap (çevrimdışı) yine aynı biçimde eklenir.
// o: { hesaplar, cihazlar, yereller (u.ayar.hesaplar), cok (iki yerel hesap), yerelAd(no), kapali (etiket) }
export function hedefSatirlari({ hesaplar = [], cihazlar = [], yereller = [], cok = false, yerelAd = no => `Hesap ${no}`, kapali = '' } = {}) {
  const m = yerelMakine(cihazlar);
  const kullanilan = new Set();
  const satirlar = (hesaplar || []).map(h => {
    let deger = h.id, yerel = false;
    if (h.tur === 'claude') {
      const no = yerelHesapNo(h.id, hesaplar, cihazlar, yereller);
      if (no && cok) { deger = `yerel:${no}`; yerel = true; kullanilan.add(no); }
      else if (!cok && (no || h.ben)) { deger = 'yerel'; yerel = true; kullanilan.add(no || 1); }
    } else if (yerelCliTuru(h.id, hesaplar, cihazlar)) yerel = true;
    const yerler = [...new Set([...(yerel && m ? [m] : []), ...(h.acik || [])])];
    return [deger, yerler.length ? `${h.ad} · ${yerler.join(', ')}` : `${h.ad} ${kapali}`, h.id];
  });
  const eksik = cok ? (yereller || []).map(x => x.no).filter(no => !kullanilan.has(no)) : kullanilan.size ? [] : [1];
  const ekler = eksik.map(no => [cok ? `yerel:${no}` : 'yerel', yerelAd(no), null]);
  return [...ekler, ...satirlar];
}
