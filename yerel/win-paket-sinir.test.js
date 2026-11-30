'use strict';

// win-paket.js sınır testleri: yol dönüşümü, dosya süzme, boş/eksik girdi,
// argüman ve commit sınırları, zip biçimi, ayar birleştirme, kuru çalıştırma.
// Ağ/ssh/süreç yok: execFileSync sahte; gerçek yazım yalnız geçici klasöre.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const wp = require('./win-paket');

const GECICI = [];
const gecici = onek => { const d = fs.mkdtempSync(path.join(os.tmpdir(), onek)); GECICI.push(d); return d; };
test.after(() => { for (const d of GECICI) fs.rmSync(d, { recursive: true, force: true }); });

const GIRDI_DIZINLERI = ['yerel', 'masaustu/ana', 'masaustu/arayuz', 'masaustu/baslatici', 'ortak', 'mcp'];
function depoKur() {
  const depo = gecici('wp-sinir-depo-');
  for (const g of GIRDI_DIZINLERI) {
    fs.mkdirSync(path.join(depo, g), { recursive: true });
    fs.writeFileSync(path.join(depo, g, 'ornek.js'), `// ${g}\n`);
  }
  fs.writeFileSync(path.join(depo, 'kur-bridg3.ps1'), '# kur\n');
  return depo;
}
function shaKomut(sha = 'abc123456789') {
  const cagri = [];
  const f = (cmd, args, secenek) => { cagri.push({ cmd, args, secenek }); return sha; };
  f.cagri = cagri;
  return f;
}
function sahteFs(dosyalar) {
  const cagri = [];
  return {
    cagri,
    dosyalar,
    existsSync: p => dosyalar.has(p),
    readFileSync: p => {
      if (!dosyalar.has(p)) { const e = new Error(`ENOENT: ${p}`); e.code = 'ENOENT'; throw e; }
      return dosyalar.get(p);
    },
    writeFileSync: (p, veri, secenek) => { cagri.push({ tur: 'yaz', p, veri, secenek }); dosyalar.set(p, String(veri)); },
    renameSync: (a, b) => { cagri.push({ tur: 'tasi', a, b }); dosyalar.set(b, dosyalar.get(a)); dosyalar.delete(a); },
  };
}

test('sabitler: girdiler, atlananlar, yuvalar ve BOM', () => {
  assert.deepEqual(wp.GIRDILER, [...GIRDI_DIZINLERI, 'kur-bridg3.ps1']);
  assert.equal(wp.DEPO, path.resolve(__dirname, '..'));
  assert.deepEqual([...wp.BOM], [0xef, 0xbb, 0xbf]);
  assert.deepEqual(wp.YUVA_DIZINLERI, ['.cihaz-koprusu', '.cihaz-koprusu-2', '.cihaz-koprusu-ag']);
  assert.equal(wp.VARSAYILAN_SAHIP, 'yerel');
  for (const a of ['node_modules', '.git', '.DS_Store']) assert.ok(wp.ATLANAN.has(a));
});

test('varsayilanHedef: özel, boş ve varsayılan ev yolu', () => {
  assert.equal(wp.varsayilanHedef('/ev'), path.join('/ev', 'Kopru-Gelen', 'win-paket'));
  assert.equal(wp.varsayilanHedef(''), path.join('', 'Kopru-Gelen', 'win-paket'));
  assert.equal(wp.varsayilanHedef(), path.join(os.homedir(), 'Kopru-Gelen', 'win-paket'));
});

test('argumanlar: boş, eksik değer ve bilinmeyen bayraklar', () => {
  assert.deepEqual(wp.argumanlar(), { kuru: false });
  assert.deepEqual(wp.argumanlar([]), { kuru: false });
  assert.deepEqual(wp.argumanlar(['--bilinmeyen', 'x']), { kuru: false });
  assert.deepEqual(wp.argumanlar(['--kuru']), { kuru: true });
  assert.deepEqual(wp.argumanlar(['--hedef']), { kuru: false });
  assert.deepEqual(wp.argumanlar(['--ssh']), { kuru: false });
  assert.deepEqual(wp.argumanlar(['--hedef', '', '--ssh', '']), { kuru: false });
  assert.deepEqual(wp.argumanlar(['--hedef', 'a', '--hedef', 'b']), { kuru: false, hedef: 'a' });
  assert.deepEqual(wp.argumanlar(['--ssh', 'sema@x', '--kuru']), { kuru: true, ssh: 'sema@x' });
});
test('argumanlar: --hedef/--ssh değeri sonraki bayrağı yutmaz', () => {
  assert.deepEqual(wp.argumanlar(['--hedef', '--kuru']), { kuru: true });
  assert.deepEqual(wp.argumanlar(['--ssh', '--hedef', 'x']), { kuru: false, hedef: 'x' });
});

