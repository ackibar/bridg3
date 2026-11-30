require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
// Kişiye özel kimlikler (ortak/kimlik.cjs) ve kendi kurulumu paketi: bayraksız (bizim kurulum) bütün değerler bugünküyle birebir
// aynı; paket.json'da tur 'kendi' ya da sunucu_modu 'yerel' iken kişiye özel değerler boş. Ağ yok, gerçek ayar/Drive'a yazılmaz:
// her şey geçici dizinde. cloudflared-al.js yalnız sahte fetch ile sınanır (gerçek indirme yalnız derleme betiğinde).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const DEPO = path.resolve(__dirname, '..', '..');
const kimlik = require('../../ortak/kimlik.cjs');

const izler = [];
const gecici = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-kimlik-test-')); izler.push(d); return d; };
test.after(() => { for (const d of izler) fs.rmSync(d, { recursive: true, force: true }); });

// Kimlik ve modül dosyalarının kopyası + paket.json: paketlenmiş ağacın küçük hali.
function agac(paket) {
  const d = gecici();
  fs.mkdirSync(path.join(d, 'ortak'));
  for (const f of ['kimlik.cjs', 'moduller.cjs']) fs.copyFileSync(path.join(DEPO, 'ortak', f), path.join(d, 'ortak', f));
  if (paket !== undefined) fs.writeFileSync(path.join(d, 'paket.json'), JSON.stringify(paket));
  return d;
}

test('bizim kurulum (depoda paket.json yok): bütün kimlikler bugünkü değerler', () => {
  assert.equal(fs.existsSync(path.join(DEPO, 'paket.json')), false);
  assert.equal(kimlik.paketTuru(), null);
  const p = kimlik.paketKimligi();
  assert.equal(p.uygulamaKimligi, 'com.bridg3.app');
  assert.equal(p.servisEtiketi, 'com.bridg3.kopru-servis');
  assert.equal(p.sunucuEtiketi, 'com.bridg3.kopru-sunucu');
  assert.equal(p.userData, null);
  assert.equal(p.masaustuDizini, '.cihaz-koprusu-masaustu');
  assert.equal(p.gunlukKlasoru, 'Bridg3');
  const v = kimlik.veriKimligi({ sunucu: 'https://ornek.example', anahtar: 'x' });
  assert.deepEqual({ ...v.istasyonAdresleri }, { yayin: 'https://yayin-merkezi.example.com', tezgah: 'https://tezgah.example.com' });
  assert.deepEqual([...v.driveEskiKokler], ['Orhan', 'Sema']);
  assert.equal(v.kisiAdi, 'Orhan');
});

test('bizim paket (paket-mac.sh: paket.json var, tur yok) bizim sayılır', () => {
  const d = agac({ surum: '0.1.0', commit: 'abc1234def56', zaman: 1, mimari: 'arm64' });
  assert.equal(kimlik.paketTuru(d), 'bizim');
  assert.equal(kimlik.paketKimligi(d).uygulamaKimligi, 'com.bridg3.app');
  assert.equal(kimlik.veriKimligi(null, d).kisiAdi, 'Orhan');
});

test('kendi kurulumu paketi: ayrı kimlik/userData/klasör/etiket; kişiye özel değerler boş', () => {
  const d = agac({ surum: '0.1.0', tur: 'kendi' });
  assert.equal(kimlik.kendiPaketi(d), true);
  const p = kimlik.paketKimligi(d);
  assert.equal(p.uygulamaKimligi, 'app.bridg3.desktop');
  assert.equal(p.userData, 'Bridg3 Desktop');
  assert.equal(p.masaustuDizini, '.bridg3-masaustu');
  assert.ok(!/com\.bridg3\./.test(JSON.stringify(p)));
  const v = kimlik.veriKimligi({}, d);
  assert.deepEqual({ ...v.istasyonAdresleri }, { yayin: '', tezgah: '' });
  assert.deepEqual([...v.driveEskiKokler], []);
  assert.equal(v.kisiAdi, '');
  assert.ok(!/ornek|Orhan|Sema/.test(JSON.stringify(v)));
});

