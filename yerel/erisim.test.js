// Uzak erişim denemeleri: node --test yerel/erisim.test.js
// Gerçek ~/.ssh/authorized_keys ve uygulamalara dokunulmaz: geçici dizin ve sahte çalıştırıcı kullanılır.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const erisim = require('./erisim');
const imza = require('./imza');

const DIGER = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDiger diger@makine';
const PC1 = 'from="100.64.0.0/10,192.168.1.0/24" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPc1x pc1-mac';

// Sahte çalıştırıcı: "calisan" kümesindeki uygulamalar pgrep'te çalışıyor görünür; pkill onları
// siler, "inatci"dakiler hariç (kapanmayan uygulama). bildir: Mac uyarıları (gerçek bildirim gitmez).
function ortam(ilk = `# elle yorum\n${DIGER}\n${PC1}\n`, ek = {}) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-erisim-'));
  const anahtarDosyasi = path.join(dizin, 'ssh', 'authorized_keys');
  fs.mkdirSync(path.dirname(anahtarDosyasi));
  if (ilk !== null) fs.writeFileSync(anahtarDosyasi, ilk, { mode: 0o600 });
  const cagrilar = [], uyarilar = [], calisan = new Set(), inatci = new Set();
  const uygulama = a => ['RustDesk'].find(u => a.some(x => x.includes(`${u}\\.app/`)));
  const calistir = async (k, a) => {
    cagrilar.push([k, ...a].join(' '));
    if (k === 'open') calisan.add(['RustDesk'].find(u => a.at(-1).includes(u)));
    if (k === 'pgrep') return calisan.has(uygulama(a)) ? 0 : 1;
    if (k === 'pkill' && !inatci.has(uygulama(a))) calisan.delete(uygulama(a));
    return 0;
  };
  const o = { dizin, anahtarDosyasi, calistir, bildir: (...b) => uyarilar.push(b.join(': ')), ...ek };
  return { o, dizin, anahtarDosyasi, cagrilar, uyarilar, calisan, inatci, oku: () => fs.readFileSync(anahtarDosyasi, 'utf8') };
}
const durumJson = t => JSON.parse(fs.readFileSync(path.join(t.dizin, 'erisim.json'), 'utf8'));

test('kur: authorized_keys\'e dokunmaz (SSH köprünün yönetiminde değil); saklı satır yoksa bir şey yapmaz', async () => {
  const t = ortam();
  const ilk = t.oku();
  const r = await erisim.kur(t.o);
  assert.equal(r.geriKonan, 0);
  assert.equal(t.oku(), ilk);
  assert.deepEqual(fs.readdirSync(t.dizin).sort(), ['ssh']);
});
test('aç: uygulama açılır, SSH istenirse atlanır; kapat: açılan uygulama kapatılır, authorized_keys aynı kalır', { skip: process.platform !== 'darwin' }, async () => {
  const t = ortam();
  const ilk = t.oku();
  const d = await erisim.ac(t.o, { sureDk: 120, hangileri: ['ssh', 'rustdesk'] });
  assert.equal(d.acik, true);
  assert.deepEqual(d.hangileri, ['rustdesk']);
  assert.ok(Math.abs(d.bitis - (Date.now() + 120 * 60000)) < 5000);
  assert.equal(t.oku(), ilk);
  assert.ok(t.cagrilar.some(c => c.startsWith('open -g -a /Applications/RustDesk.app')));
  t.cagrilar.length = 0;
  await erisim.kapat(t.o, 'telefon');
  assert.equal(t.oku(), ilk);
  assert.ok(t.cagrilar.some(c => c.includes('osascript') && c.endsWith('RustDesk')));
  assert.equal(erisim.durum(t.o).acik, false);
  await assert.rejects(erisim.ac(t.o, { sureDk: 60, hangileri: ['ssh'] }), /SSH zaten hep açık/);
});

