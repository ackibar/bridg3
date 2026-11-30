// Windows Hello sınır testleri (ana/hello.js): kimlik/ad sınırları, neden kırpma, çıkış kodları, PowerShell
// çıktısının bozuk/eksik olması, base64url dönüşümü, ortam değişkenleri ve oturum belgesi baytları.
// Electron, ağ ve süreç sahtedir; gerçek PowerShell çalışmaz. Kullanıcı/uzak-terminal testlerinin kapsadığı
// temel akışlar (0/3/4, iki anahtar adı, oturum belgesinin tek örneği) burada yinelenmez.

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const hello = require('../ana/hello');
const { t, dilKur, etkinDil } = require('../ana/dil');

function surec({ kod = 0, cikti = '', hata = '', parcali = false, hataOlayi, yakala } = {}) {
  return (komut, arg, sec) => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter();
    c.stderr = new EventEmitter();
    c.kill = () => { c.olduruldu = true; };
    if (yakala) yakala.push({ komut, arg, sec, c });
    setImmediate(() => {
      if (hataOlayi) { c.emit('error', hataOlayi); return; }
      if (cikti) {
        if (parcali) {
          const orta = Math.ceil(cikti.length / 2);
          c.stdout.emit('data', Buffer.from(cikti.slice(0, orta)));
          c.stdout.emit('data', Buffer.from(cikti.slice(orta)));
        } else c.stdout.emit('data', Buffer.from(cikti));
      }
      if (hata) c.stderr.emit('data', Buffer.from(hata));
      c.emit('close', kod);
    });
    return c;
  };
}

const kodlanmis = betik => Buffer.from(betik, 'utf16le').toString('base64');

test('anahtarAdi: 2 ve 32 hane kabul, 1 ve 33 hane red; küçük harf, rakam, tire', () => {
  assert.equal(hello.ANAHTAR_ADI, 'Bridg3-terminal');
  assert.equal(hello.anahtarAdi(), 'Bridg3-terminal');
  assert.equal(hello.anahtarAdi('yerel'), 'Bridg3-terminal');
  assert.equal(hello.anahtarAdi('ab'), 'Bridg3-terminal-ab');
  assert.equal(hello.anahtarAdi('a1-b2'), 'Bridg3-terminal-a1-b2');
  assert.equal(hello.anahtarAdi('a' + 'b'.repeat(31)), 'Bridg3-terminal-a' + 'b'.repeat(31));
  for (const k of ['a', 'a' + 'b'.repeat(32), 'Ab', '1a', '-ab', '_ab', 'ab_c', 'ab c', ' ab', 'ab ', 'yerel!', '']){
    assert.throws(() => hello.anahtarAdi(k), /geçersiz/, JSON.stringify(k));
  }
  assert.throws(() => hello.anahtarAdi(42), /geçersiz/);
});

test('anahtarAdi: satır sonu ve metin olmayan kimlikler reddedilir', () => {
  for (const k of ['ab\n', 'yerel\n', 'ab\r\n', null, true, false, {}, []]) {
    assert.throws(() => hello.anahtarAdi(k), /geçersiz/, JSON.stringify(k));
  }
});

test('helloDogrula nedeni: boş/0 varsayılan, 42 metne çevrilir, 120 sınırı, 121+ kırpılır', async () => {
  const cagrilar = [];
  const kos = (kod = 0) => surec({ kod, yakala: cagrilar });
  await hello.helloDogrula('a'.repeat(120), { platform: 'win32', calistir: kos() });
  await hello.helloDogrula('b'.repeat(121), { platform: 'win32', calistir: kos() });
  await hello.helloDogrula('c'.repeat(500), { platform: 'win32', calistir: kos() });
  await hello.helloDogrula('', { platform: 'win32', calistir: kos() });
  await hello.helloDogrula(0, { platform: 'win32', calistir: kos() });
  await hello.helloDogrula(42, { platform: 'win32', calistir: kos() });
  assert.equal(cagrilar[0].sec.env.BRIDG3_HELLO_NEDEN, 'a'.repeat(120));
  assert.equal(cagrilar[1].sec.env.BRIDG3_HELLO_NEDEN, 'b'.repeat(120));
  assert.equal(cagrilar[2].sec.env.BRIDG3_HELLO_NEDEN, 'c'.repeat(120));
  assert.equal(cagrilar[3].sec.env.BRIDG3_HELLO_NEDEN, 'Bridg3');
  assert.equal(cagrilar[4].sec.env.BRIDG3_HELLO_NEDEN, 'Bridg3');
  assert.equal(cagrilar[5].sec.env.BRIDG3_HELLO_NEDEN, '42');
  for (const { komut, arg, sec } of cagrilar) {
    assert.equal(komut, 'powershell.exe');
    assert.deepEqual(arg, ['-NoProfile', '-NonInteractive', '-EncodedCommand', kodlanmis(hello.BETIK)]);
    assert.equal(sec.stdio, 'ignore');
    assert.equal(sec.windowsHide, true);
    assert.equal(sec.env.BRIDG3_HELLO_IS, 'dogrula');
  }
});

