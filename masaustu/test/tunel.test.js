// Kendi sunucun tüneli (ana/tunel.js, ana/tunel-tailscale.js). Gerçek cloudflared/tailscale çalıştırılmaz, internetten
// hiçbir şey indirilmez: süreç, fetch ve CLI çıktıları sahte. Dosyalar yalnız geçici dizinde.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const tunel = require('../ana/tunel');
const ts = require('../ana/tunel-tailscale');

const gecici = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ucs-tunel-'));
const SAHTE_TOKEN = `eyJ${'a'.repeat(60)}SAHTE${'b'.repeat(20)}`;

// Sahte süreç fabrikası: her spawn bir EventEmitter (stdout/stderr ile); çağrılar kayıtta.
function sahteSpawn() {
  const cagrilar = [];
  const fn = (ikili, args, sec) => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
    c.olduruldu = false;
    c.kill = () => { c.olduruldu = true; setImmediate(() => c.emit('exit', null)); };
    cagrilar.push({ ikili, args, sec, c });
    return c;
  };
  return { fn, cagrilar };
}
// Elle ilerleyen zamanlayıcı.
function sahteSaat() {
  let simdi = 0; const isler = [];
  return {
    simdi: () => simdi,
    zamanla: (f, ms) => { const i = { f, t: simdi + ms }; isler.push(i); return i; },
    iptal: i => { const k = isler.indexOf(i); if (k >= 0) isler.splice(k, 1); },
    ilerle(ms) { simdi += ms; for (const i of isler.filter(x => x.t <= simdi)) { isler.splice(isler.indexOf(i), 1); i.f(); } },
    bekleyen: () => isler.map(i => i.t - simdi),
  };
}

const STDERR_HIZLI = `2026-11-17T10:00:00Z INF Requesting new quick Tunnel on trycloudflare.com...
2026-11-17T10:00:01Z INF +--------------------------------------------------------------------------------------------+
2026-11-17T10:00:01Z INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |
2026-11-17T10:00:01Z INF |  https://sakin-deniz-ornek-kelime.trycloudflare.com                                        |
2026-11-17T10:00:01Z INF +--------------------------------------------------------------------------------------------+
2026-11-17T10:00:02Z INF Registered tunnel connection connIndex=0 location=ist01 protocol=quic
`;

test('stderr: hızlı tünel adresi ayıklanır, api.trycloudflare.com alınmaz', () => {
  assert.equal(tunel.adresAyikla(STDERR_HIZLI), 'https://sakin-deniz-ornek-kelime.trycloudflare.com');
  assert.equal(tunel.adresAyikla('ERR failed to request https://api.trycloudflare.com/tunnel'), null);
  assert.equal(tunel.adresAyikla('hiçbir şey yok'), null);
  assert.equal(tunel.baglandiMi(STDERR_HIZLI), true);
  assert.equal(tunel.baglandiMi('INF Starting tunnel'), false);
});

