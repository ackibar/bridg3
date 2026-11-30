// Açılış teşhisi ve kurtarma (siyah pencere): uygulama hazır, pencere oluştu, did-finish-load, ready-to-show ve ilk çizim
// zaman damgalı satırlarla ~/.cihaz-koprusu-masaustu/acilis.log'a (ve konsola) yazılır; renderer çökmesi, takılma,
// yükleme hatası ve arayüz konsol hatası da. Kurtarma: render-process-gone / did-fail-load → bir kez otomatik yeniden
// yükleme; ready-to-show 8 sn içinde gelmezse pencere yine gösterilir; yüklendi sayılan sayfa boş kalırsa yeniden yüklenir.
// electron'a doğrudan bağlı değildir: pencere, zamanlayıcı ve dosya sistemi dışarıdan verilir (test/acilis-teshis.test.js).

const fs = require('fs');
const path = require('path');

const SINIR = 256 * 1024; // günlük bu boyu aşınca acilis.log.1'e döner (en çok iki dosya)
const SATIR_SINIR = 400;
// Konsol iletisinde sır olmasın: yaygın anahtar/belirteç biçimleri maskelenir, uzun satır kırpılır.
const SIR = [/(bearer\s+)[\w.~+/=-]{8,}/gi, /((?:token|key|secret|pass(?:word)?|pin|authorization|cookie)["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, /\b(?:sk|pk|ghp|gho|xox[bpa])-[\w-]{10,}/g];
function temizle(metin) {
  let s = String(metin ?? '').replace(/\s+/g, ' ').trim();
  for (const r of SIR) s = s.replace(r, (m, onek) => (onek ? `${onek}***` : '***'));
  return s.length > SATIR_SINIR ? `${s.slice(0, SATIR_SINIR)}…` : s;
}

// Zaman damgalı satır yazıcı. Yazamazsa (izin, disk) sessizce konsola düşer; açılışı asla bozmaz.
function gunlukYazici({ dizin, dosya = 'acilis.log', fsMod = fs, simdi = () => new Date(), konsol = console.log } = {}) {
  const yol = dizin ? path.join(dizin, dosya) : null;
  let hazir = false;
  return function yaz(olay, ayrinti) {
    const satir = `${simdi().toISOString()} ${olay}${ayrinti === undefined ? '' : ` ${temizle(ayrinti)}`}`;
    try { konsol(`[acilis] ${satir}`); } catch {}
    if (!yol) return satir;
    try {
      if (!hazir) { fsMod.mkdirSync(dizin, { recursive: true }); hazir = true; }
      try { if (fsMod.statSync(yol).size > SINIR) fsMod.renameSync(yol, `${yol}.1`); } catch {}
      fsMod.appendFileSync(yol, `${satir}\n`);
    } catch {}
    return satir;
  };
}

// Sayfada kilit ekranı ya da bir bölüm çizildi mi (arayuz/uygulama.js: .kilit-kok, .bolum-ic; açılış hatası: .acilis-hata)?
const CIZIM_SORGUSU = "!!document.querySelector('.bolum-ic, .kilit-kok, .acilis-hata')";

// pencere: BrowserWindow. yaz: gunlukYazici. goster: pencereyi gösteren işlev (--gizli ise gizli: true, o zaman gösterilmez).
// kurtar: verilirse yeniden yükleme kararı ona bırakılır (bekci.js yenile: iki başarısız yüklemeden sonra güvenli kip); yoksa tek hak.
function izle(pencere, { yaz, goster, gizli = false, kurtar = null, bekleme = 8000, ilkCizimBekleme = 5000, ikinciKontrol = 15000, saglikSuresi = 60000,
  zamanlayici = { kur: setTimeout, kaldir: clearTimeout } } = {}) {
  const wc = pencere.webContents;
  const durum = { yenilenen: 0, hazir: false, yuklendi: false };
  let hakKullanildi = false;
  const zamanlar = new Set();
  const kur = (fn, ms) => { const z = zamanlayici.kur(() => { zamanlar.delete(z); fn(); }, ms); z?.unref?.(); zamanlar.add(z); return z; };
  const hepsiniKaldir = () => { for (const z of zamanlar) zamanlayici.kaldir(z); zamanlar.clear(); };
  const yok = () => pencere.isDestroyed?.() || wc.isDestroyed?.();

  function yeniden(neden) {
    if (kurtar) return kurtar(neden) === 'yenilendi';
    if (hakKullanildi) { yaz('yeniden-yukleme-atlandi', `${neden} (hak kullanildi)`); return false; }
    if (yok()) return false;
    hakKullanildi = true; durum.yenilenen++;
    yaz('yeniden-yukleme', neden);
    try { wc.reload(); } catch (h) { yaz('yeniden-yukleme-hata', h?.message); }
    return true;
  }

  yaz('pencere-olustu');
  // 8 sn içinde ready-to-show gelmezse pencere yine gösterilir (siyah ama görünür kalmasın; kullanıcı yeniden yükleyebilsin).
  const goster8 = kur(() => {
    if (durum.hazir || yok()) return;
    yaz('ready-to-show-gecikti', `${bekleme} ms icinde gelmedi, pencere gosteriliyor`);
    if (!gizli) goster?.();
  }, bekleme);

  pencere.once('ready-to-show', () => {
    durum.hazir = true; zamanlayici.kaldir(goster8);
    yaz('ready-to-show');
    if (!gizli) goster?.();
  });
  pencere.on?.('show', () => yaz('pencere-gosterildi'));
  wc.on('did-start-loading', () => yaz('yukleme-basladi'));
  wc.on('dom-ready', () => yaz('dom-ready'));
  wc.on('did-finish-load', () => {
    durum.yuklendi = true;
    yaz('did-finish-load');
    // İlk çizim: modül yüklendi ama arayüz hiçbir şey çizmediyse (siyah sayfa) günlüğe yazılır; 15 sn sonra da boşsa bir kez yenilenir.
    const kontrol = (son) => kur(async () => {
      if (yok()) return;
      let cizildi = null;
      try { cizildi = await wc.executeJavaScript(CIZIM_SORGUSU); } catch (h) { yaz('ilk-cizim-kontrol-hata', h?.message); }
      if (cizildi) { yaz('ilk-cizim', 'arayuz cizildi'); return; }
      yaz('ilk-cizim-bos', son ? 'hala bos' : 'henuz bos');
      if (son) yeniden('arayuz cizilmedi');
      else kontrol(true);
    }, son ? ikinciKontrol - ilkCizimBekleme : ilkCizimBekleme);
    kontrol(false);
    // Sayfa saglikSuresi kadar ayakta kaldıysa kurtarma hakkı yenilenir (günler sonraki çökme de bir kez kurtarılır).
    kur(() => { hakKullanildi = false; }, saglikSuresi);
  });
  wc.on('render-process-gone', (_e, d) => {
    yaz('render-process-gone', `neden=${d?.reason} cikis=${d?.exitCode}`);
    if (d?.reason !== 'clean-exit') yeniden(`render-process-gone: ${d?.reason}`);
  });
  wc.on('did-fail-load', (_e, kod, aciklama, url, anaCerceve) => {
    if (anaCerceve === false) { yaz('did-fail-load-alt-cerceve', `${kod} ${aciklama} ${url}`); return; }
    if (kod === -3) { yaz('did-fail-load-iptal', url); return; } // ERR_ABORTED: yönlendirme / yeni gezinme, hata değil
    yaz('did-fail-load', `${kod} ${aciklama} ${url}`);
    yeniden(`did-fail-load: ${kod} ${aciklama}`);
  });
  wc.on('unresponsive', () => yaz('unresponsive'));
  wc.on('responsive', () => yaz('responsive'));
  wc.on('preload-error', (_e, onyukle, h) => yaz('preload-error', `${onyukle} ${h?.message}`));
  // Electron 44: tek parametre (details.level 'error'); eski: (e, level, message) ile level 3.
  wc.on('console-message', (e, level, message, line, kaynak) => {
    const d = e && typeof e === 'object' && 'level' in e ? e : { level, message, lineNumber: line, sourceId: kaynak };
    if (d.level !== 'error' && d.level !== 3) return;
    yaz('konsol-hatasi', `${d.message} (${path.basename(String(d.sourceId || ''))}:${d.lineNumber ?? '?'})`);
  });
  pencere.once('closed', hepsiniKaldir);
  return { durum, yeniden };
}

// Uygulama düzeyi: GPU / yardımcı süreç çöküşü de günlüğe.
function uygulamayiIzle(app, yaz) {
  app.on('child-process-gone', (_e, d) => yaz('child-process-gone', `tur=${d?.type} neden=${d?.reason} cikis=${d?.exitCode}`));
}

module.exports = { gunlukYazici, izle, uygulamayiIzle, temizle, CIZIM_SORGUSU };