test('sunucu_modu yerel: veri kimliği boş ama paket kimliği (etiket, userData) değişmez', () => {
  const v = kimlik.veriKimligi({ sunucu_modu: 'yerel' });
  assert.equal(v.kendi, true);
  assert.equal(v.istasyonAdresleri.yayin, '');
  assert.equal(kimlik.paketKimligi().servisEtiketi, 'com.bridg3.kopru-servis');
});

test('ek bölümler: kendi paketinde sunucu_modu yokken de kapalı; bizim ağaçta açık', () => {
  const k = agac({ tur: 'kendi' }), b = agac();
  const mk = require(path.join(k, 'ortak', 'moduller.cjs')), mb = require(path.join(b, 'ortak', 'moduller.cjs'));
  assert.deepEqual(mk.varsayilan({}), { tezgah: false, yayin_merkezi: false, finans: false, premiere: false });
  assert.equal(mk.modulAcik('yayin', {}), false);
  assert.equal(mk.etkin({ moduller: { finans: true } }).finans, true); // kullanıcının açık seçimi yine geçer
  assert.deepEqual(mb.varsayilan({}), { tezgah: true, yayin_merkezi: true, finans: true, premiere: true });
  assert.equal(require('../../ortak/moduller.cjs').modulAcik('premiere', {}), true);
});

test('bizim kurulumdaki sabitler korunur: istasyon adresleri, Windows kimliği, servis plist yolu, Drive okuma sırası', () => {
  assert.equal(require('../ana/istasyon-ym').ADRES, 'https://yayin-merkezi.example.com');
  assert.equal(require('../ana/istasyon-tezgah').ADRES, 'https://tezgah.example.com');
  assert.equal(require('../ana/windows-kimlik').KIMLIK, 'com.bridg3.app');
  const drive = require('../ana/drive');
  assert.deepEqual(drive.ESKI_KOKLER, ['Orhan', 'Sema']);
  const kok = gecici();
  fs.mkdirSync(path.join(kok, 'Bridg3', 'Ortak'), { recursive: true });
  assert.deepEqual(drive.okumaDizinleri(kok).map(y => path.basename(y)), ['Ortak', 'Orhan', 'Sema']);
  const ev = gecici();
  const d = require('../ana/kurulum').kurulumDurumu({ dizin: path.join(ev, '.k'), ev, platform: 'darwin', varMi: f => f.endsWith('com.bridg3.kopru-servis.plist') });
  assert.equal(d.servis, true);
});

