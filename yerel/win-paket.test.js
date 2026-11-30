// Windows güncelleme paketi testleri: node --test yerel/win-paket.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const wp = require('./win-paket');

const geciciDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-win-paket-'));

test('dosyaListesi: gerekli dizin ve betikleri toplar, node_modules/.git/.DS_Store dışarıda kalır', () => {
  const liste = wp.dosyaListesi(wp.DEPO);
  assert.ok(liste.length > 20, 'en az 20 dosya olmalı');
  assert.ok(liste.includes('kur-bridg3.ps1'));
  // Kural E6: ikinci hesap betikleri depodan çıktı, pakete girmez.
  assert.ok(!liste.some(d => /^ikinci-(bridg3|vscode)\./.test(d)), 'ikinci-* betiği pakete girmemeli');
  assert.ok(liste.some(d => d.startsWith('yerel/')));
  assert.ok(liste.some(d => d.startsWith('masaustu/ana/')));
  assert.ok(liste.some(d => d.startsWith('masaustu/arayuz/')));
  assert.ok(liste.some(d => d.startsWith('masaustu/baslatici/')));
  assert.ok(liste.some(d => d.startsWith('ortak/')));
  assert.ok(liste.some(d => d.startsWith('mcp/')));
  for (const d of liste) {
    assert.ok(!d.split('/').includes('node_modules'), `node_modules sızmamalı: ${d}`);
    assert.ok(!d.split('/').includes('.git'), `.git sızmamalı: ${d}`);
    assert.ok(!d.endsWith('.DS_Store'), `.DS_Store sızmamalı: ${d}`);
    assert.ok(!d.startsWith('sunucu/'), `sunucu/ pakete girmemeli: ${d}`);
    assert.ok(!d.startsWith('masaustu/test/'), `masaustu/test/ pakete girmemeli: ${d}`);
  }
});

test('zip içerik listesi: sahte node_modules ağacı olsa bile zip içine girmez', () => {
  const kok = geciciDizin();
  for (const g of ['yerel', 'masaustu/ana', 'masaustu/arayuz', 'masaustu/baslatici', 'ortak', 'mcp']) {
    fs.mkdirSync(path.join(kok, g, 'node_modules', 'paket'), { recursive: true });
    fs.writeFileSync(path.join(kok, g, 'index.js'), `// ${g}\n`);
    fs.writeFileSync(path.join(kok, g, 'node_modules', 'paket', 'gizli.js'), 'atla');
    fs.writeFileSync(path.join(kok, g, '.DS_Store'), 'atla');
  }
  fs.writeFileSync(path.join(kok, 'kur-bridg3.ps1'), '# kur');

  const dosyalar = wp.dosyaListesi(kok);
  const zipBuf = wp.zipOlustur(kok, dosyalar);
  const zipIcindekiler = wp.zipListele(zipBuf);

  assert.deepEqual(zipIcindekiler, [
    'yerel/index.js',
    'masaustu/ana/index.js',
    'masaustu/arayuz/index.js',
    'masaustu/baslatici/index.js',
    'ortak/index.js',
    'mcp/index.js',
    'kur-bridg3.ps1',
  ]);
  assert.ok(!zipIcindekiler.some(x => x.includes('node_modules')));
});

test('uygula.ps1: UTF-8 BOM ile başlar, gövdesi saf ASCII ve CRLF, kutuphane_sahibi ve görev kontrolü içerir', () => {
  const metin = wp.uygulaBetigi({ zipAdi: 'abc123456789.zip' });
  const buf = wp.bomluMetin(metin);

  // 1) UTF-8 BOM (0xEF 0xBB 0xBF)
  assert.equal(buf[0], 0xef);
  assert.equal(buf[1], 0xbb);
  assert.equal(buf[2], 0xbf);

  // 2) BOM sonrası yalnız ASCII (PowerShell Türkçe karakterleri bozmasın) ve CRLF satır sonu
  const govde = buf.subarray(3).toString('utf8');
  assert.match(govde, /^[\x00-\x7f]+$/, 'uygula.ps1 içinde ASCII dışı karakter olmamalı');
  assert.ok(govde.includes('\r\n'), 'Windows için CRLF satır sonu kullanılmalı');

  // 3) Çalışan görev oturumu kontrolü (guvenli-yeniden-baslat karşılığı)
  assert.ok(govde.includes('gorev-oturumlari'));
  assert.ok(govde.includes('exit 2'));
  assert.ok(govde.includes('-Zorla'));

  // 4) Her yuvada (Win, Win-2, Win-GM) kutuphane_sahibi='yerel' bloğu ve atomik yazım (.yeni -> Move-Item)
  for (const yuva of ['.cihaz-koprusu', '.cihaz-koprusu-2', '.cihaz-koprusu-ag']) {
    assert.ok(govde.includes(`'${yuva}'`), `yuva eksik: ${yuva}`);
  }
  assert.ok(govde.includes('kutuphane_sahibi'));
  assert.ok(govde.includes('"yerel"'));
  assert.ok(govde.includes('$ayarYolu.yeni'));
  assert.ok(govde.includes('Move-Item -Force -Path $yeniYol -Destination $ayarYolu'));

  // 5) kur-bridg3.ps1 ve servis yeniden başlatma (kopru-servis.vbs + node servis.js durdurma)
  assert.ok(govde.includes('kur-bridg3.ps1'));
  assert.ok(govde.includes('*yerel*servis.js*'));
  assert.ok(govde.includes('kopru-servis.vbs'));
});

