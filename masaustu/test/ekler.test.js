const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ekler = require('../ana/ekler');

const sahteStat = boyut => () => ({ isFile: () => true, size: boyut });

test('turBul ve etiket', () => {
  assert.equal(ekler.turBul('a/B.PNG'), 'gorsel');
  assert.equal(ekler.turBul('x.mov'), 'video');
  assert.equal(ekler.turBul('ses-kaydi.m4a'), 'ses');
  assert.equal(ekler.turBul('brif.pdf'), 'pdf');
  assert.equal(ekler.turBul('Ornekproje.prproj'), 'diger');
  assert.equal(ekler.etiketBul('Ornekproje.prproj'), 'Premiere');
  assert.equal(ekler.etiketBul('a.xyz'), 'XYZ');
});

test('ekBilgisi: 100 MB sınırı, klasör ve bulunmayan dosya', () => {
  assert.equal(ekler.ekBilgisi('/a/b.mp4', sahteStat(100 * 1024 * 1024)).tur, 'video');
  assert.throws(() => ekler.ekBilgisi('/a/b.mp4', sahteStat(100 * 1024 * 1024 + 1)), /100 MB/);
  assert.throws(() => ekler.ekBilgisi('/a', () => ({ isFile: () => false, size: 0 })), /Klasör/);
  assert.throws(() => ekler.ekBilgisi(path.join(os.tmpdir(), 'yok-boyle-bir-dosya.png')), /bulunamadı/);
  const g = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ek-')), 'kare.png');
  fs.writeFileSync(g, 'x');
  const b = ekler.ekBilgisi(g);
  assert.deepEqual([b.yol, b.ad, b.boyut, b.tur], [path.resolve(g), 'kare.png', 1, 'gorsel']);
});

test('ekMetni: dosyalar Claude\'a yol olarak verilir', () => {
  assert.equal(ekler.ekMetni([]), '');
  assert.equal(ekler.ekMetni(['C:\\a b\\c.pdf', '/tmp/d.png']), '\n\nEkli dosyalar:\n- C:\\a b\\c.pdf\n- /tmp/d.png');
});

test('yollariBul: yanıttaki Windows, Unix ve ~ yolları; tırnaklı boşluklu yol', () => {
  const metin = [
    'Hazır: `C:\\Users\\ornek\\Kopru Gelen\\tanitim v1.mp4` dosyasına yazdım.',
    'Kapak C:/Users/ornek/kapak.png, küçük resim /Users/kullanici/Desktop/kare.jpg.',
    'Ayrıca ~/Movies/son.mov ve "D:\\iş\\görsel.webp".',
    'Bu bir yol değil: https://ornek.com/a.png ve dosya.png',
  ].join('\n');
  const l = ekler.yollariBul(metin, '/Users/kullanici');
  assert.ok(l.includes('C:\\Users\\ornek\\Kopru Gelen\\tanitim v1.mp4'));
  assert.ok(l.includes('C:/Users/ornek/kapak.png'));
  assert.ok(l.includes('/Users/kullanici/Desktop/kare.jpg'));
  assert.ok(l.includes(path.join('/Users/kullanici', 'Movies/son.mov')));
  assert.ok(l.includes('D:\\iş\\görsel.webp'));
  assert.ok(!l.some(y => y.includes('ornek.com')), 'URL yol sayılmaz');
  assert.ok(!l.includes('dosya.png'), 'göreli ad yol sayılmaz');
});

test('yanittakiMedya: yalnız var olan görsel/video dosyaları', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'medya-'));
  const v = path.join(d, 'klip.mp4'), p = path.join(d, 'belge.pdf');
  fs.writeFileSync(v, 'v'); fs.writeFileSync(p, 'p');
  const m = ekler.yanittakiMedya(`Video: \`${v}\`, PDF: \`${p}\`, yok: \`${path.join(d, 'yok.png')}\``);
  assert.deepEqual(m.map(x => x.ad), ['klip.mp4']);
});

test('izinKumesi: seçilen/sürüklenen yol izin alır, düz yol izin almaz', () => {
  const k = ekler.izinKumesi();
  const statFn = sahteStat(10);
  const a = path.resolve('/x/a.png');
  assert.ok(k.bilgiler([a], { statFn })[0].hata, 'izinsiz düz yol bilgi vermemeli');
  assert.equal(k.var(a), false);
  assert.equal(k.bilgiler([a], { izinVer: true, statFn })[0].hata, undefined);
  assert.equal(k.var(a), true);
  // Önceden izinli olan yol düz yolla da bilgisini verir; başka yol vermez.
  assert.equal(k.bilgiler([a], { statFn })[0].hata, undefined);
  assert.ok(k.bilgiler([path.resolve('/x/../etc/passwd')], { statFn })[0].hata);
  assert.equal(k.var(path.resolve('/x/b/../a.png')), true); // normalize edilir
});

