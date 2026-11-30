// eklentiler.js sınır testleri: kullanım ölçümü (kaynak karşılaştırması, zaman sınırları, bozuk dosyalar),
// canlı oturumlar, transcript arama, telefondan gelen işlemler (bekci/ekip), sıkıştırma istemi ve
// eklenti izleyicisi (sessiz veri; tasarruf bildirimi yok).
// Ağ/ssh/süreç yok: os.homedir geçici klasöre, zamanlayıcılar ve fs.watch yapay sahte.
// Çalıştır: node --test yerel/eklentiler-sinir.test.js

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { kullanim, baslat, uygula, sikistirmaIstemi, canliOturumlar, kayitBul, onbellekDurumu } = require('./eklentiler');

const gecici = (ad = 'eklentiler-sinir-') => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), ad)));
const sil = d => fs.rmSync(d, { recursive: true, force: true });
const yaz = (d, ad, veri) => {
  const f = path.join(d, ad);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, typeof veri === 'string' ? veri : JSON.stringify(veri, null, 2));
  return f;
};
const oku = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const ayar = (d, ek = {}) => ({ claude_dizin: d, cihaz: 'Mac', ...ek });
const evSabit = (ev, fn) => { const g = os.homedir; os.homedir = () => ev; try { return fn(); } finally { os.homedir = g; } };
const VS_AYAR = 'Library/Application Support/Code/User/settings.json';

// İzleyiciyi yapay zamanlayıcı/fs.watch ile başlatır: gerçek zamanlayıcı kurulmaz (süreç takılmaz),
// fs.watch tutucusu açılmaz. Dönen: { sonuc, bekci } — bekci, bekçi olaylarının (3 sn) geri çağrısı.
function sahteBaslat(a, cagrilar, gunluklar) {
  const gI = globalThis.setInterval, gT = globalThis.setTimeout, gW = fs.watch;
  const kayit = [], izlenen = [];
  globalThis.setInterval = (f, ms) => { kayit.push({ f, ms }); return { unref() {}, ref() {} }; };
  globalThis.setTimeout = (f, ms) => { kayit.push({ f, ms }); return { unref() {}, ref() {} }; };
  fs.watch = yol => { izlenen.push(String(yol)); return { close() {}, ref() {}, unref() {} }; };
  let sonuc;
  try {
    sonuc = baslat(a, (yol, g) => { cagrilar.push({ yol, g }); return Promise.resolve({ ok: true }); }, (...x) => gunluklar.push(x));
  } finally {
    globalThis.setInterval = gI; globalThis.setTimeout = gT; fs.watch = gW;
  }
  return { sonuc, kayit, izlenen };
}

test('kullanim: ölçüm yoksa null; bozuk JSON dosyaları ölçüm sayılmaz', () => {
  const d = gecici();
  try {
    assert.equal(kullanim(ayar(d), Date.now()), null, 'hiç kaynak yoksa null');
    yaz(d, '.claude.json', '{bozuk json');
    yaz(d, 'kopru-limit.json', 'bozuk');
    yaz(d, 'kopru-oran.json', '[]');
    assert.equal(kullanim(ayar(d), Date.now()), null, 'bozuk dosyalar ölçüm sayılmaz');
  } finally { sil(d); }
});

