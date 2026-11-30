// İlk kurulum (paketli Bridg3.app): .dmg'den kurulan uygulamanın ilk açılışında köprüye katılma ve kurma ekranının ana süreç tarafı.
// Paketli kip, deponun kökündeki paket.json ile anlaşılır (npm run paket-mac yazar; kaynaktan çalışan uygulamada yoktur).
// Ekran davet kodunu sorar; adımlar mevcut "kopru" komutlarıdır: kopru katil <davet> (makine henüz katılmamışsa), kopru kur
// (kancalar, servis, MCP kopyası) ve claude mcp add-json (kurulum.js kurVeKaydet). Davet kodu kapı anahtarı içerir: yalnız alt sürecin
// argümanına gider, günlüğe, arayüze ya da hata metnine yazılmaz. Disk görüntüsünden ya da karantina kopyasından (App Translocation)
// çalışırken kurulmaz: kanca ve servis yolları uygulamanın içine yazılır, geçici yola yazılmasın.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const kurulum = require('./kurulum');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../../ortak/kimlik.cjs');

const DAVET_AZAMI = 4096;

const paketBilgisi = (depo, fsMod = fs) => { try { return JSON.parse(fsMod.readFileSync(path.join(depo, 'paket.json'), 'utf8')); } catch { return null; } };

// Uygulamanın bulunduğu yer kalıcı mı: /Volumes (bağlı disk görüntüsü) ve App Translocation (rastgele salt okunur kopya) değil.
// Windows: Gezgin zip'i açmadan içinden çalıştırınca uygulama geçici klasöre (%TEMP%\Temp1_<ad>.zip\) açılır; kanca ve servis
// oraya yazılmasın (geçici klasör silinince köprü durur). Temp altındaki her yer uygunsuz sayılır.
const konumKodu = (platform = process.platform) => (platform === 'win32' ? 'konum_win' : 'konum');
function konumUygun(yol) {
  const p = String(yol || '');
  if (/[\\/]AppData[\\/]Local[\\/]Temp[\\/]/i.test(p) || /[\\/]Temp\d+_[^\\/]*\.zip[\\/]/i.test(p) || /^[A-Za-z]:\\Windows\\Temp\\/i.test(p)) return false;
  return !!p && !p.startsWith('/Volumes/') && !p.includes('/AppTranslocation/');
}

// "kopru katil <kod>" satırının tamamı da yapıştırılabilir. Kod: base64url JSON { s: sunucu, c: kod, a: [cihaz adları] }; geçerliyse temiz metin, değilse null.
function davetCoz(girdi) {
  let m = String(girdi ?? '').trim();
  m = m.replace(/^(?:\S*\/)?kopru\s+katil\s+/i, '').trim();
  if (!m || m.length > DAVET_AZAMI || !/^[A-Za-z0-9_-]+$/.test(m)) return null;
  try {
    const d = JSON.parse(Buffer.from(m, 'base64url').toString('utf8'));
    const tamam = typeof d?.s === 'string' && /^https?:\/\//i.test(d.s) && typeof d.c === 'string' && d.c && Array.isArray(d.a) && d.a.length > 0 && d.a.every(a => typeof a === 'string' && a);
    return tamam ? m : null;
  } catch { return null; }
}

// "Var olan Bridg3'üme bağla" (kendi sunucun): 6 rakam ya da bridg3://bagla QR metni. Davet kodundan ayrı yol.
const yerelGirdiMi = girdi => /^\s*\d{3}[\s-]?\d{3}\s*$/.test(String(girdi ?? '')) || /^\s*bridg3:\/\/bagla\?/.test(String(girdi ?? ''));

