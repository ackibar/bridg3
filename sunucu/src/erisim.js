// Uzak erişim (RustDesk) normalde kapalıdır. Laptop makine anahtarıyla ev sahibine erişim ister
// (kopru erisim-iste), telefona bildirim gider; telefon parmak izi ve imzalı "erisim" niyetiyle onaylar ya da
// ana ekrandan doğrudan açar/kapatır. Süre 1/4/12 saat ya da "Ben kapatana kadar" (bitis null). Kapatmak
// imzalıdır ama parmak izi istemez (telefon.js muaf listesi). SSH ve SMB Tailscale üzerinden hep açıktır:
// köprü onları açıp kapatmaz. Asıl işi ev sahibi Mac'in servisi imzayı kendisi doğrulayarak yapar
// (yerel/erisim.js); sunucu yalnız taşır ve durumu gösterir.
// Ayrıca: "Cihazı at" (makinenin köprü anahtarları iptal, Mac'te SSH satırları çıkar), Mac'e gelen
// bağlantıların bildirimi (POST /erisim/baglanti) ve tam kilit isteğinin saklanması (ayarlar.tam_kilit).

import { json, hata, yeniId, cihazAdi, kaydet, ayarAl, kisalt, telefonKim, alanAc, VARSAYILAN_KULLANICI } from './ortak.js';
import { herkeseBildir } from './push.js';
import { baglantiKes, zamanliYayinla, olay } from './yayin.js';
import { bildirimYaz, bildirimDurumGuncelle } from './bildirim.js';

export const ERISIM_HIZMETLERI = ['rustdesk'];
// Laptopta ne istendi → ev sahibinde hangi hizmet açılır. "dosya" onay istemez (DOSYA_BILGI).
export const NE_HIZMET = { ekran: 'rustdesk' };
export const DOSYA_BILGI = 'SMB ve SSH Tailscale üzerinden hep açık';
const NE_AD = { ekran: 'ekran', dosya: 'dosyalar' };
const HIZMET_AD = { ssh: 'SSH', rustdesk: 'RustDesk' };
const ISTEK_OMRU = 3 * 60 * 1000;
const SURE_DK = [15, 720];
const CEVRIMICI_MS = 5 * 60 * 1000;
export const TAILSCALE_PANELI = 'https://login.tailscale.com/admin/machines';

const nesneMi = v => v && typeof v === 'object' && !Array.isArray(v);
// Mac'in bildirdiği makine bilgisi: Tailscale adları { ip: ad }, elle eşleme { ad: [cihaz] }, kendi kimlikleri.
function makineBilgisi(e) {
  const adlar = nesneMi(e.makine_adlari) ? Object.fromEntries(Object.entries(e.makine_adlari).slice(0, 64)
    .filter(([ip, ad]) => /^[0-9a-f.:]{3,45}$/i.test(ip) && cihazAdi(ad)).map(([ip, ad]) => [ip, cihazAdi(ad)])) : null;
  const elle = nesneMi(e.makine_cihazlari) ? Object.fromEntries(Object.entries(e.makine_cihazlari).slice(0, 32)
    .filter(([ad, l]) => cihazAdi(ad) && Array.isArray(l)).map(([ad, l]) => [cihazAdi(ad), l.map(cihazAdi).filter(Boolean).slice(0, 16)])) : null;
  const ev = Array.isArray(e.ev_cihazlari) ? e.ev_cihazlari.map(cihazAdi).filter(Boolean).slice(0, 16) : null;
  return { ...(adlar && { makine_adlari: adlar }), ...(elle && { makine_cihazlari: elle }), ...(ev && { ev_cihazlari: ev }) };
}

