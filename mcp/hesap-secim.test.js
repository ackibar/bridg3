// Hesap odaklı seçim (mcp/isci-sec.js sec, belgeler/cok-kullanici-tasarim.md §5) ve MCP gorev_gonder'in kime'si.
// node --test mcp/hesap-secim.test.js — sunucuya hiçbir şey gitmez (MCP'ye sahte istemci verilir).

const test = require('node:test');
const assert = require('node:assert/strict');
const { sec, kimeCoz, bilinmeyenHata, hesapListesi, hesapOzeti, isciSec } = require('./isci-sec');
// Gerekçenin kodu (nedenler) aşağıda ayrı testte; eşitlik denetimlerinde Türkçe metin.
const kodsuz = ({ nedenler, ...r }) => r;
const { gorevGonderAraci, cihazlarAraci } = require('./mcp');

const SIMDI = 1_800_000_000_000;
const GB = 2 ** 30;
const MAC = { platform: 'darwin', ram: 32 * GB, gpu: ['Apple M1 Max'], uygulamalar: { premiere: '2025', ame: '2025' }, araclar: ['ffmpeg'], whisper: ['mlx_whisper'] };
const PC1 = { platform: 'win32', ram: 32 * GB, gpu: ['NVIDIA GeForce RTX 3060 Laptop GPU'], uygulamalar: {}, araclar: ['ffmpeg'], whisper: [] };
const A = 'aaaaaaaaaaaa', B = 'bbbbbbbbbbbb';
const olcum = (hesap, yuzde, ek = {}) => ({ hesap, zaman: SIMDI - 60000, bes: { yuzde, sifirlanma: SIMDI + 3600e3 }, yedi: { yuzde: 10, sifirlanma: SIMDI + 86400e3 }, ...ek });

// Mac'te iki Claude hesabı ve Gemini CLI; PC1'de (Windows) aynı iki hesap ve Gemini CLI. Sunucu hesapları bilir.
function ortam(ek = {}) {
  return {
    simdi: SIMDI,
    cihazlar: [
      { ad: 'Mac', son: SIMDI, makine: 'Mac', hesap: A, yetenek: MAC, bosta: 900 },
      { ad: 'Mac-2', son: SIMDI, makine: 'Mac', hesap: B, yetenek: MAC, bosta: 900 },
      { ad: 'Mac-GM', son: SIMDI, makine: 'Mac', hesap: 'gemini', yetenek: MAC, bosta: 900 },
      { ad: 'Win', son: SIMDI, makine: 'PC1', hesap: A, yetenek: PC1, bosta: 900 },
      { ad: 'Win-2', son: SIMDI, makine: 'PC1', hesap: B, yetenek: PC1, bosta: 900 },
      { ad: 'Win-GM', son: SIMDI, makine: 'PC1', hesap: 'gemini', yetenek: PC1, bosta: 900 },
    ],
    hesaplar: [{ id: A, ad: 'Hesap 1', tur: 'claude', sira: 1 }, { id: B, ad: 'Hesap 2', tur: 'claude', sira: 2 }, { id: 'gemini', ad: 'Gemini', tur: 'gemini', sira: 9 }],
    kullanim: { Mac: olcum(A, 40), 'Mac-2': olcum(B, 20), Win: olcum(A, 41), 'Win-2': olcum(B, 22) },
    isler: {}, klasorler: {},
    ...ek,
  };
}

test('Hesap 1/2 sıralaması: sunucu yoksa Mac\'teki hesap 1 olur; Gemini ve bilinmeyen yuva ayrı; ad çakışmaz', () => {
  // Sunucunun hesap listesi yok (eski sunucu): yuvalardan. Win'in hesabı (C) alfabede önce olsa da Mac'inki 1.
  const C = 'cccccccccccc';
  const l = hesapListesi({ cihazlar: [{ ad: 'Win', son: 0 }, { ad: 'Mac-2', son: 0 }, { ad: 'Mac', son: 0 }, { ad: 'Mac-GM', son: 0 }, { ad: 'Eski', son: 0 }],
    kullanim: { Win: { hesap: C }, 'Mac-2': { hesap: B }, Mac: { hesap: A } } });
  assert.deepEqual(l.map(h => [h.ad, h.id, h.tur]), [['Hesap 1', A, 'claude'], ['Hesap 2', B, 'claude'], ['Hesap 3', C, 'claude'], ['Gemini', 'gemini', 'gemini'], ['Eski', 'yuva:Eski', 'bilinmiyor']]);
  // Sunucu biliyorsa onun adı ve sırası; yeni görülen hesap sıradaki boş adı alır ("Ek hesap" elle verilmişse 3).
  const k = hesapListesi({ hesaplar: [{ id: A, ad: 'İş', tur: 'claude', sira: 1 }, { id: 'x', ad: 'Hesap 2', tur: 'claude', sira: 2 }], cihazlar: [{ ad: 'Mac-2', son: 0, hesap: B }] });
  assert.deepEqual(k.map(h => h.ad), ['İş', 'Hesap 2', 'Hesap 3']);
});

test('hesapOzeti: aynı hesaptaki yuvalar tek kota çubuğu; açık olduğu makineler', () => {
  const o = ortam();
  o.cihazlar[3].son = SIMDI - 3600e3; // Win çevrimdışı
  o.kullanim.Win = olcum(A, 55, { zaman: SIMDI - 1000, bes: { yuzde: 55, sifirlanma: SIMDI + 3600e3, zaman: SIMDI - 1000 } });
  const h1 = hesapOzeti(o).find(h => h.ad === 'Hesap 1');
  assert.deepEqual(h1.yuvalar, ['Mac', 'Win']);
  assert.deepEqual(h1.makineler, ['Mac', 'PC1']);
  assert.deepEqual(h1.acik, ['Mac']);
  assert.equal(h1.bes.yuzde, 55, 'en yeni ölçüm');
  assert.equal(h1.doluluk, 55);
});