test('commitAl: geçerli sha, kırpma ve biçim sınırları', () => {
  assert.equal(wp.commitAl('/depo', { calistir: () => 'abc123456789\n' }), 'abc123456789');
  assert.equal(wp.commitAl('/depo', { calistir: () => '  abcdef0  ' }), 'abcdef0');
  assert.equal(wp.commitAl('/depo', { calistir: () => 'abcdef', simdi: () => 7 }), 'paket-7');
  assert.equal(wp.commitAl('/depo', { calistir: () => '', simdi: () => 8 }), 'paket-8');
});

test('commitAl: hata/geçersiz çıktıda yedek ad ve git argümanları', () => {
  const cagri = [];
  const calistir = (cmd, args, secenek) => { cagri.push({ cmd, args, secenek }); return 'ABCDEF123456'; };
  assert.equal(wp.commitAl('/x', { calistir, simdi: () => 42 }), 'paket-42');
  assert.equal(cagri.length, 1);
  assert.equal(cagri[0].cmd, 'git');
  assert.deepEqual(cagri[0].args, ['-C', '/x', 'rev-parse', '--short=12', 'HEAD']);
  assert.equal(cagri[0].secenek.encoding, 'utf8');
  assert.equal(wp.commitAl('/x', { calistir: () => { throw new Error('git yok'); }, simdi: () => 9 }), 'paket-9');
  assert.equal(wp.commitAl('/x', { calistir: () => undefined, simdi: () => 10 }), 'paket-10');
});

test('dosyaListesi: süzme, sıralama ve POSIX yol dönüşümü', () => {
  const depo = gecici('wp-sinir-liste-');
  for (const d of ['yerel/alt/derin', 'yerel/node_modules/paket', 'yerel/.git', 'mcp']) {
    fs.mkdirSync(path.join(depo, d), { recursive: true });
  }
  for (const [f, i] of [['yerel/b.js', 'b'], ['yerel/a.js', 'a'], ['yerel/alt/c.txt', 'c'], ['yerel/alt/derin/d.txt', 'd'],
    ['yerel/node_modules/paket/x.js', 'x'], ['yerel/.git/config', 'x'], ['yerel/.DS_Store', 'x'], ['mcp/e.js', 'e'],
    ['kur-bridg3.ps1', '#']]) fs.writeFileSync(path.join(depo, f), i);

  const liste = wp.dosyaListesi(depo, { girdiler: ['yerel', 'mcp', 'kur-bridg3.ps1'] });
  assert.deepEqual(liste, ['yerel/a.js', 'yerel/alt/c.txt', 'yerel/alt/derin/d.txt', 'yerel/b.js', 'mcp/e.js', 'kur-bridg3.ps1']);
  for (const x of liste) assert.ok(!x.includes('\\'), `ters bölü kalmamalı: ${x}`);
});

test('dosyaListesi: boş girdi, boş klasör ve Unicode adlar', () => {
  const depo = gecici('wp-sinir-bos-');
  fs.mkdirSync(path.join(depo, 'bos'));
  fs.mkdirSync(path.join(depo, 'yerel', 'boş luk'), { recursive: true });
  fs.writeFileSync(path.join(depo, 'yerel', 'boş luk', 'ç ö.txt'), 'x');
  assert.deepEqual(wp.dosyaListesi(depo, { girdiler: [] }), []);
  assert.deepEqual(wp.dosyaListesi(depo, { girdiler: ['bos'] }), []);
  assert.deepEqual(wp.dosyaListesi(depo, { girdiler: ['yerel'] }), ['yerel/boş luk/ç ö.txt']);
});