// ssh_yonet: eski servis SSH'yi yönetiyordu; yenisi hep false gönderir (SSH köprüden kapanmaz).
// ssh_kilitli: tam kilit açık (anahtarlar Mac'te kilit yedeğinde). bekleyen_kapat: kapatılamayıp yeniden denenenler.
function erisimEki(e) {
  const bekleyen = Array.isArray(e.bekleyen_kapat) ? ERISIM_HIZMETLERI.filter(h => e.bekleyen_kapat.includes(h)) : [];
  return {
    ...(typeof e.ssh_yonet === 'boolean' && { ssh_yonet: e.ssh_yonet }), ...(e.ssh_kilitli === true && { ssh_kilitli: true }),
    ...(bekleyen.length && { bekleyen_kapat: bekleyen }), ...makineBilgisi(e),
  };
}

// Açık mı: süreli açmada bitis gelecekte, süresizde (Ben kapatana kadar) bitis null.
const acikDurum = (e, simdi) => !!e.acik && (e.bitis === null || Number(e.bitis) > simdi);
const hizmetler = l => (Array.isArray(l) ? ERISIM_HIZMETLERI.filter(h => l.includes(h)) : []);

// Servisin bildirdiği durum (cihazlar.erisim): süresi geçmişse kapalı sayılır; null = cihaz desteklemiyor.
export function erisimDurumu(metin, simdi = Date.now()) {
  if (!metin) return null;
  try {
    const e = JSON.parse(metin);
    return { ...(acikDurum(e, simdi) ? { acik: true, bitis: e.bitis === null ? null : Number(e.bitis), hangileri: hizmetler(e.hangileri) } : { acik: false, bitis: 0, hangileri: [] }), ...erisimEki(e) };
  } catch { return null; }
}
export const istekDurumu = (r, simdi = Date.now()) => (r.durum === 'bekliyor' && simdi - r.olusma > ISTEK_OMRU ? 'dustu' : r.durum);

// Bildirim metni için süre (sözlük anahtarı; push.js telefonun dilinde çözer).
const sureMetni = dk => (dk < 60 ? { k: 'push.sure.dk', d: { dk } } : dk % 60 ? { k: 'push.sure.sa_dk', d: { sa: Math.floor(dk / 60), dk: dk % 60 } } : { k: 'push.sure.sa', d: { sa: dk / 60 } });
// Türkçe metinde yönelme ekli ad ("Mac'e"), İngilizcede adın kendisi.
const hedefAdi = ad => ({ tr: yonelme(ad), en: ad });
// "Mac'e", "Ofis'e"; yönelme eki çıkarılamıyorsa "… cihazına". "Mac" "mek" diye okunur: ince ünlü.
function yonelme(ad) {
  const k = ad.toLocaleLowerCase('tr-TR'), sesliler = 'aeıioöuü';
  const sesli = [...k].reverse().find(c => sesliler.includes(c));
  const son = k.slice(-1);
  if (!sesli || !/\p{L}/u.test(son)) return `${ad} cihazına`;
  const ince = /^mac$/.test(k) || 'eiöü'.includes(sesli);
  return `${ad}'${sesliler.includes(son) ? 'y' : ''}${ince ? 'e' : 'a'}`;
}

// --- Makine uçları ---

