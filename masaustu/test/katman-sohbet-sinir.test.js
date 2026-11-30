// ana/katman-sohbet.js sınır testleri: boş/boşluk mesaj, çok uzun mesaj ve ek, oturum yok / oturum açılamadı / kapandı,
// bozuk oturum dosyası, hesap yok. Electron, ağ ve süreç yoktur; sohbet katmanı sahtelenir.
// Mevcut katman-sohbet.test.js akışlarını (bağlam, pano görseli, ekran, eylem, hesap seçimi, izin kartı) tekrarlamaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const katmanSohbet = require('../ana/katman-sohbet');
const { AZAMI_MESAJ } = require('../ana/katman-mesaj');
const { PANO_UZUNLUK } = require('../ana/katman-eylem');
const { t } = require('../ana/dil');

// once: kur() açılışında okunacak oturum dosyası (nesne ya da ham metin).
function sahte({ ayar = {}, hesaplar = [{ no: 1 }], once, ek = {} } = {}) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-sohbet-sinir-'));
  const oturumYolu = path.join(dizin, 'oturum.json');
  if (once !== undefined) fs.writeFileSync(oturumYolu, typeof once === 'string' ? once : JSON.stringify(once));
  let pano = { metin: '', resim: null };
  const kayit = { acilan: [], gonderilen: [], izinler: [], durdurulan: [], kapatilan: [], pencereler: [], gorevler: [], izinli: [], yayin: 0 };
  const b = {
    t, platform: 'darwin', tmpDizin: path.join(dizin, 'tmp'), oturumYolu,
    ayarAl: () => ayar, ayarYaz: yama => Object.assign(ayar, yama), hesaplar: () => hesaplar,
    sohbet: {
      ac: o => { kayit.acilan.push(o); return { anahtar: 's1' }; },
      gonder: (a, m, y) => kayit.gonderilen.push({ a, m, y }),
      izin: (...a) => kayit.izinler.push(a),
      durdur: a => kayit.durdurulan.push(a),
      kapat: a => kayit.kapatilan.push(a),
    },
    ekIzni: y => kayit.izinli.push(y), ac: h => kayit.pencereler.push(h), gorevAc: o => kayit.gorevler.push(o),
    clipboard: { readText: () => pano.metin, readImage: () => pano.resim || { isEmpty: () => true } },
    calistir: async () => ({ stdout: '' }),
    screen: { getPrimaryDisplay: () => ({ id: 1, size: { width: 10, height: 10 } }), getDisplayMatching: () => ({ id: 1, size: { width: 10, height: 10 } }) },
    desktopCapturer: { getSources: async () => [] }, ekranIzni: () => 'granted', pencere: () => null,
    yayinla: () => { kayit.yayin++; }, ...ek,
  };
  return { b, k: katmanSohbet.kur(b), kayit, ayar, panoKoy: p => { pano = p; } };
}

test('gonder: boş, boşluk ve tanımsız mesaj hiçbir şey açmaz/göndermez', async () => {
  const s = sahte();
  for (const girdi of ['', '   ', '\n\t ', undefined, null]) {
    assert.deepEqual(await s.k.gonder(girdi), { bos: true }, JSON.stringify(girdi));
  }
  assert.deepEqual(await s.k.gonder(), { bos: true });
  assert.equal(s.kayit.acilan.length, 0, 'oturum açılmaz');
  assert.equal(s.kayit.gonderilen.length, 0);
  assert.equal(s.kayit.yayin, 0, 'boş mesaj arayüze bildirilmez');
  const d = s.k.durum();
  assert.equal(d.mesajlar.length, 0);
  assert.equal(d.mesgul, false);
  s.k.kapat();
});

test('gonder: oturum açıkken de boş mesaj gönderilmez, döküm değişmez', async () => {
  const s = sahte();
  await s.k.gonder('gerçek');
  assert.equal(s.kayit.gonderilen.length, 1);
  for (const girdi of ['', '  ', undefined]) {
    assert.deepEqual(await s.k.gonder(girdi), { bos: true }, JSON.stringify(girdi));
  }
  assert.equal(s.kayit.gonderilen.length, 1);
  assert.equal(s.k.durum().mesajlar.length, 1);
  assert.equal(s.k.durum().mesajlar[0].metin, 'gerçek');
  s.k.kapat();
});

test('gonder: çok uzun mesaj kırpılmadan gider ve dökümde aynen kalır; kenar boşlukları temizlenir', async () => {
  const s = sahte();
  const yazi = 'İlk satır\n' + 'uzun içerik '.repeat(20000) + 'son satır  ';
  const beklenen = yazi.trim();
  assert.ok(beklenen.length > 200000);
  assert.deepEqual(await s.k.gonder(yazi), { ok: true });
  assert.equal(s.kayit.gonderilen[0].m.length, beklenen.length, 'uzunluk korunur');
  assert.equal(s.kayit.gonderilen[0].m, beklenen);
  assert.equal(s.k.durum().mesajlar[0].metin, beklenen);
  assert.equal(s.k.durum().mesajlar[0].rol, 'ben');
  s.k.kapat();
});