test('kullanim: her pencerede en yeni ölçüm seçilir (kaynak karşılaştırması)', () => {
  const d = gecici(), simdi = Date.now();
  try {
    yaz(d, '.claude.json', { cachedUsageUtilization: { fetchedAtMs: simdi - 3 * 3600000, utilization: { five_hour: { utilization: 10, resets_at: new Date(simdi + 3600000).toISOString() }, seven_day: null } } });
    yaz(d, 'kopru-limit.json', { zaman: simdi - 3600000, rate_limits: { five_hour: { used_percentage: 55, resets_at: Math.floor((simdi + 7200000) / 1000) }, seven_day: { used_percentage: 33, resets_at: Math.floor((simdi + 86400000) / 1000) } } });
    yaz(d, 'kopru-oran.json', { zaman: simdi - 2 * 3600000, pencereler: { five_hour: { yuzde: 22, sifirlanma: simdi + 3600000 } } });
    const k = kullanim(ayar(d), simdi);
    assert.equal(k.bes.yuzde, 55, 'en yeni ölçüm (kopru-limit.json) kazanır');
    assert.equal(k.bes.zaman, simdi - 3600000);
    assert.equal(k.bes.sifirlanma, Math.floor((simdi + 7200000) / 1000) * 1000, 'saniye → milisaniye');
    assert.equal(k.yedi.yuzde, 33);
    assert.equal(k.yedi.zaman, simdi - 3600000);
    assert.equal(k.zaman, simdi - 3600000);
  } finally { sil(d); }
});

test('kullanim: sıfırlanma zamanı sınırı (1e12 altı saniye, üstü milisaniye), bozuk tarih null', () => {
  const d = gecici(), simdi = Date.now();
  try {
    const olc = resets_at => { yaz(d, '.claude.json', { cachedUsageUtilization: { fetchedAtMs: simdi, utilization: { five_hour: { utilization: 10, resets_at } } } }); return kullanim(ayar(d), simdi).bes.sifirlanma; };
    assert.equal(olc(999999999999), 999999999999000, '1e12 altı saniye sayılır');
    assert.equal(olc(1e12), 1e12, '1e12 ve üstü milisaniye sayılır');
    assert.equal(olc('2026-10-18T02:10:00.000Z'), Date.parse('2026-10-18T02:10:00.000Z'), 'ISO tarih okunur');
    assert.equal(olc('bozuk tarih'), null);
    assert.equal(olc(null), null);
  } finally { sil(d); }
});

test('kullanim: %0 da ölçümdür; tek pencere ölçülüyorsa öbürü null', () => {
  const d = gecici(), d2 = gecici(), simdi = Date.now();
  try {
    yaz(d, 'kopru-limit.json', { zaman: simdi, rate_limits: { five_hour: { used_percentage: 0, resets_at: Math.floor((simdi + 3600000) / 1000) } } });
    const k = kullanim(ayar(d), simdi);
    assert.equal(k.bes.yuzde, 0, '%0 ölçüm olarak geçer');
    assert.equal(k.yedi, null, 'ölçülmeyen pencere null');
    yaz(d2, '.claude.json', { cachedUsageUtilization: { fetchedAtMs: simdi, utilization: { five_hour: null, seven_day: { utilization: 12, resets_at: Math.floor((simdi + 86400000) / 1000) } } } });
    const k2 = kullanim(ayar(d2), simdi);
    assert.equal(k2.bes, null, 'beş saatlik pencere ölçülmediyse null');
    assert.equal(k2.yedi.yuzde, 12);
  } finally { sil(d); sil(d2); }
});

test('kullanim: dolu hesap bilgisi ve sıfırlanma sınırı', () => {
  const d = gecici(), simdi = Date.now();
  try {
    yaz(d, 'kopru-dolu.json', { sifirlanma: simdi + 3600000, zaman: simdi });
    const k = kullanim(ayar(d), simdi);
    assert.deepEqual(k.dolu, { sifirlanma: simdi + 3600000, zaman: simdi });
    yaz(d, 'kopru-dolu.json', { sifirlanma: simdi - 1, zaman: simdi - 2 });
    assert.equal(kullanim(ayar(d), simdi), null, 'sıfırlanma geçtiyse dolu sayılmaz');
  } finally { sil(d); }
});

