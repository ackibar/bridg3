// Telefondan terminal (1. aşama): telefonun imzaladığı komut bu makinede etkileşimsiz bir kabukta
// çalışır, stdout/stderr parça parça sunucuya gider (telefon oradan canlı okur).
//   telefon → sunucu (/t/terminal, yalnız taşır) → servis yoklaması (/cihaz → terminal) → kabuk
// Güvenlik: işi sunucu değil bu makine doğrular (yerel/imza.js): güvenilen telefon, en çok 2 dakikalık
// zaman damgası, tek kullanımlık nonce (niyet id). Niyette hedef cihaz, komut, klasör ve zaman aşımı
// imzalıdır; sunucunun söylediği hiçbir alan kullanılmaz. Komut yalnız makinenin yerel kullanıcısından ya da yöneticiden
// kabul edilir (yerel/yerel-kullanici.js; kullanıcı imzalı niyetten, güven kaydına göre). ayar.terminal_telefon açık değilse
// ("kopru terminal-telefon acik") ya da acil durdurma / acil.kilit varsa istek reddedilir, çalışanlar öldürülür.
// Sınır: terminal komutları telefonların genel saatlik sınırına sayılmaz; kendi sınırı vardır (telefon başına
// saatte 200, denetim.terminalSinirDenetle). Aşılınca yalnız istek reddedilir, acil/kilit asla tetiklenmez.
// Masaüstü (Bridg3 masaüstü, Windows Hello) aynı yoldan gelir: kendi kimliğiyle ayrı bir kaynak sayılır, sınırı da
// kendi kimliğine sayılır. İmzası yerel/imza.js'te (Hello oturum belgesi) doğrulanır.
// Her komut <köprü dizini>/terminal.log'a yazılır (zaman, telefon, komut, çıkış kodu); çıktı yazılmaz.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { StringDecoder } = require('string_decoder');
const imza = require('./imza');
const denetim = require('./denetim');
const yerelKullanici = require('./yerel-kullanici');
const { mt, trMetin, KodluHata, hataDegeri } = require('./dil');

const AZAMI_CIKTI = 1024 * 1024;
const VARSAYILAN_SURE = 10 * 60 * 1000;
const SURE_ALT = 5 * 1000, SURE_UST = 60 * 60 * 1000;
const NIYET_YASI = 2 * 60 * 1000;
const AZAMI_KOMUT = 20000;
const AZAMI_ESZAMANLI = 3;
const SERT_OLDURME_MS = 3000;
const GONDER_MS = 400, NABIZ_MS = 2000, AZAMI_GONDERI = 48 * 1024;
const GUNLUK_SINIRI = 5 * 1024 * 1024;
const ID = /^[0-9a-f]{16,32}$/;

const acikMi = ayar => ayar?.terminal_telefon === true;
// Ret ve bitiş nedeni kodla da gider (nedenKod, sözlükte neden.<kod>): telefon ve masaüstü kendi dilinde gösterir;
// Türkçe metin (neden) eski istemciler ve günlük için kalır.
const neden = (kod, d) => ({ metin: trMetin(`neden.${kod}`, d), kod: d ? { k: `neden.${kod}`, d } : { k: `neden.${kod}` } });

// İmzalı niyet doğrulanır ve döner; geçmezse hata fırlatır. is: sunucunun teslim ettiği { id, niyet, imza }.
function niyetDogrula(dizin, ayar, is) {
  const n = imza.dogrula(dizin, is?.niyet, is?.imza, { turler: ['terminal'], yas: NIYET_YASI, ileri: NIYET_YASI });
  if (is.id && is.id !== n.id) throw new KodluHata('niyet_baska_is');
  if (n.cihaz !== ayar.cihaz) throw new KodluHata('niyet_cihaz');
  if (typeof n.komut !== 'string' || !n.komut.trim() || n.komut.length > AZAMI_KOMUT) throw new KodluHata('komut_gecersiz');
  if (n.cwd != null && typeof n.cwd !== 'string') throw new KodluHata('klasor_gecersiz');
  const sure = Number(n.sure);
  if (!Number.isInteger(sure) || sure < SURE_ALT || sure > SURE_UST) throw new KodluHata('zaman_asimi_gecersiz');
  return n;
}

