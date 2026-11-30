// Tailscale üzerinden doğrudan dosya alımı (gönderen: mcp/istemci.js dogrudanGonder).
// Makine başına tek HTTP dinleyici; yalnız bu makinenin Tailscale IPv4 adresinde (100.64.0.0/10)
// DOGRUDAN_PORT'u dinler, asla 0.0.0.0'da. Tailscale yoksa açılmaz; adres değişirse yeniden bağlanır.
// İstek ekip anahtarıyla imzalı olmalı (mcp/ekip.js dogrudanImzala): zaman ±5 dk, aynı imza
// ikinci kez geçmez. İmzasız, yanlış ya da eski istek 404 alır (dinleyicinin varlığı belli olmasın).
// Dosya "kime" cihazının köprü dizinindeki gelen klasörüne istemci.dosyaIndir'le aynı kurallarla
// (gelenYolu) yazılır; akış yazılırken sha256 hesaplanır, tutmazsa dosya silinir.

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { pipeline, Transform } = require('stream');
const { execFile } = require('child_process');
const { gelenKlasoru, gelenYolu, DOGRUDAN_PORT, TAILSCALE_IP } = require('../mcp/istemci');
const { dogrudanGecerli, ekipVar } = require('../mcp/ekip');

const TAZELIK_MS = 5 * 60 * 1000;
const DENETIM_MS = 60 * 1000;
// launchd/Görev Zamanlayıcı PATH'i kısa olabilir: bilinen yerler önce denenir.
const TAILSCALE_YOLLARI = process.platform === 'win32'
  ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe'), 'tailscale']
  : ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale', '/usr/bin/tailscale', 'tailscale'];

const komut = (yol, arg) => new Promise(coz => execFile(yol, arg, { timeout: 5000, windowsHide: true }, (e, cikti) => coz(e ? null : String(cikti))));

// Bu makinenin Tailscale IPv4 adresi; Tailscale kurulu/açık değilse ya da adres bir arayüzde yoksa null.
// Önce ağ arayüzlerinden okunur (Mac utun*, Windows "Tailscale"): Mac'te uygulama içindeki CLI
// launchd'nin temiz ortamında hata veriyor ya da takılıyor. Arayüz adı da aranır ki mobil ağın
// CGNAT (100.64/10) adresi Tailscale sanılmasın.
async function tailscaleAdresi() {
  for (const [ad, liste] of Object.entries(os.networkInterfaces())) {
    if (!/^utun|tailscale/i.test(ad)) continue;
    const a = (liste || []).find(x => x.family === 'IPv4' && TAILSCALE_IP.test(x.address));
    if (a) return a.address;
  }
  for (const yol of TAILSCALE_YOLLARI) {
    if (path.isAbsolute(yol) && !fs.existsSync(yol)) continue;
    const ip = (await komut(yol, ['ip', '-4']))?.split(/\s+/).find(s => TAILSCALE_IP.test(s));
    if (!ip) continue;
    const arayuzde = Object.values(os.networkInterfaces()).flat().some(a => a?.family === 'IPv4' && a.address === ip);
    return arayuzde ? ip : null;
  }
  return null;
}

