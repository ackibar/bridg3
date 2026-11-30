// Bridg3 başlatıcısının "son sağlam ana kod" yedeği (Mac: kur-bridg3-mac.sh → Resources/app/baslatici.js;
// Windows: kur-bridg3.ps1 → %LOCALAPPDATA%\Programs\Bridg3\baslatici.js; kaynak bozuksa bile yüklenebilsin diye depodan
// okunmaz, kurulum anında başlatıcı klasörüne kopyalanır). Bağımlılığı yalnız Node ve electron.
// Normal açılış: ana kod kaynaktan (<depo>/masaustu/ana/ana.js). Ana süreç kodu açılışta 20 sn içinde çökerse son sağlam kopyadan
// (~/.cihaz-koprusu-masaustu/saglam/<commit>/masaustu/ana/ana.js; duman testi geçince ana/saglam.js yazar, son.json gösterir)
// yeniden açılır (app.relaunch --saglam-ana). "Çökme" üç biçimde yakalanır:
//   1. ana.js yüklenirken senkron hata (sözdizimi, eksik modül)             → hemen sağlam kopyayla yeniden açılır
//   2. ilk 20 sn içinde yakalanmamış istisna (uncaughtException)            → sağlam kopyayla yeniden açılır
//   3. süreç 20 sn dolmadan öldü (yerel çökme, process.exit): açılış işareti (acilis-isareti.json) kalır; 30 dk içindeki
//      sonraki açılış ölü işareti görürse sağlam kopyayla açar. Temiz çıkışta ve 20 sn ayakta kalınca işaret silinir.
// Paketli uygulamada (paket/giris.js, paket-mac.sh) aynı başlatıcı kullanılır; kaynak uygulamanın içindeki ağaçtır ve saglamAl ile
// 20 sn ayakta kalınca kendi sağlam kopyasını alır (duman testi yok).
// Sağlam kopyayla açılmış oturumda başlatıcı bir daha yedeğe geçmez (döngü olmaz). unhandledRejection sayılmaz: iyi huylu
// söz reddi yedeğe düşürmesin; onları duman testi (duman/calistir.js) önceden yakalar. Sınama: test/baslatici.test.js (sahte electron).

const os = require('os');
const path = require('path');

const SINIR_MS = 20000;
const ISARET_OMRU_MS = 30 * 60 * 1000;
const BAYRAK = '--saglam-ana';

function varsayilanYollar({ ev = os.homedir(), platform = process.platform, kaynak, durumDizini, gunlukYolu } = {}) {
  const p = platform === 'win32' ? path.win32 : path;
  const durum = durumDizini || p.join(ev, '.cihaz-koprusu-masaustu');
  return {
    kaynak: kaynak || p.join(ev, 'cihaz-koprusu', 'masaustu'),
    durumDizini: durum,
    saglamDizini: p.join(durum, 'saglam'),
    gunlukYolu: gunlukYolu || p.join(ev, 'cihaz-koprusu-yedek', 'masaustu-calisma.log'),
  };
}

