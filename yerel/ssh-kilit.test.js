// SSH koruması, cihazı at, tam kilit ve kilit-ac denemeleri: node --test yerel/ssh-kilit.test.js
// Gerçek ~/.ssh/authorized_keys'e dokunulmaz: geçici dizin ve sahte çalıştırıcı kullanılır.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const erisim = require('./erisim');
const sshKilit = require('./ssh-kilit');

const DIGER = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDiger diger@makine';
const PC1 = 'from="100.64.0.0/10" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPc1x pc1-mac';
const PC1_2 = 'ssh-rsa AAAAB3NzaPc12 PC1-MAC';
// Sonda satır sonu yok, boşluklu ve boş satır var: bayt bayt karşılaştırma için.
const ILK = `# elle yorum\n${PC1}\n${DIGER}  \n\n${PC1_2}\nssh-rsa AAAAson son@x`;

function ortam(ilk = ILK, ek = {}) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-sshkilit-'));
  const anahtarDosyasi = path.join(dizin, 'ssh', 'authorized_keys');
  fs.mkdirSync(path.dirname(anahtarDosyasi));
  if (ilk !== null) fs.writeFileSync(anahtarDosyasi, ilk, { mode: 0o600 });
  const cagrilar = [], calisan = new Set();
  const uygulama = a => ['RustDesk'].find(u => a.some(x => x.includes(`${u}\\.app/`)));
  const calistir = async (k, a) => {
    cagrilar.push([k, ...a].join(' '));
    if (k === 'open') calisan.add(['RustDesk'].find(u => a.at(-1).includes(u)));
    if (k === 'pgrep') return calisan.has(uygulama(a)) ? 0 : 1;
    if (k === 'pkill') calisan.delete(uygulama(a));
    return 0;
  };
  const o = { dizin, anahtarDosyasi, calistir, bildir: () => {}, ...ek };
  return { o, dizin, anahtarDosyasi, cagrilar, calisan, oku: () => fs.readFileSync(anahtarDosyasi) };
}

// --- SSH hep açık: kapat, acil ve aç yolları authorized_keys'e dokunamaz ---

test('kapat, denetle (süre ve acil) ve aç authorized_keys\'e bayt bayt dokunmaz; işaretli satır bile kalır', async () => {
  const ilk = `${ILK}\n${PC1} ${erisim.ISARET}\n`;
  const t = ortam(ilk);
  const once = t.oku(), mt = fs.statSync(t.anahtarDosyasi).mtimeMs;
  await erisim.ac(t.o, { sureDk: 60, hangileri: ['rustdesk', 'ssh'] });
  await erisim.denetle(t.o);
  await erisim.kapat(t.o, 'telefon');
  await erisim.ac(t.o, { sureDk: null, hangileri: ['rustdesk'] });
  await erisim.denetle(t.o, { acil: true });
  await erisim.kapat(t.o, 'cihaz-at');
  assert.ok(t.oku().equals(once));
  assert.equal(fs.statSync(t.anahtarDosyasi).mtimeMs, mt, 'dosyaya yazılmadı bile');
  assert.ok(!fs.existsSync(path.join(t.dizin, 'erisim-anahtarlari')));
});

test('koruma: kapat/acil/ac yolunda authorized_keys yazımı yalnız tam kilitle geçer; yetkisiz yazım hep reddedilir', async () => {
  const t = ortam();
  for (const yol of ['kapat', 'acil', 'ac']) {
    for (const yetki of ['cihaz-at', 'kilit-ac', 'birak']) {
      await assert.rejects(sshKilit.korumaAltinda(yol, async () => sshKilit.anahtarlariYaz(t.o, '', yetki)), /yalnız tam kilit/, `${yol}/${yetki}`);
    }
    // Zaman uyumsuz iş içinde de bağlam korunur.
    await assert.rejects(sshKilit.korumaAltinda(yol, async () => { await new Promise(r => setTimeout(r, 1)); sshKilit.anahtarlariYaz(t.o, '', 'cihaz-at'); }), /yalnız tam kilit/);
  }
  assert.throws(() => sshKilit.anahtarlariYaz(t.o, '', 'kapat'), /yetki yok/);
  assert.throws(() => sshKilit.anahtarlariYaz(t.o, '', undefined), /yetki yok/);
  assert.ok(t.oku().equals(Buffer.from(ILK)), 'reddedilen yazımlar dosyayı değiştirmedi');
  // Tam kilit acil yolundan geçer (5b).
  await sshKilit.korumaAltinda('acil', async () => sshKilit.tamKilit(t.o));
  assert.equal(t.oku().length, 0);
  assert.equal(sshKilit.korunanYol(), null, 'bağlam dışına sızmaz');
});

