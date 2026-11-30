// Bridg3 oturum devri (masaustu/ana/oturum-devir.js). Devir AYNI SOHBET SAYFASINDA sürer: mevcut oturumdan kısa devir notu istenir
// (~/.cihaz-koprusu/devir/<oturum-kimliği>.md), not yazılınca arka planda yeni oturum açılır ama Bridg3 aynı sohbet kaydını kullanır
// (ana.js sohbetDevret; eski mesajlar yerinde, araya ayırıcı, altından yeni bölüm). İki yol:
//   - otomatik: VARSAYILAN KAPALI (kullanıcı kararı 24 Eki: kendiliğinden açılan oturumlar listeyi çöplüğe çeviriyordu). Ayardan
//     (oturumDevirAcik: true) açılırsa yalnız Claude oturumunda bağlam token eşiği VE en az N sıkıştırma birlikte aşılınca, oturum
//     boştayken (tara, 60 sn'de bir; ucuz ölçüm, model çağrısı yok). Mesaj sayısı ve süre eşiği yok; eski ayardaki
//     oturumDevirEsikMesaj / oturumDevirEsikDakika yok sayılır. CLI oturumları (bağlam ölçüsü yok) otomatik devredilmez;
//   - elle: sohbet üst çubuğundaki Devret düğmesi ya da kilitli seçicideki "Devirle yeni oturum aç" (iste; hedef sağlayıcı seçilebilir).
// İş ortasında devir yok: oturum çalışırken ne istem gider ne devir yapılır. Her oturum için en çok bir not istemi; zaman aşımında vazgeçilir.
// Bridg3 dışı oturumlara dokunulmaz.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { t } = require('./dil');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../../ortak/kimlik.cjs');

const VARSAYILAN_ESIK_TOKEN = 150000;
const VARSAYILAN_ESIK_SIKISTIRMA = 3;
const TARAMA_ARALIK_MS = 60000; // eşikler dakika ölçeğinde; sık uyanmaya gerek yok
const NOT_AZAMI_MS = 15 * 60 * 1000; // istemden bu yana not yazılmadıysa vazgeç
const NOT_BOSTA_MS = 2 * 60 * 1000; // oturum boşta ama not yok: istem işlenmedi/yazılmadı
const SECIM_ALANLARI = ['hedef', 'hesap', 'saglayici', 'model', 'efor'];
const SAGLAYICILAR = ['codex', 'opencode', 'gemini'];

const gosterimYolu = yol => (yol.startsWith(os.homedir()) ? '~' + yol.slice(os.homedir().length) : yol);
const varsayilanDevirDizini = () => path.join(KIMLIK.veriKoku(), 'devir');

// Otomatik devir KAPALI (kullanıcı kararı 25 Eki: token tasarrufu sistemi baştan yazılacak). Ayarda oturumDevirAcik: true olsa da
// tetiklenmez; kod yeniden yazımda bakılsın diye duruyor. Elle devir (kota geçişi kartı, iste) etkilenmez.
const OTOMATIK_DEVIR_KAPALI = true;
// Otomatik devir yalnız kilit kalkmışsa ve ayarda açıkça açıldıysa (oturumDevirAcik === true; eksik ya da false: kapalı).
const otomatikAcikMi = (ayarlar = {}, kilit = OTOMATIK_DEVIR_KAPALI) => !kilit && ayarlar?.oturumDevirAcik === true;

// Eşik: bağlam token eşiği VE sıkıştırma eşiği birlikte. Mesaj/süre alanları (eski ayar ya da çağrı) yok sayılır.
function esikAstiMi({ olcu, ayarlar = {} } = {}) {
  const tokenEsik = Number.isFinite(ayarlar.oturumDevirEsikToken) ? ayarlar.oturumDevirEsikToken : VARSAYILAN_ESIK_TOKEN;
  const sikistirmaEsik = Number.isFinite(ayarlar.oturumDevirEsikSikistirma) ? ayarlar.oturumDevirEsikSikistirma : VARSAYILAN_ESIK_SIKISTIRMA;
  if (olcu && Number(olcu.token) >= tokenEsik && Number(olcu.sikistirma) >= sikistirmaEsik) {
    return { asti: true, neden: 'token+sikistirma', deger: { token: olcu.token, sikistirma: olcu.sikistirma } };
  }
  return { asti: false };
}