test('agacKur --tur kendi: paket.json tur yazar; bilinmeyen tür reddedilir', () => {
  const { agacKur } = require('../paket/agac');
  const kaynak = gecici();
  const yaz = (y, i = 'x') => { fs.mkdirSync(path.dirname(path.join(kaynak, y)), { recursive: true }); fs.writeFileSync(path.join(kaynak, y), i); };
  yaz('masaustu/package.json', '{"version":"9.9.9"}');
  for (const g of ['masaustu/ana/a.js', 'masaustu/arayuz/a.js', 'ortak/a.js', 'mcp/a.js', 'yerel/a.js', 'sunucu/public/a.js', 'sunucu/src/a.js', 'sunucu/sema.sql', 'sunucu/package.json', 'simge/a.png', 'mac-sunucu/a.mjs']) yaz(g);
  for (const p of ['node-pty/package.json', 'node-pty/LICENSE', 'node-pty/lib/i.js', 'node-pty/prebuilds/darwin-arm64/p.node', 'node-pty/prebuilds/darwin-x64/p.node',
    '@xterm/xterm/package.json', '@xterm/xterm/LICENSE', '@xterm/xterm/lib/x.js', '@xterm/xterm/css/x.css', '@xterm/addon-fit/package.json', '@xterm/addon-fit/LICENSE', '@xterm/addon-fit/lib/f.js']) yaz(`masaustu/node_modules/${p}`);
  for (const p of ['ws/package.json', 'ws/LICENSE', 'ws/index.js', 'ws/wrapper.mjs', 'ws/browser.js', 'ws/lib/websocket.js']) yaz(`mac-sunucu/node_modules/${p}`);
  yaz('masaustu/ana/oturum-kategori-sozluk.json', '{}'); yaz('masaustu/ana/oturum-kategori-sozluk-genel.json', '{}');
  const hedefK = path.join(gecici(), 'app'), hedefB = path.join(gecici(), 'app');
  const b = agacKur({ depo: kaynak, hedef: hedefK, commit: 'abc1234def56', simdi: () => 1, mimari: 'x64', tur: 'kendi' });
  assert.deepEqual(b, { surum: '9.9.9', commit: 'abc1234def56', zaman: 1, mimari: 'x64', tur: 'kendi' });
  // Kişiye özel kategori sözlüğü kendi paketine girmez, bizim pakette kalır.
  assert.equal(fs.existsSync(path.join(hedefK, 'masaustu/ana/oturum-kategori-sozluk.json')), false);
  assert.equal(fs.existsSync(path.join(hedefK, 'masaustu/ana/oturum-kategori-sozluk-genel.json')), true);
  agacKur({ depo: kaynak, hedef: hedefB, commit: null, simdi: () => 1, mimari: 'x64' });
  assert.equal(fs.existsSync(path.join(hedefB, 'masaustu/ana/oturum-kategori-sozluk.json')), true);
  assert.throws(() => agacKur({ depo: kaynak, hedef: path.join(gecici(), 'app'), commit: null, tur: 'baska' }), /bilinmeyen paket türü/);
});

test('cloudflared-al: tunel.js tablosuyla indirir ve doğrular (sahte fetch); özet tutmazsa yazmaz', async () => {
  const tunel = require('../ana/tunel');
  const { al } = require('../paket/cloudflared-al');
  // Sahte .tgz: tek "cloudflared" dosyası (ustar).
  const veri = Buffer.from('#!/bin/sh\necho sahte\n');
  const bas = Buffer.alloc(512);
  bas.write('cloudflared', 0); bas.write('0000755\0', 100); bas.write(veri.length.toString(8).padStart(11, '0') + '\0', 124); bas.write('0', 156); bas.write('ustar\0', 257);
  const tar = Buffer.concat([bas, veri, Buffer.alloc(512 - veri.length), Buffer.alloc(1024)]);
  const tgz = zlib.gzipSync(tar);
  const ozet = crypto.createHash('sha256').update(tgz).digest('hex');
  const istenen = [];
  const fetch = async url => { istenen.push(url); return { ok: true, status: 200, arrayBuffer: async () => tgz }; };
  const orijinal = tunel.IKILILER['darwin-arm64'];
  const hedef = path.join(gecici(), 'bin');
  tunel.IKILILER['darwin-arm64'] = { ...orijinal, sha256: ozet };
  try {
    const r = await al({ hedef, mimari: 'arm64', fetch, gunluk: () => {} });
    assert.equal(r.yol, path.join(hedef, 'cloudflared-darwin-arm64'));
    assert.equal(fs.readFileSync(r.yol, 'utf8'), veri.toString());
    assert.equal(istenen[0], `${tunel.KAYNAK}cloudflared-darwin-arm64.tgz`);
  } finally { tunel.IKILILER['darwin-arm64'] = orijinal; }
  const hedef2 = path.join(gecici(), 'bin');
  await assert.rejects(al({ hedef: hedef2, mimari: 'arm64', fetch, gunluk: () => {} }), /ozet_tutmadi/);
  assert.equal(fs.existsSync(path.join(hedef2, 'cloudflared-darwin-arm64')), false);
  await assert.rejects(al({ hedef: hedef2, mimari: 'ppc', fetch }), /desteklenmiyor/);
});