test('gonder: boş metin + pano eki gönderilir; görünen metin boş, pano bloğu ve ek adı dökümde', async () => {
  const s = sahte();
  s.panoKoy({ metin: 'pano metni', resim: null });
  assert.deepEqual(await s.k.pano(), { eklendi: true });
  assert.deepEqual(await s.k.gonder('   '), { ok: true });
  assert.equal(s.kayit.gonderilen[0].m, 'Pano:\n"""\npano metni\n"""');
  const son = s.k.durum().mesajlar.at(-1);
  assert.equal(son.metin, '', 'kullanıcı balonu boş metinle görünür');
  assert.deepEqual(son.ekler, ['Pano']);
  assert.equal(s.k.durum().ogeler.length, 0, 'gönderince ek temizlenir');
  s.k.kapat();
});

test('pano: PANO_UZUNLUK aşan metin kırpılır, önizleme 80 karakter; boş mesajla birlikte gider', async () => {
  const s = sahte();
  s.panoKoy({ metin: 'p'.repeat(PANO_UZUNLUK + 5000), resim: null });
  await s.k.pano();
  assert.equal(s.k.durum().ogeler[0].onizleme.length, 80);
  await s.k.gonder('');
  const m = s.kayit.gonderilen[0].m;
  assert.ok(m.includes('p'.repeat(PANO_UZUNLUK)));
  assert.ok(!m.includes('p'.repeat(PANO_UZUNLUK + 1)), 'sınırın üstü kesilir');
  s.k.kapat();
});

test('oturum yokken: izin, durdur, olay, ek kaldırma ve "Bridg3\'te aç" güvenli', async () => {
  const s = sahte();
  assert.deepEqual(s.k.izin('i1', 'izin'), { hata: 'yok' });
  assert.deepEqual(s.k.durdur(), { ok: true });
  s.k.sohbetOlayi('s1', { tur: 'metin', metin: 'hayalet' });
  s.k.sohbetOlayi('s1', { tur: 'basladi', oturum: 'hayalet-oturum' });
  s.k.ekKaldir('yok');
  const d = s.k.durum();
  assert.equal(d.mesajlar.length, 0);
  assert.equal(d.mesgul, false);
  assert.deepEqual(d.izinler, []);
  assert.deepEqual(s.k.bridg3teAc(), { ok: true });
  assert.deepEqual(s.kayit.pencereler, [{ bolum: 'sohbet' }]);
  assert.deepEqual(s.k.yeni(), { ok: true });
  assert.equal(s.kayit.kapatilan.length, 0, 'kapanacak oturum yok');
  assert.equal(s.kayit.izinler.length, 0);
  assert.equal(s.kayit.durdurulan.length, 0);
  await s.k.gonder('ilk');
  assert.equal(s.kayit.acilan[0].oturum, undefined, 'oturum yokken gelen olay kimliği saklanmaz');
  s.k.kapat();
});

test('oturum kapandı: anahtar bırakılır, izin reddedilir; sonraki mesaj aynı oturum kimliğiyle açılır', async () => {
  const s = sahte();
  await s.k.gonder('ilk');
  s.k.sohbetOlayi('s1', { tur: 'basladi', oturum: 'o-9' });
  s.k.sohbetOlayi('s1', { tur: 'kapandi' });
  assert.equal(s.k.durum().mesgul, false);
  assert.deepEqual(s.k.izin('i1', 'izin'), { hata: 'yok' }, 'kapalı oturuma izin cevabı gitmez');
  await s.k.gonder('ikinci');
  assert.equal(s.kayit.acilan.length, 2);
  assert.equal(s.kayit.acilan[1].oturum, 'o-9');
  assert.equal(s.kayit.gonderilen.at(-1).a, 's1');
  s.k.kapat();
});

test('oturum açılamazsa: hata balonu düşer, mesgul kalmaz, sonraki mesaj yeniden dener', async () => {
  const s = sahte();
  let deneme = 0;
  s.b.sohbet.ac = o => {
    s.kayit.acilan.push(o);
    if (++deneme === 1) throw new Error('bağlantı yok');
    return { anahtar: 's2' };
  };
  assert.deepEqual(await s.k.gonder('x'), { ok: true });
  const d = s.k.durum();
  assert.equal(d.mesgul, false);
  assert.deepEqual(d.mesajlar.map(m => m.rol), ['ben', 'hata']);
  assert.ok(d.mesajlar[1].metin.includes('bağlantı yok'));
  assert.equal(s.kayit.gonderilen.length, 0);
  await s.k.gonder('y');
  assert.equal(s.kayit.acilan.length, 2, 'başarısız anahtar saklanmaz');
  assert.equal(s.kayit.gonderilen[0].a, 's2');
  s.k.kapat();
});