test('dosyaListesi: eksik girdi ve kırık bağlantı açık hata verir', () => {
  const depo = gecici('wp-sinir-eksik-');
  fs.mkdirSync(path.join(depo, 'yerel'));
  assert.throws(() => wp.dosyaListesi(depo, { girdiler: ['yok'] }), /paket girdisi bulunamadi: yok/);
  assert.throws(() => wp.dosyaListesi(depo, { girdiler: ['yerel/alt/yok.js'] }), /paket girdisi bulunamadi: yerel\/alt\/yok\.js/);
  fs.symlinkSync(path.join(depo, 'hedef-yok'), path.join(depo, 'yerel', 'kirik'));
  assert.throws(() => wp.dosyaListesi(depo, { girdiler: ['yerel'] }), /paket girdisi bulunamadi: yerel\/kirik/);
});

test('zipOlustur/zipListele: boş liste geçerli boş zip üretir', () => {
  const buf = wp.zipOlustur(gecici('wp-sinir-zipbos-'), []);
  assert.equal(buf.length, 22);
  assert.equal(buf.readUInt32LE(0), 0x06054b50);
  assert.equal(buf.readUInt16LE(8), 0);
  assert.equal(buf.readUInt16LE(10), 0);
  assert.equal(buf.readUInt32LE(12), 0);
  assert.equal(buf.readUInt32LE(16), 0);
  assert.deepEqual(wp.zipListele(buf), []);
});

test('zipOlustur/zipListele: UTF-8 ad, boş dosya ve bayt içeriği', () => {
  const depo = gecici('wp-sinir-zip-');
  fs.mkdirSync(path.join(depo, 'yerel', 'boş'), { recursive: true });
  fs.writeFileSync(path.join(depo, 'yerel', 'boş', 'ç.txt'), 'Türkçe içerik');
  fs.writeFileSync(path.join(depo, 'yerel', 'bos.txt'), '');
  fs.writeFileSync(path.join(depo, 'yerel', 'bayt.bin'), Buffer.from(Array.from({ length: 512 }, (_, i) => (i * 37) % 256)));

  const adlar = ['yerel/boş/ç.txt', 'yerel/bos.txt', 'yerel/bayt.bin'];
  const buf = wp.zipOlustur(depo, adlar);
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  assert.equal(buf.readUInt16LE(6), 0x0800);
  assert.equal(buf.readUInt16LE(buf.length - 22 + 8), 3);
  assert.equal(buf.readUInt16LE(buf.length - 22 + 10), 3);
  assert.deepEqual(wp.zipListele(buf), adlar);
  const dosya = path.join(depo, 'cikti.zip');
  fs.writeFileSync(dosya, buf);
  assert.deepEqual(wp.zipListele(dosya), adlar);
});

test('zipOlustur: DOS zamanı ve 1980 altı yıl kırpma', () => {
  const depo = gecici('wp-sinir-zaman-');
  fs.writeFileSync(path.join(depo, 'a.txt'), 'a');
  const b1 = wp.zipOlustur(depo, ['a.txt'], { zaman: new Date(2026, 0, 15, 12, 30, 44) });
  assert.equal(b1.readUInt16LE(12), (46 << 9) | (1 << 5) | 15);
  assert.equal(b1.readUInt16LE(10), (12 << 11) | (30 << 5) | (44 >> 1));
  const b2 = wp.zipOlustur(depo, ['a.txt'], { zaman: new Date(1970, 0, 1, 0, 0, 0) });
  assert.equal(b2.readUInt16LE(12) >> 9, 0);
});

test('zipOlustur: kısa içerik Store, sıkışan içerik Deflate; eksik dosya ENOENT', () => {
  const depo = gecici('wp-sinir-yontem-');
  fs.writeFileSync(path.join(depo, 'kisa.txt'), 'abcd');
  fs.writeFileSync(path.join(depo, 'uzun.txt'), 'a'.repeat(5000));
  const buf = wp.zipOlustur(depo, ['kisa.txt', 'uzun.txt']);
  const ad1 = buf.readUInt16LE(26);
  const veri1 = buf.readUInt32LE(18);
  assert.equal(buf.readUInt16LE(8), 0);
  assert.equal(buf.readUInt16LE(30 + ad1 + veri1 + 8), 8);
  assert.deepEqual(wp.zipListele(buf), ['kisa.txt', 'uzun.txt']);
  assert.throws(() => wp.zipOlustur(depo, ['yok.txt']), e => e.code === 'ENOENT');
});

