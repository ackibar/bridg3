// Oturum listesi düzeninin saf mantığı (DOM yok; test/oturum-duzen.test.js): kullanıcı gruplarına göre düzen, etiket süzgeci,
// sabitlenenlerin sırası, işçi oturumlarının gizlenmesi ve arama.
// Arayüz tarafı: oturum-listesi-arayuz.js. Öğe: { anahtar, oturum, guncel (ms), cwd, baslik?, isci?, izin? }.
// Düzen: ana/oturum-duzen.js kaydı (etiketler, sabitler, katli, gruplar, oturumGrubu, isciGoster, gorunur).

export const RENKLER = ['kirmizi', 'turuncu', 'sari', 'yesil', 'mavi', 'mor', 'gri'];

// Otomatik oturum: köprü görevi ([Cihaz Köprüsü] ...), devir notu isteği, işçi/havuz oturumu. Kullanıcının kendisinin
// açtığı (gorunur) oturum sayılmaz. Başlık hem gösterilen hem ilk mesajtan türeyen (ilkBaslik) haliyle denenir.
const OTOMATIK_BASLIK = /^\s*(\[Cihaz K\u00f6pr\u00fcs\u00fc\]|Bu oturum i\u00e7in k\u0131sa bir dev|DEV\u0130R:)/i;
export function otomatikMi(duzen, o) {
  if (o?.oturum && (duzen?.gorunur || []).includes(o.oturum)) return false;
  return !!o?.isci || OTOMATIK_BASLIK.test(o?.ilkBaslik || '') || OTOMATIK_BASLIK.test(o?.baslik || '');
}
export const etiketleri = (duzen, oturum) => (oturum && duzen?.etiketler?.[oturum]) || [];
export const sabitMi = (duzen, oturum) => !!oturum && (duzen?.sabitler || []).includes(oturum);
// Oturumun kullanıcı grubu (silinmiş gruba bağlı kalan üyelik sayılmaz).
export function grubu(duzen, oturum) {
  const id = oturum && duzen?.oturumGrubu?.[oturum];
  return id && (duzen.gruplar || []).some(g => g.id === id) ? id : null;
}

// Süzgeç: seçili renklerden en az biri olan öğeler (Finder'daki gibi "herhangi biri"). Boş süzgeç hepsini geçirir.
export function suz(ogeler, duzen, suzgec = []) {
  if (!suzgec.length) return ogeler;
  return ogeler.filter(o => etiketleri(duzen, o.oturum).some(r => suzgec.includes(r)));
}

const yeniden = (a, b) => (Number(b.guncel) || 0) - (Number(a.guncel) || 0);

// Listeyi bölümlere ayırır. Döner: { sabitler: [öğe], gruplar: [{ anahtar, tur, deger, ad?, ogeler }] }.
// Liste yalnız kullanıcının elle yaptığı gruplardan oluşur (kullanıcı kararı 26 Eki): otomatik tarih ya da proje bölümü
// yok, kayıttaki eski gruplama değeri (tarih/proje/etiket) yok sayılır. Sıra: kullanıcı grupları kendi sıralarıyla (boşlar
// da görünür: içine sürüklenebilsin; anahtar "grup:<id>" katlama kaydında kullanılır), sonra gruba girmemiş oturumlar
// başlıksız düz bölüm (tur 'duz', yalnız doluysa) en yeniden eskiye. Sabitlenenler gruplarda yinelenmez.
export function duzenle(ogeler, duzen = {}, { suzgec = [] } = {}) {
  const l = suz(ogeler, duzen, suzgec);
  const sira = duzen.sabitler || [];
  const sabitler = l.filter(o => sabitMi(duzen, o.oturum)).sort((a, b) => sira.indexOf(a.oturum) - sira.indexOf(b.oturum));
  const kalan = l.filter(o => !sabitMi(duzen, o.oturum)).sort(yeniden);
  const gruplar = new Map();
  for (const g of duzen.gruplar || []) gruplar.set(`grup:${g.id}`, { anahtar: `grup:${g.id}`, tur: 'grup', deger: g.id, ad: g.ad, ogeler: [] });
  const duz = [];
  for (const o of kalan) { const id = grubu(duzen, o.oturum); if (id) gruplar.get(`grup:${id}`).ogeler.push(o); else duz.push(o); }
  const bolumler = [...gruplar.values()];
  if (duz.length) bolumler.push({ anahtar: 'duz', tur: 'duz', deger: '', ogeler: duz });
  return { sabitler, gruplar: bolumler };
}

