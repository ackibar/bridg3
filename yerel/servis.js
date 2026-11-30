#!/usr/bin/env node
// Köprü arka plan servisi (launchd ile sürekli çalışır, VS Code'dan bağımsız).
// Her köprü kimliği için sunucuyu yoklar: nabız gönderir, "Dışarıdayım" ve acil durdurma
// durumunu kanca.js için uzakta.json'a yazar, telefondan gelen komutlarla Claude'u
// arka planda (claude -p) başlatır, sürdürür ya da durdurur.
// Kullanım: node servis.js <köprü-dizini>...   (varsayılan ~/.cihaz-koprusu)

const { maskele } = require('./maske');
const { erisimBasliklari, Istemci, kutuphaneOneki, gelenKlasoru } = require('../mcp/istemci');
const fs = require('fs');
process.umask(0o077); // köprünün yazdığı her dosya (log, istem, ekler) yalnız kullanıcıya açık
const os = require('os');
const path = require('path');
const KOK_KIMLIK = require('../ortak/kimlik.cjs');
const { spawn } = require('child_process');
const { execFileSync } = require('child_process');
const { ekleriIndir, ekMetni } = require('./ekler');
const izleyici = require('./izleyici');
const eklentiler = require('./eklentiler');
const imza = require('./imza');
const yerelGorev = require('../mcp/yerel-gorev');
const yerelAyna = require('../mcp/yerel-ayna');
const ajan = require('./ajan');
const gorevOnay = require('./gorev-onay');
const codex = require('./codex');
const gmBaslat = require('./gm-baslat');
const sohbetDevam = require('./sohbet-devam');
const opencodeArka = require('./opencode-arka');
const gorevDurdur = require('./gorev-durdur');
const havuz = require('./havuz');
const havuzTurIsle = require('./havuz-tur');
const takilmaBekcisi = require('./takilma-bekcisi');
const takilmaYerel = require('./takilma-yerel');
const gunlukOzet = require('./gunluk-ozet');
const maliyetBekci = require('./maliyet-bekci');
const dogrudan = require('./dogrudan');
const erisim = require('./erisim');
const sshKilit = require('./ssh-kilit');
const baglantiIzle = require('./baglanti-izle');
const { tamKilitGecerli, komutGecerli } = require('../mcp/ekip');
const premiere = require('../mcp/premiere');
const masaustuKuyruk = require('./masaustu-kuyruk');
const { macBildir, sinirDenetle, sinirKodu, sinirdenMuaf, klasorIzinli } = require('./denetim');
const { mt, trMetin, KodluHata, hataDegeri } = require('./dil');
const kutuphaneSenkron = require('./kutuphane-senkron');
const yetenek = require('./yetenek');
const limit = require('./limit');
const gorevOturum = require('./gorev-oturum');
const { Terminal } = require('./terminal');
const yerelKullanici = require('./yerel-kullanici');
const oturumSahibi = require('./oturum-sahibi');
const { Dosyalar } = require('./dosyalar');
const { mesajIlgiliMi } = require('./canli-suz');
const { adimNabzi } = require('../mcp/gorev-nabiz');
const oturumKapama = require('./oturum-kapama');
const dagitici = require('./dagitici');
const chromeAraci = require('./chrome-araci');
const apiBaslat = require('./api-baslat');
const gaBaslat = require('./ga-baslat');

// Cihazlar yalnız gerektiğinde çalışır: canlı bağlantıdan görev/dosya/telefon haberi gelince hemen
// uyanır; kopuk bağlantıya karşı Cloudflare'de 3 dakikada bir bakar (ücretsiz plan günde 100 bin istek).
const yoklamaMs = ayar => /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(ayar?.sunucu || '') ? 3000 : 180000;
const BOSTA_ESIK_SN = 120; // "Otomatik" kipte Mac bu kadar dokunulmazsa dışarıda sayılır
const { claude: AZAMI_ESZAMANLI } = require('./servis-sinirlari');
const uyu = ms => new Promise(r => setTimeout(r, ms));
const kisalt = (s, n) => (s == null ? '' : String(s).slice(-n));

const dizinler = (process.argv.slice(2).length ? process.argv.slice(2) : [KOK_KIMLIK.veriKoku()]).map(d => path.resolve(d));
const cocuklar = new Map(); // komut id → { surec, dizin, kalici }  (kalici: ayrık görev oturumu, servisle ölmez)
const kapanan = new Set(); // sonucu bildirilmekte olan görevler (sahiplenme ikinci kez ele almasın)
const GUNLUK = path.join(dizinler[0], 'servis.log');
ajan.onayDizinAyarla(dizinler[0]); // görev başlatma onayı istekleri ana köprü dizinine bırakılır (Bridg3 orayı izler; yerel/gorev-onay.js)
let havuzSonTur = 0;
const yerelTurDurumu = {};

async function havuzKaydiIsaretle(gorevId, durum, rapor = '', token = null) {
  for (const d of dizinler) {
    const sonuc = havuz.gorevSonucu(d, gorevId, durum, rapor, { token });
    // İşçi index.lock/EPERM yüzünden görev raporunu reddedildi kapatmış olabilir. Projede gerçek değişiklik varsa
    // havuz sonucu bitti olur; aynı durumu sunucuya yaz ki Bridg3 ve telefon da yanlış ret göstermesin.
    if (sonuc?.commit === 'yonetici') {
      const ayar = ayarOku(d);
      if (ayar?.anahtar) await new Istemci(ayar, d).gorevGuncelle(gorevId, 'bitti', `${mt(ayar, 'makine.havuz.commit_bekliyor')}\n\n${rapor}`).catch(e => gunluk(d, 'havuz görevi bitti durumu eşitlenemedi', gorevId, e.message));
    }
  }
}

// Dakikada bir, yalnız yerel bilgiyle (havuz.json, çalışan süreçler, opencode-calisan.json, codex/ kayıtları; sunucu yoklaması yok): bu
// makinedeki işçilere gönderilmiş işlerin takılmasına bakar. Sunucu durumu gerektiren eşitleme havuzTuru'nda kalır.
async function takilmaYerelTuru(dizin, ayar) {
  if (ayar.havuz_otomatik !== true || !takilmaYerel.turSirasi(yerelTurDurumu)) return;
  const ayarlar = dizinler.map(d => ayarOku(d));
  const kayitlar = havuz.listele(dizin);
  if (!kayitlar.some(k => k.durum === 'gonderildi' && k.gorevId && takilmaYerel.yerelIsciMi(k, ayarlar))) return;
  const aktif = [];
  for (const c of cocuklar.values()) {
    if (!c.gorev || c.gorevBitti) continue;
    const isci = dagitici.isciAdi(ayarOku(c.dizin));
    if (isci) aktif.push({ isci, durum: 'basladi' });
  }
  const calisan = new Set([...gorevDurdur.calisanGorevIds({ cocuklar, codex, gmBaslat, opencodeArka, gaBaslat }), ...takilmaYerel.dosyadakiCalisanlar(dizinler)]);
  try {
    await takilmaBekcisi.tur({
      dizin, ayar, kayitlar, calisanOturumlar: aktif, yalnizYerel: true, yerelIsci: k => takilmaYerel.yerelIsciMi(k, ayarlar), izlenebilir: k => takilmaYerel.izlenebilirMi(k, ayarlar),
      kararlar: dagitici.uzakKararlar(require('./kural-e').vitesKararlari(await require('./kota-oku').oku(), ayar), null),
      isciSinirlari: {}, onayBekliyor: id => gorevOnay.bekleyenVarMi(dizinler, id), calisanGorevIdleri: calisan,
      simdi: Date.now(), gunluk: (...p) => gunluk(dizin, ...p), bildir: (b, m) => macBildir(b, m), cevir: (k, d) => mt(ayar, k, d),
      gorevDurdur: id => gorevDurdur.gorevOturumuDurdur(id, { cocuklar, codex, gmBaslat, opencodeArka, gaBaslat, gunluk: (...p) => gunluk(dizin, ...p) }),
      sunucuGuncelle: (id, durum, rapor) => new Istemci(ayar, dizin).gorevGuncelle(id, durum, rapor),
    });
  } catch (e) { gunluk(dizin, 'yerel takılma denetimi çalışamadı', e.message); }
}

// Havuz turu (ayarda havuz_otomatik açıksa; her platformda).
async function havuzTuru(dizin, ayar) {
  await havuzTuruIc(dizin, ayar);
}

async function havuzTuruIc(dizin, ayar) {
  // Platform sınırı kaldırıldı (madde 5): havuz turu Windows ve Linux'ta da çalışır; platforma özgü işler kendi koşuluyla korunur.
  if (ayar.havuz_otomatik !== true || Date.now() - havuzSonTur < 10 * 60 * 1000) return;
  havuzSonTur = Date.now();
  const ist = new Istemci(ayar, dizin), aktif = [];
  const anaDurum = await ist.durum(0).catch(() => null);
  // Kotası bu makinede ölçülmeyen hesap (yalnız Win-OC yuvasıyla kalan Mac-OC) çevrimiçi yuvası varsa temkinli kararla iş alır.
  const kararlar = dagitici.uzakKararlar(require('./kural-e').vitesKararlari(await require('./kota-oku').oku(), ayar),
    anaDurum?.cihazlar);
  const gorulen = new Set(), gorevDurumlari = new Map(), onayBekleyenler = new Set(), bilinenGorevler = new Map();
  for (const c of cocuklar.values()) {
    if (!c.gorev || c.gorevBitti || gorulen.has(c.gorev)) continue;
    const a = ayarOku(c.dizin), isci = require('./dagitici').isciAdi(a);
    if (isci) { gorulen.add(c.gorev); aktif.push({ isci, durum: 'basladi' }); }
  }
  for (const d of dizinler) {
    const a = ayarOku(d); if (!a?.anahtar) continue;
    const isci = require('./dagitici').isciAdi(a);
    if (!isci) continue;
    const durum = d === dizin ? anaDurum : await new Istemci(a, d).durum(0).catch(() => null);
    for (const g of durum?.gorevler || []) {
      if (g?.id && !g.gizli) bilinenGorevler.set(g.id, g);
      if (g.kime === a.cihaz && ['alindi', 'basladi', 'suruyor'].includes(g.durum) && !gorulen.has(g.id)) {
        gorulen.add(g.id); aktif.push({ isci, durum: g.durum, proje: g.proje, baslik: g.baslik, metin: g.metin });
      }
    }
  }
  for (const kayit of havuz.listele(dizin).filter(x => x.durum === 'gonderildi' && x.gorevId)) {
    const g = bilinenGorevler.get(kayit.gorevId) || await ist.gorev(kayit.gorevId).catch(() => null);
    if (g) gorevDurumlari.set(kayit.gorevId, g);
    const onayda = gorevOnay.bekleyenVarMi(dizinler, kayit.gorevId);
    if (onayda) onayBekleyenler.add(kayit.gorevId);
    if (g && ['alindi', 'basladi', 'suruyor'].includes(g.durum) && !gorulen.has(g.id)) aktif.push({ isci: kayit.isci || kayit.kime, durum: g.durum, proje: kayit.proje || g.proje, dal: kayit.dal });
    // Başlatma onayı Bridg3'te / telefonda bekleyen görev düşmez: havuz kaydı "gönderildi" kalır, deneme sayacı artmaz.
    else if (g && ['bitti', 'reddedildi', 'bekliyor', 'iptal'].includes(g.durum)) {
      const havuzToken = g.token || (g.oturum ? require('./havuz-token').claudeOturumAyar(g.oturum, ayar) : null);
      havuz.gorevSonucu(dizin, g.id, g.durum, g.sonuc || g.rapor || g.hata || '', { onayBekliyor: onayda, token: havuzToken });
      if (g.durum === 'iptal') gorevDurdur.gorevOturumuDurdur(g.id, { cocuklar, codex, gmBaslat, opencodeArka, gaBaslat, gunluk: (...p) => gunluk(dizin, ...p) });
    }
  }
  const ocSinir = isci => {
    const esDizin = dizinler.find(d => dagitici.isciAdi(ayarOku(d)) === isci);
    const esAyar = esDizin ? ayarOku(esDizin) : null;
    return Math.max(1, Number(esAyar?.opencode_eszamanli ?? ayar.opencode_eszamanli) || opencodeArka.AZAMI_ESZAMANLI);
  };
  const isciSinirlari = { 'Mac-2': AZAMI_ESZAMANLI, 'Mac-CX': codex.AZAMI_ESZAMANLI,
    'Mac-OC': ocSinir('Mac-OC'),
    'Mac-OC2': ocSinir('Mac-OC2'),
    'Mac-OR': ocSinir('Mac-OR'),
    'Mac-Yerel': 1,
    'Mac-API': require('./api-isci').ESZAMANLI,
    'Mac-GA': require('./ga-isci').ESZAMANLI,
    'Mac-GM': gmBaslat.AZAMI_ESZAMANLI };
  // Madde 3: kendi kipinde işçi adları sabit değildir; sınır, işçinin sağlayıcısına göre roller bağlantıları ve kurulu
  // yuvalardan türetilir (ortak/roller.cjs isciListesi / sinirTablosu). bizim kipinde yukarıdaki tablo aynen.
  if (require('../ortak/kimlik.cjs').kendiPaketi()) {
    const R = require('../ortak/roller.cjs');
    for (const k of Object.keys(isciSinirlari)) delete isciSinirlari[k];
    Object.assign(isciSinirlari, R.sinirTablosu(require('./esler').saglayiciSinirlari({ claude: AZAMI_ESZAMANLI, ocSinir }), R.isciListesi()));
  }
  try {
    await takilmaBekcisi.tur({
      dizin, ayar, kayitlar: havuz.listele(dizin), kararlar, calisanOturumlar: aktif, isciSinirlari,
      gorevDurumlari, onayBekliyor: id => onayBekleyenler.has(id),
      calisanGorevIdleri: new Set([...gorevDurdur.calisanGorevIds({ cocuklar, codex, gmBaslat, opencodeArka, gaBaslat }), ...takilmaYerel.dosyadakiCalisanlar(dizinler)]),
      yerelIsci: k => takilmaYerel.yerelIsciMi(k, dizinler.map(d => ayarOku(d))),
      izlenebilir: k => takilmaYerel.izlenebilirMi(k, dizinler.map(d => ayarOku(d))),
      simdi: Date.now(), gunluk: (...p) => gunluk(dizin, ...p),
      bildir: (baslik, metin) => macBildir(baslik, metin), cevir: (k, d) => mt(ayar, k, d),
      gorevDurdur: id => gorevDurdur.gorevOturumuDurdur(id, { cocuklar, codex, gmBaslat, opencodeArka, gaBaslat, gunluk: (...p) => gunluk(dizin, ...p) }),
      sunucuGuncelle: (id, durum, rapor) => ist.gorevGuncelle(id, durum, rapor),
    });
  } catch (e) { gunluk(dizin, 'havuz bekçisi çalışamadı', e.message); }
  if (!havuz.sonraki(dizin).length) return;
  try {
    const giden = await havuzTurIsle.tur({ ayar, dizin, kararlar, calisanOturumlar: aktif, isciSinirlari,
      durum: () => ist.durum(0, { secim: true }), gonder: g => ist.gorevGonder(g),
      iptalEt: (id, neden) => ist.gorevGuncelle(id, 'iptal', neden) });
    for (const p of giden) gunluk(dizin, 'havuz görevi gönderildi', p.kayit.id, p.isci, p.gorevId);
  } catch (e) { gunluk(dizin, 'havuz görevi gönderilemedi', e.message); }
}