test('erisim.js ve servis.js authorized_keys\'e yalnız ssh-kilit üzerinden yazar; erisim.js\'te SSH aç/kapat yolu yok', () => {
  const kod = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
  for (const f of ['servis.js', 'uzak-erisim.js', 'kopru.js']) assert.ok(!/'\.ssh', 'authorized_keys'/.test(kod(f)), `${f} authorized_keys yolunu kendisi kurmaz`);
  const e = kod('erisim.js');
  assert.equal((e.match(/anahtarDosyasi\(o\)/g) || []).length, 1, 'erisim.js dosyayı yalnız okur (sshGeriVer)');
  assert.equal((e.match(/anahtarlariYaz\(/g) || []).length, 1, 'erisim.js\'te tek yazım (eski kurulumu geri verme)');
  assert.match(e, /anahtarlariYaz\(o, geri, 'birak'\)/);
  assert.deepEqual(erisim.HIZMETLER, ['rustdesk']);
  assert.equal(erisim.sunucuGovdesi(ortam().o, 'Mac').ssh_yonet, false);
});

test('eski ssh_yonet kurulumundan kalan saklı satır servis açılışında geri konur; tam kilitliyken konmaz', async () => {
  const t = ortam(`# elle yorum\n${DIGER}\n`);
  fs.writeFileSync(path.join(t.dizin, 'erisim-anahtarlari'), `${PC1}\n`);
  const r = await erisim.sshGeriVer(t.o);
  assert.equal(r.geriKonan, 1);
  assert.equal(t.oku().toString(), `# elle yorum\n${DIGER}\n${PC1}\n`);
  assert.ok(!fs.existsSync(path.join(t.dizin, 'erisim-anahtarlari')));
  const y = ortam(`${DIGER}\n`);
  fs.writeFileSync(path.join(y.dizin, 'erisim-anahtarlari'), `${PC1}\n`);
  sshKilit.tamKilit(y.o);
  assert.equal((await erisim.sshGeriVer(y.o)).kilitli, true);
  assert.equal(y.oku().length, 0);
});

// --- Cihazı at ---

test('cihazı at: makinenin satırları çıkar ve yedeklenir, öbürleri bayt bayt kalır; eşlemesiz makine dokunulmaz', async () => {
  const t = ortam();
  const r = sshKilit.cihazAt(t.o, 'PC1');
  assert.equal(r.cikan, 2, 'pc1-mac ve PC1-MAC (büyük/küçük harf)');
  assert.equal(t.oku().toString(), `# elle yorum\n${DIGER}  \n\nssh-rsa AAAAson son@x`);
  assert.equal(path.dirname(r.yedek), path.join(t.dizin, 'atilan-anahtarlar'));
  assert.match(path.basename(r.yedek), /^PC1-\d{8}-\d{6}$/);
  assert.equal(fs.readFileSync(r.yedek, 'utf8'), `${PC1}\n${PC1_2}\n`);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(r.yedek).mode & 0o777, 0o600);
    assert.equal(fs.statSync(t.anahtarDosyasi).mode & 0o777, 0o600);
  }
  // İkinci kez: çıkacak satır yok.
  assert.equal(sshKilit.cihazAt(t.o, 'PC1').cikan, 0);
  // Eşleme ayardan: başka makine; eşlemesi olmayan makine hiçbir şeyi silmez.
  const y = ortam(ILK, { makineAnahtarlari: { LAPTOP: ['diger@makine'] } });
  assert.match(sshKilit.cihazAt(y.o, 'PC1').uyari, /eşlemesi yok/);
  assert.ok(y.oku().equals(Buffer.from(ILK)));
  assert.equal(sshKilit.cihazAt(y.o, 'laptop').cikan, 1);
  assert.ok(!y.oku().toString().includes('diger@makine'));
  assert.deepEqual(erisim.secenekler('/x', { erisim: { makine_anahtarlari: { X: ['x@y'] } } }).makineAnahtarlari, { X: ['x@y'] });
});

test('cihazı at tam kilitliyken kilit yedeğinden de çıkarır: kilit açılınca atılan anahtar geri gelmez', async () => {
  const t = ortam();
  sshKilit.tamKilit(t.o);
  sshKilit.cihazAt(t.o, 'PC1');
  const r = sshKilit.kilitAc(t.o, { ortam: {} });
  assert.equal(r.acildi, true);
  assert.equal(t.oku().toString(), `# elle yorum\n${DIGER}  \n\nssh-rsa AAAAson son@x`);
});

// --- Tam kilit → kilit-ac ---

