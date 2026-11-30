'use strict';
require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const havuz = require('./havuz');
const havuzTur = require('./havuz-tur');

test('havuz ekle, listele, sırala ve durum güncelle', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-test-'));
  const a = havuz.ekle(d, { baslik: 'normal', metin: 'metin', oncelik: 1 }, '2026-01-02');
  const b = havuz.ekle(d, { baslik: 'öncelikli', metin: 'metin', oncelik: 3 }, '2026-01-03');
  assert.deepEqual(havuz.sonraki(d).map(x => x.id), [b.id, a.id]);
  assert.equal(havuz.isaretle(d, a.id, 'gonderildi', { gorevId: 'g-1' }).gorevId, 'g-1');
  assert.equal(havuz.listele(d).find(x => x.id === a.id).durum, 'gonderildi');
});

test('atomik yazma geçici dosya bırakmadan geçerli JSON üretir', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-atomik-'));
  havuz.ekle(d, { baslik: 'x', metin: 'y' });
  assert.equal(JSON.parse(fs.readFileSync(havuz.dosya(d), 'utf8')).length, 1);
  assert.deepEqual(fs.readdirSync(d), ['havuz.json']);
});

test('havuz turu görev imzasına alıcı seçimini ve gönderenin yerel kullanıcısını geçirir', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-imza-'));
  havuz.ekle(d, { baslik: 'iş', metin: 'metin' });
  let gonderilen;
  await havuzTur.tur({ ayar: { havuz_otomatik: true }, dizin: d,
    kararlar: [{ hesap: 'Mac-2', vites: 'ucuz', eszamanli: 1 }],
    durum: async () => ({ yerel: 'sema', cihazlar: [{ ad: 'Mac-2', hesap: 'hesap-2', makine: 'Mac' }], kullanim: {} }),
    gonder: async g => { gonderilen = g; return { id: 'g-1' }; } });
  assert.equal(gonderilen.kullanici, 'sema');
  assert.deepEqual(gonderilen.secim, { kime: 'Mac-2', hesap: 'hesap-2', makine: 'Mac', sabit: true, neden: null });
  assert.equal(havuz.listele(d)[0].gorevId, 'g-1');
});

test('Mac-OC havuz görevi ekip imzasıyla onaysız başlar, imzasız görev onay ister', async () => {
  const crypto = require('node:crypto');
  const ekip = require('../mcp/ekip');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-oc-'));
  const ocDizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-oc-'));
  const ayar = { cihaz: 'Mac', ekip: crypto.randomBytes(32).toString('hex'), havuz_otomatik: true };
  const ocAyar = { cihaz: 'Mac-OC', tur: 'opencode', ekip: ayar.ekip };
  havuz.ekle(d, { baslik: 'OC işi', metin: 'test', kademe: 'ucuz', kime: 'Mac-OC' });

  let gonderilen;
  await havuzTur.tur({
    ayar,
    dizin: d,
    kararlar: [{ hesap: 'Mac-OC', vites: 'yuksek', eszamanli: 1, model: 'ucuz' }],
    durum: async () => ({ yerel: 'yerel', cihazlar: [{ ad: 'Mac-OC', hesap: null, makine: 'Mac' }], kullanim: {} }),
    gonder: async g => { gonderilen = g; return { id: 'g-oc-1' }; },
  });

  assert.equal(gonderilen.kime, 'Mac-OC');
  assert.equal(gonderilen.secim.hesap, 'opencode');
  assert.equal(gonderilen.secim.sabit, true);

  // Gönderenin (Istemci.gorevGonder) ürettiği imza ve sunucunun hesap=null döndürdüğü görev.
  const simdi = Date.now();
  const imzalanan = {
    kimden: 'Mac', kime: gonderilen.kime, baslik: gonderilen.baslik, metin: gonderilen.metin,
    proje: gonderilen.proje || null, kutuphane: null, model: gonderilen.model || null, efor: null, gerekenler: null,
    kullanici: gonderilen.kullanici || 'yerel', hesap: gonderilen.secim.hesap, sabit: gonderilen.secim.sabit ? 1 : null,
  };
  const ekip_imza = ekip.gorevImzala(ayar, imzalanan);
  const sunucudanGorev = { ...imzalanan, id: 'g-oc-1', durum: 'bekliyor', olusma: simdi, hesap: null, ekip_imza };

  assert.equal(ekip.gorevEkiptenMi(ocAyar, sunucudanGorev), true);
  assert.equal(ekip.otomatikBaslasinMi(ocAyar, ocDizin, sunucudanGorev, { otomatik: true, simdi }, null, simdi), true);
  assert.equal(ekip.otomatikBaslasinMi(ocAyar, ocDizin, { ...sunucudanGorev, id: 'g-oc-2', ekip_imza: null }, { otomatik: true, simdi }, null, simdi), false);
});

