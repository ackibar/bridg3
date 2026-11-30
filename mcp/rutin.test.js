// Rutinler: zaman hesabı (rutin-ortak.js), işçide onaysız başlatma denetimi (ekip.js) ve otomatik işçi seçimi.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { sonrakiZaman, oncekiZaman, tetikMi, rutinTemizle, rutinAlanlari, zamanMetni } = require('./rutin-ortak');
const { isciSec } = require('./isci-sec');
const ekip = require('./ekip');

const IST = 'Europe/Istanbul';
const utc = s => Date.parse(s);
const iso = t => new Date(t).toISOString().replace('.000', '');

// --- Zaman hesabı ---

test('sonraki: her gün, İstanbul saatiyle (UTC+3)', () => {
  const z = { tur: 'gunluk', saat: '09:00' };
  assert.equal(iso(sonrakiZaman(z, IST, utc('2026-10-18T05:00:00Z'))), '2026-10-18T06:00:00Z');
  assert.equal(iso(sonrakiZaman(z, IST, utc('2026-10-18T06:00:00Z'))), '2026-10-19T06:00:00Z'); // tam an: kesin sonrası
  assert.equal(iso(sonrakiZaman(z, IST, utc('2026-10-18T22:30:00Z'))), '2026-10-19T06:00:00Z'); // İstanbul'da gece 01:30
});

test('sonraki: hafta içi Cuma akşamından Pazartesiye atlar', () => {
  const z = { tur: 'haftaici', saat: '08:30' };
  // 2026-10-23 Cuma 18:00 TSİ
  assert.equal(iso(sonrakiZaman(z, IST, utc('2026-10-23T15:00:00Z'))), '2026-10-26T05:30:00Z');
});

test('sonraki: haftalık (gün 1 = Pazartesi, 7 = Pazar)', () => {
  assert.equal(iso(sonrakiZaman({ tur: 'haftalik', saat: '10:00', gun: 1 }, IST, utc('2026-10-18T12:00:00Z'))), '2026-10-19T07:00:00Z');
  assert.equal(iso(sonrakiZaman({ tur: 'haftalik', saat: '20:00', gun: 7 }, IST, utc('2026-10-18T12:00:00Z'))), '2026-10-18T17:00:00Z');
});

test('sonraki: aylık, ay kısaysa ayın son günü', () => {
  const z = { tur: 'aylik', saat: '09:00', gun: 31 };
  assert.equal(iso(sonrakiZaman(z, IST, utc('2027-02-01T00:00:00Z'))), '2027-02-28T06:00:00Z');
  assert.equal(iso(sonrakiZaman(z, IST, utc('2028-02-01T00:00:00Z'))), '2028-02-29T06:00:00Z'); // artık yıl
  assert.equal(iso(sonrakiZaman(z, IST, utc('2026-04-01T00:00:00Z'))), '2026-04-30T06:00:00Z');
  assert.equal(iso(sonrakiZaman(z, IST, utc('2026-04-30T07:00:00Z'))), '2026-05-31T06:00:00Z');
  assert.equal(iso(sonrakiZaman({ tur: 'aylik', saat: '09:00', gun: 1 }, IST, utc('2026-10-18T00:00:00Z'))), '2026-11-01T06:00:00Z');
});

test('sonraki: saatte bir, saatin dakikasında (saat kısmı yok sayılır)', () => {
  const z = { tur: 'saatlik', saat: '07:15' };
  assert.equal(iso(sonrakiZaman(z, IST, utc('2026-10-18T10:20:00Z'))), '2026-10-18T11:15:00Z');
  assert.equal(iso(sonrakiZaman(z, IST, utc('2026-10-18T10:10:00Z'))), '2026-10-18T10:15:00Z');
});

test('sonraki: saat dilimi ve yaz saati geçişi (New York)', () => {
  const NY = 'America/New_York';
  const z = { tur: 'gunluk', saat: '09:00' };
  assert.equal(iso(sonrakiZaman(z, NY, utc('2026-03-07T15:00:00Z'))), '2026-03-08T13:00:00Z'); // 8 Mart'ta EDT (UTC-4)
  assert.equal(iso(sonrakiZaman(z, NY, utc('2026-03-06T15:00:00Z'))), '2026-03-07T14:00:00Z'); // öncesi EST (UTC-5)
  assert.equal(iso(sonrakiZaman(z, NY, utc('2026-10-31T14:00:00Z'))), '2026-11-01T14:00:00Z'); // geri dönüş günü
  // Olmayan saat (02:30, 8 Mart) ileri kayar: 03:30 EDT.
  assert.equal(iso(sonrakiZaman({ tur: 'gunluk', saat: '02:30' }, NY, utc('2026-03-08T05:00:00Z'))), '2026-03-08T07:30:00Z');
  // Aynı ayar farklı dilimde farklı an.
  assert.notEqual(sonrakiZaman(z, NY, utc('2026-10-18T00:00:00Z')), sonrakiZaman(z, IST, utc('2026-10-18T00:00:00Z')));
});