test('oturum kategori sözlüğü: bizim kurulum kişisel sözlüğü kullanır; yalın sözlükte kişiye/projeye özel ad yok', () => {
  const genel = require('../ana/oturum-kategori-sozluk-genel.json');
  assert.deepEqual(genel.kategoriler, ['Diğer']);
  assert.deepEqual(genel.varsayilan, { kategori: 'Diğer', alt_konu: 'Genel' });
  assert.ok(!/Ornekapp|Ornekmarka|Ornekproje|Orhan|Sema/i.test(JSON.stringify(genel)));
  const kisisel = require('../ana/oturum-kategori-sozluk.json');
  assert.deepEqual(require('../ana/oturum-kategori').KATEGORILER ?? kisisel.kategoriler, kisisel.kategoriler);
});

// Aynı Mac'te iki kurulum: durum kökü, gelen klasörü, MCP adları, portlar. Bizim kurulumda değerler bugünküyle birebir.
test('durum kimliği tablosu: bizim eski değerler birebir; kendi hepsi farklı', () => {
  const ev = '/tmp/ev-ornek';
  const b = agac(), bp = agac({ surum: '0.1.0' }), k = agac({ tur: 'kendi' });
  for (const d of [undefined, b, bp]) {
    assert.equal(kimlik.veriKoku(ev, d), path.join(ev, '.cihaz-koprusu'));
    assert.equal(kimlik.sunucuDizini(ev, d), path.join(ev, '.cihaz-koprusu-sunucu'));
    assert.equal(kimlik.kopruDizini('2', ev, d), path.join(ev, '.cihaz-koprusu-2'));
    assert.equal(kimlik.kopruDizini('masaustu', ev, d), path.join(ev, '.cihaz-koprusu-masaustu'));
    assert.equal(kimlik.gelenKlasoru(ev, d), path.join(ev, 'Kopru-Gelen'));
    assert.equal(kimlik.mcpAdi(d), 'cihaz-koprusu');
    assert.equal(kimlik.chromeMcpAdi(d), 'bridg3-chrome');
    assert.deepEqual(kimlik.mcpOrtami(ev, d), {});
    const s = kimlik.durumKimligi(d);
    assert.deepEqual([s.komutAdi, s.yerelPort, s.portSirali, s.sunucuPort, s.dogrudanPort, s.chromeAraci], ['kopru', 47321, false, 8790, 8791, 'acik']);
    assert.equal(kimlik.chromeAraciAcikMi({ chrome_araci: false }, { ev, depo: d, varMi: () => true }), true);
  }
  const bizim = kimlik.durumKimligi(b), kendi = kimlik.durumKimligi(k);
  assert.equal(kimlik.veriKoku(ev, k), path.join(ev, '.bridg3'));
  assert.equal(kimlik.sunucuDizini(ev, k), path.join(ev, '.bridg3-sunucu'));
  assert.equal(kimlik.gelenKlasoru(ev, k), path.join(ev, 'Bridg3-Gelen'));
  assert.equal(kimlik.mcpAdi(k), 'bridg3');
  for (const a of ['kopruOnek', 'gelen', 'mcpAdi', 'komutAdi', 'chromeMcpAdi', 'sunucuPort', 'dogrudanPort']) assert.notEqual(kendi[a], bizim[a], a);
  for (const ek of ['', '2', 'ag', 'sunucu', 'masaustu', 'yerel']) assert.notEqual(kimlik.kopruDizini(ek, ev, k), kimlik.kopruDizini(ek, ev, b));
  assert.equal(kendi.portSirali, true);
  assert.deepEqual(kimlik.mcpOrtami(ev, k), { BRIDG3_VERI_KOKU: path.join(ev, '.bridg3'), BRIDG3_GELEN: path.join(ev, 'Bridg3-Gelen'),
    BRIDG3_DOGRUDAN_PORT: '8793', BRIDG3_MCP_ADI: 'bridg3' });
});

test('sunucu_modu yerel (paketsiz, kaynaktan): durum yolları bizimle aynı kalır', () => {
  assert.equal(kimlik.veriKimligi({ sunucu_modu: 'yerel' }).kendi, true);
  assert.equal(kimlik.veriKoku('/e'), path.join('/e', '.cihaz-koprusu'));
  assert.equal(kimlik.mcpAdi(), 'cihaz-koprusu');
});