test('süresiz açma: "Ben kapatana kadar" bitis null, denetle kapatmaz; kapat ve acil kapatır', async () => {
  const t = ortam();
  const d = await erisim.ac(t.o, { sureDk: null, hangileri: ['rustdesk'] });
  assert.equal(d.bitis, null);
  assert.equal(durumJson(t).bitis, null);
  assert.equal(erisim.durum(t.o).acik, true);
  assert.equal(erisim.durum(t.o).bitis, null);
  assert.equal(erisim.sunucuGovdesi(t.o, 'Mac').bitis, null);
  assert.match(erisim.ozet(erisim.durum(t.o)), /kapatılana kadar/);
  for (let i = 0; i < 3; i++) assert.equal((await erisim.denetle(t.o)).degisti, false);
  assert.equal(erisim.durum(t.o).acik, true);
  // Varsayılan da süresiz; süreli açış sonra süresize dönebilir.
  assert.equal((await erisim.ac(t.o, { hangileri: ['rustdesk'] })).bitis, null);
  await erisim.kapat(t.o);
  assert.equal(erisim.durum(t.o).acik, false);
  await erisim.ac(t.o, { sureDk: null, hangileri: ['rustdesk'] });
  assert.equal((await erisim.denetle(t.o, { acil: true })).degisti, true);
  assert.equal(durumJson(t).neden, 'acil');
  // Telefonun süre seçenekleri: süresiz, 1, 4, 12 saat.
  assert.deepEqual(erisim.niyettenIs({ ac: true, sure_dk: null, hangileri: ['rustdesk'] }), { ac: true, sureDk: null, hangileri: ['rustdesk'] });
  assert.deepEqual(erisim.niyettenIs({ ac: true, hangileri: ['rustdesk'] }), { ac: true, sureDk: null, hangileri: ['rustdesk'] });
  for (const dk of [60, 240, 720]) assert.equal(erisim.niyettenIs({ ac: true, sure_dk: dk, hangileri: ['rustdesk'] }).sureDk, dk);
  assert.equal(erisim.sureAdi(null), 'kapatılana kadar');
  assert.equal(erisim.sureAdi(240), '4 sa');
});
test('süre dolunca denetle kapatır', { skip: process.platform !== 'darwin' }, async () => {
  const t = ortam();
  await erisim.kur(t.o);
  await erisim.ac(t.o, { sureDk: 15, hangileri: ['ssh', 'rustdesk'] });
  const f = path.join(t.dizin, 'erisim.json');
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), bitis: Date.now() - 1000 }));
  assert.equal(erisim.durum(t.o).acik, false, 'süresi geçmiş durum açık görünmez');
  t.cagrilar.length = 0;
  const r = await erisim.denetle(t.o);
  assert.equal(r.degisti, true);
  assert.ok(!t.oku().includes(erisim.ISARET));
  assert.ok(t.cagrilar.some(c => c.includes('osascript') && c.endsWith('RustDesk')));
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).neden, 'sure');
  assert.deepEqual(durumJson(t).bekleyenKapat, []);
});