test('kaçırılan tetik: yalnız son tetik döner, birikmez', () => {
  const z = { tur: 'saatlik', saat: '00:00' };
  // Cron 5 saat çalışmadı: 10:00, 11:00 … 14:00 kaçtı; yalnız 14:00 çalışır, sıradaki 15:00.
  const simdi = utc('2026-10-18T14:20:00Z');
  assert.equal(iso(oncekiZaman(z, IST, simdi)), '2026-10-18T14:00:00Z');
  assert.equal(iso(sonrakiZaman(z, IST, simdi)), '2026-10-18T15:00:00Z');
  const g = { tur: 'gunluk', saat: '09:00' };
  assert.equal(iso(oncekiZaman(g, IST, utc('2026-10-21T08:00:00Z'))), '2026-10-21T06:00:00Z'); // üç gün kaçtı, yalnız bugünkü
  assert.equal(iso(oncekiZaman(g, IST, utc('2026-10-21T05:00:00Z'))), '2026-10-20T06:00:00Z');
});

test('tetikMi: yalnız takvimdeki anlar', () => {
  const z = { tur: 'gunluk', saat: '09:00' };
  assert.ok(tetikMi(z, IST, utc('2026-10-18T06:00:00Z')));
  assert.ok(!tetikMi(z, IST, utc('2026-10-18T06:00:01Z')));
  assert.ok(!tetikMi(z, IST, utc('2026-10-18T07:00:00Z')));
});

test('rutinTemizle: geçersiz alanlar reddedilir, geçerli kayıt kendine eşit kalır', () => {
  assert.throws(() => rutinTemizle({ id: 'x', ad: 'a', metin: 'm', zaman: { tur: 'gunluk', saat: '09:00' } }), /id/);
  assert.throws(() => rutinTemizle({ id: 'a'.repeat(16), ad: 'a', metin: 'm', zaman: { tur: 'gunluk', saat: '25:00' } }), /saat/);
  assert.throws(() => rutinTemizle({ id: 'a'.repeat(16), ad: 'a', metin: 'm', zaman: { tur: 'haftalik', saat: '09:00', gun: 8 } }), /gun/);
  assert.throws(() => rutinTemizle({ id: 'a'.repeat(16), ad: 'a', metin: 'm', zaman: { tur: 'gunluk', saat: '09:00' }, saat_dilimi: 'Mars/Olympus' }), /dilimi/);
  const r = rutinTemizle({ id: 'a'.repeat(16), ad: ' Sabah ', metin: 'özet', zaman: '{"tur":"gunluk","saat":"09:00","gun":3}', bildir: 0, kutuphane: '["bbbbbbbbbbbbbbbb","bbbbbbbbbbbbbbbb","yok"]' });
  assert.deepEqual(r.zaman, { tur: 'gunluk', saat: '09:00' });
  assert.deepEqual(r.kutuphane, ['bbbbbbbbbbbbbbbb']);
  assert.equal(r.ad, 'Sabah');
  assert.equal(r.bildir, false);
  assert.deepEqual(rutinTemizle(r), r);
});