// Sürükle-bırak: taşınan öğe (sabit ya da grup), hedefin önüne (sonra=true ise arkasına) girer. Döner: yeni sıra.
export function sabitTasi(sira, tasinan, hedef, sonra = false) {
  if (tasinan === hedef || !sira.includes(tasinan) || !sira.includes(hedef)) return [...sira];
  const l = sira.filter(o => o !== tasinan);
  l.splice(l.indexOf(hedef) + (sonra ? 1 : 0), 0, tasinan);
  return l;
}
export const siraTasi = sabitTasi;

// --- Arama ---
// Karakter karakter katlama (uzunluk korunur: eşleşme konumu asıl metinde de geçerli): Türkçe küçük harf (İ → i,
// I → ı), ı → i, aksanlar düşer (ş → s, ç → c, ğ → g, ö → o, ü → u). Ana süreçteki eşi ana/oturum-ara.js katla.
export function katla(s) {
  const m = String(s ?? '');
  let r = '';
  for (let i = 0; i < m.length; i++) {
    const c = m[i];
    let k = c.toLocaleLowerCase('tr');
    if (k.length !== 1) k = c.toLowerCase().length === 1 ? c.toLowerCase() : c;
    if (k === '\u0131') k = 'i'; // noktasız ı
    else if (k.charCodeAt(0) > 127) { const n = k.normalize('NFD'); if (n.length > 1 && n.charCodeAt(0) < 0x0300) k = n[0]; }
    r += k;
  }
  return r;
}
export const kelimeler = q => katla(q).split(/\s+/).filter(Boolean);
export const eslesir = (metin, k) => { const m = katla(metin); return k.every(w => m.includes(w)); };

// Vurgulanacak aralıklar: [[bas, son], …] (sıralı, çakışanlar birleşik). Konumlar asıl metindedir (katla uzunluğu korur).
export function vurguAraliklari(metin, k) {
  const m = katla(metin), l = [];
  for (const w of k) for (let i = m.indexOf(w); i >= 0 && w; i = m.indexOf(w, i + w.length)) l.push([i, i + w.length]);
  l.sort((a, b) => a[0] - b[0]);
  const s = [];
  for (const a of l) { const o = s[s.length - 1]; if (o && a[0] <= o[1]) o[1] = Math.max(o[1], a[1]); else s.push([...a]); }
  return s;
}

// Görünen öğeler: işçi oturumları (isciGoster kapalıyken) ve aramaya uymayanlar çıkar. icerik: Map(oturum → { parca,
// uuid }) içerik araması sonucu. Döner: { ogeler (aramada parca eklenmiş), gizli (gizlenen işçi sayısı), dikkat (gizli
// olduğu halde izin/soru bekleyen işçiler) }. Aramada da gizli işçi gizli kalır.
export function gorunurler(ogeler, { isciGoster = false, sorgu = '', icerik = new Map() } = {}) {
  const k = kelimeler(sorgu);
  const gizliler = isciGoster ? [] : ogeler.filter(o => o.isci);
  let l = isciGoster ? ogeler : ogeler.filter(o => !o.isci);
  if (k.length) {
    l = l.flatMap(o => {
      if (eslesir(o.baslik || '', k)) return [{ ...o, eslesme: 'baslik' }];
      const c = o.oturum && icerik.get(o.oturum);
      return c ? [{ ...o, eslesme: 'icerik', parca: c.parca, uuid: c.uuid || null }] : [];
    });
  }
  return { ogeler: l, gizli: gizliler.length, dikkat: gizliler.filter(o => o.izin) };
}

// Görev oturumu listede işçi mi: görev oturumu olup kullanıcının açtığı (gorunur) sayılmayan.
export function isciMi(duzen, oturum, gorev, oge = {}) {
  if (oturum && (duzen?.gorunur || []).includes(oturum)) return false;
  const kaynak = oge.kaynak;
  if (kaynak === 'devir') return false;
  if (['ana', 'telefon', 'gecmis'].includes(kaynak)) return false;
  if (['havuz', 'rutin', 'isci', 'gorev'].includes(kaynak)) return true;
  const cwd = String(oge.cwd || '').replace(/\\/g, '/');
  const ilk = `${oge.baslik || ''} ${oge.ilkMesaj || oge.sonMesaj || ''}`;
  return !!gorev || cwd.includes('/cihaz-koprusu-wt/') || /Bu bir git worktree'si|\u00c7ALI\u015eMA KLAS\u00d6R\u00dc|Bridg3 \/ Cihaz K\u00f6pr\u00fcs\u00fc g\u00f6revi/i.test(ilk);
}