test('zipListele: EOCD yok/merkez bozuk girdide açık hata', () => {
  assert.throws(() => wp.zipListele(Buffer.alloc(22)), /gecersiz zip: EOCD bulunamadi/);
  const bozuk = Buffer.alloc(26);
  bozuk.writeUInt32LE(0x06054b50, 0);
  bozuk.writeUInt16LE(1, 10);
  bozuk.writeUInt32LE(22, 16);
  assert.throws(() => wp.zipListele(bozuk), /gecersiz zip: merkez kaydi bozuk/);
});
test('zipListele: merkez ofseti dosya dışındaysa gecersiz zip hatası', () => {
  const b = Buffer.alloc(22);
  b.writeUInt32LE(0x06054b50, 0);
  b.writeUInt16LE(1, 10);
  b.writeUInt32LE(5000, 16);
  assert.throws(() => wp.zipListele(b), /gecersiz zip: merkez kaydi bozuk/);
});

test('ayarBirlestir: geçersiz girdi reddedilir', () => {
  for (const x of [undefined, null, [], 'metin', 42, true]) assert.throws(() => wp.ayarBirlestir(x), /ayar nesne olmali/);
});

test('ayarBirlestir: boşluk, sayı ve "0" sınırları', () => {
  const a = wp.ayarBirlestir({ kutuphane_sahibi: '   ' });
  assert.equal(a.degisti, true);
  assert.equal(a.ayar.kutuphane_sahibi, 'yerel');
  const b = wp.ayarBirlestir({ kutuphane_sahibi: 5 }, 'ali');
  assert.equal(b.degisti, true);
  assert.equal(b.ayar.kutuphane_sahibi, 'ali');
  const c = wp.ayarBirlestir({ kutuphane_sahibi: '0' }, 'ali');
  assert.equal(c.degisti, false);
  assert.equal(c.ayar.kutuphane_sahibi, '0');
  assert.equal(wp.ayarBirlestir({}, 'ali').ayar.kutuphane_sahibi, 'ali');
});

test('ayarBirlestir: girdiyi değiştirmez, sığ kopya döner', () => {
  const ic = { a: 1 };
  const girdi = { cihaz: 'Win', ek: ic };
  const s = wp.ayarBirlestir(girdi);
  assert.notEqual(s.ayar, girdi);
  assert.equal(s.ayar.ek, ic);
  assert.equal(girdi.kutuphane_sahibi, undefined);
});

test('yuvaAyarlariniGuncelle: güncelle/koru/atla ve atomik .yeni -> taşı', () => {
  const ev = '/ev';
  const f1 = path.join(ev, '.cihaz-koprusu', 'ayar.json');
  const f2 = path.join(ev, '.cihaz-koprusu-2', 'ayar.json');
  const f3 = path.join(ev, '.cihaz-koprusu-ag', 'ayar.json');
  const fsMod = sahteFs(new Map([
    [f1, JSON.stringify({ cihaz_adi: 'Win', jeton: 't1' })],
    [f2, JSON.stringify({ cihaz_adi: 'Win-2', kutuphane_sahibi: 'ozel' })],
  ]));
  const s = wp.yuvaAyarlariniGuncelle(ev, { fsMod });
  assert.deepEqual(s.guncellenen, [f1]);
  assert.deepEqual(s.dokunulmayan, [f2]);
  assert.deepEqual(s.atlanan, [f3]);
  assert.deepEqual(JSON.parse(fsMod.dosyalar.get(f1)), { cihaz_adi: 'Win', jeton: 't1', kutuphane_sahibi: 'yerel' });
  assert.ok(fsMod.dosyalar.get(f1).endsWith('\n'));
  assert.equal(fsMod.dosyalar.has(`${f1}.yeni`), false);
  const yaz = fsMod.cagri.filter(c => c.tur === 'yaz');
  assert.equal(yaz.length, 1);
  assert.equal(yaz[0].p, `${f1}.yeni`);
  assert.deepEqual(yaz[0].secenek, { mode: 0o600 });
  const tasi = fsMod.cagri.filter(c => c.tur === 'tasi');
  assert.deepEqual([tasi[0].a, tasi[0].b], [`${f1}.yeni`, f1]);
  assert.equal(fsMod.cagri.length, 2);
});