// Günlük özet (gunluk-ozet.js): ayar.gunluk_ozet_saat'inde (varsayılan 21:00) bir kez, yalnız ana yuvada. Tetik anı gönderimden
// ÖNCE kaydedilir: hata olsa da aynı gün tekrar denenip telefona yinelenmez.
async function gunlukOzetTuru(dizin, ayar) {
  const tetik = gunlukOzet.zamaniGeldi(ayar, gunlukOzet.sonTetikOku(dizin));
  if (tetik == null) return;
  gunlukOzet.sonTetikYaz(dizin, tetik);
  try {
    const ist = new Istemci(ayar, dizin);
    const gorevler = (await ist.durum(0)).gorevler || [];
    const ozet = await gunlukOzet.uret({ ayar, dizin, depo: ayar.gunluk_ozet_depo || path.resolve(__dirname, '..'), gorevler });
    gunluk(dizin, 'günlük özet gönderildi', await gunlukOzet.gonder(ist, ozet));
  } catch (e) { gunluk(dizin, 'günlük özet gönderilemedi', e.message); }
}

// Cloudflare maliyet bekçisi (maliyet-bekci.js): mevcut döngüde, günde en çok bir kez (modül kendi 24 saat kapısını tutar).
// Döngü dakikada bir kadar uyanır; durum dosyasını her turda okumamak için burada bir dakikalık kapı var.
const servisAcilis = Date.now();
let maliyetSonBakis = 0;
async function maliyetBekciTuru(dizin, ayar) {
  if (Date.now() - maliyetSonBakis < 60 * 1000) return;
  maliyetSonBakis = Date.now();
  await maliyetBekci.tur(ayar, {
    dosya: path.join(dizin, 'maliyet-bekci.json'), acilis: servisAcilis, gunluk: m => gunluk(dizin, m), bildir: macBildir,
    uyariGonder: ayar.sunucu ? async m => {
      const r = await cagir(ayar, 'POST', '/uyari', { cihaz: ayar.cihaz, tur: 'limit', metin: m });
      if (r?.bildirim) {
        require('./bildirim-kayit').bildirimKaydet({
          tur: 'limit',
          kaynak: 'servis:maliyet',
          karar: r.bildirim.gonderildi ? 'gonderildi' : 'engellendi',
          neden: r.bildirim.neden,
          baslik: m,
          cihaz: ayar.cihaz,
        });
      }
      return r;
    } : null,
  }).catch(e => gunluk(dizin, 'maliyet bekçisi hatası', e.message));
}