// İmza bir kez geçer; liste dizinde durur ki servis yeniden başlasa da tekrar kabul edilmesin.
function imzaYeni(dizin, imza) {
  const f = path.join(dizin, 'dogrudan.json');
  let liste = [];
  try { liste = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
  const sinir = Date.now() - 2 * TAZELIK_MS;
  liste = liste.filter(x => x.z > sinir);
  if (liste.some(x => x.i === imza)) return false;
  liste.push({ i: imza, z: Date.now() });
  fs.writeFileSync(f, JSON.stringify(liste), { mode: 0o600 });
  return true;
}

function ustGecerli(u, uzunluk) {
  return u && typeof u === 'object' && typeof u.kimden === 'string' && typeof u.kime === 'string'
    && typeof u.dosya === 'string' && u.dosya.length <= 500 && (u.gorev == null || typeof u.gorev === 'string')
    && Number.isSafeInteger(u.boyut) && u.boyut >= 0 && u.boyut === uzunluk
    && /^[0-9a-f]{64}$/.test(u.sha256 || '') && Number.isFinite(u.zaman);
}

function istekIsle(s, istek, yanit) {
  const yok = () => { yanit.writeHead(404, { 'content-type': 'text/plain', connection: 'close' }); yanit.end('Not found'); };
  const hata = (kod, mesaj) => {
    if (yanit.headersSent) return;
    yanit.writeHead(kod, { 'content-type': 'application/json', connection: 'close' });
    yanit.end(JSON.stringify({ hata: mesaj }));
  };
  if (istek.method !== 'PUT' || istek.url !== '/dosya') return yok();
  let ust;
  try { ust = JSON.parse(Buffer.from(String(istek.headers['x-kopru-ust'] || ''), 'base64url').toString('utf8')); } catch { return yok(); }
  if (!ustGecerli(ust, Number(istek.headers['content-length']))) return yok();
  const dizin = s.dizinler.find(d => s.ayarOku(d)?.cihaz === ust.kime && !s.kapaliMi(d) && !s.acilMi(d));
  const ayar = dizin && s.ayarOku(dizin);
  if (!ayar || !dogrudanGecerli(ayar, ust, String(istek.headers['x-kopru-imza'] || ''))) return yok();
  if (Math.abs(Date.now() - ust.zaman) > TAZELIK_MS || !imzaYeni(dizin, istek.headers['x-kopru-imza'])) return yok();

  // Kimliği doğrulanmış istek: buradan sonra hatalar açıklamasıyla döner.
  const ad = ust.dosya.replace(/\\/g, '/');
  if (ad.split('/').some(p => !p || p.startsWith('.'))) return hata(400, 'dosya yolu geçersiz (boş, ../ ya da gizli parça)');
  let son;
  try { son = gelenYolu(gelenKlasoru(ayar), { kimden: ust.kimden, gorev: ust.gorev, ad, ek: ust.sha256.slice(0, 12) }); }
  catch (e) { return hata(400, e.message); }
  const ozet = crypto.createHash('sha256');
  let gelen = 0, acildi = false;
  const sayac = new Transform({
    transform(p, _, cb) { gelen += p.length; ozet.update(p); cb(gelen > ust.boyut ? new Error('boyut tutmadı') : null, p); },
  });
  const yaz = fs.createWriteStream(son, { flags: 'wx', mode: 0o600 }).once('open', () => { acildi = true; });
  pipeline(istek, sayac, yaz, e => {
    if (!e && gelen !== ust.boyut) e = new Error('boyut tutmadı');
    if (!e && ozet.digest('hex') !== ust.sha256) e = new Error('sha256 tutmadı');
    if (e) {
      // Yalnız bu akışın açtığı dosya silinir (wx yarışında başkasınınki değil).
      if (acildi) fs.rmSync(son, { force: true });
      s.gunluk(dizin, 'doğrudan dosya alınamadı', ust.kimden, ad, e.message);
      return hata(400, e.message);
    }
    s.gunluk(dizin, 'doğrudan dosya alındı', ust.kimden, ad, ust.boyut);
    try { s.alindi?.(dizin, son, { kimden: ust.kimden, kime: ust.kime, ad, gorev: ust.gorev || null, boyut: ust.boyut, durum: 'alindi' }); } catch {}
    yanit.writeHead(200, { 'content-type': 'application/json' });
    yanit.end(JSON.stringify({ ok: true }));
  });
}

// s: { dizinler, ayarOku, kapaliMi, acilMi, gunluk, alindi(dizin, yol, kayit) }
// Döner: { adres() } — dinleyici açıksa Tailscale adresi (sunucuya nabızla bildirilir), değilse null.
function baslat(s) {
  let sunucu = null, adres = null, sonDurum = null;
  const durum = metin => { if (metin !== sonDurum) s.gunluk('doğrudan aktarım:', metin); sonDurum = metin; };
  async function denetle() {
    const ekip = s.dizinler.some(d => ekipVar(s.ayarOku(d)));
    const yeni = ekip ? await tailscaleAdresi() : null;
    if (sunucu && yeni === adres) return;
    if (sunucu) { sunucu.close(); sunucu = null; adres = null; }
    if (!yeni) return durum(ekip ? 'Tailscale adresi yok, dinleyici kapalı' : 'ekip anahtarı yok, dinleyici kapalı');
    const yeniSunucu = http.createServer((istek, yanit) => {
      try { istekIsle(s, istek, yanit); } catch (e) { s.gunluk('doğrudan istek hatası', e.message); try { yanit.destroy(); } catch {} }
    });
    // Büyük dosyalar uzun sürebilir: istek süresi sınırsız, ama 2 dk veri gelmeyen bağlantı kapanır.
    yeniSunucu.requestTimeout = 0;
    yeniSunucu.headersTimeout = 15000;
    yeniSunucu.setTimeout(120000, soket => soket.destroy());
    yeniSunucu.on('error', e => {
      durum(`${yeni}:${DOGRUDAN_PORT} açılamadı (${e.message})`);
      if (sunucu === yeniSunucu) { sunucu = null; adres = null; }
    });
    sunucu = yeniSunucu; adres = yeni;
    yeniSunucu.listen(DOGRUDAN_PORT, yeni, () => durum(`${yeni}:${DOGRUDAN_PORT} dinleniyor`));
  }
  denetle().catch(e => s.gunluk('doğrudan aktarım denetimi', e.message));
  setInterval(() => denetle().catch(e => s.gunluk('doğrudan aktarım denetimi', e.message)), DENETIM_MS).unref();
  return { adres: () => (sunucu?.listening ? adres : null) };
}

module.exports = { baslat, tailscaleAdresi };