test('onay bekleyen görev "bekliyor" görününce havuz kaydı ve deneme sayacı değişmez; onay yoksa eskisi gibi kuyruğa döner', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-onay-'));
  const k = havuz.ekle(d, { baslik: 'a', metin: 'm' }, '2026-01-02');
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-9', isci: 'Mac-GM' });
  // Başlatma onayı Bridg3'te / telefonda bekliyor (gorev-onay.js): 5 deneme tükenip vazgeçilmez.
  for (let i = 0; i < 8; i++) havuz.gorevSonucu(d, 'g-9', 'bekliyor', '', { onayBekliyor: true });
  const bekleyen = havuz.listele(d)[0];
  assert.equal(bekleyen.durum, 'gonderildi');
  assert.equal(bekleyen.gorevId, 'g-9');
  assert.equal(bekleyen.deneme, undefined);
  // Onay yoksa (görev gerçekten geri düştü) önceki davranış: yeniden kuyruğa, sayaç artar.
  havuz.gorevSonucu(d, 'g-9', 'bekliyor', 'oturum sınırı');
  const geri = havuz.listele(d)[0];
  assert.equal(geri.durum, 'bekliyor');
  assert.equal(geri.deneme, 1);
  // Onay beklerken bitti / reddedildi sonuçları yine işlenir.
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-9' });
  assert.equal(havuz.gorevSonucu(d, 'g-9', 'bitti', '', { onayBekliyor: true }).durum, 'bitti');
});

test('EPERM commit raporu değişen worktree ile bitti ve yönetici commit bekliyor olur', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-commit-bekliyor-'));
  const proje = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-worktree-'));
  require('node:child_process').execFileSync('git', ['init', '-q', proje]);
  fs.writeFileSync(path.join(proje, 'degisti.js'), 'değişiklik');
  const k = havuz.ekle(d, { baslik: 'iş', metin: 'metin', proje });
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-ep', isci: 'Mac-CX' });
  const sonuc = havuz.gorevSonucu(d, 'g-ep', 'reddedildi', 'EPERM: index.lock yazılamadı');
  assert.equal(sonuc.durum, 'bitti');
  assert.equal(sonuc.commit, 'yonetici');
  assert.match(sonuc.rapor, /EPERM/);
});

test('tamamlanan havuz görevi varsa token kullanımını kaydeder', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-token-kayit-'));
  const k = havuz.ekle(d, { baslik: 'token', metin: 'm' });
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-token', isci: 'Mac-CX' });
  const olcum = { girdi: 2, onbellek_okuma: 3, onbellek_yazma: 0, cikti: 4, toplam: 9 };
  assert.deepEqual(havuz.gorevSonucu(d, 'g-token', 'bitti', 'tamam', { token: olcum }).token, olcum);
});

test('yönetici commit yolunda da token kullanımını kaydeder', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-token-yonetici-'));
  const proje = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-proje-'));
  require('node:child_process').execFileSync('git', ['init', '-q', proje]);
  fs.writeFileSync(path.join(proje, 'degisti.js'), 'değişiklik');
  const k = havuz.ekle(d, { baslik: 'token', metin: 'm', proje });
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-admin' });
  const olcum = { toplam: 9 };
  const result = havuz.gorevSonucu(d, 'g-admin', 'reddedildi', 'EPERM commit edilemedi', { token: olcum });
  assert.deepEqual(result.token, olcum);
});

test('gerçek ret değişiklik olsa bile reddedildi kaynaklı hata durumunda kalır', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-gercek-ret-'));
  const proje = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-ret-proje-'));
  require('node:child_process').execFileSync('git', ['init', '-q', proje]);
  fs.writeFileSync(path.join(proje, 'degisti.js'), 'değişiklik');
  const k = havuz.ekle(d, { baslik: 'iş', metin: 'metin', proje });
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-ret' });
  assert.equal(havuz.gorevSonucu(d, 'g-ret', 'reddedildi', 'Bu isteği yapamam.').durum, 'hata');
});