test('argümanlar: hızlıda --url 127.0.0.1 ve --no-autoupdate; kalıcıda token argümanda yok', () => {
  assert.deepEqual(tunel.argumanlar('hizli', 47321), ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:47321']);
  assert.deepEqual(tunel.argumanlar('kalici', 47321), ['tunnel', '--no-autoupdate', 'run']);
  assert.equal(tunel.argumanlar('kapali', 1), null);
  assert.equal(tunel.ikiliAdi('win32', 'x64'), 'cloudflared-win32-x64.exe');
  assert.equal(tunel.ikiliAdi('darwin', 'arm64'), 'cloudflared-darwin-arm64');
  assert.ok(tunel.destekliMi('darwin', 'arm64') && tunel.destekliMi('darwin', 'x64') && tunel.destekliMi('win32', 'x64'));
  assert.equal(tunel.destekliMi('linux', 'x64'), false);
  for (const v of Object.values(tunel.IKILILER)) assert.match(v.sha256, /^[0-9a-f]{64}$/);
});

test('ayar: sunucu_modu yerel değilse her zaman kapalı; yerelde varsayılan hızlı', () => {
  assert.equal(tunel.ayarCoz(undefined).tur, 'kapali');
  assert.equal(tunel.ayarCoz({}).tur, 'kapali');
  assert.equal(tunel.ayarCoz({ tunel: { tur: 'hizli' } }).tur, 'kapali');
  assert.equal(tunel.ayarCoz({ sunucu_modu: 'bulut', tunel: { tur: 'kalici' } }).tur, 'kapali');
  assert.equal(tunel.ayarCoz({ sunucu_modu: 'yerel' }).tur, 'hizli');
  assert.equal(tunel.ayarCoz({ sunucu_modu: 'yerel', tunel: { tur: 'garip' } }).tur, 'hizli');
  assert.equal(tunel.ayarCoz({ sunucu_modu: 'yerel', tunel: { tur: 'tailscale' } }).tur, 'tailscale');
  assert.equal(tunel.ayarCoz({ sunucu_modu: 'yerel', tunel: { tur: 'kapali' } }).tur, 'kapali');
});

test('ayar yoksa hiçbir şey başlamaz, hiçbir şey indirilmez', async () => {
  const sp = sahteSpawn();
  let fetchSayisi = 0;
  const f = async () => { fetchSayisi++; throw new Error('çağrılmamalı'); };
  const d = gecici();
  for (const kopru of [undefined, {}, { tunel: { tur: 'hizli' } }, { sunucu_modu: 'yerel', tunel: { tur: 'kapali' } }]) {
    const r = await tunel.baslat({ port: 47321, ayar: tunel.ayarCoz(kopru), ikiliDizini: d, spawnFn: sp.fn, fetch: f, ts: { cli: '/yok/tailscale', calistir: async () => { throw new Error('çağrılmamalı'); } } });
    assert.equal(r, null);
  }
  assert.equal(sp.cagrilar.length, 0);
  assert.equal(fetchSayisi, 0);
  assert.deepEqual(fs.readdirSync(d), []);
  assert.equal(tunel.adres(), '');
  assert.equal(tunel.durum().durum, 'kapali');
  tunel.durdur();
});

test('süreç: adres yakalanır, çökünce artan beklemeyle yeniden başlar, uzun yaşayınca bekleme sıfırlanır', () => {
  const sp = sahteSpawn(); const saat = sahteSaat();
  const adresler = [], durumlar = [];
  const s = tunel.surecYonet({ ikili: '/sahte/cloudflared', tur: 'hizli', port: 47321, spawnFn: sp.fn, zamanla: saat.zamanla, iptal: saat.iptal, simdi: saat.simdi,
    adresDegisti: a => adresler.push(a), durumDegisti: d => durumlar.push(d) });
  assert.equal(sp.cagrilar.length, 1);
  assert.deepEqual(sp.cagrilar[0].args, ['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:47321']);
  // Satır parça parça gelse de adres bulunur.
  sp.cagrilar[0].c.stderr.emit('data', STDERR_HIZLI.slice(0, 300));
  sp.cagrilar[0].c.stderr.emit('data', STDERR_HIZLI.slice(300));
  assert.equal(s.adres(), 'https://sakin-deniz-ornek-kelime.trycloudflare.com');
  assert.equal(s.durum(), 'acik');
  // Çöküş: adres boşalır, 1 sn sonra yeniden.
  sp.cagrilar[0].c.emit('exit', 1);
  assert.equal(s.adres(), '');
  assert.equal(s.durum(), 'yeniden');
  assert.deepEqual(saat.bekleyen(), [1000]);
  saat.ilerle(1000);
  assert.equal(sp.cagrilar.length, 2);
  sp.cagrilar[1].c.emit('exit', 1);
  assert.deepEqual(saat.bekleyen(), [2000]);
  saat.ilerle(2000);
  sp.cagrilar[2].c.emit('exit', 1);
  assert.deepEqual(saat.bekleyen(), [4000]);
  saat.ilerle(4000);
  // 60 sn'den uzun yaşadı: bekleme 1 sn'ye döner.
  saat.ilerle(61e3);
  sp.cagrilar[3].c.emit('exit', 1);
  assert.deepEqual(saat.bekleyen(), [1000]);
  assert.equal(s.yenidenSayisi(), 4);
  // Bekleme 60 sn'yi geçmez.
  for (let i = 0; i < 10; i++) { saat.ilerle(saat.bekleyen()[0]); sp.cagrilar.at(-1).c.emit('exit', 1); }
  assert.ok(Math.max(...saat.bekleyen()) <= 60e3);
  // durdur: süreç öldürülür, yeniden başlatma yok.
  saat.ilerle(saat.bekleyen()[0]);
  const sonSurec = sp.cagrilar.at(-1).c;
  const sayi = sp.cagrilar.length;
  s.durdur();
  assert.equal(sonSurec.olduruldu, true);
  sonSurec.emit('exit', null);
  assert.deepEqual(saat.bekleyen(), []);
  assert.equal(sp.cagrilar.length, sayi);
  assert.equal(s.durum(), 'kapali');
  assert.ok(adresler.includes('https://sakin-deniz-ornek-kelime.trycloudflare.com'));
  assert.ok(durumlar.includes('yeniden'));
});

test('süreç: error olayı exit gelmese de yeniden başlatır, ikisi birlikte gelirse bir kez sayar', () => {
  const sp = sahteSpawn(); const saat = sahteSaat();
  const s = tunel.surecYonet({ ikili: '/sahte/cloudflared', tur: 'hizli', port: 1, spawnFn: sp.fn, zamanla: saat.zamanla, iptal: saat.iptal, simdi: saat.simdi });
  sp.cagrilar[0].c.emit('error', new Error('ENOENT'));
  sp.cagrilar[0].c.emit('exit', -2);
  assert.equal(s.yenidenSayisi(), 1);
  assert.deepEqual(saat.bekleyen(), [1000]);
  s.durdur();
});

test('kalıcı: token ortamda (TUNNEL_TOKEN), argümanda ve günlükte yok', () => {
  const sp = sahteSpawn(); const saat = sahteSaat();
  const gunluk = [];
  const s = tunel.surecYonet({ ikili: '/sahte/cloudflared', tur: 'kalici', port: 47321, token: SAHTE_TOKEN, adres: 'https://bridg3.ornek.com',
    env: { PATH: '/bin', TUNNEL_TOKEN: 'disaridan-gelen' }, spawnFn: sp.fn, zamanla: saat.zamanla, iptal: saat.iptal, simdi: saat.simdi, gunluk: m => gunluk.push(m) });
  const { args, sec, c } = sp.cagrilar[0];
  assert.equal(sec.env.TUNNEL_TOKEN, SAHTE_TOKEN);
  assert.ok(!args.join(' ').includes(SAHTE_TOKEN));
  // cloudflared token'ı çıktıya yazsa bile günlüğe maskelenir.
  c.stderr.emit('data', `INF config --token ${SAHTE_TOKEN}\nINF TUNNEL_TOKEN=${SAHTE_TOKEN}\nINF bare ${SAHTE_TOKEN}\n`);
  c.stderr.emit('data', 'INF Registered tunnel connection connIndex=0\n');
  assert.equal(s.adres(), 'https://bridg3.ornek.com');
  assert.equal(s.durum(), 'acik');
  c.emit('exit', 1);
  assert.ok(gunluk.length > 3);
  for (const g of gunluk) { assert.ok(!g.includes(SAHTE_TOKEN), g); assert.ok(!g.includes('SAHTE'), g); }
  s.durdur();
  // Hızlı tünelde dışarıdan gelen TUNNEL_TOKEN da sürece geçmez.
  const sp2 = sahteSpawn();
  const h = tunel.surecYonet({ ikili: '/x', tur: 'hizli', port: 1, env: { TUNNEL_TOKEN: 'eski' }, spawnFn: sp2.fn, zamanla: saat.zamanla, iptal: saat.iptal });
  assert.equal(sp2.cagrilar[0].sec.env.TUNNEL_TOKEN, undefined);
  h.durdur();
});

test('temizle: --token, TUNNEL_TOKEN= ve eyJ dizileri maskelenir', () => {
  const s = tunel.temizle(`a --token ${SAHTE_TOKEN} b TUNNEL_TOKEN=xyz c ${SAHTE_TOKEN} d gizli-deger-123`, ['gizli-deger-123']);
  assert.ok(!s.includes(SAHTE_TOKEN) && !s.includes('xyz') && !s.includes('gizli-deger-123'));
});

test('token ve ayar yazma: safeStorage ile şifreli, düz token dosyada yok; hatalar kodlu', () => {
  const d = gecici();
  fs.writeFileSync(path.join(d, 'ayar.json'), JSON.stringify({ sunucu_modu: 'yerel', baska: 1 }));
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: s => Buffer.from([...Buffer.from(s)].map(b => b ^ 0x5a)),
    decryptString: b => Buffer.from([...b].map(x => x ^ 0x5a)).toString(),
  };
  assert.throws(() => tunel.ayarYaz({ ayarDizini: d, yama: { tur: 'garip' }, safeStorage }), /tur_gecersiz/);
  assert.throws(() => tunel.ayarYaz({ ayarDizini: d, yama: { tur: 'kalici' }, safeStorage }), /kalici_eksik/);
  assert.throws(() => tunel.ayarYaz({ ayarDizini: d, yama: { adres: 'ftp://x y' }, safeStorage }), /adres_gecersiz/);
  assert.throws(() => tunel.ayarYaz({ ayarDizini: d, yama: { token: 'kısa' }, safeStorage }), /token_gecersiz/);
  const r = tunel.ayarYaz({ ayarDizini: d, yama: { tur: 'kalici', adres: 'bridg3.ornek.com/', token: `sudo cloudflared service install ${SAHTE_TOKEN}` }, safeStorage });
  assert.deepEqual(r, { tur: 'kalici', adres: 'https://bridg3.ornek.com', tokenVar: true });
  const ham = fs.readFileSync(path.join(d, 'ayar.json'), 'utf8');
  assert.ok(!ham.includes(SAHTE_TOKEN));
  const a = JSON.parse(ham);
  assert.equal(a.baska, 1);
  assert.equal(tunel.tokenCoz(a.tunel, safeStorage), SAHTE_TOKEN);
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(d, 'ayar.json')).mode & 0o777, 0o600);
  // Token verilmeden yalnız tür değişince kayıtlı token kalır.
  tunel.ayarYaz({ ayarDizini: d, yama: { tur: 'hizli' }, safeStorage });
  assert.equal(tunel.ayarCoz(JSON.parse(fs.readFileSync(path.join(d, 'ayar.json'), 'utf8'))).tokenVar, true);
  assert.equal(tunel.tokenAyikla('rastgele metin'), null);
});

