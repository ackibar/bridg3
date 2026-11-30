#!/usr/bin/env node
// Köprü komut aracı (Mac): hook ve servis kurulumu, telefon eşleştirme ve yönetimi.
//   kopru kur            hook'ları Claude ayarlarına, servisi launchd'ye kurar
//   kopru kaldir         ikisini de kaldırır
//   kopru eslestir       telefon için 10 dakikalık eşleştirme kodu üretir
//   kopru telefonlar     eşleşmiş telefonları listeler
//   kopru iptal <id>     telefonun anahtarını iptal eder
//   kopru acil-kapat     telefondan açılan acil durdurmayı kaldırır (tam kilit açıksa kilit-ac gerekir)
//   kopru kilit-ac       tam kilidi açar: SSH anahtarlarını kilit yedeğinden bayt bayt geri koyar, acili
//                        kaldırır. Yalnız Mac'in başında, yerel terminalde (SSH oturumundan çalışmaz)
//   kopru tam-kilit [--kuru]   (Windows) Windows Hello ve onaydan sonra tam kilit ister: SSH dahil her şey
//                        kapanır, Mac bütün SSH anahtarlarını kilitler (geri açma: Mac'te kopru kilit-ac)
//   kopru kayit [n]      son işlemleri gösterir
//   kopru bildirim-kayit [n]  son bildirim kararlarını gösterir (varsayılan 30)
//   kopru durum          servis ve sunucu durumunu gösterir
//   kopru kota [--json]  işçi hesaplarının (Claude Mac/Mac-2, Codex, Gemini) kota yüzdelerini ve sıfırlanmalarını gösterir
//   kopru baglam [--hepsi]  son 24 saatin Claude oturum bağlamı ve önbellek süresini gösterir
//   kopru baglam gunluk     günlük token ölçümünü ~/.cihaz-koprusu/tasarruf-olcum.jsonl'a yazar (eksik günler), son 7 günü gösterir
//   kopru vites [--json] kota ölçümlerine göre işçi hesaplarının hız kararını gösterir
//   kopru ozet [--gonder] telefona giden günlük özeti yazdırır; --gonder ile telefona da yollar (ayar: gunluk_ozet=false kapatır,
//                        gunluk_ozet_saat "SS:DD", varsayılan 21:00; servis her gün kendiliğinden yollar)
//   kopru dil [tr|en]    bu makinenin bildirim ve komut çıktısı dilini gösterir/ayarlar (varsayılan tr)
//   kopru anahtar-ayir   her hesaba kendi makine anahtarını verir (ortak anahtardan geçiş)
//   kopru ortak-kapat    eski ortak anahtarı sunucuda kalıcı olarak geçersiz kılar
//   kopru telefon-guven  telefonun imza anahtarını güvenlik koduyla onaylar (uçtan uca imza)
//   kopru telefon-guvenme <id>  telefonu güvenilenlerden çıkarır
//   kopru klasorler      telefondan çalışılabilen klasörleri gösterir
//   kopru klasor-ekle <yol> / klasor-cikar <yol>   listeyi düzenler (liste boşsa ev dizininin tamamı)
//   kopru erisim [kaldir] Cloudflare Access servis token'ını girer (sorarak) ya da kaldırır
//   kopru erisim kur|birak|durum|kapat [--kuru]   uzak erişim (RustDesk; Mac ev sahibi): kur RustDesk'i
//                        Giriş Öğeleri'nden çıkarır; SSH hep açıktır, köprü kapatmaz. birak eski
//                        ssh_yonet kurulumundan kalan saklı satırları authorized_keys'e geri koyar
//   kopru erisim-iste --hedef Mac --ne ekran|dosya [--kuru]   telefondan onay isteyip bağlanır (Windows;
//                        dosya onay istemez, Gezgin'i açar)
//   kopru kisayollar [--hedef Mac] [--kuru]   masaüstüne erişim kısayollarını, "Mac'i onar" ve "Tam kilit"i koyar (Windows)
//   kopru guvenli-yeniden-baslat [--zorla]   servisi yeniden başlatır; çalışan görev oturumu varsa sayısını
//                        söyler ve --zorla verilmedikçe beklemeyi önerir (oturumlar ayrıktır, yeni servis sahiplenir)
//   kopru kapat / ac     köprüyü tamamen kapatır (servis durur, hook'lar hiçbir şey göndermez) / açar
//   kopru sinir [n]      telefon başına saatlik iş sınırını gösterir/ayarlar (varsayılan 150; aşılırsa yalnız o iş
//                        reddedilir, hiçbir kilit tetiklenmez). Oturum mesajları sayılmaz. Terminal komutları da
//                        sayılmaz: kendi sınırı ayar.terminal_saatlik_sinir (200)
//   kopru terminal-telefon [acik|kapali]   telefondan bu makinede kabuk komutu çalıştırmayı açar/kapatır (varsayılan kapalı;
//                        her komut güvenilen telefonun imzasıyla gelir, <köprü dizini>/terminal.log'a yazılır)
//   kopru premiere-al <proje.prproj> --kime <cihaz> [--kuru]   Premiere projesini medyasıyla gönderir
//                        (--kuru: yalnız rapor); alıcıda "<Proje> (bu makine).prproj" hazırlanır
//   kopru premiere-al [proje.prproj] [--hedef <klasör>] [--proxy|--yalniz-proxy] [--kuru]   (--kime yok) projeyi medyasıyla bu makinede toplar
//                        (Project Manager "Collect files" karşılığı; proje verilmezse Premiere'de açık proje, yalnız kullanılan medya;
//                        varsayılan ~/Kopru-Gelen/premiere-al/<proje>-<tarih>/; özet: dosya, boyut, eksik medya; 100 MB üstü köprüyle gitmez)
//   kopru render <dosya|proje> [--hedef otomatik|<cihaz>] [--istek "<metin>"] [--kuru]   render görevi: .prproj
//                        medyasıyla gider ve AME olan işçide, diğer dosyalar ffmpeg olan işçide işlenir; çıktı geri gelir
//   kopru render-dagit <proje.prproj> --sekans <ad> [--hedefler otomatik|Mac,PC1] [--son h264|h265] [--kuru]   sekansı makinelerin
//                        hızına göre bölüp her makinede AME ile ProRes render eder, Mac'te ffmpeg ile birleştirir (--devam <id>)
//   kopru render-parca <is.json> --proje <yol>   (işçide) parçayı Köprü Render paneline verir, AME bitene kadar bekler
//   kopru proxy <proje.prproj> [--hedef otomatik|<cihaz>] [--esik <MB>] [--kuru]   ağır medyanın proxy'lerini boştaki işçide üretir
//   kopru yaziya <ses> [--hedef otomatik|<cihaz>] [--dil tr] [--kuru]   whisper olan işçide yazıya döker (.srt + .txt geri gelir)
//   kopru kutuphane ekle <yol> [--kategori K] [--ad A]   dosyayı kütüphane eşlemesine ekler ve hemen yükler
//   kopru kutuphane senkron [--kuru] [--liste]   ev dizinini tarar, yeni .md dosyalarını ekler, değişenleri eşitler
//                        (--kuru: yalnız ne yapılacağını yazar; --liste: eklenecekleri tek tek gösterir)
//   kopru kutuphane durum   kaynak sayısı, kategoriler, son senkron/tarama, kayıp ve gizli diye atlanan dosyalar
//   kopru kutuphane haric [<yol|ad>] [--kaldir]   bu dosya/klasör (ya da her düzeyde bu adlı klasör) taranmaz;
//                        girdisiz: varsayılanlarla birlikte listeyi gösterir
//   kopru rutin liste    rutinleri (zamanı gelince kendiliğinden görev olan işler) gösterir
//   kopru rutin ekle --ad A --metin M --zaman gunluk|haftaici|haftalik|aylik|saatlik --saat SS:DD [--gun N]
//                        [--dilim Europe/Istanbul] [--kime otomatik|<cihaz>] [--model M] [--efor E] [--kutuphane id,id]
//                        [--bildirme] [--onay] [--kapali] [--id <id>: var olanı günceller]   ekip anahtarıyla imzalanır
//   kopru rutin sil <id> / kopru rutin calistir <id>   rutini siler / şimdi bir kez çalıştırır
//   kopru havuz rapor <id öneki|dal> [--tam]   görev raporunun 5-8 satırlık özetini ve tam rapor dosyasını
//                        gösterir; --tam raporun tamamını yazdırır
//   kopru havuz ekle ... --dal <ad> [--depo <yol>]   göreve otomatik worktree, dal ve çalışma kuralı ekler
//   kopru havuz birlestir <dal> [--depo <yol>] [--kuru]   temiz çalışma ağacını birleştirir ve doğrular
//   kopru havuz temizle [--depo <yol>] [--kuru]   canlı dala birleşmiş, temiz ve görevsiz worktree'leri kaldırır
//   kopru flow --prompt "<istem>" [--adet 1-8] [--model veo31-fast|veo31] [--gorsel <yol> ...] [--konu <ad>] [--kuru] [--evet]
//                        Google Flow isteği: görev Mac yöneticisine gider (görseller ek), üretimi Mac'teki Claude yapar. Göndermeden önce
//                        kredi tahmini gösterilir ve onay istenir (--evet: sormaz); --kuru görev metnini yazdırır, göndermez
//   kopru win-paket [--hedef <klasör>] [--kuru]   Windows güncelleme paketi (~/Kopru-Gelen/win-paket/<commit>.zip + uygula.ps1) üretir
//   kopru yonetici kim    yönetici hesabını gösterir (~/Kopru-Gelen/devir/yonetici.json; yoksa "Mac (Hesap 1)")
//   kopru yonetici devret --kime <Mac|Mac-2|Mac-GM|Mac-CX> --not-dosya <yol> [--kuru]   devir paketini (kurallar + not +
//                        havuz özeti + havuz-duzelt'e birleşmemiş dallar) oluşturur, hedef hesaba "Yönetici devri" görevi
//                        olarak yollar ve yonetici.json'u günceller; --kuru yalnız paketi yazar
//   kopru chrome-mcp kur [--deneme]   ortak Chrome MCP sunucusunu (bridg3-chrome) tüm istemcilere (Claude 1/2, Codex,
//                        Gemini, OpenCode) ekler; varsa dokunmaz, değiştirdiği dosyanın .yedek-<tarih> kopyasını alır
//   kopru isci-ekle <codex|gemini|opencode|claude-api|gemini-api>   bu bilgisayara işçi yuvası ekler: davet ve katılma
//                        içte (anahtar yazılmaz), yuva ayarı, Bridg3 MCP kaydı, roller.json bağlantısı ve servis kaydı
//   kopru isci-kaldir <codex|gemini|opencode|claude-api|gemini-api>   işçi yuvasını kaldırır (ayar kenara alınır)

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { erisimBasliklari, Istemci, ATLANAN, gelenKlasoru } = require('../mcp/istemci');
const { mt, makineDili } = require('./dil');

const EV = os.homedir();
const KANCA = path.join(__dirname, 'kanca.js');
const RAPOR_KANCA = path.join(__dirname, 'rapor-kanca.js');
const SERVIS = path.join(__dirname, 'servis.js');
// launchd etiketleri ortak/kimlik.cjs'ten (bizim: kendi etiketlerimiz, kendi kurulumu paketi: app.bridg3.*; iki uygulama çakışmasın).
// Köprü klasörleri, gelen klasörü ve MCP adı da buradan (KIMLIK.veriKoku/kopruDizini/gelenKlasoru/mcpAdi; bizim kurulumda bugünküyle aynı).
const KIMLIK = require('../ortak/kimlik.cjs');
const PAKET_KIMLIGI = KIMLIK.paketKimligi();
const ETIKET = PAKET_KIMLIGI.servisEtiketi;
const PLIST = path.join(EV, 'Library/LaunchAgents', `${ETIKET}.plist`);
// Köprü sunucusu Mac'te (mac-sunucu/sunucu.mjs); telefon Tailscale üzerinden gelir.
const SUNUCU_ETIKET = PAKET_KIMLIGI.sunucuEtiketi;
const SUNUCU_PLIST = path.join(EV, 'Library/LaunchAgents', `${SUNUCU_ETIKET}.plist`);
const SUNUCU_BETIK = path.join(__dirname, '..', 'mac-sunucu', 'sunucu.mjs');
const SUNUCU_DIZIN = KIMLIK.sunucuDizini(EV);
// Yerel sunucu yalnız köprü ona bağlıysa kurulur (bugün köprü Cloudflare'de; Mac sunucusu yedek).
const yerelSunucu = () => fs.existsSync(path.join(SUNUCU_DIZIN, 'ayar.json'))
  && /^http:\/\/127\.0\.0\.1[:/]/.test(okuJson(path.join(KIMLIK.veriKoku(EV), 'ayar.json'), {}).sunucu || '');
// Köprü kimliği ↔ Claude yapılandırma dizini ve diğer işçi yuvaları: yerel/esler.js (Kural A: kendi kipinde tek hesap;
// ikinci Claude ve ikinci OpenCode yuvası yalnız bizim kipinde). profil: hesabın numarası.
const WIN = process.platform === 'win32';
const ESLER = require('./esler').eslerKur({ ev: EV });

const okuJson = (f, v) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return v; } };
const ayarli = () => ESLER.filter(e => okuJson(path.join(e.kopru, 'ayar.json'), null)?.anahtar);
// Komut çıktısı makinenin dilinde (ana köprü dizinindeki ayar.json "dil"; kopru dil en|tr).
const anaAyar = () => okuJson(path.join((ayarli()[0] || ESLER[0]).kopru, 'ayar.json'), {});
const km = (anahtar, d) => mt(anaAyar(), anahtar, d);
const saatYaz = z => new Date(z).toLocaleTimeString(makineDili(anaAyar()) === 'en' ? 'en-US' : 'tr-TR');
const tarihYaz = z => new Date(z).toLocaleString(makineDili(anaAyar()) === 'en' ? 'en-US' : 'tr-TR');
const ana = () => {
  const e = ayarli()[0];
  if (!e) throw new Error(km('makine.cli.kurulmamis'));
  return okuJson(path.join(e.kopru, 'ayar.json'));
};

async function cagir(ayar, yontem, yol, govde, zamanAsimiMs) {
  const y = await fetch(ayar.sunucu.replace(/\/+$/, '') + yol, {
    method: yontem,
    headers: { authorization: `Bearer ${ayar.anahtar}`, ...erisimBasliklari(ayar), ...(govde ? { 'content-type': 'application/json' } : {}) },
    body: govde ? JSON.stringify(govde) : undefined,
    ...(zamanAsimiMs ? { signal: AbortSignal.timeout(zamanAsimiMs) } : {}),
  });
  const veri = await y.json().catch(() => ({}));
  if (!y.ok) throw new Error(veri.hata || `HTTP ${y.status}`);
  return veri;
}

// Bridg3 Android uygulaması için eşleştirme QR'ı: Worker adresi, kapı anahtarı ve tek kullanımlık kod.
// Kapı anahtarı içerdiği için terminale basılmaz; resim olarak açılır ve 15 dakika sonra silinir.
function bridg3Qr(ayar, kod, bitis) {
  const veri = 'bridg3:' + Buffer.from(JSON.stringify({ s: ayar.sunucu.replace(/\/+$/, ''), i: ayar.cf_erisim.id, g: ayar.cf_erisim.gizli, c: kod })).toString('base64url');
  const dosya = path.join(os.tmpdir(), `bridg3-eslestir-${process.pid}.png`);
  const saat = new Date(bitis).toLocaleTimeString('tr-TR');
  if (process.platform !== 'darwin') throw new Error('QR şimdilik yalnız Mac\'te üretiliyor: Mac\'te "kopru eslestir" çalıştır');
  // CoreImage QR üreteci (JXA): dış bağımlılık yok. Veri ortam değişkeniyle gider, komut satırında görünmez.
  const jxa = `ObjC.import('CoreImage'); ObjC.import('AppKit');
const veri = $.NSString.alloc.initWithUTF8String($.NSProcessInfo.processInfo.environment.objectForKey('KOPRU_QR').UTF8String).dataUsingEncoding($.NSUTF8StringEncoding);
const f = $.CIFilter.filterWithName('CIQRCodeGenerator'); f.setValueForKey(veri, 'inputMessage'); f.setValueForKey($('M'), 'inputCorrectionLevel');
const img = f.outputImage.imageByApplyingTransform($.CGAffineTransformMakeScale(14, 14));
const rep = $.NSBitmapImageRep.alloc.initWithCIImage(img);
rep.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({})).writeToFileAtomically($(process_dosya), true);`.replace('process_dosya', JSON.stringify(dosya));
  execFileSync('osascript', ['-l', 'JavaScript', '-e', jxa], { env: { ...process.env, KOPRU_QR: veri }, stdio: ['ignore', 'ignore', 'inherit'] });
  fs.chmodSync(dosya, 0o600);
  execFileSync('open', [dosya]);
  spawn('/bin/sh', ['-c', `sleep 900; rm -f "${dosya}"`], { detached: true, stdio: 'ignore' }).unref();
  console.log(`\nQR açıldı. Telefonda Bridg3 → "QR kodu tara". ${saat} saatine kadar geçerli, tek kullanımlık.\n`);
}

