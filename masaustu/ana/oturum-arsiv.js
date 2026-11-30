// Oturum arşivi: eski oturum kayıtları (~/.claude/projects/*/<id>.jsonl + alt ajan klasörü ve Bridg3'ün CLI kayıtları) nitelikli
// nota çevrilip silinir. Önce modelsiz denetimler (değersiz oturum, kalite kapısı: oturum-not.js), sonra ücretsiz modelle en
// çok iki deneme. Not geçmeden kayıt ASLA silinmez ("not zayıf" diye işaretlenir, listede görünür). Kalıcı bilgi kütüphaneye
// eklenir (oturum-kutuphane.js). Açık oturuma ve son N güne dokunulmaz; turda en çok 20 oturum; günde bir kez, seyrek.
// Devredilen oturum (oturum-devir.js): devir notu zaten özet sayılır; yeni bölüm ilk yanıtını alınca eski kayıt hemen silinir.
// Arşiv kaydı: <köprü dizini>/oturum-arsiv.json { kayitlar: { <id>: { durum, baslik, cwd, guncel, zaman, not, devirYeni } }, son }.
'use strict';

const fs = require('fs');
const path = require('path');
const not = require('./oturum-not');
const kutuphane = require('./oturum-kutuphane');
const kategori = require('./oturum-kategori');
const { cevir } = require('./motor');
const { katla } = require('./oturum-ara');

const DOSYA = 'oturum-arsiv.json';
const GUN_MS = 24 * 60 * 60 * 1000;
const VARSAYILAN_GUN = 7, TUR_SINIRI = 20, TUR_TOPLAM = 60;
const YENI_YAZMA_MS = 10 * 60 * 1000; // son 10 dakikada yazılmış kayıt silinmez (başka yerde açık olabilir)
const ZAYIF_BEKLEME_MS = GUN_MS, ZAYIF_AZAMI = 2;
const GUNLUK_ARALIK_MS = 20 * 60 * 60 * 1000, KONTROL_MS = 3 * 60 * 60 * 1000, ILK_MS = 5 * 60 * 1000;
const AZAMI_KAYIT = 2000;
const DEGERSIZ_YAS_MS = 2 * 60 * 60 * 1000, DENEME_AZAMI = 3, DEGERSIZ_BOYUT = 200 * 1024; // "Denemeleri temizle": en çok 3 kullanıcı mesajı, 2 saatten eski
const CLAUDE_KIMLIK = /^[\w-]{1,64}$/;
const NOT_KIMLIK = /^[\w.:-]{1,128}$/;

const tamGun = (g, v = VARSAYILAN_GUN) => (Number.isFinite(g) && g >= 1 && g <= 365 ? Math.floor(g) : v);

// Ham döküm dosyasından sıralı kullanıcı/yanıt olayları (CLI kaydı ve Claude dökümü aynı satır biçiminde).
function mesajlar(dosya) {
  const out = [];
  let ham = '';
  try { ham = not.dokumMetni(dosya).ham; } catch { return out; }
  for (const satir of ham.split('\n')) {
    if (!satir || (!satir.includes('"type":"user"') && !satir.includes('"type":"assistant"'))) continue;
    let o; try { o = JSON.parse(satir); } catch { continue; }
    if (o.isSidechain) continue;
    for (const e of cevir(o)) if ((e.tur === 'ben' || e.tur === 'metin') && e.metin) out.push({ tur: e.tur, metin: String(e.metin), timestamp: o.timestamp });
  }
  return out;
}