test('kullanim: hesap özeti 12 hex, kimlik sızmaz, aynı hesap aynı özet (bridg3)', () => {
  const d = gecici();
  try {
    yaz(d, '.claude.json', { oauthAccount: { accountUuid: 'hesap-1' } });
    const k = kullanim(ayar(d), Date.now());
    assert.match(k.hesap, /^[0-9a-f]{12}$/);
    assert.equal(k.hesap, crypto.createHash('sha256').update('bridg3-hesap\nhesap-1').digest('hex').slice(0, 12), 'özet tuzunda marka adı (bridg3) aynen');
    assert.ok(!JSON.stringify(k).includes('hesap-1'), 'hesap kimliği sızmaz');
    yaz(d, '.claude.json', { oauthAccount: { accountUuid: 'hesap-2' } });
    assert.notEqual(kullanim(ayar(d), Date.now()).hesap, k.hesap, 'başka hesap başka özet');
  } finally { sil(d); }
});

test('canliOturumlar: eksik sessions klasörü boş liste; yalnız sayısal .json dosyaları okunur', () => {
  const d = gecici();
  try {
    assert.deepEqual(canliOturumlar(ayar(d)), [], 'klasör yoksa boş liste');
    yaz(d, 'sessions/1234.json', { sessionId: 'o1', pid: process.pid, status: 'busy' });
    yaz(d, 'sessions/abc.json', { sessionId: 'o2', pid: process.pid });
    yaz(d, 'sessions/1234.txt', { sessionId: 'o3', pid: process.pid });
    yaz(d, 'sessions/5678.json', '{bozuk json');
    yaz(d, 'sessions/9012.json', { pid: process.pid });
    yaz(d, 'sessions/3456.json', { sessionId: 'o4' });
    const o = canliOturumlar(ayar(d));
    assert.equal(o.length, 1, 'yalnız geçerli sayısal dosya sayılır');
    assert.equal(o[0].id, 'o1');
    assert.equal(o[0].durum, 'calisiyor', 'status busy → calisiyor');
    assert.equal(o[0].ad, null);
    assert.equal(o[0].cwd, null);
    assert.equal(o[0].giris, null);
  } finally { sil(d); }
});

test('canliOturumlar: ölü pid atlanır, çalışan pid listelenir', () => {
  const d = gecici();
  try {
    yaz(d, 'sessions/1.json', { sessionId: 'canli', pid: process.pid, status: 'idle', name: 'Oturum', cwd: '/tmp/x', entrypoint: 'claude' });
    yaz(d, 'sessions/2.json', { sessionId: 'olu', pid: 2147483646, status: 'busy' });
    const o = canliOturumlar(ayar(d));
    assert.equal(o.length, 1, 'ölü süreç atlanır');
    assert.equal(o[0].id, 'canli');
    assert.equal(o[0].durum, 'bosta');
    assert.equal(o[0].ad, 'Oturum');
    assert.equal(o[0].cwd, '/tmp/x');
    assert.equal(o[0].giris, 'claude');
  } finally { sil(d); }
});

test('kayitBul: eksik projects klasörü null; transcript bulunur, silinince yeniden aranır', () => {
  const d = gecici();
  try {
    assert.equal(kayitBul(ayar(d), 'yok'), null, 'klasör yoksa null');
    const f = yaz(d, 'projects/proje/yok-bulunur.jsonl', '');
    assert.equal(kayitBul(ayar(d), 'yok-bulunur'), f);
    assert.equal(kayitBul(ayar(d), 'bulunamaz'), null);
    fs.rmSync(f);
    assert.equal(kayitBul(ayar(d), 'yok-bulunur'), null, 'önbellekteki dosya silinince yeniden aranır');
  } finally { sil(d); }
});