// Token tasarrufu ölçümü (tasarruf-olcum.js): dünün satırı yoksa ayrı bir node süreci eksik günleri yazar. Kapı saatte bir
// bakılır (dosya birkaç satır); dökümleri okuyan iş servis döngüsünü bekletmesin diye ayrı süreçtedir. Modelsiz, ağsız, bildirimsiz.
let tasarrufOlcumZamani = 0, tasarrufOlcumSureci = null;
function tasarrufOlcumTuru(dizin) {
  if (process.env.BRIDG3_DENEME || tasarrufOlcumSureci || Date.now() - tasarrufOlcumZamani < 60 * 60 * 1000) return;
  tasarrufOlcumZamani = Date.now();
  const olcum = require('./tasarruf-olcum'), dosya = path.join(dizin, 'tasarruf-olcum.jsonl');
  if (!olcum.gerekliMi(dosya)) return;
  const betik = `require(${JSON.stringify(path.join(__dirname, 'tasarruf-olcum.js'))}).gunlukYaz({ dosya: ${JSON.stringify(dosya)} })`;
  try {
    tasarrufOlcumSureci = spawn(process.execPath, ['-e', betik], { stdio: 'ignore', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
    tasarrufOlcumSureci.on('exit', kod => { tasarrufOlcumSureci = null; if (kod) gunluk(dizin, 'tasarruf ölçümü yazılamadı', kod); });
    tasarrufOlcumSureci.on('error', e => { tasarrufOlcumSureci = null; gunluk(dizin, 'tasarruf ölçümü başlatılamadı', e.message); });
  } catch (e) { tasarrufOlcumSureci = null; gunluk(dizin, 'tasarruf ölçümü başlatılamadı', e.message); }
}

function gunluk(...p) {
  const satir = `${new Date().toISOString()} ${p.join(' ')}\n`;
  try {
    if (fs.existsSync(GUNLUK) && fs.statSync(GUNLUK).size > 1024 * 1024) fs.renameSync(GUNLUK, GUNLUK + '.1');
    fs.appendFileSync(GUNLUK, satir);
  } catch {}
}

function ayarOku(dizin) {
  try { return JSON.parse(fs.readFileSync(path.join(dizin, 'ayar.json'), 'utf8')); } catch { return null; }
}

async function cagir(ayar, yontem, yol, govde) {
  const y = await fetch(ayar.sunucu.replace(/\/+$/, '') + yol, {
    method: yontem,
    headers: { authorization: `Bearer ${ayar.anahtar}`, ...erisimBasliklari(ayar), ...(govde ? { 'content-type': 'application/json' } : {}) },
    body: govde ? JSON.stringify(maskele(govde)) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const veri = await y.json().catch(() => ({}));
  if (!y.ok) throw Object.assign(new Error(veri.hata || `HTTP ${y.status}`), { http: y.status });
  return veri;
}

const komutBildir = (ayar, id, durum, ek = {}) =>
  cagir(ayar, 'POST', `/komut/${id}`, { cihaz: ayar.cihaz, durum, ...ek }).catch(e => gunluk('komut bildirilemedi', id, e.message));
// Kodlu sonuç: Türkçe metin (eski sonuc alanı) ve kodu (sonucKod, sözlükte neden.<kod>; telefon kendi dilinde gösterir).
const kodlu = (kod, d) => ({ sonuc: trMetin(`neden.${kod}`, d), sonucKod: d ? { k: `neden.${kod}`, d } : { k: `neden.${kod}` } });
// Başka modülün hatası (yerel/dil.js KodluHata ise kodu da gider; değilse yalnız metin) ve başka modülün kurduğu kod.
const hataSonucu = e => ({ sonuc: e?.message ?? String(e), ...(typeof e?.kod?.k === 'string' ? { sonucKod: e.kod } : {}) });
const kodluSonuc = kod => ({ sonuc: trMetin(kod.k, kod.d), sonucKod: kod });

function durdur(id) {
  const c = cocuklar.get(id);
  if (!c) return false;
  c.durduruldu = true;
  c.surec.kill('SIGTERM');
  setTimeout(() => { if (c.surec.exitCode === null) c.surec.kill('SIGKILL'); }, 10000);
  return true;
}

const KIMLIK = /^\w[\w-]{0,63}$/; // "-" ile başlayamaz: claude argümanı sayılmasın
const MODELLER = ['opus', 'sonnet', 'haiku', 'fable'];
const EFORLAR = ['low', 'medium', 'high', 'xhigh', 'max'];
// Mac bildirimindeki komut adı (makinenin dilinde: makine.komut.<tur>).
const KOMUT_ADLARI = ['yeni', 'surdur', 'kopya', 'ad', 'ekran', 'eklenti', 'model', 'sikistir', 'erisim'];
const komutAdi = (ayar, tur) => (KOMUT_ADLARI.includes(tur) ? mt(ayar, `makine.komut.${tur}`) : tur);
const ACIL_KILIT = 'acil.kilit';
const acilMi = dizin => fs.existsSync(path.join(dizin, ACIL_KILIT));
// "kopru kapat": servis Mac yeniden başlasa bile o dizin için sunucuya hiçbir şey göndermez.
const kapaliMi = dizin => fs.existsSync(path.join(dizin, 'kapali'));
// Makinenin yerel kullanıcısı makine başına tektir (ilk köprü dizinindeki yerel.json; masaüstündeki geçiş yazar).
const yerel = () => yerelKullanici.oku(dizinler[0]);
// Oturumun sahibi bu makinedeki kayıttan (yerel/oturum-sahibi.js); kaydı yoksa yerel kullanıcı.
const sahipBul = (dizin, oturum) => oturumSahibi.sahibi(dizin, oturum, yerel());
// Telefondan terminal (yerel/terminal.js): imzayı, ayarı, acil durumu ve kullanıcıyı (yerel ya da yönetici) modül kendisi denetler.
const terminal = new Terminal({ gunluk, acilMi, yerel });
// Telefondan dosyalar (yerel/dosyalar.js): imzayı, kökü, yasak dosyaları, sınırı ve kullanıcıyı (yerel ya da yönetici) modül kendisi denetler.
const dosyalar = new Dosyalar({ gunluk, acilMi, yerel });

// Telefondan oturum yalnız ev dizini altındaki, gizli olmayan, gerçek bir klasörde açılır
// (sembolik bağlantıyla dışarı çıkılamaz; gelen dosyalar klasöründe çalıştırılmaz). Döner: null ya da kodlu sonuç.
function klasorUygunDegil(ayar, cwd) {
  let gercek;
  const yol = String(cwd ?? '').slice(0, 300);
  try { gercek = fs.realpathSync(String(cwd || '')); } catch { return kodlu('dosya_klasor_yok', { yol }); }
  if (!fs.statSync(gercek).isDirectory()) return kodlu('dosya_klasor_degil_ad', { yol });
  const ev = fs.realpathSync(os.homedir());
  if (gercek !== ev && !gercek.startsWith(ev + path.sep)) return kodlu('klasor_ev');
  if (path.relative(ev, gercek).split(path.sep).some(p => p.startsWith('.'))) return kodlu('klasor_gizli');
  const gelen = path.resolve(ayar.gelen || KOK_KIMLIK.gelenKlasoru());
  if (gercek === gelen || gercek.startsWith(gelen + path.sep)) return kodlu('klasor_gelen');
  if (!klasorIzinli(ayar, gercek)) return kodlu('klasor_izinsiz');
  return null;
}

// Telefonun imzalı komutunda seçilen kütüphane kayıtları: içerik sunucudan gelir ama imzası
// burada doğrulanır (mcp/ekip.js); doğrulanamayan eklenmez, istemde not düşülür.
async function kutuphaneMetni(dizin, ayar, k) {
  if (!k.kutuphane?.length) return '';
  try { return kutuphaneOneki(await new Istemci(ayar, dizin).kutuphaneMetinleri(k.kutuphane, { komut: k.id, kullanici: k.kullanici })); }
  catch (e) { gunluk('kütüphane alınamadı', k.id, e.message); return '(Not: kütüphane kayıtları alınamadı.)\n\n'; }
}

// bildir: sonucun nereye yazılacağı (varsayılan telefon komutu; görevde görevi günceller, bkz. terminaldeBaslat).
// Telefon komutunda k.kullanici imzalı niyetin kullanıcısıdır (güven kaydından, yerel/imza.js): sunucuya bildirilir,
// komutun açtığı oturum o kişiye bağlanır (izinleri yalnız onun telefonlarına gider).
async function claudeBaslat(dizin, ayar, k, bildir = (durum, ek) => komutBildir(ayar, k.id, durum, k.kullanici ? { ...ek, kullanici: k.kullanici } : ek)) {
  if (acilMi(dizin)) return bildir('hata', kodlu('acil'));
  // Mac-API yuvası: kapı (kapalı/bütçe), anahtar, model ve ortam (yerel/api-baslat.js). Kapıdan geçmezse hiçbir şey başlamaz.
  if (ayar.tur === 'api') {
    const h = await apiBaslat.hazirla({ ayar, k, bildir, ana: () => ayarOku(dizinler[0]) });
    if (!h) return;
    ({ ayar, k, bildir } = h);
  }
  if (k.gorev && oturumKapama.gorevCocukSayisi(cocuklar) >= AZAMI_ESZAMANLI) return bildir('hata', kodlu('komut_eszamanli', { n: AZAMI_ESZAMANLI }));
  const neden = k.gorev ? null : klasorUygunDegil(ayar, k.cwd);
  if (neden) return bildir('hata', neden);

  let ekYollari = [];
  try { ekYollari = await ekleriIndir(ayar, k.ekler ? JSON.parse(k.ekler) : []); } catch (e) { gunluk('ek indirilemedi', k.id, e.message); }
  const istem = await kutuphaneMetni(dizin, ayar, k) + (k.metin || '') + ekMetni(ekYollari);
  // İstem argüman olarak değil stdin'den verilir: "-" ile başlayan metin seçenek sayılamaz.
  const arg = ['-p', '--output-format', 'stream-json', '--verbose'];
  if (k.tur === 'surdur' || k.tur === 'kopya') arg.push(`--resume=${k.oturum}`);
  if (k.tur === 'kopya') arg.push('--fork-session');
  if (k.chrome) arg.push('--chrome');
  if (k.modelKimlik) arg.push('--model', k.modelKimlik);
  else if (MODELLER.includes(k.model)) arg.push('--model', k.model);
  if (EFORLAR.includes(k.efor)) arg.push('--effort', k.efor);
  // Varsayılan VS Code'daki gibi otomatik kip: güvenlik denetleyicisi onaylar, yalnız riskli işler telefona sorulur.
  arg.push('--permission-mode', ['auto', 'acceptEdits', 'default'].includes(k.mod) ? k.mod : 'auto');
  arg.push('--append-system-prompt', k.sistem || 'Bu oturum kullanıcının telefonundan başlatıldı; yanıtlar telefonda okunur, kısa ve öz yaz. '
    + 'Yetkilendirilmemiş claude.ai bağlayıcılarından (Asana, Gmail, Slack vb.) kullanıcı istemedikçe bahsetme.');
  const ortam = {
    ...process.env,
    KOPRU_DIZIN: dizin,
    KOPRU_UZAKTA: '1', // telefondan başlatılan oturum her zaman telefona sorar ve yanıt bekler
    CLAUDE_CODE_STOP_HOOK_BLOCK_CAP: '1000',
  };
  if (!k.gorev) ortam.KOPRU_KOMUT = k.id;
  else { ortam.KOPRU_TUR_BEKLE = '0'; ortam.KOPRU_GOREV = k.gorev; } // görev oturumu bitince telefon yanıtı beklemez (kanca.js turBitti)
  if (ayar.claude_dizin) ortam.CLAUDE_CONFIG_DIR = ayar.claude_dizin; else delete ortam.CLAUDE_CONFIG_DIR;
  // Oturumun sahibi: telefon komutunda niyetin kullanıcısı, görevde görevin sahibi. Kanca SessionStart'ta da kaydeder.
  const sahip = k.kullanici || k.sahip || null;
  if (sahip) ortam.KOPRU_KULLANICI = sahip; else delete ortam.KOPRU_KULLANICI;
  // Kural E5: giriş tokenı ortamla geçmez (ortak/cli-ortam.cjs); API yuvasının anahtarı ortamDuzenle ile sonra eklenir.
  require('../ortak/cli-ortam.cjs').tokenlariSil(ortam);
  k.ortamDuzenle?.(ortam);

  const c = { dizin, sonuc: '', hata: '', oturum: null, durduruldu: false, sahip, gorev: k.gorev || null, sonCiktiAt: Date.now() };
  // Görev oturumu servisten ayrık başlar ve dosyaya yazar (gorev-oturum.js): servis yeniden başlasa da sürer.
  if (k.gorev) {
    const { kayit, surec } = gorevOturum.baslat({ dizin, gorev: k.gorev, komut: ayar.claude_yol || 'claude', arglar: arg, cwd: k.cwd, ortam, istem,
      ek: { model: k.model || null, efor: k.efor || null, sistem: k.sistem || null, deneme: k.deneme || 0 } });
    surec.on('error', e => { c.hata = e.message; });
    gunluk('başladı', k.id, k.tur, k.cwd, 'pid', surec.pid || '-');
    return gorevBagla(dizin, ayar, k, c, kayit, bildir, surec);
  }
  const surec = spawn(ayar.claude_yol || 'claude', arg, { cwd: k.cwd, env: ortam, stdio: ['pipe', 'pipe', 'pipe'] });
  surec.stdin.on('error', () => {});
  surec.stdin.end(istem);
  c.surec = surec;
  cocuklar.set(k.id, c);
  gunluk('başladı', k.id, k.tur, k.cwd);

  let tampon = '';
  surec.stdout.on('data', parca => {
    tampon += parca;
    let i;
    while ((i = tampon.indexOf('\n')) >= 0) {
      const satir = tampon.slice(0, i); tampon = tampon.slice(i + 1);
      let o;
      try { o = JSON.parse(satir); } catch { continue; }
      claudeOlayi(ayar, c, o, bildir);
    }
  });
  surec.stderr.on('data', parca => { c.hata = kisalt(c.hata + parca, 4000); });
  surec.on('error', e => { c.hata = e.message; });
  surec.on('close', kod => {
    cocuklar.delete(k.id);
    gunluk('bitti', k.id, 'kod', kod);
    claudeBitti(ayar, k, c, kod, bildir);
  });
}

function claudeOlayi(ayar, c, o, bildir) {
  if (!c.oturum && o.session_id) {
    c.oturum = o.session_id;
    if (c.sahip) oturumSahibi.kaydet(c.dizin, c.oturum, c.sahip);
    bildir('calisiyor', { oturum: c.oturum });
  }
  if (o.type === 'result') { c.sonuc = o.result || o.subtype || ''; c.sonucOlay = o; }
  // Hesabın güncel 5 saatlik doluluğu; "rejected" ise hesap dolu yazılır (limit.js).
  if (o.type === 'rate_limit_event') {
    const kayit = limit.oranKaydet(ayar, o.rate_limit_info);
    if (kayit?.durum === 'rejected') c.redSifirlanma = kayit.sifirlanma;
  }
}

function claudeBitti(ayar, k, c, kod, bildir) {
  // Mac-API: bitmiş (ya da durdurulmuş) görevin maliyeti kaydedilir; kayıt hatası görevi bozmaz.
  if (ayar.tur === 'api') {
    try { apiBaslat.maliyetKaydet({ ayar, k, c, ana: () => ayarOku(dizinler[0]), bildirim: macBildir }); } catch (e) { gunluk('api harcaması yazılamadı', k.id, e.message); }
  }
  if (c.durduruldu) return bildir('bitti', kodlu('telefondan_durduruldu'));
  // Kullanım sınırı ("You've hit your session limit · resets 5:10am (…)"): hesap sıfırlanana kadar dolu sayılır;
  // görevde bildir('sinir') ile görev reddedilmek yerine bekletilir (terminaldeBaslat).
  const sinir = limit.sinirMi(c.sonucOlay) || (kod !== 0 ? limit.sinirMi(c.hata) : null);
  if (sinir) {
    if (c.redSifirlanma) sinir.sifirlanma = c.redSifirlanma;
    try { limit.doluYaz(ayar, sinir.sifirlanma, sinir.metin); } catch (e) { gunluk('dolu yazılamadı', e.message); }
    gunluk('oturum sınırı', k.id, limit.saatMetni(sinir.sifirlanma));
    if (k.gorev) return bildir('sinir', { ...sinir, oturum: c.oturum, sonuc: sinir.metin });
  }
  if (kod === 0) return bildir('bitti', { sonuc: kisalt(c.sonuc, 1000), oturum: c.oturum });
  return bildir('hata', c.hata || c.sonuc ? { sonuc: kisalt(c.hata || c.sonuc, 2000) } : kodlu('cikis_kodu', { kod }));
}

// Ayrık görev oturumunu izler (yeni başlatılan ya da açılışta sahiplenilen): çıktı dosyasından olayları okur,
// sunucuya ilerlemeli nabız gönderir, süreç bitince sonucu bildirir ve kaydı siler.
// surec: bu servisin başlattığı çocuk (yoksa sahiplenilmiş: yalnız pid bilinir, çıkış kodu sonuçtan çıkarılır).
function gorevBagla(dizin, ayar, k, c, kayit, bildir, surec = null) {
  const pid = kayit.pid;
  const yasiyorMu = () => (surec ? !!surec.pid && surec.exitCode === null && surec.signalCode === null : gorevOturum.yasiyor(kayit));
  c.kalici = true;
  c.surec = { pid, get exitCode() { return yasiyorMu() ? null : 0; }, kill: s => gorevOturum.oldur(pid, s) };
  cocuklar.set(k.id, c);
  const ist = new Istemci(ayar, dizin);
  // İlerleme nabzı: adım değişince en sık 10 sn'de bir, değişmezse 5 dk'da bir (mcp/gorev-nabiz.js adimNabzi).
  const nabiz = adimNabzi(ilerleme => ist.gorevNabiz(k.gorev, ilerleme, c.oturum), { yedek: gorevOturum.NABIZ_MS });
  const t = gorevOturum.izle(gorevOturum.yollar(dizin, k.gorev).cikti, {
    yasiyorMu,
    olay: (o, ozet) => {
      c.sonCiktiAt = Date.now();
      if (o.type === 'result') { c.sonucOlayAlindi = true; c.sonucOlayResolve?.(); }
      // Gerçek model: Claude'un çözdüğü model id'si ilk asistan olayında görünür; arayüz satırına yazılır.
      if (o.type === 'assistant' && /^claude-/.test(o.message?.model || '') && !c.gercekModel) { c.gercekModel = o.message.model; ist.gorevModeli?.(k.gorev, c.gercekModel)?.catch?.(() => {}); }
      claudeOlayi(ayar, c, o, bildir);
      nabiz.adim(gorevOturum.ilerlemeMetni(ozet));
      if (ozet.oturum && !kayit.oturum) { kayit.oturum = ozet.oturum; try { gorevOturum.kayitYaz(dizin, kayit); } catch {} }
    },
    bitti: ozet => {
      nabiz.dur();
      cocuklar.delete(k.id);
      kapanan.add(k.gorev);
      c.hata = c.hata || gorevOturum.hataOku(dizin, k.gorev);
      const kod = surec ? (surec.exitCode ?? 128 + (os.constants.signals[surec.signalCode] || 0))
        : ozet.sonucOlay && !ozet.sonucOlay.is_error ? 0 : 1;
      gunluk('bitti', k.id, 'kod', kod, surec ? '' : '(sahiplenilmiş)');
      Promise.resolve(claudeBitti(ayar, k, c, kod, bildir))
        .finally(() => { gorevOturum.kayitSil(dizin, k.gorev); kapanan.delete(k.gorev); });
    },
  });
  let sonuclandi;
  const sonucBekle = new Promise(resolve => { sonuclandi = resolve; c.sonucOlayResolve = resolve; });
  const cikisBekle = surec ? new Promise(resolve => surec.once('exit', resolve)) : Promise.resolve();
  c.sonucBekle = sonucBekle; c.cikisBekle = cikisBekle;
  const denetim = setInterval(async () => {
    if (!cocuklar.has(k.id)) return clearInterval(denetim);
    const guncel = await ist.gorev(k.gorev).catch(() => null);
    if (oturumKapama.gorevBittiMi(guncel)) {
      c.gorevBitti = true;
      gunluk(dizin, oturumKapama.gorevBostaMi(guncel, c.sonCiktiAt) ? 'görev bitmiş, 10 dk çıktısız oturum kapatılıyor' : 'görev kapandı, oturum sonlandırılıyor', k.gorev, guncel.durum);
      await oturumKapama.kapat(c, { id: k.gorev, gunluk: (...p) => gunluk(dizin, ...p), bekleSonuc: () => sonucBekle, bekleCikis: () => cikisBekle });
    } else if (c.gorevBitti && Date.now() - c.sonCiktiAt >= 10 * 60 * 1000) {
      gunluk(dizin, 'görev oturumu 10 dk çıktısız, kapatılıyor', k.gorev);
      await oturumKapama.kapat(c, { id: k.gorev, gunluk: (...p) => gunluk(dizin, ...p), bekleSonuc: () => sonucBekle, bekleCikis: () => cikisBekle });
    }
  }, 60000);
  denetim.unref?.();
  surec?.on('exit', () => setTimeout(t.tik, 200));
}

// Her turda (ilk tur açılıştır): bu makinenin "basladi" durumundaki görev oturumlarını sahiplenir.
// Süreç yaşıyorsa izlemeye devam edilir; ölmüş ve sonuç yazmışsa sonuç bildirilir; sonuçsuz ölmüşse
// görev "bekliyor"a dönüp oturum --resume ile en çok AZAMI_DENEME kez sürdürülür, sonra hatayla kapatılır.
async function gorevleriSahiplen(dizin, ayar) {
  const ist = new Istemci(ayar, dizin);
  for (const kayit of gorevOturum.kayitlar(dizin)) {
    const id = `g-${kayit.gorev}`;
    if (cocuklar.has(id) || kapanan.has(kayit.gorev)) continue;
    const g = await ist.gorev(kayit.gorev).catch(e => (/görev yok/.test(e.message) ? { id: kayit.gorev, durum: 'yok' } : null));
    const ozet = gorevOturum.ciktiOku(dizin, kayit.gorev);
    const ne = gorevOturum.karar(kayit, g, { yasar: gorevOturum.yasiyor(kayit), ozet });
    if (ne.is === 'bekle') continue;
    if (ne.is === 'temizle') { gunluk(dizin, 'görev oturum kaydı temizlendi', kayit.gorev, g.durum); gorevOturum.kayitSil(dizin, kayit.gorev); continue; }
    const k = { id, gorev: kayit.gorev, baslik: g?.baslik, tur: 'yeni', cwd: kayit.cwd, sahip: g?.kullanici || imza.VARSAYILAN_KULLANICI };
    const c = { dizin, sonuc: '', hata: '', oturum: null, durduruldu: false, sahip: k.sahip };
    const bildir = gorevBildirici(dizin, ayar, g);
    if (ne.is === 'izle' || ne.is === 'sonuc') {
      gunluk(dizin, ne.is === 'izle' ? 'görev oturumu sahiplenildi' : 'görev oturumu servis kapalıyken bitmiş', kayit.gorev, 'pid', kayit.pid);
      gorevBagla(dizin, ayar, k, c, kayit, bildir);
      continue;
    }
    if (ne.is === 'hata') {
      const stderr = gorevOturum.hataOku(dizin, kayit.gorev, 600).trim();
      const neden = `Hata: oturum ${gorevOturum.AZAMI_DENEME} kez sürdürüldü ama sonuçsuz kaldı (servis yeniden başlarken ya da süreç beklenmedik biçimde öldü).`
        + `${ozet.sonEylem ? ` Son eylem: ${ozet.sonEylem}.` : ''}${ozet.oturum || kayit.oturum ? ` Oturum: ${ozet.oturum || kayit.oturum}.` : ''}${stderr ? `\n\nstderr: ${stderr}` : ''}`;
      gunluk(dizin, 'görev oturumu sonuçsuz kaldı, hata yazıldı', kayit.gorev);
      await ist.gorevGuncelle(kayit.gorev, 'reddedildi', neden).then(() => gorevOturum.kayitSil(dizin, kayit.gorev), e => gunluk(dizin, 'görev kapatılamadı', kayit.gorev, e.message));
      continue;
    }
    // yeniden: oturum kimliği biliniyorsa --resume, bilinmiyorsa ilk istemle baştan.
    gunluk(dizin, 'görev oturumu yarıda kalmış, yeniden başlatılıyor', kayit.gorev, `${ne.deneme}/${gorevOturum.AZAMI_DENEME}`, ne.oturum || '(oturum yok)');
    let ilkIstem = '';
    try { ilkIstem = fs.readFileSync(gorevOturum.yollar(dizin, kayit.gorev).istem, 'utf8'); } catch {}
    try {
      await ist.gorevGuncelle(kayit.gorev, 'bekliyor', `Oturum servis yeniden başlarken yarıda kaldı; sürdürülüyor (${ne.deneme}/${gorevOturum.AZAMI_DENEME}).`);
      await ist.gorevGuncelle(kayit.gorev, 'basladi', `Yarıda kalan oturum sürdürülüyor (${ne.deneme}/${gorevOturum.AZAMI_DENEME}).`);
    } catch (e) { gunluk(dizin, 'görev güncellenemedi', kayit.gorev, e.message); continue; }
    await claudeBaslat(dizin, ayar, {
      ...k, tur: ne.oturum ? 'surdur' : 'yeni', oturum: ne.oturum, mod: 'auto', model: kayit.model, efor: kayit.efor, sistem: kayit.sistem, deneme: ne.deneme,
      metin: gorevOturum.DEVAM_NOTU + (ne.oturum ? '' : `\n\n${ilkIstem}`),
    }, bildir);
  }
}

// Hesaplar arası görev, VS Code açılmadan arka planda Claude ile çalışır (ayar.gorev_yeri = "terminal").
// Klasör: görevin projesi ev dizini altında gerçek bir klasörse o, yoksa ayar.calisma_klasoru ya da ev.
// Claude raporu gorev_guncelle ile kendisi yazar; yazmadan biterse son yanıtı rapor olur.
function gorevKlasoru(ayar, proje) {
  const ev = fs.realpathSync(os.homedir());
  for (const aday of [proje, ayar.calisma_klasoru]) {
    try {
      const g = fs.realpathSync(String(aday || ''));
      if (path.isAbsolute(String(aday)) && fs.statSync(g).isDirectory() && (g === ev || g.startsWith(ev + path.sep))) return g;
    } catch {}
  }
  return ev;
}

// Görev oturumunun sonucunu göreve yazar (görev hâlâ "basladi" ise).
function gorevBildirici(dizin, ayar, g) {
  const k = new Istemci(ayar, dizin);
  const bitir = async (durum, rapor, token = null) => {
    const guncel = await k.gorev(g.id).catch(() => null);
    if (guncel?.durum === 'basladi') {
      await k.gorevGuncelle(g.id, durum, kisalt(rapor || '', 4000));
    if (durum === 'bitti' || durum === 'reddedildi') await havuzKaydiIsaretle(g.id, durum, rapor, token || (g.oturum ? require('./havuz-token').claudeOturumAyar(g.oturum, ayar) : null));
      if (durum === 'bitti' || durum === 'reddedildi') {
        const c = cocuklar.get(`g-${g.id}`);
        if (c) { c.gorevBitti = true; oturumKapama.kapat(c, { id: g.id, gunluk: (...p) => gunluk(dizin, ...p), bekleSonuc: () => c.sonucBekle || Promise.resolve(), bekleCikis: () => c.cikisBekle || Promise.resolve() }); }
      }
    } else if (guncel?.durum === 'bitti') {
      // İş raporunu gorev_guncelle ile kendisi yazdı: görev zaten bitti, havuz kaydı da bitti olur (takılma bekçisi onu "başlamadı" saymaz).
      await havuzKaydiIsaretle(g.id, 'bitti', guncel.rapor || guncel.sonuc || rapor, token || (g.oturum ? require('./havuz-token').claudeOturumAyar(g.oturum, ayar) : null));
    }
  };
  return (durum, ek = {}) => {
    // Oturum kimliği hemen bildirilir: oturum görevin sahibine bağlanır (izinleri ve olayları ona gider).
    if (durum === 'calisiyor') {
      if (ek.oturum) k.gorevNabiz(g.id, null, ek.oturum).catch(e => gunluk(dizin, 'görev oturumu bildirilemedi', g.id, e.message));
      return gunluk(dizin, 'görev terminalde çalışıyor', g.id, ek.oturum || '');
    }
    if (durum === 'bitti') return bitir('bitti', ek.sonuc, ek.token || (ek.oturum ? require('./havuz-token').claudeOturumAyar(ek.oturum, ayar) : null)).catch(e => gunluk(dizin, 'görev kapatılamadı', g.id, e.message));
    // Kural E4 (kendi kipi): hız sınırı / 429 / usage limit gelen abonelik işçisi sıfırlanmaya (bilinmiyorsa 1 saat) kadar
    // iş almaz (kural-e bekleme kaydı; dağıtıcı ve ajan kapısı okur). Otomatik yeniden deneme döngüsü yok: havuz
    // görevi kuyruğa döner (başka işçiye ya da sırada bekler), doğrudan görev ertelenip sıfırlanınca bir kez denenir.
    const G = require('./kural-e');
    const sinirMetni = durum === 'sinir' ? String(ek.metin || ek.sonuc || '') : String(ek.sonuc || '');
    if (G.aktifMi() && durum !== 'bitti' && (durum === 'sinir' || G.sinirHatasiMi(sinirMetni))) {
      const isci = dagitici.isciAdi(ayar);
      const sifirlanma = ek.sifirlanma || limit.sifirlanmaOku(sinirMetni) || null;
      const b = isci && (G.abonelikMi(isci) || G.yuvaAbonelikMi(ayar)) ? G.beklemeKaydet(isci, sifirlanma, sinirMetni) : null;
      const bitis = b?.bitis || sifirlanma || Date.now() + G.BEKLEME_VARSAYILAN_MS;
      const havuzda = dizinler.some(d => { try { return havuz.oku(d).some(x => x.gorevId === g.id); } catch { return false; } });
      if (havuzda) {
        gunluk(dizin, 'hız sınırı: işçi bekliyor, havuz görevi kuyruğa dönüyor', g.id, isci || '', limit.saatMetni(bitis));
        return bitir('reddedildi', `Hız sınırı (oturum sınırı), işçi ${limit.saatMetni(bitis)} sonrasına kadar iş almaz: ${sinirMetni.slice(0, 300)}`)
          .catch(e => gunluk(dizin, 'görev kapatılamadı', g.id, e.message));
      }
      return limit.gorevSinirda(dizin, ayar, k, g, { ...ek, sifirlanma: bitis, metin: sinirMetni.slice(0, 300) })
        .then(s0 => s0 && gunluk(dizin, 'hız sınırı: görev bekliyor\'a döndü', g.id, limit.saatMetni(bitis)))
        .catch(e => gunluk(dizin, 'görev güncellenemedi', g.id, e.message));
    }
    if (durum === 'sinir') {
      return limit.gorevSinirda(dizin, ayar, k, g, ek)
        .then(s => s && gunluk(dizin, s === 'bekliyor' ? 'görev oturum sınırında, bekliyor\'a döndü' : 'görev oturum sınırında reddedildi', g.id, limit.saatMetni(ek.sifirlanma)))
        .catch(e => gunluk(dizin, 'görev güncellenemedi', g.id, e.message));
    }
    return bitir('reddedildi', `Çalıştırılamadı: ${ek.sonuc || ''}`).catch(e => gunluk(dizin, 'görev kapatılamadı', g.id, e.message));
  };
}

// Codex yuvası (ayar.tur = "codex"): görev arka planda `codex exec --json` ile çalışır (codex.js); klasör Claude
// görevindeki gibi seçilir, sonucu aynı bildirici yazar (Codex gorev_guncelle çağırdıysa görev zaten kapanmıştır).
function codexteBaslat(dizin, ayar, g, istem) {
  return codex.baslat({ dizin, ayar, g, istem, cwd: gorevKlasoru(ayar, g.proje), bildir: gorevBildirici(dizin, ayar, g), gunluk });
}

function terminaldeBaslat(dizin, ayar, g, istem) {
  // Oturum sınırı nedeniyle yarıda kalıp yeniden denenen görev (ajan.js): yeni oturum, önceki denemenin izleri diskte olabilir.
  const onceki = g.onceki?.yarida ? `(Not: Bu görevin önceki denemesi hesabın oturum sınırına takılıp yarıda kaldı${g.onceki.oturum ? ` (oturum ${g.onceki.oturum})` : ''}. `
    + 'Yaptığı değişiklikler diskte olabilir; önce mevcut durumu kontrol et, tamamlanmış adımları tekrarlama.)\n\n' : '';
  // Aynı sohbetin sonraki mesajı önceki Claude oturumunu --resume ile sürdürür (yerel/sohbet-devam.js).
  const devamOturum = sohbetDevam.oturumu(dizin, g, 'claude');
  const bildir = gorevBildirici(dizin, ayar, g);
  return claudeBaslat(dizin, ayar, {
    id: `g-${g.id}`, gorev: g.id, baslik: g.baslik, tur: devamOturum ? 'surdur' : 'yeni', ...(devamOturum ? { oturum: devamOturum } : {}), cwd: gorevKlasoru(ayar, g.proje), metin: onceki + istem, mod: 'auto', model: g.model, efor: g.efor, sahip: g.kullanici || imza.VARSAYILAN_KULLANICI,
    sistem: `Bu oturum ${g.rutin ? `"${g.baslik}" rutini zamanı geldiği için` : `"${g.kimden}" cihazından gelen bir görev için`} arka planda başlatıldı; kimse ekranı izlemiyor. İşi kendi başına bitir, sonunda gorev_guncelle ile raporla.`,
  }, (durum, ek = {}) => { if (ek.oturum) sohbetDevam.kaydet(dizin, g.id, 'claude', ek.oturum); return bildir(durum, ek); });
}

// Komutu Bridg3 masaüstü uygulamasına bırakır (yerel/masaustu-kuyruk.js): uygulama açıksa iş sohbet bölmesinde görünür
// çalışır ve oturum geçmişinde kalır. 15 sn içinde alınmazsa (uygulama kapalı ya da başka kullanıcıda) arka plana düşer.
// tur: yeni | surdur (istemle), ad (k.metin: yeni ad), model (k.metin: model), sikistir (/compact).
async function masaustuAc(dizin, ayar, k) {
  const istemli = k.tur === 'yeni' || k.tur === 'surdur';
  if (istemli) {
    const neden = klasorUygunDegil(ayar, k.cwd);
    if (neden) return komutBildir(ayar, k.id, 'hata', neden);
  }
  let istem = null;
  if (istemli) {
    let ekYollari = [];
    try { ekYollari = await ekleriIndir(ayar, k.ekler ? JSON.parse(k.ekler) : []); } catch (e) { gunluk('ek indirilemedi', k.id, e.message); }
    // Sohbet oturumunda Chrome bayrağı verilmez: istek istemle iletilir (Claude in Chrome bağlıysa kullanılır).
    const chrome = k.chrome ? '\n\n(Bu iş için Claude in Chrome tarayıcı araçlarını kullan.)' : '';
    istem = await kutuphaneMetni(dizin, ayar, k) + (k.metin || '') + ekMetni(ekYollari) + chrome;
  } else if (k.tur === 'sikistir') istem = eklentiler.sikistirmaIstemi();
  const acik = k.oturum ? eklentiler.canliOturumlar(ayar).some(o => o.id === k.oturum) : false;
  let dosya;
  try {
    dosya = masaustuKuyruk.yaz(dizin, {
      id: k.id, tur: k.tur, kullanici: k.kullanici || null, cwd: k.cwd || null, oturum: k.tur === 'yeni' ? null : k.oturum || null,
      model: MODELLER.includes(k.tur === 'model' ? k.metin : k.model) ? (k.tur === 'model' ? k.metin : k.model) : null,
      efor: EFORLAR.includes(k.efor) ? k.efor : null, mod: k.mod || null, istem, ad: k.tur === 'ad' ? String(k.metin || '').slice(0, 120) : null, acik,
    });
  } catch (e) {
    gunluk('masaüstü kuyruğuna yazılamadı', k.id, e.message);
    return masaustuGeriDus(dizin, ayar, k, acik);
  }
  if (istemli) komutBildir(ayar, k.id, 'calisiyor', kodlu('masaustu_aciliyor'));
  gunluk('masaüstü', k.id, k.tur, k.cwd || k.oturum || '');
  // Beklenmez: komut döngüsü sıradaki komutları 15 sn bekletmesin.
  masaustuKuyruk.geriDusus(dosya).then(geri => (geri ? masaustuGeriDus(dizin, ayar, k, acik) : gunluk('masaüstü aldı', k.id)))
    .catch(e => gunluk('geri düşüş hatası', k.id, e.message));
}

// Masaüstü almadı: yeni/sürdür arka planda (oturum başka yerde açıksa kopyası), ad oturum kaydına, sıkıştırma kapalı
// oturumda arka planda; açık oturumun modeli değiştirilemez (günlüğe yazılır).
function masaustuGeriDus(dizin, ayar, k, acik) {
  if (acilMi(dizin)) { gunluk('masaüstü almadı; acil durdurma açık, çalıştırılmadı', k.id); return komutBildir(ayar, k.id, 'hata', kodlu('acil')); }
  gunluk('masaüstü almadı, arka plana geçildi', k.id, k.tur);
  switch (k.tur) {
    case 'yeni': return claudeBaslat(dizin, ayar, k);
    case 'surdur': return claudeBaslat(dizin, ayar, { ...k, tur: acik ? 'kopya' : 'surdur' });
    case 'ad': {
      const oldu = izleyici.adYaz(ayar, k.oturum, String(k.metin || '').slice(0, 120));
      return komutBildir(ayar, k.id, oldu ? 'bitti' : 'hata', oldu ? { sonuc: null } : kodlu('oturum_kaydi_yok'));
    }
    case 'sikistir':
      if (acik) return komutBildir(ayar, k.id, 'hata', kodlu('masaustu_almadi'));
      return claudeBaslat(dizin, ayar, { ...k, tur: 'surdur', metin: eklentiler.sikistirmaIstemi() });
    case 'model': return komutBildir(ayar, k.id, 'bitti', kodlu('model_gonderildi', { n: 0, model: k.metin }));
    default: return undefined;
  }
}

// Mac ekranının görüntüsü: alınır, 1800 px'e küçültülüp JPEG olarak sunucuya yüklenir.
// macOS'ta servisi çalıştıran node'a Ekran Kaydı izni verilmemişse görüntü alınamaz.
async function ekranGoruntusu(ayar, k) {
  const dosya = path.join(os.tmpdir(), `kopru-ekran-${k.id}.jpg`);
  try {
    try {
      execFileSync('screencapture', ['-x', '-t', 'jpg', dosya], { stdio: 'pipe', timeout: 15000 });
    } catch (e) {
      throw new KodluHata('ekran_alinamadi', { hata: String(e.stderr || e.message).trim().slice(0, 200), yol: process.execPath });
    }
    // Görüntü sessiz alınmaz: Mac'te bildirim çıkar (telefon başkasının elindeyse fark edilsin).
    spawn('osascript', ['-e', 'display notification "Telefondan ekran görüntüsü alındı." with title "Köprü"'], { stdio: 'ignore' }).on('error', () => {});
    execFileSync('sips', ['-Z', '1800', '-s', 'formatOptions', '70', dosya], { stdio: 'ignore', timeout: 15000 });
    const y = await fetch(ayar.sunucu.replace(/\/+$/, '') + `/goruntu/${k.id}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${ayar.anahtar}`, ...erisimBasliklari(ayar), 'content-type': 'image/jpeg' },
      body: fs.readFileSync(dosya),
      signal: AbortSignal.timeout(30000),
    });
    if (!y.ok) throw new KodluHata('yukleme_basarisiz', { durum: y.status });
    return komutBildir(ayar, k.id, 'bitti', { sonuc: 'goruntu' });
  } finally {
    fs.rmSync(dosya, { force: true });
  }
}

async function gecmisYukle(ayar, k) {
  const olaylar = izleyici.oturumYazismasi(ayar, k.oturum);
  if (!olaylar) return komutBildir(ayar, k.id, 'hata', kodlu('oturum_kaydi_yok_mac'));
  await cagir(ayar, 'POST', '/gecmis/olaylar', { oturum: k.oturum, olaylar });
  return komutBildir(ayar, k.id, 'bitti', kodlu('kayit_yuklendi', { n: olaylar.length }));
}

// İmzalı niyetten yürütülecek iş: alanlar niyetten, yerel bilgiler (oturumun klasörü, açık olup
// olmadığı) Mac'in kendisinden gelir. Sunucunun gönderdiği yalnız ek adlarıdır. Hata: açıklama metni.
function oturumKlasoru(ayar, oturum) {
  if (!KIMLIK.test(String(oturum || ''))) return null;
  const acik = eklentiler.canliOturumlar(ayar).find(o => o.id === oturum);
  if (acik?.cwd) return acik.cwd;
  const f = eklentiler.kayitBul(ayar, oturum);
  if (!f) return null;
  const bas = fs.readFileSync(f, 'utf8').slice(0, 256 * 1024);
  const m = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(bas);
  return m ? JSON.parse(`"${m[1]}"`) : null;
}

// Telefonda klasör seçilmediyse niyette '~' (ya da boş) gelir: bu makinenin ev klasörü (Mac ve Windows'ta os.homedir()).
const yeniKlasor = cwd => (cwd == null || cwd === '' || cwd === '~' ? os.homedir() : String(cwd));

function niyettenKomut(ayar, n, k) {
  if (n.id !== k.id) return new KodluHata('niyet_komut');
  const benim = n.cihaz === ayar.cihaz;
  const sunucuEkleri = (() => { try { return JSON.parse(k.ekler || '[]'); } catch { return []; } })();
  const ekler = Array.isArray(n.ekler) && n.ekler.length
    ? JSON.stringify(n.ekler.slice(0, 10).map(e => ({ id: String(e.id), ozet: String(e.ozet || ''), ad: sunucuEkleri.find(x => x.id === e.id)?.ad || 'ek' })))
    : null;
  const metin = typeof n.metin === 'string' ? n.metin : '';
  if (/^\s*!/.test(metin)) return new KodluHata('unlem_mesaj');
  const ortak = { id: k.id, metin, ekler, chrome: !!n.chrome, model: MODELLER.includes(n.model) ? n.model : null, efor: EFORLAR.includes(n.efor) ? n.efor : null };
  switch (n.tur) {
    case 'yeni':
      if (!benim) return new KodluHata('niyet_baska_cihaz');
      return { ...ortak, tur: 'yeni', kutuphane: Array.isArray(n.kutuphane) ? n.kutuphane.slice(0, 10).map(String) : null, cwd: yeniKlasor(n.cwd), mod: ['auto', 'acceptEdits', 'default'].includes(n.mod) ? n.mod : null, yer: n.yer === 'arka' ? 'arka' : 'masaustu' };
    case 'surdur': {
      const cwd = oturumKlasoru(ayar, n.oturum);
      if (!cwd) return new KodluHata('oturum_yok_mac');
      // Eski 'vscode' değeri 'masaustu'nun takma adıdır.
      const yer = n.yer === 'arka' ? 'arka' : 'masaustu';
      const acik = eklentiler.canliOturumlar(ayar).some(o => o.id === n.oturum);
      return { ...ortak, tur: yer === 'masaustu' || !acik ? 'surdur' : 'kopya', yer, cwd, oturum: n.oturum };
    }
    case 'eklenti': {
      if (!benim) return new KodluHata('niyet_baska_cihaz');
      const i = n.islem || {};
      if (i.islem === 'sikistir') {
        const cwd = oturumKlasoru(ayar, i.oturum);
        return cwd ? { id: k.id, tur: 'sikistir', yer: 'masaustu', cwd, oturum: i.oturum } : new KodluHata('oturum_yok_mac');
      }
      const temiz = eklentiIslemi(i);
      return temiz ? { id: k.id, tur: 'eklenti', metin: JSON.stringify(temiz) } : new KodluHata('eklenti_islemi');
    }
    case 'ekran': return benim ? { id: k.id, tur: 'ekran' } : new KodluHata('niyet_baska_cihaz');
    case 'durdur': return KIMLIK.test(String(n.hedef || '')) ? { id: k.id, tur: 'durdur', hedef: n.hedef } : new KodluHata('hedef_gecersiz');
    case 'ad': return oturumKlasoru(ayar, n.oturum) ? { id: k.id, tur: 'ad', oturum: n.oturum, metin: String(n.ad || '').slice(0, 120) } : new KodluHata('oturum_yok_mac');
    case 'gecmis': return eklentiler.kayitBul(ayar, String(n.oturum || '')) && KIMLIK.test(String(n.oturum)) ? { id: k.id, tur: 'gecmis', oturum: n.oturum } : new KodluHata('oturum_yok_mac');
    case 'model': return benim ? { id: k.id, tur: 'model', metin: n.model } : new KodluHata('niyet_baska_cihaz');
    case 'erisim': {
      if (!benim) return new KodluHata('niyet_baska_cihaz');
      const is = erisim.niyettenIsKodlu(n);
      if (is instanceof Error) return is;
      return { id: k.id, tur: 'erisim', ...is, metin: is.ac ? `${is.hangileri.map(h => erisim.HIZMET_ADI[h]).join(', ')} · ${erisim.sureAdi(is.sureDk)}` : 'Kapat' };
    }
    // "Cihazı at": makinenin SSH anahtar satırları çıkar, açık RustDesk kapanır (sunucu köprü anahtarlarını zaten iptal etti).
    case 'cihaz_at': {
      if (!benim) return new KodluHata('niyet_baska_cihaz');
      const makine = String(n.makine || '').trim();
      return makine && makine.length <= 32 ? { id: k.id, tur: 'cihaz_at', makine, metin: makine } : new KodluHata('makine_adi_gecersiz');
    }
    default: return new KodluHata('niyet_turu_komut', { tur: String(n.tur).slice(0, 40) });
  }
}

// Telefondaki eklenti işlemleri (sunucudakiyle aynı kurallar; Mac sunucuya güvenmez).
const BEKCI_ANAHTARLARI = { yazmaBekcisi: 'b', gorselBekcisi: 'b', sessizBekcisi: 'b', durakSikistir: 'b', limitUyari: 'b', durakBaglam: 'n' };
const EKIP_ISLEMLERI = ['yeni', 'ad', 'sil', 'yonetici', 'ekle', 'cikar', 'rol'];
function eklentiIslemi(g) {
  const kisa = (s, n) => (s == null || s === '' ? null : String(s).slice(0, n));
  if (g.islem === 'bekci') {
    const tip = BEKCI_ANAHTARLARI[g.anahtar];
    if (!tip) return null;
    return { islem: 'bekci', anahtar: g.anahtar, deger: tip === 'b' ? !!g.deger : Math.max(50000, Math.min(1000000, Number(g.deger) || 0)) };
  }
  if (g.islem === 'ekip' && EKIP_ISLEMLERI.includes(g.alt)) {
    return { islem: 'ekip', alt: g.alt, ekip: kisa(g.ekip, 64), oturum: KIMLIK.test(String(g.oturum || '')) ? g.oturum : null, ad: kisa(g.ad, 60), rol: kisa(g.rol, 60) };
  }
  return null;
}

async function komutIsle(dizin, ayar, k, acil) {
  // Kimlikler dosya yollarında kullanılır: yalnız harf, rakam, _ ve -.
  if (!KIMLIK.test(String(k.id)) || (k.oturum && !KIMLIK.test(String(k.oturum))) || (k.hedef && !KIMLIK.test(String(k.hedef)))) {
    gunluk('geçersiz komut reddedildi', JSON.stringify(k).slice(0, 200));
    macBildir(mt(ayar, 'makine.bildirim.gecersiz_komut'), String(k.tur || ''));
    return KIMLIK.test(String(k.id)) ? komutBildir(ayar, k.id, 'hata', kodlu('gecersiz_kimlik')) : undefined;
  }
  // Sınır sayacı telefon başına: niyeti imzalayan güvenilen telefon (niyet.telefon); imzasızsa "bilinmeyen".
  let telefon = null;
  const ekipImzali = String(k.imza || '').startsWith('ekip:');
  if (ekipImzali || imza.zorunlu(dizin)) {
    let n;
    try {
      if (ekipImzali) {
        const ham = typeof k.niyet === 'string' ? JSON.parse(k.niyet) : k.niyet;
        if (!komutGecerli(ayar, ham, String(k.imza).slice(5))) throw new Error('ekip imzası geçersiz');
        const fark = Date.now() - Number(ham?.zaman);
        if (!(fark < 10 * 60 * 1000 && fark > -60 * 1000)) throw new Error('niyet süresi doldu');
        n = { ...ham, kullanici: ham.kullanici || imza.VARSAYILAN_KULLANICI, telefon: `makine:${ham.kimden || '?'}` };
      } else {
        n = imza.dogrula(dizin, k.niyet, k.imza);
      }
    } catch (e) {
      gunluk('imza reddedildi', k.id, k.tur, e.message);
      macBildir(mt(ayar, 'makine.bildirim.imzasiz_komut'), `${k.tur || ''}: ${e.message}`);
      return komutBildir(ayar, k.id, 'hata', kodlu('imza_dogrulanamadi_mac', { hata: hataDegeri(e) }));
    }
    const kurulan = niyettenKomut(ayar, n, k);
    if (kurulan instanceof Error) return komutBildir(ayar, k.id, 'hata', hataSonucu(kurulan));
    k = { ...kurulan, kullanici: n.kullanici };
    telefon = n.telefon;
    // Kullanıcı ayrımı (sunucu da reddeder, karar burada): uzak erişimi açmak ve ekran görüntüsü yalnız yerel kullanıcı ya
    // da yönetici, eklenti ve bekçi ayarları yalnız yönetici, oturuma dokunan komut yalnız oturumun sahibi ya da yönetici.
    // Durdurulan süreç de sahibinin olmalı (süreci başlatan komutun / görevin kullanıcısı).
    const ret = yerelKullanici.komutReddiKodu(k, yerel(), { sahibi: o => sahipBul(dizin, o), surecSahibi: h => (cocuklar.has(h) ? cocuklar.get(h).sahip || null : undefined) });
    if (ret) { gunluk('kullanıcı reddi', k.id, k.tur, k.kullanici); return komutBildir(ayar, k.id, 'hata', kodluSonuc(ret)); }
  }
  gunluk('komut', k.id, k.tur);
  // Okuma (geçmiş) ve durdurma dışındaki her iş sayılır ve Mac'te de bildirilir.
  if (!['gecmis', 'durdur'].includes(k.tur)) {
    const ozet = `${komutAdi(ayar, k.tur)}${k.cwd ? ` · ${path.basename(k.cwd)}` : ''}${k.metin && k.tur !== 'eklenti' ? `: ${String(k.metin).slice(0, 80)}` : ''}`;
    // Erişimi kapatmak sınıra takılmaz (sayılmaz da): sınır aşılınca "Kapat" hep çalışır.
    const ret = sinirdenMuaf(k) ? null : sinirDenetle(dizin, ayar, ozet, telefon);
    if (ret) { gunluk('sınır', k.id, ret); return komutBildir(ayar, k.id, 'hata', { sonuc: ret, sonucKod: sinirKodu(ayar) }); }
    macBildir(mt(ayar, 'makine.bildirim.telefondan', { cihaz: ayar.cihaz }), ozet);
  }
  // Cihazı atmak koruyucu bir iştir: acil durdurma açıkken de yapılır.
  if (k.tur === 'cihaz_at') return cihazAtKomutu(dizin, ayar, k);
  if (k.tur === 'durdur') {
    const oldu = durdur(k.hedef);
    return komutBildir(ayar, k.id, oldu ? 'bitti' : 'hata', oldu ? { sonuc: null } : kodlu('calisan_surec_yok'));
  }
  if (acil || acilMi(dizin)) return komutBildir(ayar, k.id, 'hata', kodlu('acil'));
  if (k.tur === 'gecmis') return gecmisYukle(ayar, k).catch(e => komutBildir(ayar, k.id, 'hata', hataSonucu(e)));
  if (k.tur === 'ad') {
    const acik = eklentiler.canliOturumlar(ayar).find(o => o.id === k.oturum);
    // Açık oturumun adı masaüstünde değişir (sohbet başlığı ve oturum kaydı); masaüstü almazsa kayda yazılır.
    if (acik) return masaustuAc(dizin, ayar, { ...k, cwd: acik.cwd || null });
    const oldu = izleyici.adYaz(ayar, k.oturum, String(k.metin || '').slice(0, 120));
    return komutBildir(ayar, k.id, oldu ? 'bitti' : 'hata', oldu ? { sonuc: null } : kodlu('oturum_kaydi_yok'));
  }
  if (k.tur === 'erisim') return erisimKomutu(dizin, ayar, k);
  if (k.tur === 'ekran') return ekranGoruntusu(ayar, k).catch(e => komutBildir(ayar, k.id, 'hata', hataSonucu(e)));
  if (k.tur === 'eklenti') {
    try {
      // Sunucudan gelse de Mac kendi kurallarıyla süzer (bekçi anahtarları, ekip işlemleri).
      const islem = eklentiIslemi(JSON.parse(k.metin || '{}'));
      if (!islem) return komutBildir(ayar, k.id, 'hata', kodlu('eklenti_islemi'));
      const sonuc = eklentiler.uygula(ayar, islem);
      eklentiIzleyicileri.get(dizin)?.tara();
      return komutBildir(ayar, k.id, 'bitti', { sonuc });
    } catch (e) { return komutBildir(ayar, k.id, 'hata', hataSonucu(e)); }
  }
  if (k.tur === 'model') {
    const model = MODELLER.includes(k.metin) ? k.metin : null;
    if (!model) return komutBildir(ayar, k.id, 'hata', kodlu('model_gecersiz'));
    // Masaüstü komutu verenin açık sohbetlerinin modelini değiştirir ve kaç oturuma uygulandığını bildirir.
    return masaustuAc(dizin, ayar, { ...k, metin: model });
  }
  // Önbellek Bekçisi'nin "Sıkıştır"ı: oturumda /compact, masaüstünde görünür biçimde.
  if (k.tur === 'sikistir') return masaustuAc(dizin, ayar, k);
  // Eski 'vscode' yeri de masaüstüdür (Mac ve Windows).
  if ((k.yer === 'masaustu' || k.yer === 'vscode') && (k.tur === 'yeni' || k.tur === 'surdur')) return masaustuAc(dizin, ayar, k);
  if (['yeni', 'surdur', 'kopya'].includes(k.tur)) return claudeBaslat(dizin, ayar, k);
  return komutBildir(ayar, k.id, 'hata', kodlu('bilinmeyen_komut', { tur: String(k.tur).slice(0, 40) }));
}

const eklentiIzleyicileri = new Map(); // köprü dizini → eklentiler.baslat sonucu

// Codex yuvası: kota $CODEX_HOME/sessions günlüklerindeki son rate_limits'ten okunur (kota-oku.js codexOku, model ve ağ yok)
// ve Claude kullanımı gibi /eklenti ile bildirilir. Yüzde kullanılan oran; zaman günlükteki ölçüm anı (Codex boştaysa ölçüm bayatlar).
const CODEX_KOTA_MS = 5 * 60000;
const codexKotaZamani = new Map(); // köprü dizini → son deneme
function codexKullanimVerisi(kayitlar) {
  const bul = ad => (kayitlar || []).find(k => k && !k.hata && k.pencere === ad && Number.isFinite(k.yuzde));
  const p = k => (k ? { yuzde: Math.round(k.yuzde), sifirlanma: k.sifirlanma || null, zaman: k.okunma } : null);
  const bes = p(bul('5s')), yedi = p(bul('hafta'));
  if (!bes && !yedi) return null;
  return { bes, yedi, zaman: Math.max(bes?.zaman || 0, yedi?.zaman || 0) };
}
function codexKotaBildir(dizin, ayar) {
  if (Date.now() - (codexKotaZamani.get(dizin) || 0) < CODEX_KOTA_MS) return;
  codexKotaZamani.set(dizin, Date.now());
  try {
    const ko = require('./kota-oku'), h = ko.varsayilanHesaplar().codex;
    if (!h) return;
    const kullanim = codexKullanimVerisi(ko.codexOku({ ...h, hesap: ayar.cihaz }, Date.now()));
    if (kullanim && !kapaliMi(dizin)) cagir(ayar, 'POST', '/eklenti', { cihaz: ayar.cihaz, veri: { kullanim } }).catch(e => gunluk(dizin, 'Codex kotası bildirilemedi', e.message));
  } catch (e) { gunluk(dizin, 'Codex kotası okunamadı', e.message); }
}

// Uzak erişim (yerel/erisim.js) makine başına tektir: Mac'te ilk köprü dizini (cihaz "Mac") yönetir.
const erisimYonetilir = dizin => process.platform === 'darwin' && dizin === dizinler[0];
const erisimSecenek = () => erisim.secenekler(dizinler[0], ayarOku(dizinler[0]), { gunluk });

async function erisimKomutu(dizin, ayar, k) {
  if (!erisimYonetilir(dizin)) return komutBildir(ayar, k.id, 'hata', kodlu('erisim_yonetilmiyor'));
  try {
    const d = k.ac ? await erisim.ac(erisimSecenek(), { sureDk: k.sureDk, hangileri: k.hangileri, ek: { komut: k.id } }) : await erisim.kapat(erisimSecenek(), 'telefon');
    erisimBildir();
    return komutBildir(ayar, k.id, 'bitti', kodluSonuc(k.ac ? erisim.acmaSonucu(d) : erisim.kapatmaSonucu(d)));
  } catch (e) { return komutBildir(ayar, k.id, 'hata', hataSonucu(e)); }
}

// Cihazı at (telefondan, imzalı): makinenin authorized_keys satırları çıkar ve yedeklenir
// (ayar.erisim.makine_anahtarlari), köprünün açtığı RustDesk kapanır. SSH'nin geri kalanı açık kalır.
async function cihazAtKomutu(dizin, ayar, k) {
  if (!erisimYonetilir(dizin)) return komutBildir(ayar, k.id, 'hata', kodlu('erisim_yonetilmiyor'));
  try {
    const o = erisimSecenek();
    const r = sshKilit.cihazAt(o, k.makine);
    const kapanis = await erisim.kapat(o, 'cihaz-at');
    erisimBildir();
    macBildir(mt(ayar, 'makine.bildirim.atildi_baslik', { makine: k.makine }), mt(ayar, r.yedek ? 'makine.bildirim.atildi_metin_yedek' : 'makine.bildirim.atildi_metin', { n: r.cikan, yedek: r.yedek }));
    return komutBildir(ayar, k.id, 'bitti', kodluSonuc(erisim.cihazAtSonucu(r, kapanis)));
  } catch (e) { return komutBildir(ayar, k.id, 'hata', hataSonucu(e)); }
}

// Tam kilit (sunucunun acil yanıtındaki tamKilitIstek): imza Mac'te doğrulanır. Telefondan geldiyse güvenilen
// telefonun imzası, Windows'tan geldiyse ekip anahtarı (HMAC). Geçerse bütün authorized_keys satırları kilit
// yedeğine taşınır (ssh-kilit.tamKilit) ve uygulamalar kapanır; geri açma yalnız Mac'in başında "kopru kilit-ac".
// Geçmezse yalnız acil durdurma uygulanır (SSH açık kalır) ve Mac'te uyarı çıkar. Aynı istek bir kez işlenir.
const TAM_KILIT_YAS = 24 * 3600 * 1000;
const tamKilitGorulen = new Set();
function tamKilitDogrula(dizin, ayar, t) {
  let n;
  try { n = typeof t.niyet === 'string' ? JSON.parse(t.niyet) : t.niyet; } catch { throw new Error('niyet okunamadı'); }
  if (t.kaynak === 'telefon') return imza.dogrula(dizin, n, t.imza, { turler: ['tam_kilit'], yas: TAM_KILIT_YAS });
  if (t.kaynak === 'makine') {
    if (!tamKilitGecerli(ayar, n, t.imza)) throw new Error('ekip imzası geçersiz');
    const fark = Date.now() - Number(n.zaman);
    if (!(fark < TAM_KILIT_YAS && fark > -10 * 60 * 1000)) throw new Error('niyet çok eski');
    const f = path.join(dizin, 'tam-kilit-gorulen.json');
    const g = (() => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } })();
    if (g[n.id]) throw new Error('niyet daha önce kullanıldı');
    for (const [a, z] of Object.entries(g)) if (Date.now() - z > 3 * TAM_KILIT_YAS) delete g[a];
    g[n.id] = Date.now();
    fs.writeFileSync(f, JSON.stringify(g), { mode: 0o600 });
    return n;
  }
  throw new Error('kaynak bilinmiyor');
}
async function tamKilitUygula(t) {
  const dizin = dizinler[0], ayar = ayarOku(dizin);
  const kimlik = (() => { try { return String((typeof t.niyet === 'string' ? JSON.parse(t.niyet) : t.niyet)?.id || ''); } catch { return ''; } })();
  if (!erisimYonetilir(dizin) || !kimlik || tamKilitGorulen.has(kimlik)) return;
  tamKilitGorulen.add(kimlik);
  const o = erisimSecenek();
  if (sshKilit.kilitKaydi(o)?.niyet === kimlik) return;
  let n;
  try { n = tamKilitDogrula(dizin, ayar, t); } catch (e) {
    gunluk('tam kilit reddedildi', t.kaynak, e.message);
    macBildir(mt(ayar, 'makine.bildirim.tam_kilit_dogrulanamadi'), mt(ayar, 'makine.bildirim.tam_kilit_dogrulanamadi_metin', { mesaj: e.message }));
    return;
  }
  for (const d of dizinler) try { fs.writeFileSync(path.join(d, ACIL_KILIT), String(Date.now()), { mode: 0o600 }); } catch {}
  await sshKilit.korumaAltinda('acil', async () => {
    const r = sshKilit.tamKilit(o, { neden: `tam-kilit:${t.kaynak}`, kimden: n.kimden || n.telefon || null });
    // Kilit kaydına niyet kimliği yazılır: aynı istek yeniden gelse de iki kez uygulanmaz.
    const kayit = sshKilit.kilitKaydi(o);
    if (kayit && !o.kuru) fs.writeFileSync(sshKilit.kayitDosyasi(o), JSON.stringify({ ...kayit, niyet: kimlik }, null, 2), { mode: 0o600 });
    gunluk('tam kilit uygulandı', t.kaynak, r.satir);
    await erisim.denetle(o, { acil: true, tam: true });
  });
  macBildir(mt(ayar, 'makine.bildirim.tam_kilit'), mt(ayar, 'makine.bildirim.tam_kilit_metin'));
  erisimBildirilen = null;
  await erisimBildir();
}