// Claude Code hook'ları Windows'ta da Git Bash'te çalışır: aynı yazım, yollar "/" ile.
const kabukYolu = y => WIN ? y.replace(/\\/g, '/') : y;

function hookTanimi(kopruDizini) {
  const komut = `KOPRU_DIZIN="${kabukYolu(kopruDizini)}" "${kabukYolu(process.execPath)}" "${kabukYolu(KANCA)}"`;
  const esz = { type: 'command', command: komut, async: true, timeout: 15 };
  const bekleyen = { type: 'command', command: komut, timeout: 1860 };
  // Ara teslim (senkron): async kanca telefonda bekleyen mesaj gördüyse ara-bekleyen/ klasörüne işaret
  // bırakır. Klasör yoksa yalnız kabuk denetimi çalışır, node başlamaz; varsa mesaj bu adımda
  // additionalContext ile verilir. Süre ekli mesajın indirilmesine yeter.
  const ara = { type: 'command', timeout: 120,
    command: `if [ -d "${kabukYolu(path.join(kopruDizini, 'ara-bekleyen'))}" ]; then ${komut.replace(/^(KOPRU_DIZIN="[^"]*") /, '$1 exec ')} --ara; fi` };
  return {
    SessionStart: esz, UserPromptSubmit: esz, PostToolUse: [esz, ara], Notification: esz, StopFailure: esz,
    SessionEnd: { type: 'command', command: komut, timeout: 5 },
    // Stop: telefon yanıtını ve gönderilen görevlerin raporunu bekleyen iki kanca birlikte çalışır.
    PermissionRequest: bekleyen, Stop: [bekleyen, { ...bekleyen, command: komut.replace(kabukYolu(KANCA), kabukYolu(RAPOR_KANCA)) }],
  };
}

const bizimMi = grup => (grup.hooks || []).some(h => [KANCA, RAPOR_KANCA].some(k => String(h.command || '').includes(kabukYolu(k))));

function hooklariYaz(claudeDizini, tanim) {
  const dosya = path.join(claudeDizini, 'settings.json');
  const ayar = okuJson(dosya, {});
  if (fs.existsSync(dosya)) fs.copyFileSync(dosya, dosya + '.kopru-yedek');
  ayar.hooks = ayar.hooks || {};
  for (const olay of Object.keys(ayar.hooks)) {
    ayar.hooks[olay] = ayar.hooks[olay].filter(g => !bizimMi(g));
    if (!ayar.hooks[olay].length) delete ayar.hooks[olay];
  }
  for (const [olay, h] of Object.entries(tanim || {})) (ayar.hooks[olay] = ayar.hooks[olay] || []).push({ hooks: [].concat(h) });
  if (!Object.keys(ayar.hooks).length) delete ayar.hooks;
  fs.mkdirSync(claudeDizini, { recursive: true });
  fs.writeFileSync(dosya, JSON.stringify(ayar, null, 2) + '\n');
  return dosya;
}

const uid = () => process.getuid();
const launchctl = (...a) => { try { execFileSync('launchctl', a, { stdio: 'ignore' }); return true; } catch { return false; } };

function servisKur(dizinler) {
  if (WIN) return windowsServisKur(dizinler);
  launchdKur(ETIKET, PLIST, [process.execPath, SERVIS, ...dizinler], path.join(dizinler[0], 'servis.err'));
  if (yerelSunucu()) launchdKur(SUNUCU_ETIKET, SUNUCU_PLIST, [process.execPath, SUNUCU_BETIK], path.join(SUNUCU_DIZIN, 'sunucu.log'));
}

// AbandonProcessGroup: servis durunca (launchctl kickstart -k, güncelleme) launchd süreç grubunda kalanları
// öldürmez. Görev oturumları zaten ayrık başlar (setsid, yerel/gorev-oturum.js); bu ikinci güvencedir.
function launchdKur(etiket, plistYolu, arglar, gunluk) {
  const yol = ['/usr/local/bin', '/opt/homebrew/bin', path.join(EV, '.local/bin'), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');
  const xml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${etiket}</string>
  <key>ProgramArguments</key><array>
    ${arglar.map(a => `<string>${xml(a)}</string>`).join('\n    ')}
  </array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>${yol}</string></dict>
  <key>WorkingDirectory</key><string>${xml(EV)}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>AbandonProcessGroup</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>${xml(gunluk)}</string>
  <key>StandardErrorPath</key><string>${xml(gunluk)}</string>
</dict></plist>
`;
  fs.mkdirSync(path.dirname(PLIST), { recursive: true });
  fs.writeFileSync(plistYolu, plist);
  launchctl('bootout', `gui/${uid()}/${etiket}`);
  // bootout eş zamansız biter; eski süreç kapanana kadar bootstrap başarısız olabilir.
  for (let i = 0; i < 10; i++) {
    if (launchctl('bootstrap', `gui/${uid()}`, plistYolu)) return;
    execFileSync('sleep', ['1']);
  }
  throw new Error('launchctl bootstrap başarısız');
}

// Windows: servis oturum açılınca Başlangıç klasöründen, penceresiz (wscript) başlar; kapanırsa 5 sn sonra
// yeniden açılır. (Görev Zamanlayıcı'ya görev yazmayı Windows güvenliği node için engelliyor: EPERM.)
// Betik adı ortak/kimlik.cjs'ten (bizim: kopru-servis.vbs; kendi kurulumu paketi: bridg3-kopru-servis.vbs, bizimkini ezmez).
const WIN_BASLANGIC = () => path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', PAKET_KIMLIGI.winServisAdi);
// Servis süreçlerini seçen PowerShell koşulu. Bizim kurulumda bugünkü joker eşleşme; kendi kurulumu paketinde yalnız bu paketin
// betik ve servis.js tam yolu (aynı makinedeki öbür kurulumun süreçlerine dokunmasın).
const psMetin = s => `'${String(s).replace(/'/g, "''")}'`;
const winSurecKosulu = (kendi = KIMLIK.kendiPaketi(), servis = SERVIS, vbs = PAKET_KIMLIGI.winServisAdi) => (kendi
  ? { node: `$_.CommandLine -and $_.CommandLine.Contains(${psMetin(servis)})`, hepsi: `$_.CommandLine -and ($_.CommandLine.Contains(${psMetin(vbs)}) -or $_.CommandLine.Contains(${psMetin(servis)}))` }
  : { node: "$_.CommandLine -like '*yerel?servis.js*'", hepsi: "$_.CommandLine -like '*kopru-servis.vbs*' -or $_.CommandLine -like '*yerel?servis.js*'" });
function windowsServisKur(dizinler) {
  const tirnak = a => `""${a}""`;
  const komut = [process.execPath, SERVIS, ...dizinler].map(tirnak).join(' ');
  const vbs = WIN_BASLANGIC();
  fs.writeFileSync(vbs, `Set k = CreateObject("WScript.Shell")\r\nDo\r\n  k.Run "${komut}", 0, True\r\n  WScript.Sleep 5000\r\nLoop\r\n`);
  windowsServisDurdur();
  spawn('wscript.exe', [vbs], { detached: true, stdio: 'ignore' }).unref();
}
// Windows servis durumu: Başlangıç klasöründeki vbs var mı (kurulu), servis node süreci çalışıyor mu.
function windowsServisDurumu() {
  const kurulu = fs.existsSync(WIN_BASLANGIC());
  const ps = `@(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | ? { ${winSurecKosulu().node} }).Count`;
  let calisiyor = false;
  // Testler gerçek süreç listesine bakmasın diye sayı ortamdan verilebilir (servis çalışan makinede de aynı sonuç).
  const deneme = process.env.KOPRU_DENEME_WIN_SUREC;
  if (deneme !== undefined) calisiyor = Number(deneme) > 0;
  else try { calisiyor = Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8' }).trim()) > 0; } catch {}
  return { kurulu, calisiyor };
}
function windowsServisDurdur() {
  // wscript döngüsü ve onun açtığı node süreci.
  // Yalnız wscript ve node süreçleri (aramayı yapan PowerShell'in kendi komut satırı da eşleşirdi).
  const ps = `Get-CimInstance Win32_Process -Filter "Name='wscript.exe' OR Name='node.exe'" | ? { ${winSurecKosulu().hepsi} } | % { Stop-Process -Id $_.ProcessId -Force -EA SilentlyContinue }`;
  try { execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: 'ignore' }); } catch {}
}

// where.exe çıktısından çalıştırılabilir yol: .exe, sonra .cmd/.bat; uzantısız satır (npm'in bash betiği) alınmaz.
function winKomutSec(cikti) {
  const l = String(cikti || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  return l.find(x => /\.exe$/i.test(x)) || l.find(x => /\.(cmd|bat)$/i.test(x)) || null;
}

function claudeYolu() {
  if (WIN) {
    const aday = path.join(EV, '.local', 'bin', 'claude.exe');
    if (fs.existsSync(aday)) return aday;
    // where.exe npm kurulumunda uzantısız kabuk betiğini (claude) de verir: çalıştırılabilir uzantılı satır seçilir, .exe önce.
    try { return winKomutSec(execFileSync('where.exe', ['claude'], { encoding: 'utf8' })); } catch { return null; }
  }
  try { return execFileSync('/bin/zsh', ['-lc', 'command -v claude'], { encoding: 'utf8' }).trim(); } catch { return null; }
}

// Servis ve kanca ayar.json'u her işte yeniden okur; yeniden başlatma gerekmez.
function ayarlariGuncelle(f) {
  for (const e of ayarli()) {
    const dosya = path.join(e.kopru, 'ayar.json');
    fs.writeFileSync(dosya, JSON.stringify(f(okuJson(dosya)), null, 2), { mode: 0o600 });
  }
}

// Şablon komutlarının argümanları: ilk seçeneksiz argüman dosya yolu; secenekler değer alır, --kuru almaz.
function sablonArgumanlari(arg, secenekler) {
  const s = { kuru: arg.includes('--kuru') };
  for (const ad of secenekler) { const i = arg.indexOf(ad); if (i >= 0) s[ad.slice(2)] = arg[i + 1]; }
  s.yol = arg.find((a, i) => !a.startsWith('--') && !secenekler.includes(arg[i - 1]));
  return s;
}

const boyutYaz = n => n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e3).toFixed(0)} KB`;

// Görev şablonu: hedef "otomatik"se gerekenleri karşılayan en uygun işçi seçilir (mcp/istemci.js isciSec),
// belirli cihaz yetenek bildirmişse karşıladığı denetlenir. Görev oluşturulur, girdi (Premiere projesi medyasıyla
// paketlenerek) dosya_gonder yoluyla göreve bağlı gider: Tailscale doğrudan, olmazsa R2.
// --kuru: hiçbir şey göndermez; görev metnini ve gidecekleri yazar (hedef otomatikse sunucudan yalnız okur).
async function sablonGorev(s, { gerekenler, baslik, metin, proje }) {
  const { isciSec, eksikGerekenler, yetenekOzeti, GEREKENLER } = require('../mcp/istemci');
  const tam = path.resolve(s.yol);
  if (!fs.existsSync(tam)) throw new Error(`Dosya yok: ${s.yol}`);
  const e = ayarli().find(x => !x.tur);
  const ayar = e ? okuJson(path.join(e.kopru, 'ayar.json')) : null;
  if (!ayar && !s.kuru) throw new Error('Köprü kurulmamış: önce Bridg3 masaüstünde Ayarlar → Köprüyü kur (ya da `kopru kur`) çalıştırın.');
  const ben = ayar?.cihaz || '<bu cihaz>';
  const plan = proje ? require('../mcp/premiere').planla(tam, { atlanan: ATLANAN }) : null;

  let kime = s.hedef || 'otomatik', neden = null;
  const istemci = ayar && (!s.kuru || kime === 'otomatik') ? new Istemci(ayar, e.kopru) : null;
  if (kime === 'otomatik') {
    if (!istemci) throw new Error('Köprü kurulmamış: otomatik işçi seçilemez; --hedef <cihaz> verin.');
    const secim = isciSec(istemci.cihaz, await istemci.durum(Date.now()), await istemci.kullanim().catch(() => ({ kullanim: {} })), gerekenler);
    if (!secim) throw new Error('Çevrimiçi işçi yok.');
    if (secim.hata) throw new Error(secim.hata);
    kime = secim.ad; neden = secim.neden;
  } else if (istemci) {
    const c = ((await istemci.durum(Number.MAX_SAFE_INTEGER)).cihazlar || []).find(x => x.ad === kime);
    if (!c) throw new Error(`Böyle bir cihaz yok: ${kime}`);
    const eksik = c.yetenek ? eksikGerekenler(c.yetenek, gerekenler) : [];
    if (eksik.length) throw new Error(`${kime} gerekenleri karşılamıyor (eksik: ${eksik.map(g => GEREKENLER[g]).join(', ')}; ${yetenekOzeti(c.yetenek)}). --hedef otomatik uygun işçiyi seçer.`);
    if (!c.yetenek) console.log(`Uyarı: ${kime} yeteneklerini bildirmemiş; gerekenleri karşıladığı denetlenemedi.`);
  }

  const govde = metin(ben);
  console.log(`Hedef: ${kime}${neden ? ` (${neden})` : ''}\nGerekenler: ${gerekenler.map(g => GEREKENLER[g]).join(', ')}`);
  console.log(plan ? `Girdi: ${plan.proje} + ${plan.dosyalar.length} medya dosyası, ${boyutYaz(plan.toplam)}${plan.eksik.length ? ` (eksik medya: ${plan.eksik.length})` : ''}`
    : `Girdi: ${tam}${fs.statSync(tam).isFile() ? ` (${boyutYaz(fs.statSync(tam).size)})` : ''}`);
  if (s.kuru) return console.log(`\nGörev: ${baslik}\n${govde}\n\n(Deneme: hiçbir şey gönderilmedi.)`);

  const { id } = await istemci.gorevGonder({ kime, baslik, metin: govde, gerekenler });
  console.log(`Görev #${id} → ${kime}`);
  const gecici = plan ? fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-render-')) : null;
  try {
    const kaynak = plan ? require('../mcp/premiere').paketKur(plan, gecici).kok : tam;
    const sonuc = await istemci.dosyaGonder(kime, kaynak, {
      gorev: id, baglantiIzle: !!plan,
      ilerleme: (j, n, ad) => console.log(`[${String(j + 1).padStart(String(n).length)}/${n}] ${ad}`),
    });
    const dogrudan = sonuc.filter(d => d.dogrudan).length;
    console.log(`Gönderildi: ${sonuc.length} dosya (${dogrudan} doğrudan, ${sonuc.length - dogrudan} sunucu üzerinden).`);
    console.log(`Çıktı gelince: ${path.join(gelenKlasoru(ayar), kime, `gorev-${id}`)}`);
  } catch (h) {
    // Girdi gidemediyse görev boşuna beklemesin.
    await istemci.gorevGuncelle(id, 'iptal', `Girdi gönderilemedi: ${h.message}`).catch(() => {});
    throw h;
  } finally {
    if (gecici) fs.rmSync(gecici, { recursive: true, force: true });
  }
}

// --- Dağıtık render yardımcıları (komutlar: render-dagit, render-parca, proxy) ---