// Ev sahibinin servisi durumu değişince bildirir. Kapalıdan açığa geçişte telefona haber gider.
async function durumYaz(env, govde, ctx) {
  const cihaz = cihazAdi(govde.cihaz);
  if (!cihaz) return hata('cihaz geçersiz');
  const simdi = Date.now();
  const hangileri = hizmetler(govde.hangileri);
  const bitis = govde.bitis === null ? null : Number(govde.bitis) || 0;
  const yeni = { ...(acikDurum({ acik: govde.acik, bitis }, simdi) && hangileri.length ? { acik: true, bitis, hangileri } : { acik: false, bitis: 0, hangileri: [] }), ...erisimEki(govde) };
  const onceki = await env.DB.prepare('SELECT erisim FROM cihazlar WHERE ad = ?').bind(cihaz).first();
  if (!onceki) return hata('cihaz yok', 404);
  await env.DB.prepare('UPDATE cihazlar SET erisim = ? WHERE ad = ?').bind(JSON.stringify(yeni), cihaz).run();
  const eski = erisimDurumu(onceki.erisim, simdi);
  if (yeni.acik && (!eski?.acik || yeni.hangileri.some(h => !eski.hangileri.includes(h)))) {
    await kaydet(env, cihaz, 'erisim_acik', yeni);
    ctx.waitUntil(herkeseBildir(env, {
      tur: 'guvenlik', etiket: `erisim-durum-${cihaz}`, git: '#uzak',
      baslik: { k: 'push.erisim_acik.baslik', d: { cihaz } },
      govde: { k: 'push.erisim_acik.govde', d: { hizmetler: yeni.hangileri.map(h => HIZMET_AD[h]).join(', '),
        sure: yeni.bitis === null ? { k: 'push.erisim_acik.suresiz' } : sureMetni(Math.round((yeni.bitis - simdi) / 60000)) } },
    }));
  } else if (!yeni.acik && eski?.acik) await kaydet(env, cihaz, 'erisim_kapali', null);
  // Süreli açmada süre dolunca telefonlar hemen görsün (Mac kapattığını ayrıca bildirir; bu, ondan önce gelir).
  if (yeni.acik && yeni.bitis && (!eski?.acik || eski.bitis !== yeni.bitis)) ctx.waitUntil(zamanliYayinla(env, yeni.bitis + 1000, olay('/erisim', { kaynak: 'erisim', cihaz })));
  return json({ ok: true });
}

// Laptoptan erişim isteği. Gereken hizmet zaten açıksa istek açılmaz, adres hemen döner.
async function iste(env, govde, ctx) {
  const kimden = cihazAdi(govde.cihaz), hedef = cihazAdi(govde.hedef), ne = String(govde.ne || '');
  if (!kimden || !hedef || kimden === hedef || !(ne in NE_AD)) return hata('kimden, hedef (farklı) ve ne (ekran, dosya) gerekli');
  const [h, k] = await env.DB.batch([
    env.DB.prepare('SELECT erisim, tailscale FROM cihazlar WHERE ad = ?').bind(hedef),
    env.DB.prepare('SELECT platform FROM cihazlar WHERE ad = ?').bind(kimden),
  ]);
  const c = h.results[0];
  // Dosyalar onay istemez: SMB ve SSH hep açık, laptop Gezgin'i doğrudan açar (yalnız bilgi notu).
  if (ne === 'dosya') return c ? json({ acik: true, adres: c.tailscale || null, bilgi: DOSYA_BILGI }) : hata(`${hedef} bilinmiyor`, 404);
  const e = erisimDurumu(c?.erisim);
  if (!e) return hata(`${hedef} uzak erişimi yönetmiyor (servisi güncel mi?)`, 404);
  if (e.acik && e.hangileri.includes(NE_HIZMET[ne])) return json({ acik: true, adres: c.tailscale || null, bitis: e.bitis });
  if ((await ayarAl(env)).acil) return hata('acil durdurma açık: uzak erişim açılamaz', 423);
  const simdi = Date.now();
  // Aynı istek 3 dk içinde yinelenirse yeni bildirim gönderilmez.
  const bekleyen = await env.DB.prepare("SELECT id FROM erisim_istekleri WHERE kimden = ? AND hedef = ? AND ne = ? AND durum = 'bekliyor' AND olusma > ? ORDER BY olusma DESC LIMIT 1")
    .bind(kimden, hedef, ne, simdi - ISTEK_OMRU).first();
  if (bekleyen) return json({ id: bekleyen.id, acik: false, omur: ISTEK_OMRU });
  const id = yeniId(), kime = VARSAYILAN_KULLANICI;
  await env.DB.prepare("INSERT INTO erisim_istekleri (id, kimden, hedef, ne, durum, olusma, guncel, kullanici) VALUES (?, ?, ?, ?, 'bekliyor', ?, ?, ?)")
    .bind(id, kimden, hedef, ne, simdi, simdi, kime).run();
  await kaydet(env, kimden, 'erisim_iste', { id, hedef, ne });
  // İstek 3 dakikada düşer: o an telefonun onay ekranı ve listesi yenilensin.
  ctx.waitUntil(zamanliYayinla(env, simdi + ISTEK_OMRU + 1000, olay('/erisim', { kaynak: 'erisim', id })));
  const kim = k.results[0]?.platform === 'win32' ? `Laptop (${kimden})` : kimden;
  const baslikObj = { k: 'push.erisim_istek.baslik' };
  const govdeObj = { k: 'push.erisim_istek.govde', d: { kim, hedef: hedefAdi(hedef), ne: { k: `push.erisim_istek.ne_${ne}` } } };
  await bildirimYaz(env, {
    id: `erisim:${id}`,
    kullanici: kime,
    cihaz: hedef,
    tur: 'onay',
    durum: 'bekliyor',
    erisimId: id,
    baslik: baslikObj,
    govde: govdeObj,
    zaman: simdi,
  });
  ctx.waitUntil(herkeseBildir(env, {
    tur: 'erisim', id, cihaz: hedef, etiket: `erisim-${id}`, acil: true, git: `#erisim/${id}`,
    baslik: baslikObj, govde: govdeObj,
  }));
  return json({ id, acik: false, omur: ISTEK_OMRU });
}