// Mac'e gelen SSH / RustDesk bağlantıları (baglanti-izle.js): her yeni bağlantı için telefona bildirim.
// Makine adı Tailscale eşlerinden (en iyi çaba), bulunamazsa sunucu cihazların Tailscale adresinden bulur.
const BAGLANTI_MS = 30 * 1000;
let tailscaleAdlari = {}, tailscaleZamani = 0;
async function makineAdlari() {
  if (Date.now() - tailscaleZamani > 10 * 60 * 1000) {
    tailscaleZamani = Date.now();
    const a = await baglantiIzle.tailscaleAdlari().catch(() => ({}));
    if (Object.keys(a).length) tailscaleAdlari = a;
  }
  return tailscaleAdlari;
}
let baglantiCalisiyor = false;
async function baglantiYokla() {
  const dizin = dizinler[0], ayar = ayarOku(dizin);
  if (baglantiCalisiyor || !erisimYonetilir(dizin) || !ayar?.sunucu || kapaliMi(dizin)) return;
  baglantiCalisiyor = true;
  try {
    const yeni = await baglantiIzle.tur(dizin);
    const adlar = yeni.length ? await makineAdlari() : {};
    for (const b of yeni) {
      gunluk('bağlantı', b.hizmet, b.ip || b.kim);
      const saat = new Date(b.zaman).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
      await cagir(ayar, 'POST', '/erisim/baglanti', { cihaz: ayar.cihaz, hizmet: b.hizmet, ip: b.ip || null, kim: b.kim || null, makine: (b.ip && adlar[b.ip]) || null, zaman: b.zaman, saat })
        .catch(e => gunluk('bağlantı bildirilemedi', e.message));
    }
  } catch (e) { gunluk('bağlantılar yoklanamadı', e.message); }
  finally { baglantiCalisiyor = false; }
}

