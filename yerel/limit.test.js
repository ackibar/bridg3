// Kullanım sınırı ve doluluk: node --test yerel/limit.test.js
// Sınır hata metninin ayrıştırılması, ölçümün tazeliği, dolu işçinin seçilmemesi ve sınıra takılan görevin
// "bekliyor"a dönüp sıfırlanınca yeniden denenmesi. Sunucu yerine sahte istemci; dosyalar geçici dizinde.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const limit = require('./limit');
const eklentiler = require('./eklentiler');
const ajan = require('./ajan');
const { Istemci, isciSec, doluluk, doluHatasi } = require('../mcp/istemci');

const T = s => Date.parse(s);
const geciciDizin = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-limit-'));
const MESAJ = "You've hit your session limit · resets 5:10am (Europe/Istanbul)";

test('sıfırlanma saati hata metninden okunur', () => {
  const simdi = T('2026-10-18T00:13:00Z'); // 03:13 İstanbul
  assert.equal(limit.sifirlanmaOku(MESAJ, simdi), T('2026-10-18T02:10:00Z'));
  // Saat geçmişse ertesi gün
  assert.equal(limit.sifirlanmaOku(MESAJ, T('2026-10-18T03:00:00Z')), T('2026-10-19T02:10:00Z'));
  assert.equal(limit.sifirlanmaOku('resets 5pm (Europe/Istanbul)', simdi), T('2026-10-18T14:00:00Z'));
  assert.equal(limit.sifirlanmaOku('resets 12am (UTC)', simdi), T('2026-10-19T00:00:00Z'));
  assert.equal(limit.sifirlanmaOku('resets 12:30pm (UTC)', simdi), T('2026-10-18T12:30:00Z'));
  assert.equal(limit.sifirlanmaOku('5-hour limit reached ∙ resets 17:10 (UTC)', simdi), T('2026-10-18T17:10:00Z'));
  assert.equal(limit.sifirlanmaOku("You've hit your weekly limit · resets Oct 21, 5pm (Europe/Istanbul)", simdi), T('2026-10-21T14:00:00Z'));
  assert.equal(limit.sifirlanmaOku('resets Oct 21 at 5:10 PM (America/New_York)', simdi), T('2026-10-21T21:10:00Z'));
  assert.equal(limit.sifirlanmaOku('resets Jan 2, 9am (UTC)', simdi), T('2027-01-02T09:00:00Z')); // yıl dönümü
  assert.equal(limit.sifirlanmaOku('Claude AI usage limit reached|1792289400', simdi), 1792289400000);
  // Dilim yoksa ya da tanınmazsa makinenin yerel saati
  const yerel = limit.sifirlanmaOku('resets 5:10am', simdi);
  assert.ok(yerel > simdi && yerel - simdi <= 86400000 && new Date(yerel).getHours() === 5 && new Date(yerel).getMinutes() === 10);
  assert.ok(limit.sifirlanmaOku('resets 5:10am (Mars/Olympus)', simdi) > simdi);
  assert.equal(limit.sifirlanmaOku('resets soon', simdi), null);
  assert.equal(limit.sifirlanmaOku('resets 25:00', simdi), null);
  assert.equal(limit.sifirlanmaOku('', simdi), null);
});

test('sınır yalnız hata olan sonuçta tanınır', () => {
  const simdi = T('2026-10-18T00:13:00Z');
  // claude -p'nin gerçek çıktısı (Win-2, 18 Eki 2026)
  const olay = { type: 'result', is_error: true, api_error_status: 429, api_error: 'usage_limit_reached', result: MESAJ };
  assert.deepEqual(limit.sinirMi(olay, simdi), { sifirlanma: T('2026-10-18T02:10:00Z'), metin: MESAJ });
  // Başarılı yanıtta geçen "session limit" sınır değildir (örn. bu görevin raporu)
  assert.equal(limit.sinirMi({ type: 'result', is_error: false, result: `Kök neden: ${MESAJ}` }, simdi), null);
  assert.equal(limit.sinirMi({ type: 'result', is_error: true, result: 'API Error: 500' }, simdi), null);
  // Hata metni (stderr) ve saati okunamayan biçim: 1 saat sonra yeniden denenir
  assert.equal(limit.sinirMi(MESAJ, simdi).sifirlanma, T('2026-10-18T02:10:00Z'));
  assert.equal(limit.sinirMi('Claude usage limit reached', simdi).sifirlanma, simdi + 3600000);
  assert.equal(limit.sinirMi({ is_error: true, api_error: 'usage_limit_reached', result: '' }, simdi).sifirlanma, simdi + 3600000);
  assert.equal(limit.sinirMi(null), null);
});