// Laptop isteğin sonucunu yoklar: istek durumu, ev sahibinin erişim durumu, adres ve Mac'teki komutun sonucu.
async function istekOku(env, id, cihaz) {
  const r = await env.DB.prepare('SELECT * FROM erisim_istekleri WHERE id = ?').bind(id).first();
  if (!r) return hata('istek yok', 404);
  if (cihaz && r.kimden !== cihaz) return hata('başka cihazın isteği', 403);
  const c = await env.DB.prepare('SELECT erisim, tailscale FROM cihazlar WHERE ad = ?').bind(r.hedef).first();
  const k = r.komut ? await env.DB.prepare('SELECT durum, sonuc FROM komutlar WHERE id = ?').bind(r.komut).first() : null;
  return json({ durum: istekDurumu(r), ne: r.ne, gerekli: NE_HIZMET[r.ne], erisim: erisimDurumu(c?.erisim), adres: c?.tailscale || null, komut: k ? alanAc(k, 'sonuc') : null });
}

// --- Fiziksel makineler ("Cihazı at" listesi) ---

// Bir makinenin köprü kimlikleri (PC1 = Win, Win-2, Win-GM) şöyle birleşir: 1) ev sahibi Mac'in elle
// eşlemesi (ayar.erisim.makine_cihazlari), 2) aynı Tailscale adresi (adı Mac'in gördüğü Tailscale makine adı),
// 3) kalanlar tek başına. Ev sahibi Mac'in kendi kimlikleri (Mac, Mac-2, Mac-GM) listede yer almaz.
// cihazlar: { ad, platform, son, tailscale, erisim } satırları; anahtarli: makineler tablosundaki cihaz adları.
export function makineGruplari(cihazlar, anahtarli = null, simdi = Date.now()) {
  const evler = cihazlar.filter(c => c.erisim).map(c => { try { return { c, e: JSON.parse(c.erisim) || {} }; } catch { return { c, e: {} }; } });
  const bilgi = evler.map(x => makineBilgisi(x.e));
  const adlar = Object.assign({}, ...bilgi.map(b => b.makine_adlari || {}));
  const elle = Object.assign({}, ...bilgi.map(b => b.makine_cihazlari || {}));
  const evKimlik = new Set(evler.flatMap((x, i) => [x.c.ad, ...(bilgi[i].ev_cihazlari || [])]));
  const evIp = new Set(evler.map(x => x.c.tailscale).filter(Boolean));
  const ada = new Map(cihazlar.map(c => [c.ad, c]));
  const gruplar = new Map(), yerli = new Set();
  const disarida = c => !yerli.has(c.ad) && !evKimlik.has(c.ad) && !(c.tailscale && evIp.has(c.tailscale));
  const ekle = (ad, c) => { if (!gruplar.has(ad)) gruplar.set(ad, []); gruplar.get(ad).push(c); yerli.add(c.ad); };
  for (const [ad, l] of Object.entries(elle)) for (const n of l) { const c = ada.get(n); if (c && disarida(c)) ekle(ad, c); }
  for (const c of cihazlar) {
    if (!disarida(c) || !c.tailscale) continue;
    const ayni = [...gruplar].find(([, l]) => l.some(x => x.tailscale === c.tailscale));
    ekle(ayni?.[0] || adlar[c.tailscale] || c.ad, c);
  }
  for (const c of cihazlar) if (disarida(c)) ekle(c.ad, c);
  return [...gruplar].map(([ad, l]) => ({
    ad, cihazlar: l.map(c => c.ad).sort(), platform: l[0].platform || null, ip: l.find(c => c.tailscale)?.tailscale || null,
    cevrimici: l.some(c => simdi - (c.son || 0) < CEVRIMICI_MS),
    ...(anahtarli && { anahtarli: l.some(c => anahtarli.has(c.ad)) }),
  })).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
}