// Test içinde kurulan küçük tgz (ustar): gerçek cloudflared değil.
function tgzYap(ad, icerik) {
  const bas = Buffer.alloc(512);
  bas.write(ad, 0); bas.write('0000755\0', 100); bas.write('0000000\0', 108); bas.write('0000000\0', 116);
  bas.write(`${icerik.length.toString(8).padStart(11, '0')}\0`, 124); bas.write('00000000000\0', 136);
  bas.write('0', 156); bas.write('ustar\0', 257); bas.write('00', 263);
  bas.fill(' ', 148, 156);
  let top = 0; for (const b of bas) top += b;
  bas.write(`${top.toString(8).padStart(6, '0')}\0 `, 148);
  const govde = Buffer.concat([icerik, Buffer.alloc((512 - (icerik.length % 512)) % 512)]);
  return zlib.gzipSync(Buffer.concat([bas, govde, Buffer.alloc(1024)]));
}

test('indir: özet tutarsa çıkarılır ve yazılır, tutmazsa dosya bırakılmaz', async () => {
  const icerik = Buffer.from('#!/bin/sh\necho sahte\n');
  const tgz = tgzYap('cloudflared', icerik);
  const sha = crypto.createHash('sha256').update(tgz).digest('hex');
  const istenen = [];
  const f = async url => { istenen.push(url); return { ok: true, status: 200, arrayBuffer: async () => tgz }; };
  const d = gecici();
  const tablo = { 'darwin-arm64': { varlik: 'cloudflared-darwin-arm64.tgz', sha256: sha, tgz: true } };
  const yol = await tunel.indir({ ikiliDizini: d, platform: 'darwin', arch: 'arm64', fetch: f, tablo });
  assert.equal(yol, path.join(d, 'cloudflared-darwin-arm64'));
  assert.deepEqual(fs.readFileSync(yol), icerik);
  assert.equal(istenen[0], `${tunel.KAYNAK}cloudflared-darwin-arm64.tgz`);
  assert.match(istenen[0], /^https:\/\/github\.com\/cloudflare\/cloudflared\/releases\/download\/\d{4}\.\d+\.\d+\//);
  const d2 = gecici();
  await assert.rejects(tunel.indir({ ikiliDizini: d2, platform: 'darwin', arch: 'arm64', fetch: f, tablo: { 'darwin-arm64': { ...tablo['darwin-arm64'], sha256: '0'.repeat(64) } } }), /ozet_tutmadi/);
  assert.deepEqual(fs.readdirSync(d2), []);
  await assert.rejects(tunel.indir({ ikiliDizini: d2, platform: 'linux', arch: 'x64', fetch: f }), /desteklenmiyor/);
  await assert.rejects(tunel.indir({ ikiliDizini: d2, platform: 'darwin', arch: 'arm64', fetch: async () => ({ ok: false, status: 404 }), tablo }), /indirilemedi/);
  const bozuk = Buffer.from('gz değil');
  await assert.rejects(tunel.indir({ ikiliDizini: d2, platform: 'darwin', arch: 'arm64', fetch: async () => ({ ok: true, arrayBuffer: async () => bozuk }),
    tablo: { 'darwin-arm64': { varlik: 'x.tgz', sha256: crypto.createHash('sha256').update(bozuk).digest('hex'), tgz: true } } }), /arsiv_bozuk/);
});

test('ikili: önce paketteki resources/bin, sonra kullanıcı klasörü', () => {
  const kaynak = gecici(), kul = gecici();
  assert.equal(tunel.ikiliBul({ kaynakDizini: kaynak, ikiliDizini: kul, platform: 'darwin', arch: 'arm64' }), null);
  fs.writeFileSync(path.join(kul, 'cloudflared-darwin-arm64'), 'x');
  assert.equal(tunel.ikiliBul({ kaynakDizini: kaynak, ikiliDizini: kul, platform: 'darwin', arch: 'arm64' }), path.join(kul, 'cloudflared-darwin-arm64'));
  fs.mkdirSync(path.join(kaynak, 'bin'));
  fs.writeFileSync(path.join(kaynak, 'bin', 'cloudflared-darwin-arm64'), 'x');
  assert.equal(tunel.ikiliBul({ kaynakDizini: kaynak, ikiliDizini: kul, platform: 'darwin', arch: 'arm64' }), path.join(kaynak, 'bin', 'cloudflared-darwin-arm64'));
});

test('başlat: ikili varsa indirmez; kalıcıya geçerken eski tünel yenisi adres alınca kapanır', async () => {
  const d = gecici();
  fs.writeFileSync(path.join(d, tunel.ikiliAdi('darwin', 'arm64')), 'x');
  const sp = sahteSpawn();
  const adresler = [];
  const f = async () => { throw new Error('indirilmemeli'); };
  const ortak = { port: 47321, ikiliDizini: d, spawnFn: sp.fn, fetch: f, platform: 'darwin', arch: 'arm64', ortam: {}, adresDegisti: a => adresler.push(a) };
  await tunel.baslat({ ...ortak, ayar: { tur: 'hizli', adres: '' } });
  sp.cagrilar[0].c.stderr.emit('data', STDERR_HIZLI);
  assert.equal(tunel.adres(), 'https://sakin-deniz-ornek-kelime.trycloudflare.com');
  await tunel.baslat({ ...ortak, ayar: { tur: 'kalici', adres: 'https://bridg3.ornek.com' }, token: SAHTE_TOKEN });
  assert.equal(sp.cagrilar[0].c.olduruldu, false, 'yeni tünel adres almadan eskisi kapanmaz');
  sp.cagrilar[1].c.stderr.emit('data', 'INF Registered tunnel connection connIndex=0\n');
  assert.equal(tunel.adres(), 'https://bridg3.ornek.com');
  assert.equal(sp.cagrilar[0].c.olduruldu, true);
  assert.equal(adresler.at(-1), 'https://bridg3.ornek.com');
  // Eski sürecin geç gelen çıkışı yeni adresi silmez.
  await new Promise(r => setImmediate(r));
  assert.equal(tunel.adres(), 'https://bridg3.ornek.com');
  // Kalıcı ama token yok: başlamaz.
  const once = sp.cagrilar.length;
  assert.equal(await tunel.baslat({ ...ortak, ayar: { tur: 'kalici', adres: 'https://bridg3.ornek.com' }, token: null }), null);
  assert.equal(tunel.durum().neden, 'kalici_eksik');
  assert.equal(sp.cagrilar.length, once);
  tunel.durdur();
  assert.equal(sp.cagrilar[1].c.olduruldu, true);
  assert.equal(tunel.adres(), '');
});

test('başlat: desteklenmeyen platformda indirme denenmez', async () => {
  let n = 0;
  assert.equal(await tunel.baslat({ port: 1, ayar: { tur: 'hizli' }, ikiliDizini: gecici(), platform: 'linux', arch: 'x64', fetch: async () => { n++; } }), null);
  assert.equal(n, 0);
  assert.equal(tunel.durum().neden, 'desteklenmiyor');
  tunel.durdur();
});

// --- Tailscale (sahte CLI çıktısı; gerçek tailscale çalıştırılmaz) ---

const TS_DURUM = (ek = {}) => JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'mac-1.tail1234.ts.net.', TailscaleIPs: ['100.101.102.103', 'fd7a:115c::1'] }, CertDomains: ['mac-1.tail1234.ts.net'], ...ek });
function sahteCli(cevaplar) {
  const cagrilar = [];
  return {
    cagrilar,
    calistir: async (cli, args) => { cagrilar.push(args.join(' ')); const c = cevaplar(args.join(' ')); return { kod: 0, cikti: '', hata: '', ...c }; },
  };
}