test('ayar birleştirme: kutuphane_sahibi yoksa yerel ekler, öbür alanlara dokunmaz, varsa korur', () => {
  // Yokken ekler, diğer tüm alanları olduğu gibi bırakır
  const ilk = { cihaz_adi: 'Win', sunucu: 'https://ornek', jeton: 'gizli', ek: { a: 1 } };
  const s1 = wp.ayarBirlestir(ilk);
  assert.equal(s1.degisti, true);
  assert.deepEqual(s1.ayar, { cihaz_adi: 'Win', sunucu: 'https://ornek', jeton: 'gizli', ek: { a: 1 }, kutuphane_sahibi: 'yerel' });
  assert.equal(ilk.kutuphane_sahibi, undefined, 'girdi nesnesi yerinde değiştirilmemeli');

  // Boş dizgeyse de ekler
  assert.equal(wp.ayarBirlestir({ cihaz_adi: 'Win-2', kutuphane_sahibi: '   ' }).degisti, true);
  assert.equal(wp.ayarBirlestir({ cihaz_adi: 'Win-2', kutuphane_sahibi: '   ' }).ayar.kutuphane_sahibi, 'yerel');

  // Zaten doluysa dokunmaz
  const mevcut = { cihaz_adi: 'Win-GM', kutuphane_sahibi: 'ozel-sahip', baska: 42 };
  const s2 = wp.ayarBirlestir(mevcut);
  assert.equal(s2.degisti, false);
  assert.deepEqual(s2.ayar, mevcut);
});

test('yuvaAyarlariniGuncelle: Win, Win-2, Win-GM yuvalarında atomik günceller', () => {
  const ev = geciciDizin();
  const win1 = path.join(ev, '.cihaz-koprusu');
  const win2 = path.join(ev, '.cihaz-koprusu-2');
  fs.mkdirSync(win1, { recursive: true });
  fs.mkdirSync(win2, { recursive: true });
  fs.writeFileSync(path.join(win1, 'ayar.json'), JSON.stringify({ cihaz_adi: 'Win', jeton: 't1' }));
  fs.writeFileSync(path.join(win2, 'ayar.json'), JSON.stringify({ cihaz_adi: 'Win-2', jeton: 't2', kutuphane_sahibi: 'yerel' }));
  // .cihaz-koprusu-ag henüz yok -> atlananlara girmeli

  const sonuc = wp.yuvaAyarlariniGuncelle(ev);
  assert.equal(sonuc.guncellenen.length, 1);
  assert.equal(sonuc.dokunulmayan.length, 1);
  assert.equal(sonuc.atlanan.length, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(win1, 'ayar.json'), 'utf8')), {
    cihaz_adi: 'Win',
    jeton: 't1',
    kutuphane_sahibi: 'yerel',
  });
  assert.equal(fs.existsSync(path.join(win1, 'ayar.json.yeni')), false, 'geçici .yeni dosyası kalmamalı');
});

test('kopru win-paket: zip ve uygula.ps1 üretir, kullanım satırlarında tek tırnak kullanmaz', () => {
  const hedef = geciciDizin();
  const ciktilar = [];
  const sonuc = wp.calistir(['--hedef', hedef], {
    t: (k, d) => `${k} ${JSON.stringify(d)}`,
    log: s => ciktilar.push(s),
  });

  assert.ok(fs.existsSync(sonuc.zipYolu), 'zip dosyası yazılmalı');
  assert.ok(fs.existsSync(sonuc.ps1Yolu), 'uygula.ps1 yazılmalı');
  assert.match(sonuc.zipAdi, /^(?:[0-9a-f]{7,40}|paket-\d+)\.zip$/);

  const zipListe = wp.zipListele(sonuc.zipYolu);
  assert.ok(zipListe.includes('yerel/kopru.js'));
  assert.ok(zipListe.includes('yerel/win-paket.js'));
  assert.ok(zipListe.includes('kur-bridg3.ps1'));
  assert.ok(!zipListe.some(x => x.includes('node_modules')));

  const ps1Buf = fs.readFileSync(sonuc.ps1Yolu);
  assert.deepEqual([...ps1Buf.subarray(0, 3)], [0xef, 0xbb, 0xbf]);

  // Yönetici kullanım satırları: scp + ssh, ssh içinde tek tırnak '' yok
  assert.match(sonuc.scp, /^scp .* sema:$/);
  assert.match(sonuc.ssh, /^ssh sema powershell .* -File uygula\.ps1 -Paket /);
  assert.ok(!sonuc.ssh.includes("'"), 'ssh komutunda tek tırnak olmamalı');

  // CLI alt komutu (kopru win-paket --kuru)
  const cli = spawnSync(process.execPath, [path.join(__dirname, 'kopru.js'), 'win-paket', '--hedef', hedef, '--kuru'], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stderr);
  assert.match(cli.stdout, /scp /);
  assert.match(cli.stdout, /ssh sema powershell/);
});