export async function makineListesi(env, simdi = Date.now(), cihazSatirlari = null) {
  if (cihazSatirlari) {
    const m = await env.DB.prepare('SELECT cihaz FROM makineler').all();
    return makineGruplari(cihazSatirlari, new Set(m.results.map(r => r.cihaz)), simdi);
  }
  const [c, m] = await env.DB.batch([
    env.DB.prepare('SELECT ad, platform, son, tailscale, erisim FROM cihazlar ORDER BY ad'),
    env.DB.prepare('SELECT cihaz FROM makineler'),
  ]);
  return makineGruplari(c.results, new Set(m.results.map(r => r.cihaz)), simdi);
}

// --- Cihazı at (telefondan, parmak izi ve imzalı "cihaz_at" niyetiyle) ---

// Makine: { tur: 'cihaz_at', cihaz: <ev sahibi Mac>, makine, cihazlar }. Makinenin bütün köprü anahtarları silinir
// (istekleri 401 alır), canlı bağlantıları kesilir; bekleyen erişim istekleri, görevleri ve davetleri düşer.
// Ev sahibi Mac'e "cihaz_at" komutu gider: SSH anahtar satırlarını çıkarır, RustDesk'i kapatır.
// Telefon: { tur: 'cihaz_at', hedef_telefon }: telefonun anahtarı iptal edilir. Geri dönüş yalnız yeniden
// eşleştirmeyle (makine: kopru davet / katil; telefon: kopru eslestir).
export async function cihazAt(env, t, g, ctx, komutEkle, telefonKuyrugunuTemizle) {
  const n = t.imzali?.niyet;
  if (!n) return hata('hata.cihaz_at_imza');
  const simdi = Date.now();
  if (n.hedef_telefon !== undefined) {
    const id = String(n.hedef_telefon);
    if (id === t.id) return hata('hata.telefon_kendini_atamaz', 400);
    // Telefon başka bir telefonu atabilir (tek kullanıcı).
    const r = await env.DB.prepare(`UPDATE telefonlar SET iptal = 1 WHERE id = ? AND iptal = 0 RETURNING ad`).bind(id).first();
    if (!r) return hata('hata.telefon_atilmis', 404);
    await telefonKuyrugunuTemizle(env, id);
    await kaydet(env, telefonKim(t), 'cihaz_at', { telefon: id, ad: r.ad });
    ctx.waitUntil(herkeseBildir(env, { tur: 'guvenlik', etiket: `at-${id}`, git: '#acil', baslik: { k: 'push.at.baslik', d: { ad: r.ad } }, govde: { k: 'push.at.govde_telefon' } }));
    return json({ ok: true, ad: r.ad, tur: 'telefon' });
  }
  const makine = cihazAdi(n.makine);
  const istenen = Array.isArray(n.cihazlar) ? [...new Set(n.cihazlar.map(cihazAdi))].sort() : [];
  if (!makine || !istenen.length || istenen.some(c => !c)) return hata('hata.makine_cihazlar_gerekli');
  const grup = (await makineListesi(env, simdi)).find(x => x.ad === makine);
  if (!grup) return hata('hata.makine_bulunamadi', 404, { makine });
  if (grup.cihazlar.join('\n') !== istenen.join('\n')) return hata('hata.makine_listesi_degisti', 409);
  const yer = istenen.map(() => '?').join(',');
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM makineler WHERE cihaz IN (${yer})`).bind(...istenen),
    env.DB.prepare(`DELETE FROM makine_davetleri WHERE olusturan IN (${yer})`).bind(...istenen),
    env.DB.prepare(`UPDATE erisim_istekleri SET durum = 'reddedildi', guncel = ? WHERE durum = 'bekliyor' AND kimden IN (${yer})`).bind(simdi, ...istenen),
    env.DB.prepare(`UPDATE gorevler SET durum = 'iptal', guncel = ? WHERE durum IN ('bekliyor', 'basladi') AND kimden IN (${yer})`).bind(simdi, ...istenen),
  ]);
  await Promise.all(istenen.map(c => baglantiKes(env, `makine:${c}`)));
  await kaydet(env, telefonKim(t), 'cihaz_at', { makine, cihazlar: istenen });
  // Ev sahibi Mac (imzalı niyetteki cihaz) SSH satırlarını kendisi çıkarır; acil açıkken de teslim edilir.
  let komut = null;
  const ev = cihazAdi(n.cihaz);
  if (ev && ev !== makine && !istenen.includes(ev)) {
    const c = await env.DB.prepare('SELECT erisim FROM cihazlar WHERE ad = ?').bind(ev).first();
    if (c?.erisim) komut = (await (await komutEkle(env, t, { cihaz: ev, tur: 'cihaz_at', metin: JSON.stringify({ makine, cihazlar: istenen }) })).json()).id;
  }
  ctx.waitUntil(herkeseBildir(env, {
    tur: 'guvenlik', etiket: `at-${makine}`, git: '#acil',
    baslik: { k: 'push.at.baslik', d: { ad: makine } },
    govde: komut ? { k: 'push.at.govde_makine_ssh', d: { cihazlar: istenen.join(', '), ev } } : { k: 'push.at.govde_makine', d: { cihazlar: istenen.join(', ') } },
  }));
  return json({ ok: true, tur: 'makine', makine, cihazlar: istenen, komut, ev: komut ? ev : null, tailscale: TAILSCALE_PANELI });
}

// --- Bağlantı bildirimleri (ev sahibi Mac, yerel/baglanti-izle.js) ---

// "PC1 Mac'e SSH ile bağlandı · 14:32". Makine adı "Cihazı at" listesindekiyle aynıdır (Tailscale adresinden);
// bulunamazsa Mac'in Tailscale adı ya da adres. Bildirim doğrudan "Cihazı at" ekranını açar.
async function baglantiYaz(env, govde, ctx) {
  const cihaz = cihazAdi(govde.cihaz), hizmet = String(govde.hizmet || '');
  if (!cihaz || !HIZMET_AD[hizmet]) return hata('cihaz ve hizmet (ssh, rustdesk) gerekli');
  const ip = /^[0-9a-f.:]{3,45}$/i.test(String(govde.ip || '')) ? String(govde.ip) : null;
  const { results } = await env.DB.prepare('SELECT ad, platform, son, tailscale, erisim FROM cihazlar ORDER BY ad').all();
  if (!results.find(c => c.ad === cihaz)?.erisim) return hata('bu cihaz uzak erişimi yönetmiyor', 403);
  const grup = ip ? makineGruplari(results).find(g => g.cihazlar.some(a => results.find(c => c.ad === a)?.tailscale === ip)) : null;
  const bilinen = grup?.ad || cihazAdi(govde.makine) || (govde.kim ? kisalt(String(govde.kim), 40) : null) || ip;
  const makine = bilinen || 'Bilinmeyen biri';
  const saat = /^\d\d:\d\d$/.test(String(govde.saat || '')) ? govde.saat : new Date().toISOString().slice(11, 16);
  await kaydet(env, cihaz, 'baglanti', { hizmet, ip, makine });
  ctx.waitUntil(herkeseBildir(env, {
    tur: 'guvenlik', etiket: `baglanti-${hizmet}-${ip || makine}-${saat}`, acil: true,
    git: grup ? `#acil/at/${encodeURIComponent(grup.ad)}` : '#acil',
    baslik: { k: 'push.baglanti.baslik', d: { makine: bilinen || { k: 'push.baglanti.bilinmeyen' }, hedef: hedefAdi(cihaz), hizmet: HIZMET_AD[hizmet], saat } },
    govde: grup ? { k: 'push.baglanti.govde_at', d: { ad: grup.ad } } : { k: 'push.baglanti.govde_acil' },
  }));
  return json({ ok: true, makine });
}