test('rate_limit_event kaydedilir; rejected hesabı dolu yapar', () => {
  const dizin = geciciDizin(), ayar = { claude_dizin: dizin };
  const simdi = T('2026-10-18T00:13:00Z');
  const bilgi = { status: 'rejected', resetsAt: 1792289400, rateLimitType: 'five_hour', overageStatus: 'rejected', isUsingOverage: false, unifiedWindows: { five_hour: { utilization: 1, resetsAt: 1792289400 } } };
  const k = limit.oranKaydet(ayar, bilgi, simdi);
  assert.deepEqual(k.pencereler.five_hour, { yuzde: 100, sifirlanma: 1792289400000, zaman: simdi }); // kesir → yüzde
  assert.equal(limit.doluOku(ayar, simdi).sifirlanma, 1792289400000);
  assert.equal(limit.doluOku(ayar, 1792289400000 + 1), null); // sıfırlanınca dolu değil
  // İzinli olay ve aşım kredisiyle süren oturum dolu yazmaz
  const d2 = geciciDizin();
  limit.oranKaydet({ claude_dizin: d2 }, { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.42, resetsAt: 1792289400 } } }, simdi);
  limit.oranKaydet({ claude_dizin: d2 }, { ...bilgi, isUsingOverage: true }, simdi);
  assert.equal(limit.doluOku({ claude_dizin: d2 }, simdi), null);
});

test('rate_limit_event utilization her zaman kesir: 1\'i aşan değer %1 değil %100+ (18 Eki Ek hesap)', () => {
  const simdi = T('2026-10-18T07:50:00Z'), sif = Math.floor(T('2026-10-18T12:10:00Z') / 1000);
  const d = geciciDizin(), ayar = { claude_dizin: d };
  // Sınırı aşmış ama henüz reddedilmemiş (allowed) oturum: başlık 1.02 → %102, düşük sayılmaz
  let k = limit.oranKaydet(ayar, { status: 'allowed', unifiedWindows: { five_hour: { utilization: 1.02, resetsAt: sif } } }, simdi);
  assert.equal(k.pencereler.five_hour.yuzde, 102);
  assert.ok(doluluk(eklentiler.kullanim(ayar, simdi), simdi) >= 90);
  // Düşük kesir de doğru ölçeklenir: 0.004 → %0 (eski kestirimde de), 0.5 → %50
  k = limit.oranKaydet(ayar, { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.5, resetsAt: sif } } }, simdi);
  assert.equal(k.pencereler.five_hour.yuzde, 50);
  // unifiedWindows yoksa üst düzey utilization rateLimitType penceresine yazılır
  k = limit.oranKaydet(ayar, { status: 'allowed_warning', rateLimitType: 'seven_day', utilization: 0.91, resetsAt: sif }, simdi);
  assert.deepEqual(k.pencereler.seven_day, { yuzde: 91, sifirlanma: sif * 1000, zaman: simdi });
  k = limit.oranKaydet(ayar, { status: 'allowed', utilization: 0.3, resetsAt: sif }, simdi);
  assert.equal(k.pencereler.five_hour.yuzde, 30);
});

test('rate_limit_event: yalnız 5 saatlik gelen olay önceki haftalık ölçümü kendi zamanıyla korur', () => {
  const d = geciciDizin(), ayar = { claude_dizin: d };
  const t0 = T('2026-10-25T10:00:00Z'), t1 = t0 + 3 * 3600000;
  const hafta = Math.floor((t0 + 4 * 86400000) / 1000), bes = Math.floor((t1 + 3600000) / 1000);
  limit.oranKaydet(ayar, { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.2, resetsAt: bes }, seven_day: { utilization: 0.4, resetsAt: hafta } } }, t0);
  const k = limit.oranKaydet(ayar, { status: 'rejected', rateLimitType: 'five_hour', resetsAt: bes, unifiedWindows: { five_hour: { utilization: 1, resetsAt: bes } } }, t1);
  assert.deepEqual(k.pencereler.five_hour, { yuzde: 100, sifirlanma: bes * 1000, zaman: t1 });
  assert.deepEqual(k.pencereler.seven_day, { yuzde: 40, sifirlanma: hafta * 1000, zaman: t0 });
  const u = eklentiler.kullanim(ayar, t1);
  assert.equal(u.yedi.yuzde, 40);
  assert.equal(u.yedi.zaman, t0, 'haftalık pencere kendi ölçüm zamanıyla gider');
  assert.equal(u.bes.zaman, t1);
  // Sıfırlanması geçmiş eski pencere taşınmaz
  const k2 = limit.oranKaydet(ayar, { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.1, resetsAt: bes + 86400 * 6 } } }, hafta * 1000 + 1);
  assert.equal(k2.pencereler.seven_day, undefined);
});