// Boş ya da "~": ev dizini. Göreli yol kabul edilmez (neye göre olduğu belirsiz).
function klasorBul(cwd) {
  const ham = String(cwd || '').trim();
  if (!ham || ham === '~') return os.homedir();
  const yol = ham.replace(/^~(?=$|[\\/])/, os.homedir());
  if (!path.isAbsolute(yol)) throw new KodluHata('klasor_tam_yol');
  let gercek;
  try { gercek = fs.realpathSync(yol); } catch { throw new KodluHata('dosya_klasor_yok', { yol: ham.slice(0, 300) }); }
  if (!fs.statSync(gercek).isDirectory()) throw new KodluHata('dosya_klasor_degil_ad', { yol: ham.slice(0, 300) });
  return gercek;
}

// Mac'te zsh -lc (giriş kabuğu: PATH kullanıcınınki gibi), Windows'ta powershell -NoProfile.
// PowerShell'e komut -EncodedCommand ile gider (-Command ile aynı; tırnak kaçışı bozulmaz), çıktı UTF-8.
function kabukKomutu(komut, platform = process.platform) {
  if (platform === 'win32') {
    const betik = `[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $OutputEncoding = [Console]::OutputEncoding\n${komut}`;
    return ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(betik, 'utf16le').toString('base64')]];
  }
  const kabuk = ['/bin/zsh', '/bin/bash'].find(k => fs.existsSync(k)) || '/bin/sh';
  return [kabuk, ['-lc', komut]];
}

// Süreç ağacını öldürür: Unix'te süreç grubu (detached ile kendi grubu), Windows'ta taskkill /T.
function agaciOldur(surec, sinyal) {
  if (!surec.pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/PID', String(surec.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => {});
    return;
  }
  try { process.kill(-surec.pid, sinyal); } catch { try { surec.kill(sinyal); } catch {} }
}