// Durum telefonda görünsün diye sunucuya bildirilir; yalnız değişince (başarısızsa sonraki yoklamada yeniden).
// Makine bilgisi "Cihazı at" listesi içindir: Tailscale adları, elle eşleme (ayar.erisim.makine_cihazlari)
// ve bu Mac'in kendi köprü kimlikleri (listede gösterilmez).
let erisimBildirilen = null;
async function erisimBildir() {
  const dizin = dizinler[0], ayar = ayarOku(dizin);
  if (!erisimYonetilir(dizin) || !ayar?.sunucu || kapaliMi(dizin)) return;
  const govde = erisim.sunucuGovdesi(erisimSecenek(), ayar.cihaz, {
    makine_adlari: await makineAdlari(),
    makine_cihazlari: ayar.erisim?.makine_cihazlari && typeof ayar.erisim.makine_cihazlari === 'object' ? ayar.erisim.makine_cihazlari : undefined,
    ev_cihazlari: dizinler.map(d => ayarOku(d)?.cihaz).filter(Boolean),
  });
  const anahtar = JSON.stringify(govde);
  if (anahtar === erisimBildirilen) return;
  try { await cagir(ayar, 'POST', '/erisim/durum', govde); erisimBildirilen = anahtar; }
  catch (e) { gunluk('erişim durumu bildirilemedi', e.message); }
}