test('chrome aracı: kendi paketinde bizim soket varsa kapalı, ayar üstün', () => {
  const k = agac({ tur: 'kendi' }), ev = '/tmp/ev-ornek';
  const sorulan = [];
  const varMi = f => { sorulan.push(f); return true; };
  assert.equal(kimlik.chromeAraciAcikMi({}, { ev, depo: k, varMi }), false);
  assert.equal(sorulan[0], path.join(ev, '.cihaz-koprusu', 'chrome', 'arac.sock'));
  assert.equal(kimlik.chromeAraciAcikMi({}, { ev, depo: k, varMi: () => false }), true);
  assert.equal(kimlik.chromeAraciAcikMi({ chrome_araci: true }, { ev, depo: k, varMi }), true);
  assert.equal(kimlik.chromeAraciAcikMi({ chrome_araci: false }, { ev, depo: k, varMi: () => false }), false);
});

test('mcp/kok.js: ortam üstün, yoksa kimlik (bizim değerler)', () => {
  const kok = require('../../mcp/kok.js');
  assert.equal(kok.veriKoku({}, '/e'), path.join('/e', '.cihaz-koprusu'));
  assert.equal(kok.gelenVarsayilan({}, '/e'), path.join('/e', 'Kopru-Gelen'));
  assert.equal(kok.dogrudanPort({}), 8791);
  assert.equal(kok.mcpAdi({}), 'cihaz-koprusu');
  const env = { BRIDG3_VERI_KOKU: '/e/.bridg3', BRIDG3_GELEN: '/e/Bridg3-Gelen', BRIDG3_DOGRUDAN_PORT: '8793', BRIDG3_MCP_ADI: 'bridg3' };
  assert.deepEqual([kok.veriKoku(env, '/e'), kok.gelenVarsayilan(env, '/e'), kok.dogrudanPort(env), kok.mcpAdi(env)], ['/e/.bridg3', '/e/Bridg3-Gelen', 8793, 'bridg3']);
  // Köprü dizinine kopyalanan MCP kok.js'i ilk kopyalar (istemci.js onu ister).
  assert.equal(require('../../mcp/mcp-kopya.js').MCP_DOSYALARI[0], 'kok.js');
});

test('yerel sunucu portu: sıralı aramada dolu tercihin bir sonrakini alır', async () => {
  const net = require('net');
  const { bosPortBul } = require('../ana/yerel-sunucu.js');
  const dolu = net.createServer();
  await new Promise(r => dolu.listen(0, '127.0.0.1', r));
  const p = dolu.address().port;
  try {
    const bulunan = await bosPortBul({ tercih: p, host: '127.0.0.1', sirali: true });
    assert.ok(bulunan > p && bulunan <= p + 9, String(bulunan));
  } finally { dolu.close(); }
});

test('kendi paketi: bizim-duzen.json süzülür (bize özel işçi/model satırı yok), roller.dogrula ile geçerli, katalog aynı', () => {
  const { KENDI_DONUSUM } = require('../paket/agac');
  const roller = require('../../ortak/roller.cjs');
  const depo = path.join(__dirname, '..', '..');
  const ham = fs.readFileSync(path.join(depo, 'ortak', 'roller-sablon', 'bizim-duzen.json'), 'utf8');
  const metin = KENDI_DONUSUM['ortak/roller-sablon/bizim-duzen.json'](ham, depo);
  assert.doesNotMatch(metin, /mlx-mtp|inkling 2 mini|Mac-GC|Mac-Yerel|Mac-OR/i);
  const o = JSON.parse(metin);
  const d = roller.dogrula(o);
  assert.equal(d.gecerli, true, d.hatalar.join('; '));
  const b = JSON.parse(ham);
  assert.deepEqual(o.kademe_modelleri, b.kademe_modelleri);
  assert.deepEqual(o.ucretsiz_zincir, b.ucretsiz_zincir);
  assert.deepEqual(o.dagitim, { ucuz_once: [] });
});
