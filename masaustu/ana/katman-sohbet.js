// Üst katmanın içeriği (katman.js pencereyi ve kipi yönetir): bağlam, ekler (pano / ekran), hızlı eylemler ve küçük sohbet.
// Sohbet, Bridg3'ün mevcut sohbet altyapısını kullanır (b.sohbet: ana.js sohbetAc / sohbetGonder / izinKarari). Katmanın kendi
// oturumu ve dökümü vardır (userData/katman-oturum.json: son oturum + son mesajlar); "Bridg3'te aç" aynı sohbeti ana pencerede açar.
// Pano, ekran görüntüsü ve bağlam yalnız kullanıcı düğmeye bastığında / katman açılırken okunur; arka planda hiçbiri okunmaz.

const fs = require('fs');
const path = require('path');
const { baglamOku } = require('./katman-baglam');
const { eylemListesi, profilSec, mesajKur, istemKur, PANO_UZUNLUK } = require('./katman-eylem');
const mesaj = require('./katman-mesaj');

const GORUNTU_BEKLEME_MS = 150; // ekran görüntüsünden önce katmanın çizimden kalkması için
const UYARI_MS = 6000;
const ESKI_MS = 24 * 3600 * 1000;
const bekle = ms => new Promise(r => setTimeout(r, ms));