test('gönderim hatası: oturum anahtarı bırakılır, hata görünür, sonraki mesaj yeni oturum açar', async () => {
  const s = sahte();
  s.b.sohbet.gonder = () => { throw new Error('gönderilemedi'); };
  await s.k.gonder('x');
  assert.equal(s.kayit.acilan.length, 1);
  assert.deepEqual(s.k.durum().mesajlar.map(m => m.rol), ['ben', 'hata']);
  assert.equal(s.k.durum().mesgul, false);
  s.b.sohbet.gonder = (a, m, y) => s.kayit.gonderilen.push({ a, m, y });
  await s.k.gonder('y');
  assert.equal(s.kayit.acilan.length, 2, 'hata sonrası oturum yeniden açılır');
  assert.equal(s.kayit.gonderilen.length, 1);
  s.k.kapat();
});

test('hesap: hiç hesap yoksa 1 kullanılır; geçersiz hesap yok sayılır; değişince oturum kapanır', async () => {
  const bos = sahte({ hesaplar: [] });
  assert.equal(bos.k.durum().hesap, 1);
  assert.deepEqual(bos.k.durum().hesaplar, []);
  assert.deepEqual(bos.k.hesap(2), { ok: true });
  assert.equal(bos.ayar.hesap, undefined);
  await bos.k.gonder('x');
  assert.equal(bos.kayit.acilan[0].hesap, 1);
  bos.k.kapat();

  const s = sahte({ ayar: { hesap: 1 }, hesaplar: [{ no: 1 }, { no: 2 }] });
  await s.k.gonder('ilk');
  assert.equal(s.kayit.acilan[0].hesap, 1);
  assert.deepEqual(s.k.hesap(99), { ok: true });
  assert.equal(s.ayar.hesap, 1, 'geçersiz hesap yazılmaz');
  assert.equal(s.kayit.kapatilan.length, 0);
  assert.deepEqual(s.k.hesap('2'), { ok: true });
  assert.equal(s.ayar.hesap, 2);
  assert.equal(s.kayit.kapatilan.length, 1, 'hesap değişince sohbet kapatılır');
  assert.equal(s.k.durum().mesajlar.length, 0);
  s.k.kapat();
});

test('izin: bilinmeyen karar red sayılır; olmayan izin kimliği yok sayılır', async () => {
  const s = sahte();
  await s.k.gonder('x');
  s.k.sohbetOlayi('s1', { tur: 'izin', id: 'i1', ozet: 'Bash ls' });
  assert.deepEqual(s.k.izin('i1', 'belki'), { ok: true });
  assert.deepEqual(s.kayit.izinler, [['s1', 'i1', 'red']]);
  assert.equal(s.k.durum().izinler.length, 0);
  assert.deepEqual(s.k.izin('yok', 'izin'), { hata: 'yok' });
  assert.deepEqual(s.k.izin(null, 'izin'), { hata: 'yok' });
  assert.equal(s.kayit.izinler.length, 1);
  s.k.kapat();
});

test('kur: bozuk oturum dosyası yok sayılır; geçersiz mesajlar süzülür ve yalnız son 60 saklanır', async () => {
  const bozuk = sahte({ once: '{bozuk json' });
  assert.deepEqual(bozuk.k.durum().mesajlar, []);
  await bozuk.k.gonder('ilk');
  assert.equal(bozuk.kayit.acilan[0].oturum, undefined, 'bozuk dosyadan oturum devralınmaz');
  bozuk.k.kapat();

  const gecerli = Array.from({ length: AZAMI_MESAJ + 10 }, (_, i) => ({ rol: i % 2 ? 'ben' : 'o', metin: `m${i}` }));
  const s = sahte({ once: { oturum: 42, mesajlar: [null, 5, 'x', { rol: 'ben' }, { metin: 'x' }, { rol: 3, metin: 'y' }, { rol: 'o', metin: 9 }, ...gecerli] } });
  const d = s.k.durum();
  assert.equal(d.mesajlar.length, AZAMI_MESAJ);
  assert.deepEqual(d.mesajlar.map(m => m.metin), gecerli.slice(-AZAMI_MESAJ).map(m => m.metin));
  assert.ok(d.mesajlar.every(m => typeof m.rol === 'string' && typeof m.metin === 'string' && m.canli === false));
  await s.k.gonder('yeni');
  assert.equal(s.kayit.acilan[0].oturum, undefined, 'metin olmayan oturum kimliği devralınmaz');
  s.k.kapat();
});