// Komutu çalıştırır. cikti(akis, metin): akis 'stdout' | 'stderr' | 'sistem'. bitti({ kod, sinyal, sure,
// kesildi, neden, hata }): neden null (kendisi bitti) | 'durduruldu' | 'zaman_asimi' | 'acil' | 'kapandi'.
// Döner: { pid, durdur(neden), bittiMi() }.
function calistir({ komut, cwd, sureMs = VARSAYILAN_SURE, azami = AZAMI_CIKTI, kabuk = kabukKomutu, cikti = () => {}, bitti = () => {} }) {
  const [dosya, arglar] = kabuk(komut);
  const bas = Date.now();
  const ortam = { ...process.env, TERM: 'dumb', NO_COLOR: '1', CLICOLOR: '0', PAGER: 'cat', GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0' };
  const surec = spawn(dosya, arglar, { cwd, env: ortam, stdio: ['ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true });
  let boyut = 0, kesildi = false, neden = null, hata = null, bitmis = false, sert = null;
  const cozucu = { stdout: new StringDecoder('utf8'), stderr: new StringDecoder('utf8') };
  const al = akis => parca => {
    if (kesildi) return; // süreç sürer, fazlası atılır
    let b = parca;
    if (boyut + b.length > azami) { b = b.subarray(0, azami - boyut); kesildi = true; }
    boyut += b.length;
    const metin = cozucu[akis].write(b);
    if (metin) cikti(akis, metin);
    if (kesildi) cikti('sistem', `\n[çıktı ${Math.round(azami / 1024)} KB sınırında kesildi; komut sürüyor]\n`);
  };
  surec.stdout.on('data', al('stdout'));
  surec.stderr.on('data', al('stderr'));
  function durdur(n = 'durduruldu') {
    if (bitmis || neden) return false;
    neden = n;
    agaciOldur(surec, 'SIGTERM');
    sert = setTimeout(() => agaciOldur(surec, 'SIGKILL'), SERT_OLDURME_MS);
    return true;
  }
  const zaman = setTimeout(() => durdur('zaman_asimi'), sureMs);
  surec.on('error', e => { hata = e.message; });
  surec.on('close', (kod, sinyal) => {
    bitmis = true;
    clearTimeout(zaman); clearTimeout(sert);
    for (const akis of ['stdout', 'stderr']) { const kalan = kesildi ? '' : cozucu[akis].end(); if (kalan) cikti(akis, kalan); }
    bitti({ kod, sinyal, sure: Date.now() - bas, kesildi, neden, hata });
  });
  return { pid: surec.pid, durdur, bittiMi: () => bitmis };
}

// Çıktıyı sunucuya sırayla gönderir: parçalar birleştirilip GONDER_MS'de bir, sessizken NABIZ_MS'de bir
// boş nabız gider. Yanıttaki { durdur } telefonun Durdur'u ya da sunucudaki acil durdurmadır.
// Başarısız gönderi kaybolmaz: sıra numarası sabittir, sonraki turda yeniden denenir (sunucu tekrarı yok sayar).
function akisGonderici(id, gonder, { durdurIstendi = () => {}, gunluk = () => {} } = {}) {
  let sira = 0, bekleyen = [], son = 0, mesgul = false, hataSay = 0;
  const ekle = (akis, veri) => {
    const s = bekleyen[bekleyen.length - 1];
    if (s && s.akis === akis && s.veri.length < AZAMI_GONDERI) s.veri += veri;
    else bekleyen.push({ sira: ++sira, akis, veri });
  };
  async function tur(zorla = false) {
    if (mesgul || (!bekleyen.length && !zorla && Date.now() - son < NABIZ_MS)) return;
    mesgul = true;
    try {
      do {
        let boy = 0;
        const parti = [];
        while (bekleyen.length && (!parti.length || boy + bekleyen[0].veri.length <= AZAMI_GONDERI)) { boy += bekleyen[0].veri.length; parti.push(bekleyen.shift()); }
        try {
          const r = await gonder(`/terminal/${id}/cikti`, { parcalar: parti });
          son = Date.now(); hataSay = 0;
          if (r?.durdur) durdurIstendi(r.acil ? 'acil' : 'durduruldu');
        } catch (e) {
          bekleyen.unshift(...parti);
          if (++hataSay === 1 || hataSay % 20 === 0) gunluk('terminal çıktısı gönderilemedi', id, e.message);
          break;
        }
      } while (bekleyen.length && zorla);
    } finally { mesgul = false; }
  }
  const zamanlayici = setInterval(() => { tur().catch(() => {}); }, GONDER_MS);
  // Son parçalar: en çok birkaç deneme, sonra bırakılır (bitiş durumu yine gönderilir).
  async function kapat() {
    clearInterval(zamanlayici);
    for (let i = 0; i < 5 && (bekleyen.length || mesgul); i++) {
      while (mesgul) await new Promise(r => setTimeout(r, 50));
      await tur(true);
      if (bekleyen.length) await new Promise(r => setTimeout(r, 500));
    }
  }
  return { ekle, kapat, tur };
}

function gunlukYaz(dizin, kayit) {
  const f = path.join(dizin, 'terminal.log');
  try {
    if (fs.existsSync(f) && fs.statSync(f).size > GUNLUK_SINIRI) fs.renameSync(f, `${f}.1`);
    fs.appendFileSync(f, JSON.stringify({ zaman: new Date().toISOString(), ...kayit }) + '\n', { mode: 0o600 });
  } catch {}
}

const BITIS_DURUMU = { durduruldu: 'durduruldu', acil: 'durduruldu', kapandi: 'durduruldu', zaman_asimi: 'zaman_asimi' };
const NEDEN_KODU = { durduruldu: 'komut_durduruldu', acil: 'komut_acil', kapandi: 'komut_kapandi', zaman_asimi: 'komut_zaman_asimi' };

// Servis başına bir tane: çalışan işler, acil ve durdurma burada.
class Terminal {
  // secenek: { gunluk, acilMi(dizin), bildir(baslik, metin), terminalSinirDenetle, yerel(dizin), kabuk, azami }
  // yerel(dizin): makinenin yerel kullanıcısı { kullanici, ad }; servis makinenin ilk köprü dizininden okur.
  constructor(secenek = {}) {
    this.s = { gunluk: () => {}, acilMi: () => false, bildir: denetim.macBildir, terminalSinirDenetle: denetim.terminalSinirDenetle, yerel: yerelKullanici.oku, ...secenek };
    this.isler = new Map(); // id → { dizin, surec, gonderici, n }
  }

  // Yoklama yanıtı (/cihaz): { terminal: [{ id, niyet, imza }], terminalDurdur: [id] }.
  // gonder(yol, govde): sunucuya POST (servis.js cagir). Döner: başlatılan iş sayısı.
  async tur(dizin, ayar, r, { acil = false, gonder }) {
    if (acil || this.s.acilMi(dizin)) this.hepsiniDurdur('acil', dizin);
    for (const id of r?.terminalDurdur || []) { const is = this.isler.get(id); if (is?.dizin === dizin) is.surec.durdur('durduruldu'); }
    let n = 0;
    for (const is of r?.terminal || []) if (await this.baslat(dizin, ayar, is, { acil, gonder })) n++;
    return n;
  }

  // Reddedilen iş sunucuya hata olarak yazılır; döner: false. Başlarsa true.
  async baslat(dizin, ayar, is, { acil = false, gonder }) {
    if (!ID.test(String(is?.id || ''))) { this.s.gunluk('terminal: geçersiz iş kimliği reddedildi'); return false; }
    // r: Türkçe metin ya da neden(kod, d).
    const reddet = async (r, ek = {}) => {
      const metin = typeof r === 'string' ? r : r.metin;
      gunlukYaz(dizin, { olay: 'red', id: is.id, neden: metin, ...ek });
      this.s.gunluk('terminal reddedildi', is.id, metin);
      await gonder(`/terminal/${is.id}/bitti`, { durum: 'hata', neden: metin, ...(typeof r === 'string' ? {} : { nedenKod: r.kod }) }).catch(e => this.s.gunluk('terminal reddi bildirilemedi', is.id, e.message));
      return false;
    };
    if (acil || this.s.acilMi(dizin)) return reddet(neden('acil'));
    if (!acikMi(ayar)) return reddet(neden('terminal_kapali'));
    let n;
    try { n = niyetDogrula(dizin, ayar, is); } catch (e) {
      this.s.bildir(mt(ayar, 'makine.bildirim.gecersiz_terminal'), e.message);
      return reddet(neden('imza_dogrulanamadi', { hata: hataDegeri(e) }));
    }
    const kim = { id: n.id, telefon: n.telefon, kullanici: n.kullanici, cihaz: n.cihaz, komut: n.komut };
    // Başka kullanıcının telefonu: komut çalışmaz; yalnız yerel kullanıcı ya da yönetici.
    const yerel = this.s.yerel(dizin);
    if (!yerelKullanici.yetkili(n.kullanici, yerel)) return reddet(neden('terminal_reddi', { ad: yerel.ad }), kim);
    let cwd;
    try { cwd = klasorBul(n.cwd); } catch (e) { return reddet(e.kod ? { metin: e.message, kod: e.kod } : e.message, kim); }
    if (this.isler.size >= AZAMI_ESZAMANLI) return reddet(neden('terminal_eszamanli', { n: AZAMI_ESZAMANLI }), kim);
    // Ayrı terminal sınırı (telefon başına saatte 200): aşılınca yalnız bu istek reddedilir, acil/kilit yok.
    const sinir = this.s.terminalSinirDenetle(dizin, ayar, n.telefon);
    if (sinir) return reddet({ metin: sinir, kod: denetim.terminalSinirKodu(ayar) }, kim);
    const kaynak = imza.guvenilenler(dizin)[n.telefon];
    this.s.bildir(kaynak?.tur === 'masaustu' ? mt(ayar, 'makine.bildirim.masaustunden_terminal', { ad: kaynak.ad, cihaz: ayar.cihaz })
      : mt(ayar, 'makine.bildirim.telefondan_terminal', { cihaz: ayar.cihaz }), n.komut);

    gunlukYaz(dizin, { olay: 'basladi', ...kim, cwd, sure: n.sure });
    this.s.gunluk('terminal', n.id, cwd);
    let surec;
    const gonderici = akisGonderici(n.id, gonder, { durdurIstendi: neden => surec?.durdur(neden), gunluk: this.s.gunluk });
    await gonder(`/terminal/${n.id}/durum`, { durum: 'calisiyor', cwd }).catch(e => this.s.gunluk('terminal durumu bildirilemedi', n.id, e.message));
    const kayit = { dizin, n, gonderici };
    const acilBekcisi = setInterval(() => { if (this.s.acilMi(dizin)) surec?.durdur('acil'); }, 1000);
    try {
      surec = calistir({
        komut: n.komut, cwd, sureMs: n.sure, kabuk: this.s.kabuk, azami: this.s.azami,
        cikti: (akis, metin) => gonderici.ekle(akis, metin),
        bitti: async s => {
          clearInterval(acilBekcisi);
          this.isler.delete(n.id);
          if (s.hata) gonderici.ekle('sistem', `\n[başlatılamadı: ${s.hata}]\n`);
          await gonderici.kapat();
          const durum = s.neden ? BITIS_DURUMU[s.neden] : s.hata ? 'hata' : 'bitti';
          const kod = s.kod ?? (s.sinyal ? 128 + (os.constants.signals[s.sinyal] || 0) : null);
          gunlukYaz(dizin, { olay: 'bitti', ...kim, cwd, kod, sure: s.sure, durum, kesildi: s.kesildi || undefined });
          this.s.gunluk('terminal bitti', n.id, durum, 'kod', kod);
          await gonder(`/terminal/${n.id}/bitti`, { durum, kod, sure: s.sure, kesildi: s.kesildi, neden: s.neden ? trMetin(`neden.${NEDEN_KODU[s.neden]}`) : s.hata || null, ...(s.neden ? { nedenKod: { k: `neden.${NEDEN_KODU[s.neden]}` } } : {}) })
            .catch(e => this.s.gunluk('terminal bitişi bildirilemedi', n.id, e.message));
          kayit.bitti?.();
        },
      });
    } catch (e) {
      clearInterval(acilBekcisi);
      await gonderici.kapat();
      return reddet(neden('baslatilamadi', { hata: e.message }), kim);
    }
    kayit.surec = surec;
    kayit.bitis = new Promise(r => { kayit.bitti = r; });
    this.isler.set(n.id, kayit);
    return true;
  }

  durdur(id, neden = 'durduruldu') { return !!this.isler.get(id)?.surec.durdur(neden); }

  hepsiniDurdur(neden = 'acil', dizin = null) {
    let n = 0;
    for (const is of this.isler.values()) if (!dizin || is.dizin === dizin) n += is.surec.durdur(neden) ? 1 : 0;
    return n;
  }

  // Testler ve kapanış için: bütün işler bitene kadar bekler.
  bekle() { return Promise.all([...this.isler.values()].map(is => is.bitis)); }
}

module.exports = {
  Terminal, calistir, kabukKomutu, niyetDogrula, klasorBul, akisGonderici, acikMi,
  AZAMI_CIKTI, VARSAYILAN_SURE, SURE_ALT, SURE_UST, NIYET_YASI,
};