test('yuvaAyarlariniGuncelle: özel sahip, boş yuva listesi, bozuk JSON', () => {
  const f = path.join('/ev', '.x', 'ayar.json');
  const fsMod = sahteFs(new Map([[f, '{}']]));
  const s = wp.yuvaAyarlariniGuncelle('/ev', { sahip: 'ali', yuvalar: ['.x'], fsMod });
  assert.deepEqual(s.guncellenen, [f]);
  assert.equal(JSON.parse(fsMod.dosyalar.get(f)).kutuphane_sahibi, 'ali');
  assert.deepEqual(wp.yuvaAyarlariniGuncelle('/ev', { yuvalar: [], fsMod: sahteFs(new Map()) }),
    { guncellenen: [], dokunulmayan: [], atlanan: [] });
  const bozuk = sahteFs(new Map([[f, '{bozuk']]));
  assert.throws(() => wp.yuvaAyarlariniGuncelle('/ev', { yuvalar: ['.x'], fsMod: bozuk }), SyntaxError);
});
test('yuvaAyarlariniGuncelle: BOM ile başlayan ayar.json okunur', () => {
  const f = path.join('/ev', '.x', 'ayar.json');
  const fsMod = sahteFs(new Map([[f, '\uFEFF{"cihaz_adi":"Win"}']]));
  const s = wp.yuvaAyarlariniGuncelle('/ev', { yuvalar: ['.x'], fsMod });
  assert.deepEqual(s.guncellenen, [f]);
  assert.deepEqual(JSON.parse(fsMod.dosyalar.get(f)), { cihaz_adi: 'Win', kutuphane_sahibi: 'yerel' });
});

