// Ayarlar > Roller: DOM'suz saf islemler (taslak = roller.json nesnesi). Testler dogrudan bunu kullanir.
// Temel yasaklar (silme/guvenlik paketleri) taslaktan silinemez; yalniz ek yasak eklenir/silinir.

export const KADEMELER = ['ucuz', 'normal', 'guclu'];
export const kopya = o => JSON.parse(JSON.stringify(o));

const NOKTASIZ_I = new RegExp(String.fromCharCode(0x131), 'g'); // NFKD ayirmayan tek harf

// Rol adi -> rol kimligi (ROL_ID: ^[a-z0-9][a-z0-9_-]{0,39}$), cakisirsa -2, -3 eklenir.
export function kimlikUret(ad, varolan = []) {
  const kok = String(ad || '').toLowerCase().replace(NOKTASIZ_I, 'i')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'rol';
  const kume = new Set(varolan);
  if (!kume.has(kok)) return kok;
  for (let i = 2; ; i++) if (!kume.has(`${kok}-${i}`)) return `${kok}-${i}`;
}

export const rolBul = (t, id) => (t.roller || []).find(r => r.id === id) || null;
export const baglantilar = t => (Array.isArray(t.baglantilar) ? t.baglantilar : (t.baglantilar = []));

// Rolu dolduranlar sira ile (sira yoksa liste sirasi).
export function dolduranlar(t, rolId) {
  return baglantilar(t).map((b, i) => ({ b, i })).filter(x => x.b.rol === rolId)
    .sort((x, y) => (x.b.sira ?? x.i + 1) - (y.b.sira ?? y.i + 1) || x.i - y.i).map(x => x.b);
}
function siraYenile(t, rolId) { dolduranlar(t, rolId).forEach((b, i) => { b.sira = i + 1; }); }

export function rolEkle(t, ad) {
  const temiz = String(ad || '').trim();
  if (!temiz) return null;
  const id = kimlikUret(temiz, (t.roller || []).map(r => r.id));
  const r = {
    id, ad: temiz.slice(0, 60), aciklama: '', tur: 'isci',
    kademe: { varsayilan: 'normal', izinli: ['ucuz', 'normal', 'guclu'] }, gerekenler: [],
    izinler: { yazma: true, ag: true, git_push: false, silme: false, disari_gonder: false, uzak_terminal: false, klasorler: ['$BRIDG3'] },
    yasak_paketleri: ['silme', 'guvenlik'], yasaklar: [],
    maliyet: { ucretsiz_once: false, ucretli_yedek: false, gunluk_ust: null }, bildirim: { seviye: 'onemli' },
  };
  (t.roller ||= []).push(r);
  return r;
}

// Yalniz isci rolu silinir; dolduranlari da gider.
export function rolSil(t, id) {
  const r = rolBul(t, id);
  if (!r || r.tur !== 'isci') return false;
  t.roller = t.roller.filter(x => x !== r);
  t.baglantilar = baglantilar(t).filter(b => b.rol !== id);
  return true;
}

export function kademeAyarla(t, rolId, varsayilan) {
  const r = rolBul(t, rolId);
  if (!r || !KADEMELER.includes(varsayilan)) return false;
  r.kademe ||= { varsayilan, izinli: [varsayilan] };
  r.kademe.varsayilan = varsayilan;
  if (!r.kademe.izinli.includes(varsayilan)) r.kademe.izinli = KADEMELER.filter(k => k === varsayilan || r.kademe.izinli.includes(k));
  return true;
}
// Izinli kademe ac/kapa; varsayilan kapatilamaz.
export function kademeIzinDegistir(t, rolId, kademe) {
  const r = rolBul(t, rolId);
  if (!r || !r.kademe || !KADEMELER.includes(kademe) || kademe === r.kademe.varsayilan) return false;
  const l = new Set(r.kademe.izinli);
  if (l.has(kademe)) l.delete(kademe); else l.add(kademe);
  r.kademe.izinli = KADEMELER.filter(k => l.has(k));
  return true;
}

export function gerekenDegistir(t, rolId, ad) {
  const r = rolBul(t, rolId);
  if (!r) return false;
  const l = Array.isArray(r.gerekenler) ? r.gerekenler : [];
  r.gerekenler = l.includes(ad) ? l.filter(x => x !== ad) : [...l, ad];
  return true;
}

function baglantiKimligi(t) {
  const var_ = new Set(baglantilar(t).map(b => b.id));
  let n = var_.size + 1;
  while (var_.has(`d${n}`)) n++;
  return `d${n}`;
}

// Mac-API (claude-api) ve Mac-GA (gemini-api) hep ucretli sayilir.
export const ucretliMi = (b, ucretliSaglayicilar = ['claude-api', 'gemini-api']) => !!b && (ucretliSaglayicilar.includes(b.saglayici) || (b.havuz && b.havuz.ucretli === true));