test('uygula: bekci — kurulu değilse anlaşılır hata; anahtar eklenir, öbürleri korunur', () => {
  const d = gecici();
  try {
    assert.throws(() => uygula(ayar(d), { islem: 'bekci', anahtar: 'a', deger: true }), /Önbellek Bekçisi bu hesapta kurulu değil/);
    const f = yaz(d, 'onbellek-bekcisi/bekci.json', { anahtar1: true, anahtar2: 'değer' });
    assert.equal(uygula(ayar(d), { islem: 'bekci', anahtar: 'anahtar3', deger: false }), 'anahtar3 = false');
    assert.deepEqual(oku(f), { anahtar1: true, anahtar2: 'değer', anahtar3: false });
    yaz(d, 'onbellek-bekcisi/bekci.json', '{bozuk');
    uygula(ayar(d), { islem: 'bekci', anahtar: 'x', deger: 1 });
    assert.deepEqual(oku(f), { x: 1 }, 'bozuk dosya boş sayılır, yalnız yeni anahtar yazılır');
  } finally { sil(d); }
});

test('uygula: bilinmeyen eklenti işlemi hata verir', () => {
  const d = gecici();
  try {
    assert.throws(() => uygula(ayar(d), { islem: 'bilinmeyen' }), /bilinmeyen eklenti işlemi: bilinmeyen/);
  } finally { sil(d); }
});

test('uygula: ekip — dosya yoksa boş listeden başlar, "yeni" ekip kurar', () => {
  const d = gecici();
  try {
    const f = path.join(d, 'claude-ekip/ekipler.json');
    assert.equal(uygula(ayar(d), { islem: 'ekip', alt: 'yeni', ad: 'Ekip 1', oturum: 'o1' }), 'ekip: yeni');
    const e = oku(f).ekipler;
    assert.equal(e.length, 1);
    assert.equal(e[0].ad, 'Ekip 1');
    assert.equal(e[0].yonetici, 'o1');
    assert.deepEqual(e[0].uyeler, []);
    assert.match(e[0].id, /^[0-9a-f-]{36}$/);
    uygula(ayar(d), { islem: 'ekip', alt: 'yeni' });
    assert.equal(oku(f).ekipler[1].ad, 'Yeni ekip', 'ad verilmezse varsayılan ad');
    assert.equal(oku(f).ekipler[1].yonetici, null);
  } finally { sil(d); }
});

test('uygula: ekip — yönetici değişince eski yönetici işçiye iner; üye eklenir', () => {
  const d = gecici();
  try {
    const f = yaz(d, 'claude-ekip/ekipler.json', { ekipler: [{ id: 'e1', ad: 'A', yonetici: 'o1', uyeler: [{ id: 'o9', rol: 'isci' }] }] });
    uygula(ayar(d), { islem: 'ekip', alt: 'yonetici', ekip: 'e1', oturum: 'o2' });
    let e = oku(f).ekipler[0];
    assert.equal(e.yonetici, 'o2');
    assert.deepEqual(e.uyeler, [{ id: 'o1' }, { id: 'o9', rol: 'isci' }], 'eski yönetici başa işçi olarak iner');
    uygula(ayar(d), { islem: 'ekip', alt: 'ekle', ekip: 'e1', oturum: 'o3', rol: 'mimar' });
    assert.deepEqual(oku(f).ekipler[0].uyeler[2], { id: 'o3', rol: 'mimar' });
  } finally { sil(d); }
});

test('uygula: ekip — rol atanır ve kaldırılır; üye yoksa hata', () => {
  const d = gecici();
  try {
    const f = yaz(d, 'claude-ekip/ekipler.json', { ekipler: [{ id: 'e1', ad: 'A', yonetici: null, uyeler: [{ id: 'o1' }] }] });
    uygula(ayar(d), { islem: 'ekip', alt: 'rol', ekip: 'e1', oturum: 'o1', rol: 'mimar' });
    assert.equal(oku(f).ekipler[0].uyeler[0].rol, 'mimar');
    uygula(ayar(d), { islem: 'ekip', alt: 'rol', ekip: 'e1', oturum: 'o1' });
    assert.equal('rol' in oku(f).ekipler[0].uyeler[0], false, 'rol kaldırılır');
    assert.throws(() => uygula(ayar(d), { islem: 'ekip', alt: 'rol', ekip: 'e1', oturum: 'yok' }), /Üye bulunamadı/);
  } finally { sil(d); }
});