// Arayüzden gelen hedef seçimini temizler: yalnız bilinen alanlar, kısa düz değerler.
function secimTemizle(secim, { tekHesap = require('../../ortak/kimlik.cjs').kendiPaketi() } = {}) {
  const c = {};
  if (!secim || typeof secim !== 'object') return c;
  for (const k of SECIM_ALANLARI) {
    const v = secim[k];
    if (v === undefined || v === null) continue;
    // Kural A: kendi kipinde tek hesap; 1'den büyük hesap numarası kabul edilmez.
    if (k === 'hesap') { const n = Number(v); if (Number.isInteger(n) && n > 0 && n < (tekHesap ? 2 : 100)) c.hesap = n; }
    else if (k === 'saglayici') { if (SAGLAYICILAR.includes(v)) c.saglayici = v; }
    else if (typeof v === 'string' && /^[\w.:/@-]{1,80}$/.test(v)) c[k] = v;
  }
  return c;
}

// devret({ anahtar, kimlik, notMetni, notYolu, secim }) → true: devir yapıldı (aynı sohbette yeni bölüm). Verilmezse devir yapılmaz.
function oturumDevriKur({
  sohbetler,
  oturumKoku = () => null,
  oturumlarMod = require('./oturumlar'),
  cliKayitMod = null, // geriye uyum: CLI mesaj sayısı eşiği kaldırıldı, kullanılmıyor
  devirDizini = varsayilanDevirDizini(),
  ayar = () => ({}),
  gonder = () => {},
  devret = () => false,
  iptalBildir = () => {}, // ({ anahtar, kimlik, neden }) → arayüz devir beklemesini bırakır
  bildir = () => {},
  saat = Date.now,
  aralik = TARAMA_ARALIK_MS,
  zamanlayici = setInterval,
  temizle = clearInterval,
  gunluk = () => {},
  otomatikKilit = OTOMATIK_DEVIR_KAPALI, // testler için; üretim hep kapalı
} = {}) {
  const istenenler = new Map(); // kimlik -> { anahtar, yol, secim, otomatik, zaman, gercek }
  const devredilenler = new Map(); // kimlik -> { zaman }
  const basarisizlar = new Set(); // vazgeçilen oturumlar: otomatik yol tekrar denemez (elle Devret yine çalışır)
  let zamanlayiciId = null;
  let kapali = false;

  const dizinHazirla = () => {
    try { fs.mkdirSync(devirDizini, { recursive: true, mode: 0o700 }); } catch {}
  };
  const sohbetHaritasi = () => (typeof sohbetler === 'function' ? sohbetler() : sohbetler);

  // Not istemi gider ve bekleme kaydı açılır. Hata: gönderim başarısızsa false.
  function istemGonder(anahtar, s, secim, otomatik, simdi) {
    const kimlik = s.o.kimlik;
    const hedefYol = path.join(devirDizini, `${kimlik}.md`);
    const istem = t('masaustu.oturum_devir.istem', {
      yol: gosterimYolu(hedefYol), oturum: kimlik, cwd: s.o.cwd || '', tarih: new Date().toISOString().slice(0, 10),
    });
    dizinHazirla();
    try { gonder(anahtar, istem); } catch (e) { gunluk('istem-gonder-hata', e.message); return false; }
    istenenler.set(kimlik, { anahtar, yol: hedefYol, secim, otomatik, zaman: simdi, gercek: Date.now() });
    return true;
  }

  function vazgec(kimlik, bilgi, neden) {
    istenenler.delete(kimlik);
    basarisizlar.add(kimlik);
    try { iptalBildir({ anahtar: bilgi.anahtar, kimlik, neden }); } catch {}
    gunluk('devir-vazgecildi', `${kimlik}: ${neden}`);
  }

  // 1. İstenen notlar: yazıldıysa devir yapılır; çalışma sürerken (mesgul) hiçbir şey yapılmaz.
  function istenenleriDenetle(acik, simdi) {
    for (const [kimlik, bilgi] of [...istenenler.entries()]) {
      const s = acik.get(bilgi.anahtar);
      if (!s?.o) { vazgec(kimlik, bilgi, 'kapandi'); continue; }
      const gecen = simdi - bilgi.zaman;
      if (s.o.mesgul) { if (gecen > NOT_AZAMI_MS) vazgec(kimlik, bilgi, 'zaman-asimi'); continue; }

      let boyut = 0, yeni = false;
      try { const st = fs.statSync(bilgi.yol); boyut = st.size; yeni = st.mtimeMs >= bilgi.gercek - 1000; } catch {}
      let notMetni = '';
      if (boyut > 0 && yeni) { try { notMetni = fs.readFileSync(bilgi.yol, 'utf8').trim(); } catch {} }

      if (!notMetni) { if (gecen > NOT_BOSTA_MS) vazgec(kimlik, bilgi, 'not-yok'); continue; }

      let tamam = false;
      try { tamam = !!devret({ anahtar: bilgi.anahtar, kimlik, notMetni, notYolu: bilgi.yol, secim: bilgi.secim }); } catch (e) { gunluk('devir-hata', e.message); }
      if (!tamam) { vazgec(kimlik, bilgi, 'devir-yapilamadi'); continue; }
      if (bilgi.otomatik) bildir(t('masaustu.oturum_devir.bildirim'));
      devredilenler.set(kimlik, { zaman: simdi });
      istenenler.delete(kimlik);
    }
  }

  // 2. Açık Bridg3 oturumlarında eşik aşımı (otomatik devir): yalnız boştaki oturumda, oturum başına bir istem.
  function esikleriTara(acik, a, simdi) {
    for (const [anahtar, s] of acik.entries()) {
      if (!s || !s.o) continue;
      const kimlik = s.o.kimlik;
      if (!kimlik) continue; // henüz kimliği oluşmamış yeni oturum
      if (devredilenler.has(kimlik) || istenenler.has(kimlik) || basarisizlar.has(kimlik)) continue;
      if (s.o.mesgul) continue; // KESİN KURAL: iş ortasında devir yok

      if (s.saglayici) continue; // CLI oturumu: bağlam ölçüsü yok, otomatik devir yok (elle Devret çalışır)
      // Claude oturumu: döküm dosyasını bul ve bağlamı ölç
      const dosya = oturumlarMod.bul(kimlik, oturumKoku(s.hesap));
      if (!dosya) continue;
      const olcu = oturumlarMod.baglamOlc(dosya);
      if (!olcu) continue;
      const kontrol = esikAstiMi({ olcu, ayarlar: a });
      if (kontrol.asti) istemGonder(anahtar, s, {}, true, simdi);
    }
  }

  function tara() {
    if (kapali) return;
    const acik = sohbetHaritasi();
    if (!acik || typeof acik.entries !== 'function') return;
    const simdi = saat();
    istenenleriDenetle(acik, simdi); // elle istenen devirler ayar kapalıyken de tamamlanır
    const a = ayar() || {};
    if (!otomatikAcikMi(a, otomatikKilit)) return;
    esikleriTara(acik, a, simdi);
  }

  // Elle devir (Devret düğmesi / kilitli seçicideki düğme). secim: yeni oturumun hedefi (boşsa aynı hesap, aynı sağlayıcı).
  // Döner: { ok: true } ya da { hata: 'yok' | 'mesgul' | 'suruyor' }.
  function iste(anahtar, secim = {}) {
    const acik = sohbetHaritasi();
    const s = acik?.get?.(anahtar);
    if (!s?.o?.kimlik) return { hata: 'yok' };
    if (s.o.mesgul) return { hata: 'mesgul' };
    if (istenenler.has(s.o.kimlik)) return { hata: 'suruyor' };
    basarisizlar.delete(s.o.kimlik);
    return istemGonder(anahtar, s, secimTemizle(secim), false, saat()) ? { ok: true } : { hata: 'yok' };
  }

  return {
    tara,
    iste,
    // Yalnız bekleyen notları denetler (tur bitince çağrılır; bekleyen yoksa neredeyse bedava).
    notlariDenetle() {
      if (kapali || !istenenler.size) return;
      const acik = sohbetHaritasi();
      if (acik && typeof acik.entries === 'function') istenenleriDenetle(acik, saat());
    },
    istenenler: () => new Map(istenenler),
    devredilenler: () => new Map(devredilenler),
    baslat() {
      tara();
      zamanlayiciId = zamanlayici(tara, aralik);
      zamanlayiciId?.unref?.();
    },
    durdur() {
      kapali = true;
      if (zamanlayiciId) temizle(zamanlayiciId);
      zamanlayiciId = null;
    },
  };
}

module.exports = {
  OTOMATIK_DEVIR_KAPALI,
  oturumDevriKur,
  esikAstiMi,
  otomatikAcikMi,
  secimTemizle,
  gosterimYolu,
  varsayilanDevirDizini,
  VARSAYILAN_ESIK_TOKEN,
  VARSAYILAN_ESIK_SIKISTIRMA,
  TARAMA_ARALIK_MS,
};