function arsivKur({
  dizin, devirDizini, kokler = () => [], cliKayitMod = null, bolumMod = null, acik = () => new Set(), sabit = () => new Set(), silindi = () => {}, ayar = () => ({}),
  uret = async () => ({ hata: 'model-yok' }), kutuphaneYaz = null, simdi = Date.now, gunluk = () => {},
  silici = (y, ozyinelemeli) => fs.rmSync(y, { force: true, recursive: !!ozyinelemeli }), mesajOku = mesajlar,
  zamanlayici = setTimeout, aralikKur = setInterval, temizle = clearTimeout, ilkMs = ILK_MS, kontrolMs = KONTROL_MS,
} = {}) {
  let calisiyor = false, ilk = null, aralik = null, kapali = false;
  const indeksYolu = path.join(dizin, DOSYA);
  const notYolu = id => path.join(devirDizini, `${String(id).replace(/[^\w.:-]/g, '_')}.md`);

  function oku() {
    try { const o = JSON.parse(fs.readFileSync(indeksYolu, 'utf8')); return { kayitlar: o?.kayitlar && typeof o.kayitlar === 'object' ? o.kayitlar : {}, son: Number(o?.son) || 0 }; } catch { return { kayitlar: {}, son: 0 }; }
  }
  function yaz(v) {
    const girdi = Object.entries(v.kayitlar).sort((a, b) => (b[1].zaman || 0) - (a[1].zaman || 0)).slice(0, AZAMI_KAYIT);
    fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
    const gecici = `${indeksYolu}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(gecici, JSON.stringify({ kayitlar: Object.fromEntries(girdi), son: v.son }), { mode: 0o600 });
    fs.renameSync(gecici, indeksYolu);
  }
  const kaydet = (id, kayit) => { const v = oku(); v.kayitlar[id] = kayit; yaz(v); };
  const metinOku = y => { try { return fs.readFileSync(y, 'utf8'); } catch { return null; } };

  // --- Kayıt bulma / tarama (yalnız stat: dökümlerin içi adaylar seçilirken okunmaz) ---
  function taraTum() {
    const l = new Map();
    for (const kok of kokler()) {
      let projeler = [];
      try { projeler = fs.readdirSync(kok, { withFileTypes: true }).filter(d => d.isDirectory()); } catch { continue; }
      for (const p of projeler) {
        let dosyalar = [];
        try { dosyalar = fs.readdirSync(path.join(kok, p.name)).filter(a => a.endsWith('.jsonl')); } catch { continue; }
        for (const a of dosyalar) {
          const dosya = path.join(kok, p.name, a), id = a.slice(0, -6);
          if (!CLAUDE_KIMLIK.test(id) || l.has(id)) continue;
          try { const st = fs.statSync(dosya); l.set(id, { id, tur: 'claude', dosya, kok, guncel: st.mtimeMs, boyut: st.size }); } catch {}
        }
      }
    }
    for (const c of cliKayitMod?.tumu?.() || []) {
      if (l.has(c.id)) continue;
      let boyut = 0; try { boyut = fs.statSync(c.dosya).size; } catch { continue; }
      l.set(c.id, { id: c.id, tur: 'cli', dosya: c.dosya, guncel: c.guncel, boyut, baslik: c.baslik, cwd: c.cwd });
    }
    return l;
  }
  function kayitBul(id) {
    if (cliKayitMod?.bul?.(id)) { const c = (cliKayitMod.tumu?.() || []).find(x => x.id === id); if (c) { try { return { id, tur: 'cli', dosya: c.dosya, guncel: c.guncel, boyut: fs.statSync(c.dosya).size, baslik: c.baslik, cwd: c.cwd }; } catch {} } }
    return taraTum().get(id) || null;
  }
  function ozetOku(aday) {
    if (aday.tur === 'cli') return { baslik: aday.baslik || aday.id, cwd: aday.cwd || '' };
    try {
      const { ham } = not.dokumMetni(aday.dosya);
      const oz = require('./oturumlar').ozetCikar(ham.slice(0, 256 * 1024));
      return { baslik: oz.baslik || aday.id, cwd: oz.cwd || '' };
    } catch { return { baslik: aday.id, cwd: '' }; }
  }
  // Kaydı siler: Claude dökümü + aynı adlı alt ajan klasörü, ya da CLI kaydı. Başka yola dokunmaz.
  function kaydiSil(aday) {
    if (aday.tur === 'cli') return cliKayitMod?.sil?.(aday.id) || false;
    if (!CLAUDE_KIMLIK.test(aday.id) || path.basename(aday.dosya) !== `${aday.id}.jsonl`) return false;
    silici(aday.dosya, false);
    silici(path.join(path.dirname(aday.dosya), aday.id), true);
    return true;
  }
  const ac = id => acik().has(id);
  // Aynı başlık iki notta çıkmasın: çakışırsa tarih, o da çakışırsa kimliğin başı eklenir. Not dosyasının "# başlık" satırı da güncellenir.
  function benzersizBaslik(baslik, id, tarih) {
    const kullanilan = new Set(Object.entries(oku().kayitlar).filter(([k]) => k !== id).map(([, k]) => String(k.baslik || '').toLocaleLowerCase('tr')));
    const gun = new Date(tarih).toISOString().slice(0, 10);
    for (const aday of [baslik, `${baslik.slice(0, 74)} (${gun})`, `${baslik.slice(0, 64)} (${gun}, ${id.slice(0, 6)})`]) if (!kullanilan.has(aday.toLocaleLowerCase('tr'))) return aday;
    return `${baslik.slice(0, 60)} (${gun}, ${id.slice(0, 8)})`;
  }
  function notBasligiYaz(yol, baslik) {
    const m = metinOku(yol);
    if (m == null) return;
    const y = m.replace(/^(---\n[\s\S]*?\n---\n)# .*$/m, (_, on) => `${on}# ${baslik}`);
    if (y !== m) fs.writeFileSync(yol, y, { encoding: 'utf8', mode: 0o600 });
  }

  // --- Değersiz (deneme) oturumlar: gün beklemeden, nota çevrilmeden silinir. Açık ve sabitlenmişe ASLA dokunulmaz. ---
  function degersizMi(a, sim, sabitler, yas) {
    if (ac(a.id) || sabitler.has(a.id) || sim - a.guncel < yas || a.boyut >= DEGERSIZ_BOYUT) return false;
    try { return not.degerlilik(a.dosya, { azami: DENEME_AZAMI }).degersiz; } catch { return false; }
  }
  // Silinecekler (silmeden): { id, baslik, cwd, ... }[]; en eskiden başlar. yas: en az bu kadar eski (ms).
  function degersizAdaylar(yas = DEGERSIZ_YAS_MS) {
    const sim = simdi(), sabitler = sabit();
    return [...taraTum().values()].sort((a, b) => a.guncel - b.guncel).filter(a => degersizMi(a, sim, sabitler, yas)).map(a => ({ ...a, ...ozetOku(a) }));
  }
  // Verilen adayları (yeniden denetleyerek) siler; indekse tek yazım, düzene silinen kimlikler bildirilir.
  function degersizSil(adaylar, yas = DEGERSIZ_YAS_MS) {
    const sim = simdi(), sabitler = sabit(), v = oku(), silinen = [];
    for (const a of adaylar) {
      if (!degersizMi(a, sim, sabitler, yas)) continue;
      try { if (!kaydiSil(a)) continue; } catch (e) { gunluk('degersiz-hata', a.id, e.message); continue; }
      v.kayitlar[a.id] = { durum: 'degersiz', baslik: a.baslik, cwd: a.cwd, guncel: a.guncel, zaman: sim };
      silinen.push(a.id);
    }
    if (silinen.length) { yaz(v); try { silindi(silinen); } catch (e) { gunluk('silindi-hata', e.message); } }
    return { durum: 'bitti', silinen: silinen.length };
  }

  async function kutuphaneyeIlet(metin, cwd) {
    try { return (await kutuphane.kutuphaneyeEkle({ not: metin, cwd }, { dizin, yazIslev: kutuphaneYaz, simdi })).durum; } catch (e) { gunluk('kutuphane-hata', e.message); return 'hata'; }
  }
  // Devir sohbetinin (sohbet-bolum.js) son bölümü silinirken mesajları Bridg3 kaydına kopyalanır; yoksa sohbet sayfası boşalır.
  function sohbetKopyasi(aday) {
    try { const b = bolumMod?.bul?.(aday.id); if (b) bolumMod.kopyaYaz(b.kok, aday.id, mesajOku(aday.dosya)); } catch (e) { gunluk('kopya-hata', e.message); }
  }

  // Tek oturumu işler. Döner: { durum: 'arsiv' | 'degersiz' | 'zayif' | 'acik' | 'yeni' | 'uretilemedi' | 'okunamadi', ... }.
  // elle: kullanıcı sağ tıkla bu oturumu seçip onayladı; 10 dakika sınırı yalnız toplu/otomatik işte uygulanır.
  async function isle(aday, { zorla = false, elle = false } = {}) {
    const sim = simdi();
    if (ac(aday.id)) return { durum: 'acik' };
    if (!elle && sim - aday.guncel < YENI_YAZMA_MS) return { durum: 'yeni' };
    const oz = ozetOku(aday);
    let deger;
    try { deger = not.degerlilik(aday.dosya); } catch { return { durum: 'okunamadi' }; }
    deger.cwd = oz.cwd;
    const v = oku(), onceki = v.kayitlar[aday.id];
    if (deger.degersiz) {
      kaydet(aday.id, { durum: 'degersiz', baslik: oz.baslik, cwd: oz.cwd, guncel: aday.guncel, zaman: sim, satir: String(deger.ilk || oz.baslik).replace(/\s+/g, ' ').slice(0, 120) });
      kaydiSil(aday);
      return { durum: 'degersiz' };
    }
    // Devir notu (ya da önceki turdan kalan not) varsa yeniden üretilmez.
    const yol = notYolu(aday.id);
    let metin = metinOku(yol), kaynak = null, baslik = oz.baslik;
    if (metin && (not.notKalitesi(metin, { kullaniciMesaji: deger.kullaniciMesaji }).gecti || not.devirNotuUygunMu(metin))) kaynak = 'var';
    if (!kaynak) {
      const r = await uret(deger, { kimlik: aday.id, baslik: oz.baslik, cwd: oz.cwd, tarih: new Date(aday.guncel) });
      if (r?.metin) {
        fs.mkdirSync(devirDizini, { recursive: true, mode: 0o700 });
        fs.writeFileSync(yol, r.metin, { encoding: 'utf8', mode: 0o600 });
        metin = r.metin; kaynak = 'uretildi';
        if (r.baslik) { baslik = benzersizBaslik(r.baslik, aday.id, aday.guncel); if (baslik !== r.baslik) { notBasligiYaz(yol, baslik); } }
      } else if (r?.zayif) {
        kaydet(aday.id, { durum: 'zayif', baslik: oz.baslik, cwd: oz.cwd, guncel: aday.guncel, zaman: sim, deneme: (onceki?.deneme || 0) + 1, sonDeneme: sim, nedenler: r.nedenler });
        return { durum: 'zayif', nedenler: r.nedenler };
      } else return { durum: 'uretilemedi', neden: r?.hata || 'bilinmiyor' };
    }
    const k = await kutuphaneyeIlet(metin, oz.cwd);
    sohbetKopyasi(aday);
    kaydiSil(aday);
    kaydet(aday.id, { durum: 'arsiv', baslik, cwd: oz.cwd, guncel: aday.guncel, zaman: sim, not: yol });
    try { kategori.kurallaKaydet(dizin, yol, { cwd: oz.cwd, baslik, metin }); } catch (e) { gunluk('kategori-hata', e.message); }
    return { durum: 'arsiv', kaynak, kutuphane: k, zorla };
  }

  // Sabitlenmiş oturum otomatik turda ve "N günden eskileri temizle"de hiç silinmez.
  function uygunMu(aday, sim, kesim, zorla, sabitler) {
    if (aday.guncel > kesim || ac(aday.id) || sabitler.has(aday.id)) return false;
    const k = oku().kayitlar[aday.id];
    if (k?.durum === 'zayif' && !zorla && ((k.deneme || 0) >= ZAYIF_AZAMI || sim - (k.sonDeneme || 0) < ZAYIF_BEKLEME_MS)) return false;
    return true;
  }
  // Bir tur: yalnız `gun` günden eski, açık olmayan kayıtlar; en eskiden başlayarak en çok `sinir` oturum (değersizler sınırı yemez).
  async function tur({ gun, sinir = TUR_SINIRI, zorla = false } = {}) {
    if (calisiyor) return { durum: 'mesgul' };
    calisiyor = true;
    try {
      const sim = simdi(), kesim = sim - tamGun(gun ?? ayar().oturumArsivGun) * GUN_MS, sabitler = sabit();
      const adaylar = [...taraTum().values()].filter(a => uygunMu(a, sim, kesim, zorla, sabitler)).sort((a, b) => a.guncel - b.guncel);
      const ozet = { toplam: adaylar.length, arsiv: 0, degersiz: 0, zayif: 0, uretilemedi: 0, atlanan: 0, kalan: 0 };
      let sayac = 0, bakilan = 0;
      for (const a of adaylar) {
        if (kapali || sayac >= sinir || bakilan >= TUR_TOPLAM) break;
        bakilan++;
        let r;
        try { r = await isle(a, { zorla }); } catch (e) { gunluk('isle-hata', a.id, e.message); r = { durum: 'okunamadi' }; }
        if (r.durum !== 'degersiz') sayac++;
        if (ozet[r.durum] !== undefined) ozet[r.durum]++; else ozet.atlanan++;
      }
      ozet.kalan = Math.max(0, adaylar.length - bakilan);
      return { durum: 'bitti', ...ozet };
    } finally { calisiyor = false; }
  }
  // Günde bir kez (ayar açıksa); son tur zamanı indekste.
  async function gunlukTur() {
    if (kapali || ayar().oturumArsivAcik === false) return null;
    const v = oku(), sim = simdi();
    if (sim - v.son < GUNLUK_ARALIK_MS) return null;
    v.son = sim; yaz(v);
    return tur({});
  }

  // Devir tuttu (yeni bölüm ilk yanıtını aldı): eski kayıt devir notu özet sayılarak silinir. Eski oturum hâlâ açıksa bekler.
  async function devirArsivle({ eskiId, yeniId, notId = eskiId }) {
    if (ayar().oturumDevirArsivAcik === false) return { durum: 'kapali' };
    if (ac(eskiId)) return { durum: 'bekle' };
    if (sabit().has(eskiId)) return { durum: 'sabit' };
    const aday = kayitBul(eskiId);
    if (!aday) return { durum: 'yok' };
    const yol = notYolu(notId), metin = metinOku(yol);
    if (!metin || !not.devirNotuUygunMu(metin)) return { durum: 'not-bozuk' };
    const oz = ozetOku(aday);
    const k = await kutuphaneyeIlet(metin, oz.cwd);
    kaydiSil(aday);
    kaydet(eskiId, { durum: 'devredildi', baslik: oz.baslik, cwd: oz.cwd, guncel: aday.guncel, zaman: simdi(), not: yol, devirYeni: yeniId || null });
    try { kategori.kurallaKaydet(dizin, yol, { cwd: oz.cwd, baslik: oz.baslik, metin }); } catch (e) { gunluk('kategori-hata', e.message); }
    return { durum: 'devredildi', kutuphane: k };
  }

  // Elle silme ("Sil"): çalışan oturum silinemez. notUret true: önce nota çevrilir (kapıdan geçmezse silinmez).
  async function kullaniciSil(id, { notUret = true } = {}) {
    const aday = kayitBul(id);
    if (!aday) return { durum: 'yok' };
    if (ac(id)) return { durum: 'acik' };
    // Elle silmede 10 dakika sınırı yok: kullanıcı oturumu seçip onayladı, yerelde açık olmadığı ac(id) ile denetlendi.
    if (notUret) return isle(aday, { zorla: true, elle: true });
    kaydiSil(aday);
    const v = oku(); delete v.kayitlar[id]; yaz(v);
    return { durum: 'silindi' };
  }
  // "N günden eskileri temizle": turla aynı yol (kalite kapısı, tur sınırı).
  const temizleGunden = gun => tur({ gun: tamGun(gun), zorla: true });

  // --- Liste ve arama ---
  function satirlar({ sinir = 200 } = {}) {
    const gizli = bolumMod?.eskiBolumler?.() || new Set();
    return Object.entries(oku().kayitlar).filter(([id, k]) => (k.durum === 'arsiv' || k.durum === 'devredildi') && !gizli.has(id))
      .sort((a, b) => (b[1].guncel || 0) - (a[1].guncel || 0)).slice(0, sinir)
      .map(([id, k]) => ({ id, baslik: k.baslik || id, cwd: k.cwd || '', model: null, guncel: k.guncel || k.zaman || 0, arsiv: true, devredildi: k.devirYeni || null, durum: k.durum }));
  }
  const zayifKimlikleri = () => new Set(Object.entries(oku().kayitlar).filter(([, k]) => k.durum === 'zayif').map(([id]) => id));
  const baslikBellek = new Map();
  function notDosyasiBilgisi(yol, st, kayitlar) {
    let b = baslikBellek.get(yol);
    if (!b || b.zaman !== st.mtimeMs) {
      b = { zaman: st.mtimeMs, ...kategori.notBilgisiCikar(metinOku(yol) || '') };
      baslikBellek.set(yol, b);
      if (baslikBellek.size > 600) baslikBellek.delete(baslikBellek.keys().next().value);
    }
    const ad = path.basename(yol, '.md'), temel = ad.replace(/\.okundu$/, '');
    const k = kayitlar[ad] || kayitlar[temel] || null;
    const tarihMs = b.tarih ? Date.parse(b.tarih) : NaN;
    const guncel = k?.guncel || (Number.isFinite(tarihMs) ? tarihMs : st.mtimeMs);
    const baslik = b.baslik || k?.baslik || b.ilkHedef.slice(0, 96) || temel;
    return { id: ad, oturum: b.oturum || temel, dosya: yol, baslik, cwd: b.cwd || k?.cwd || '', guncel, devirYeni: k?.devirYeni || null, durum: k?.durum || 'arsiv', hedef: b.hedef };
  }
  function notOku(id) {
    const sId = String(id || ''), kayitlar = oku().kayitlar, k = kayitlar[sId];
    if (k) {
      const metin = k.not ? metinOku(k.not) : null;
      return { durum: k.durum, metin: metin || k.satir || '', baslik: k.baslik || '', cwd: k.cwd || '', devirYeni: k.devirYeni || null, guncel: k.guncel || 0 };
    }
    if (!devirDizini || !NOT_KIMLIK.test(sId) || sId.includes('..')) return null;
    const yol = path.join(devirDizini, `${sId}.md`);
    let st; try { st = fs.statSync(yol); if (!st.isFile()) return null; } catch { return null; }
    const metin = metinOku(yol);
    if (metin == null) return null;
    const nb = notDosyasiBilgisi(yol, st, kayitlar);
    return { durum: nb.durum, metin, baslik: nb.baslik, cwd: nb.cwd, devirYeni: nb.devirYeni, guncel: nb.guncel };
  }
  function notListesi() {
    const kayitlar = oku().kayitlar, katKayitlar = kategori.oku(dizin).kayitlar, yollar = new Map();
    if (devirDizini) {
      let dosyalar = [];
      try { dosyalar = fs.readdirSync(devirDizini).filter(a => a.endsWith('.md')); } catch {}
      for (const a of dosyalar) {
        const ad = a.slice(0, -3);
        if (!NOT_KIMLIK.test(ad) || ad.includes('..')) continue;
        yollar.set(path.resolve(devirDizini, a), ad);
      }
    }
    for (const [id, k] of Object.entries(kayitlar)) {
      if ((k.durum !== 'arsiv' && k.durum !== 'devredildi') || !k.not) continue;
      const tam = path.resolve(k.not);
      if (!yollar.has(tam)) yollar.set(tam, id);
    }
    const sonuc = [];
    for (const [tam, id] of yollar.entries()) {
      let st; try { st = fs.statSync(tam); if (!st.isFile()) continue; } catch { continue; }
      const nb = notDosyasiBilgisi(tam, st, kayitlar);
      const secim = katKayitlar[tam] || kategori.siniflandir({ cwd: nb.cwd, baslik: nb.baslik, hedef: nb.hedef });
      sonuc.push({ id, oturum: nb.oturum, dosya: tam, baslik: nb.baslik, cwd: nb.cwd, guncel: nb.guncel, kategori: secim.kategori, alt_konu: secim.alt_konu });
    }
    return sonuc.sort((a, b) => (b.guncel || 0) - (a.guncel || 0) || a.baslik.localeCompare(b.baslik));
  }
  const aramaBellek = new Map();
  function metinBellektenOku(yol) {
    let st; try { st = fs.statSync(yol); } catch { return null; }
    let b = aramaBellek.get(yol);
    if (!b || b.zaman !== st.mtimeMs) {
      b = { zaman: st.mtimeMs, metin: metinOku(yol) || '' };
      aramaBellek.set(yol, b);
      if (aramaBellek.size > 600) aramaBellek.delete(aramaBellek.keys().next().value);
    }
    return b.metin;
  }
  function notAra(sorgu, liste = []) {
    const kelimeler = katla(sorgu).split(/\s+/).filter(Boolean);
    if (!kelimeler.length) return [];
    const kayitlar = oku().kayitlar, sonuc = [];
    for (const o of liste) {
      const k = o?.id && kayitlar[o.id];
      if (!k?.not) continue;
      const metin = metinBellektenOku(k.not);
      if (metin == null) continue;
      const duz = katla(metin);
      if (!kelimeler.every(w => duz.includes(w))) continue;
      const satir = metin.split('\n').find(s => kelimeler.some(w => katla(s).includes(w))) || '';
      sonuc.push({ oturum: o.id, uuid: null, ben: false, adet: 1, parca: satir.replace(/^[\s#>*\-]+/, '').slice(0, 160), eslesme: 'not' });
      if (sonuc.length >= 60) break;
    }
    return sonuc;
  }
  function notKategoriAra(sorgu, liste = []) {
    const kelimeler = katla(sorgu).split(/\s+/).filter(Boolean);
    if (!kelimeler.length) return [];
    const kayitlar = oku().kayitlar, sonuc = [];
    for (const o of liste) {
      const yol = o?.dosya || (o?.id && kayitlar[o.id]?.not);
      if (!yol) continue;
      const metin = metinBellektenOku(yol);
      if (metin == null) continue;
      const duz = katla(metin);
      if (!kelimeler.every(w => duz.includes(w))) continue;
      const satir = metin.split('\n').find(s => kelimeler.some(w => katla(s).includes(w))) || '';
      sonuc.push({ oturum: o.id, parca: satir.replace(/^[\s#>*\-]+/, '').slice(0, 160) });
      if (sonuc.length >= 500) break;
    }
    return sonuc;
  }

  function baslat() {
    if (kapali || ilk || aralik) return;
    ilk = zamanlayici(() => { ilk = null; gunlukTur().catch(e => gunluk('gunluk-hata', e.message)); aralik = aralikKur(() => gunlukTur().catch(e => gunluk('gunluk-hata', e.message)), kontrolMs); aralik?.unref?.(); }, ilkMs);
    ilk?.unref?.();
  }
  function durdur() { kapali = true; try { temizle(ilk); clearInterval(aralik); } catch {} ilk = aralik = null; }

  return { baslat, durdur, tur, gunlukTur, isle, devirArsivle, kullaniciSil, temizleGunden, degersizAdaylar, degersizSil, satirlar, zayifKimlikleri, notOku, notListesi, notAra, notKategoriAra, oku, taraTum, kayitBul, notYolu };
}

module.exports = { arsivKur, mesajlar, tamGun, DOSYA, VARSAYILAN_GUN, TUR_SINIRI, YENI_YAZMA_MS };