// --- Tam kilit isteği (ayarlar.tam_kilit) ---
// Sunucu imzayı yalnız biçimce denetler, asıl doğrulamayı Mac yapar: telefondan geldiyse güvenilen telefonun
// ECDSA imzası, Windows'tan geldiyse ekip anahtarı (HMAC). Mac doğrulamadan SSH'ye dokunmaz.
export async function tamKilitYaz(env, kayit) {
  await env.DB.prepare("INSERT INTO ayarlar (anahtar, deger) VALUES ('tam_kilit', ?) ON CONFLICT(anahtar) DO UPDATE SET deger = excluded.deger")
    .bind(JSON.stringify({ ...kayit, zaman: Date.now() })).run();
}
export const tamKilitSil = env => env.DB.prepare("DELETE FROM ayarlar WHERE anahtar = 'tam_kilit'").run();
export async function tamKilitOku(env) {
  const r = await env.DB.prepare("SELECT deger FROM ayarlar WHERE anahtar = 'tam_kilit'").first();
  try { return r ? JSON.parse(r.deger) : null; } catch { return null; }
}
// Windows'tan gelen niyet: { v: 1, tur: 'tam_kilit', id, zaman, kimden } ve ekip HMAC'i (64 hex).
export function makineTamKilidi(tam, cihaz) {
  const n = tam?.niyet;
  if (!n || n.v !== 1 || n.tur !== 'tam_kilit' || !/^[0-9a-f]{16,32}$/.test(String(n.id)) || n.kimden !== cihaz) return null;
  if (Math.abs(Date.now() - Number(n.zaman)) > 10 * 60 * 1000 || !/^[0-9a-f]{64}$/.test(String(tam.imza || ''))) return null;
  return { kaynak: 'makine', cihaz, niyet: JSON.stringify({ v: 1, tur: 'tam_kilit', id: n.id, zaman: n.zaman, kimden: n.kimden }), imza: tam.imza };
}