test('uygula: ekip — cikar, ad, sil ve hata durumları', () => {
  const d = gecici();
  try {
    const f = yaz(d, 'claude-ekip/ekipler.json', { ekipler: [
      { id: 'e1', ad: 'A', yonetici: 'o1', uyeler: [{ id: 'o2' }] },
      { id: 'e2', ad: 'B', yonetici: null, uyeler: [] },
    ] });
    assert.throws(() => uygula(ayar(d), { islem: 'ekip', alt: 'cikar' }), /oturum gerekli/);
    assert.throws(() => uygula(ayar(d), { islem: 'ekip', alt: 'ad', ekip: 'yok', ad: 'X' }), /Ekip bulunamadı/);
    uygula(ayar(d), { islem: 'ekip', alt: 'cikar', ekip: 'e1', oturum: 'o2' });
    assert.deepEqual(oku(f).ekipler[0].uyeler, []);
    uygula(ayar(d), { islem: 'ekip', alt: 'ad', ekip: 'e1', ad: 'Yeni ad' });
    assert.equal(oku(f).ekipler[0].ad, 'Yeni ad');
    uygula(ayar(d), { islem: 'ekip', alt: 'ad', ekip: 'e1' });
    assert.equal(oku(f).ekipler[0].ad, 'Yeni ad', 'ad boşsa eskisi kalır');
    uygula(ayar(d), { islem: 'ekip', alt: 'sil', ekip: 'e2' });
    assert.deepEqual(oku(f).ekipler.map(e => e.id), ['e1']);
  } finally { sil(d); }
});

test('uygula: ekip — "yeni" oturumu önceki ekiplerden çıkarır (oturum tek ekipte)', () => {
  const d = gecici();
  try {
    const f = yaz(d, 'claude-ekip/ekipler.json', { ekipler: [{ id: 'e1', ad: 'A', yonetici: 'o1', uyeler: [{ id: 'o2' }] }] });
    uygula(ayar(d), { islem: 'ekip', alt: 'yeni', ad: 'B', oturum: 'o2' });
    const e = oku(f).ekipler;
    assert.equal(e.length, 2);
    assert.deepEqual(e[0].uyeler, [], 'önceki ekipten çıkarıldı');
    assert.equal(e[1].yonetici, 'o2');
  } finally { sil(d); }
});

test('sikistirmaIstemi: varsayılan "/compact"; talimat eklenir, JSONC okunur, bozuk ayar', () => {
  const ev = gecici();
  try {
    evSabit(ev, () => {
      assert.equal(sikistirmaIstemi(), '/compact');
      yaz(ev, VS_AYAR, { 'onbellekBekcisi.sikistirmaTalimati': 'kısa tut' });
      assert.equal(sikistirmaIstemi(), '/compact kısa tut');
      yaz(ev, VS_AYAR, '// yorum\n{\n  "onbellekBekcisi.sikistirmaTalimati": "ekle", // satır sonu\n}');
      assert.equal(sikistirmaIstemi(), '/compact ekle', 'yorum ve sondaki virgül temizlenir');
      yaz(ev, VS_AYAR, '{bozuk');
      assert.equal(sikistirmaIstemi(), '/compact', 'bozuk ayar varsayılana döner');
    });
  } finally { sil(ev); }
});