test('acil durdurmada süre bitmeden kapanır', async () => {
  const t = ortam();
  const ilk = t.oku();
  await erisim.ac(t.o, { sureDk: 480, hangileri: ['rustdesk'] });
  assert.equal((await erisim.denetle(t.o)).degisti, false);
  const r = await erisim.denetle(t.o, { acil: true });
  assert.equal(r.degisti, true);
  assert.equal(t.oku(), ilk, 'acil SSH\'ye dokunmaz');
  assert.equal(JSON.parse(fs.readFileSync(path.join(t.dizin, 'erisim.json'), 'utf8')).neden, 'acil');
});
test('acil durdurma RustDesk\'i kapatmaz; SSH açık kalır; tam kilit RustDesk\'i kapatır', { skip: process.platform !== 'darwin' }, async () => {
  const t = ortam();
  const ilk = t.oku();
  await erisim.ac(t.o, { sureDk: 480, hangileri: ['rustdesk'] });
  assert.ok(t.calisan.has('RustDesk'));
  await erisim.denetle(t.o, { acil: true });
  assert.ok(t.calisan.has('RustDesk'), 'RustDesk acilde açık kalır');
  assert.equal(t.oku(), ilk, 'SSH açık kalır');
  assert.ok(!t.cagrilar.some(c => c.startsWith('pkill') && c.includes('RustDesk')));
  assert.deepEqual(durumJson(t).bekleyenKapat, []);
  await erisim.denetle(t.o, { acil: true });
  assert.ok(t.calisan.has('RustDesk'), 'sonraki acil denetimi de kapatmaz');
  await erisim.ac(t.o, { sureDk: 60, hangileri: ['rustdesk'] });
  await erisim.denetle(t.o, { acil: true, tam: true });
  assert.ok(!t.calisan.has('RustDesk'), 'tam kilit RustDesk\'i kapatır');
});
test('kapalıyken işaretli satır denetimde silinmez (SSH köprüden kapanmaz); dosya yoksa oluşturulmaz', async () => {
  const t = ortam(`# elle yorum\n${DIGER}\n${PC1} ${erisim.ISARET}\n`);
  const ilk = t.oku();
  await erisim.denetle(t.o);
  await erisim.denetle(t.o, { acil: true });
  assert.equal(t.oku(), ilk);
  const y = ortam(null);
  await erisim.ac(y.o, { sureDk: 60, hangileri: ['rustdesk'] });
  await erisim.kapat(y.o);
  assert.ok(!fs.existsSync(y.anahtarDosyasi));
});
test('ikinci açış uygulamayı yeniden açmaz; geçersiz süre ve hizmet reddedilir', async () => {
  const t = ortam();
  await erisim.ac(t.o, { sureDk: 60, hangileri: ['rustdesk'] });
  const d = await erisim.ac(t.o, { sureDk: 120, hangileri: ['rustdesk'] });
  assert.deepEqual(d.hangileri, ['rustdesk']);
  assert.equal(t.cagrilar.filter(c => c.includes('RustDesk.app')).length, 1, 'açık uygulama yeniden açılmaz');
  await assert.rejects(erisim.ac(t.o, { sureDk: 5, hangileri: ['ssh'] }), /dakika/);
  await assert.rejects(erisim.ac(t.o, { sureDk: 60, hangileri: ['vnc'] }), /hizmet/);
});

// --- Niyet: imza (yerel/imza.js) + alan denetimi (erisim.niyettenIs), servis.js komutIsle'deki sırayla ---

function telefon(dizin) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const acik = publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
  imza.guvenEkle(dizin, 'tel1', 'Telefon', acik);
  return (alanlar, zaman = Date.now()) => {
    const niyet = { v: 1, id: crypto.randomBytes(8).toString('hex'), telefon: 'tel1', zaman, tur: 'erisim', cihaz: 'Mac', ...alanlar };
    const i = crypto.sign('sha256', Buffer.from(`kopru-niyet-v1\n${imza.kanonik(niyet)}`), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return { niyet: JSON.stringify(niyet), imza: i };
  };
}

test('imzalı, taze niyet geçer ve işe dönüşür', () => {
  const { dizin } = ortam();
  const imzala = telefon(dizin);
  const k = imzala({ ac: true, sure_dk: 120, hangileri: ['ssh', 'rustdesk'] });
  const n = imza.dogrula(dizin, k.niyet, k.imza);
  assert.deepEqual(erisim.niyettenIs(n), { ac: true, sureDk: 120, hangileri: ['rustdesk'] });
  assert.throws(() => imza.dogrula(dizin, k.niyet, k.imza), /daha önce/, 'aynı niyet ikinci kez kullanılamaz');
});
test('imzasız, imzası bozuk, güvenilmeyen telefondan ya da süresi geçmiş niyet reddedilir', () => {
  const { dizin } = ortam();
  const imzala = telefon(dizin);
  const k = imzala({ ac: true, sure_dk: 60, hangileri: ['ssh'] });
  assert.throws(() => imza.dogrula(dizin, k.niyet, null), /imzasız/);
  const bozuk = JSON.stringify({ ...JSON.parse(k.niyet), sure_dk: 720 }); // imzadan sonra süre uzatılmış
  assert.throws(() => imza.dogrula(dizin, bozuk, k.imza), /imza geçersiz/);
  const eski = imzala({ ac: true, sure_dk: 60, hangileri: ['ssh'] }, Date.now() - 31 * 60 * 1000);
  assert.throws(() => imza.dogrula(dizin, eski.niyet, eski.imza), /eski/);
  const yabanci = ortam().dizin; // bu dizinde güvenilen telefon yok
  assert.throws(() => imza.dogrula(yabanci, k.niyet, k.imza), /güvenilen/);
});