test('helloDogrula: 0 dışındaki bilinmeyen kodlar (1, 2, 5, 255) doğrulanmadı sayılır', async () => {
  for (const kod of [1, 2, 5, 255]) {
    await assert.rejects(
      hello.helloDogrula('x', { platform: 'win32', calistir: surec({ kod }) }),
      e => e instanceof hello.HelloHatasi && e.message === t('masaustu.hello.dogrulanmadi'),
      String(kod),
    );
  }
});

test('kullanilabilirMi: 0 dışındaki kodlar ve Windows olmayan platformlar false; süreç açılmaz', async () => {
  for (const kod of [1, 4, 255]) {
    assert.equal(await hello.kullanilabilirMi({ platform: 'win32', calistir: surec({ kod }) }), false);
  }
  for (const platform of ['linux', 'darwin', 'win32 ', 'Win32', 'WINDOWS', 'windows']) {
    let acildi = false;
    const calistir = () => { acildi = true; throw new Error('açılmamalı'); };
    assert.equal(await hello.kullanilabilirMi({ platform, calistir }), false, platform);
    assert.equal(acildi, false, platform);
  }
});

test('destek: base64 standart → base64url, eksik/boş acik null', async () => {
  const kos = yanit => hello.terminalAnahtari({ platform: 'win32', calistir: surec({ cikti: typeof yanit === 'string' ? yanit : JSON.stringify(yanit) }) });
  assert.deepEqual(await kos({ durum: 'var', acik: '+/7/' }).destek(), { durum: 'var', acik: '-_7_' });
  assert.deepEqual(await kos({ durum: 'var', acik: '/w==' }).destek(), { durum: 'var', acik: '_w' });
  assert.deepEqual(await kos(' \n{"durum":"var","acik":"/w=="}\n ').destek(), { durum: 'var', acik: '_w' });
  assert.deepEqual(await kos({ durum: 'destek' }).destek(), { durum: 'destek', acik: null });
  assert.deepEqual(await kos({ durum: 'yok' }).destek(), { durum: 'yok', acik: null });
  assert.deepEqual(await kos({ durum: 'var', acik: '' }).destek(), { durum: 'var', acik: null });
});