// b: { t, platform, ayarAl(), ayarYaz(yama), hesaplar() → [{ no, ad }], sohbet: { ac(o) → { anahtar }, gonder(anahtar, metin, yollar), izin(anahtar, id, karar),
//      durdur(anahtar), kapat(anahtar) }, ekIzni(yol), ac(hedef), gorevAc({ metin, yollar }), clipboard, desktopCapturer, screen, ekranIzni() → string | undefined,
//      calistir (bağlam komutları; testte sahte), tmpDizin, oturumYolu, pencere() → BrowserWindow | null, yayinla() }
function kur(b) {
  const { t } = b;
  const d = mesaj.yeniDurum();
  let anahtar = null, oturumKimligi = null, baglam = null, taslak = [], sayac = 0, uyari = '', uyariZaman = null, kayitZamani = null, bekleyen = null;
  const olusturulan = [];

  // --- Kalıcı döküm ---
  try {
    const k = JSON.parse(fs.readFileSync(b.oturumYolu, 'utf8'));
    if (typeof k?.oturum === 'string') oturumKimligi = k.oturum;
    if (Array.isArray(k?.mesajlar)) d.mesajlar = k.mesajlar.filter(m => m && typeof m.metin === 'string' && typeof m.rol === 'string').slice(-mesaj.AZAMI_MESAJ).map(m => ({ ...m, canli: false }));
  } catch {}
  function kaydet() {
    clearTimeout(kayitZamani);
    kayitZamani = setTimeout(() => {
      try { fs.mkdirSync(path.dirname(b.oturumYolu), { recursive: true }); fs.writeFileSync(b.oturumYolu, JSON.stringify({ oturum: oturumKimligi, mesajlar: d.mesajlar })); } catch {}
    }, 300);
  }
  // Eski geçici görüntüler (önceki açılışlardan) silinir.
  try { for (const ad of fs.readdirSync(b.tmpDizin)) { const y = path.join(b.tmpDizin, ad); if (Date.now() - fs.statSync(y).mtimeMs > ESKI_MS) fs.unlinkSync(y); } } catch {}

  const hesapNo = () => { const l = b.hesaplar(); const s = Number(b.ayarAl().hesap); return l.some(h => h.no === s) ? s : l[0]?.no || 1; };
  const etiketler = () => ({ baglam: t('masaustu.katman.baglam.etiket'), pano: t('masaustu.katman.pano.etiket') });
  function uyar(m) {
    uyari = m || '';
    clearTimeout(uyariZaman);
    if (m) uyariZaman = setTimeout(() => { uyari = ''; b.yayinla(); }, UYARI_MS);
    b.yayinla();
  }

  // --- Bağlam: katman açılırken (öne gelmeden önce) bir kez ---
  async function baglamYenile() { baglam = await baglamOku({ platform: b.platform, calistir: b.calistir }); }
  function baglamDurumu() {
    if (!baglam?.uygulama) return { satir: t('masaustu.katman.baglam.okunamadi'), izin: baglam ? baglam.izin : true, ipucu: baglam?.izin === false ? t('masaustu.katman.baglam.izin_ipucu') : '' };
    if (!baglam.izin) return { satir: t('masaustu.katman.baglam.izin_yok', { uygulama: baglam.uygulama }), izin: false, ipucu: t('masaustu.katman.baglam.izin_ipucu') };
    return { satir: baglam.baslik ? `${baglam.uygulama} — ${baglam.baslik}` : baglam.uygulama, izin: true, ipucu: '' };
  }

  // --- Ekler ---
  function dosyaYaz(png, onek) {
    fs.mkdirSync(b.tmpDizin, { recursive: true, mode: 0o700 });
    const yol = path.join(b.tmpDizin, `${onek}-${Date.now()}-${++sayac}.png`);
    fs.writeFileSync(yol, png, { mode: 0o600 });
    b.ekIzni(yol);
    olusturulan.push(yol);
    return yol;
  }
  async function pano() {
    const metin = String(b.clipboard.readText() || '');
    const resim = b.clipboard.readImage();
    let eklendi = false;
    if (metin.trim()) { taslak.push({ id: `o${++sayac}`, tur: 'metin', ad: t('masaustu.katman.pano.etiket'), metin: metin.slice(0, PANO_UZUNLUK) }); eklendi = true; }
    if (resim && !resim.isEmpty()) { taslak.push({ id: `o${++sayac}`, tur: 'gorsel', ad: t('masaustu.katman.pano.etiket'), yol: dosyaYaz(resim.toPNG(), 'pano') }); eklendi = true; }
    if (eklendi) uyar(''); else uyar(t('masaustu.katman.pano.bos'));
    return { eklendi };
  }
  // Katmanın kendisi görüntüde çıkmasın: görüntü alınırken saydamlığı sıfırlanır (kullanıcının bastığı anda, bir kez).
  async function ekran() {
    if (['denied', 'restricted'].includes(b.ekranIzni?.())) { uyar(t('masaustu.katman.ekran.izin_yok')); return { hata: 'izin' }; }
    const w = b.pencere();
    const e = w ? b.screen.getDisplayMatching(w.getBounds()) : b.screen.getPrimaryDisplay();
    let kaynaklar = [];
    try {
      w?.setOpacity(0);
      await bekle(GORUNTU_BEKLEME_MS);
      kaynaklar = await b.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(e.size.width * (e.scaleFactor || 1)), height: Math.round(e.size.height * (e.scaleFactor || 1)) } });
    } catch { kaynaklar = []; } finally { w?.setOpacity(1); }
    const k = kaynaklar.find(s => String(s.display_id) === String(e.id)) || kaynaklar[0];
    if (!k || k.thumbnail.isEmpty()) { uyar(t('masaustu.katman.ekran.izin_yok')); return { hata: 'izin' }; }
    taslak.push({ id: `o${++sayac}`, tur: 'gorsel', ad: t('masaustu.katman.ekran.ad'), yol: dosyaYaz(k.thumbnail.toPNG(), 'ekran') });
    uyar('');
    return { eklendi: true };
  }
  function ekKaldir(id) { taslak = taslak.filter(o => o.id !== id); b.yayinla(); }

  // --- Sohbet ---
  function oturumAc() {
    if (anahtar) return;
    const a = b.ayarAl();
    anahtar = b.sohbet.ac({ hesap: hesapNo(), model: a.model, efor: a.efor, baslik: t('masaustu.katman.baslik'), ...(oturumKimligi ? { oturum: oturumKimligi } : {}) }).anahtar;
  }
  // gorunen: sohbette görünen metin (kullanıcının yazdığı / eylemin adı); mesaj: Claude'a giden metin.
  function teslim({ gorunen, metin, onayli = false }) {
    const yollar = taslak.filter(o => o.tur === 'gorsel').map(o => o.yol);
    mesaj.benEkle(d, gorunen, taslak.map(o => o.ad));
    taslak = [];
    try { oturumAc(); b.sohbet.gonder(anahtar, metin, yollar); bekleyen = onayli ? null : { gorunen, metin, yollar }; } catch (e) { mesaj.olayUygula(d, { tur: 'bitti', hata: true, sonuc: t('masaustu.katman.sohbet.hata', { hata: e?.message || String(e) }) }); anahtar = null; }
    kaydet();
    b.yayinla();
    return { ok: true };
  }
  async function gonder(metin) {
    const yazi = String(metin || '').trim();
    if (!yazi && !taslak.length) return { bos: true };
    if (bekleyen?.tur === 'uyari') return { bekliyor: true };
    // Soğuk önbellek uyarısı (mesajı tutup önce sıkıştırmayı öneren yol) kaldırıldı: kullanıcının mesajı hiçbir koşulda
    // bekletilmez ya da değiştirilmez (token tasarrufu kuralı, 26 Eki). katmanOnbellekEsik / katmanOnbellekUyariKapali artık okunmaz.
    const ayar = b.ayarAl();
    const m = mesajKur({ metin: yazi, baglam, baglamAcik: ayar.katmanBaglam === true, panolar: taslak.filter(o => o.tur === 'metin').map(o => o.metin), etiketler: etiketler() });
    return teslim({ gorunen: yazi, metin: m });
  }
  function bekleyenEylem(eylem) {
    if (!bekleyen) return { hata: 'yok' };
    const p = bekleyen;
    if (eylem === 'compact') {
      try { oturumAc(); b.sohbet.gonder(anahtar, '/compact', []); } catch { return { hata: 'gonder' }; }
      bekleyen = { ...p, tur: 'sikistirma' };
      b.yayinla(); return { ok: true, compact: true };
    }
    bekleyen = null;
    return teslim({ gorunen: p.gorunen, metin: p.metin, onayli: true });
  }
  // Hızlı eylem: yalnız kullanıcı eyleme bastığında pano / ekran eklenir (eylemin ek'i); istem, bağlam ve ekler mesaja kurulur.
  async function eylem(id) {
    const ayar = b.ayarAl();
    const secim = profilSec({ uygulama: baglam?.uygulama, profiller: ayar.katmanProfiller, eylemler: ayar.katmanEylemler }, t);
    const e = secim.eylemler.find(x => x.id === id) || eylemListesi(ayar.katmanEylemler, t).find(x => x.id === id);
    if (!e) return { hata: 'yok' };
    if (e.ek === 'pano' && !taslak.some(o => o.tur === 'metin')) await pano();
    if (e.ek === 'ekran' && !taslak.some(o => o.tur === 'gorsel')) await ekran();
    const r = istemKur({ eylem: e, baglam, baglamAcik: ayar.katmanBaglam === true, ogeler: taslak, etiketler: etiketler() });
    if (r.eksik) { uyar(t('masaustu.katman.eylem.eksik')); return { eksik: true }; }
    if (r.tur === 'gorev') {
      b.gorevAc({ metin: r.metin, yollar: taslak.filter(o => o.tur === 'gorsel').map(o => o.yol) });
      taslak = [];
      uyar(t('masaustu.katman.eylem.gorev_acildi'));
      return { gorev: true };
    }
    return teslim({ gorunen: e.ad, metin: r.metin });
  }
  function yeni() {
    if (anahtar) { try { b.sohbet.kapat(anahtar); } catch {} }
    anahtar = null; oturumKimligi = null; taslak = [];
    Object.assign(d, mesaj.yeniDurum());
    kaydet();
    b.yayinla();
    return { ok: true };
  }
  function hesap(no) {
    if (!b.hesaplar().some(h => h.no === Number(no)) || Number(no) === hesapNo()) return { ok: true };
    b.ayarYaz({ hesap: Number(no) });
    if (anahtar || oturumKimligi) yeni(); else b.yayinla(); // oturum hesabına bağlı: hesap değişince yeni sohbet
    return { ok: true };
  }
  function izin(id, karar) {
    if (!anahtar || !d.izinler.some(i => i.id === id)) return { hata: 'yok' };
    b.sohbet.izin(anahtar, String(id), karar === 'izin' ? 'izin' : 'red');
    mesaj.olayUygula(d, { tur: 'izin-karar', id });
    b.yayinla();
    return { ok: true };
  }
  function durdur() { if (anahtar) b.sohbet.durdur(anahtar); return { ok: true }; }
  function bridg3teAc() {
    const ilk = d.mesajlar.find(m => m.rol === 'ben')?.metin || '';
    b.ac(anahtar ? { bolum: 'sohbet', anahtar, istem: ilk } : { bolum: 'sohbet' });
    return { ok: true };
  }
  function baglamAc(v) { b.ayarYaz({ katmanBaglam: v === true }); b.yayinla(); return { ok: true }; }
  function tema() { b.ayarYaz({ katmanTema: b.ayarAl().katmanTema === 'acik' ? 'koyu' : 'acik' }); b.yayinla(); return { ok: true }; }

  // ana.js'in sohbet olay akışından: katmanın kendi oturumunun olayları dökümü günceller.
  function sohbetOlayi(k, e) {
    if (!anahtar || k !== anahtar) return;
    if (e.tur === 'basladi' && e.oturum) { oturumKimligi = e.oturum; kaydet(); }
    if (e.tur === 'kanca-blok') { bekleyen = { ...(bekleyen || {}), tur: 'kanca', neden: String(e.neden || '') }; d.mesajlar.push({ rol: 'bilgi', metin: t('masaustu.katman.sohbet.kanca_engeli', { neden: bekleyen.neden }) }); b.yayinla(); return; }
    if (e.tur === 'bitti' && bekleyen?.tur === 'sikistirma') { const p = bekleyen; bekleyen = null; teslim({ gorunen: p.gorunen, metin: p.metin, onayli: true }); return; }
    if (mesaj.olayUygula(d, e)) { if (['bitti', 'metin'].includes(e.tur)) kaydet(); b.yayinla(true); }
    if (e.tur === 'kapandi') anahtar = null; // süreç bitti: sonraki mesaj aynı oturumu yeniden açar
  }

  const METIN = ['baslik', 'baglam.ekle', 'pano.ekle', 'ekran.ekle', 'sohbet.giris', 'sohbet.gonder', 'sohbet.durdur', 'sohbet.yeni', 'sohbet.bridg3te_ac', 'sohbet.mikrofon', 'sohbet.mikrofon_bitir', 'sohbet.mikrofon_izin', 'sohbet.mikrofon_destek_yok', 'sohbet.mikrofon_hata', 'sohbet.ses_hata', 'sohbet.kucult',
    'sohbet.kaldir', 'sohbet.calisiyor', 'sohbet.izin_ver', 'sohbet.reddet', 'sohbet.bos', 'tema.degistir', 'hap_ipucu'];
  function durum() {
    const a = b.ayarAl();
    const hesaplar = b.hesaplar();
    const metin = Object.fromEntries(METIN.map(k => [k, t(`masaustu.katman.${k}`)]));
    const secim = profilSec({ uygulama: baglam?.uygulama, profiller: a.katmanProfiller, eylemler: a.katmanEylemler }, t);
    return {
      metin, baglam: baglamDurumu(), baglamAcik: a.katmanBaglam === true, tema: a.katmanTema === 'acik' ? 'acik' : 'koyu', uyari,
      profil: secim.profil,
      ogeler: taslak.map(o => ({ id: o.id, tur: o.tur, ad: o.ad, onizleme: o.tur === 'metin' ? o.metin.slice(0, 80) : '' })),
      eylemler: secim.eylemler.map(e => ({ id: e.id, ad: e.ad })),
      hesaplar: hesaplar.length > 1 ? hesaplar.map(h => ({ no: h.no, ad: t('masaustu.katman.sohbet.hesap', { no: h.no }) })) : [], hesap: hesapNo(),
      mesajlar: d.mesajlar, mesgul: d.mesgul, bekleyen: bekleyen ? { tur: bekleyen.tur, metni: bekleyen.neden || '' } : null, izinler: d.izinler.map(i => ({ ...i, metin: t('masaustu.katman.sohbet.izin', { ozet: i.ozet }) })),
    };
  }
  function kapat() { clearTimeout(kayitZamani); clearTimeout(uyariZaman); for (const y of olusturulan) { try { fs.unlinkSync(y); } catch {} } }

  return { durum, baglamYenile, sohbetOlayi, gonder, bekleyenEylem, pano, ekran, ekKaldir, eylem, yeni, hesap, izin, durdur, bridg3teAc, baglamAc, tema, kapat, dokum: d, taslak: () => taslak, baglam: () => baglam };
}

module.exports = { kur };