test('tailscale: CLI yolu bulunur (mac uygulaması, PATH, Windows)', () => {
  const mac = '/Applications/Tailscale.app/Contents/MacOS/Tailscale';
  assert.equal(ts.cliBul({ platform: 'darwin', env: { PATH: '/usr/bin' }, varMi: f => f === mac }), mac);
  assert.equal(ts.cliBul({ platform: 'darwin', env: { PATH: '/usr/bin:/opt/homebrew/bin' }, varMi: f => f === '/opt/homebrew/bin/tailscale' }), '/opt/homebrew/bin/tailscale');
  assert.equal(ts.cliBul({ platform: 'win32', env: {}, varMi: f => f === 'C:\\Program Files\\Tailscale\\tailscale.exe' }), 'C:\\Program Files\\Tailscale\\tailscale.exe');
  assert.equal(ts.cliBul({ platform: 'darwin', env: { PATH: '/usr/bin' }, varMi: () => false }), null);
});

test('tailscale: durum çözülür (bağlı, MagicDNS adı, 100.x, https)', () => {
  assert.deepEqual(ts.durumCoz(TS_DURUM()), { bagli: true, ad: 'mac-1.tail1234.ts.net', ip: '100.101.102.103', https: true });
  assert.equal(ts.durumCoz(TS_DURUM({ BackendState: 'Stopped' })).bagli, false);
  assert.equal(ts.durumCoz(TS_DURUM({ CertDomains: null })).https, false);
  assert.equal(ts.durumCoz('bozuk'), null);
});