export async function erisimMakine(env, ctx, y, parca, url, govde) {
  if (parca[0] !== 'erisim') return null;
  if (y === 'POST' && parca[1] === 'baglanti' && parca.length === 2) return baglantiYaz(env, await govde(), ctx);
  if (y === 'POST' && parca[1] === 'durum' && parca.length === 2) return durumYaz(env, await govde(), ctx);
  if (y === 'POST' && parca[1] === 'iste' && parca.length === 2) return iste(env, await govde(), ctx);
  if (y === 'GET' && parca[1] === 'istek' && parca.length === 3) return istekOku(env, parca[2], cihazAdi(url.searchParams.get('cihaz')));
  return null;
}

// --- Telefon uçları ---

// Telefon ana ekranı ve onay ekranı için: son 10 dakikanın istekleri (tümü).
export async function erisimIstekleri(env) {
  const simdi = Date.now();
  const { results } = await env.DB.prepare(`SELECT id, kimden, hedef, ne, durum, olusma FROM erisim_istekleri WHERE olusma > ? ORDER BY olusma DESC LIMIT 20`)
    .bind(simdi - 10 * 60 * 1000).all();
  return results.filter(r => NE_HIZMET[r.ne]).map(r => ({ ...r, durum: istekDurumu(r, simdi), hizmet: NE_HIZMET[r.ne], bitis: r.olusma + ISTEK_OMRU }));
}