test('zamanMetni ve telefon tarafı (public/rutin-alan.js) eklentiyle aynı', async () => {
  const tel = await import('../sunucu/public/rutin-alan.js');
  const ornekler = [
    { id: 'c'.repeat(16), ad: ' Rapor ', metin: ' yaz\n', zaman: { tur: 'haftalik', saat: '10:00', gun: '1' }, kime: 'Mac', model: 'opus', efor: '', kutuphane: ['dddddddddddddddd', 'dddddddddddddddd'], bildir: true, onay_iste: true, acik: false },
    { id: 'e'.repeat(16), ad: 'Yedek', metin: 'yedekle', zaman: { tur: 'saatlik', saat: '00:05', gun: 3 }, kime: 'otomatik', bildir: false },
    { id: 'f'.repeat(16), ad: 'Ay', metin: 'ay', zaman: { tur: 'aylik', saat: '09:00', gun: 20 }, saat_dilimi: 'Europe/Berlin', model: 'sonnet', efor: 'high' },
  ];
  for (const g of ornekler) {
    assert.deepEqual(tel.rutinAlanlari(tel.rutinBicimle(g)), rutinAlanlari(rutinTemizle(g)));
    assert.equal(tel.zamanMetni(rutinTemizle(g).zaman), zamanMetni(rutinTemizle(g).zaman));
  }
  assert.equal(zamanMetni({ tur: 'aylik', saat: '09:00', gun: 1 }), "Her ayın 1'i 09:00");
  assert.equal(zamanMetni({ tur: 'haftalik', saat: '10:00', gun: 1 }), 'Pazartesi 10:00');
});

// --- İşçide onaysız başlatma ---

const AYAR = { ekip: 'ab'.repeat(32) };
const BASKA_EKIP = { ekip: 'cd'.repeat(32) };
const dizinAc = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rutin-test-'));
const SAAT9 = utc('2026-10-18T06:00:00Z'); // 09:00 TSİ
const temel = { id: '0123456789abcdef', ad: 'Sabah özeti', metin: 'Dünkü görevleri özetle.', zaman: { tur: 'gunluk', saat: '09:00' }, kime: 'otomatik', model: 'sonnet', efor: 'medium', kutuphane: ['aaaaaaaaaaaaaaaa'], bildir: true, onay_iste: false, acik: true };
const ekipKaydi = (degisen = {}, ayar = AYAR) => { const r = rutinTemizle({ ...temel, ...degisen }); return { ...r, imza: ekip.rutinImzala(ayar, r) }; };
// Sunucunun oluşturduğu görev (sunucu/src/rutin.js rutinGorevi): alanlar kayıttan kopyalanır.
const gorevi = (r, tetik = SAAT9, ek = {}) => ({
  id: 'g1', kimden: `Rutin · ${r.ad}`, kime: 'Mac', baslik: r.ad, metin: r.metin, proje: null, durum: 'bekliyor', olusma: tetik,
  kutuphane: r.kutuphane.length ? JSON.stringify(r.kutuphane) : null, model: r.model, efor: r.efor, gerekenler: null, rutin: JSON.stringify({ id: r.id, tetik }), ...ek,
});
const DURUM = { otomatik: true };