test('niyet alanları denetlenir', () => {
  assert.equal(erisim.niyettenIs({ ac: false }).ac, false);
  assert.match(erisim.niyettenIs({ ac: 'evet' }), /aç\/kapat/);
  assert.match(erisim.niyettenIs({ ac: true, sure_dk: 10, hangileri: ['ssh'] }), /dakika/);
  assert.match(erisim.niyettenIs({ ac: true, sure_dk: 721, hangileri: ['ssh'] }), /dakika/);
  assert.match(erisim.niyettenIs({ ac: true, sure_dk: 60, hangileri: [] }), /hizmet/);
  assert.match(erisim.niyettenIs({ ac: true, sure_dk: 60, hangileri: ['ssh', 'telnet'] }), /hizmet/);
});

// --- Denetim düzeltmeleri ---

test('pgrep/pkill uygulamanın tam yoluyla çağrılır (başka süreçlerle karışmaz); çalışmayana osascript gitmez', { skip: process.platform !== 'darwin' }, async () => {
  assert.equal(erisim.surecDeseni('/Applications/RustDesk.app'), '^/Applications/RustDesk\\.app/');
  assert.ok(!new RegExp(erisim.surecDeseni('/Applications/RustDesk.app')).test('/System/Library/PrivateFrameworks/CoreRustDesk.framework/rustdeskd'));
  assert.ok(new RegExp(erisim.surecDeseni('/Applications/RustDesk.app')).test('/Applications/RustDesk.app/Contents/MacOS/rustdesk'));
  const t = ortam();
  await erisim.ac(t.o, { sureDk: 60, hangileri: ['rustdesk'] });
  t.cagrilar.length = 0;
  await erisim.kapat(t.o); // sahte çalıştırıcıda osascript kapatmaz: pkill'e kadar gider
  const surec = t.cagrilar.filter(c => /^(pgrep|pkill) /.test(c));
  assert.ok(surec.length >= 4);
  for (const c of surec) assert.equal(c.replace(/RustDesk/, 'X'), `${c.split(' ')[0]} -U ${process.getuid()} -f ^/Applications/X\\.app/`);
  assert.ok(!t.cagrilar.some(c => / -x /.test(c) || /rustdeskd/.test(c)));
  // Çalışmayan uygulama: yalnız pgrep, osascript (uygulamayı başlatabilir) ve pkill yok.
  const y = ortam();
  fs.writeFileSync(path.join(y.dizin, 'erisim.json'), JSON.stringify({ acik: true, bitis: Date.now() + 60000, hangileri: ['rustdesk'] }));
  await erisim.kapat(y.o);
  assert.deepEqual(y.cagrilar, [`pgrep -U ${process.getuid()} -f ^/Applications/RustDesk\\.app/`]);
});

test('kapanmayan uygulama bekleyenKapat\'a yazılır, tek uyarı verilir, denetle her seferinde yeniden dener', { skip: process.platform !== 'darwin' }, async () => {
  const t = ortam();
  await erisim.ac(t.o, { sureDk: 60, hangileri: ['rustdesk'] });
  t.inatci.add('RustDesk');
  const k = await erisim.kapat(t.o, 'telefon');
  assert.deepEqual(k.bekleyenKapat, ['rustdesk']);
  assert.deepEqual(durumJson(t).bekleyenKapat, ['rustdesk']);
  assert.equal(t.uyarilar.length, 1);
  assert.match(t.uyarilar[0], /RustDesk kapatılamadı/);
  assert.equal(erisim.durum(t.o).acik, false);
  assert.deepEqual(erisim.durum(t.o).bekleyenKapat, ['rustdesk']);
  assert.deepEqual(erisim.sunucuGovdesi(t.o, 'Mac').bekleyen_kapat, ['rustdesk'], 'sunucuya giden durumda görünür');
  assert.match(erisim.ozet(erisim.durum(t.o)), /kapatılamadı: RustDesk/);
  // Hâlâ kapanmıyor: yeniden denenir, ikinci uyarı yok.
  t.cagrilar.length = 0;
  await erisim.denetle(t.o);
  assert.ok(t.cagrilar.some(c => c.startsWith(`pkill -U ${process.getuid()} -f ^/Applications/RustDesk`)));
  assert.equal(t.uyarilar.length, 1);
  assert.deepEqual(durumJson(t).bekleyenKapat, ['rustdesk']);
  // Sonunda kapanır.
  t.inatci.delete('RustDesk');
  const r = await erisim.denetle(t.o);
  assert.deepEqual(r.kapanan, ['rustdesk']);
  assert.deepEqual(durumJson(t).bekleyenKapat, []);
  assert.deepEqual(erisim.sunucuGovdesi(t.o, 'Mac').bekleyen_kapat, []);
  assert.equal(erisim.ozet(erisim.durum(t.o)), 'kapalı');
});