test('calistirilabilirMi: yolu-ac açmayacağı türler', () => {
  for (const y of ['C:\\x\\kur.EXE', '/a/b.sh', 'a.bat', 'a.cmd', 'a.com', 'a.vbs', 'a.ps1', 'a.command', '/Applications/X.app', 'a.scpt', 'a.jar', 'a.msi', 'k.lnk',
    'C:\\x\\kur.exe.', 'C:\\x\\kur.exe  ', 'C:\\x\\kur.exe:gizli'])
    assert.equal(ekler.calistirilabilirMi(y), true, y);
  for (const y of ['/a/b.png', 'C:\\x\\video.mp4', '/a/belge.pdf', 'a.txt', '/a/exe', 'C:\\x\\Proje.prproj'])
    assert.equal(ekler.calistirilabilirMi(y), false, y);
  // Genişletilmiş küme: disk görüntüsü, kısayol, betik dilleri, Mac paketleri.
  for (const y of ['a.dmg', 'a.webloc', 'a.inetloc', 'a.desktop', 'a.py', 'a.pyw', 'a.pkg', 'a.mpkg', 'a.tool', 'a.url', 'a.prefpane', 'a.settingcontent-ms', 'a.application'])
    assert.equal(ekler.calistirilabilirMi(y), true, y);
});

test('acmaKarari: belge/medya açılır; betik, klasör, çalıştırma izinli dosya ve bağlantının hedefi gösterilir', { skip: process.platform === 'win32' }, () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ac-'));
  const yaz = (ad, mod = 0o644) => { const y = path.join(d, ad); fs.writeFileSync(y, 'x'); fs.chmodSync(y, mod); return y; };
  assert.equal(ekler.acmaKarari(yaz('a.png')), 'ac');
  assert.equal(ekler.acmaKarari(yaz('belge.pdf')), 'ac');
  assert.equal(ekler.acmaKarari(yaz('kur.command')), 'goster');
  assert.equal(ekler.acmaKarari(yaz('kur.sh')), 'goster');
  assert.equal(ekler.acmaKarari(yaz('calisir', 0o755)), 'goster', 'uzantısız çalıştırılabilir');
  assert.equal(ekler.acmaKarari(yaz('gorsel.png', 0o755)), 'goster', 'çalıştırma izni olan dosya');
  const paket = path.join(d, 'X.app'); fs.mkdirSync(paket);
  assert.equal(ekler.acmaKarari(paket), 'goster', 'klasör/paket');
  const bag = path.join(d, 'masum.png'); fs.symlinkSync(yaz('zararli.command'), bag);
  assert.equal(ekler.acmaKarari(bag), 'goster', 'bağlantının hedefi');
  const klasoreBag = path.join(d, 'masum2.png'); fs.symlinkSync(paket, klasoreBag);
  assert.equal(ekler.acmaKarari(klasoreBag), 'goster');
  assert.throws(() => ekler.acmaKarari(path.join(d, 'yok.png')));
  // Windows: çalıştırma biti yok sayılır, uzantı belirler.
  const sahte = { realpathFn: y => y, statFn: () => ({ isFile: () => true, mode: 0o755 }), platform: 'win32' };
  assert.equal(ekler.acmaKarari('C:\\x\\a.png', sahte), 'ac');
  assert.equal(ekler.acmaKarari('C:\\x\\a.exe.', sahte), 'goster');
});

test('izinKumeleri: izin kullanıcı başına; geçişten sonra öbürünün dosyası izinsiz', () => {
  let kim = 'yerel';
  const k = ekler.izinKumeleri(() => kim);
  const statFn = sahteStat(10);
  const a = path.resolve('/x/yerel.png');
  k.bilgiler([a], { izinVer: true, statFn });
  assert.equal(k.var(a), true);
  kim = 'sema';
  assert.equal(k.var(a), false);
  assert.ok(k.bilgiler([a], { statFn })[0].hata);
  k.ver({ yol: '/x/sema.png' });
  kim = 'yerel';
  assert.equal(k.var(a), true);
  assert.equal(k.var('/x/sema.png'), false);
});

test('izinliYollar: sohbet ve görev ekleri yalnız izin kümesinden; düz yol hata verir', () => {
  const k = ekler.izinKumesi();
  const a = path.resolve('/x/a.png');
  k.ver({ yol: a });
  assert.deepEqual(ekler.izinliYollar(k, [a, { yol: '/x/b/../a.png' }]), [a, a]);
  assert.deepEqual(ekler.izinliYollar(k, undefined), []);
  assert.throws(() => ekler.izinliYollar(k, [a, path.join(os.homedir(), '.ssh', 'id_ed25519')]));
  assert.throws(() => ekler.izinliYollar(k, [{ yol: '' }]));
  assert.throws(() => ekler.izinliYollar(k, [{}]));
});