test('tam kilit → kilit-ac: authorized_keys bayt bayt geri döner; yedek ve kayıt önce yazılır', async () => {
  const t = ortam();
  const once = t.oku();
  const k = await sshKilit.korumaAltinda('acil', async () => sshKilit.tamKilit(t.o, { neden: 'telefon', kimden: 'Redmi' }));
  assert.equal(k.yeni, true);
  assert.equal(k.satir, 4);
  assert.equal(t.oku().length, 0, 'dosya boş');
  const kayit = sshKilit.kilitKaydi(t.o);
  assert.equal(kayit.neden, 'telefon');
  assert.ok(fs.readFileSync(kayit.yedek).equals(once));
  if (process.platform !== 'win32') assert.equal(fs.statSync(kayit.yedek).mode & 0o777, 0o600);
  assert.equal(sshKilit.kilitliMi(t.o), true);
  assert.equal(erisim.durum(t.o).sshKilitli, true);
  // İkinci tam kilit bir şey değiştirmez.
  assert.equal(sshKilit.tamKilit(t.o).yeni, false);
  // Telefondan acili kaldırmak SSH'yi geri getirmez: denetle/kapat/sshGeriVer dosyaya dokunmaz.
  await erisim.denetle(t.o);
  await erisim.kapat(t.o);
  await erisim.sshGeriVer(t.o);
  assert.equal(t.oku().length, 0);
  const r = sshKilit.kilitAc(t.o, { ortam: {} });
  assert.equal(r.acildi, true);
  assert.ok(t.oku().equals(once), 'bayt bayt aynı');
  assert.equal(sshKilit.kilitliMi(t.o), false);
  assert.equal(sshKilit.kilitAc(t.o, { ortam: {} }).acildi, false, 'kilit yokken bir şey yapmaz');
});

test('kilitliyken eklenen satır: yeni tam kilit ek yedeğe alır; kilit-ac yalnız yedeği geri koyar, dosyada kalanı sona ekler', () => {
  const t = ortam();
  sshKilit.tamKilit(t.o);
  fs.writeFileSync(t.anahtarDosyasi, 'ssh-rsa AAAAsizma sizma@x\n');
  const k = sshKilit.tamKilit(t.o);
  assert.equal(k.yeni, false);
  assert.equal(t.oku().length, 0);
  assert.equal(sshKilit.kilitKaydi(t.o).ekler.length, 1);
  fs.writeFileSync(t.anahtarDosyasi, 'ssh-rsa AAAAyerel yerel@mac\n');
  const r = sshKilit.kilitAc(t.o, { ortam: {} });
  assert.equal(r.ekler, 1);
  assert.equal(t.oku().toString(), `${ILK}\nssh-rsa AAAAyerel yerel@mac\n`);
});

test('dosya yokken tam kilit ve kilit-ac: dosya yine yok kalır', () => {
  const t = ortam(null);
  sshKilit.tamKilit(t.o);
  assert.equal(sshKilit.kilitliMi(t.o), true);
  sshKilit.kilitAc(t.o, { ortam: {} });
  assert.ok(!fs.existsSync(t.anahtarDosyasi));
});

test('kilit-ac SSH oturumundan reddedilir (SSH_CONNECTION, SSH_CLIENT, SSH_TTY); değişen yedekte durur', () => {
  const t = ortam();
  sshKilit.tamKilit(t.o);
  for (const a of ['SSH_CONNECTION', 'SSH_CLIENT', 'SSH_TTY']) {
    assert.throws(() => sshKilit.kilitAc(t.o, { ortam: { [a]: '100.64.50.20 63719 100.64.50.10 22' } }), /SSH oturumundan/);
  }
  assert.equal(t.oku().length, 0);
  assert.equal(sshKilit.kilitliMi(t.o), true);
  fs.appendFileSync(sshKilit.kilitKaydi(t.o).yedek, 'ssh-rsa AAAAkotu kotu@x\n');
  assert.throws(() => sshKilit.kilitAc(t.o, { ortam: {} }), /özet tutmuyor/);
  assert.equal(t.oku().length, 0);
});

test('kopru kilit-ac komutu SSH_CONNECTION varken hiçbir şeye dokunmadan reddeder', { skip: process.platform !== 'darwin' && 'yalnız macOS' }, () => {
  const ev = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-ev-'));
  const r = spawnSync(process.execPath, [path.join(__dirname, 'kopru.js'), 'kilit-ac'], {
    env: { PATH: process.env.PATH, HOME: ev, SSH_CONNECTION: '100.64.50.20 63719 100.64.50.10 22' }, encoding: 'utf8', timeout: 20000,
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr + r.stdout, /SSH oturumundan çalışmaz/);
});

test('kuru kip: cihazı at, tam kilit ve kilit-ac dosyaya yazmaz', () => {
  const t = ortam();
  const gunluk = [];
  const k = { ...t.o, kuru: true, gunluk: (...p) => gunluk.push(p.join(' ')) };
  sshKilit.cihazAt(k, 'PC1');
  sshKilit.tamKilit(k);
  assert.ok(t.oku().equals(Buffer.from(ILK)));
  assert.deepEqual(fs.readdirSync(t.dizin), ['ssh']);
  assert.ok(gunluk.some(g => g.includes('kuru')));
});