test('baslat: "/eklenti" veri biçimi — ttl, bekçi, ekipler, klasörler', () => {
  const ev = gecici(), d = gecici();
  try {
    evSabit(ev, () => {
      yaz(ev, VS_AYAR, { 'onbellekBekcisi.ttlDakika': 30 });
      yaz(d, 'onbellek-bekcisi/bekci.json', { anahtar: true });
      yaz(d, 'claude-ekip/ekipler.json', { ekipler: [{ id: 'e1', ad: 'Ekip', yonetici: null, uyeler: [] }] });
      const cagrilar = [], gunluklar = [];
      const { sonuc } = sahteBaslat(ayar(d), cagrilar, gunluklar);
      sonuc.tara();
      assert.equal(gunluklar.length, 0, 'tarama hata vermemeli');
      const v = cagrilar.find(c => c.yol === '/eklenti').g.veri;
      assert.equal(v.ttl, 30);
      assert.deepEqual(v.bekci, { anahtar: true });
      assert.equal(v.ekipler.length, 1);
      assert.equal(v.ekipler[0].ad, 'Ekip');
      assert.deepEqual(v.canli, []);
      assert.deepEqual(v.onbellek, {});
      assert.ok(Array.isArray(v.klasorler));
    });
  } finally { sil(ev); sil(d); }
});

test('baslat: claude-ekip klasörü yoksa ekipler null', () => {
  const ev = gecici(), d = gecici();
  try {
    evSabit(ev, () => {
      const cagrilar = [], gunluklar = [];
      const { sonuc } = sahteBaslat(ayar(d), cagrilar, gunluklar);
      sonuc.tara();
      assert.equal(cagrilar.find(c => c.yol === '/eklenti').g.veri.ekipler, null, 'kurulu değilse ekipler null');
    });
  } finally { sil(ev); sil(d); }
});

test('baslat: tasarruf bildirimi yok — soğuk önbellek, bekçi engellemesi, *.soguk ve %85+ limit /uyari göndermez; veri sessiz gider', () => {
  const ev = gecici(), d = gecici();
  try {
    evSabit(ev, () => {
      yaz(d, 'sessions/1234.json', { sessionId: 'oturum-1', pid: process.pid, status: 'idle', name: 'Oturum' });
      yaz(d, 'projects/proje/oturum-1.jsonl', JSON.stringify({ type: 'assistant', timestamp: '2020-01-01T00:00:00.000Z', message: { usage: { input_tokens: 150000 } } }) + '\n');
      yaz(d, 'onbellek-bekcisi/sayac.jsonl', JSON.stringify({ oturum: 'o1', bekci: 'yazma' }) + '\n');
      yaz(d, 'onbellek-bekcisi/oturum-9.soguk', '');
      yaz(d, '.claude.json', { cachedUsageUtilization: { fetchedAtMs: Date.now(), utilization: { five_hour: { utilization: 99, resets_at: new Date(Date.now() + 3600000).toISOString() }, seven_day: { utilization: 97, resets_at: new Date(Date.now() + 86400000).toISOString() } } } });
      const cagrilar = [], gunluklar = [];
      const { sonuc, kayit } = sahteBaslat(ayar(d), cagrilar, gunluklar);
      sonuc.tara();
      for (const k of kayit) k.f();
      assert.equal(cagrilar.filter(c => c.yol === '/uyari').length, 0);
      const veri = cagrilar.find(c => c.yol === '/eklenti').g.veri;
      assert.equal(veri.onbellek['oturum-1'].baglam, 150000, 'önbellek ölçümü yine sessizce gider');
      assert.equal(veri.kullanim.yedi.yuzde, 97);
      assert.ok(!fs.existsSync(path.join(ev, '.cihaz-koprusu', 'limit-uyari-Mac.json')), 'uyarı kaydı yazılmaz');
    });
  } finally { sil(ev); sil(d); }
});

test('uygula: ekipte "uyeler" dizisi yoksa çökmez, boş diziyle onarılır', () => {
  const d = gecici();
  try {
    const f = yaz(d, 'claude-ekip/ekipler.json', { ekipler: [{ id: 'e1', ad: 'A', yonetici: 'o1' }, { id: 'e2', ad: 'B', yonetici: null, uyeler: 'bozuk' }] });
    uygula(ayar(d), { islem: 'ekip', alt: 'ekle', ekip: 'e1', oturum: 'o2' });
    const e = oku(f).ekipler;
    assert.deepEqual(e[0].uyeler, [{ id: 'o2' }]);
    assert.deepEqual(e[1].uyeler, []);
  } finally { sil(d); }
});