// Açılışta ve dakikada bir: süre dolduysa ya da herhangi bir köprü dizininde acil kilit varsa kapatır.
// authorized_keys'e yalnız ayar.erisim.ssh_yonet true iken dokunulur; içe alma yalnız "kopru erisim kur"da.
async function erisimDenetle(acil = dizinler.some(acilMi)) {
  if (!erisimYonetilir(dizinler[0])) return;
  try {
    const d = await erisim.denetle(erisimSecenek(), { acil });
    const ayar = ayarOku(dizinler[0]);
    if (d.degisti) macBildir(mt(ayar, 'makine.bildirim.erisim_kapandi'), mt(ayar, acil ? 'makine.bildirim.acil_acik' : 'makine.bildirim.sure_doldu'));
    if (d.kapanan?.length) macBildir(mt(ayar, 'makine.bildirim.erisim'), mt(ayar, 'makine.bildirim.sonunda_kapatildi', { hizmetler: d.kapanan.map(h => erisim.HIZMET_ADI[h]).join(', ') }));
    await erisimBildir();
  } catch (e) { gunluk('erişim denetlenemedi', e.message); }
}

// Kütüphane dosya senkronu (yerel/kutuphane-senkron.js): yalnız eşleme dosyası olan köprü dizininde,
// 5 dakikada bir bilinen dosyaların denetimi; açılışta ve saatte bir ev dizininin tam taraması (yeni
// .md dosyaları). Tur eşzamansızdır, servis döngüsünü bekletmez; sürerken istenen tur, bu bitince bir kez daha yapılır.
// Kaynak klasörler fs.watch ile izlenir (kutuphaneIzle): .md değişince 2 sn sonra tur; 5 dakikalık tur yalnız yedek.
// Hata turu bozmaz; aynı günlük satırı her turda yinelenmez.
const KUTUPHANE_SENKRON_MS = 5 * 60 * 1000, KUTUPHANE_TARAMA_MS = 3600 * 1000;
let senkronSuruyor = false, senkronYeniden = false, senkronGunlugu = new Set();
const sonTarama = new Map(); // dizin → zaman
async function kutuphaneSenkronTuru() {
  if (senkronSuruyor) { senkronYeniden = true; return; }
  senkronSuruyor = true;
  const bu = new Set();
  const g = (...p) => { const m = p.join(' '); bu.add(m); if (!senkronGunlugu.has(m)) gunluk(...p); };
  try {
    for (const dizin of dizinler) {
      if (kapaliMi(dizin) || acilMi(dizin)) continue;
      const ayar = ayarOku(dizin);
      const ana = fs.existsSync(path.join(dizin, kutuphaneSenkron.ESLEME));
      if (!ana) continue;
      if (!ayar?.sunucu || !require('../mcp/ekip').ekipVar(ayar)) { g('kütüphane senkronu atlandı: köprü ya da ekip anahtarı yok', dizin); continue; }
      // Senkron makinenin işidir (arka).
      const istemci = Object.assign(new Istemci(ayar, dizin), { kutup: { kullanici: 'yerel', arka: 1 } });
      const tara = Date.now() - (sonTarama.get(dizin) || 0) >= KUTUPHANE_TARAMA_MS;
      if (ana) {
        try {
          const r = await kutuphaneSenkron.tur({ dizin, istemci, gunluk: g, tara });
          if (tara && !r.mesgul) sonTarama.set(dizin, Date.now());
        }
        catch (e) { g('kütüphane senkronu yapılamadı', dizin, e.message); }
      }
    }
  } finally {
    senkronSuruyor = false; senkronGunlugu = bu;
    if (senkronYeniden) { senkronYeniden = false; setTimeout(kutuphaneSenkronTuru, KUTUPHANE_GECIKME_MS); }
  }
}