test('terminalAnahtari: betik kodlanmış, AD/IS/VERI ortamda, kabuk yok, stdio boru', async () => {
  const cagrilar = [];
  const calistir = (komut, arg, sec) => {
    cagrilar.push({ komut, arg, sec });
    const yanit = sec.env.BRIDG3_HELLO_IS === 'imzala'
      ? { durum: 'tamam', imza: '/w==', acik: '+/7/' }
      : { durum: 'var', acik: 'YQ==' };
    return surec({ cikti: JSON.stringify(yanit) })(komut, arg, sec);
  };
  const h = hello.terminalAnahtari({ platform: 'win32', kullanici: 'sema', calistir });
  assert.deepEqual(await h.destek(), { durum: 'var', acik: 'YQ' });
  const d = cagrilar[0];
  assert.equal(d.komut, 'powershell.exe');
  assert.deepEqual(d.arg.slice(0, -1), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']);
  assert.equal(Buffer.from(d.arg.at(-1), 'base64').toString('utf16le'), hello.ANAHTAR_BETIGI);
  assert.equal(d.sec.env.BRIDG3_HELLO_AD, 'Bridg3-terminal-sema');
  assert.equal(d.sec.env.BRIDG3_HELLO_IS, 'destek');
  assert.equal(d.sec.env.BRIDG3_HELLO_VERI, undefined);
  assert.deepEqual(d.sec.stdio, ['ignore', 'pipe', 'pipe']);
  assert.equal(d.sec.windowsHide, true);

  assert.deepEqual(await h.imzala(Buffer.from([0xff])), { imza: '_w', acik: '-_7_' });
  assert.equal(cagrilar[1].sec.env.BRIDG3_HELLO_VERI, Buffer.from([0xff]).toString('base64'));
  await h.imzala(Uint8Array.from([1, 2, 3]));
  assert.equal(cagrilar[2].sec.env.BRIDG3_HELLO_VERI, 'AQID');
  await h.imzala('');
  assert.equal(cagrilar[3].sec.env.BRIDG3_HELLO_VERI, '');
  const once = cagrilar.length;
  await assert.rejects(h.imzala(), e => e instanceof TypeError);
  assert.equal(cagrilar.length, once, 'veri yoksa süreç açılmaz');
});

test('terminalAnahtari: olustur başarı/eksik acik ve bilinmeyen durum hataları', async () => {
  const h = yanit => hello.terminalAnahtari({ platform: 'win32', calistir: surec({ cikti: JSON.stringify(yanit) }) });
  assert.equal(await h({ durum: 'tamam', acik: '/w==' }).olustur(), '_w');
  assert.equal(await h({ durum: 'tamam' }).olustur(), '');
  await assert.rejects(h({ durum: 'SecurityDeviceLocked' }).olustur(), e => e.hello === 'SecurityDeviceLocked' && e.message === t('masaustu.hello.durum.aygit_kilitli'));
  await assert.rejects(h({ durum: 'Beklenmedik' }).olustur(), e => e.hello === 'Beklenmedik' && /Beklenmedik/.test(e.message));
  assert.deepEqual(await h({ durum: 'tamam' }).imzala(Buffer.from('x')), { imza: '', acik: '' }, 'eksik alanlar boş metne döner');
});

test('terminalAnahtari: Windows dışında süreç açılmaz; destek yok, olustur/imzala yok hatası', async () => {
  let acildi = 0;
  const calistir = () => { acildi++; throw new Error('açılmamalı'); };
  for (const platform of ['linux', 'darwin', 'win32 ', '']) {
    const h = hello.terminalAnahtari({ platform, kullanici: 'yerel', calistir });
    assert.deepEqual(await h.destek(), { durum: 'yok', acik: null }, platform);
    await assert.rejects(h.olustur(), e => e.hello === 'yok', platform);
    await assert.rejects(h.imzala(Buffer.from('x')), e => e.hello === 'yok', platform);
  }
  assert.equal(acildi, 0);
});

test('bozuk/eksik PowerShell çıktısı: çıkış kodu + son hata satırı, yanıt yok, JSON birleşik', async () => {
  const h = secenek => hello.terminalAnahtari({ platform: 'win32', calistir: surec(secenek) });
  await assert.rejects(h({ kod: 7, hata: 'satır1\nsatır2\n' }).destek(), e => e.message === t('masaustu.hello.cagrilamadi', { kod: 7, ayrinti: 'satır2' }));
  await assert.rejects(h({ kod: 3, cikti: 'bozuk\n' }).destek(), e => e.message === t('masaustu.hello.cagrilamadi', { kod: 3, ayrinti: 'bozuk' }));
  await assert.rejects(h({ cikti: '  \n\t ' }).destek(), e => e.message === t('masaustu.hello.cagrilamadi', { kod: 0, ayrinti: t('masaustu.hello.yanit_yok') }));
  await assert.rejects(h({ cikti: '{"durum":"var"}{"durum":"var"}' }).destek(), /çağrılamadı/);
  await assert.rejects(h({ cikti: 'log\n{"durum":"var"}' }).destek(), /çağrılamadı/);
  const hata = new Error('ENOENT');
  await assert.rejects(h({ hataOlayi: hata }).destek(), e => e === hata);
  const parcali = h({ cikti: '{"durum":"var","acik":"/w=="}\n', parcali: true });
  assert.deepEqual(await parcali.destek(), { durum: 'var', acik: '_w' });
});

test('durum eşlemesi: yedi bilinen durum ayrı metin, bilinmeyen durum {durum} ile; hata .hello taşır', () => {
  const durumlar = ['yok', 'UserCanceled', 'UserPrefersPassword', 'NotFound', 'SecurityDeviceLocked', 'CredentialAlreadyExists', 'UnknownError'];
  const anahtarlar = {
    yok: 'masaustu.hello.durum.yok', UserCanceled: 'masaustu.hello.durum.iptal', UserPrefersPassword: 'masaustu.hello.durum.parola',
    NotFound: 'masaustu.hello.durum.anahtar_yok', SecurityDeviceLocked: 'masaustu.hello.durum.aygit_kilitli',
    CredentialAlreadyExists: 'masaustu.hello.durum.anahtar_var', UnknownError: 'masaustu.hello.durum.bilinmeyen',
  };
  const metinler = new Set();
  for (const durum of durumlar) {
    const e = hello.hataVer(durum);
    assert.equal(e.hello, durum);
    assert.equal(e.message, hello.DURUM_METNI[durum]);
    assert.equal(e.message, t(anahtarlar[durum]));
    metinler.add(e.message);
  }
  assert.equal(metinler.size, durumlar.length, 'her durumun metni ayrı');
  const bilinmeyen = hello.hataVer('BeklenmedikDurum');
  assert.equal(bilinmeyen.hello, 'BeklenmedikDurum');
  assert.match(bilinmeyen.message, /BeklenmedikDurum/);
  assert.equal(hello.DURUM_METNI.BeklenmedikDurum, undefined);
});

test('DURUM_METNI: kalıtımdan gelen anahtarlar (toString, constructor) undefined döner ve bilinmeyen durum sayılır', () => {
  for (const k of ['toString', 'constructor', '__proto__', 'valueOf', 'hasOwnProperty']) {
    assert.equal(hello.DURUM_METNI[k], undefined, k);
    assert.match(hello.hataVer(k).message, new RegExp(k));
  }
});

test('oturumBelgesi: kanonik tam nesneyle çağrılır, ek alanlar geçmez, baytlar UTF-8 ve ön ek sabit', () => {
  let yakalanan = null;
  const belge = hello.oturumBelgesi({ telefon: 't', acik: 'a', bas: 0, bitis: 0, ekstra: 'yok' }, o => { yakalanan = o; return 'K'; });
  assert.deepEqual(yakalanan, { v: 1, telefon: 't', acik: 'a', bas: 0, bitis: 0 });
  assert.equal(Buffer.isBuffer(belge), true);
  assert.equal(belge.toString(), 'kopru-oturum-v1\nK');
  assert.deepEqual(belge.subarray(0, 16), Buffer.from('kopru-oturum-v1\n'));
  const unicode = hello.oturumBelgesi({ telefon: 'Türkçe ☃', acik: 'a', bas: 1, bitis: 2 }, JSON.stringify);
  assert.equal(unicode.toString('utf8'), 'kopru-oturum-v1\n{"v":1,"telefon":"Türkçe ☃","acik":"a","bas":1,"bitis":2}');
  assert.equal(hello.oturumBelgesi({}, () => '').toString(), 'kopru-oturum-v1\n');
  assert.throws(() => hello.oturumBelgesi({}, undefined), TypeError);
});

test('betikler: Hello sorgusu anahtar adını/verisini betiğe koymaz; iki betik de WinRT ve çıkış kodlarını taşır', () => {
  assert.match(hello.BETIK, /UserConsentVerifier/);
  assert.match(hello.BETIK, /CheckAvailabilityAsync/);
  assert.match(hello.BETIK, /RequestVerificationAsync/);
  assert.match(hello.BETIK, /exit 3/);
  assert.match(hello.BETIK, /exit 4/);
  assert.doesNotMatch(hello.BETIK, /BRIDG3_HELLO_AD|BRIDG3_HELLO_VERI/);
  assert.match(hello.ANAHTAR_BETIGI, /KeyCredentialManager/);
  assert.match(hello.ANAHTAR_BETIGI, /IsSupportedAsync/);
  assert.match(hello.ANAHTAR_BETIGI, /RequestCreateAsync/);
  assert.match(hello.ANAHTAR_BETIGI, /ReplaceExisting/);
  assert.match(hello.ANAHTAR_BETIGI, /RequestSignAsync/);
  assert.match(hello.ANAHTAR_BETIGI, /BRIDG3_HELLO_AD/);
  assert.match(hello.ANAHTAR_BETIGI, /BRIDG3_HELLO_VERI/);
  assert.doesNotMatch(hello.ANAHTAR_BETIGI, /Bridg3-terminal/);
});

test('iki dilde de marka adları (Windows Hello, Bridg3) çevrilmez', () => {
  const onceki = etkinDil();
  try {
    dilKur('en', 'en-US');
    assert.match(hello.DURUM_METNI.yok, /Windows Hello/);
    assert.match(hello.hataVer('UserCanceled').message, /Windows Hello/);
    assert.match(t('masaustu.hello.devam', { ad: 'Sema' }), /^Bridg3: continue as Sema$/);
    dilKur('tr', 'tr-TR');
    assert.match(hello.DURUM_METNI.yok, /Windows Hello/);
    assert.match(t('masaustu.hello.devam', { ad: 'Sema' }), /^Bridg3: Sema olarak devam et$/);
  } finally {
    dilKur(onceki === 'en' ? 'en' : 'tr');
  }
});