// İmzalı "erisim" niyeti (telefon.js imzaDenetle'den geçmiş): alanlar niyetten alınır.
// { tur: 'erisim', cihaz, ac, sure_dk (15..720 ya da null: Ben kapatana kadar), hangileri, istek? }.
// Eski telefonun gönderdiği "ssh" atlanır. komutEkle: telefon.js'deki kuyruğa ekleme.
export async function erisimKomutu(env, t, g, ctx, komutEkle) {
  const n = t.imzali?.niyet;
  if (!n) return hata('hata.erisim_imza');
  const cihaz = cihazAdi(n.cihaz);
  if (!cihaz || cihaz !== cihazAdi(g.cihaz)) return hata('hata.niyet_uyusmuyor');
  if (typeof n.ac !== 'boolean') return hata('hata.erisim_ac_kapat');
  if (n.ac) {
    if (n.sure_dk != null && (!Number.isInteger(n.sure_dk) || n.sure_dk < SURE_DK[0] || n.sure_dk > SURE_DK[1])) return hata('hata.erisim_sure', 400, { alt: SURE_DK[0], ust: SURE_DK[1] });
    const l = Array.isArray(n.hangileri) ? n.hangileri.filter(h => h !== 'ssh') : [];
    if (!l.length || l.some(h => !ERISIM_HIZMETLERI.includes(h))) return hata('hata.erisim_hizmet');
  }
  const c = await env.DB.prepare('SELECT erisim FROM cihazlar WHERE ad = ?').bind(cihaz).first();
  if (!c?.erisim) return hata('hata.erisim_yonetmiyor', 404, { cihaz });
  let istek = null;
  if (n.istek !== undefined) {
    istek = await env.DB.prepare('SELECT * FROM erisim_istekleri WHERE id = ?').bind(String(n.istek)).first();
    if (!istek || istek.hedef !== cihaz || !n.ac) return hata('hata.istek_yok', 404);
    if (istekDurumu(istek) !== 'bekliyor') return hata(istekDurumu(istek) === 'dustu' ? 'hata.istek_suresi_doldu' : 'hata.istek_beklemiyor', 409);
  }
  const yanit = await komutEkle(env, t, { cihaz, tur: 'erisim', metin: JSON.stringify({ ac: n.ac, sure_dk: n.sure_dk ?? null, hangileri: n.hangileri }) });
  const { id } = await yanit.clone().json();
  if (istek) {
    await env.DB.prepare("UPDATE erisim_istekleri SET durum = 'onaylandi', komut = ?, telefon = ?, guncel = ? WHERE id = ? AND durum = 'bekliyor'")
      .bind(id, t.id, Date.now(), istek.id).run();
    await bildirimDurumGuncelle(env, { id: `erisim:${istek.id}`, erisimId: istek.id }, { durum: 'onaylandi', okundu: 1 });
    ctx.waitUntil(herkeseBildir(env, { tur: 'kapat', etiket: `erisim-${istek.id}` }));
  }
  return yanit;
}

export async function erisimReddet(env, t, id, ctx) {
  const r = await env.DB.prepare("UPDATE erisim_istekleri SET durum = 'reddedildi', telefon = ?, guncel = ? WHERE id = ? AND durum = 'bekliyor'")
    .bind(t.id, Date.now(), id).run();
  if (!r.meta.changes) return hata('hata.istek_beklemiyor', 409);
  await bildirimDurumGuncelle(env, { id: `erisim:${id}`, erisimId: id }, { durum: 'reddedildi', okundu: 1 });
  await kaydet(env, telefonKim(t), 'erisim_red', id);
  ctx.waitUntil(herkeseBildir(env, { tur: 'kapat', etiket: `erisim-${id}` }));
  return json({ ok: true });
}