test('eşzamanlı süreçler havuz.json yazarken kayıt kaybolmaz (kilit)', async () => {
  const { spawn } = require('node:child_process');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-kilit-'));
  const kod = `const h=require(${JSON.stringify(path.join(__dirname, 'havuz.js'))});for(let i=0;i<10;i++)h.ekle(${JSON.stringify(d)},{baslik:'b'+process.pid+i,metin:'m'});`;
  await Promise.all(Array.from({ length: 6 }, () => new Promise((ok, hata) => {
    const p = spawn(process.execPath, ['-e', kod], { stdio: 'inherit' });
    p.on('exit', c => (c === 0 ? ok() : hata(new Error(`çıkış ${c}`))));
  })));
  assert.equal(havuz.listele(d).length, 60);
  assert.deepEqual(fs.readdirSync(d), ['havuz.json']);
});

test('aynı havuz kaydı iki turda iki kez gönderilmez', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-cift-'));
  havuz.ekle(d, { baslik: 'iş', metin: 'metin', kime: 'Mac-2' });
  let n = 0;
  const calistir = () => havuzTur.tur({ ayar: { havuz_otomatik: true }, dizin: d,
    kararlar: [{ hesap: 'Mac-2', vites: 'normal', eszamanli: 2, model: 'normal' }],
    durum: async () => ({}), gonder: async () => ({ id: `g-${++n}` }) });
  await calistir();
  await calistir();
  assert.equal(n, 1);
});

const KARAR = [{ hesap: 'Mac-OC', vites: 'yuksek', eszamanli: 1, model: 'ucuz' }];

test('eşzamanlı iki tur aynı kaydı yalnız bir kez gönderir', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-es-'));
  havuz.ekle(d, { baslik: 'iş', metin: 'metin', kime: 'Mac-OC', kademe: 'ucuz' });
  let sayac = 0;
  const gonder = async () => { sayac++; await new Promise(r => setTimeout(r, 30)); return { id: `g-${sayac}` }; };
  const calis = () => havuzTur.tur({ ayar: { havuz_otomatik: true }, dizin: d, kararlar: KARAR, gonder, durum: async () => ({}) });
  await Promise.all([calis(), calis()]);
  assert.equal(sayac, 1);
  assert.equal(havuz.listele(d)[0].durum, 'gonderildi');
});

test('gönderim sırasında iptal edilen kayıt gonderildi olmaz, köprü görevi iptal edilir', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-ip-'));
  const k = havuz.ekle(d, { baslik: 'iş', metin: 'metin', kime: 'Mac-OC', kademe: 'ucuz' });
  const iptaller = [];
  const gonder = async () => { await havuz.iptal(d, k.id); return { id: 'g-9' }; };
  const sonuc = await havuzTur.tur({ ayar: { havuz_otomatik: true }, dizin: d, kararlar: KARAR, gonder, durum: async () => ({}),
    iptalEt: async (id, neden) => iptaller.push([id, neden]) });
  assert.equal(havuz.listele(d)[0].durum, 'iptal');
  assert.deepEqual(sonuc, []);
  assert.equal(iptaller.length, 1);
  assert.equal(iptaller[0][0], 'g-9');
});

test('sunucuya bağlı değilken gönderilmiş kaydın iptali sunucuYok işaretler', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-sy-'));
  const k = havuz.ekle(d, { baslik: 'iş', metin: 'metin' });
  havuz.isaretle(d, k.id, 'gonderildi', { gorevId: 'g-1' });
  const s = await havuz.iptal(d, k.id, { istemci: null });
  assert.equal(s.durum, 'iptal');
  assert.equal(s.sunucuYok, true);
});

test('kademeBul: gönderilen kaydın kademesini görev kimliğinden bulur, yoksa null', () => {
  const d = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'havuz-kademe-'));
  const h = require('./havuz');
  const k = h.ekle(d, { baslik: 'b', metin: 'm', kademe: 'ucuz', kime: 'Mac-Yerel' });
  h.isaretle(d, k.id, 'gonderildi', { gorevId: 'y-1' });
  assert.equal(h.kademeBul(d, 'y-1'), 'ucuz');
  assert.equal(h.kademeBul(d, 'y-yok'), null);
  assert.equal(h.kademeBul(require('path').join(d, 'yok'), 'y-1'), null);
});