test('servis açılışında içe alma yok: denetle elle duran satıra dokunmaz; servis.js iceAl/kur çağırmaz', async () => {
  const t = ortam();
  const ilk = t.oku();
  assert.equal(erisim.baslat, undefined);
  await erisim.denetle(t.o);
  assert.equal(t.oku(), ilk);
  assert.deepEqual(erisim.saklananlar(t.o), []);
  const servis = fs.readFileSync(path.join(__dirname, 'servis.js'), 'utf8');
  assert.ok(!/erisim\.(iceAl|kur|baslat)\(/.test(servis));
});

test('ssh_yonet ayarı artık okunmaz: SSH hep açık, sunucuya hep ssh_yonet false gider', async () => {
  assert.equal(erisim.secenekler('/x', { erisim: { ssh_yonet: true } }).sshYonet, undefined);
  const t = ortam(`${DIGER}\n${PC1} ${erisim.ISARET}\n`, { sshYonet: true });
  const ilk = t.oku();
  await erisim.ac(t.o, { sureDk: 60, hangileri: ['ssh', 'rustdesk'] });
  await erisim.denetle(t.o);
  await erisim.kapat(t.o);
  assert.equal(t.oku(), ilk);
  assert.equal(erisim.sunucuGovdesi(t.o, 'Mac').ssh_yonet, false);
});
test('eski kurulum → birak: authorized_keys bayt bayt kurulum öncesi haline döner', { skip: process.platform !== 'darwin' }, async () => {
  // Eski ssh_yonet kurulumu: pc1-mac saklamada, kurulum yedeği ve özeti kayıtlı, açıkken işaretli kopya dosyada.
  const ilk = `# elle yorum\n${PC1}\n${DIGER}  \n\nssh-rsa AAAAson son@x`;
  const kalan = `# elle yorum\n${DIGER}  \n\nssh-rsa AAAAson son@x\n`;
  const t = ortam(`${kalan}expiry-time="209901010000",${PC1} ${erisim.ISARET}\n`);
  const yedek = path.join(t.dizin, 'authorized_keys.yedek-20260101-000000');
  fs.writeFileSync(yedek, ilk);
  fs.writeFileSync(path.join(t.dizin, 'erisim-anahtarlari'), `${PC1}\n`);
  fs.writeFileSync(path.join(t.dizin, 'erisim-kurulum.json'), JSON.stringify({ yedek, ozet: crypto.createHash('sha256').update(kalan).digest('hex') }));
  await erisim.ac(t.o, { sureDk: 60, hangileri: ['rustdesk'] });
  const r = await erisim.birak(t.o);
  assert.equal(r.yedektenGeri, true);
  assert.ok(Buffer.from(t.oku()).equals(Buffer.from(ilk)));
  assert.equal(fs.statSync(t.anahtarDosyasi).mode & 0o777, 0o600);
  for (const f of ['erisim-anahtarlari', 'erisim-kurulum.json']) assert.ok(!fs.existsSync(path.join(t.dizin, f)), f);
  assert.ok(!t.calisan.has('RustDesk'), 'açık uygulama kapatılır');
  // Arada başka satır değiştiyse: yedek yazılmaz, saklı satır özgün haliyle sona eklenir.
  const y = ortam(`# elle yorum\n${DIGER}\nssh-rsa AAAAyeni yeni@elle\n`);
  fs.writeFileSync(path.join(y.dizin, 'erisim-anahtarlari'), `${PC1}\n`);
  const r2 = await erisim.birak(y.o);
  assert.equal(r2.yedektenGeri, false);
  assert.equal(y.oku(), `# elle yorum\n${DIGER}\nssh-rsa AAAAyeni yeni@elle\n${PC1}\n`);
});
test('kapatma işi saatlik sınırdan muaf; açma değil', () => {
  const { sinirdenMuaf } = require('./denetim');
  assert.equal(sinirdenMuaf({ tur: 'erisim', ac: false }), true);
  assert.equal(sinirdenMuaf({ tur: 'erisim', ac: true, sureDk: 60, hangileri: ['ssh'] }), false);
  assert.equal(sinirdenMuaf({ tur: 'erisim' }), false, 'imzasız/eksik komut muaf değil');
  assert.equal(sinirdenMuaf({ tur: 'yeni', ac: false }), false);
  const servis = fs.readFileSync(path.join(__dirname, 'servis.js'), 'utf8');
  assert.match(servis, /sinirdenMuaf\(k\) \? null : sinirDenetle\(/);
});

test('kuru kip: kapat, kur ve birak hiçbir dosyaya yazmaz, uygulamalara dokunmaz', async () => {
  const t = ortam();
  await erisim.kur(t.o);
  await erisim.ac(t.o, { sureDk: 60, hangileri: ['ssh', 'rustdesk'] });
  const resim = () => [t.dizin, path.dirname(t.anahtarDosyasi)].flatMap(d => fs.readdirSync(d).sort().map(f => {
    const st = fs.statSync(path.join(d, f));
    return st.isFile() ? `${f}:${st.mtimeMs}:${fs.readFileSync(path.join(d, f), 'utf8')}` : f;
  })).join('\n');
  const once = resim();
  t.cagrilar.length = 0;
  const gunluk = [];
  const k = { ...t.o, kuru: true, gunluk: (...p) => gunluk.push(p.join(' ')) };
  await erisim.kapat(k, 'mac');
  await erisim.denetle(k, { acil: true });
  await erisim.birak(k);
  await erisim.kur({ ...k, sshYonet: false });
  assert.equal(resim(), once);
  assert.deepEqual(t.cagrilar, [], 'sahte çalıştırıcı bile çağrılmaz');
  assert.deepEqual(t.uyarilar, []);
  assert.ok(gunluk.some(g => g.includes('kuru')));
  assert.equal(erisim.durum(t.o).acik, true, 'gerçek durum değişmedi');
});

test('kilit: taze kilit varken işlem beklemez/yazmaz, 2 dakikadan eski kilit bayat sayılır', async () => {
  const t = ortam(undefined, { kilitDeneme: 0 });
  const kilit = path.join(t.dizin, 'erisim.kilit');
  fs.writeFileSync(kilit, '999');
  await assert.rejects(erisim.ac(t.o, { sureDk: 60, hangileri: ['rustdesk'] }), /kilit/);
  assert.ok(!fs.existsSync(path.join(t.dizin, 'erisim.json')));
  const eski = (Date.now() - 3 * 60 * 1000) / 1000;
  fs.utimesSync(kilit, eski, eski);
  await erisim.ac(t.o, { sureDk: 60, hangileri: ['rustdesk'] });
  assert.equal(erisim.durum(t.o).acik, true);
  assert.ok(!fs.existsSync(kilit));
});

test('telefon komutunun sonucu kodla (açma, kapatma, cihazı at): Türkçesi özet ve eski sonuç metniyle birebir; İngilizcesi çevrilmiş', () => {
  const { trMetin, mt } = require('./dil');
  const sshKilit = require('./ssh-kilit');
  const tr = k => trMetin(k.k, k.d), en = k => mt({ dil: 'en' }, k.k, k.d);
  const bitis = Date.now() + 3600e3;
  const durumlar = [{ acik: false, bitis: 0, hangileri: [], bekleyenKapat: [] }, { acik: true, bitis: null, hangileri: ['rustdesk'], bekleyenKapat: [] },
    { acik: true, bitis, hangileri: ['rustdesk'], bekleyenKapat: ['rustdesk'] }, { acik: false, bitis: 0, hangileri: [], bekleyenKapat: ['rustdesk'] }];
  for (const d of durumlar) assert.equal(tr(erisim.ozetKod(d)), erisim.ozet(d));
  // Eski açma metni: `Açık: ${ozet}${uyarilar.length ? ` (${uyarilar.join(' ')})` : ''}`.
  const uyarilar = ['RustDesk bulunamadı: /Uygulamalar/RustDesk.app', 'RustDesk açılamadı'];
  const uyariKodlari = [{ k: 'neden.uygulama_bulunamadi', d: { ad: 'RustDesk', yol: '/Uygulamalar/RustDesk.app' } }, { k: 'neden.uygulama_acilamadi', d: { ad: 'RustDesk' } }];
  for (const d of [{ ...durumlar[2], uyarilar, uyariKodlari }, { ...durumlar[1], uyarilar: uyarilar.slice(1), uyariKodlari: uyariKodlari.slice(1) }, { ...durumlar[1], uyarilar: [], uyariKodlari: [] }]) {
    assert.equal(tr(erisim.acmaSonucu(d)), `Açık: ${erisim.ozet(d)}${d.uyarilar.length ? ` (${d.uyarilar.join(' ')})` : ''}`);
  }
  assert.equal(tr(erisim.kapatmaSonucu({ bekleyenKapat: [] })), 'Uzak erişim kapatıldı.');
  assert.equal(tr(erisim.kapatmaSonucu({ bekleyenKapat: ['rustdesk'] })), 'Uzak erişim kapatıldı; RustDesk kapatılamadı (her dakika yeniden deneniyor).');
  assert.equal(tr(erisim.cihazAtSonucu({ cikan: 2 }, { bekleyenKapat: [] })), '2 SSH anahtar satırı çıkarıldı; RustDesk kapatıldı.');
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-cihaz-at-'));
  const r = sshKilit.cihazAt({ dizin, anahtarDosyasi: path.join(dizin, 'authorized_keys'), makineAnahtarlari: {} }, 'Ofis');
  assert.deepEqual([r.uyari, r.uyariKod], ['Ofis için anahtar eşlemesi yok (ayar.erisim.makine_anahtarlari)', { k: 'neden.cihaz_at_eslesme_yok', d: { makine: 'Ofis' } }]);
  assert.equal(tr(erisim.cihazAtSonucu(r, { bekleyenKapat: ['rustdesk'] })), `${r.uyari}; RustDesk kapatıldı; RustDesk kapatılamadı (yeniden deneniyor).`);
  assert.equal(en(erisim.cihazAtSonucu({ cikan: 1 }, { bekleyenKapat: [] })), 'Removed 1 SSH key line; RustDesk closed.');
  assert.equal(en(erisim.kapatmaSonucu({ bekleyenKapat: ['rustdesk'] })), 'Remote access closed; couldn’t close RustDesk (retrying every minute).');
  assert.equal(en(erisim.acmaSonucu({ ...durumlar[1], uyariKodlari: [] })), 'Open: RustDesk · until turned off');
  for (const k of [erisim.acmaSonucu({ ...durumlar[2], uyariKodlari }), erisim.ozetKod(durumlar[3]), erisim.cihazAtSonucu(r, { bekleyenKapat: ['rustdesk'] })]) assert.doesNotMatch(en(k), /[çğıöşüİ]/, en(k));
  // Niyetin ret nedeni de kodla; niyettenIs aynı Türkçe metni döner.
  for (const n of [{ ac: 'evet' }, { ac: true, sure_dk: 5, hangileri: ['rustdesk'] }, { ac: true, hangileri: ['vnc'] }]) {
    const e = erisim.niyettenIsKodlu(n);
    assert.ok(e.kod?.k.startsWith('neden.erisim_'), JSON.stringify(n));
    assert.equal(e.message, erisim.niyettenIs(n));
    assert.equal(tr(e.kod), e.message);
  }
  assert.deepEqual(erisim.niyettenIsKodlu({ ac: true, sure_dk: 5, hangileri: ['rustdesk'] }).kod, { k: 'neden.erisim_sure', d: { alt: 15, ust: 720 } });
  fs.rmSync(dizin, { recursive: true, force: true });
});