test('kullanım özeti: her pencerenin en yeni ölçümü, ölçüm zamanı ve dolu bilgisi', () => {
  const dizin = geciciDizin(), ayar = { claude_dizin: dizin };
  const simdi = Date.now();
  // Bu geceki durum: .claude.json'daki önbellek 5 saat önce çekilmiş, %4, sıfırlanması geçmiş
  fs.writeFileSync(path.join(dizin, '.claude.json'), JSON.stringify({
    oauthAccount: { accountUuid: 'hesap-1' },
    cachedUsageUtilization: { fetchedAtMs: simdi - 5 * 3600000, utilization: { five_hour: { utilization: 4, resets_at: new Date(simdi - 3 * 3600000).toISOString() }, seven_day: null } },
  }));
  let u = eklentiler.kullanim(ayar, simdi);
  assert.equal(u.bes.yuzde, 4);
  assert.equal(u.bes.zaman, simdi - 5 * 3600000);
  assert.equal(doluluk(u, simdi), null, 'eski ölçüm bilinmiyor sayılır, 0 değil');
  // claude -p'nin rate_limit_event'i daha yeni: o kullanılır; rejected → dolu
  limit.oranKaydet(ayar, { status: 'rejected', resetsAt: Math.floor((simdi + 3600000) / 1000), unifiedWindows: { five_hour: { utilization: 1, resetsAt: Math.floor((simdi + 3600000) / 1000) } } }, simdi - 1000);
  u = eklentiler.kullanim(ayar, simdi);
  assert.equal(u.bes.yuzde, 100);
  assert.equal(u.zaman, simdi - 1000);
  assert.ok(u.dolu.sifirlanma > simdi);
  assert.equal(u.hesap.length, 12);
  assert.equal(doluluk(u, simdi), 100);
  // Hiç ölçüm yoksa da hesap gider (Claude işçisi olduğu bilinsin)
  const d2 = geciciDizin();
  fs.writeFileSync(path.join(d2, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'hesap-2' } }));
  assert.deepEqual(Object.keys(eklentiler.kullanim({ claude_dizin: d2 })).sort(), ['bes', 'hesap', 'yedi', 'zaman']);
});

test('doluluk: taze ölçüm yüzde, eski ya da sıfırlanmış pencere bilinmiyor, dolu hesap 100', () => {
  const simdi = T('2026-10-18T00:13:00Z'), sonra = simdi + 3600000;
  assert.equal(doluluk({ zaman: simdi - 60000, bes: { yuzde: 40, sifirlanma: sonra }, yedi: { yuzde: 55, sifirlanma: sonra } }, simdi), 55);
  assert.equal(doluluk({ zaman: simdi - 60000, bes: { yuzde: 40, sifirlanma: sonra }, yedi: null }, simdi), 40);
  assert.equal(doluluk({ zaman: simdi - 31 * 60000, bes: { yuzde: 5, sifirlanma: sonra } }, simdi), null);
  assert.equal(doluluk({ zaman: simdi - 60000, bes: { yuzde: 5, sifirlanma: simdi - 1 } }, simdi), null);
  assert.equal(doluluk({ zaman: simdi - 60000, bes: { yuzde: 5, sifirlanma: sonra, zaman: simdi - 6 * 3600000 } }, simdi), null, 'pencerenin kendi zamanı öncelikli');
  assert.equal(doluluk({ zaman: simdi - 60000, bes: null, yedi: { yuzde: 95, sifirlanma: sonra } }, simdi), 95, 'haftalık doluysa yeter');
  assert.equal(doluluk({ bes: { yuzde: 5 } }, simdi), null, 'zamansız ölçüm');
  assert.equal(doluluk({ dolu: { sifirlanma: sonra } }, simdi), 100);
  assert.equal(doluluk({ zaman: simdi, bes: { yuzde: 5, sifirlanma: sonra }, dolu: { sifirlanma: simdi - 1 } }, simdi), 5);
});