// Kütüphane kaynak klasörlerini izler: eşlemedeki dosyaların ev dizinindeki üst klasörleri (ev dizininin kendisi
// özyinelemesiz) ve köprü dizini (eşleme/hariç dosyaları). .md ya da eşleme değişince KUTUPHANE_GECIKME_MS sonra tek
// tur (art arda değişiklikler birleşir). İzlenecek klasörler 5 dakikalık yedek turda yeniden hesaplanır (eşleme büyür).
const KUTUPHANE_GECIKME_MS = 2000;
const kutuphaneIzleyiciler = new Map(); // klasör → fs.FSWatcher
let kutuphaneZamani = null;
function kutuphaneDegisti(ad) {
  const a = String(ad || '');
  if (ad != null && !/\.md$/i.test(a) && ![kutuphaneSenkron.ESLEME, kutuphaneSenkron.HARIC].includes(path.basename(a))) return;
  if (senkronSuruyor && path.basename(a) === kutuphaneSenkron.ESLEME) return; // turun kendi yazdığı eşleme
  clearTimeout(kutuphaneZamani);
  kutuphaneZamani = setTimeout(kutuphaneSenkronTuru, KUTUPHANE_GECIKME_MS);
}
function kutuphaneIzle() {
  const ev = os.homedir(), istenen = new Map(); // klasör → özyinelemeli mi
  for (const dizin of dizinler) {
    let esleme;
    try { esleme = JSON.parse(fs.readFileSync(path.join(dizin, kutuphaneSenkron.ESLEME), 'utf8')); } catch { continue; }
    if (!Array.isArray(esleme) || kapaliMi(dizin)) continue;
    istenen.set(dizin, false);
    for (const e of esleme) {
      const gorece = path.relative(ev, path.resolve(String(e?.yol || '')));
      if (!gorece || gorece.startsWith('..') || path.isAbsolute(gorece)) continue;
      const ilk = gorece.split(path.sep)[0];
      if (ilk === gorece) istenen.set(ev, istenen.get(ev) || false); else istenen.set(path.join(ev, ilk), true);
    }
  }
  for (const [k, w] of kutuphaneIzleyiciler) if (!istenen.has(k)) { try { w.close(); } catch {} kutuphaneIzleyiciler.delete(k); }
  for (const [k, ozyineli] of istenen) {
    if (kutuphaneIzleyiciler.has(k)) continue;
    try {
      const w = fs.watch(k, { recursive: ozyineli, persistent: false }, (_, ad) => kutuphaneDegisti(ad));
      w.on('error', () => { try { w.close(); } catch {} kutuphaneIzleyiciler.delete(k); });
      kutuphaneIzleyiciler.set(k, w);
    } catch (e) { gunluk('kütüphane klasörü izlenemiyor', k, e.message); }
  }
}

// Makinenin yetenekleri (yerel/yetenek.js): açılışta ve saatte bir ölçülür, her köprü kimliği için
// (CLI işçileri dahil: aynı makinenin işçisidir) sunucuya bildirilir. Bildirilemezse 15 dakikada bir yeniden denenir.
const YETENEK_MS = 3600 * 1000, YETENEK_TEKRAR_MS = 15 * 60 * 1000;
let yetenekOlcumu = null; // { zaman, veri: Promise }
const yetenekBildirilen = new Map(); // dizin → { olcum, deneme, tamam }
async function yetenekBildir(dizin, ayar) {
  if (!yetenekOlcumu || Date.now() - yetenekOlcumu.zaman > YETENEK_MS) {
    yetenekOlcumu = { zaman: Date.now(), veri: yetenek.topla().catch(e => { gunluk('yetenek ölçülemedi', e.message); return null; }) };
  }
  const { zaman: olcum, veri } = yetenekOlcumu;
  const b = yetenekBildirilen.get(dizin);
  if (b?.olcum === olcum && (b.tamam || Date.now() - b.deneme < YETENEK_TEKRAR_MS)) return;
  const y = await veri;
  if (!y) return;
  try {
    await cagir(ayar, 'POST', '/cihaz/yetenek', { cihaz: ayar.cihaz, yetenek: y });
    yetenekBildirilen.set(dizin, { olcum, deneme: Date.now(), tamam: true });
  } catch (e) {
    if (!b || b.olcum !== olcum) gunluk(dizin, 'yetenek bildirilemedi', e.message);
    yetenekBildirilen.set(dizin, { olcum, deneme: Date.now(), tamam: false });
  }
}

// Mac'e en son ne zaman dokunuldu (klavye/fare), saniye.
function hamBostaSuresi() {
  try {
    const m = /"HIDIdleTime" = (\d+)/.exec(execFileSync('ioreg', ['-c', 'IOHIDSystem', '-d', '4'], { encoding: 'utf8', maxBuffer: 8 << 20 }));
    return m ? Math.floor(Number(m[1]) / 1e9) : 0;
  } catch { return 0; }
}

// Telefondan gelen mesaj artık klavye benzetimiyle yapıştırılmıyor (masaüstü kuyruğu): boşta sayacı olduğu gibi okunur.
// ioreg her turda çağrılmasın: ölçüm 10 dakika önbellekte (yerel/bosta.js).
const bostaSuresi = require('./bosta').bostaSuresiOlustur({ olc: hamBostaSuresi });

// Yoklama döngüsü: canlı bağlantıdan haber gelince beklemeden uyanır.
const uyandiricilar = new Set();
const uyanabilirBekle = ms => new Promise(r => { const t = setTimeout(bitir, ms); function bitir() { clearTimeout(t); uyandiricilar.delete(bitir); r(); } uyandiricilar.add(bitir); });
// VS Code eklentisi de "uyan" dosyasını izler: aynı haberle o da hemen yeniler.
// Mac içi görev dosyaları değişince yalnız YEREL tur uyanır (yerelSayac): sunucuya /cihaz ve /durum yoklaması gitmez.
// Sunucu haberi (tamSayac) tam turu uyandırır. Her döngü gördüğü sayaçları tutar.
let tamSayac = 0, yerelSayac = 0;
const herkesiUyandir = () => {
  tamSayac++;
  for (const d of dizinler) try { fs.writeFileSync(path.join(d, 'uyan'), String(Date.now()), { mode: 0o600 }); } catch {}
  [...uyandiricilar].forEach(f => f());
};

// Kural E1/E2/E4 (kendi kipi): yuvada çalışan görev sayısı (Claude ayrık oturumları, Codex ve Gemini CLI süreçleri).
function yuvaCalisanSayisi(dizin) {
  let n = 0;
  for (const c of cocuklar.values()) if (c.gorev && !c.gorevBitti && c.dizin === dizin) n++;
  for (const m of [codex.calisanlar, gmBaslat.calisanlar]) for (const c of (m?.values?.() || [])) if (c?.dizin === dizin) n++;
  return n;
}
// Kendi kipinde ajan turuna görev kapısı ve iş sayacı (yerel/kural-e.js); bizim kipinde boş (davranış aynı).
// E1 hesap başına: durum (sunucu /durum yanıtı) abonelikIsleri taşır; aynı hesabın başka yuvalardaki (başka bilgisayarlar
// dahil) işleri de sayılır. Bu yuvanın işi yerel sayımla sunucu sayımının büyüğüdür. Son söz sunucunundur: "basladi"
// isteği hesabı ve sınırı taşır (baslatEki), hesap doluysa görev ertelenir (ajan.js gorevSor).
function guvenliSecenek(dizin, ayar) {
  const G = require('./kural-e');
  if (!G.aktifMi()) return {};
  const isci = dagitici.isciAdi(ayar);
  const abonelik = G.yuvaAbonelikMi(ayar); // ana Claude yuvası da (adı sağlayıcıya eşlenmese de) abonelik CLI'ıdır
  const hesap = G.hesapKimligi(ayar);
  return {
    kapi: (g, bekleyen, durum) => {
      const h = G.hesapIsleri(durum?.abonelikIsleri, hesap, ayar.cihaz);
      return G.kapi({ g, isci, ayar, ana: ayarOku(dizinler[0]) || {}, calisan: Math.max(yuvaCalisanSayisi(dizin), h.kendi) + (Number(bekleyen) || 0),
        hesapCalisan: h.diger, abonelik });
    },
    basladi: g => G.basladi(isci, g, undefined, Date.now(), abonelik),
    baslatEki: () => G.baslatEki(ayar, ayarOku(dizinler[0]) || {}),
  };
}

// Yuvanın görev turu (ajan.tur): yuva türüne göre başlatıcı seçilir. yerel: hızlı yerel tur (sunucuya gitmez).
async function ajanTuru(dizin, ayar, acil, yerel = false) {
  const geminiYuvasi = ayar.tur === 'gemini', codexYuvasi = ayar.tur === 'codex', opencodeYuvasi = ayar.tur === 'opencode', apiYuvasi = ayar.tur === 'api', gaYuvasi = ayar.tur === 'gemini-api';
  const sec = { yerel, ...guvenliSecenek(dizin, ayar) };
    if (geminiYuvasi && !acil) await ajan.tur(dizin, ayar, gunluk, (d, a, g, istem) =>
      gmBaslat.calistir({ dizin: d, ayar: a, g, istem, cwd: gorevKlasoru(a, g.proje), bildir: gorevBildirici(d, a, g), gunluk }), premiereDenetle, sec);
    else if (codexYuvasi && !acil) await ajan.tur(dizin, ayar, gunluk, codexteBaslat, premiereDenetle, sec);
    else if (opencodeYuvasi && !acil) await ajan.tur(dizin, ayar, gunluk, (d, a, g, istem) =>
      opencodeArka.baslat({ dizin: d, ayar: a, g, istem, cwd: gorevKlasoru(a, g.proje), bildir: gorevBildirici(d, a, g), gunluk }), premiereDenetle, sec);
    else if (gaYuvasi && !acil) await ajan.tur(dizin, ayar, gunluk, (d, a, g, istem) =>
      gaBaslat.calistir({ dizin: d, ayar: a, g, istem, cwd: gorevKlasoru(a, g.proje), bildir: gorevBildirici(d, a, g), ana: () => ayarOku(dizinler[0]), bildirim: macBildir, gunluk }), premiereDenetle, sec);
    else if ((ayar.gorev_yeri === 'terminal' || apiYuvasi) && !acil) await ajan.tur(dizin, ayar, gunluk, terminaldeBaslat, premiereDenetle, sec);
}

// Hızlı yerel tur: yalnız Mac içi görevler (yerel depo). Sunucuya hiç gitmez; sunucu kapalıyken de bu çalışır.
async function yerelTur(dizin, ayar) {
  if (acilMi(dizin)) return;
  await ajanTuru(dizin, ayar, false, true);
  await gorevDurdur.turIptalDenetle({ ist: Object.assign(new Istemci(ayar, dizin), { yerelModu: true }), cocuklar, codex, gmBaslat, opencodeArka, gaBaslat, sadeceYerel: true,
    gunluk: (...p) => gunluk(dizin, ...p), havuzKaydiIsaretle });
}