const komutYaz = a => a.map(x => (/[\s'"()<>|;&*]/.test(x) ? `"${x}"` : x)).join(' ');
// Köprü yoksa ya da sunucuya ulaşılamazsa --kuru bilinen iki makinenin profiliyle çalışır.
const VARSAYILAN_MAKINELER = [
  { ad: 'Mac', yetenek: { platform: 'darwin', cpu: { model: 'Apple M1 Max', cekirdek: 10 }, gpu: ['Apple M1 Max'] } },
  { ad: 'PC1', yetenek: { platform: 'win32', cpu: { model: '11th Gen Intel(R) Core(TM) i5-11400H @ 2.70GHz', cekirdek: 12 }, gpu: ['NVIDIA GeForce RTX 3060 Laptop GPU', 'Intel(R) UHD Graphics'] } },
];

// Gerekenleri karşılayan çevrimiçi makineler (bu makine dahil; ilk sırada). hedefler: "otomatik" ya da "Mac,PC1".
async function renderMakineleri(s, gerekenler) {
  const { eksikGerekenler } = require('../mcp/istemci');
  const istenen = s.hedefler && s.hedefler !== 'otomatik' ? s.hedefler.split(',').map(x => x.trim()).filter(Boolean) : null;
  const e = ayarli().find(x => !x.tur);
  const ayar = e ? okuJson(path.join(e.kopru, 'ayar.json')) : null;
  try {
    if (!ayar) throw new Error('köprü kurulmamış');
    const istemci = new Istemci(ayar, e.kopru);
    const cihazlar = (await istemci.durum(Number.MAX_SAFE_INTEGER)).cihazlar || [];
    const simdi = Date.now();
    let uygun = cihazlar.filter(c => (c.ad === ayar.cihaz || simdi - c.son < 5 * 60 * 1000) && c.yetenek && !eksikGerekenler(c.yetenek, gerekenler).length);
    if (istenen) uygun = istenen.map(ad => uygun.find(c => c.ad === ad) || (() => { throw new Error(`${ad} çevrimiçi değil ya da ${gerekenler.join(' + ')} yok`); })());
    uygun.sort((a, b) => (b.ad === ayar.cihaz) - (a.ad === ayar.cihaz));
    if (!uygun.length) throw new Error(`${gerekenler.join(' + ')} olan çevrimiçi makine yok`);
    return { makineler: uygun.map(c => ({ ad: c.ad, yetenek: c.yetenek })), ben: ayar.cihaz, kaynak: 'sunucudaki yetenekler', istemci, ayar };
  } catch (h) {
    if (!s.kuru) throw h;
    const m = VARSAYILAN_MAKINELER.filter(x => !istenen || istenen.includes(x.ad));
    return { makineler: m, ben: 'Mac', kaynak: `varsayılan profiller; sunucu okunamadı: ${h.message}` };
  }
}

const renderIsi = (d, p, proje) => (p ? { id: d.id, no: p.no, proje, sekans: d.sekans, basPay: p.basPay, bitPay: p.bitPay } : { id: d.id, ses: true, proje, sekans: d.sekans });
function renderYollari(rd, is, dizin, proje, onayar) {
  const ad = is.ses ? 'ses' : `parca-${is.no}`;
  return Object.assign(is, {
    proje, cikti: path.join(dizin, `${ad}.${is.ses ? 'wav' : 'mov'}`), sonuc: path.join(dizin, `${ad}.sonuc.json`),
    onayar: onayar || path.join(KIMLIK.veriKoku(EV), is.ses ? rd.ONAYAR.ses : rd.ONAYAR.video),
  });
}

// Panel JSX'i çalıştırır, AME işi bitene (ya da hata verene) kadar sonuç dosyasını izler.
async function panelCalistir(rd, is, { azamiMs = 8 * 3600e3 } = {}) {
  fs.rmSync(is.sonuc, { force: true });
  console.log(`Panele verildi: ${rd.paneleBirak(is)}\nBekleniyor: ${is.sonuc}`);
  for (const bas = Date.now(); Date.now() - bas < azamiMs; await new Promise(r => setTimeout(r, 5000))) {
    const son = okuJson(is.sonuc, null);
    if (son && son.durum !== 'kuyrukta') return son;
  }
  return { durum: 'hata', hata: 'zaman aşımı (panel açık mı?)' };
}

// Bekleyen parçaları ve sesi gönderir: bu makinedekiler panel klasörüne, diğerleri görev + proje paketi.
async function renderGonder(rd, d) {
  const premiere = require('../mcp/premiere');
  const { istemci } = await renderMakineleri({}, ['premiere', 'ame']);
  const dizin = path.dirname(rd.durumYolu(d.id));
  for (const a of rd.sonrakiAdimlar(d)) {
    if (a.tur !== 'parca' && a.tur !== 'ses') continue;
    const p = a.tur === 'parca' ? d.parcalar.find(x => x.no === a.no) : null, hedef = p || d.ses;
    const is = renderIsi(d, p, d.proje);
    if (a.makine === d.merkez) {
      const onayar = renderYollari(rd, is, dizin, d.proje).onayar;
      if (!fs.existsSync(onayar)) throw new Error(`Hazır ayar yok: ${onayar} (AME'den dışa aktarın)`);
      console.log(`${p ? `Parça ${p.no}` : 'Ses'} → yerel panel: ${rd.paneleBirak(is)}`);
    } else {
      const { id } = await istemci.gorevGonder({ kime: a.makine, baslik: `Dağıtık render ${d.id} · parça ${p.no}`, metin: rd.gorevMetni({ is, ben: d.merkez, adProje: path.basename(d.proje) }), gerekenler: ['premiere', 'ame'] });
      const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-render-'));
      try {
        const plan = premiere.planla(d.proje, { atlanan: ATLANAN });
        await istemci.dosyaGonder(a.makine, premiere.paketKur(plan, gecici).kok, { gorev: id, baglantiIzle: true });
      } catch (h) {
        await istemci.gorevGuncelle(id, 'iptal', `Girdi gönderilemedi: ${h.message}`).catch(() => {});
        throw h;
      } finally { fs.rmSync(gecici, { recursive: true, force: true }); }
      hedef.gorev = id;
      console.log(`Parça ${p.no} → ${a.makine}: görev #${id}`);
    }
    hedef.durum = 'gonderildi';
    rd.durumKaydet(d);
  }
}

// Kaldığı yerden: gelen sonuçları işler, başarısızları yeniden dağıtır, hepsi geldiyse denetleyip birleştirir.
async function renderDevam(rd, s) {
  const d = rd.durumYukle(s.devam), dizin = path.dirname(rd.durumYolu(d.id));
  const ayar = ana(), gelen = gelenKlasoru(ayar);
  const bul = (kok, ad) => {
    if (!fs.existsSync(kok)) return null;
    for (const g of fs.readdirSync(kok, { withFileTypes: true, recursive: true })) if (g.isFile() && g.name === ad) return path.join(g.parentPath || g.path, g.name);
    return null;
  };
  for (const p of d.parcalar.filter(x => x.durum === 'gonderildi')) {
    const kok = p.makine === d.merkez ? dizin : path.join(gelen, p.makine, `gorev-${p.gorev}`);
    const f = bul(kok, `parca-${p.no}.sonuc.json`), son = f && okuJson(f, null);
    if (!son || son.durum === 'kuyrukta') { console.log(`Parça ${p.no} (${p.makine}): bekleniyor`); continue; }
    if (son.durum === 'hata') { rd.parcaBasarisiz(d, p.no, son.hata); console.log(`Parça ${p.no}: hata (${son.hata}) → ${p.durum === 'vazgecildi' ? 'vazgeçildi' : `yeniden: ${p.makine}`}`); continue; }
    const mov = p.makine === d.merkez ? son.dosya : bul(kok, `parca-${p.no}.mov`);
    if (!mov || !fs.existsSync(mov)) { console.log(`Parça ${p.no}: sonuç var, .mov henüz gelmedi`); continue; }
    rd.parcaGeldi(d, p.no, { ...son, dosya: mov });
    console.log(`Parça ${p.no} (${p.makine}): geldi${son.sure ? `, ${son.sure} sn` : ''}`);
  }
  if (d.ses.durum === 'gonderildi') {
    const son = okuJson(path.join(dizin, 'ses.sonuc.json'), null);
    if (son?.durum === 'bitti') Object.assign(d.ses, { durum: 'geldi', dosya: son.dosya });
    else if (son?.durum === 'hata') Object.assign(d.ses, { durum: 'bekliyor', hata: son.hata });
  }
  rd.durumKaydet(d);
  const adimlar = rd.sonrakiAdimlar(d);
  if (s.kuru) return console.log(`Sıradaki: ${adimlar.map(a => a.tur + (a.no ? ` ${a.no}→${a.makine}` : '')).join(', ') || 'bekleme'}`);
  const dur = adimlar.find(a => a.tur === 'dur');
  if (dur) throw new Error(dur.neden);
  if (adimlar.some(a => a.tur === 'parca' || a.tur === 'ses')) await renderGonder(rd, d);
  if (!adimlar.some(a => a.tur === 'birlestir')) return console.log('Henüz birleştirilecek durumda değil; sonra yeniden: kopru render-dagit --devam ' + d.id);

  const sayilar = {};
  for (const p of d.parcalar) sayilar[p.no] = Number(execFileSync('ffprobe', rd.kareSayArgumanlari(p.dosya), { encoding: 'utf8' }).trim());
  const hatalar = rd.parcalariDenetle(d, sayilar);
  if (hatalar.length) throw new Error(`Parçalar birleştirilemez:\n  ${hatalar.join('\n  ')}`);
  const liste = path.join(dizin, 'liste.ffconcat');
  fs.writeFileSync(liste, rd.concatListesi(d));
  const cikti = path.join(path.dirname(d.proje), `${d.sekans} (dağıtık).${d.son ? 'mp4' : 'mov'}`);
  const args = rd.birlestirArgumanlari({ liste, ses: d.ses.dosya, cikti, son: d.son });
  console.log(`ffmpeg ${komutYaz(args)}`);
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
  let olcum = rd.olcumOku();
  for (const p of d.parcalar) olcum = rd.olcumEkle(olcum, p.makine, (p.bitKare - p.basKare) * d.tpf / rd.TIK, p.sure);
  fs.writeFileSync(rd.OLCUM, JSON.stringify(olcum, null, 1));
  d.birlesik = cikti;
  rd.durumKaydet(d);
  console.log(`✓ ${cikti}`);
}

const komutlar = {
  async baglam(...arg) {
    if (arg[0] === 'gunluk') {
      // Günlük ölçüm (tasarruf-olcum.js): eksik günleri yazar, son 7 günü gösterir. Modelsiz, ağsız.
      const o = require('./tasarruf-olcum'), { yazilan, dosya } = o.gunlukYaz();
      const bin = n => `${Math.round((Number(n) || 0) / 1000)} bin`;
      console.log(yazilan.length ? `${yazilan.length} satır eklendi: ${dosya}` : `Yeni gün yok: ${dosya}`);
      for (const r of o.sonKayitlar()) console.log(`${r.tarih}  ${r.hesap.padEnd(5)}  girdi ${bin(r.girdi)}  çıktı ${bin(r.cikti)}  önbellek okuma ${bin(r.onbellekOkuma)}  yazma ${bin(r.onbellekYazma)}  en büyük bağlam ${bin(r.enBuyukBaglam)}`);
      return;
    }
    const b = require('./baglam'), hepsi = arg.includes('--hepsi');
    const kayitlar = b.tumOturumlar({ claudeDizinleri: require('../ortak/roller.cjs').claudeDizinleri(EV), sonSaat: hepsi ? 24 * 3650 : 24 });
    if (!kayitlar.length) return console.log('Bağlam oturumu bulunamadı.');
    const renkAdi = { 'koyu-yesil': 'koyu yeşil', 'acik-yesil': 'açık yeşil', sari: 'sarı', turuncu: 'turuncu', kirmizi: 'kırmızı' };
    for (const k of kayitlar) {
      const hesap = k.claudeDizini.endsWith('-ikinci') ? 'Mac-2' : 'Mac';
      const d = b.durumu(k);
      console.log(`${hesap}  ${k.oturum.slice(0, 8)}  ${Math.round(k.token / 1000)}k  ${renkAdi[d.renk]}  ${d.onbellek} ${d.kalanDk} dk`);
    }
  },
  async kur() {
    const esler = ayarli();
    if (!esler.length) throw new Error(km('makine.cli.kurulmamis'));
    const claude = claudeYolu();
    for (const e of esler) {
      const dosya = path.join(e.kopru, 'ayar.json');
      const ayar = okuJson(dosya);
      if (e.tur === 'gemini') {
        // Gemini CLI: kullanıcının kendi girişi (~/.gemini) kullanılır; ~/.gemini'ye yazılmaz, MCP kaydı yapılmaz
        // (görev sonucu servis gemini'nin JSON yanıtından bildirir).
        ayar.tur = 'gemini';
        ayar.gm_yol = require('./gm-baslat').geminiYolu({}) || ayar.gm_yol;
        fs.writeFileSync(dosya, JSON.stringify(ayar, null, 2), { mode: 0o600 });
        console.log(`Gemini CLI → ${ayar.gm_yol || 'gemini'}  (${ayar.cihaz})`);
        continue;
      }
      if (e.tur === 'codex') {
        const cx = require('./codex-ayar');
        ayar.tur = 'codex';
        ayar.codex_yol = cx.codexBul({}) || ayar.codex_yol;
        fs.writeFileSync(dosya, JSON.stringify(ayar, null, 2), { mode: 0o600 });
        const r = cx.mcpKaydet(e.kopru);
        console.log(`MCP → ${r.dosya} [mcp_servers.${cx.MCP_ADI}] ${r.durum === 'var' ? 'zaten var' : `eklendi${r.yedek ? ` (yedek: ${r.yedek})` : ''}`}  (${ayar.cihaz})`);
        continue;
      }
      if (e.tur === 'opencode') {
        const oc = require('./opencode-arka');
        ayar.tur = 'opencode';
        ayar.opencode_yol = oc.komutYolu(ayar);
        if (e.ocVeri && !ayar.opencode_veri_dizini) ayar.opencode_veri_dizini = e.ocVeri;
        if (ayar.opencode_veri_dizini) fs.mkdirSync(oc.veriDizini(ayar), { recursive: true, mode: 0o700 });
        fs.writeFileSync(dosya, JSON.stringify(ayar, null, 2), { mode: 0o600 });
        console.log(`OpenCode → ${ayar.opencode_yol}  (${ayar.cihaz})`);
        continue;
      }
      if (e.tur === 'api') {
        // Hook yok: Hesap 1/2 dizinlerine ve abonelik girişine dokunulmaz. MCP yalnız ~/.claude-api kullanıcı kapsamına kaydedilir (gorev_guncelle / kutuphane_oku).
        const api = require('./api-isci');
        ayar.tur = 'api';
        ayar.claude_dizin = api.CONFIG_DIZIN();
        if (claude) ayar.claude_yol = claude;
        fs.mkdirSync(ayar.claude_dizin, { recursive: true, mode: 0o700 });
        fs.writeFileSync(dosya, JSON.stringify(ayar, null, 2), { mode: 0o600 });
        console.log(`Claude API → ${ayar.claude_dizin}  (${ayar.cihaz})`);
        const m = await require('./api-mcp').mcpKaydet({ kopruDizini: e.kopru, claudeDizin: ayar.claude_dizin, claude: claude || 'claude' });
        console.log(`MCP → ${m.dosya}${m.kod === 0 ? '' : ' (claude mcp add-json başarısız, kayıt yapılamadı)'}  (${ayar.cihaz})`);
        continue;
      }
      if (e.tur === 'gemini-api') {
        // Gemini CLI işçisinin (~/.gemini OAuth) dizinine dokunulmaz: ayrı ev/ayar dizini ~/.cihaz-koprusu-ga.
        const ga = require('./ga-isci');
        ayar.tur = 'gemini-api';
        ayar.ga_dizin = ga.CONFIG_DIZIN();
        if (!ayar.ga_yol) ayar.ga_yol = ga.VARSAYILAN_YOL;
        fs.mkdirSync(ayar.ga_dizin, { recursive: true, mode: 0o700 });
        fs.writeFileSync(dosya, JSON.stringify(ayar, null, 2), { mode: 0o600 });
        console.log(`Gemini API → ${ayar.ga_dizin}  (${ayar.cihaz})`);
        continue;
      }
      if (e.varsayilan) delete ayar.claude_dizin; else ayar.claude_dizin = e.claude;
      if (claude) ayar.claude_yol = claude;
      if (fs.existsSync(e.vscode)) ayar.vscode_uygulama = e.vscode;
      if (e.profil) ayar.masaustu_profil = e.profil; else delete ayar.masaustu_profil;
      fs.writeFileSync(dosya, JSON.stringify(ayar, null, 2), { mode: 0o600 });
      console.log(`hook'lar → ${hooklariYaz(e.claude, hookTanimi(e.kopru))}  (${ayar.cihaz})`);
      // Claude oturumlarının çalıştırdığı MCP kopyası (eklentiye bağlı kalmasın; servis de tazeler).
      require('../mcp/mcp-kopya').mcpTazele(e.kopru, path.join(__dirname, '..', 'mcp'));
      console.log(`MCP → ${path.join(e.kopru, 'mcp', 'mcp.js')}  (${ayar.cihaz})`);
    }
    servisKur(esler.map(e => e.kopru));
    const komutAdi = KIMLIK.durumKimligi().komutAdi; // bizim 'kopru'; kendi kurulumu paketi bizim komutu ezmez
    const bin = WIN ? path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', `${komutAdi}.cmd`) : path.join(EV, '.local/bin', komutAdi);
    if (WIN) fs.writeFileSync(bin, `@"${process.execPath}" "${__filename}" %*\r\n`);
    else try { fs.mkdirSync(path.dirname(bin), { recursive: true }); fs.rmSync(bin, { force: true }); fs.symlinkSync(__filename, bin); fs.chmodSync(__filename, 0o755); } catch {}
    console.log(km('makine.cli.kuruldu', { servis: WIN ? WIN_BASLANGIC() : PLIST, komut: bin }));
  },
  async kaldir() {
    for (const e of ESLER) if (e.claude && fs.existsSync(path.join(e.claude, 'settings.json'))) hooklariYaz(e.claude, null);
    if (WIN) { windowsServisDurdur(); fs.rmSync(WIN_BASLANGIC(), { force: true }); return console.log(km('makine.cli.kaldirildi')); }
    launchctl('bootout', `gui/${uid()}/${ETIKET}`);
    launchctl('bootout', `gui/${uid()}/${SUNUCU_ETIKET}`);
    fs.rmSync(PLIST, { force: true });
    fs.rmSync(SUNUCU_PLIST, { force: true });
    console.log(km('makine.cli.kaldirildi'));
  },
  // Yeni bilgisayar için davet: adlar bu makinedeki sırayla eşlenir (1. Claude, 2. Claude-2, "-GM" ile biten Gemini CLI,
  // "-CX" ile biten Codex, "-OC" ile biten OpenCode, "-OC2" ile biten OpenCode 2, "-OR" ile biten OpenRouter; Win-OC, Mac-OC2
  // hesabının Windows yuvasıdır).
  // Çıktı tek satırdır ve kapı anahtarını içerir: yalnız yeni makineye verin, 10 dk geçerli, tek kullanımlık.
  async davet(...adlar) {
    // Kural A: kendi kipinde tek hesap; ikinci hesap yuvası (-2, -OC2) davet edilmez.
    const tekHesap = KIMLIK.kendiPaketi();
    if (!adlar.length) throw new Error(tekHesap ? 'kullanım: kopru davet <ad> [ad-GM] [ad-CX] [ad-OC] [ad-OR]   (ör. kopru davet Win Win-GM Win-CX Win-OC)' : 'kullanım: kopru davet <ad> [ad-2] [ad-GM] [ad-CX] [ad-OC] [ad-OC2] [ad-OR]   (ör. kopru davet Win Win-2 Win-GM Win-CX Win-OC)');
    const ikinciAd = tekHesap && adlar.find(a => require('../ortak/roller.cjs').ikinciHesapAdiMi(a));
    if (ikinciAd) throw new Error(`${ikinciAd}: ikinci hesap yuvası bu sürümde yok (tek hesap)`);
    const ayar = ana();
    const { kod, bitis } = await cagir(ayar, 'POST', '/makine/davet', { cihazlar: adlar });
    // e: ekip anahtarı (bkz. mcp/ekip.js); davet metni sunucudan geçmez, elden taşınır.
    const metin = Buffer.from(JSON.stringify({ s: ayar.sunucu, k: ayar.cf_erisim || null, c: kod, a: adlar, e: ayar.ekip || undefined })).toString('base64url');
    console.log(`\nDavet (${new Date(bitis).toLocaleTimeString('tr-TR')} saatine kadar, tek kullanımlık). Yeni makinede:\n\nkopru katil ${metin}\n`);
  },
  async katil(metin) {
    if (!metin) throw new Error('kullanım: kopru katil <davet>');
    const d = JSON.parse(Buffer.from(metin, 'base64url').toString('utf8'));
    const y = await fetch(d.s.replace(/\/+$/, '') + '/makine/katil', {
      method: 'POST', headers: { 'content-type': 'application/json', ...erisimBasliklari({ cf_erisim: d.k }) }, body: JSON.stringify({ kod: d.c }),
    });
    const veri = await y.json().catch(() => ({}));
    if (!y.ok) throw new Error(veri.hata || `HTTP ${y.status}`);
    const sayac = { claude: 0 };
    for (const ad of d.a) {
      const { e, hata } = require('./esler').katilYeri(ad, ESLER, sayac);
      if (!e) throw new Error(hata);
      const dosya = path.join(e.kopru, 'ayar.json');
      fs.mkdirSync(e.kopru, { recursive: true, mode: 0o700 });
      const ayar = { ...okuJson(dosya, {}), sunucu: d.s, anahtar: veri.anahtarlar[ad], cihaz: ad, cf_erisim: d.k, gelen: KIMLIK.gelenKlasoru(EV), ...(d.e ? { ekip: d.e } : {}) };
      if (e.tur) ayar.tur = e.tur;
      // Mac-OC2 hesabının başka makinedeki yuvası (Win-OC): kademe, model zinciri ve kredi kuralları o hesabınkiler (havuzda Mac-OC kartının ikinci yuvası).
      if (e.tur === 'opencode' && !e.isci && require('./opencode-arka').ikinciHesapMi({ cihaz: ad })) ayar.havuz_isci = 'Mac-OC2';
      // OpenRouter yuvası Mac-OR'dan başka adla (ileride Win-OR) katılırsa da hesabı Mac-OR'dur.
      if (e.isci === 'Mac-OR' && ad !== 'Mac-OR') ayar.havuz_isci = 'Mac-OR';
      fs.writeFileSync(dosya, JSON.stringify(ayar, null, 2), { mode: 0o600 });
      console.log(`${ad} → ${e.kopru}`);
    }
    console.log('\nKatıldı. Şimdi: kopru kur');
  },
  async eslestir() {
    const ayar = ana();
    const { kod, bitis } = await cagir(ayar, 'POST', '/eslestir', { cihaz: ayar.cihaz });
    if (ayar.cf_erisim?.id) return bridg3Qr(ayar, kod, bitis);
    const adres = `${(ayar.telefon_adresi || ayar.sunucu).replace(/\/+$/, '')}/#kod=${kod}`;
    console.log(`\n${km('makine.cli.eslestir_kod', { kod: `${kod.slice(0, 4)}-${kod.slice(4)}`, saat: saatYaz(bitis), adres })}\n`);
    try { execFileSync('qrencode', ['-t', 'ANSIUTF8', adres], { stdio: 'inherit' }); } catch {}
  },
  async telefonlar() {
    const l = await cagir(ana(), 'GET', '/telefonlar');
    if (!l.length) return console.log(km('makine.cli.telefon_yok'));
    const guvenilen = require('./imza').guvenilenler(ayarli()[0]?.kopru || '');
    for (const t of l) console.log(`${t.id}  ${t.ad.padEnd(16)} ${km(t.iptal ? 'makine.cli.telefon_iptal' : t.onayli === 0 ? 'makine.cli.telefon_onaysiz' : 'makine.cli.telefon_etkin')} ${km(guvenilen[t.id] ? 'makine.cli.imza_guvenilir' : t.imza_acik ? 'makine.cli.imza_onaysiz' : 'makine.cli.imza_yok')}  ${km('makine.cli.son', { zaman: t.son ? tarihYaz(t.son) : '-' })}`);
  },
  async iptal(id) {
    if (!id) throw new Error(km('makine.cli.iptal_kullanim'));
    const ayar = ana();
    await cagir(ayar, 'POST', `/telefon/${id}/iptal`, { cihaz: ayar.cihaz });
    console.log(km('makine.cli.iptal_edildi'));
  },
  async 'acil-kapat'() {
    // Tam kilitte SSH anahtarları kilit yedeğindedir: acili kaldırmak onları geri getirmez, kilit-ac gerekir.
    if (ayarli()[0] && require('./ssh-kilit').kilitliMi({ dizin: ayarli()[0].kopru })) {
      throw new Error(km('makine.cli.tam_kilit_devrede'));
    }
    // Yerel kilitler de kalkar (servis acil gelince her hesap dizinine yazar).
    for (const e of ESLER) fs.rmSync(path.join(e.kopru, 'acil.kilit'), { force: true });
    const ayar = ana();
    await cagir(ayar, 'POST', '/acil', { cihaz: ayar.cihaz, acik: false });
    console.log(km('makine.cli.acil_kaldirildi'));
  },
  // Tam kilidi açar. Yalnız Mac'in başında: SSH oturumundan (SSH_CONNECTION) ve terminalsiz (ör. telefondan
  // açılmış bir Claude oturumu) çalışmaz. Kilit yedeği bayt bayt geri konur, acil kalkar.
  async 'kilit-ac'() {
    if (process.platform !== 'darwin') throw new Error(km('makine.cli.kilit_ac_mac'));
    const sshKilit = require('./ssh-kilit'), erisim = require('./erisim');
    if (sshKilit.sshOturumuMu()) throw new Error(km('makine.cli.kilit_ac_ssh'));
    if (!process.stdin.isTTY) throw new Error(km('makine.cli.kilit_ac_tty'));
    const e = ayarli()[0];
    if (!e) throw new Error(km('makine.cli.kurulmamis_kisa'));
    const ayar = ana();
    const o = erisim.secenekler(e.kopru, ayar);
    const k = sshKilit.kilitKaydi(o);
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    const c = await new Promise(coz => rl.question(km(k ? 'makine.cli.kilit_ac_soru' : 'makine.cli.kilit_ac_soru_kilitsiz', { zaman: k ? tarihYaz(k.zaman) : '', neden: k?.neden || '?' }), x => { rl.close(); coz(x.trim().toUpperCase()); }));
    if (c !== 'AC' && c !== 'AÇ') return console.log(km('makine.cli.vazgecildi'));
    const r = sshKilit.kilitAc(o);
    for (const x of ESLER) fs.rmSync(path.join(x.kopru, 'acil.kilit'), { force: true });
    await cagir(ayar, 'POST', '/acil', { cihaz: ayar.cihaz, acik: false })
      .then(() => console.log(km('makine.cli.sunucuda_acil_kaldirildi')), h => console.log(km('makine.cli.sunucuya_ulasilamadi', { mesaj: h.message })));
    console.log(r.acildi ? `${km('makine.cli.tam_kilit_kaldirildi', { n: r.satir })}${r.ekler ? ` ${km('makine.cli.tam_kilit_ekler', { n: r.ekler, yol: path.join(e.kopru, 'ssh-kilit') })}` : ''}` : km('makine.cli.tam_kilit_yoktu'));
  },
  async 'tam-kilit'(...arg) {
    const e = ayarli()[0];
    if (!e) throw new Error(km('makine.cli.kurulmamis_kisa'));
    await require('./uzak-erisim').tamKilitIste(ana(), e.kopru, arg);
  },
  async kayit(n = 30) {
    const l = await cagir(ana(), 'GET', `/kayit?n=${Number(n) || 30}`);
    for (const k of l.reverse()) console.log(`${new Date(k.zaman).toLocaleString('tr-TR')}  ${k.kim.padEnd(16)} ${k.islem.padEnd(16)} ${k.ayrinti || ''}`);
  },
  async 'bildirim-kayit'(n = 30) {
    const bk = require('./bildirim-kayit');
    const adet = Number(n) || 30;
    const kayitlar = bk.sonKayitlar(adet);
    if (!kayitlar.length) return console.log(km('makine.cli.bildirim_kayit_bos'));
    console.log(km('makine.cli.bildirim_kayit_baslik', { n: kayitlar.length }));
    for (const k of kayitlar) {
      const saat = k.zaman ? new Date(k.zaman).toLocaleTimeString('tr-TR') : '??:??:??';
      const kararMetin = k.karar === 'gonderildi' ? 'GÖNDERİLDİ' : 'ENGELLENDİ';
      const baslikMetin = k.baslik ? ` · Başlık: ${k.baslik}` : '';
      const nedenMetin = k.neden ? ` · Neden: ${k.neden}` : '';
      console.log(`[${saat}] [${k.tur}] [${k.kaynak}] ${kararMetin}${nedenMetin}${baslikMetin}`);
    }
  },
  // Her hesap ortak anahtarla kendi anahtarını alır ve ayar.json'a yazar; servis yeniden başlar.
  // Hook'lar, VS Code eklentisi ve MCP anahtarı her istekte dosyadan okur.
  async 'anahtar-ayir'() {
    for (const e of ayarli()) {
      const dosya = path.join(e.kopru, 'ayar.json');
      const ayar = okuJson(dosya);
      try {
        const { anahtar } = await cagir(ayar, 'POST', '/makine/anahtar', { cihaz: ayar.cihaz });
        fs.writeFileSync(dosya, JSON.stringify({ ...ayar, anahtar }, null, 2), { mode: 0o600 });
        console.log(`${ayar.cihaz}: kendi anahtarı yazıldı`);
      } catch (h) { console.log(`${ayar.cihaz}: ${h.message}`); }
    }
    launchctl('kickstart', '-k', `gui/${uid()}/${ETIKET}`);
    console.log('Servis yeniden başlatıldı. Her şey çalışıyorsa: kopru ortak-kapat');
  },
  async 'ortak-kapat'() {
    await cagir(ana(), 'POST', '/makine/ortak-kapat', {});
    console.log('Ortak anahtar artık geçersiz. ~/cihaz-koprusu/.anahtar dosyası silinebilir.');
  },
  // Telefonun imza anahtarı sunucudan okunur ama sunucuya güvenilmez: kullanıcı telefonda
  // (Ayarlar → Bu telefon) görünen güvenlik koduyla karşılaştırıp onaylar. Onaydan sonra Mac yalnız
  // güvenilen telefonların imzaladığı işleri yapar.
  async 'telefon-guven'() {
    if (!process.stdin.isTTY) throw new Error(km('makine.cli.guven.tty'));
    const imza = require('./imza');
    const esler = ayarli();
    const l = await cagir(ana(), 'GET', '/telefonlar');
    const sor = soru => new Promise(coz => {
      const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
      rl.question(soru, c => { rl.close(); coz(c.trim().toLowerCase()); });
    });
    for (const e of esler) for (const id of Object.keys(imza.guvenilenler(e.kopru))) {
      if (!l.some(t => t.id === id && !t.iptal)) { imza.guvenKaldir(e.kopru, id); console.log(km('makine.cli.guven.iptal_cikarildi', { id })); }
    }
    const adaylar = l.filter(t => !t.iptal && t.onayli && t.imza_acik);
    if (!adaylar.length) return console.log(km('makine.cli.guven.aday_yok'));
    // Bridg3 masaüstü (tur 'masaustu', Windows Hello anahtarı) de bu listededir; kodu masaüstünde Terminal'de görünür.
    // tek kullanıcı (güven kaydı imza.VARSAYILAN_KULLANICI ile yazılır); kendi kurulumunda kişi adı yok, sistem kullanıcı adı gösterilir.
    const kullaniciAdi = () => require('../ortak/kimlik.cjs').veriKimligi(okuJson(path.join(esler[0]?.kopru || '', 'ayar.json'), null)).kisiAdi || os.userInfo().username;
    for (const t of adaylar) {
      const kod = imza.guvenlikKodu(t.imza_acik), sunucuya = imza.VARSAYILAN_KULLANICI, masaustu = t.tur === 'masaustu';
      const kayitli = e => imza.guvenilenler(e.kopru)[t.id];
      if (esler.every(e => kayitli(e)?.acik === t.imza_acik && imza.kayitKullanicisi(kayitli(e)) === sunucuya)) { console.log(km('makine.cli.guven.zaten', { ad: t.ad, id: t.id, tur: masaustu ? km('makine.cli.guven.masaustu_ek') : '', kod, kisi: kullaniciAdi(sunucuya) })); continue; }
      const c = await sor(km('makine.cli.guven.soru', { ad: t.ad, id: t.id, tur: masaustu ? km('makine.cli.guven.masaustu_hello_ek') : '', kod, kisi: kullaniciAdi(sunucuya),
        nerede: km(masaustu ? 'makine.cli.guven.nerede_masaustu' : 'makine.cli.guven.nerede_telefon') }));
      // Yanıt makinenin dilinden bağımsız kabul edilir: e / evet / y / yes.
      if (!['e', 'evet', 'y', 'yes'].includes(c)) { console.log(km('makine.cli.guven.atlandi')); continue; }
      for (const e of esler) imza.guvenEkle(e.kopru, t.id, t.ad, t.imza_acik, sunucuya, { tur: masaustu ? 'masaustu' : undefined });
      console.log(km('makine.cli.guven.eklendi', { ad: t.ad, kisi: kullaniciAdi(sunucuya) }));
    }
  },
  async 'telefon-guvenme'(id) {
    if (!id) throw new Error(km('makine.cli.guvenme_kullanim'));
    const imza = require('./imza');
    for (const e of ayarli()) imza.guvenKaldir(e.kopru, id);
    console.log(km('makine.cli.guvenme_tamam'));
  },
  async klasorler() {
    const l = okuJson(path.join(ayarli()[0].kopru, 'ayar.json')).izinli_klasorler || [];
    console.log(l.length ? l.join('\n') : 'Liste boş: ev dizini altındaki tüm (gizli olmayan) klasörler açık.');
  },
  async 'klasor-ekle'(yol) {
    if (!yol) throw new Error('kullanım: kopru klasor-ekle <yol>');
    const gercek = fs.realpathSync(path.resolve(yol));
    if (!fs.statSync(gercek).isDirectory()) throw new Error('Klasör değil.');
    ayarlariGuncelle(a => ({ ...a, izinli_klasorler: [...new Set([...(a.izinli_klasorler || []), gercek])] }));
    await komutlar.klasorler();
  },
  async 'klasor-cikar'(yol) {
    if (!yol) throw new Error('kullanım: kopru klasor-cikar <yol>');
    let gercek = path.resolve(yol);
    try { gercek = fs.realpathSync(gercek); } catch {}
    ayarlariGuncelle(a => ({ ...a, izinli_klasorler: (a.izinli_klasorler || []).filter(k => k !== gercek) }));
    await komutlar.klasorler();
  },
  // Sunucunun önüne Cloudflare Access konunca Mac istekleri bu token'la geçer; telefon e-postayla girer.
  async erisim(kaldir, ...arg) {
    if (['kur', 'birak', 'durum', 'kapat'].includes(kaldir)) return require('./uzak-erisim').evSahibi(ayarli()[0].kopru, ana(), kaldir, arg, ayarlariGuncelle);
    if (kaldir === 'kaldir') { ayarlariGuncelle(a => { delete a.cf_erisim; return a; }); return console.log('Access token\'ı kaldırıldı.'); }
    if (!process.stdin.isTTY) throw new Error('Bu komut soru sorar; terminalde çalıştırın.');
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    const sor = q => new Promise(c => rl.question(q, x => c(x.trim())));
    const id = await sor('Client ID: '), gizli = await sor('Client Secret: ');
    rl.close();
    if (!id.endsWith('.access') || !gizli) throw new Error('Client ID ".access" ile biter; ikisi de gerekli.');
    ayarlariGuncelle(a => ({ ...a, cf_erisim: { id, gizli } }));
    await komutlar.telefonlar().then(() => console.log('✓ Sunucuya token\'la erişildi.'), e => console.log(`Sunucu yanıtı: ${e.message}`));
    launchctl('kickstart', '-k', `gui/${uid()}/${ETIKET}`);
  },
  async kapat() {
    // Servis durunca süre denetimi de durur: uzak erişim de kapatılır.
    // Servis durunca durumu bildiren de kalmaz: kapalı durum sunucuya buradan gider.
    if (process.platform === 'darwin' && ayarli()[0]) {
      const erisim = require('./erisim'), ayar = ana(), o = erisim.secenekler(ayarli()[0].kopru, ayar);
      await erisim.kapat(o, 'kopru-kapat').catch(e => console.log(`Uzak erişim kapatılamadı: ${e.message}`));
      if (ayar.sunucu) {
        await cagir(ayar, 'POST', '/erisim/durum', erisim.sunucuGovdesi(o, ayar.cihaz), 10000)
          .catch(e => console.log(`Uzak erişim durumu sunucuya bildirilemedi: ${e.message}`));
      }
    }
    for (const e of ayarli()) {
      fs.writeFileSync(path.join(e.kopru, 'kapali'), String(Date.now()), { mode: 0o600 });
      fs.writeFileSync(path.join(e.kopru, 'acil.kilit'), String(Date.now()), { mode: 0o600 });
    }
    launchctl('bootout', `gui/${uid()}/${ETIKET}`);
    launchctl('bootout', `gui/${uid()}/${SUNUCU_ETIKET}`);
    console.log(km('makine.cli.kapatildi'));
  },
  async ac() {
    for (const e of ayarli()) for (const f of ['kapali', 'acil.kilit']) fs.rmSync(path.join(e.kopru, f), { force: true });
    if (!launchctl('print', `gui/${uid()}/${ETIKET}`) && !launchctl('bootstrap', `gui/${uid()}`, PLIST)) throw new Error(km('makine.cli.servis_baslatilamadi'));
    if (yerelSunucu() && !launchctl('print', `gui/${uid()}/${SUNUCU_ETIKET}`) && !launchctl('bootstrap', `gui/${uid()}`, SUNUCU_PLIST)) throw new Error(km('makine.cli.sunucu_baslatilamadi'));
    console.log(km('makine.cli.acildi'));
  },
  async sinir(n) {
    if (n !== undefined) {
      if (!(Number(n) >= 5)) throw new Error(km('makine.cli.sinir_en_az'));
      ayarlariGuncelle(a => ({ ...a, saatlik_sinir: Number(n) }));
    }
    const s = okuJson(path.join(ayarli()[0].kopru, 'ayar.json')).saatlik_sinir || 150;
    const a = okuJson(path.join(ayarli()[0].kopru, 'ayar.json'));
    console.log(km('makine.cli.sinir', { n: s }));
    console.log(km('makine.cli.sinir_terminal', { n: a.terminal_saatlik_sinir || 200 }));
  },
  // Telefondan terminal (yerel/terminal.js): ayar makinede durur, sunucu ya da telefon değiştiremez.
  async 'terminal-telefon'(deger) {
    if (deger !== undefined) {
      if (!['acik', 'kapali'].includes(deger)) throw new Error(km('makine.cli.terminal_kullanim'));
      ayarlariGuncelle(a => ({ ...a, terminal_telefon: deger === 'acik' }));
    }
    const acik = okuJson(path.join(ayarli()[0].kopru, 'ayar.json')).terminal_telefon === true;
    console.log(km(acik ? 'makine.cli.terminal_acik' : 'makine.cli.terminal_kapali'));
  },
  // Proje dosyasına ve medyaya yalnız okunur; paket geçici klasörde sabit bağlantı/klonla kurulur.
  async 'premiere-al'(...arg) {
    const premiere = require('../mcp/premiere');
    const kuru = arg.includes('--kuru');
    const i = arg.indexOf('--kime');
    const kime = i >= 0 ? arg[i + 1] : null;
    const proje = arg.find((a, j) => !a.startsWith('--') && (i < 0 || j !== i + 1));
    if (!kime) return void await require('./premiere-al').calistir(arg, { t: km, atlanan: ATLANAN });
    if (!proje) throw new Error(km('makine.cli.premiere_al_kullanim'));
    const boyut = n => n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e3).toFixed(0)} KB`;
    const plan = premiere.planla(proje, { atlanan: ATLANAN });
    console.log(`Proje: ${plan.proje}`);
    console.log(`Medya: ${plan.esleme.length} yol → ${plan.dosyalar.length} dosya, ${boyut(plan.toplam)} (ortak kök: ${plan.kok})`);
    if (plan.eksik.length) console.log(`Eksik (${plan.eksik.length}):\n${plan.eksik.map(y => `  ${y}`).join('\n')}`);
    const diger = Object.entries(plan.diger).map(([o, n]) => `${o} ×${n}`).join(', ');
    if (diger) console.log(`Taşınmayan yol öğeleri (önbellek/ayar): ${diger}`);
    const uzun = plan.dosyalar.filter(d => `${plan.ad}/${premiere.MEDYA}/${d.goreli}`.length > 500);
    if (uzun.length) throw new Error(`Yolu 500 karakteri aşan dosya var: ${uzun[0].goreli}`);
    if (kuru) return;

    const e = ayarli().find(x => !x.tur);
    if (!e) throw new Error('Köprü kurulmamış: önce Bridg3 masaüstünde Ayarlar → Köprüyü kur (ya da `kopru kur`) çalıştırın.');
    const istemci = new Istemci(okuJson(path.join(e.kopru, 'ayar.json')), e.kopru);
    const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-premiere-'));
    try {
      const { kok, say } = premiere.paketKur(plan, gecici);
      console.log(`Paket: ${Object.entries(say).map(([t, n]) => `${n} ${{ bag: 'sabit bağlantı', klon: 'klon', sembolik: 'sembolik bağlantı' }[t]}`).join(', ') || 'medya yok'}`);
      const boyutlar = new Map(plan.dosyalar.map(d => [`${plan.ad}/${premiere.MEDYA}/${d.goreli}`, d.boyut]));
      let giden = 0, oncekiAd = null;
      const sonuc = await istemci.dosyaGonder(kime, kok, {
        baglantiIzle: true,
        ilerleme: (j, n, ad) => {
          if (oncekiAd) giden += boyutlar.get(oncekiAd) || 0;
          oncekiAd = ad;
          console.log(`[${String(j + 1).padStart(String(n).length)}/${n}] ${boyut(giden)} / ${boyut(plan.toplam)}  ${ad}`);
        },
      });
      const dogrudan = sonuc.filter(d => d.dogrudan).length;
      console.log(`\nGönderildi: ${sonuc.length} dosya → ${kime} (${dogrudan} doğrudan, ${sonuc.length - dogrudan} sunucu üzerinden).`);
      console.log(`Alıcıda tamamlanınca "${plan.ad} (bu makine).prproj" hazırlanır ve bildirim çıkar.`);
    } finally {
      fs.rmSync(gecici, { recursive: true, force: true });
    }
  },
  // Görev şablonları: gerekenleri karşılayan işçiye görev + dosya; işçi çıktıyı bu cihaza geri gönderir.
  async render(...arg) {
    const s = sablonArgumanlari(arg, ['--hedef', '--istek']);
    if (!s.yol) throw new Error('kullanım: kopru render <dosya|proje> [--hedef otomatik|<cihaz>] [--istek "<metin>"] [--kuru]');
    const ad = path.basename(s.yol), proje = /\.prproj$/i.test(ad);
    if (/\.aep$/i.test(ad)) throw new Error('After Effects projesi medyasıyla paketlenemiyor; Premiere projesini ya da render edilecek dosyayı verin.');
    await sablonGorev(s, {
      gerekenler: proje ? ['ame'] : ['ffmpeg'],
      baslik: `Render: ${ad}`,
      proje,
      metin: ben => [
        proje
          ? `"${ad}" projesini Adobe Media Encoder ile render et. Proje medyasıyla birlikte bu görevle geliyor; tamamlanınca gelen klasöründe "${path.basename(ad, path.extname(ad))} (bu makine)${path.extname(ad)}" hazırlanır (yollar bu makineye göre). Onu kullan.`
          : `"${ad}" dosyasını ffmpeg ile işle. Dosya bu görevle geliyor (görevin ek klasörüne iner).`,
        `İstenen çıktı: ${s.istek || (proje ? 'projenin ana dizisi, H.264 MP4, kaynakla aynı çözünürlük ve kare hızı, yüksek bit hızı' : 'H.264/AAC MP4 (CRF 18, preset slow), kaynakla aynı çözünürlük ve kare hızı')}.`,
        'Girdi henüz gelmediyse gelen_dosyalar / dosya_indir ile bak; büyük dosyalar birkaç dakika sürebilir, gelene kadar bekle.',
        `Bitince çıktıyı dosya_gonder(kime: "${ben}", yol: <çıktı>) ile geri gönder (gorev: bu görevin kimliği); raporda çıktının adını, boyutunu, süresini ve kullandığın ayarları yaz.`,
      ].join('\n'),
    });
  },
  // Dağıtık render (yerel/render-dagit.js). Mac'te çalışır: parçalar geri gelir, ffmpeg ile burada birleşir.
  // --kuru: plan, parça aralıkları, hedefler, JSX ve ffmpeg komutları yazılır; hiçbir şey gönderilmez.
  async 'render-dagit'(...arg) {
    const rd = require('./render-dagit');
    const s = sablonArgumanlari(arg, ['--sekans', '--hedefler', '--son', '--sure', '--fps', '--devam']);
    if (s.devam) return renderDevam(rd, s);
    if (!s.yol || !s.sekans) throw new Error('kullanım: kopru render-dagit <proje.prproj> --sekans <ad> [--hedefler otomatik|Mac,PC1] [--son h264|h265] [--sure SS:DD:SN:KARE] [--fps 25] [--kuru] | --devam <id>');
    if (s.son && !['h264', 'h265'].includes(s.son)) throw new Error('--son h264 ya da h265 olmalı');
    const premiere = require('../mcp/premiere');
    const proje = path.resolve(s.yol);
    const sx = rd.sekanslar(premiere.projeOku(proje).xml), bulunan = sx.find(x => x.ad === s.sekans);
    if (sx.length && !bulunan) console.log(`Uyarı: XML'de "${s.sekans}" adlı sekans bulunamadı (bulunanlar: ${sx.map(x => x.ad).join(', ')}); Premiere'de aranacak.`);
    const tpf = s.fps ? rd.kareTik(s.fps) : bulunan?.tpf || null;
    const kare = tpf && s.sure ? rd.sureKare(s.sure, tpf) : tpf && bulunan?.sonTik ? Math.round(bulunan.sonTik / tpf) : null;

    const { makineler, ben, kaynak } = await renderMakineleri(s, ['premiere', 'ame']);
    const agirlikli = rd.agirliklar(makineler, rd.olcumOku());
    const plan = rd.planla({ makineler: agirlikli, kare, tpf });
    const id = `r${new Date().toISOString().replace(/\D/g, '').slice(2, 14)}`;
    console.log(`Proje: ${proje}\nSekans: ${s.sekans}${tpf ? ` · ${rd.fpsYaz(tpf)} fps (${tpf} tik/kare)` : ' · kare hızı Premiere\'den okunacak'}${kare != null ? ` · ${kare} kare (${rd.sureYaz(kare, tpf)})${s.sure ? '' : ', XML tahmini'}` : ''}`);
    console.log(`Makineler (${kaynak}): ${agirlikli.map(m => `${m.ad} ağırlık ${m.agirlik} (${m.kaynak})`).join(', ')}`);
    console.log(`Beklenen hızlanma (en hızlı tek makineye göre): ×${plan.beklenenHiz}\n\nParçalar (PAYDA=${rd.PAYDA}):`);
    for (const p of plan.parcalar) {
      const ara = p.basKare != null ? ` · kare ${p.basKare}–${p.bitKare} (${p.bitKare - p.basKare} kare, ${rd.sureYaz(p.basKare, tpf)} → ${rd.sureYaz(p.bitKare, tpf)})${p.basTik ? ` · tik ${p.basTik}–${p.bitTik}` : ''}` : '';
      console.log(`  ${p.no}. ${p.makine.padEnd(6)} pay ${p.basPay}–${p.bitPay}${ara} · ${p.makine === ben ? 'yerel (panel klasörüne)' : 'görev + proje paketi'}`);
    }
    console.log(`  ses: ${ben} · tüm sekans, WAV (yerel)`);
    const d = rd.durumOlustur({ id, proje, sekans: s.sekans, plan, son: s.son || null, merkez: ben });
    if (s.kuru) {
      const ornek = plan.parcalar.find(p => p.makine !== ben) || plan.parcalar[0];
      const is = renderIsi(d, ornek, ornek.makine === ben ? proje : '<işçide: (bu makine).prproj>');
      if (ornek.makine !== ben) console.log(`\n--- Görev → ${ornek.makine} (gerekenler: premiere, ame) ---\n${rd.gorevMetni({ is, ben, adProje: path.basename(proje) })}`);
      const ornekIs = { ...is, cikti: `<iş klasörü>/parca-${ornek.no}.mov`, sonuc: `<iş klasörü>/parca-${ornek.no}.sonuc.json`, onayar: `~/.cihaz-koprusu/${rd.ONAYAR.video}` };
      console.log(`\n--- Panelin çalıştıracağı JSX (parça ${ornek.no}) ---\n${rd.jsxUret(ornekIs)}`);
      const ornekD = { ...d, kare: kare ?? 1, tpf: tpf ?? rd.kareTik(25), parcalar: plan.parcalar.map(p => ({ ...p, basKare: p.basKare ?? 0, bitKare: p.bitKare ?? 0, dosya: `parca-${p.no}.mov` })) };
      console.log(`--- Birleştirme (${ben}, ffmpeg) ---\nliste.ffconcat:\n${rd.concatListesi(ornekD)}`);
      console.log(`ffmpeg ${komutYaz(rd.birlestirArgumanlari({ liste: 'liste.ffconcat', ses: 'ses.wav', cikti: `${s.sekans}.${s.son ? 'mp4' : 'mov'}`, son: s.son }))}`);
      console.log(`Denetim: her parça için ffprobe ${komutYaz(rd.kareSayArgumanlari('parca-N.mov'))}`);
      return console.log(`\nDurum dosyası olurdu: ${rd.durumYolu(id)}\n(Deneme: hiçbir şey gönderilmedi.)`);
    }
    if (process.platform !== 'darwin') throw new Error('Birleştirme ffmpeg ister: render-dagit Mac\'te çalıştırılır.');
    rd.durumKaydet(d);
    console.log(`\nİş: ${id} (${rd.durumYolu(id)})`);
    await renderGonder(rd, d);
    console.log(`Parçalar gelince: kopru render-dagit --devam ${id}`);
  },
  // İşçide: is.json'daki parçayı Köprü Render paneline verir, AME bitene kadar bekler.
  async 'render-parca'(...arg) {
    const rd = require('./render-dagit');
    const s = sablonArgumanlari(arg, ['--proje', '--onayar']);
    if (!s.yol || !s.proje) throw new Error('kullanım: kopru render-parca <is.json> --proje <(bu makine).prproj> [--onayar <epr>] [--kuru]');
    const is = okuJson(path.resolve(s.yol));
    if (!is?.id) throw new Error(`İş tanımı okunamadı: ${s.yol}`);
    renderYollari(rd, is, path.dirname(path.resolve(s.yol)), path.resolve(s.proje), s.onayar && path.resolve(s.onayar));
    if (s.kuru) return console.log(rd.jsxUret(is));
    if (!fs.existsSync(is.onayar)) throw new Error(`Hazır ayar yok: ${is.onayar} (AME'den dışa aktarın)`);
    const son = await panelCalistir(rd, is);
    console.log(JSON.stringify(son, null, 1));
    if (son.durum !== 'bitti') throw new Error(son.hata || 'render başarısız');
  },
  // Proxy üretimi (yerel/proxy-dagit.js): ağır medya boştaki işçide proxy'ye çevrilir, özgünün yanına "Proxy/" gelir.
  async proxy(...arg) {
    const px = require('./proxy-dagit'), premiere = require('../mcp/premiere');
    const s = sablonArgumanlari(arg, ['--hedef', '--esik']);
    if (!s.yol) throw new Error('kullanım: kopru proxy <proje.prproj> [--hedef otomatik|<cihaz>] [--esik <MB>] [--kuru]');
    const proje = path.resolve(s.yol), esik = s.esik ? Number(s.esik) * 1e6 : px.ESIK;
    const dosyalar = [], yok = [];
    for (const m of premiere.medyaYollari(premiere.projeOku(proje).xml)) {
      const st = fs.statSync(m.yol, { throwIfNoEntry: false });
      if (st?.isFile()) dosyalar.push({ kaynak: m.yol, goreli: path.basename(m.yol), boyut: st.size }); else yok.push(m.yol);
    }
    const plan = px.proxyPlani(px.agirlariSec(dosyalar, { esik }));
    console.log(`Proje: ${proje}\nMedya: ${dosyalar.length} dosya bu makinede${yok.length ? `, ${yok.length} yok (atlandı)` : ''}; ağır: ${plan.length} (eşik ${boyutYaz(esik)} ya da ham biçim)`);
    for (const p of plan) console.log(`  ${boyutYaz(p.boyut).padStart(9)}  ${p.kaynak}\n             → ${p.hedef}`);
    if (!plan.length) return console.log('Proxy gerektiren dosya yok.');
    const { makineler, ben } = await renderMakineleri({ hedefler: s.hedef, kuru: s.kuru }, ['ame']);
    const isci = makineler.find(m => m.ad !== ben);
    console.log(`Hedef: ${isci ? isci.ad : 'uygun işçi yok'} · gerekenler: AME`);
    if (s.kuru) {
      console.log(`\n--- Görev metni ---\n${px.gorevMetni({ plan, ben, adProje: path.basename(proje) })}`);
      console.log(`\n--- Proxy'ler gelince bağlama JSX'i ---\n${px.proxyJsx(plan, '<iş klasörü>/proxy.sonuc.json')}`);
      return console.log('(Deneme: hiçbir şey gönderilmedi.)');
    }
    throw new Error('Gerçek proxy gönderimi sabahki denemeden sonra açılacak; şimdilik yalnız --kuru.');
  },
  async yaziya(...arg) {
    const s = sablonArgumanlari(arg, ['--hedef', '--dil']);
    if (!s.yol) throw new Error('kullanım: kopru yaziya <ses> [--hedef otomatik|<cihaz>] [--dil tr] [--kuru]');
    const ad = path.basename(s.yol);
    await sablonGorev(s, {
      gerekenler: ['whisper'],
      baslik: `Yazıya dök: ${ad}`,
      metin: ben => [
        `"${ad}" ses/video dosyasını whisper ile yazıya dök. Dosya bu görevle geliyor (görevin ek klasörüne iner).`,
        `Dil: ${s.dil || 'tr'}. Bu makinedeki whisper türünü kullan (Apple Silicon'da mlx_whisper, yoksa whisper.cpp ya da faster-whisper, en son openai-whisper); en büyük uygun modeli seç (large-v3 / large-v3-turbo).`,
        'Girdi henüz gelmediyse gelen_dosyalar / dosya_indir ile bak; gelene kadar bekle.',
        `Çıktı: zaman damgalı .srt ve düz metin .txt. Bitince ikisini de dosya_gonder(kime: "${ben}", yol: <çıktı>) ile geri gönder (gorev: bu görevin kimliği); raporda süreyi, modeli ve whisper türünü yaz.`,
      ].join('\n'),
    });
  },
  // Flow isteği (yerel/flow.js): görev Mac yöneticisine gider, görseller görev eki olur. --kuru görev metnini yazdırır.
  async flow(...arg) {
    const flow = require('./flow');
    const deger = ad => { const i = arg.indexOf(ad); return i >= 0 ? arg[i + 1] : undefined; };
    const gorseller = arg.flatMap((a, i) => (a === '--gorsel' && arg[i + 1] ? [arg[i + 1]] : []));
    const e = ayarli().find(x => !x.tur);
    const ayar = e ? okuJson(path.join(e.kopru, 'ayar.json')) : null;
    const km = (k, d) => mt(ayar, k, d);
    if (!deger('--prompt')) throw new Error(km('makine.flow.cli.kullanim'));
    const h = flow.hazirla({ istem: deger('--prompt'), adet: deger('--adet') ?? 1, model: deger('--model'), gorseller, konu: deger('--konu') }, { ayar });
    console.log(km('makine.flow.cli.ozet', { adet: h.kredi.adet, model: km(`makine.flow.model.${h.kredi.model.replace(/-/g, '_')}`), toplam: h.kredi.toplam, konu: h.klasor, gorsel: h.ekler.length }));
    if (arg.includes('--kuru')) return console.log(`\n${h.baslik}\n${h.metin}\n\n${km('makine.flow.cli.kuru')}`);
    if (!ayar) throw new Error('Köprü kurulmamış: önce Bridg3 masaüstünde Ayarlar → Köprüyü kur (ya da `kopru kur`) çalıştırın.');
    if (!arg.includes('--evet')) {
      if (!process.stdin.isTTY) throw new Error(km('makine.flow.cli.onay_gerekli'));
      const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
      const c = await new Promise(coz => rl.question(km('makine.flow.cli.onay_sor'), x => { rl.close(); coz(x.trim().toUpperCase()); }));
      if (!['EVET', 'YES'].includes(c)) return console.log(km('makine.flow.cli.vazgecildi'));
    }
    const istemci = new Istemci(ayar, e.kopru);
    const r = await flow.gonder({ istem: deger('--prompt'), adet: deger('--adet') ?? 1, model: deger('--model'), gorseller, konu: deger('--konu') }, { ayar, gorevGonder: async o => {
      const { id } = await istemci.gorevGonder({ kime: o.kime, baslik: o.baslik, metin: o.metin });
      try { for (const y of o.ekler) await istemci.dosyaGonder(o.kime, y, { gorev: id }); } catch (x) {
        await istemci.gorevGuncelle(id, 'iptal', `Görsel gönderilemedi: ${x.message}`).catch(() => {});
        throw x;
      }
      return { id };
    } });
    console.log(km('makine.flow.cli.gonderildi', { id: r.id, kime: r.kime, gorsel: r.gorsel }));
  },
  // Kütüphane dosya senkronu (yerel/kutuphane-senkron.js); servis bilinen dosyaları 5 dakikada bir,
  // ev dizininin tamamını saatte bir tarar. Elle "senkron" her zaman tam tarama yapar.
  async kutuphane(alt, ...arg) {
    const senkron = require('./kutuphane-senkron');
    const e = ayarli().find(x => fs.existsSync(path.join(x.kopru, senkron.ESLEME))) || ayarli().find(x => !x.tur);
    if (!e) throw new Error('Köprü kurulmamış: önce Bridg3 masaüstünde Ayarlar → Köprüyü kur (ya da `kopru kur`) çalıştırın.');
    const dizin = e.kopru, ayar = okuJson(path.join(dizin, 'ayar.json'));
    const secenek = ad => { const i = arg.indexOf(ad); return i >= 0 ? arg[i + 1] : undefined; };
    const kisa = y => String(y).split(EV).join('~');
    const gunluk = (...p) => { try { fs.appendFileSync(path.join(dizin, 'servis.log'), `${new Date().toISOString()} ${p.join(' ')}\n`, { mode: 0o600 }); } catch {} };
    const istemci = (yazacak, kullanici = 'yerel') => {
      if (yazacak && !require('../mcp/ekip').ekipVar(ayar)) throw new Error('Ekip anahtarı yok: kayıtlar imzalanamaz.');
      return Object.assign(new Istemci(ayar, dizin), { kutup: { kullanici } });
    };
    const dagilim = l => {
      const m = new Map();
      for (const x of l) m.set(x.kategori || '?', (m.get(x.kategori || '?') || 0) + 1);
      return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr')).map(([k, n]) => `  ${String(n).padStart(5)}  ${k}`).join('\n');
    };
    const anlat = (r, kuru, liste) => {
      if (r.yok) return console.log(`Eşleme dosyası yok: ${kisa(path.join(dizin, senkron.ESLEME))}`);
      if (r.mesgul) return console.log('Başka bir senkron sürüyor; biraz sonra yeniden deneyin.');
      const bas = { degisti: kuru ? 'Güncellenecek' : 'Güncellendi', kayip: 'Kaynak dosyası yok (kayıt korunuyor)', geri: 'Kaynak dosyası geri geldi', bos: 'Boş dosya, atlandı',
        gizli: 'Gizli bilgi kalıbı var, yüklenmedi (yalnız yol)', okunamadi: 'Okunamayan klasör (izin yok)', hata: 'Hata (sonraki turda yeniden denenir)' };
      const grup = t => r.satirlar.filter(x => x.tur === t);
      if (r.tarandi != null) console.log(`Taranan: ${r.tarandi} .md dosyası (hariçler dışında)`);
      if (!['yeni', 'degisti', 'kayip', 'geri', 'hata'].some(t => grup(t).length)) console.log('Değişiklik yok.');
      for (const t of Object.keys(bas)) if (grup(t).length) console.log(`\n${bas[t]} (${grup(t).length}):\n${grup(t).map(x => `  ${kisa(x.metin)}`).join('\n')}`);
      const yeni = grup('yeni');
      if (yeni.length) {
        console.log(`\n${kuru ? 'Eklenecek' : 'Eklendi'} (${yeni.length}), kategoriye göre:\n${dagilim(yeni)}`);
        if (liste) console.log(`\n${yeni.map(x => `  ${kisa(x.metin)}`).join('\n')}`);
        else console.log('  (tek tek görmek için: --liste)');
        if (kuru) console.log(`\nİstemediğin klasörü dışarıda bırakmak için: kopru kutuphane haric ~/<klasör>  (ya da klasör adı: haric <ad>)`);
      }
      if (r.bekleyen && !kuru) console.log(`\nYüklenmeyi bekleyen: ${r.bekleyen} (sonraki turda kaldığı yerden sürer)`);
      if (kuru) console.log('\n(Deneme: hiçbir şey yazılmadı.)');
    };
    if (alt === 'senkron') {
      const kuru = arg.includes('--kuru');
      const r = await senkron.tur({ dizin, istemci: istemci(!kuru), kuru, gunluk, tara: true });
      anlat(r, kuru, arg.includes('--liste'));
      if (r.hatalar) process.exitCode = 1;
      return;
    }
    if (alt === 'ekle') {
      const yol = arg.find((a, i) => !a.startsWith('--') && !['--kategori', '--ad'].includes(arg[i - 1]));
      if (!yol) throw new Error('kullanım: kopru kutuphane ekle <yol> [--kategori K] [--ad A]');
      const r = await senkron.ekle({ dizin, istemci: istemci(true), gunluk }, yol, { kategori: secenek('--kategori') || 'Diğer', ad: secenek('--ad') });
      anlat(r, false, true);
      if (r.hatalar) process.exitCode = 1;
      return;
    }
    if (alt === 'durum') {
      const d = senkron.durum(dizin);
      if (!d) return console.log(`Eşleme dosyası yok: ${kisa(path.join(dizin, senkron.ESLEME))}`);
      const zaman = t => new Date(t).toLocaleString('tr-TR');
      console.log(`Kaynak: ${d.kaynak} dosya, ${d.parca} kayıt${d.bekleyen ? ` (${d.bekleyen} dosya yüklenmeyi bekliyor)` : ''}`);
      console.log(`Son senkron: ${d.son ? `${zaman(d.son.son)} (${d.son.degisiklik} değişiklik${d.son.hatalar ? `, ${d.son.hatalar} hata` : ''})` : 'henüz yok'}`);
      console.log(`Son tam tarama: ${d.son?.tarama ? `${zaman(d.son.tarama)}${d.son.tarandi != null ? ` (${d.son.tarandi} .md)` : ''}` : 'henüz yok'}`);
      console.log(`Kategoriler:\n${dagilim(Object.entries(d.kategoriler).flatMap(([kategori, n]) => Array(n).fill({ kategori })))}`);
      console.log(d.kayip.length ? `Kayıp dosyalar (${d.kayip.length}):\n${d.kayip.map(k => `  ${k.kategori} / ${k.ad} ← ${kisa(k.yol)}`).join('\n')}` : 'Kayıp dosya yok');
      const gizli = d.son?.gizli || [];
      console.log(gizli.length ? `Gizli bilgi kalıbı yüzünden yüklenmeyen (${gizli.length}):\n${gizli.map(y => `  ${kisa(y)}`).join('\n')}` : 'Gizli diye atlanan dosya yok');
      console.log(`Hariç (${d.haric.length}; varsayılanlar dahil, düzenlemek için: kopru kutuphane haric):\n  ${d.haric.join(', ')}`);
      return;
    }
    if (alt === 'haric') {
      // Girdi: "~/…" ya da mutlak yol (o dosya/klasör), "ad" (her düzeyde bu adlı klasör, * joker),
      // "a/b" (art arda klasörler). --kaldir: dosyadaki girdiyi siler; varsayılan girdiyi "!ad" ile kapatır.
      const f = path.join(dizin, senkron.HARIC), liste = okuJson(f, []);
      const yaz = l => { fs.writeFileSync(f + '.tmp', JSON.stringify(l, null, 1) + '\n', { mode: 0o600 }); fs.renameSync(f + '.tmp', f); };
      const kaldir = arg.includes('--kaldir'), girdi = arg.find(a => a !== '--kaldir');
      if (!girdi) {
        const k = senkron.haricKurallari(liste, EV);
        return console.log(`Hariç (${k.girdiler.length}):\n${k.girdiler.map(g => `  ${g}${senkron.VARSAYILAN_HARIC.includes(g) ? '  (varsayılan)' : ''}`).join('\n')}${liste.some(g => String(g).startsWith('!')) ? `\nKapatılan varsayılanlar: ${liste.filter(g => String(g).startsWith('!')).map(g => g.slice(1)).join(', ')}` : ''}\nDosya: ${kisa(f)}`);
      }
      const yolMu = /^[~/.]/.test(girdi) || path.isAbsolute(girdi);
      const deger = yolMu ? kisa(path.resolve(girdi.replace(/^~(?=$|[\\/])/, EV))) : girdi;
      if (kaldir) {
        const yeni = senkron.VARSAYILAN_HARIC.includes(deger) ? [...liste.filter(g => g !== deger), ...(liste.includes(`!${deger}`) ? [] : [`!${deger}`])] : liste.filter(g => g !== deger && kisa(path.resolve(String(g).replace(/^~(?=$|[\\/])/, EV))) !== deger);
        yaz(yeni);
        return console.log(`Hariç listesinden çıkarıldı: ${deger} (sonraki tam taramada yeni dosyalar eklenir)`);
      }
      if (!liste.includes(deger)) yaz([...liste.filter(g => g !== `!${deger}`), ...(senkron.VARSAYILAN_HARIC.includes(deger) ? [] : [deger])]);
      return console.log(`Hariç: ${deger} (bundan sonra yeni dosya diye eklenmez; eşlemede olanlar kalır)`);
    }
    throw new Error('kullanım: kopru kutuphane ekle <yol> [--kategori K] [--ad A] | senkron [--kuru] [--liste] | durum | haric [<yol|ad>] [--kaldir]');
  },
  // Rutinler (sunucu/src/rutin.js): kayıt ekip anahtarıyla imzalanır, işçi doğrular (mcp/ekip.js).
  async rutin(alt, ...arg) {
    const { zamanMetni } = require('../mcp/rutin-ortak');
    const e = ayarli().find(x => !x.tur) || ayarli()[0];
    if (!e) throw new Error('Köprü kurulmamış: önce Bridg3 masaüstünde Ayarlar → Köprüyü kur (ya da `kopru kur`) çalıştırın.');
    const k = new Istemci(okuJson(path.join(e.kopru, 'ayar.json')), e.kopru);
    const secenek = ad => { const i = arg.indexOf(ad); return i >= 0 ? arg[i + 1] : undefined; };
    const zaman = t => (t ? new Date(t).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }) : '-');
    if (alt === 'liste' || !alt) {
      const l = await k.rutinler();
      if (!l.length) return console.log('Rutin yok. Eklemek için: kopru rutin ekle --ad … --metin … --zaman gunluk --saat 09:00');
      for (const r of l) {
        console.log(`${r.id}  ${r.acik ? 'açık ' : 'kapalı'}  ${r.ad}`);
        console.log(`    ${zamanMetni(r.zaman)} (${r.saat_dilimi}) · ${r.kime}${r.model ? ` · ${r.model}` : ''}${r.efor ? ` · ${r.efor}` : ''}${r.onay_iste ? ' · onay ister' : ''}${r.bildir ? '' : ' · bildirimsiz'}`);
        console.log(`    sıradaki: ${r.acik ? zaman(r.sonraki) : '-'}  son: ${zaman(r.son_calisma)}${r.son_durum ? ` (${r.son_durum})` : ''}${r.son_ozet ? ` ${r.son_ozet}` : ''}`);
      }
      return;
    }
    if (alt === 'ekle') {
      const id = secenek('--id');
      const eski = id ? await k.rutin(id) : {};
      const yeni = {
        ad: secenek('--ad'), metin: secenek('--metin'), saat_dilimi: secenek('--dilim'), kime: secenek('--kime'), model: secenek('--model'), efor: secenek('--efor'),
        kutuphane: secenek('--kutuphane')?.split(',').map(s => s.trim()).filter(Boolean),
        bildir: arg.includes('--bildirme') ? false : undefined, onay_iste: arg.includes('--onay') ? true : undefined, acik: arg.includes('--kapali') ? false : undefined,
      };
      if (secenek('--zaman') || secenek('--saat') || secenek('--gun')) yeni.zaman = { ...eski.zaman, tur: secenek('--zaman') || eski.zaman?.tur, saat: secenek('--saat') || eski.zaman?.saat, gun: secenek('--gun') ?? eski.zaman?.gun };
      const r = await k.rutinYaz({ ...eski, ...Object.fromEntries(Object.entries(yeni).filter(([, v]) => v !== undefined)) });
      return console.log(`Rutin ${id ? 'güncellendi' : 'eklendi'}: ${r.id}  sıradaki: ${zaman(r.sonraki)}`);
    }
    if (alt === 'sil' && arg[0]) { await k.rutinSil(arg[0]); return console.log('Rutin silindi.'); }
    if (alt === 'calistir' && arg[0]) { const g = await k.rutinCalistir(arg[0]); return console.log(`Görev oluştu: ${g.id} → ${g.kime}`); }
    throw new Error('kullanım: kopru rutin liste | ekle --ad A --metin M --zaman Z --saat SS:DD [...] | sil <id> | calistir <id>');
  },
  async 'erisim-iste'(...arg) { await require('./uzak-erisim').iste(ana(), arg); },
  async kisayollar(...arg) {
    const e = ayarli()[0];
    if (!e) throw new Error('Köprü kurulmamış: önce Bridg3 masaüstünde Ayarlar → Köprüyü kur (ya da `kopru kur`) çalıştırın.');
    require('./uzak-erisim').kisayollar(ana(), e.kopru, __filename, arg);
  },
  // Görev oturumları servisten ayrıktır ve yeni servis onları sahiplenir; yine de güncellemeyi boş anda yapmak
  // daha az sürpriz demek: çalışan varsa sayısı söylenir, --zorla yoksa yeniden başlatılmaz.
  async 'guvenli-yeniden-baslat'(...arg) {
    const calisan = require('./gorev-oturum').calisanlar(ESLER.map(e => e.kopru));
    if (calisan.length) {
      console.log(km('makine.cli.calisan_oturum', { n: calisan.length }));
      for (const k of calisan) console.log(`  ${k.gorev}  pid ${k.pid}  ${Math.round((Date.now() - k.baslangic) / 60000)} dk  ${k.cwd || ''}`);
      if (!arg.includes('--zorla')) {
        console.log(km('makine.cli.calisan_bekle'));
        process.exitCode = 2;
        return;
      }
    } else console.log(km('makine.cli.calisan_yok'));
    if (WIN) {
      // Yalnız servis node'u durur; kopru-servis.vbs döngüsü 5 sn sonra yeniden açar. Görev oturumlarına dokunulmaz.
      const ps = "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ? { $_.CommandLine -like '*yerel?servis.js*' } | % { Stop-Process -Id $_.ProcessId -Force -EA SilentlyContinue }";
      execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { stdio: 'ignore' });
    } else if (!launchctl('kickstart', '-k', `gui/${uid()}/${ETIKET}`) && !launchctl('bootstrap', `gui/${uid()}`, PLIST)) {
      // kickstart yüklü olmayan servisi başlatamaz ("Mac'i onar" servis düşmüşken de işe yarasın): bootstrap denenir.
      throw new Error(km('makine.cli.yeniden_baslatilamadi'));
    }
    console.log(km('makine.cli.yeniden_baslatildi'));
  },
  async durum() {
    // Windows'ta servis launchd'de değil (process.getuid yok): windowsServisKur'un Başlangıç klasörü yapısına bakılır.
    if (WIN) {
      const s = windowsServisDurumu();
      console.log(km('makine.cli.durum_servis', { durum: km(!s.kurulu ? 'makine.cli.kurulu_degil' : s.calisiyor ? 'makine.cli.calisiyor' : 'makine.cli.calismiyor') }));
    } else {
      const calisiyor = launchctl('print', `gui/${uid()}/${ETIKET}`);
      console.log(km('makine.cli.durum_servis', { durum: km(calisiyor ? 'makine.cli.calisiyor' : 'makine.cli.calismiyor') }));
      if (yerelSunucu()) console.log(km('makine.cli.durum_sunucu', { durum: km(launchctl('print', `gui/${uid()}/${SUNUCU_ETIKET}`) ? 'makine.cli.calisiyor' : 'makine.cli.calismiyor'), adres: okuJson(path.join(SUNUCU_DIZIN, 'ayar.json')).dis_adres }));
    }
    for (const e of ayarli()) {
      const u = okuJson(path.join(e.kopru, 'uzakta.json'), null);
      const ayar = okuJson(path.join(e.kopru, 'ayar.json'));
      console.log(`${ayar.cihaz.padEnd(8)} ${km('makine.cli.durum_satir', { uzakta: u ? km(u.uzakta ? 'makine.cli.evet' : 'makine.cli.hayir') : '?', acil: km(u?.acil ? 'makine.cli.acil_acik' : 'makine.cli.acil_kapali'), yoklama: u ? km('makine.cli.sn_once', { n: Math.round((Date.now() - u.zaman) / 1000) }) : '-' })}`);
    }
  },
  // Bu makinenin bildirim ve komut çıktısı dili (bütün köprü dizinlerine yazılır; servis her işte yeniden okur).
  async dil(deger) {
    if (deger !== undefined) {
      if (!['tr', 'en'].includes(deger)) throw new Error(km('makine.cli.dil_kullanim'));
      ayarlariGuncelle(a => ({ ...a, dil: deger }));
    }
    console.log(km('makine.cli.dil', { dil: makineDili(anaAyar()) }));
  },
  // Salt okuma (kota-oku.js): yerel önbellek/günlük dosyaları; belirteç kullanılmaz.
  async kota(...arg) {
    const ko = require('./kota-oku');
    const k = await ko.oku();
    console.log(arg.includes('--json') ? JSON.stringify(k, null, 2) : ko.tablo(k));
  },
  async vites(...arg) {
    const olcumler = await require('./kota-oku').oku();
    const v = require('./vites');
    const kararlar = v.karar(olcumler, anaAyar());
    console.log(arg.includes('--json') ? JSON.stringify(kararlar, null, 2) : v.tablo(kararlar));
  },
  async ozet(...arg) {
    const go = require('./gunluk-ozet'), e = ayarli().find(x => !x.tur) || ayarli()[0];
    if (!e) throw new Error('Köprü kurulmamış.');
    const ayar = okuJson(path.join(e.kopru, 'ayar.json'), {}), ist = new Istemci(ayar, e.kopru);
    const ozet = await go.uret({ ayar, dizin: e.kopru, depo: ayar.gunluk_ozet_depo || path.resolve(__dirname, '..'), gorevler: (await ist.durum(0).catch(() => ({}))).gorevler || [] });
    console.log(`${ozet.baslik}\n${ozet.metin}`);
    if (arg.includes('--gonder')) console.log(`Telefona gönderildi (görev ${await go.gonder(ist, ozet)}).`);
  },
  async havuz(alt, ...arg) {
    const havuz = require('./havuz'), dagitici = require('./dagitici'), kok = ayarli()[0]?.kopru;
    if (!kok) throw new Error('Köprü kurulmamış.');
    if (alt === 'isci') {
      const adim = arg[0], ad = arg.slice(1).join(' ').trim();
      if (adim === undefined) {
        const kapali = new Set(Array.isArray(anaAyar().havuz_kapali_isciler) ? anaAyar().havuz_kapali_isciler : []);
        for (const isci of dagitici.IS) console.log(`${isci}\t${km(kapali.has(isci) ? 'makine.havuz.isci_kapali' : 'makine.havuz.isci_acik')}`);
        return;
      }
      if (!['kapat', 'ac'].includes(adim) || !ad) throw new Error(km('makine.havuz.isci_kullanim'));
      if (!dagitici.IS.includes(ad)) throw new Error(km('makine.havuz.isci_bilinmiyor', { ad, liste: dagitici.IS.join(', ') }));
      const kapali = new Set(Array.isArray(anaAyar().havuz_kapali_isciler) ? anaAyar().havuz_kapali_isciler : []);
      if (adim === 'kapat') kapali.add(ad); else kapali.delete(ad);
      ayarlariGuncelle(a => ({ ...a, havuz_kapali_isciler: [...kapali] }));
      console.log(km(adim === 'kapat' ? 'makine.havuz.isci_kapatildi' : 'makine.havuz.isci_acildi', { ad }));
      return;
    }
    if (alt === 'ekle') {
      const opts = {}; for (let i = 0; i < arg.length; i++) if (arg[i].startsWith('--')) opts[arg[i].slice(2)] = arg[++i];
      if (!opts.baslik || !opts['metin-dosya']) throw new Error(km('makine.havuz.ekle_kullanim'));
      const kolay = require('./havuz-kolay');
      kolay.kademeDogrula(opts.kademe, km);
      let metin = fs.readFileSync(path.resolve(opts['metin-dosya']), 'utf8');
      let proje = opts.proje ? path.resolve(opts.proje.replace(/^~(?=\/)/, os.homedir())) : undefined;
      if (opts.dal) {
        const depo = kolay.depoYolu(opts.depo);
        const mevcut = kolay.mevcutDalWorktree({ depo, dal: opts.dal });
        proje = kolay.hazirlaDal({ depo, dal: opts.dal, kayitlar: havuz.listele(kok), t: km });
        metin = kolay.gorevMetni(metin, proje, opts.dal, kolay.kuralMetni(depo), { mevcut, t: km });
      }
      if (opts.kime && require('./gizli-isci').gizliListe(anaAyar()).includes(opts.kime)) throw new Error(km('makine.havuz.isci_gizli', { ad: opts.kime }));
      const uyari = kolay.macOcUyarisi(opts.kime, opts.kademe, anaAyar(), km);
      if (uyari) console.warn(uyari);
      const kapaliIsciler = anaAyar().havuz_kapali_isciler;
      if (opts.kime && Array.isArray(kapaliIsciler) && kapaliIsciler.includes(opts.kime)) console.warn(km('makine.havuz.isci_kapali_uyari', { ad: opts.kime }));
      const kayit = havuz.ekle(kok, { baslik: opts.baslik, metin, oncelik: opts.oncelik, kademe: opts.kademe, kime: opts.kime, ...(proje ? { proje } : {}) });
      console.log(`Eklendi: ${kayit.id} ${kayit.baslik}`); return;
    }
    if (alt === 'birlestir') {
      const kolay = require('./havuz-kolay'), depoArg = arg.indexOf('--depo');
      const dal = arg.find(x => !x.startsWith('--'));
      if (!dal) throw new Error(km('makine.havuz.birlestir_kullanim'));
      // Birleştirme yöneticinin işi: işçi çalışma klasöründen (~/<depo>-wt/...) çağrılırsa reddet.
      if (/-wt(\/|$)/.test(process.cwd()) && !arg.includes('--yonetici')) throw new Error('havuz birlestir yalnız yönetici tarafından, ana depodan çalıştırılır.');
      const depo = depoArg >= 0 ? arg[depoArg + 1] : undefined;
      // Uzun git/test çıktısı dosyaya gider; ekranda yalnız özet ve hata satırları kalır.
      const logDizini = path.join(gelenKlasoru(anaAyar()), 'log');
      const logDosyasi = require('../mcp/rapor-ozet').logYolu(`havuz-birlestir-${dal}`, { logDizini });
      try {
        const kayit = havuz.listele(kok).find(x => x.proje && path.basename(x.proje) === dal);
        const r = kolay.birlestir({ dal, depo, kuru: arg.includes('--kuru'), t: km, logDosyasi, baslik: kayit ? kayit.baslik : '' });
        if (r.kuru) {
          console.log(km('makine.havuz.kuru_sonuc', { dal: r.dal, hedef: r.hedefDal, commit: r.commit.slice(0, 12) }));
          if (r.log) console.log(km('makine.havuz.dogrula_log', { yol: r.log }));
          return;
        }
        console.log(km('makine.havuz.birlesik_sonuc', { dal: r.dal, hedef: r.hedefDal, commit: r.commit.slice(0, 12) }));
        if (r.devir && r.devir.hata) console.warn(`Uyarı: DEVIR.md güncellenemedi: ${r.devir.hata}`);
        const dg = kolay.dogrulaGeriAl({ depo, onceki: r.onceki && r.onceki !== r.commit ? r.onceki : null, yaz: console.log, logDosyasi, t: km });
        if (!dg.saglam) { console.error(dg.mesaj); process.exitCode = 1; }
      } catch (e) {
        if (fs.existsSync(logDosyasi)) console.error(km('makine.havuz.dogrula_log', { yol: logDosyasi }));
        throw e;
      }
      return;
    }
    if (alt === 'temizle') {
      const temizleyici = require('./havuz-temizle'), depoArg = arg.indexOf('--depo');
      const depo = depoArg >= 0 ? arg[depoArg + 1] : undefined;
      const r = temizleyici.temizle({ depo: depo || '~/cihaz-koprusu', kuru: arg.includes('--kuru'), kayitlar: havuz.listele(kok), t: km });
      for (const satir of r.sonuc) console.log(satir);
      return;
    }
    if (alt === 'liste') return console.log(JSON.stringify(havuz.listele(kok), null, 2));
    if (alt === 'rapor') {
      const secim = arg.find(x => !x.startsWith('--'));
      if (!secim) throw new Error('kullanım: kopru havuz rapor <id-öneki|dal-adı> [--tam]');
      const hr = require('./havuz-rapor');
      const kayit = hr.sec(havuz.listele(kok), secim);
      const e = ayarli().find(x => (okuJson(path.join(x.kopru, 'ayar.json'), {}).cihaz === kayit.isci) || x.isci === kayit.isci) || ayarli().find(x => !x.tur);
      const istemci = e ? new Istemci(okuJson(path.join(e.kopru, 'ayar.json')), e.kopru) : null;
      const okuma = await hr.gorevRaporuOku(kayit, istemci, km);
      if (okuma.hata) return console.log(okuma.hata);
      const logDizini = path.join(gelenKlasoru(anaAyar()), 'log');
      return console.log(hr.hazirla({ ...kayit, rapor: okuma.rapor }, {
        tam: arg.includes('--tam'), t: km, dil: makineDili(anaAyar()), logDizini,
      }).metin);
    }
    if (alt === 'ozet') {
      const ho = require('./havuz-ozet');
      const krediler = await require('./opencode-kredi').hepsiniOku({ anaDizin: kok }).catch(() => null);
      const ozet = ho.havuzOzet(havuz.listele(kok), undefined, anaAyar().havuz_kapali_isciler, { krediler, gizli: require('./gizli-isci').gizliListe(anaAyar()) });
      return console.log(arg.includes('--json') ? JSON.stringify(ozet, null, 2) : ho.ozetTablo(ozet));
    }
    if (alt === 'iptal') {
      let onek = null, neden = '';
      for (let i = 0; i < arg.length; i++) {
        if (arg[i] === '--neden') neden = arg[++i] || '';
        else if (arg[i].startsWith('--neden=')) neden = arg[i].slice(8);
        else if (!arg[i].startsWith('--') && !onek) onek = arg[i];
      }
      if (!onek) throw new Error('kullanım: kopru havuz iptal <havuz-id-öneki> [--neden metin]');
      const e = ayarli().find(x => !x.tur) || ayarli()[0];
      const istemci = e ? new Istemci(okuJson(path.join(e.kopru, 'ayar.json')), e.kopru) : null;
      const kayit = await havuz.iptal(kok, onek, { neden, istemci });
      console.log(`İptal edildi: ${kayit.id} ${kayit.baslik}`);
      return;
    }
    if (alt === 'planla' || alt === 'dagit') {
      // Ana yuvanın durum yanıtı: cihaz listesi uzak yuvaları (Win-GM, Win-OC) seçmek ve kararlamak için.
      const anaE = ayarli().find(x => !x.tur), istemci = anaE ? new Istemci(okuJson(path.join(anaE.kopru, 'ayar.json')), anaE.kopru) : null;
      const durum = istemci ? await istemci.durum(0, { secim: true }).catch(() => null) : null;
      const kararlar = dagitici.uzakKararlar(require('./kural-e').vitesKararlari(await require('./kota-oku').oku(), anaAyar()), durum?.cihazlar);
      const aktif = [], gorulen = new Set(), bilinenGorevler = new Map();
      for (const e of ayarli()) {
        const ayar = okuJson(path.join(e.kopru, 'ayar.json'), {});
        const isci = dagitici.isciAdi(ayar);
        if (!isci) continue;
        const yuvaDurum = e === anaE ? durum : await new Istemci(ayar, e.kopru).durum(0).catch(() => null);
        for (const g of yuvaDurum?.gorevler || []) {
          if (g?.id && !g.gizli) bilinenGorevler.set(g.id, g);
          if (g.kime === ayar.cihaz && ['alindi', 'basladi', 'suruyor'].includes(g.durum) && !gorulen.has(g.id)) {
            gorulen.add(g.id); aktif.push({ isci, durum: g.durum });
          }
        }
      }
      for (const kayit of havuz.listele(kok).filter(x => x.durum === 'gonderildi' && x.gorevId)) {
        let g = bilinenGorevler.get(kayit.gorevId) || null;
        if (!g) {
          // Hesabın bu makinede yuvası yoksa (yalnız Win-OC ile kalan Mac-OC) görev ana yuvadan sorulur.
          const e = ayarli().find(x => (okuJson(path.join(x.kopru, 'ayar.json'), {}).cihaz === kayit.isci) || x.isci === kayit.isci) || anaE;
          if (!e) continue;
          const ayar = okuJson(path.join(e.kopru, 'ayar.json'), {});
          g = await new Istemci(ayar, e.kopru).gorev(kayit.gorevId).catch(() => null);
        }
        // Görev tarafı bitmiş/reddedilmiş/iptal olmuşsa havuz kaydı aynı sonuca geçer (süre sınırı gibi geçici sebep: bir kez başka işçiye).
        // planla salt önizlemedir: havuz.json yalnız dagit'te eşitlenir.
        if (g && ['bitti', 'reddedildi', 'iptal'].includes(g.durum)) { if (alt === 'dagit') havuz.gorevSonucu(kok, g.id, g.durum, g.sonuc || g.rapor || g.hata || '', { token: g.token || null }); continue; }
        const isci = kayit.isci || kayit.kime;
        if (g && ['alindi', 'basladi', 'suruyor'].includes(g.durum) && !gorulen.has(g.id)) { gorulen.add(g.id); aktif.push({ isci, durum: g.durum }); }
      }
      // Madde 3: kendi kipinde sınır tablosu işçinin sağlayıcısından (roller bağlantıları ve kurulu yuvalar).
      const plan = dagitici.planla(havuz.listele(kok), kararlar, aktif, ((bizimTablo, kendiTablo) => kendiTablo || bizimTablo)({
        'Mac-2': require('./servis-sinirlari').claude,
        'Mac-CX': require('./codex').AZAMI_ESZAMANLI,
        'Mac-OC': Math.max(1, Number(anaAyar().opencode_eszamanli) || require('./opencode-arka').AZAMI_ESZAMANLI),
        'Mac-OC2': Math.max(1, Number(anaAyar().opencode_eszamanli) || require('./opencode-arka').AZAMI_ESZAMANLI),
        'Mac-OR': Math.max(1, Number(anaAyar().opencode_eszamanli) || require('./opencode-arka').AZAMI_ESZAMANLI),
        'Mac-Yerel': 1,
        'Mac-API': require('./api-isci').ESZAMANLI,
        'Mac-GA': require('./ga-isci').ESZAMANLI,
        'Mac-GM': require('./gm-baslat').AZAMI_ESZAMANLI,
      }, KIMLIK.kendiPaketi() ? require('../ortak/roller.cjs').sinirTablosu(require('./esler').saglayiciSinirlari({ claude: require('./servis-sinirlari').claude, ocSinir: () => Math.max(1, Number(anaAyar().opencode_eszamanli) || require('./opencode-arka').AZAMI_ESZAMANLI) }), require('../ortak/roller.cjs').isciListesi()) : null), anaAyar());
      const ozet = x => ({ isci: x.isci, id: x.kayit.id, baslik: x.kayit.baslik, model: x.model || 'varsayılan' });
      if (alt === 'planla') return console.log(JSON.stringify(plan.map(ozet), null, 2));
      // dagit: gönderilenler görev kimliği (gorevId) ve hesapla birlikte yazılır; masaüstü bu çıktıdan
      // "Arka planda çalışıyor" satırlarını açar (masaustu/ana/alt-ajan.js havuzSonucu). Yarıda hata olsa da gidenler yazılır.
      const giden = [];
      try {
        if (!istemci || !durum) throw new Error('Ana köprü yuvasına ulaşılamadı; havuz dağıtılamadı.');
        for (const p of plan) {
          const { yuvaHesabi, yuvaMakinesi } = require('../mcp/istemci');
          const hedef = dagitici.yuvaSec(p.isci, p.kayit, durum.cihazlar, Date.now(), anaAyar().havuz_kapali_isciler);
          if (!hedef) continue;
          const c = (durum.cihazlar || []).find(x => x.ad === hedef);
          const secim = { kime: hedef, hesap: yuvaHesabi(c || { ad: hedef }, durum.kullanim || {}),
            makine: c ? yuvaMakinesi(c) : null, sabit: true, neden: null };
          const g = await istemci.gorevGonder({ kime: hedef, baslik: p.kayit.baslik, metin: p.kayit.metin, proje: p.kayit.proje, gerekenler: p.kayit.gerekenler, model: p.model,
            secim, kaynak: 'havuz' });
          havuz.isaretle(kok, p.kayit.id, 'gonderildi', { gorevId: g.id, isci: p.isci, ...(hedef !== p.isci ? { yuva: hedef } : {}),
            makine: secim.makine || require('../mcp/isci-sec').makineTahmini(hedef) });
          giden.push({ ...ozet(p), ...(hedef !== p.isci ? { yuva: hedef } : {}), model: p.model || null, gorevId: g.id, ...(secim.hesap ? { hesap: secim.hesap } : {}) });
        }
      } finally { console.log(JSON.stringify(giden, null, 2)); }
      return;
    }
    throw new Error('kullanım: kopru havuz ekle|isci|birlestir|temizle|liste|ozet|planla|dagit|iptal');
  },
  // Yönetici devri (yerel/yonetici.js): paket yazılır; mevcut görev yolu (Istemci.gorevGonder + dosyaGonder)
  // ile hedef hesaba gönderilir. Gizli satır varsa ya da paket 40 KB'ı aşarsa gönderilmez.
  async yonetici(alt, ...arg) {
    const yo = require('./yonetici');
    const e0 = ayarli()[0], e = ayarli().find(x => !x.tur);
    const ayar = e0 ? okuJson(path.join(e0.kopru, 'ayar.json'), {}) : {};
    const dizin = path.join(gelenKlasoru(ayar), 'devir'), yok = km('makine.yonetici.yok');
    if (!alt || alt === 'kim') {
      const k = yo.kimOku(dizin);
      return console.log(km('makine.yonetici.kim', { hesap: k.hesap, zaman: k.zaman ? tarihYaz(k.zaman) : yok, not: k.not || yok }));
    }
    if (alt !== 'devret') throw new Error(km('makine.yonetici.kullanim'));
    const secenek = ad => { const i = arg.indexOf(ad); return i >= 0 ? arg[i + 1] : undefined; };
    const kime = secenek('--kime'), notDosya = secenek('--not-dosya'), kuru = arg.includes('--kuru');
    if (!kime || !notDosya) throw new Error(km('makine.yonetici.kullanim'));
    if (!yo.HEDEFLER.includes(kime)) throw new Error(km('makine.yonetici.hedef'));
    if (!fs.existsSync(path.resolve(notDosya))) throw new Error(km('makine.yonetici.not_yok', { yol: notDosya }));
    const kurallarYolu = path.join(dizin, '_yonetici-kurallari.txt');
    if (!fs.existsSync(kurallarYolu)) throw new Error(km('makine.yonetici.kurallar_yok', { yol: kurallarYolu }));
    let gonder;
    if (!kuru) {
      if (!e) throw new Error(km('makine.cli.kurulmamis_kisa'));
      const istemci = new Istemci(okuJson(path.join(e.kopru, 'ayar.json'), {}), e.kopru);
      gonder = async o => {
        const { id } = await istemci.gorevGonder({ kime: o.kime, baslik: o.baslik, metin: o.metin });
        try { await istemci.dosyaGonder(o.kime, o.dosya, { gorev: id }); } catch (h) {
          await istemci.gorevGuncelle(id, 'iptal', `Devir paketi gönderilemedi: ${h.message}`).catch(() => {});
          throw h;
        }
        return { id };
      };
    }
    const r = await yo.devret({ kime, notDosya, kuru, dizin, havuzDizini: e0?.kopru || KIMLIK.veriKoku(EV), depo: path.resolve(__dirname, '..'), gonder });
    console.log(km('makine.yonetici.paket', { yol: r.yol, boyut: boyutYaz(r.boyut) }));
    if (r.hata === 'gizli') { process.exitCode = 1; return console.log(km('makine.yonetici.gizli', { satirlar: r.gizli.join(', ') })); }
    if (r.hata === 'buyuk') { process.exitCode = 1; return console.log(km('makine.yonetici.buyuk', { boyut: boyutYaz(r.boyut), sinir: '40 KB' })); }
    if (r.kuru) return console.log(km('makine.yonetici.kuru'));
    console.log(km('makine.yonetici.gonderildi', { id: r.gorev || '?', kime }));
  },
  async 'win-paket'(...arg) {
    require('./win-paket').calistir(arg, { t: km });
  },
  async 'chrome-mcp'(alt, ...arg) {
    if (alt !== 'kur') throw new Error(km('makine.chrome_mcp.kullanim'));
    const deneme = arg.includes('--deneme') || arg.includes('--kuru');
    const cm = require('./chrome-mcp-ayar');
    const kopruDizini = (ayarli()[0] || ESLER[0]).kopru;
    const sonuclar = cm.kur({ ev: EV, ortam: process.env, kopruDizini, deneme });
    for (const r of sonuclar) {
      const durumMetni = r.durum === 'atlandi'
        ? km('makine.chrome_mcp.atlandi')
        : r.durum === 'var'
        ? km('makine.chrome_mcp.zaten_var')
        : r.durum === 'eklenecek'
          ? km('makine.chrome_mcp.eklenecek')
          : km('makine.chrome_mcp.eklendi', { yedek: r.yedek ? ` (${km('makine.chrome_mcp.yedek', { yol: r.yedek })})` : '' });
      console.log(`${r.istemci.padEnd(10)} (${r.model}) → ${r.dosya}: ${durumMetni}`);
      if (deneme && r.yazilacak) console.log(r.yazilacak);
    }
    if (deneme) console.log(km('makine.chrome_mcp.deneme_not'));
  },
  // İşçi ekle / kaldır (Ayarlar > İşçi ekle). Mantık yerel/isci-ekle.js'te; burada ağ, servis ve yuva listesi bağlanır.
  async 'isci-ekle'(saglayici) {
    if (!saglayici) throw new Error('kullanım: kopru isci-ekle <codex|gemini|opencode|claude-api|gemini-api>');
    const katil = async (ayar, kod) => {
      const y = await fetch(String(ayar.sunucu).replace(/\/+$/, '') + '/makine/katil', {
        method: 'POST', headers: { 'content-type': 'application/json', ...erisimBasliklari({ cf_erisim: ayar.cf_erisim || null }) }, body: JSON.stringify({ kod }),
      });
      const veri = await y.json().catch(() => ({}));
      if (!y.ok) throw new Error(veri.hata || `HTTP ${y.status}`);
      return veri;
    };
    const r = await require('./isci-ekle').ekle(saglayici, { ev: EV, cagir, katil, servisKur, ayarliDizinler: () => ayarli().map(e => e.kopru), log: m => console.log(m) });
    console.log(`Eklendi: ${r.ad}`);
  },
  async 'isci-kaldir'(saglayici) {
    if (!saglayici) throw new Error('kullanım: kopru isci-kaldir <codex|gemini|opencode|claude-api|gemini-api>');
    const r = await require('./isci-ekle').kaldir(saglayici, { ev: EV, servisKur, ayarliDizinler: () => ayarli().map(e => e.kopru), log: m => console.log(m) });
    console.log(r.durum === 'kaldirildi' ? `Kaldırıldı: ${r.ad}` : 'Bu işçi kurulu değil.');
  },
};

const [ad, ...arg] = process.argv.slice(2);
// Yardım: Türkçesi bu dosyanın başındaki açıklama; İngilizcesi sözlükte (makine.cli.yardim).
const yardim = async () => {
  if (makineDili(anaAyar()) === 'en') return console.log(km('makine.cli.yardim'));
  const satirlar = fs.readFileSync(__filename, 'utf8').split(/\r?\n/);
  console.log(satirlar.slice(1, 1 + satirlar.slice(1).findIndex(s => !s.startsWith('//'))).map(s => s.replace(/^\/\/ ?/, '')).join('\n'));
};
// Testler (kanca.test.js) hook tanımını komutu çalıştırmadan yükler.
if (require.main === module) (komutlar[ad] || yardim)(...arg)
  .catch(e => { console.error(km('makine.cli.hata', { mesaj: e.message })); process.exit(1); });
else module.exports = { hookTanimi, winSurecKosulu, winKomutSec };