test('otomatik: en boş Claude hesabı; makineyi iş sayısı ve boşluk seçer; neden okunur', () => {
  const o = ortam();
  assert.deepEqual(kodsuz(sec({ hesap: 'otomatik' }, o)), { kime: 'Mac-2', ad: 'Mac-2', hesap: B, hesapAd: 'Hesap 2', makine: 'Mac', sabit: false, neden: 'en boş (%20 dolu)' });
  o.isler = { Mac: 2 };
  assert.equal(sec({ hesap: 'otomatik' }, o).kime, 'Win-2', 'Mac\'te iki iş var');
  assert.equal(sec({ hesap: 'otomatik' }, o).neden, 'en boş (%20 dolu) · daha az iş', 'aynı hesabın yuvaları tek ölçüm');
  o.isler = {};
  o.cihazlar[1].bosta = 5; // Mac'in başında biri var
  assert.deepEqual([sec({}, o).kime, sec({}, o).neden], ['Win-2', 'en boş (%20 dolu) · makine boşta']);
  // Hesap sırası makine puanının önünde: Hesap 1 %10'a inince Mac'in başında biri olsa da Hesap 1.
  o.kullanim.Mac = olcum(A, 10); o.kullanim.Win = olcum(A, 10);
  assert.equal(sec({}, o).hesapAd, 'Hesap 1');
});