// Yerel ağdaki Bridg3 sunucusunu bulur, kodu verir, o bilgisayarda "İzin ver" denmesini bekler; gelen makine anahtarını
// köprü ayarına yazar (kopru katil'in yaptığı gibi). Mantık telefonla ortak: sunucu/public/yerel-eslesme.js.
async function yerelKatil({ girdi, depo, dizin, satir = () => {}, ad, yerel, modul }) {
  const m = modul || await import(pathToFileURL(path.join(depo, 'sunucu', 'public', 'yerel-eslesme.js')).href);
  const cihazAd = ad || os.hostname().replace(/\.(local|lan)$/i, '').slice(0, 32);
  const adresler = yerel || require('../../ortak/yerel-ag.cjs').yerelAdresler();
  const durum = () => satir('yerel_bekle', 'adim');
  satir('yerel_ara', 'adim');
  try {
    const qr = m.qrCoz(girdi);
    const r = qr ? await m.qrIleBaglan({ qr, tur: 'bilgisayar', ad: cihazAd, durum })
      : await m.koddanBaglan({ kod: girdi, tur: 'bilgisayar', ad: cihazAd, yerel: adresler, durum });
    const dosya = path.join(dizin, 'ayar.json');
    let eski = {};
    try { eski = JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch {}
    fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
    fs.writeFileSync(dosya, JSON.stringify({ ...eski, sunucu: r.taban, anahtar: r.anahtar, cihaz: r.cihaz, sunucu_parmak: r.sunucu.parmak,
      sunucu_adresler: r.adresler, ...(r.dis ? { dis_adres: r.dis } : {}), gelen: eski.gelen || KIMLIK.gelenKlasoru() }, null, 2), { mode: 0o600 });
    return { tamam: true, cihaz: r.cihaz };
  } catch (e) {
    const kod = `yerel_${e?.kod || 'bulunamadi'}`;
    satir(kod, 'hata');
    return { tamam: false, hata: kod };
  }
}

// Ekranın durumu. gerek: paketli kipte ve köprü bu hesapta tam kurulu değil. node: kurulum için gerçek Node bulundu mu.
function durum({ depo, kurulumOrtami, appYolu, fsMod = fs, nodeBul = kurulum.nodeBul, durumAl = kurulum.kurulumDurumu, zorla = false, platform = process.platform }) {
  const paketli = zorla || !!paketBilgisi(depo, fsMod);
  const d = durumAl(kurulumOrtami);
  return { paketli, gerek: paketli && !d.kurulu, katilmis: d.katilmis, kurulu: d.kurulu, eksik: d.eksik, cihaz: d.cihaz, konumUygun: konumUygun(appYolu), konumKod: konumKodu(platform), node: !!nodeBul(), surum: paketBilgisi(depo, fsMod)?.surum || null };
}

// Katıl (gerekirse) + kur + MCP kaydı. satir(metin, tur): 'adim' | 'cikti' | 'hata'. Döner: { tamam, adimlar, hata? }.
async function calistir({ davet, depo, dizin, env = process.env, node, claude, katilmis, satir = () => {}, calistirici, appYolu, yerelSecenek, platform = process.platform }) {
  if (!konumUygun(appYolu)) { const k = konumKodu(platform); satir(k, 'hata'); return { tamam: false, adimlar: [], hata: k }; }
  if (!node) { satir('node', 'hata'); return { tamam: false, adimlar: [], hata: 'node' }; }
  const adimlar = [];
  if (!katilmis && yerelGirdiMi(davet)) {
    const y = await yerelKatil({ girdi: String(davet).trim(), depo, dizin, satir, ...(yerelSecenek || {}) });
    adimlar.push({ ad: 'yerel', kod: y.tamam ? 0 : 1 });
    if (!y.tamam) return { tamam: false, adimlar, hata: y.hata };
  } else if (!katilmis) {
    const metin = davetCoz(davet);
    if (!metin) { satir('davet', 'hata'); return { tamam: false, adimlar, hata: 'davet' }; }
    satir('katil', 'adim');
    const katilOrtam = { ...env };
    delete katilOrtam.ELECTRON_RUN_AS_NODE;
    const k = await kurulum.calistir(node, [path.join(depo, 'yerel', 'kopru.js'), 'katil', metin], { env: katilOrtam, satir: l => satir(l.split(metin).join('…'), 'cikti'), calistirici });
    adimlar.push({ ad: 'katil', kod: k.kod });
    if (k.kod !== 0) { satir('katil', 'hata'); return { tamam: false, adimlar, hata: 'katil' }; }
  }
  const r = await kurulum.kurVeKaydet({ depo, dizin, env, node, claude, satir, calistirici });
  return { ...r, adimlar: [...adimlar, ...r.adimlar] };
}

// IPC kanalları (ana.js: h = korunan handle sarmalayıcısı). hesap: Hesap 1 (köprü dizini ve CLAUDE_CONFIG_DIR ortamı); aynı anda tek kurulum.
// Deneme örneğinde (BRIDG3_DENEME, duman) ekran hiç çıkmaz ve kurulum çalışmaz: gerçek ayarlara dokunulmaz.
function ipcBagla({ h, depo, kurulumOrtami, ortamAl, hesap, appYolu, deneme, claudeAyar, gonder, yeniden, hata, zorla = false }) {
  const bakis = () => durum({ depo, kurulumOrtami: kurulumOrtami(hesap()), appYolu: appYolu(), zorla });
  let suruyor = false;
  h('ilk-kurulum-durum', () => (deneme() ? { paketli: false, gerek: false } : bakis()));
  h('ilk-kurulum-calistir', async davet => {
    if (deneme()) throw new Error(hata('masaustu.kurulum.deneme'));
    if (suruyor) throw new Error(hata('masaustu.kurulum.suruyor'));
    suruyor = true;
    try {
      const x = hesap();
      const r = await calistir({ davet, depo, dizin: x.kopru, env: ortamAl(x), node: kurulum.nodeBul(), claude: kurulum.claudeBul({ ayar: claudeAyar() }),
        katilmis: durum({ depo, kurulumOrtami: kurulumOrtami(x), appYolu: appYolu(), zorla }).katilmis, appYolu: appYolu(), satir: (metin, tur) => gonder('ilk-kurulum-cikti', { metin, tur }) });
      return { tamam: r.tamam, hata: r.hata || null, durum: bakis() };
    } finally { suruyor = false; }
  });
  h('ilk-kurulum-yeniden-ac', () => { if (deneme()) return false; yeniden(); return true; });
}

module.exports = { paketBilgisi, konumUygun, konumKodu, davetCoz, yerelGirdiMi, yerelKatil, durum, calistir, ipcBagla };