test('tailscale: kurulu değilse tailscale_yok, hiçbir komut çalışmaz', async () => {
  const cli = sahteCli(() => ({}));
  assert.deepEqual(await ts.ac({ yerelPort: 47321, cli: null, calistir: cli.calistir }), { durum: 'hata', neden: 'tailscale_yok' });
  assert.equal(cli.cagrilar.length, 0);
});

test('tailscale: kapalıysa ve https yoksa açıkça hata; http adres verilmez, serve çalışmaz', async () => {
  const kapali = sahteCli(a => (a === 'status --json' ? { cikti: TS_DURUM({ BackendState: 'NeedsLogin' }) } : {}));
  assert.equal((await ts.ac({ yerelPort: 1, cli: '/ts', calistir: kapali.calistir })).neden, 'tailscale_kapali');
  const httpsYok = sahteCli(a => (a === 'status --json' ? { cikti: TS_DURUM({ CertDomains: [] }) } : {}));
  const r = await ts.ac({ yerelPort: 1, cli: '/ts', calistir: httpsYok.calistir });
  assert.equal(r.durum, 'hata');
  assert.equal(r.neden, 'tailscale_https_yok');
  assert.equal(r.adres, undefined);
  assert.ok(!httpsYok.cagrilar.some(c => c.startsWith('serve --bg')));
  // serve komutu sertifika hatası verirse de https_yok.
  const certHata = sahteCli(a => (a === 'status --json' ? { cikti: TS_DURUM() } : a.startsWith('serve --bg') ? { kod: 1, hata: 'serve: HTTPS cert not enabled for tailnet' } : { cikti: '{}' }));
  assert.equal((await ts.ac({ yerelPort: 1, cli: '/ts', calistir: certHata.calistir })).neden, 'tailscale_https_yok');
});