async function dongu(dizin) {
  let sonHata = null, izleniyor = false, gecmisZamani = 0, sonTam = 0, tamGorulen = -1, yerelGorulen = 0;
  for (;;) {
    const ayar = ayarOku(dizin);
    // Hızlı yerel tur: yalnız Mac içi görev dosyası değişti (sunucu haberi yok, tam tur zamanı gelmedi).
    if (ayar?.cihaz && tamSayac === tamGorulen && yerelSayac !== yerelGorulen && Date.now() - sonTam < yoklamaMs(ayar) && !kapaliMi(dizin) && yerelGorev.etkin()) {
      yerelGorulen = yerelSayac;
      try { await yerelTur(dizin, ayar); } catch (e) { gunluk(dizin, 'yerel tur hatası:', e.message); }
      await uyanabilirBekle(Math.max(1000, yoklamaMs(ayar) - (Date.now() - sonTam)));
      continue;
    }
    tamGorulen = tamSayac; yerelGorulen = yerelSayac;
    if (ayar?.sunucu && ayar.anahtar && ayar.cihaz && !kapaliMi(dizin)) {
      sonTam = Date.now();
      const geminiYuvasi = ayar.tur === 'gemini', codexYuvasi = ayar.tur === 'codex', opencodeYuvasi = ayar.tur === 'opencode', gaYuvasi = ayar.tur === 'gemini-api';
      // Claude dışı işçiler (Gemini CLI, Codex, OpenCode, Gemini API): Claude hook izleyicisi, eklenti kullanımı ve geçmiş aktarımı yok.
      // Gemini CLI kotası okunamaz (gm-baslat.js kotaBilgisi: bilinmiyor), bildirilmez.
      const claudeDisi = geminiYuvasi || codexYuvasi || opencodeYuvasi || gaYuvasi;
      if (!izleniyor && !claudeDisi) {
        izleniyor = true;
        izleyici.izle(ayar, async o => {
          if (kapaliMi(dizin)) return null;
          try {
            const r = await cagir(ayar, 'POST', '/olay', { cihaz: ayar.cihaz, ...o });
            if (r?.bildirim) {
              const bk = require('./bildirim-kayit');
              bk.bildirimKaydet({
                tur: o.olay || o.tur || 'olay',
                kaynak: 'servis:olay',
                karar: r.bildirim.gonderildi ? 'gonderildi' : 'engellendi',
                neden: r.bildirim.neden,
                baslik: o.baslik || o.metin || '',
                cihaz: ayar.cihaz,
                oturum: o.oturum,
              });
            }
            return r;
          } catch {}
        }, gunluk);
        eklentiIzleyicileri.set(dizin, eklentiler.baslat(ayar,
          (yol, g) => kapaliMi(dizin) ? Promise.resolve() : cagir(ayar, 'POST', yol, { cihaz: ayar.cihaz, ...g }).catch(e => gunluk('eklenti bildirilemedi', yol, e.message)), gunluk));
      }
      if (codexYuvasi) codexKotaBildir(dizin, ayar);
      if (!claudeDisi && dizin === dizinler[0]) tasarrufOlcumTuru(dizin);
      if (!claudeDisi && Date.now() - gecmisZamani > 30 * 60 * 1000) {
        gecmisZamani = Date.now();
        const liste = izleyici.gecmisOturumlar(ayar);
        (async () => { for (let i = 0; i < liste.length; i += 50) await cagir(ayar, 'POST', '/gecmis/oturumlar', { cihaz: ayar.cihaz, oturumlar: liste.slice(i, i + 50) }); })()
          .catch(e => gunluk('geçmiş aktarılamadı', e.message));
      }
      try {
        const bosta = bostaSuresi();
        // Doğrudan aktarım dinleyicisi açıksa Tailscale adresi de bildirilir (gönderenler buradan bulur).
        const ts = dogrudanAlici.adres();
        // makine: bilgisayarın adı (sunucu yeni yuvanın makinesini bundan alır, aynı bilgisayardaki yuvalar birleşir); tur: Gemini CLI yuvası
        // Gemini, Codex yuvası Codex, OpenCode yuvası OpenCode hesabıdır.
        let r;
        try { r = await cagir(ayar, 'GET', `/cihaz?cihaz=${encodeURIComponent(ayar.cihaz)}&platform=${process.platform}&bosta=${bosta}${ts ? `&tailscale=${ts}` : ''}&makine=${encodeURIComponent(os.hostname())}&tur=${geminiYuvasi ? 'gemini' : codexYuvasi ? 'codex' : opencodeYuvasi ? 'opencode' : 'claude'}`);
        } catch (e) {
          // Sunucu kapalı (ağ hatası ya da 5xx): Mac içi görevler yine yürür; sunucu görevleri sunucu gelince sürer.
          if (!yerelGorev.etkin() || (e.http && e.http < 500)) throw e;
          if (sonHata !== 'cevrimdisi') gunluk(dizin, 'sunucuya ulaşılamıyor: Mac içi görevler yerelde sürüyor:', e.message);
          sonHata = 'cevrimdisi';
          await yerelTur(dizin, ayar);
          await uyanabilirBekle(yoklamaMs(ayarOku(dizin)));
          continue;
        }
        // Kip: "oto" Mac boştaysa dışarıda sayar; "1" hep, "0" hiç.
        const uzakta = r.uzaktaKip === '1' || (r.uzaktaKip === 'oto' && bosta >= BOSTA_ESIK_SN);
        // Acil bir kez gelince yerel kilit yazılır; sunucu sonra ne derse desin yalnız Mac'te
        // "kopru acil-kapat" kaldırır (sunucu ya da makine anahtarı ele geçse bile).
        if (r.acil && !acilMi(dizin)) { fs.writeFileSync(path.join(dizin, ACIL_KILIT), String(Date.now()), { mode: 0o600 }); gunluk(dizin, 'acil durdurma: yerel kilit yazıldı'); }
        const acil = r.acil || acilMi(dizin);
        fs.writeFileSync(path.join(dizin, 'uzakta.json'), JSON.stringify({ uzakta, acil, kip: r.uzaktaKip, bosta, zaman: Date.now() }), { mode: 0o600 });
        await yetenekBildir(dizin, ayar);
        // Önceki servisten kalan görev oturumları (acil açıksa sahiplenilen de aşağıda durdurulur).
        if (!claudeDisi) await gorevleriSahiplen(dizin, ayar).catch(e => gunluk(dizin, 'görev oturumları sahiplenilemedi', e.message));
        if (codexYuvasi) await codex.yarimKalanlar(dizin, new Istemci(ayar, dizin), gunluk);
        if (opencodeYuvasi) await opencodeArka.yarimKalanlar(dizin, new Istemci(ayar, dizin), gunluk);
        if (acil) for (const [id, c] of cocuklar) if (c.dizin === dizin) durdur(id);
        if (acil && codexYuvasi) codex.durdur(dizin);
        if (acil && opencodeYuvasi) opencodeArka.durdur(dizin);
        if (acil && geminiYuvasi) gmBaslat.durdur(dizin);
        if (acil && r.tamKilitIstek && erisimYonetilir(dizin)) await tamKilitUygula(r.tamKilitIstek).catch(e => gunluk('tam kilit uygulanamadı', e.message));
        if (acil) await erisimDenetle(true);
        for (const k of r.komutlar) await komutIsle(dizin, ayar, k, acil);
        await terminal.tur(dizin, ayar, r, { acil, gonder: (yol, g) => cagir(ayar, 'POST', yol, { cihaz: ayar.cihaz, ...g }) });
        await dosyalar.tur(dizin, ayar, r, { acil, gonder: (yol, g) => cagir(ayar, 'POST', yol, { cihaz: ayar.cihaz, ...g }) });
        if (erisimYonetilir(dizin)) await erisimBildir();
        await ajanTuru(dizin, ayar, acil);
        if (!acil) await gorevDurdur.turIptalDenetle({
          ist: new Istemci(ayar, dizin),
          cocuklar,
          codex,
          gmBaslat,
          opencodeArka,
          gaBaslat,
          gunluk: (...p) => gunluk(dizin, ...p),
          havuzKaydiIsaretle,
        });
        if (dizin === dizinler[0] && !acil) { await takilmaYerelTuru(dizin, ayar); await havuzTuru(dizin, ayar); }
        if (dizin === dizinler[0] && !acil) await gunlukOzetTuru(dizin, ayar);
        if (dizin === dizinler[0] && !acil) await maliyetBekciTuru(dizin, ayar);
        if (sonHata) { gunluk(dizin, 'bağlantı düzeldi'); sonHata = null; }
      } catch (e) {
        if (e.message !== sonHata) gunluk(dizin, 'hata:', e.message);
        sonHata = e.message;
        // Sunucuya ulaşılamasa da bu makinedeki işlerin yerel takılma denetimi sürer (dakikada bir kapısı kendi içinde).
        if (dizin === dizinler[0] && !acilMi(dizin)) await takilmaYerelTuru(dizin, ayar).catch(() => {});
      }
    }
    await uyanabilirBekle(yoklamaMs(ayarOku(dizin)));
  }
}

// Bu servisin köprü kimlikleri (haber süzgeci için; her haberde ayar okunmasın diye 30 sn saklanır).
let kimlikler = [], kimliklerZamani = 0;
function kendiKimlikleri() {
  if (Date.now() - kimliklerZamani > 30000) { kimlikler = dizinler.map(d => ayarOku(d)?.cihaz).filter(Boolean); kimliklerZamani = Date.now(); }
  return kimlikler;
}

// Canlı bağlantı: ilgili bir haber gelince (telefon işi, görev, dosya, acil, ...) yoklama hemen yapılır.
// Kopunca bekleme 3 sn'den başlayıp her denemede ikiye katlanır (en çok 5 dk, ±%25 sapma); sabit 3 sn
// sunucu kapalıyken istek seli yapıyordu (18 Eki günde 449 bin istek). Bağlantı açılınca sıfırlanır.
let canliBekleme = 3000;
const canliSonraki = () => { const ms = canliBekleme * (0.75 + Math.random() / 2); canliBekleme = Math.min(canliBekleme * 2, 300000); return ms; };
function canliBaglan() {
  const ayar = ayarOku(dizinler[0]);
  if (!ayar?.sunucu || kapaliMi(dizinler[0])) return setTimeout(canliBaglan, 10000);
  let ws, nabiz;
  try {
    ws = new WebSocket(ayar.sunucu.replace(/^http/, 'ws').replace(/\/+$/, '') + '/canli', { protocols: ['kopru', ayar.anahtar], headers: erisimBasliklari(ayar) });
  } catch { return setTimeout(canliBaglan, canliSonraki()); }
  ws.onopen = () => { canliBekleme = 3000; nabiz = setInterval(() => { try { ws.send('ping'); } catch {} }, 30000); };
  ws.onmessage = e => {
    // Her türde haber uyandırır; bu makineyi ilgilendirmeyen (başka makinenin işi, kendi yazdığının yankısı) yoklamaya
    // gitmeden atlanır (canli-suz.js). Acil (Windows'tan gelen tam kilit dahil) her zaman uyandırır.
    if (mesajIlgiliMi(e.data, kendiKimlikleri())) herkesiUyandir();
  };
  const kapanis = setInterval(() => { if (kapaliMi(dizinler[0])) try { ws.close(); } catch {} }, 5000);
  ws.onclose = () => { clearInterval(nabiz); clearInterval(kapanis); setTimeout(canliBaglan, canliSonraki()); };
  ws.onerror = () => { try { ws.close(); } catch {} };
}

let chromeSunucu = null;
for (const s of ['SIGTERM', 'SIGINT']) {
  process.on(s, () => {
    // Ayrık görev oturumları sürer; yeni servis açılışta sahiplenir (gorevleriSahiplen).
    for (const [id, c] of cocuklar) if (!c.kalici) durdur(id);
    terminal.hepsiniDurdur('kapandi');
    try { chromeSunucu?.durdur(); } catch {}
    setTimeout(() => process.exit(0), 1500);
  });
}

gunluk('servis başladı:', dizinler.join(', '));
// Kendi kurulumu paketi aynı Mac'te bizim kurulum Chrome'u tutuyorsa aracı başlatmaz (ortak/kimlik.cjs chromeAraciAcikMi).
if ((process.platform === 'darwin' || process.platform === 'win32') && !KOK_KIMLIK.chromeAraciAcikMi(ayarOku(dizinler[0]) || {})) {
  gunluk(dizinler[0], 'chrome aracı kapalı (aynı Mac\'te öbür kurulum Chrome\'u kullanıyor ya da ayarda kapalı)');
} else if (process.platform === 'darwin' || process.platform === 'win32') {
  try { chromeSunucu = chromeAraci.baslat({ kopruDizini: dizinler[0], gunluk }); }
  catch (e) { gunluk(dizinler[0], 'chrome aracı başlatılamadı:', e.message); }
}
// Premiere paketi (kopru premiere-al) tamamlandıysa bu makineye göre yollu proje kopyası üretilir.
function premiereDenetle(dizin, yol) {
  // Premiere modülü kapalıysa (ortak/moduller.cjs; sunucu_modu 'yerel' iken varsayılan kapalı) gelen paket işlenmez.
  if (!require('../ortak/moduller.cjs').modulAcik('premiere', ayarOku(dizin) || {})) return;
  try {
    const cikti = premiere.gelenDosya(yol, gelenKlasoru(ayarOku(dizin) || {}));
    if (!cikti) return;
    gunluk(dizin, 'premiere projesi hazır', cikti);
    { const ayar = ayarOku(dizin); premiere.bildir(mt(ayar, 'makine.bildirim.premiere_baslik'), mt(ayar, 'makine.bildirim.premiere_hazir', { yol: cikti })); }
  } catch (e) { gunluk(dizin, 'premiere projesi hazırlanamadı', yol, e.message); }
}

// Makine başına tek dinleyici: hangi köprü dizinine yazılacağını istekteki "kime" belirler.
// Doğrudan gelen görev ekleri, R2'den inenler gibi görev istemine eklenir (ajan.dosyaGeldi).
const dogrudanAlici = dogrudan.baslat({ dizinler, ayarOku, kapaliMi, acilMi, gunluk, alindi: (dizin, yol, kayit) => {
  ajan.dosyaGeldi(dizin, yol, kayit);
  // R2 yolunda VS Code eklentisi bildirir; doğrudan gelen dosya için Mac/Windows bildirimi burada.
  if (!kayit.gorev) macBildir(mt(ayarOku(dizin), 'makine.bildirim.dosya_geldi', { kimden: kayit.kimden }), kayit.ad);
  premiereDenetle(dizin, yol);
} });
if (erisimYonetilir(dizinler[0])) {
  // Eski ssh_yonet kurulumundan saklı satır kaldıysa authorized_keys'e geri konur: SSH hep açık.
  erisim.sshGeriVer(erisimSecenek()).then(r => r.geriKonan && macBildir(mt(ayarOku(dizinler[0]), 'makine.bildirim.ssh_geri'), mt(ayarOku(dizinler[0]), 'makine.bildirim.ssh_geri_metin', { n: r.geriKonan })))
    .catch(e => gunluk('eski SSH satırları geri konamadı', e.message)).finally(() => erisimDenetle());
  setInterval(() => erisimDenetle(), 60000);
  setInterval(baglantiYokla, BAGLANTI_MS);
}
// Mac içi görevler: bu makinenin yuvaları kaydedilir (MCP ve istemci "yerel mi" kararını buradan verir), görev dosyaları izlenir.
function yerelBaslat() {
  const adlar = () => dizinler.map(d => ayarOku(d)?.cihaz).filter(Boolean);
  yerelAyna.gunlukAyarla((...p) => gunluk(dizinler[0], ...p));
  try { yerelGorev.yuvalarYaz(adlar()); } catch (e) { gunluk('yerel yuva kaydı yazılamadı:', e.message); }
  setInterval(() => { try { yerelGorev.yuvalarYaz(adlar()); } catch {} }, 60000).unref();
  let sayac = null;
  const uyandir = () => { clearTimeout(sayac); sayac = setTimeout(() => { yerelSayac++; [...uyandiricilar].forEach(f => f()); }, 150); };
  try {
    fs.mkdirSync(path.join(yerelGorev.kok(), 'g'), { recursive: true, mode: 0o700 });
    fs.watch(path.join(yerelGorev.kok(), 'g'), { persistent: false }, (_olay, ad) => { if (/\.json$/.test(String(ad || '.json'))) uyandir(); });
  } catch (e) { gunluk('yerel görev izleme açılamadı:', e.message); }
  setInterval(() => { try { yerelGorev.temizle(); } catch {} }, 3600000).unref();
}
yerelBaslat();
for (const d of dizinler) { oturumSahibi.temizle(d); dongu(d); }
canliBaglan();
kutuphaneSenkronTuru();
kutuphaneIzle();
setInterval(() => { kutuphaneIzle(); kutuphaneSenkronTuru(); }, KUTUPHANE_SENKRON_MS);
// Claude oturumlarının çalıştırdığı MCP kopyası depodaki mcp/ ile eşit tutulur (mcp/mcp-kopya.js).
require('../mcp/mcp-kopya').mcpZamanla({ dizinler, kaynakKok: path.join(__dirname, '..', 'mcp'), gunluk });
