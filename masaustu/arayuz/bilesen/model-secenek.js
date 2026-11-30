// Seçicideki MODEL/EFOR satırları hedefin sağlayıcısına göre (saf; test/model-secenek.test.js).
// Liste tek kaynaktan: ortak/modeller.json (yerel işçiler de aynı dosyayı okur). /ortak/ kökü sunucu/public'tir.
import MODELLER from '../../../ortak/modeller.json' with { type: 'json' };

export const MODEL_LISTESI = MODELLER;

// Hedef → sağlayıcı türü. Hesap kimliği hesap listesinde varsa onun türü; yerel/otomatik/makine hedefleri Claude.
export function hedefTuru(hedef, hesapListe = []) {
  const h = (hesapListe || []).find(x => x.id === hedef);
  const tur = h?.tur || (/-gm$/i.test(hedef) ? 'gemini' : /-cx$/i.test(hedef) ? 'codex' : /-(oc\d*|or)$/i.test(hedef) ? 'opencode' : 'claude');
  return MODELLER[tur] ? tur : 'claude';
}

// { modeller: [[id, ad]], eforlar: [kod] } — eforlar boşsa EFOR satırı gizlenir. Model bazlı efor kısıtı (gpt-oss) uygulanır.
export function secenekler(tur, model) {
  const k = MODELLER[tur] || MODELLER.claude;
  const m = k.modeller.find(x => x[0] === model);
  return { modeller: k.modeller.map(x => [x[0], x[1]]), eforlar: (m && m[2]) || k.eforlar };
}

// Hesap değişince sağlayıcının varsayılanı. Claude için kullanıcının kayıtlı seçimi (claudeModel/claudeEfor).
export function varsayilanSecim(tur, claudeModel, claudeEfor) {
  if (tur === 'claude' || !MODELLER[tur]) return { model: claudeModel, efor: claudeEfor };
  const k = MODELLER[tur];
  return { model: k.varsayilan || k.modeller[0][0], efor: k.eforlar.length ? (k.varsayilan_efor || k.eforlar[0]) : null };
}

// Modelin okunur adı listeden (yoksa null).
export function listeAdi(tur, model) {
  return (MODELLER[tur] || MODELLER.claude).modeller.find(x => x[0] === model)?.[1] || null;
}