test('isciSec: oturum sınırındaki hesap (ve aynı hesaptaki yuvalar) seçilmez; eski ölçüm bilinmiyor', () => {
  const simdi = T('2026-10-18T00:13:00Z'), sonra = T('2026-10-18T02:10:00Z');
  const durum = { cihazlar: ['Mac', 'Mac-2', 'Win', 'Win-2', 'Win-gm'].map(ad => ({ ad, son: simdi - 1000 })) };
  const eski = { zaman: simdi - 5 * 3600000, bes: { yuzde: 5, sifirlanma: simdi - 3 * 3600000 } };
  // Bu gece: Mac-2 ve Win-2 aynı hesap, eski ölçüm; Win-2'deki oturum sınıra takıldı
  const k = {
    Mac: { hesap: 'a', zaman: simdi - 60000, bes: { yuzde: 30, sifirlanma: sonra } },
    'Mac-2': { hesap: 'b', ...eski },
    Win: { hesap: 'c', ...eski },
    'Win-2': { hesap: 'b', ...eski, dolu: { sifirlanma: sonra, zaman: simdi - 60000 } },
  };
  // Mac'ten: Mac-2/Win-2 dolu (aynı hesap), Win bilinmiyor → Win; Mac hesabı kendisi
  assert.deepEqual(isciSec('Mac', durum, { simdi, kullanim: k }).ad, 'Win');
  assert.match(isciSec('Mac', durum, { simdi, kullanim: k }).neden, /bilinmiyor/);
  // Win'den: güncel ölçümü olan Mac (%30) bilinmeyene tercih edilir
  assert.equal(isciSec('Win', durum, { simdi, kullanim: k }).ad, 'Mac');
  // Bütün Claude işçileri dolu ya da sınırda → kullanım bilgisi olmayan (Gemini CLI)
  const hepsi = { ...k, Mac: { ...k.Mac, bes: { yuzde: 95, sifirlanma: sonra } }, Win: { ...k.Win, dolu: { sifirlanma: sonra } } };
  const s = isciSec('Win-2', durum, { simdi, kullanim: hepsi });
  assert.equal(s.ad, 'Win-gm');
  assert.match(s.neden, /Claude hesapları dolu \(Hesap 1 %95/);
  assert.equal(isciSec('Win-2', { cihazlar: durum.cihazlar.filter(c => c.ad !== 'Win-gm') }, { simdi, kullanim: hepsi }), null);
  // Sınır geçince Mac-2 yeniden seçilebilir (bilinmiyor olarak)
  const sonraDurum = { cihazlar: durum.cihazlar.map(c => ({ ...c, son: sonra })) };
  assert.equal(isciSec('Mac', sonraDurum, { simdi: sonra + 1, kullanim: { ...k, Win: undefined } }).ad, 'Mac-2');
});

test('belirli dolu cihaza görev verilirse açık hata', () => {
  const simdi = T('2026-10-18T00:13:00Z'), sonra = T('2026-10-18T02:10:00Z');
  const kullanim = { simdi, kullanim: { 'Mac-2': { hesap: 'b' }, 'Win-2': { hesap: 'b', dolu: { sifirlanma: sonra } }, Mac: { hesap: 'a' } } };
  assert.match(doluHatasi('Mac-2', kullanim), /Mac-2 hesabı oturum sınırında; 05:10 \(İstanbul\)/);
  assert.match(doluHatasi('Win-2', kullanim), /oturum sınırında/);
  assert.equal(doluHatasi('Mac', kullanim), null);
  assert.equal(doluHatasi('Bilinmeyen', kullanim), null);
  assert.equal(doluHatasi('Mac-2', { simdi: sonra + 1, kullanim: kullanim.kullanim }), null);
  assert.equal(doluHatasi('Mac-2', null), null);
});

function sahteIstemci(gorev) {
  const guncellemeler = [];
  return { guncellemeler, gorev: async () => gorev, gorevGuncelle: async (id, durum, rapor) => { guncellemeler.push({ id, durum, rapor }); gorev = { ...gorev, durum }; } };
}

test('sınıra takılan görev bekliyor\'a döner ve ertelenir; ayarla kapatılınca reddedilir', async () => {
  const dizin = geciciDizin(), sifirlanma = T('2026-10-18T02:10:00Z');
  const ek = { sifirlanma, metin: MESAJ, oturum: 'oturum-1' };
  let ist = sahteIstemci({ id: 'g1', durum: 'basladi' });
  assert.equal(await limit.gorevSinirda(dizin, {}, ist, { id: 'g1' }, ek), 'bekliyor');
  assert.equal(ist.guncellemeler[0].durum, 'bekliyor');
  assert.match(ist.guncellemeler[0].rapor, /05:10 \(İstanbul\) sonra kendiliğinden yeniden denenecek/);
  assert.deepEqual({ ...limit.ertelenenler(dizin).g1, zaman: 0 }, { yarida: true, oturum: 'oturum-1', sifirlanma, zaman: 0 });
  // Kapalı: eski davranış
  ist = sahteIstemci({ id: 'g2', durum: 'basladi' });
  assert.equal(await limit.gorevSinirda(dizin, { limit_yeniden_dene: false }, ist, { id: 'g2' }, ek), 'reddedildi');
  assert.equal(ist.guncellemeler[0].durum, 'reddedildi');
  assert.equal(limit.ertelenenler(dizin).g2, undefined);
  // Görev bu arada iptal edildiyse dokunulmaz
  ist = sahteIstemci({ id: 'g3', durum: 'iptal' });
  assert.equal(await limit.gorevSinirda(dizin, {}, ist, { id: 'g3' }, ek), null);
  assert.equal(ist.guncellemeler.length, 0);
});

test('ajan: hesap doluyken görev başlatılmaz; sıfırlanınca ertelenen görev onaysız yeniden başlar', async t => {
  const dizin = geciciDizin(), claudeDizin = geciciDizin();
  const ayar = { cihaz: 'Win-2', claude_dizin: claudeDizin, sunucu: 'http://127.0.0.1:9', anahtar: 'x' };
  const gorevler = new Map([
    ['eski', { id: 'eski', kimden: 'Mac', kime: 'Win-2', durum: 'bekliyor', baslik: 'yarıda kalan', metin: 'iş 1', guncel: 1 }],
    ['yeni', { id: 'yeni', kimden: 'Mac', kime: 'Win-2', durum: 'bekliyor', baslik: 'yeni gelen', metin: 'iş 2', guncel: 2 }],
  ]);
  const degisen = [gorevler.get('yeni')];
  const guncellemeler = [];
  const P = Istemci.prototype, eski = { durum: P.durum, gorev: P.gorev, gorevGuncelle: P.gorevGuncelle };
  P.durum = async () => ({ simdi: Date.now(), otomatik: false, cihazlar: [], gorevler: degisen.splice(0), dosyalar: [] });
  P.gorev = async id => gorevler.get(id);
  P.gorevGuncelle = async (id, durum, rapor) => { guncellemeler.push({ id, durum }); gorevler.set(id, { ...gorevler.get(id), durum, rapor }); };
  t.after(() => Object.assign(P, eski));
  const baslatilan = [];
  const baslat = (dz, ay, g, otomatik) => baslatilan.push({ gorev: g, otomatik });
  const gunluk = () => {};

  // Hesap dolu: yarıda kalan görev ertelenmiş, yeni görev gelir → ikisi de başlamaz, yeni de ertelenir
  limit.doluYaz(ayar, Date.now() + 3600000, MESAJ);
  limit.ertele(dizin, 'eski', Date.now() - 1000, { yarida: true, oturum: 'o1' });
  await ajan.tur(dizin, ayar, gunluk, baslat);
  assert.equal(baslatilan.length, 0);
  assert.ok(limit.ertelenenler(dizin).yeni, 'doluyken gelen görev ertelenir');

  // Sıfırlandı (dolu geçti): yarıda kalan görev onay sorulmadan başlar; yeni görevin sırası henüz gelmedi
  limit.doluYaz(ayar, Date.now() - 1, MESAJ);
  limit.ertele(dizin, 'yeni', Date.now() + 3600000);
  await ajan.tur(dizin, ayar, gunluk, baslat);
  for (let i = 0; i < 50 && !baslatilan.length; i++) await new Promise(r => setTimeout(r, 10));
  assert.equal(baslatilan.length, 1);
  assert.equal(baslatilan[0].gorev.id, 'eski');
  assert.deepEqual({ yarida: baslatilan[0].gorev.onceki.yarida, oturum: baslatilan[0].gorev.onceki.oturum }, { yarida: true, oturum: 'o1' });
  assert.match(baslatilan[0].otomatik, /iş 1/, 'servisin yarıda kaldı kaydıyla görev yeniden başlatma yoluna girer');
  assert.deepEqual(guncellemeler, [{ id: 'eski', durum: 'basladi' }]);
  assert.equal(limit.ertelenenler(dizin).eski, undefined);
  assert.ok(limit.ertelenenler(dizin).yeni);

  // Ertelenen görev bu arada iptal edildiyse kayıt silinir, başlatılmaz
  gorevler.set('yeni', { ...gorevler.get('yeni'), durum: 'iptal' });
  limit.ertele(dizin, 'yeni', Date.now() - 1);
  await ajan.tur(dizin, ayar, gunluk, baslat);
  assert.equal(baslatilan.length, 1);
  assert.deepEqual(limit.ertelenenler(dizin), {});
});