test('Gemini yalnız iki Claude hesabı da doluyken; ikisi de doluysa ve Gemini yoksa hata', () => {
  const o = ortam();
  o.kullanim['Mac-2'] = olcum(B, 95); o.kullanim['Win-2'] = olcum(B, 95);
  assert.equal(sec({}, o).hesapAd, 'Hesap 1', 'biri doluysa öbürü');
  o.kullanim.Mac = olcum(A, 50, { dolu: { sifirlanma: SIMDI + 7200e3 } });
  const s = sec({}, o);
  assert.equal(s.hesapAd, 'Gemini');
  assert.match(s.neden, /^Claude hesapları dolu \(Hesap 1 sınırda \(\d\d:\d\d'e kadar\), Hesap 2 %95\)/);
  o.cihazlar = o.cihazlar.filter(c => c.hesap !== 'gemini');
  assert.deepEqual(sec({}, o).kod, 'yok');
  // Ölçümü olmayan Claude hesabı Gemini'nin önünde ("bilinmiyor").
  const p = ortam();
  p.kullanim = { Mac: olcum(A, 95), Win: olcum(A, 95) };
  assert.deepEqual([sec({}, p).hesapAd, sec({}, p).neden], ['Hesap 2', 'kullanımı bilinmiyor, sınırda değil']);
});

test('Gemini ölçümü: boşsa Claude doluyken seçilir; %90 ve üstündeyse seçilmez, neden "Gemini de dolu"', () => {
  const o = ortam();
  o.kullanim.Mac = olcum(A, 92); o.kullanim.Win = olcum(A, 92); o.kullanim['Mac-2'] = olcum(B, 95); o.kullanim['Win-2'] = olcum(B, 95);
  // Gemini yuvasının ölçümü (eski Gemini kota kaydı biçimi): hesap alanı yok, yuva adından Gemini.
  const gemini = (bes, yedi) => ({ zaman: SIMDI - 60000, bes: { yuzde: bes, sifirlanma: SIMDI + 3600e3 }, yedi: { yuzde: yedi, sifirlanma: SIMDI + 86400e3 } });
  o.kullanim['Mac-GM'] = gemini(10, 40);
  assert.equal(sec({}, o).hesapAd, 'Gemini');
  assert.equal(hesapOzeti(o).find(h => h.id === 'gemini').doluluk, 40, 'Gemini çubuğu gerçek doluluk');
  o.kullanim['Mac-GM'] = gemini(10, 93);
  const s = sec({}, o);
  assert.equal(s.kod, 'dolu');
  assert.match(s.hata, /^Claude hesapları dolu \(Hesap 1 %92, Hesap 2 %95\); Gemini de dolu \(Gemini %93\)\.$/);
  assert.deepEqual(isciSec('Mac', o, { simdi: SIMDI, kullanim: o.kullanim }), { hata: s.hata }, 'eski arayüz null değil açık neden verir');
  // Claude'da yer varsa Gemini'nin doluluğu seçimi etkilemez.
  o.kullanim.Mac = olcum(A, 30); o.kullanim.Win = olcum(A, 30);
  assert.equal(sec({}, o).hesapAd, 'Hesap 1');
  // Ölçülemiyorsa (eski ya da yok) eskisi gibi yedek.
  const p = ortam();
  p.kullanim.Mac = olcum(A, 92); p.kullanim.Win = olcum(A, 92); p.kullanim['Mac-2'] = olcum(B, 95); p.kullanim['Win-2'] = olcum(B, 95);
  p.kullanim['Mac-GM'] = { ...gemini(95, 95), zaman: SIMDI - 3600e3 };
  assert.equal(sec({}, p).hesapAd, 'Gemini');
});

test('belirli hesap: ad ya da kimlikle; sınırdaysa açık hata; dolu ama sınırda değilse yine seçilir', () => {
  const o = ortam();
  assert.equal(sec({ hesap: 'hesap 1' }, o).kime, 'Mac');
  assert.equal(sec({ hesap: A }, o).kime, 'Mac');
  assert.equal(sec({ hesap: 'Gemini' }, o).hesap, 'gemini');
  assert.equal(sec({ hesap: 'Hesap 1' }, o).neden, 'seçilen hesap (%40 dolu)');
  o.kullanim['Win-2'] = olcum(B, 30, { dolu: { sifirlanma: Date.UTC(2027, 0, 15, 11, 30) } });
  assert.equal(sec({ hesap: 'Hesap 2' }, o).hata, 'Hesap 2 oturum sınırında; 14:30 (İstanbul) sonrasına kadar dolu. Başka hesap seç ya da "otomatik" kullan.');
  assert.match(sec({ hesap: 'Hesap 9' }, o).hata, /"Hesap 9" adlı hesap yok\. Hesaplar: Hesap 1, Hesap 2, Gemini\./);
  o.kullanim.Mac = olcum(A, 96); o.kullanim.Win = olcum(A, 96);
  assert.equal(sec({ hesap: 'Hesap 1' }, o).hesapAd, 'Hesap 1', 'kullanıcının seçimi');
});

test('yetenek: gerekeni olmayan makine elenir; hiçbiri karşılamıyorsa açık hata', () => {
  const o = ortam();
  o.kullanim['Mac-2'] = olcum(B, 50); o.kullanim['Win-2'] = olcum(B, 50); // Hesap 1 (%41) en boş
  o.isler = { Mac: 3 }; // Mac meşgul; Premiere yalnız Mac'te
  assert.deepEqual([sec({ gerekenler: ['premiere'] }, o).kime, sec({ gerekenler: ['premiere'] }, o).neden], ['Mac', 'en boş (%40 dolu) · Premiere var']);
  assert.equal(sec({ gerekenler: ['gpu'] }, o).kime, 'Win', 'GPU iki makinede de var, PC1 daha boş');
  assert.equal(sec({ hesap: 'Hesap 2', gerekenler: ['resolve'] }, o).hata, 'DaVinci Resolve olan çevrimiçi Hesap 2 makinesi yok');
  assert.equal(sec({ gerekenler: ['resolve'] }, o).hata, 'DaVinci Resolve olan çevrimiçi makine yok');
});

test('dosyanın yeri: proje klasörü ya da gelen dosya hangi makinedeyse o öne geçer', () => {
  const o = ortam({ klasorler: { Win: ['C:\\Users\\kullanici2\\Projeler\\kurgu-2026'], Mac: ['/Users/kullanici/kod/bridg3'] } });
  // Ek hesabın iki yuvası da açık; proje PC1'de (klasör Hesap 1'in yuvasında bilinse de makine aynı).
  assert.deepEqual([sec({ proje: 'kurgu-2026' }, o).kime, sec({ proje: 'kurgu-2026' }, o).neden], ['Win-2', 'en boş (%20 dolu) · dosya burada']);
  assert.equal(sec({ cwd: '/Users/kullanici/kod/bridg3' }, o).kime, 'Mac-2');
  assert.equal(sec({ dosyalar: ['Win-GM'] }, o).kime, 'Win-2', 'dosya Win-GM yuvasına gelmiş: PC1');
  // Hesap sırası dosyanın yerinin önünde: proje PC1'de ama yalnız Hesap 1 orada açık.
  o.cihazlar = o.cihazlar.filter(c => c.ad !== 'Win-2');
  assert.equal(sec({ proje: 'kurgu-2026' }, o).kime, 'Mac-2');
  // Yeni oturum: klasör yalnız onu bilen makinede açılır; Gemini oturum açamaz.
  assert.equal(sec({ cwd: 'C:\\Users\\kullanici2\\Projeler\\kurgu-2026', klasorZorunlu: true, yalnizClaude: true }, o).kime, 'Win');
  assert.match(sec({ hesap: 'Hesap 2', cwd: 'C:\\Users\\kullanici2\\Projeler\\kurgu-2026', klasorZorunlu: true }, o).hata, /Hesap 2 hesabının açık olduğu makinelerde bilinmiyor/);
});

test('sabit makine: yetenek ve dosya yok sayılır; hesap orada açık değilse hata', () => {
  const o = ortam({ klasorler: { Mac: ['/x/proje'] } });
  const s = sec({ hesap: 'Hesap 2', makine: 'PC1', sabit: true, proje: 'proje', gerekenler: ['premiere'] }, o);
  assert.deepEqual([s.kime, s.makine, s.sabit, s.neden], ['Win-2', 'PC1', true, 'seçilen hesap (%20 dolu) · makine sabit · Premiere var']);
  assert.equal(sec({ makine: 'PC1', sabit: true }, o).kime, 'Win-2', 'otomatik + sabit: o makinedeki en boş hesap');
  o.cihazlar = o.cihazlar.filter(c => c.ad !== 'Win-2');
  assert.equal(sec({ hesap: 'Hesap 2', makine: 'PC1', sabit: true }, o).hata, "Hesap 2 şu an PC1'de açık değil.");
  assert.equal(sec({ makine: 'Ofis', sabit: true }, o).hata, "Ofis'te çevrimiçi hesap yok.");
});

test('gönderen yuva kendine iş vermez; aynı hesabın öbür makinesi seçilebilir; eşitlikte kendi makinesi', () => {
  const o = ortam({ gonderen: 'Mac' });
  assert.equal(sec({ hesap: 'Hesap 1' }, o).kime, 'Win');
  o.cihazlar = o.cihazlar.filter(c => c.ad !== 'Win');
  assert.equal(sec({ hesap: 'Hesap 1' }, o).hata, 'Hesap 1 şu an başka makinede açık değil.');
  // Ek hesap iki makinede eşit: gönderen Mac'te olduğu için Mac-2.
  const p = ortam({ gonderen: 'Mac' });
  p.kullanim['Win-2'] = olcum(B, 20);
  assert.equal(sec({ hesap: 'Hesap 2' }, p).kime, 'Mac-2');
  assert.equal(sec({ hesap: 'Hesap 2' }, { ...p, gonderen: 'Win' }).kime, 'Win-2');
  assert.match(sec({}, { ...p, acil: true }).hata, /Acil durdurma/);
});

test('kime çözümü: eski yuva adı önce, sonra hesap adı, sonra otomatik', () => {
  const o = ortam();
  assert.deepEqual(kimeCoz('Mac-2', o), { tur: 'yuva', ad: 'Mac-2' });
  assert.equal(kimeCoz('hesap 2', o).hesap.id, B);
  assert.equal(kimeCoz('Gemini', o).hesap.id, 'gemini');
  assert.deepEqual(kimeCoz('Otomatik', o), { tur: 'otomatik' });
  assert.deepEqual(kimeCoz('Studio', o), { tur: 'bilinmiyor', ad: 'Studio' }, 'bilinmeyen ad hiçbir işçiye gitmez');
});

test('gerçek hesap adları (Claude Max / Claude Teams): "Hesap N" sıraya göre çözülür, bilinmeyen ad hata verir', async () => {
  const o = ortam();
  o.hesaplar = [{ id: A, ad: 'Claude Max', tur: 'claude', sira: 1 }, { id: B, ad: 'Claude Teams', tur: 'claude', sira: 2 }, { id: 'gemini', ad: 'Gemini', tur: 'gemini', sira: 9 }];
  assert.equal(kimeCoz('Hesap 2', o).hesap.id, B, 'sıra: ikinci Claude hesabı');
  assert.equal(kimeCoz('Claude Max', o).hesap.id, A);
  assert.equal(kimeCoz('Claude Teams', o).hesap.id, B);
  assert.equal(kimeCoz('Hesap 3', o).tur, 'bilinmiyor', 'yalnız bilinen Claude hesap sayısı kadar');
  const r = await gorevGonderAraci(istemci(o), { ...GOREV, kime: 'Claude Teams' });
  assert.equal(r.hesap, 'Claude Teams', 'sonuç gerçek hesap adını taşır');
  const h = bilinmeyenHata('Studio', o);
  assert.equal(h.hata, '"Studio" adlı hesap yok. Hesaplar: Claude Max, Claude Teams, Gemini.');
  assert.deepEqual(h.hataKod, { k: 'secim.hata.hesap_yok', d: { hesap: 'Studio', liste: [{ k: 'secim.hata.hesap_adi', d: { ad: 'Claude Max' } }, { k: 'secim.hata.hesap_adi', d: { ad: 'Claude Teams' } }, { k: 'secim.hata.hesap_adi', d: { ad: 'Gemini' } }] } });
});

test('isciSec eski imzasıyla aynı algoritmayı kullanır (rutin ve kopru şablonu)', () => {
  const o = ortam();
  assert.deepEqual(kodsuz(isciSec('Mac', { cihazlar: o.cihazlar, hesaplar: o.hesaplar }, { simdi: SIMDI, kullanim: o.kullanim })), { ad: 'Mac-2', neden: 'en boş (%20 dolu)' });
});

// --- MCP gorev_gonder: sahte istemci (sunucuya gitmez) ---
function istemci(o = ortam()) {
  return {
    cihaz: 'Mac', gonderilen: [], dosya: [],
    async durum(since, s) { this.secim = s; return { simdi: o.simdi, cihazlar: o.cihazlar, hesaplar: o.hesaplar, isler: o.isler, klasorler: o.klasorler }; },
    async kullanim() { return { simdi: o.simdi, kullanim: o.kullanim }; },
    async gorevGonder(g) { this.gonderilen.push(g); return { id: 'g1' }; },
    async gorevEkHazir() { return { ok: true }; },
    async dosyaGonder(kime, yol) { this.dosya.push([kime, yol]); return [{ ad: yol }]; },
  };
}
const GOREV = { baslik: 'Kurgu', metin: 'Bölümü kes' };

test('MCP: kime hesap adıyla; sonuç yuvaya çözülür, seçim imzasız alanlarla gider', async () => {
  const k = istemci();
  const r = await gorevGonderAraci(k, { ...GOREV, kime: 'Hesap 2', dosyalar: ['/Users/kullanici/a.mp4'] });
  assert.deepEqual({ kime: r.kime, hesap: r.hesap, makine: r.makine, neden: r.secim_nedeni, ekler: r.ekler }, { kime: 'Mac-2', hesap: 'Hesap 2', makine: 'Mac', neden: 'seçilen hesap (%20 dolu)', ekler: ['/Users/kullanici/a.mp4'] });
  assert.equal(k.gonderilen[0].kime, 'Mac-2');
  assert.deepEqual(kodsuz(k.gonderilen[0].secim), { kime: 'Mac-2', ad: 'Mac-2', hesap: B, hesapAd: 'Hesap 2', makine: 'Mac', sabit: false, neden: 'seçilen hesap (%20 dolu)' });
  assert.deepEqual(k.dosya, [['Mac-2', '/Users/kullanici/a.mp4']]);
  assert.deepEqual(k.secim, { secim: true }, 'klasör adları da istenir');
  // "Gemini" ve makine sabitleme.
  assert.equal((await gorevGonderAraci(istemci(), { ...GOREV, kime: 'Gemini' })).kime, 'Mac-GM');
  assert.equal((await gorevGonderAraci(istemci(), { ...GOREV, kime: 'Gemini', makine: 'PC1' })).kime, 'Win-GM');
  // otomatik: Mac (gönderen) Hesap 1; en boş Ek hesap.
  assert.equal((await gorevGonderAraci(istemci(), { ...GOREV, kime: 'otomatik' })).kime, 'Mac-2');
  await assert.rejects(gorevGonderAraci(istemci(), { ...GOREV, kime: 'Hesap 2', makine: 'Ofis' }), /Hesap 2 şu an Ofis'te açık değil/);
});

test('MCP: eski yuva adıyla çağrı aynen çalışır (makine sabit); dolu yuva ve eksik gereken hata verir', async () => {
  const k = istemci();
  const r = await gorevGonderAraci(k, { ...GOREV, kime: 'Win-2' });
  assert.equal(r.kime, 'Win-2');
  assert.equal(r.secim_nedeni, undefined);
  assert.deepEqual(k.gonderilen[0].secim, { kime: 'Win-2', hesap: B, makine: 'PC1', sabit: true, neden: null });
  const o = ortam();
  o.kullanim['Win-2'] = olcum(B, 30, { dolu: { sifirlanma: SIMDI + 3600e3 } });
  await assert.rejects(gorevGonderAraci(istemci(o), { ...GOREV, kime: 'Mac-2' }), /Mac-2 hesabı oturum sınırında/);
  await assert.rejects(gorevGonderAraci(istemci(), { ...GOREV, kime: 'Win', gerekenler: ['premiere'] }), /Win gerekenleri karşılamıyor \(eksik: Premiere\)/);
  // Bilinmeyen ad sunucuya gitmez (eskiden 'bekliyor'da sonsuza dek kalıyordu): hata, hesap adları listelenir.
  const b = istemci();
  await assert.rejects(gorevGonderAraci(b, { ...GOREV, kime: 'Studio' }), /"Studio" adlı hesap yok. Hesaplar: Hesap 1, Hesap 2, Gemini/);
  assert.equal(b.gonderilen.length, 0);
});

test('MCP cihazlar: hesaplar ve yuvaların makine/hesap alanları; eski alanlar durur', async () => {
  const r = await cihazlarAraci(istemci());
  assert.deepEqual(r.hesaplar.map(h => [h.ad, h.acik_makineler.join('+'), h.doluluk]), [['Hesap 1', 'Mac+PC1', 40], ['Hesap 2', 'Mac+PC1', 20], ['Gemini', 'Mac+PC1', 'bilinmiyor']]);
  const mac2 = r.cihazlar.find(c => c.ad === 'Mac-2');
  assert.deepEqual([mac2.makine, mac2.hesap, mac2.cevrimici, mac2.doluluk], ['Mac', 'Hesap 2', true, 20]);
});

// --- Kota ölçümü (18 Eki: Ek hesap %1–4 görünürken oturum sınırındaydı) ---
const { doluluk, hesapKullanimi, doluHatasi, OLCUM_ESKI_MS } = require('./isci-sec');

test('oturum sınırı ("session limit · resets") hesabı dolu yapar, bütün yuvalarına yayılır ve ölçümden önce gelir', () => {
  const o = ortam();
  // Mac-2'deki görev reddedildi: yalnız o yuvanın ölçümünde dolu var; düşük taze yüzde de var (%1).
  o.kullanim['Mac-2'] = olcum(B, 1, { dolu: { sifirlanma: SIMDI + 4 * 3600e3, zaman: SIMDI - 1000 } });
  o.kullanim['Win-2'] = olcum(B, 4);
  assert.equal(doluluk(hesapKullanimi(o.kullanim, 'Win-2'), SIMDI), 100, 'öbür yuva da dolu');
  assert.match(doluHatasi('Win-2', { simdi: SIMDI, kullanim: o.kullanim }), /Win-2 hesabı oturum sınırında/);
  assert.equal(sec({}, o).hesapAd, 'Hesap 1', 'dolu hesaba iş verilmez');
  assert.match(sec({ hesap: 'Hesap 2' }, o).hata, /Hesap 2 oturum sınırında/);
  assert.equal(hesapOzeti(o).find(h => h.id === B).doluluk, 100);
});

test('sıfırlanma geçince dolu kalkar; yeni pencerenin ölçümü yoksa hesap "bilinmiyor" olur', () => {
  const o = ortam();
  o.kullanim['Mac-2'] = olcum(B, 100, { dolu: { sifirlanma: SIMDI - 1000, zaman: SIMDI - 4 * 3600e3 } });
  o.kullanim['Mac-2'].bes.sifirlanma = SIMDI - 1000; // dolu olduğu pencere de bitti
  delete o.kullanim['Win-2'];
  assert.equal(doluluk(hesapKullanimi(o.kullanim, 'Mac-2'), SIMDI), null, 'eski pencerenin %100\'ü de 0 da değil: bilinmiyor');
  assert.equal(doluHatasi('Mac-2', { simdi: SIMDI, kullanim: o.kullanim }), null);
  o.kullanim.Mac = olcum(A, 95); o.kullanim.Win = olcum(A, 95);
  assert.deepEqual([sec({}, o).hesapAd, sec({}, o).neden], ['Hesap 2', 'kullanımı bilinmiyor, sınırda değil']);
});

test('bayat, zamansız ya da gelecekten ölçüm "bilinmiyor" sayılır, düşük yüzde gibi davranılmaz', () => {
  const o = ortam();
  const eski = SIMDI - OLCUM_ESKI_MS - 60000;
  // Ek hesap: bir yuvada bayat %3, öbüründe zaman damgasız %5; Hesap 1 taze %40.
  o.kullanim['Mac-2'] = olcum(B, 3, { zaman: eski });
  o.kullanim['Win-2'] = { hesap: B, bes: { yuzde: 5, sifirlanma: SIMDI + 3600e3 } };
  assert.equal(doluluk(hesapKullanimi(o.kullanim, 'Mac-2'), SIMDI), null);
  assert.equal(doluluk(o.kullanim['Win-2'], SIMDI), null, 'zamansız ölçüm');
  assert.equal(doluluk({ zaman: SIMDI + 3600e3, bes: { yuzde: 2, sifirlanma: SIMDI + 7200e3 } }, SIMDI), null, 'gelecekten ölçüm');
  assert.equal(sec({}, o).hesapAd, 'Hesap 1', 'ölçümü bilinen boş hesap bilinmeyenin önünde');
  // Zamansız pencere, aynı hesabın öbür yuvasının taze zamanını devralmaz.
  o.kullanim['Mac-2'] = { hesap: B, zaman: SIMDI - 60000, yedi: { yuzde: 10, sifirlanma: SIMDI + 86400e3, zaman: SIMDI - 60000 } };
  const b = hesapKullanimi(o.kullanim, 'Win-2');
  assert.equal(b.bes, null);
  assert.equal(doluluk(b, SIMDI), null);
});

test('aynı hesabın iki yuvasında her pencerenin en yeni ölçümü kazanır', () => {
  const o = ortam();
  o.kullanim['Mac-2'] = olcum(B, 2, { zaman: SIMDI - 20 * 60000 }); // eşik içinde ama daha eski: %2
  o.kullanim['Win-2'] = olcum(B, 88, { zaman: SIMDI - 30000 }); // yeni: %88
  assert.equal(hesapKullanimi(o.kullanim, 'Mac-2').bes.yuzde, 88);
  assert.equal(doluluk(hesapKullanimi(o.kullanim, 'Mac-2'), SIMDI), 88);
  // Tersi: Mac-2'nin 5 saatliği daha yeniyse o kazanır.
  o.kullanim['Mac-2'].bes = { yuzde: 97, sifirlanma: SIMDI + 3600e3, zaman: SIMDI - 1000 };
  assert.equal(doluluk(hesapKullanimi(o.kullanim, 'Win-2'), SIMDI), 97);
  o.kullanim.Mac = olcum(A, 40); o.kullanim.Win = olcum(A, 40);
  assert.equal(sec({}, o).hesapAd, 'Hesap 1');
});

test('gerekçe kodu (nedenler): sözlükteki Türkçesi neden metniyle birebir; İngilizcesi çevrilmiş', () => {
  const { cevirici, gerekceMetni } = require('../ortak/dil/dil.js');
  const tr = cevirici('tr'), en = cevirici('en');
  const l = [];
  const ekle = s => { assert.ok(!s.hata, s.hata); l.push(s); };
  const o = ortam();
  ekle(sec({}, o));
  o.isler = { Mac: 2 }; ekle(sec({}, o)); o.isler = {};
  o.cihazlar[1].bosta = 5; ekle(sec({}, o)); o.cihazlar[1].bosta = 900;
  ekle(sec({ hesap: 'Hesap 1' }, o));
  ekle(sec({ gerekenler: ['premiere'] }, o));
  ekle(sec({ hesap: 'Hesap 2', makine: 'PC1', sabit: true, gerekenler: ['premiere'] }, o));
  ekle(sec({ proje: 'kurgu-2026' }, ortam({ klasorler: { Win: ['C:/Users/kullanici2/Projeler/kurgu-2026'] } })));
  const p = ortam(); p.kullanim = { Mac: olcum(A, 95), Win: olcum(A, 95) }; ekle(sec({}, p));
  const r = ortam(); r.kullanim['Mac-2'] = olcum(B, 95); r.kullanim['Win-2'] = olcum(B, 95);
  r.kullanim.Mac = olcum(A, 50, { dolu: { sifirlanma: SIMDI + 7200e3 } }); ekle(sec({}, r));
  const kodlar = new Set();
  for (const s of l) {
    assert.equal(gerekceMetni(s, { ceviri: tr }), s.neden);
    const ing = gerekceMetni(s, { ceviri: en });
    assert.notEqual(ing, s.neden);
    assert.doesNotMatch(ing, /[çğıöşü]/i, ing);
    for (const n of s.nedenler) kodlar.add(n.k);
  }
  assert.deepEqual([...kodlar].sort(), ['secim.neden.az_is', 'secim.neden.bilinmiyor', 'secim.neden.bosta', 'secim.neden.claude_dolu', 'secim.neden.dosya',
    'secim.neden.en_bos', 'secim.neden.gerekenler', 'secim.neden.sabit', 'secim.neden.secilen_dolu']);
});

test('seçim hatasının kodu (hataKod): sözlükteki Türkçesi hata metniyle birebir; İngilizcesi çevrilmiş', () => {
  const { cevirici, kodluCevir } = require('../ortak/dil/dil.js');
  const tr = { ceviri: cevirici('tr'), dil: 'tr' }, en = { ceviri: cevirici('en'), dil: 'en', ad: a => String(a).replace(/^Hesap /, 'Account ') };
  const l = [];
  const o = ortam();
  l.push(sec({}, { ...o, acil: true }));
  l.push(sec({ hesap: 'Studio' }, o));
  l.push(sec({ hesap: 'Studio' }, { ...o, hesaplar: [], cihazlar: [] }));
  l.push(sec({ hesap: 'Hesap 2', gerekenler: ['resolve'] }, o));
  l.push(sec({ gerekenler: ['resolve'] }, o));
  l.push(sec({ gerekenler: ['resolve'] }, { ...o, cihazlar: [...o.cihazlar, { ad: 'Eski', son: SIMDI, makine: 'Eski', hesap: A }] }));
  l.push(sec({ hesap: 'Hesap 2', cwd: '/yok', klasorZorunlu: true }, o));
  l.push(sec({ cwd: '/yok', klasorZorunlu: true }, o));
  l.push(sec({ makine: 'Ofis', sabit: true }, o));
  l.push(sec({ hesap: 'Hesap 1' }, { ...o, gonderen: 'Mac', cihazlar: o.cihazlar.filter(c => c.ad !== 'Win') }));
  l.push(sec({ hesap: 'Hesap 1' }, { ...o, cihazlar: o.cihazlar.filter(c => !['Mac', 'Win'].includes(c.ad)) }));
  const p = ortam({ cihazlar: ortam().cihazlar.filter(c => c.ad !== 'Win-2') });
  l.push(sec({ hesap: 'Hesap 2', makine: 'PC1', sabit: true }, p));
  const s = ortam();
  s.kullanim['Win-2'] = olcum(B, 30, { dolu: { sifirlanma: Date.UTC(2027, 0, 15, 11, 30) } });
  l.push(sec({ hesap: 'Hesap 2' }, s));
  // Hepsi dolu: Gemini de dolu, yedek yok, Claude işçisi hiç yok.
  const d = ortam();
  d.kullanim = { Mac: olcum(A, 92), Win: olcum(A, 92), 'Mac-2': olcum(B, 95), 'Win-2': olcum(B, 95), 'Mac-GM': { zaman: SIMDI - 60000, bes: { yuzde: 10, sifirlanma: SIMDI + 3600e3 }, yedi: { yuzde: 93, sifirlanma: SIMDI + 86400e3 } } };
  l.push(sec({}, d));
  l.push(sec({ yalnizClaude: true }, d));
  l.push(sec({}, { ...d, kullanim: { ...o.kullanim, 'Mac-GM': d.kullanim['Mac-GM'] }, cihazlar: d.cihazlar.filter(c => c.hesap === 'gemini') }));
  l.push(sec({}, { ...o, cihazlar: [] }));
  const kodlar = new Set();
  for (const x of l) {
    assert.ok(x.hata && x.hataKod, JSON.stringify(x));
    assert.equal(kodluCevir(x.hataKod, tr), x.hata);
    const ing = kodluCevir(x.hataKod, en);
    assert.ok(ing && ing !== x.hata, x.hata);
    assert.doesNotMatch(ing, /[çğıöşüİ]|Hesap|'te|'da/, ing);
    for (const k of JSON.stringify(x.hataKod).match(/secim\.hata\.[a-z_]+/g)) kodlar.add(k);
  }
  assert.equal(kodluCevir(l[11].hataKod, en), 'Account 2 isn’t open on PC1 right now.');
  assert.equal(kodluCevir(l[13].hataKod, en), 'Claude accounts are full (Account 1 92%, Account 2 95%); also full: Gemini (Gemini 93%).');
  // Sözlükteki secim.hata anahtarlarının hepsi (iç içe olanlar dahil) bu durumlarda kullanılıyor.
  assert.equal(kodlar.size, 18, [...kodlar].join(' '));
  assert.deepEqual(isciSec('Mac', { cihazlar: [], hesaplar: o.hesaplar }, { simdi: SIMDI, kullanim: {} }), null, 'eski arayüz değişmedi');
});

test('Codex (Mac-CX / Win-CX): kotası bilinmiyor; otomatikte yalnız Claude hesapları doluyken (Gemini\'den sonra), açıkça seçilince her zaman', () => {
  const o = ortam({ gizli: [] }); // Codex varsayılan olarak gizli; bu test gizliyi açar (gizli davranışı: aşağıdaki test)
  o.cihazlar.push({ ad: 'Mac-CX', son: SIMDI, makine: 'Mac', yetenek: MAC, bosta: 900 }, { ad: 'Win-CX', son: SIMDI, makine: 'PC1', yetenek: PC1, bosta: 900 });
  // Sunucu Codex'i bilmese de (göç yapılmamış) yuva adından Codex hesabı çıkar.
  const l = hesapListesi(o);
  assert.deepEqual(l.filter(h => h.tur === 'codex').map(h => [h.id, h.ad, h.sira, h.yuvalar]), [['codex', 'Codex', 10, ['Mac-CX', 'Win-CX']]]);
  assert.equal(hesapOzeti(o).find(h => h.id === 'codex').doluluk, null, 'kota bilinmiyor');
  assert.equal(sec({}, o).hesapAd, 'Hesap 2', 'Claude boşken Codex seçilmez');
  assert.deepEqual([sec({ hesap: 'Codex' }, o).kime, sec({ hesap: 'codex', makine: 'PC1', sabit: true }, o).kime], ['Mac-CX', 'Win-CX']);
  assert.equal(kimeCoz('Codex', o).hesap.id, 'codex');
  for (const ad of ['Mac', 'Win', 'Mac-2', 'Win-2']) o.kullanim[ad] = olcum(ad.endsWith('-2') ? B : A, 95);
  assert.equal(sec({}, o).hesapAd, 'Gemini', 'Claude doluyken önce Gemini');
  o.cihazlar = o.cihazlar.filter(c => c.hesap !== 'gemini');
  const s = sec({}, o);
  assert.equal(s.hesapAd, 'Codex');
  assert.match(s.neden, /^Claude hesapları dolu/);
  assert.ok(sec({ yalnizClaude: true }, o).hata, 'Codex oturum açamaz: yalnız Claude isteniyorsa seçilmez');
});

test('Gemini CLI (-GM) yuvası gemini hesabıdır; ayrı bir Claude/GPT yuvası yok; ekip imzası doğrulanır', () => {
  const { hesapListesi, yuvaHesabi } = require('./isci-sec');
  const { gorevImzala, gorevEkiptenMi } = require('./ekip');
  const l = hesapListesi({ cihazlar: [{ ad: 'Mac-GM', son: 1 }] });
  assert.deepEqual(l.map(h => [h.id, h.ad, h.yuvalar.join('+')]), [['gemini', 'Gemini', 'Mac-GM']]);
  assert.equal(yuvaHesabi('Mac-GM'), 'gemini');
  assert.notEqual(yuvaHesabi('Mac-GC'), 'gemini');
  const ayar = { ekip: 'a'.repeat(64) };
  const g = { kimden: 'Mac', kime: 'Mac-GM', baslik: 'Test', metin: 'M', kullanici: 'sema', hesap: 'gemini' };
  const imza = gorevImzala(ayar, g);
  assert.equal(gorevEkiptenMi(ayar, { ...g, hesap: null, ekip_imza: imza }), true);
});

test('Istemci.kullanici: bildirim metodları kullanici verilmediğinde hata fırlatmaz', async () => {
  const { Istemci } = require('./istemci');
  const ist = new Istemci({ sunucu: 'https://ornek.test', anahtar: 'k', cihaz: 'Mac' });
  ist.yerel = 'sema';
  const cagrilar = [];
  ist.json = async (m, yol, govde) => { cagrilar.push([m, yol, govde]); return { ok: true }; };
  await ist.bildirimler({ okunmamis: true });
  await ist.bildirimOku({ id: '1' });
  await ist.bildirimOnay({ id: '2', onay: true });
  assert.equal(cagrilar[0][1], '/bildirimler?cihaz=Mac&kullanici=sema&okunmamis=1');
  assert.deepEqual(cagrilar[1][2], { id: '1', kullanici: 'sema' });
  assert.deepEqual(cagrilar[2][2], { id: '2', onay: true, kullanici: 'sema' });
});

test('gizli işçi (varsayılan Mac-CX): Claude hesapları doluyken otomatik seçim Codex\'i seçmez; açık hesap seçiminde de seçilmez; ayar [] ile geri gelir', () => {
  const o = ortam();
  o.cihazlar = o.cihazlar.filter(c => c.hesap !== 'gemini');
  o.cihazlar.push({ ad: 'Mac-CX', son: SIMDI, makine: 'Mac', yetenek: MAC, bosta: 900 });
  for (const ad of ['Mac', 'Win', 'Mac-2', 'Win-2']) o.kullanim[ad] = olcum(ad.endsWith('-2') ? B : A, 95);
  const s = sec({ hesap: 'otomatik' }, o);
  assert.ok(s.hata, 'tek yedek gizli: otomatik seçim işçi bulamaz');
  assert.ok(sec({ hesap: 'Codex' }, o).hata, 'hesap adıyla da gizli yuva seçilmez');
  o.cihazlar.push({ ad: 'Win-CX', son: SIMDI, makine: 'PC1', yetenek: PC1, bosta: 900 });
  assert.equal(sec({ hesap: 'Codex' }, o).kime, 'Win-CX', 'hesabın gizli olmayan yuvası gider');
  assert.equal(sec({ hesap: 'otomatik' }, { ...o, gizli: [] }).kime, 'Mac-CX', 'ayar [] ile geri gelir');
});

test('gizli yuva (varsayılan Mac-OC2): OpenCode hesabı açıkça seçilince Mac-OC gider, Mac-OC2 asla; kime tam yuva adıyla açık hata', () => {
  const { gizliYuvaHata } = require('./isci-sec');
  const o = ortam();
  o.cihazlar.push({ ad: 'Mac-OC2', son: SIMDI, makine: 'Mac', yetenek: MAC, bosta: 900 });
  assert.ok(sec({ hesap: 'OpenCode' }, o).hata, 'yalnız gizli Mac-OC2 açık: OpenCode seçimi hata verir');
  o.cihazlar.push({ ad: 'Mac-OC', son: SIMDI, makine: 'Mac', yetenek: MAC, bosta: 0 });
  for (let i = 0; i < 5; i++) assert.equal(sec({ hesap: 'OpenCode' }, o).kime, 'Mac-OC', 'Mac-OC2 daha boş olsa da seçilmez');
  assert.deepEqual(kimeCoz('Mac-OC2', o), { tur: 'yuva', ad: 'Mac-OC2' });
  const h = gizliYuvaHata('Mac-OC2', o);
  assert.match(h.hata, /Mac-OC2 gizli bir işçi/);
  assert.deepEqual(h.hataKod, { k: 'secim.hata.gizli', d: { ad: 'Mac-OC2' } });
  assert.equal(gizliYuvaHata('Mac-OC', o), null);
  assert.equal(gizliYuvaHata('Mac-OC2', { ...o, gizli: [] }), null, 'ayar [] ile gizli değil');
  assert.equal(sec({ hesap: 'OpenCode' }, { ...o, gizli: [] }).hata, undefined);
});