test('bomluMetin: BOM, CRLF ve boş metin sınırları', () => {
  const b = wp.bomluMetin('a\nb\n');
  assert.deepEqual([...b.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(b.subarray(3).toString('utf8'), 'a\r\nb\r\n');
  assert.equal(wp.bomluMetin('').length, 3);
  assert.equal(wp.bomluMetin('a\r\nb').subarray(3).toString('utf8'), 'a\r\nb');
  assert.equal(wp.bomluMetin('a\rb').subarray(3).toString('utf8'), 'a\rb');
  assert.equal(wp.bomluMetin('\n\n').subarray(3).toString('utf8'), '\r\n\r\n');
});

test('uygulaBetigi: varsayılanlar, özel sahip ve boş yuva listesi', () => {
  const d = wp.uygulaBetigi();
  assert.ok(d.includes('"paket.zip"'));
  assert.ok(d.includes('kutuphane_sahibi='));
  assert.ok(d.includes('"yerel"'));
  for (const y of wp.YUVA_DIZINLERI) assert.ok(d.includes(`'${y}'`));
  assert.ok(d.includes("$yuvalar = @('.cihaz-koprusu', '.cihaz-koprusu-2', '.cihaz-koprusu-ag')"));
  assert.ok(wp.uygulaBetigi({ yuvalar: [] }).includes('$yuvalar = @()'));
  const o = wp.uygulaBetigi({ zipAdi: 'x.zip', sahip: 'ali', yuvalar: ['.a', '.b'] });
  assert.ok(o.includes('"x.zip"'));
  assert.ok(o.includes('kutuphane_sahibi=ali'));
  assert.ok(o.includes("$yuvalar = @('.a', '.b')"));
});

test('uygulaBetigi: gövde saf ASCII ve LF', () => {
  const d = wp.uygulaBetigi();
  assert.match(d, /^[\x00-\x7f]+$/);
  assert.ok(!d.includes('\r'));
  assert.ok(d.includes('\n'));
});

test('kullanimSatirlari: boşluklu yol tırnaklanır, ssh tek tırnak içermez', () => {
  const r = wp.kullanimSatirlari({ zipYolu: '/ç/pa ket/a.zip', ps1Yolu: '/ç/pa ket/uygula.ps1', zipAdi: 'a.zip' });
  assert.equal(r.scp, 'scp "/ç/pa ket/a.zip" "/ç/pa ket/uygula.ps1" sema:');
  assert.equal(r.ssh, 'ssh sema powershell -NoProfile -ExecutionPolicy Bypass -File uygula.ps1 -Paket a.zip');
  assert.ok(!r.ssh.includes("'"));
  const o = wp.kullanimSatirlari({ zipYolu: '/a.zip', ps1Yolu: '/u.ps1', zipAdi: 'a.zip', sshHedef: 'ali@10.0.0.5' });
  assert.match(o.scp, /^scp "\/a\.zip" "\/u\.ps1" ali@10\.0\.0\.5:$/);
  assert.match(o.ssh, /^ssh ali@10\.0\.0\.5 powershell /);
});

test('calistir --kuru: hiç yazmaz, doğru anahtarları ve ssh hedefini kullanır', () => {
  const depo = depoKur();
  const hedef = path.join(gecici('wp-sinir-kuru-'), 'alt');
  const kayit = [];
  const olcum = {};
  const s = wp.calistir(['--kuru', '--hedef', hedef, '--ssh', 'ali@x'], {
    depo,
    calistirKomut: shaKomut('abc123456789'),
    t: (k, d) => { olcum[k] = d; return k; },
    log: x => kayit.push(x),
  });
  assert.equal(fs.existsSync(hedef), false);
  assert.equal(s.kuru, true);
  assert.equal(s.commit, 'abc123456789');
  assert.equal(s.zipAdi, 'abc123456789.zip');
  assert.equal(s.zipYolu, path.join(hedef, 'abc123456789.zip'));
  assert.equal(s.ps1Yolu, path.join(hedef, 'uygula.ps1'));
  assert.equal(s.dosyalar.length, 7); // Kural E6: ikinci hesap kurulum betiği artık yok;
  assert.deepEqual(kayit, ['makine.cli.win_paket_kuru', 'makine.cli.win_paket_kullanim']);
  assert.equal(olcum['makine.cli.win_paket_kuru'].n, 7);
  assert.match(olcum['makine.cli.win_paket_kuru'].boyut, /^\d+ KB$/);
  assert.match(s.scp, / ali@x:$/);
  assert.match(s.ssh, /^ssh ali@x /);
});

test('calistir: hedef seçeneği ve --hedef önceliği', () => {
  const depo = depoKur();
  const taban = gecici('wp-sinir-hedef-');
  const a = path.join(taban, 'a');
  const b = path.join(taban, 'b');
  const ortak = { depo, calistirKomut: shaKomut(), log: () => {}, t: k => k };
  assert.equal(wp.calistir(['--kuru'], { ...ortak, hedef: a }).zipYolu, path.join(a, 'abc123456789.zip'));
  assert.equal(wp.calistir(['--kuru', '--hedef', b], { ...ortak, hedef: a }).zipYolu, path.join(b, 'abc123456789.zip'));
});

test('calistir: zip ve uygula.ps1 atomik yazar, .yeni artığı bırakmaz', () => {
  const depo = depoKur();
  const hedef = path.join(gecici('wp-sinir-yaz-'), 'paket');
  const kayit = [];
  const s = wp.calistir(['--hedef', hedef], { depo, calistirKomut: shaKomut(), t: k => k, log: x => kayit.push(x) });
  assert.ok(fs.existsSync(s.zipYolu));
  assert.ok(fs.existsSync(s.ps1Yolu));
  assert.equal(fs.existsSync(`${s.zipYolu}.yeni`), false);
  assert.equal(fs.existsSync(`${s.ps1Yolu}.yeni`), false);
  assert.deepEqual(wp.zipListele(s.zipYolu), s.dosyalar);
  assert.deepEqual([...fs.readFileSync(s.ps1Yolu).subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(kayit[0], 'makine.cli.win_paket_hazir');
  assert.equal(s.kuru, false);
  assert.equal(s.boyut, fs.statSync(s.zipYolu).size);
});

test('calistir: eksik paket girdisinde hedef klasörü oluşturmadan durur', () => {
  const depo = gecici('wp-sinir-eksikdepo-');
  fs.mkdirSync(path.join(depo, 'yerel'));
  fs.writeFileSync(path.join(depo, 'yerel', 'a.js'), 'a');
  const hedef = path.join(gecici('wp-sinir-durmaz-'), 'paket');
  assert.throws(
    () => wp.calistir(['--hedef', hedef], { depo, calistirKomut: shaKomut(), log: () => {}, t: k => k }),
    /paket girdisi bulunamadi/,
  );
  assert.equal(fs.existsSync(hedef), false);
});