test('tailscale: boş 443 açılır, adres https://<makine>.ts.net; kapanışta yalnız bizim kayıt geri alınır', async () => {
  const cli = sahteCli(a => (a === 'status --json' ? { cikti: TS_DURUM() } : a === 'serve status --json' ? { cikti: '{}' } : {}));
  const arka = [];
  const r = await ts.ac({ yerelPort: 47321, cli: '/ts', calistir: cli.calistir, arkaPlan: (c, a) => arka.push(a.join(' ')) });
  assert.equal(r.durum, 'acik');
  assert.equal(r.adres, 'https://mac-1.tail1234.ts.net');
  assert.ok(cli.cagrilar.includes('serve --bg --https=443 http://127.0.0.1:47321'));
  r.kapat(); r.kapat();
  assert.deepEqual(arka, ['serve --https=443 off']);
});

test('tailscale: 443 başkasının kaydıysa dokunulmaz, 8443 kullanılır; ikisi de doluysa port_dolu', async () => {
  const baska443 = JSON.stringify({ TCP: { 443: { HTTPS: true } }, Web: { 'mac-1.tail1234.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3000' } } } } });
  const cli = sahteCli(a => (a === 'status --json' ? { cikti: TS_DURUM() } : a === 'serve status --json' ? { cikti: baska443 } : {}));
  const arka = [];
  const r = await ts.ac({ yerelPort: 47321, cli: '/ts', calistir: cli.calistir, arkaPlan: (c, a) => arka.push(a.join(' ')) });
  assert.equal(r.adres, 'https://mac-1.tail1234.ts.net:8443');
  assert.ok(!cli.cagrilar.some(c => c.includes('--https=443 ')));
  r.kapat();
  assert.deepEqual(arka, ['serve --https=8443 off']);
  const ikisi = JSON.stringify({ TCP: { 443: {}, 8443: {} }, Web: {
    'mac-1.tail1234.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3000' } } },
    'mac-1.tail1234.ts.net:8443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:8080' } } } } });
  const cli2 = sahteCli(a => (a === 'status --json' ? { cikti: TS_DURUM() } : a === 'serve status --json' ? { cikti: ikisi } : {}));
  assert.equal((await ts.ac({ yerelPort: 47321, cli: '/ts', calistir: cli2.calistir })).neden, 'tailscale_port_dolu');
  assert.ok(!cli2.cagrilar.some(c => c.startsWith('serve --bg')));
});