function baslat({ electron, fs = require('fs'), proc = process, osMod = os, platform = proc.platform || process.platform, ev = osMod.homedir(),
  kaynak, durumDizini, gunlukYolu, yukle = yol => require(yol), simdi = Date.now, zamanlayici = { kur: setTimeout, kaldir: clearTimeout },
  gunluk = (...a) => console.error('[Bridg3.app]', ...a), sinirMs = SINIR_MS, saglamAl = null } = {}) {
  const p = platform === 'win32' ? path.win32 : path;
  const yollar = varsayilanYollar({ ev, platform, kaynak, durumDizini, gunlukYolu });
  kaynak = yollar.kaynak;
  durumDizini = yollar.durumDizini;
  const { app } = electron;
  const isaretYolu = p.join(durumDizini, 'acilis-isareti.json');
  const saglamBayragi = proc.argv.includes(BAYRAK);
  const oku = yol => { try { return JSON.parse(fs.readFileSync(yol, 'utf8')); } catch { return null; } };
  const yasiyor = pid => { try { proc.kill(pid, 0); return true; } catch (h) { return h?.code === 'EPERM'; } };

  // Son sağlam kopya: son.json'daki dizin, saglam kökünün altında ve ana.js yerinde.
  function sonSaglam() {
    const saglamKok = p.resolve(yollar.saglamDizini);
    const son = oku(p.join(yollar.saglamDizini, 'son.json'));
    const ana = son?.dizin && p.join(son.dizin, 'masaustu', 'ana', 'ana.js');
    const cozulmus = son?.dizin && p.resolve(son.dizin);
    const onek = saglamKok + p.sep;
    const icerde = !!cozulmus && (platform === 'win32' ? cozulmus.toLowerCase().startsWith(onek.toLowerCase()) : cozulmus.startsWith(onek));
    return ana && icerde && fs.existsSync(ana) ? { commit: son.commit, dizin: son.dizin, ana, masaustu: p.join(son.dizin, 'masaustu') } : null;
  }
  const isaretiSil = () => { try { fs.unlinkSync(isaretYolu); } catch {} };

  // Önceki (sağlam olmayan) açılış 20 sn dolmadan öldü mü: işaret var, ölü süreç, 30 dk içinde.
  const onceki = oku(isaretYolu);
  const oncekiOldu = !!onceki && !onceki.saglam && simdi() - onceki.zaman < ISARET_OMRU_MS && !(onceki.pid && onceki.pid !== proc.pid && yasiyor(onceki.pid));

  let saglam = saglamBayragi || oncekiOldu ? sonSaglam() : null;
  if ((saglamBayragi || oncekiOldu) && !saglam) gunluk('son saglam kopya yok; kaynaktan aciliyor');
  if (saglam) gunluk(saglamBayragi ? 'son saglam ana kodla aciliyor (cokme sonrasi yeniden acilis)' : 'onceki acilis 20 sn icinde olmus; son saglam ana kodla aciliyor', saglam.commit);

  const ana = saglam ? saglam.ana : p.join(kaynak, 'ana', 'ana.js');
  const modul = saglam ? saglam.masaustu : kaynak;
  const baslangic = simdi();

  function saglamaGec(neden) {
    if (saglam) return false; // zaten sağlam kopyadayız
    const s = sonSaglam();
    if (!s) { gunluk('ana kod cokmesi, son saglam kopya yok:', neden); return false; }
    gunluk('ana kod cokmesi; son saglam kopyayla yeniden aciliyor:', neden, s.commit);
    isaretiSil();
    app.relaunch({ args: [...proc.argv.slice(1).filter(a => a !== BAYRAK), BAYRAK] });
    app.exit(0);
    return true;
  }

  // İlk 20 sn: yakalanmamış istisna çökme sayılır. Sonra dinleyici kalkar (Electron'un varsayılan davranışı geri gelir).
  let yakalayici = null;
  if (!saglam) {
    yakalayici = hata => {
      if (simdi() - baslangic > sinirMs) return;
      const gecti = saglamaGec(String(hata?.stack || hata).split(/\r?\n/)[0]);
      if (!gecti) gunluk('yakalanmamis istisna:', String(hata?.stack || hata));
    };
    proc.on('uncaughtException', yakalayici);
  }
  const sinirDoldu = () => { if (yakalayici) proc.removeListener('uncaughtException', yakalayici); yakalayici = null; isaretiSil(); };
  // saglamAl (yalnız paketli uygulama, paket/giris.js): duman testi olmadığından, kaynak normal açılışta 20 sn ayakta kalınca kendi
  // ağacının sağlam kopyasını alır. Sağlam kopyayla açılmış oturumda alınmaz (sağlam sürümün kendisi yeniden "sağlam" yazılmaz).
  const zaman = zamanlayici.kur(() => {
    sinirDoldu();
    if (!saglam && saglamAl) try { saglamAl(); } catch (h) { gunluk('saglam kopya alinamadi:', String(h?.message || h)); }
  }, sinirMs);
  zaman?.unref?.();
  app.on?.('before-quit', () => { zamanlayici.kaldir(zaman); sinirDoldu(); }); // temiz çıkış: işaret kalmaz

  // Ana kod yüklenir. Senkron hata → sağlam kopya; sağlamda da hata ya da kopya yoksa hata olduğu gibi yukarı çıkar.
  try {
    yukle(ana);
  } catch (h) {
    if (saglamaGec(String(h?.stack || h).split(/\r?\n/)[0])) return { mod: 'yeniden-aciliyor', neden: String(h?.message || h) };
    throw h;
  }
  // Tek kopya kilidi alındıysa (ikinci açılış app.exit(0) ile çıkar, işaret yazmaz) açılış işareti yazılır.
  if (app.hasSingleInstanceLock?.() !== false) {
    try { fs.mkdirSync(durumDizini, { recursive: true }); fs.writeFileSync(isaretYolu, JSON.stringify({ pid: proc.pid, zaman: baslangic, saglam: !!saglam, commit: saglam?.commit || null })); } catch {}
  }
  return { mod: saglam ? 'saglam' : 'normal', modul, ana, durumDizini, gunlukYolu: yollar.gunlukYolu };
}

module.exports = { baslat, varsayilanYollar, SINIR_MS, ISARET_OMRU_MS, BAYRAK };