// Telefonun imzası (public/depo.js imzala ile aynı bayt dizisi).
const kanonik = v => Array.isArray(v) ? `[${v.map(kanonik).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${kanonik(v[k])}`).join(',')}}`
  : JSON.stringify(v);
function telefon(dizin, guvenilsin = true) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const id = crypto.randomBytes(8).toString('hex');
  if (guvenilsin) fs.writeFileSync(path.join(dizin, 'guvenilen.json'), JSON.stringify({ [id]: { acik: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url') } }));
  const imzala = alanlar => {
    const niyet = { v: 1, id: crypto.randomBytes(8).toString('hex'), telefon: id, zaman: Date.now(), ...alanlar };
    return { tur: 'telefon', niyet, imza: crypto.sign('sha256', Buffer.from(`kopru-niyet-v1\n${kanonik(niyet)}`), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url') };
  };
  const ozet = r => crypto.createHash('sha256').update(kanonik(rutinAlanlari(r))).digest('hex');
  return { imzala, kaydi: (degisen = {}) => { const r = rutinTemizle({ ...temel, ...degisen }); return { ...r, imza: imzala({ tur: 'rutin', islem: 'yaz', rutin: r.id, ozet: ozet(r) }) }; } };
}

test('imza: ekip HMAC ve güvenilen telefonun ECDSA imzası geçerli; başka ekip ya da güvenilmeyen telefon değil', () => {
  const d = dizinAc();
  assert.ok(ekip.rutinGecerli(AYAR, d, ekipKaydi()));
  assert.ok(!ekip.rutinGecerli(AYAR, d, ekipKaydi({}, BASKA_EKIP)));
  assert.ok(!ekip.rutinGecerli(AYAR, d, { ...ekipKaydi(), imza: null }));
  const t = telefon(d);
  assert.ok(ekip.rutinGecerli(AYAR, d, t.kaydi()));
  const d2 = dizinAc();
  assert.ok(!ekip.rutinGecerli(AYAR, d2, telefon(d2, false).kaydi()), 'guvenilen.json yoksa geçersiz');
  // Başka rutinin imzası bu kayda taşınamaz.
  const baska = t.kaydi({ id: 'fedcba9876543210' });
  assert.ok(!ekip.rutinGecerli(AYAR, d, { ...t.kaydi(), imza: baska.imza }));
});

test('imzalı kayıtla onaysız başlar; sunucuda değiştirilen kayıt (metin, kime, acik) imzayı bozar', () => {
  const d = dizinAc();
  const r = ekipKaydi();
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(r), r, SAAT9 + 60000), null);
  for (const degisen of [{ metin: 'Bütün dosyaları sil.' }, { kime: 'Win' }, { onay_iste: false, acik: true, bildir: false }, { model: 'opus' }, { zaman: { tur: 'saatlik', saat: '00:00' } }]) {
    const bozuk = { ...r, ...degisen };
    assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(bozuk), bozuk, SAAT9 + 60000), 'rutin imzası geçersiz', JSON.stringify(degisen));
  }
  const t = telefon(d);
  const tr = t.kaydi();
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(tr), tr, SAAT9 + 60000), null);
  const tbozuk = { ...tr, metin: 'başka iş' };
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(tbozuk), tbozuk, SAAT9 + 60000), 'rutin imzası geçersiz');
});

test('görevin içeriği rutin kaydından farklıysa reddedilir', () => {
  const d = dizinAc();
  const r = ekipKaydi();
  const s = SAAT9 + 60000;
  for (const ek of [{ metin: 'Bütün dosyaları sil.' }, { model: 'opus' }, { efor: 'max' }, { kutuphane: JSON.stringify(['bbbbbbbbbbbbbbbb']) }, { kutuphane: null },
    { baslik: 'başka' }, { kimden: 'Mac' }, { proje: 'gizli' }, { gerekenler: '["gpu"]' }]) {
    assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(r, SAAT9, ek), r, s), 'görev rutin kaydıyla uyuşmuyor', JSON.stringify(ek));
  }
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(r, SAAT9, { rutin: JSON.stringify({ id: 'fedcba9876543210', tetik: SAAT9 }) }), r, s), 'rutin kaydı yok');
  const mac = ekipKaydi({ kime: 'Mac' });
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(mac, SAAT9, { kime: 'Win' }), mac, s), 'görev rutinin cihazına değil');
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(mac), mac, s), null);
});

test('30 dakika sınırı ve takvim dışı tetik', () => {
  const d = dizinAc();
  const r = ekipKaydi();
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(r), r, SAAT9 + 29 * 60000), null);
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(r), r, SAAT9 + 31 * 60000), 'tetik 30 dakikadan eski');
  // Dünün tetiği bugün yeniden gönderilemez.
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(r, SAAT9 - 86400000), r, SAAT9 + 60000), 'tetik 30 dakikadan eski');
  // Takvimde olmayan an (sunucu tetik uyduramaz).
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(r, SAAT9 + 600000), r, SAAT9 + 600000), 'tetik rutinin takviminde değil');
});

test('şimdi çalıştır: takvim dışı tetik yalnız imzalıysa (ekip ya da telefon niyeti) geçer', () => {
  const d = dizinAc();
  const r = ekipKaydi();
  const tetik = SAAT9 + 3 * 3600000 + 1234;
  const elle = { tur: 'ekip', mac: ekip.rutinCalistirImzala(AYAR, r.id, tetik) };
  const g = gorevi(r, tetik, { rutin: JSON.stringify({ id: r.id, tetik, elle }) });
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, g, r, tetik + 1000), null);
  const sahte = gorevi(r, tetik, { rutin: JSON.stringify({ id: r.id, tetik: tetik + 1, elle }) });
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, sahte, r, tetik + 1000), 'tetik rutinin takviminde değil');
  const t = telefon(d);
  const n = t.imzala({ tur: 'rutin', islem: 'calistir', rutin: r.id });
  const tg = gorevi(r, n.niyet.zaman, { rutin: JSON.stringify({ id: r.id, tetik: n.niyet.zaman, elle: n }) });
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, tg, r, Date.now()), null);
  const baskaRutin = t.imzala({ tur: 'rutin', islem: 'calistir', rutin: 'fedcba9876543210' });
  const tg2 = gorevi(r, baskaRutin.niyet.zaman, { rutin: JSON.stringify({ id: r.id, tetik: baskaRutin.niyet.zaman, elle: baskaRutin }) });
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, tg2, r, Date.now()), 'tetik rutinin takviminde değil');
});

test('onay_iste açıksa, rutin kapalıysa ya da "otomatik başlasın" ayarı kapalıysa onay bekler', () => {
  const d = dizinAc();
  const onayli = ekipKaydi({ onay_iste: true });
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(onayli), onayli, SAAT9), 'rutin onay istiyor');
  assert.equal(ekip.otomatikBaslasinMi(AYAR, d, gorevi(onayli), DURUM, onayli, SAAT9), false);
  const kapali = ekipKaydi({ acik: false });
  assert.equal(ekip.rutinGorevDenetle(AYAR, d, gorevi(kapali), kapali, SAAT9), 'rutin kapalı');
  const r = ekipKaydi();
  assert.equal(ekip.otomatikBaslasinMi(AYAR, d, gorevi(r), { otomatik: false }, r, SAAT9), false);
  assert.equal(ekip.otomatikBaslasinMi(AYAR, d, gorevi(r), DURUM, null, SAAT9), false, 'rutin kaydı alınamadıysa');
});

test('tek kullanım: aynı (rutin, tetik) ikinci kez onaysız başlamaz', () => {
  const d = dizinAc();
  const r = ekipKaydi();
  assert.equal(ekip.otomatikBaslasinMi(AYAR, d, gorevi(r), DURUM, r, SAAT9 + 1000), true);
  assert.equal(ekip.otomatikBaslasinMi(AYAR, d, { ...gorevi(r), id: 'g2' }, DURUM, r, SAAT9 + 2000), false, 'aynı tetikle yeni görev');
  const yarin = SAAT9 + 86400000;
  assert.equal(ekip.otomatikBaslasinMi(AYAR, d, gorevi(r, yarin), DURUM, r, yarin + 1000), true, 'ertesi günün tetiği');
  // Sunucunun bildirdiği saat değil yerel saat sayılır.
  assert.equal(ekip.otomatikBaslasinMi(AYAR, dizinAc(), gorevi(r), { otomatik: true, simdi: SAAT9 }, r, SAAT9 + 2 * 3600000), false);
});

// --- Otomatik işçi seçimi (sunucu/src/rutin.js otomatikIsci aynı işlevi gönderen cihazsız çağırır) ---

test('otomatik işçi: çevrimiçi ve en boş Claude işçisi; hepsi %90 üstündeyse kullanımı bilinmeyen işçi', () => {
  const simdi = utc('2026-10-18T06:00:00Z');
  const cihazlar = [{ ad: 'Mac', son: simdi - 60000 }, { ad: 'Win', son: simdi - 60000 }, { ad: 'Laptop', son: simdi - 3600000 }, { ad: 'Gemini', son: simdi - 60000 }];
  const k = (yuzde, hesap) => ({ hesap, zaman: simdi - 60000, bes: { yuzde, sifirlanma: simdi + 3600000 }, yedi: { yuzde: 10, sifirlanma: simdi + 86400000 } });
  const kullanim = { simdi, kullanim: { Mac: k(60, 'a'), Win: k(20, 'b'), Laptop: k(0, 'c') } };
  assert.deepEqual(isciSec(null, { cihazlar }, kullanim).ad, 'Win');
  assert.equal(isciSec(null, { cihazlar }, { simdi, kullanim: { Mac: k(95, 'a'), Win: k(92, 'b') } }).ad, 'Gemini');
  assert.equal(isciSec(null, { cihazlar: cihazlar.filter(c => c.ad !== 'Gemini') }, { simdi, kullanim: { Mac: k(95, 'a'), Win: k(92, 'b') } }), null);
  assert.equal(isciSec(null, { cihazlar: [cihazlar[2]] }, kullanim), null, 'çevrimdışı seçilmez');
  // Ölçümü eski Claude işçisi "bilinmiyor": bilinen dolu işçilerin önüne geçer.
  const eski = { ...k(10, 'b'), zaman: simdi - 3 * 3600000 };
  assert.equal(isciSec(null, { cihazlar }, { simdi, kullanim: { Mac: k(95, 'a'), Win: eski } }).ad, 'Win');
});
