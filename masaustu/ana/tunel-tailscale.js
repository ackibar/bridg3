// Kendi sunucun: "Diğer yollar" altındaki Tailscale seçeneği (tunel.tur 'tailscale'). Tailscale gömülmez, indirilmez:
// kullanıcı kendisi kurar, biz yalnız algılarız. https şart: telefon uygulaması http adrese gidemez, o yüzden http asla
// verilmez; tailscale serve ile https://<makine>.<tailnet>.ts.net adresi alınamazsa durum açıkça "https yok" olur.
//
// Akış: CLI bul → `tailscale status --json` (BackendState Running mi, Self.DNSName, CertDomains) → `tailscale serve status --json`
// ile 443'e bak: boşsa ya da zaten bizim portumuza gidiyorsa `tailscale serve --bg --https=443 http://127.0.0.1:<port>`;
// 443 başka bir şeye ayrılmışsa ona dokunulmaz, 8443 denenir. Kapanışta yalnız kendi açtığımız kayıt geri alınır
// (`tailscale serve --https=<port> off`). calistir(): testte sahte; gerçek komut testte çalışmaz.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');

const INDIRME = 'https://tailscale.com/download';
const PORTLAR = [443, 8443];

function adaylar(platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    const pf = env.ProgramFiles || 'C:\\Program Files';
    return [path.win32.join(pf, 'Tailscale', 'tailscale.exe'), 'C:\\Program Files\\Tailscale\\tailscale.exe'];
  }
  const yol = String(env.PATH || '').split(':').filter(Boolean).map(d => path.join(d, 'tailscale'));
  return platform === 'darwin' ? ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', ...yol] : yol;
}

function cliBul({ platform = process.platform, env = process.env, varMi = f => fs.existsSync(f) } = {}) {
  for (const a of [...new Set(adaylar(platform, env))]) if (varMi(a)) return a;
  return null;
}

// Varsayılan çalıştırıcı: { kod, cikti } (hata fırlatmaz). Zaman aşımı 15 sn.
const calistirVarsayilan = (cli, args) => new Promise(r => {
  execFile(cli, args, { timeout: 15e3, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (e, out, err) => r({ kod: e ? (typeof e.code === 'number' ? e.code : 1) : 0, cikti: String(out || ''), hata: String(err || '') }));
});

// `tailscale status --json` → { bagli, ad, ip, https }. ad: MagicDNS adı (sonundaki nokta atılır); https: CertDomains'te ad var mı.
function durumCoz(metin) {
  let d;
  try { d = JSON.parse(metin); } catch { return null; }
  const self = d?.Self || {};
  const ad = String(self.DNSName || '').replace(/\.$/, '').toLowerCase();
  const ip = (self.TailscaleIPs || []).find(x => /^100\./.test(x)) || '';
  const sertifika = (d.CertDomains || []).map(x => String(x).toLowerCase());
  return { bagli: d.BackendState === 'Running', ad, ip, https: !!ad && sertifika.includes(ad) };
}

// `tailscale serve status --json` içinde <ad>:<port> kaydı: null (boş) | 'bizim' (aynı yerel porta gidiyor) | 'baska'.
function serveDurumu(metin, { ad, port, yerelPort }) {
  let d;
  try { d = JSON.parse(metin || '{}'); } catch { d = {}; }
  const tcp = d?.TCP?.[String(port)];
  const web = d?.Web?.[`${ad}:${port}`];
  if (!tcp && !web) return null;
  const vekiller = Object.values(web?.Handlers || {}).map(h => String(h?.Proxy || '').replace(/\/+$/, ''));
  const hedef = `http://127.0.0.1:${yerelPort}`;
  return vekiller.length && vekiller.every(v => v === hedef || v === `127.0.0.1:${yerelPort}` || v === `http://localhost:${yerelPort}`) ? 'bizim' : 'baska';
}

const httpsAdres = (ad, port) => `https://${ad}${port === 443 ? '' : `:${port}`}`;

// Tailscale yolunu açar. Döner: { durum: 'acik', adres, kapat() } ya da { durum: 'hata', neden } (neden: tailscale_yok |
// tailscale_kapali | tailscale_https_yok | tailscale_port_dolu | tailscale_serve_hata). kapat(): yalnız bizim açtığımız kaydı geri alır.
async function ac({ yerelPort, cli = undefined, calistir = calistirVarsayilan, gunluk = () => {}, platform, env, varMi, arkaPlan = arkaPlanCalistir }) {
  const yol = cli === undefined ? cliBul({ platform, env, varMi }) : cli;
  if (!yol) return { durum: 'hata', neden: 'tailscale_yok' };
  const st = await calistir(yol, ['status', '--json']);
  const d = durumCoz(st.cikti);
  if (!d) return { durum: 'hata', neden: 'tailscale_kapali' };
  if (!d.bagli || !d.ad) return { durum: 'hata', neden: 'tailscale_kapali' };
  if (!d.https) return { durum: 'hata', neden: 'tailscale_https_yok', ad: d.ad, ip: d.ip };
  const ss = await calistir(yol, ['serve', 'status', '--json']);
  for (const port of PORTLAR) {
    const var_ = serveDurumu(ss.cikti, { ad: d.ad, port, yerelPort });
    if (var_ === 'baska') { gunluk(`tailscale ${port} baska bir kayitta, dokunulmadi`); continue; }
    if (var_ === null) {
      const r = await calistir(yol, ['serve', '--bg', `--https=${port}`, `http://127.0.0.1:${yerelPort}`]);
      if (r.kod !== 0) {
        gunluk(`tailscale serve acilmadi ${String(r.hata || r.cikti).trim().slice(0, 200)}`);
        return { durum: 'hata', neden: /https|cert/i.test(r.hata || r.cikti) ? 'tailscale_https_yok' : 'tailscale_serve_hata', ad: d.ad, ip: d.ip };
      }
    }
    // Daha önce bizim açtığımız (aynı yerel port) kayıt da bizimdir: kapanışta geri alınır.
    let kapandi = false;
    return {
      durum: 'acik', adres: httpsAdres(d.ad, port), ad: d.ad, ip: d.ip, port,
      kapat() { if (kapandi) return; kapandi = true; arkaPlan(yol, ['serve', `--https=${port}`, 'off']); },
    };
  }
  return { durum: 'hata', neden: 'tailscale_port_dolu', ad: d.ad, ip: d.ip };
}

// Uygulama kapanırken de bitsin diye ayrık süreç (bekleme yok).
function arkaPlanCalistir(cli, args) {
  try { const c = spawn(cli, args, { detached: true, stdio: 'ignore', windowsHide: true }); c.on('error', () => {}); c.unref(); } catch {}
}

module.exports = { INDIRME, PORTLAR, adaylar, cliBul, durumCoz, serveDurumu, httpsAdres, ac };