test('uygula: bilinmeyen ekip alt işlemi hata verir ve dosyayı yazmaz', () => {
  const d = gecici();
  try {
    const f = yaz(d, 'claude-ekip/ekipler.json', { ekipler: [{ id: 'e1', ad: 'A', yonetici: null, uyeler: [] }] });
    const once = fs.readFileSync(f, 'utf8');
    for (const alt of ['xyz', undefined]) {
      assert.throws(() => uygula(ayar(d), { islem: 'ekip', alt, ekip: 'e1', oturum: 'o1' }), /bilinmeyen ekip işlemi/);
    }
    assert.equal(fs.readFileSync(f, 'utf8'), once);
  } finally { sil(d); }
});

test('uygula: ekip yazımı ekipler.json içindeki öbür alanları korur', () => {
  const d = gecici();
  try {
    const f = yaz(d, 'claude-ekip/ekipler.json', { surum: 2, ayarlar: { a: 1 }, ekipler: [{ id: 'e1', ad: 'A', yonetici: null, uyeler: [] }] });
    uygula(ayar(d), { islem: 'ekip', alt: 'ad', ekip: 'e1', ad: 'B' });
    const v = oku(f);
    assert.equal(v.surum, 2);
    assert.deepEqual(v.ayarlar, { a: 1 });
    assert.equal(v.ekipler[0].ad, 'B');
  } finally { sil(d); }
});
test.todo('ŞÜPHE: kullanim .claude.json dosyasını claude_dizin altında arıyor (eklentiler.js:112); Claude Code bunu ev dizininde (~/.claude.json) tutar → ikinci yuvada hesap özeti boş gelebilir');

test('onbellekDurumu: boyut+mtime değişmedikçe döküm yeniden okunmaz, eklenince okunur (hafiflik m.4)', () => {
  const d = gecici(), onbellek = new Map();
  try {
    const f = yaz(d, 'projects/p/o.jsonl', JSON.stringify({ type: 'assistant', timestamp: '2026-10-20T10:00:00.000Z', message: { usage: { input_tokens: 100, cache_read_input_tokens: 20 } } }) + '\n');
    assert.equal(onbellekDurumu(f, onbellek).baglam, 120);
    const oku = fs.readSync; let okuma = 0;
    fs.readSync = function (...a) { okuma++; return oku.apply(this, a); };
    try {
      assert.equal(onbellekDurumu(f, onbellek).baglam, 120, 'aynı boyut+mtime → önbellekten');
      assert.equal(okuma, 0, 'değişmeyen dosya diskten okunmaz');
      fs.appendFileSync(f, JSON.stringify({ type: 'assistant', timestamp: '2026-10-20T10:05:00.000Z', message: { usage: { input_tokens: 300 } } }) + '\n');
      assert.equal(onbellekDurumu(f, onbellek).baglam, 300, 'yeni satır görülür');
      assert.equal(okuma, 1, 'değişen dosya bir kez okunur');
    } finally { fs.readSync = oku; }
  } finally { sil(d); }
});

test('baslat: yoklama seyrek (60 sn); bekçi olay yoklaması ve dizin izleme yok (bildirim kaldırıldı)', () => {
  const ev = gecici(), d = gecici();
  try {
    evSabit(ev, () => {
      const cagrilar = [], gunluklar = [];
      const { kayit, izlenen } = sahteBaslat(ayar(d), cagrilar, gunluklar);
      assert.ok(kayit.some(k => k.ms === 60000), 'eklenti taraması 60 sn');
      assert.equal(kayit.some(k => k.ms === 20000 || k.ms === 3000), false, 'bekçi olay yoklaması yok');
      assert.equal(izlenen.some(p => p.endsWith(path.join('onbellek-bekcisi'))), false, 'bekçi dizini izlenmez');
    });
  } finally { sil(ev); sil(d); }
});
