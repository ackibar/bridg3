// Paketli Bridg3.app'in giriş dosyası (paket-mac.sh bunu Contents/Resources/app/index.js olarak koyar, paket-win.sh resources\app\index.js; kaynaktan yükleyen kur-bridg3-mac.sh
// başlatıcısının paketli karşılığı). Ana kod uygulamanın içindeki masaustu/ana/ana.js'tir (kaynak klasörüne bağlı değil). Finder'dan
// açılınca PATH kısadır: claude ve MCP (node) bulunabilsin diye tamamlanır; deneme ortamı değişkenleri sızmaz; çıktı günlüğe de yazılır.
// Sigorta kaynaktaki gibi çalışır (baslatici.js): ana kod 20 sn içinde çökerse son sağlam kopyadan açılır. Paketli kipte duman testi
// çalışmadığı için kopyayı uygulamanın kendisi alır: 20 sn ayakta kalınca kendi ağacı ~/.cihaz-koprusu-masaustu/saglam/<sürüm commit'i>/ altına
// alınır (ana/saglam.js paketKopyasi; node_modules bağ yerine kopyalanır, çünkü uygulama güncellenince bağ boşta kalırdı).
// Yani yeni sürüm açılışta çökerse bir önceki sağlam sürüm açılır.

const fs = require('fs');
const path = require('path');
const os = require('os');

const ev = os.homedir();
const KOK = __dirname; // depo düzeni: KOK/masaustu, KOK/ortak, KOK/yerel, KOK/paket.json
const KAYNAK = path.join(KOK, 'masaustu');
// Klasör adları ortak/kimlik.cjs'ten: bizim paket ~/.cihaz-koprusu-masaustu ve Logs/Bridg3; kendi kurulumu paketi (paket.json tur
// 'kendi') ~/.bridg3-masaustu ve Logs/Bridg3 Desktop. Böylece iki uygulama aynı Mac'te birbirinin sağlam kopyasına düşmez.
const KIMLIK = require(path.join(KOK, 'ortak', 'kimlik.cjs')).paketKimligi(KOK);
// Windows (paket-win.sh): günlük %LOCALAPPDATA%\<günlük klasörü>\Logs; PATH ayırıcısı ';' ve Explorer'dan açılınca PATH tamdır,
// yalnız Claude'un yerel kurulumu (~\.local\bin), npm genel klasörü ve Node'un varsayılan yeri öne eklenir.
const WIN = process.platform === 'win32';
const yerelVeri = process.env.LOCALAPPDATA || path.join(ev, 'AppData', 'Local');
const GUNLUK = WIN ? path.join(yerelVeri, KIMLIK.gunlukKlasoru, 'Logs', 'masaustu-calisma.log')
  : path.join(ev, 'Library', 'Logs', KIMLIK.gunlukKlasoru, 'masaustu-calisma.log');
const DURUM = path.join(ev, KIMLIK.masaustuDizini);

if (WIN) {
  const ek = [path.join(ev, '.local', 'bin'), process.env.APPDATA && path.join(process.env.APPDATA, 'npm'), path.join(process.env.ProgramFiles || 'C:\\Program Files', 'nodejs')];
  process.env.PATH = [...new Set([...ek, ...(process.env.PATH || '').split(path.delimiter)].filter(Boolean))].join(path.delimiter);
} else process.env.PATH = [...new Set([path.join(ev, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', ...(process.env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin').split(':')])].join(':');
for (const k of ['ELECTRON_RUN_AS_NODE', 'KOPRU_DIZIN', 'KOPRU_DIZIN_2', 'CLAUDE_CONFIG_DIR', 'BRIDG3_PROFIL', 'BRIDG3_KANCASIZ', 'BRIDG3_DENEME', 'BRIDG3_USERDATA', 'BRIDG3_DUMAN', 'BRIDG3_DUMAN_BEKLENEN', 'BRIDG3_ILK_KURULUM']) delete process.env[k];
try {
  fs.mkdirSync(path.dirname(GUNLUK), { recursive: true });
  const akis = fs.createWriteStream(GUNLUK, { flags: 'a' });
  for (const s of [process.stdout, process.stderr]) { const yaz = s.write.bind(s); s.write = (p, ...a) => { akis.write(p); return yaz(p, ...a); }; }
} catch {}

require('./baslatici').baslat({
  electron: require('electron'), kaynak: KAYNAK, durumDizini: DURUM,
  saglamAl: () => require(path.join(KAYNAK, 'ana', 'saglam')).paketKopyasi({ depo: KOK, kok: path.join(DURUM, 'saglam') }),
});