export function doldurenEkle(t, rolId, g = {}) {
  if (!rolBul(t, rolId) || !g.saglayici) return null;
  const temiz = v => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const b = {
    id: baglantiKimligi(t), rol: rolId, saglayici: g.saglayici, cli_yolu: null, veri_dizini: null,
    hesap_etiketi: temiz(g.hesap_etiketi), model: temiz(g.model), efor: null, cihaz: temiz(g.cihaz) || 'bu',
    sira: dolduranlar(t, rolId).length + 1, yedek_sira: [], aktif: true,
  };
  baglantilar(t).push(b);
  return b;
}
export function doldurenTasi(t, id, yon) {
  const b = baglantilar(t).find(x => x.id === id);
  if (!b) return false;
  const l = dolduranlar(t, b.rol);
  const i = l.indexOf(b), j = i + (yon < 0 ? -1 : 1);
  if (j < 0 || j >= l.length) return false;
  [l[i], l[j]] = [l[j], l[i]];
  l.forEach((x, k) => { x.sira = k + 1; });
  return true;
}
export function doldurenSil(t, id) {
  const b = baglantilar(t).find(x => x.id === id);
  if (!b) return false;
  t.baglantilar = baglantilar(t).filter(x => x !== b);
  for (const x of t.baglantilar) if (Array.isArray(x.yedek_sira)) x.yedek_sira = x.yedek_sira.filter(y => y !== id);
  siraYenile(t, b.rol);
  return true;
}

// taban: { silme: [...], guvenlik: [...] }. Temel yasak tekrar eklenmez, silinemez.
const tabanKume = taban => new Set([...(taban?.silme || []), ...(taban?.guvenlik || [])]);
export function yasakEkle(t, rolId, metin, taban) {
  const r = rolBul(t, rolId);
  const m = String(metin || '').trim();
  if (!r || !m || m.length > 200 || tabanKume(taban).has(m)) return false;
  const l = Array.isArray(r.yasaklar) ? r.yasaklar : [];
  if (l.includes(m)) return false;
  r.yasaklar = [...l, m];
  return true;
}
export function yasakSil(t, rolId, metin, taban) {
  const r = rolBul(t, rolId);
  if (!r || tabanKume(taban).has(metin) || !Array.isArray(r.yasaklar) || !r.yasaklar.includes(metin)) return false;
  r.yasaklar = r.yasaklar.filter(x => x !== metin);
  return true;
}
// Temel yasak paketleri her zaman yerinde (eski dosyada eksikse geri konur).
export function tabanPaketleriniKoru(t) {
  for (const r of t.roller || []) r.yasak_paketleri = [...new Set(['silme', 'guvenlik', ...(r.yasak_paketleri || [])])];
  return t;
}

export function izinAyarla(t, rolId, anahtar, deger) {
  const r = rolBul(t, rolId);
  if (!r || !['yazma', 'ag'].includes(anahtar)) return false;
  (r.izinler ||= {})[anahtar] = !!deger;
  return true;
}
export function ucretsizOnceAyarla(t, rolId, deger) {
  const r = rolBul(t, rolId);
  if (!r) return false;
  (r.maliyet ||= { ucretsiz_once: false, ucretli_yedek: false, gunluk_ust: null }).ucretsiz_once = !!deger;
  return true;
}
export function bildirimAyarla(t, rolId, seviye) {
  const r = rolBul(t, rolId);
  if (!r || !['onemli', 'kapali'].includes(seviye)) return false;
  r.bildirim = { ...(r.bildirim || {}), seviye };
  return true;
}
export function kademeModeliAyarla(t, kademe, model) {
  const m = String(model || '').trim();
  if (!KADEMELER.includes(kademe) || !m) return false;
  t.kademe_modelleri ||= {};
  t.kademe_modelleri.claude = { ...(t.kademe_modelleri.claude || {}), [kademe]: m };
  return true;
}

// Hatalari satirlarina dagitir: { rol: { id: [metin] }, genel: [metin] }. Dolduran hatasi rolunun altina gider.
export function hatalariDagit(hatalar) {
  const o = { rol: {}, genel: [] };
  for (const h of hatalar || []) {
    const id = h && h.rol;
    if (id) (o.rol[id] ||= []).push(h.metin); else o.genel.push(h && h.metin != null ? h.metin : String(h));
  }
  return o;
}

// Rol satirindaki kisa ozet: "claude sonnet, opencode ucretsiz-zincir" ya da bos (yoneticiye kalir).
export function rolOzeti(t, rolId) {
  return dolduranlar(t, rolId).filter(b => b.aktif !== false).map(b => [b.saglayici, b.model].filter(Boolean).join(' '));
}