test('tailscale: önceki bizim kaydımız yeniden kullanılır (serve tekrar çalışmaz)', async () => {
  const bizim = JSON.stringify({ TCP: { 443: { HTTPS: true } }, Web: { 'mac-1.tail1234.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:47321' } } } } });
  const cli = sahteCli(a => (a === 'status --json' ? { cikti: TS_DURUM() } : a === 'serve status --json' ? { cikti: bizim } : {}));
  const r = await ts.ac({ yerelPort: 47321, cli: '/ts', calistir: cli.calistir, arkaPlan: () => {} });
  assert.equal(r.adres, 'https://mac-1.tail1234.ts.net');
  assert.ok(!cli.cagrilar.some(c => c.startsWith('serve --bg')));
});

test('başlat tailscale: https yoksa adres boş kalır ve durum hata; açılınca tünel adresi olur', async () => {
  const adresler = [];
  const httpsYok = sahteCli(a => (a === 'status --json' ? { cikti: TS_DURUM({ CertDomains: [] }) } : {}));
  await tunel.baslat({ port: 47321, ayar: { tur: 'tailscale' }, adresDegisti: a => adresler.push(a), ts: { cli: '/ts', calistir: httpsYok.calistir, yenidenMs: 1e9 } });
  assert.equal(tunel.durum().durum, 'hata');
  assert.equal(tunel.durum().neden, 'tailscale_https_yok');
  assert.equal(tunel.adres(), '');
  const arka = [];
  const iyi = sahteCli(a => (a === 'status --json' ? { cikti: TS_DURUM() } : a === 'serve status --json' ? { cikti: '{}' } : {}));
  await tunel.baslat({ port: 47321, ayar: { tur: 'tailscale' }, adresDegisti: a => adresler.push(a), ts: { cli: '/ts', calistir: iyi.calistir, arkaPlan: (c, a) => arka.push(a.join(' ')) } });
  assert.equal(tunel.adres(), 'https://mac-1.tail1234.ts.net');
  assert.equal(adresler.at(-1), 'https://mac-1.tail1234.ts.net');
  tunel.durdur();
  assert.deepEqual(arka, ['serve --https=443 off']);
  assert.equal(tunel.adres(), '');
});
