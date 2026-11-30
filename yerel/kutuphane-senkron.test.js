require('../ortak/test-kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (ortak/test-kip-bizim.js)
// Kütüphane dosya senkronu denemeleri: node --test yerel/kutuphane-senkron.test.js
// Gerçek eşleme dosyasına ve sunucuya dokunulmaz: geçici dizin ve sahte istemci kullanılır.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const senkron = require('./kutuphane-senkron');

// ~1000 karakterlik paragraflar, her 10 paragrafta bir başlık.
function buyukMetin(paragraf, harf = 'a') {
  let s = '# Başlık\n\n';
  for (let i = 0; i < paragraf; i++) {
    if (i % 10 === 0) s += `## Bölüm ${i / 10}\n\n`;
    s += `${harf.repeat(998)}\n\n`;
  }
  return s;
}

function sahteIstemci(ilk = []) {
  const kayitlar = new Map(ilk.map(k => [k.id, { ...k }]));
  const cagrilar = [];
  return {
    kayitlar, cagrilar, bozuk: false, kalan: Infinity,
    async kutuphane() {
      if (this.bozuk) throw new Error('fetch failed');
      return [...kayitlar.values()].map(({ id, kategori, ad, icerik }) => ({ id, kategori, ad, boyut: icerik.length }));
    },
    async kutuphaneKaydi(id) {
      if (this.bozuk) throw new Error('fetch failed');
      const k = kayitlar.get(id);
      if (!k) throw new Error('404 kayıt yok');
      return { ...k };
    },
    async kutuphaneYaz(k) {
      if (this.bozuk || this.kalan-- <= 0) throw new Error('fetch failed');
      if ([...kayitlar.values()].some(x => x.id !== k.id && x.kategori === k.kategori && x.ad === k.ad)) throw new Error('409 bu kategoride aynı adlı kayıt var');
      cagrilar.push(['yaz', k.id, k.ad]);
      kayitlar.set(k.id, { id: k.id, kategori: k.kategori, ad: k.ad, icerik: k.icerik });
      return { id: k.id };
    },
    async kutuphaneSil(id) {
      if (this.bozuk) throw new Error('fetch failed');
      cagrilar.push(['sil', id]);
      kayitlar.delete(id);
      return { ok: true };
    },
  };
}

// Geçici köprü dizini (kaynak dosya, eşleme) ve ayrı bir sahte ev dizini (tam tarama için).
function ortam({ metin = 'Merhaba\n', ad = 'Notlar', kategori = 'Proje', sunucuda = true } = {}) {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-kutup-'));
  const kaynak = path.join(dizin, 'kaynak', 'NOTLAR.md');
  const ev = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-ev-'));
  fs.mkdirSync(path.dirname(kaynak));
  fs.writeFileSync(kaynak, metin);
  const parcalar = senkron.metniBol(metin), adlar = senkron.parcaAdlari(ad, parcalar.length);
  const ilk = parcalar.map((icerik, i) => ({ id: `${'a'.repeat(15)}${i}`, kategori, ad: adlar[i], icerik }));
  fs.writeFileSync(path.join(dizin, senkron.ESLEME), JSON.stringify([{ yol: kaynak, kategori, ad, parcalar: ilk.map(k => k.id) }]));
  const istemci = sahteIstemci(sunucuda ? ilk : []);
  const gunlukler = [];
  const s = { dizin, istemci, ev, aralik: 0, gunluk: (...p) => gunlukler.push(p.join(' ')) };
  return {
    dizin, kaynak, ev, istemci, gunlukler, s,
    // Sahte ev dizinine dosya koyar.
    koy: (f, m) => { const t = path.join(ev, ...f.split('/')); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, m); return t; },
    durum: () => JSON.parse(fs.readFileSync(path.join(dizin, senkron.DURUM), 'utf8')),
    esleme: () => JSON.parse(fs.readFileSync(path.join(dizin, senkron.ESLEME), 'utf8')),
    tur: (ek = {}) => senkron.tur({ ...s, ...ek }),
    // mtime değişsin diye ileri alınır (aynı milisaniyede yazılan dosyada eşit kalabilir).
    yaz: m => { fs.writeFileSync(kaynak, m); const t = new Date(Date.now() + 5000); fs.utimesSync(kaynak, t, t); },
  };
}

test('bölme: küçük metin tek parça, ada ek konmaz', () => {
  assert.deepEqual(senkron.metniBol('# A\n\nmetin\n'), ['# A\n\nmetin\n']);
  assert.deepEqual(senkron.parcaAdlari('Notlar', 1), ['Notlar']);
});

test('bölme: büyük metin 45.000 sınırında, blok sınırlarından bölünür ve birleşince aynı metin', () => {
  const m = buyukMetin(120);
  const p = senkron.metniBol(m);
  assert.equal(p.length, 3);
  assert.equal(p.join(''), m);
  for (const x of p) assert.ok(x.length <= senkron.PARCA_SINIRI, `parça ${x.length}`);
  for (const x of p.slice(1)) assert.match(x, /^(## |a)/); // bir başlık ya da paragraf başından başlar
  assert.ok(p.slice(0, -1).every(x => x.endsWith('\n\n')));
});

test('bölme: boş satırsız dev blok sunucu sınırını aşmaz', () => {
  const p = senkron.metniBol('x'.repeat(120000));
  assert.ok(p.every(x => x.length <= 50000));
  assert.equal(p.join(''), 'x'.repeat(120000));
});

test('adlar: "(i/n)" eki, uzun adda temel ad kısaltılır ve bütün parçalarda aynı kalır', () => {
  assert.deepEqual(senkron.parcaAdlari('Gece Kanalı esaslar', 4), [1, 2, 3, 4].map(i => `Gece Kanalı esaslar (${i}/4)`));
  const uzun = 'Ç'.repeat(100);
  const a = senkron.parcaAdlari(uzun, 12);
  assert.ok(a.every(x => x.length <= senkron.AZAMI_AD));
  assert.equal(new Set(a.map(x => x.replace(/ \(\d+\/12\)$/, ''))).size, 1);
  assert.match(a[11], /… \(12\/12\)$/);
  assert.ok(senkron.parcaAdlari(uzun, 1)[0].length <= senkron.AZAMI_AD);
});

test('ilk tur: sunucudaki kayıt dosyayla aynıysa yazılmaz, taban (mtime, sha256) kaydedilir', async () => {
  const t = ortam();
  const r = await t.tur();
  assert.equal(r.degisiklik, 0);
  assert.deepEqual(t.istemci.cagrilar, []);
  assert.match(t.esleme()[0].sha256, /^[0-9a-f]{64}$/);
  assert.equal(typeof t.esleme()[0].mtime, 'number');
  const r2 = await t.tur();
  assert.deepEqual(r2.satirlar, []);
});

test('içerik değişimi: aynı kimlikle yeniden yazılır', async () => {
  const t = ortam();
  await t.tur();
  t.yaz('Yeni içerik\n');
  const r = await t.tur();
  assert.equal(r.degisiklik, 1);
  assert.deepEqual(t.istemci.cagrilar, [['yaz', 'aaaaaaaaaaaaaaa0', 'Notlar']]);
  assert.equal(t.istemci.kayitlar.get('aaaaaaaaaaaaaaa0').icerik, 'Yeni içerik\n');
  assert.deepEqual(t.esleme()[0].parcalar, ['aaaaaaaaaaaaaaa0']);
});

test('parça sayısı artar: ilk kimlik korunur, yeni parçalar eklenir, adlar "(i/n)" olur', async () => {
  const t = ortam();
  await t.tur();
  t.yaz(buyukMetin(120));
  await t.tur();
  const e = t.esleme()[0];
  assert.equal(e.parcalar.length, 3);
  assert.equal(e.parcalar[0], 'aaaaaaaaaaaaaaa0');
  assert.deepEqual(t.istemci.cagrilar.map(c => c[2]), ['Notlar (1/3)', 'Notlar (2/3)', 'Notlar (3/3)']);
  assert.equal(e.parcalar.map(id => t.istemci.kayitlar.get(id).icerik).join(''), buyukMetin(120));
  // Aynı içerikle yeniden tur: hiçbir şey yazılmaz.
  t.istemci.cagrilar.length = 0;
  await t.tur();
  assert.deepEqual(t.istemci.cagrilar, []);
});

test('parça sayısı azalır: fazlalar silinir, tek parçada ek kalkar', async () => {
  const t = ortam({ metin: buyukMetin(120), ad: 'Esaslar' });
  await t.tur();
  const once = t.esleme()[0].parcalar;
  assert.equal(once.length, 3);
  t.yaz(buyukMetin(60, 'b'));
  await t.tur();
  assert.deepEqual(t.esleme()[0].parcalar, once.slice(0, 2));
  assert.deepEqual(t.istemci.cagrilar, [['yaz', once[0], 'Esaslar (1/2)'], ['yaz', once[1], 'Esaslar (2/2)'], ['sil', once[2]]]);
  t.istemci.cagrilar.length = 0;
  t.yaz('kısa\n');
  await t.tur();
  assert.deepEqual(t.istemci.cagrilar, [['yaz', once[0], 'Esaslar'], ['sil', once[1]]]);
  assert.deepEqual([...t.istemci.kayitlar.keys()], [once[0]]);
});

test('kayıp dosya: kayıt silinmez, bir kez günlüğe yazılır, dosya gelince işaret kalkar', async () => {
  const t = ortam();
  await t.tur();
  const metin = fs.readFileSync(t.kaynak, 'utf8');
  fs.rmSync(t.kaynak);
  await t.tur();
  await t.tur();
  assert.equal(t.esleme()[0].kayip, true);
  assert.equal(t.gunlukler.filter(g => g.includes('kaynağı yok')).length, 1);
  assert.deepEqual(t.istemci.cagrilar, []);
  assert.equal(t.istemci.kayitlar.size, 1);
  fs.writeFileSync(t.kaynak, metin);
  const r = await t.tur();
  assert.equal(t.esleme()[0].kayip, undefined);
  assert.deepEqual(r.satirlar.map(x => x.tur), ['geri']);
  assert.deepEqual(t.istemci.cagrilar, []); // içerik aynı: yazılmaz
});

test('kategori ve ad: özel kökler, ev klasörünün adı, göreli yol, skill biçimi', () => {
  const ev = path.join(os.tmpdir(), 'sahte-ev');
  const k = f => { const r = senkron.kategoriVeAd(path.join(ev, ...f.split('/')), ev, d => ['ornek', 'morning', 'hyperframes'].includes(path.basename(d))); return `${r.kategori} | ${r.ad}`; };
  const kod = ev.replace(/[^A-Za-z0-9]/g, '-');
  assert.equal(k(`.claude/projects/${kod}-cihaz-koprusu/memory/MEMORY.md`), 'Hafıza | cihaz-koprusu/MEMORY');
  assert.equal(k(`.claude/projects/${kod}/memory/alt/not.md`), 'Hafıza | ev/alt/not');
  assert.equal(k(`.claude-ikinci/projects/${kod}/memory/orkestra.md`), 'Hafıza (ikinci hesap) | ev/orkestra');
  assert.equal(k('.claude/plans/kutuphane-plani.md'), 'Planlar | kutuphane-plani');
  assert.equal(k('.claude/skills/ornek/SKILL.md'), "Skill'ler | ornek");
  assert.equal(k('.claude/skills/ornek/references/tasarim.md'), "Skill'ler | ornek · tasarim");
  assert.equal(k('.claude/skills/ornek/agents/grader.md'), "Skill'ler | ornek · agents · grader");
  assert.equal(k('.claude-ikinci/skills/synced/abc/morning/SKILL.md'), "Skill'ler (ikinci hesap) | morning");
  assert.equal(k('.agents/skills/hyperframes/rules/zaman.md'), "Skill'ler (diğer araçlar) | agents/hyperframes · rules · zaman");
  assert.equal(k('.codex/skills/hyperframes/SKILL.md'), "Skill'ler (diğer araçlar) | codex/hyperframes");
  assert.equal(k('.cursor/projects/p/mcps/x.md'), "Skill'ler (diğer araçlar) | cursor/projects/p/mcps/x");
  assert.equal(k('.gemini/brain/1/plan.md'), 'Gemini | brain/1/plan');
  assert.equal(k('Desktop/Kul-ve-Yemin/HIKAYE.md'), 'Masaüstü | Kul-ve-Yemin/HIKAYE');
  assert.equal(k('Documents/a/b.MD'), 'Belgeler | a/b');
  assert.equal(k('Uygulamalar/vize-rehberi/CLAUDE.md'), 'Uygulamalar | vize-rehberi/CLAUDE');
  assert.equal(k('CLAUDE.md'), 'Ev dizini | CLAUDE');
  assert.equal(k('.claude/agents/runner.md'), '.claude | agents/runner');
});

test('ad: en çok 80 karakter (dosya adı korunur), çakışmada yoldan türeyen kısa ek', () => {
  const uzun = `${'klasor/'.repeat(15)}SON-DOSYA`;
  const a = senkron.adBenzersiz(uzun, '/x/a.md', () => false);
  assert.ok(a.length <= senkron.AZAMI_AD, a);
  assert.ok(a.endsWith('/SON-DOSYA') && a.includes('…'), a);
  assert.ok(senkron.adBenzersiz(uzun, '/x/a.md', () => false, senkron.AZAMI_AD - 8).length <= 72);
  const dolu = new Set(['NOTLAR']);
  const b = senkron.adBenzersiz('NOTLAR', '/x/b/NOTLAR.md', x => dolu.has(x));
  assert.match(b, /^NOTLAR ~[0-9a-f]{4}$/);
  assert.equal(senkron.adBenzersiz('NOTLAR', '/x/b/NOTLAR.md', x => dolu.has(x)), b); // aynı yol, aynı ek
  assert.notEqual(senkron.adBenzersiz('NOTLAR', '/x/c/NOTLAR.md', x => dolu.has(x)), b);
  const c = senkron.adBenzersiz(uzun, '/x/c.md', x => x === a);
  assert.ok(c.length <= senkron.AZAMI_AD && / ~[0-9a-f]{4}$/.test(c), c);
});

test('hariçler: varsayılanlar, ad/joker/dizi/yol girdileri, "!" ile varsayılan kaldırma', async () => {
  const ev = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-ev-'));
  const koy = f => { const t = path.join(ev, ...f.split('/')); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(t, '# x\n'); };
  for (const f of ['proje/README.md', 'proje/node_modules/paket/README.md', 'proje/.git/x.md', 'proje/venv-3/a.md', 'proje/build/b.md',
    'go/pkg/mod/c.md', 'go/src/d.md', 'Library/Notlar/e.md', '.claude/plugins/p/f.md', '.claude/skills/.trash/eski/SKILL.md',
    '.vscode-ikinci/g.md', 'proje/ozel/h.md', 'proje/not.txt', 'proje/BUYUK.MD']) koy(f);
  const bul = async liste => (await senkron.mdDosyalari(ev, senkron.haricKurallari(liste, ev))).dosyalar.map(f => path.relative(ev, f).split(path.sep).join('/'));
  assert.deepEqual(await bul([]), ['go/src/d.md', 'proje/BUYUK.MD', 'proje/README.md', 'proje/ozel/h.md']);
  assert.deepEqual(await bul(['~/proje/ozel', '!build']), ['go/src/d.md', 'proje/BUYUK.MD', 'proje/README.md', 'proje/build/b.md']);
  assert.deepEqual(await bul(['OZ*']), ['go/src/d.md', 'proje/BUYUK.MD', 'proje/README.md']);
  const k = senkron.haricKurallari([path.join(ev, 'proje', 'README.md')], ev);
  assert.equal(senkron.harictir(k, path.join(ev, 'proje', 'README.md'), ev), true);
  assert.equal(senkron.harictir(k, path.join(ev, 'proje', 'node_modules', 'x', 'y.md'), ev), true);
  assert.equal(senkron.harictir(k, path.join(ev, 'proje', 'BUYUK.MD'), ev), false);
  assert.ok(k.girdiler.includes('node_modules') && k.girdiler.includes('~/Library'));
});

test('gizli kalıplar: anahtar biçimleri yakalanır, sıradan metin yakalanmaz', () => {
  for (const m of ['-----BEGIN OPENSSH PRIVATE KEY-----', '-----BEGIN PRIVATE KEY-----', 'ANTHROPIC=sk-ant-test0-abcdefgh', `k = sk-${'a1B2'.repeat(6)}`,
    'AKIAIOSFODNN7EXAMPLE', `ghp_${'a'.repeat(36)}`, `github_pat_${'A'.repeat(30)}`, `AIza${'b'.repeat(35)}`, 'xoxb-1234567890-abc',
    'password: hunter22', 'Parola: `Gizli123`', '**Password:** s3cret!', '"password": "abc123"']) assert.ok(senkron.gizliKalip(m), m);
  for (const m of ['task-management-system-design-document', 'risk-assessment-framework-2026', 'Parolayı sorma.', 'password:', 'şifre yok',
    '# Kurulum\n\nAPI anahtarını ortam değişkenine koy.']) assert.equal(senkron.gizliKalip(m), null, m);
});

test('tam tarama: yeni .md dosyaları eklenir, bilinenlerin kategori/adı değişmez, gizli dosya yüklenmez', async () => {
  const t = ortam();
  t.koy('.claude/skills/ornek/SKILL.md', '# Örnek\n');
  t.koy('.claude/skills/ornek/references/tasarim.md', '# Tasarım\n');
  t.koy('Ornekapp/kod/NOTLAR.md', '# Notlar\n');
  t.koy('Ornekapp/bos.md', '   \n');
  const gizli = t.koy('Ornekapp/anahtar.md', 'Sunucu:\n\n-----BEGIN RSA PRIVATE KEY-----\nGIZLIICERIK\n');
  t.koy('Ornekapp/node_modules/x/README.md', '# paket\n');
  // Telefondan eklenmiş, aynı adlı bir kayıt: yeni dosya ek alır.
  t.istemci.kayitlar.set('telefon000000000', { id: 'telefon000000000', kategori: 'Ornekapp', ad: 'kod/NOTLAR', icerik: 'telefondan' });

  const kuru = await t.tur({ tara: true, kuru: true });
  assert.equal(kuru.satirlar.filter(x => x.tur === 'yeni').length, 3);
  assert.deepEqual(kuru.satirlar.filter(x => x.tur === 'gizli').map(x => x.metin), [gizli]);
  assert.equal(t.esleme().length, 1);
  assert.deepEqual(t.istemci.cagrilar, []);

  await t.tur({ tara: true });
  const e = t.esleme();
  assert.deepEqual(e[0].kategori + ' / ' + e[0].ad, 'Proje / Notlar');
  const adlar = e.slice(1).map(x => `${x.kategori} / ${x.ad}`);
  assert.deepEqual(adlar.slice(0, 2), ["Skill'ler / ornek", "Skill'ler / ornek · tasarim"]);
  assert.match(adlar[2], /^Ornekapp \/ kod\/NOTLAR ~[0-9a-f]{4}$/);
  assert.ok(e.every(x => !x.yeni && x.sha256));
  assert.equal(t.istemci.cagrilar.length, 3);
  assert.ok(![...t.istemci.kayitlar.values()].some(k => k.icerik.includes('GIZLIICERIK')));
  assert.deepEqual(t.durum().gizli, [gizli]);
  assert.ok(t.gunlukler.some(g => g.includes(gizli)) && !t.gunlukler.some(g => g.includes('GIZLIICERIK')));
  // İki senkron hesabında aynı skill: ikincisinin bütün dosyaları skill klasöründen türeyen aynı eki alır.
  t.koy('.claude/skills/synced/a/docs/SKILL.md', '# Docs\n');
  t.koy('.claude/skills/synced/a/docs/references/charts.md', '# Charts\n');
  t.koy('.claude/skills/synced/b/docs/SKILL.md', '# Docs\n');
  t.koy('.claude/skills/synced/b/docs/references/charts.md', '# Charts\n');
  await t.tur({ tara: true });
  const docs = t.esleme().filter(x => x.yol.includes('synced')).map(x => x.ad);
  assert.equal(docs[0], 'docs');
  assert.equal(docs[1], 'docs · charts');
  const ek = /^docs( ~[0-9a-f]{4})$/.exec(docs[2])?.[1];
  assert.ok(ek, docs[2]);
  assert.equal(docs[3], `docs${ek} · charts`);
  // Yeniden tarama: hiçbir şey yazılmaz.
  t.istemci.cagrilar.length = 0;
  await t.tur({ tara: true });
  assert.deepEqual(t.istemci.cagrilar, []);
  // Tarama olmadan (5 dakikalık tur) yeni dosya eklenmez.
  t.koy('Ornekapp/yeni.md', '# Yeni\n');
  await t.tur();
  assert.equal(t.esleme().length, 8);
});

test('kaldığı yerden devam: yarıda kalan ilk yükleme aynı adlarla sürer, yüklenenler yinelenmez', async () => {
  const t = ortam();
  for (let i = 0; i < 40; i++) t.koy(`Belgeler-${String(i).padStart(2, '0')}/not.md`, `# ${i}\n`);
  t.istemci.kalan = 30; // 30 yazmadan sonra bağlantı kopar
  const r = await t.tur({ tara: true });
  assert.equal(r.hatalar, 10);
  const once = t.esleme();
  assert.equal(once.length, 41);
  assert.equal(once.filter(x => x.yeni).length, 10);
  assert.equal(t.durum().bekleyen, 10);
  t.istemci.kalan = Infinity;
  t.istemci.cagrilar.length = 0;
  await t.tur(); // tarama olmadan da bekleyenler yüklenir
  assert.equal(t.istemci.cagrilar.length, 10);
  const sonra = t.esleme();
  assert.ok(sonra.every(x => !x.yeni));
  assert.deepEqual(sonra.map(x => x.ad), once.map(x => x.ad));
  assert.equal(t.istemci.kayitlar.size, 41);
});

test('kaldığı yerden devam: süreç yükleme sırasında ölse de eşleme diske yazılmış olur', async () => {
  const t = ortam();
  for (let i = 0; i < 30; i++) t.koy(`Notlar/n${String(i).padStart(2, '0')}.md`, `# ${i}\n`);
  let kopya = null;
  const yaz = t.istemci.kutuphaneYaz.bind(t.istemci);
  // 27. yazmada eşlemenin diskteki halini al (25'te bir kaydedilir): süreç burada ölmüş gibi.
  t.istemci.kutuphaneYaz = async k => { if (t.istemci.cagrilar.length === 26) kopya = t.esleme(); return yaz(k); };
  await t.tur({ tara: true });
  assert.equal(kopya.length, 31);
  assert.equal(kopya.filter(x => !x.yeni && x.sha256).length, 26); // ilk eşleme + 25 yüklenen
});

test('hız sınırı: yazma istekleri arasında bekler', async () => {
  const t = ortam();
  for (let i = 0; i < 4; i++) t.koy(`A/n${i}.md`, `# ${i}\n`);
  const bas = Date.now();
  await t.tur({ tara: true, aralik: 40 });
  assert.equal(t.istemci.cagrilar.length, 4);
  assert.ok(Date.now() - bas >= 110, `${Date.now() - bas} ms`);
});

test('yeni girdi: yüklenmeden dosyası silinir ya da hariç tutulursa eşlemeden çıkar', async () => {
  const t = ortam();
  const a = t.koy('A/bir.md', '# 1\n');
  t.koy('B/iki.md', '# 2\n');
  t.istemci.kalan = 0; // yazma başarısız, liste alınır
  await t.tur({ tara: true });
  assert.equal(t.esleme().filter(x => x.yeni).length, 2);
  fs.rmSync(a);
  fs.writeFileSync(path.join(t.dizin, senkron.HARIC), JSON.stringify(['~/B']));
  t.istemci.kalan = Infinity;
  await t.tur();
  assert.equal(t.esleme().length, 1);
  assert.deepEqual(t.istemci.cagrilar, []);
});

test('ağ hatası: tur çökmez, eşleme değişmez, sonraki turda yeniden denenir', async () => {
  const t = ortam();
  await t.tur();
  const once = t.esleme()[0].sha256;
  t.yaz('değişti\n');
  t.istemci.bozuk = true;
  const r = await t.tur();
  assert.equal(r.hatalar, 1);
  assert.equal(t.esleme()[0].sha256, once);
  t.istemci.bozuk = false;
  const r2 = await t.tur();
  assert.equal(r2.hatalar, 0);
  assert.equal(t.istemci.kayitlar.get('aaaaaaaaaaaaaaa0').icerik, 'değişti\n');
});

test('kuru: eşleme ve sunucu değişmez', async () => {
  const t = ortam();
  const ham = fs.readFileSync(path.join(t.dizin, senkron.ESLEME), 'utf8');
  t.yaz('başka\n');
  const r = await t.tur({ kuru: true });
  assert.deepEqual(r.satirlar.map(x => x.tur), ['degisti']);
  assert.equal(fs.readFileSync(path.join(t.dizin, senkron.ESLEME), 'utf8'), ham);
  assert.deepEqual(t.istemci.cagrilar, []);
  assert.equal(fs.existsSync(path.join(t.dizin, 'kutuphane-senkron.json')), false);
});

test('elle ekleme: varsayılan kategori "Diğer", ad dosya adı; aynı dosya iki kez eklenmez', async () => {
  const t = ortam();
  const f = path.join(t.dizin, 'kaynak', 'REHBER.md');
  fs.writeFileSync(f, '# Rehber\n');
  await senkron.ekle(t.s, f);
  const e = t.esleme().at(-1);
  assert.deepEqual([e.kategori, e.ad, e.parcalar.length], ['Diğer', 'REHBER', 1]);
  assert.deepEqual(t.istemci.cagrilar.map(c => c[2]), ['REHBER']);
  await assert.rejects(senkron.ekle(t.s, f), /zaten eşlemede/);
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(t.dizin, senkron.ESLEME)).mode & 0o777, 0o600);
  // Gizli kalıplı dosya elle de eklenmez.
  const g = path.join(t.dizin, 'kaynak', 'ANAHTAR.md');
  fs.writeFileSync(g, 'token: ghp_' + 'x'.repeat(36) + '\n');
  await assert.rejects(senkron.ekle(t.s, g), /gizli bilgi/);
});

test('önbellek ve worktree hariçleri: yeni dosya yüklenmez, önceden yüklenmiş kayıt silinmez ve güncellenmez', async () => {
  const t = ortam();
  const onb = t.koy('.claude/cache/changelog.md', '# Değişiklikler\n\neski\n');
  t.koy('.claude-ikinci/cache/changelog.md', '# ikinci\n');
  t.koy('cihaz-koprusu-wt/dal/NOTLAR.md', '# wt kopyası\n');
  t.koy('cihaz-koprusu/NOTLAR.md', '# asıl\n');
  const k = senkron.haricKurallari([], t.ev);
  for (const g of ['~/.claude/cache', '~/.claude-ikinci/cache', '~/cihaz-koprusu-wt']) assert.ok(k.girdiler.includes(g), g);
  // Daha önce yüklenmiş önbellek dosyası (eşlemede, sunucuda kaydı var).
  t.istemci.kayitlar.set('b000000000000000', { id: 'b000000000000000', kategori: '.claude', ad: 'cache/changelog', icerik: '# Değişiklikler\n\neski\n' });
  const e = t.esleme();
  e.push({ yol: onb, kategori: '.claude', ad: 'cache/changelog', parcalar: ['b000000000000000'] });
  fs.writeFileSync(path.join(t.dizin, senkron.ESLEME), JSON.stringify(e));
  fs.writeFileSync(onb, '# Değişiklikler\n\nyeni sürüm\n');
  await t.tur({ tara: true });
  const yuklenen = t.istemci.cagrilar.filter(c => c[0] === 'yaz').map(c => c[2]);
  assert.deepEqual(yuklenen, ['NOTLAR'], 'yalnız ~/cihaz-koprusu altındaki asıl dosya');
  assert.ok(!t.istemci.cagrilar.some(c => c[0] === 'sil'));
  assert.equal(t.istemci.kayitlar.get('b000000000000000').icerik, '# Değişiklikler\n\neski\n'); // güncellenmedi
  assert.ok(t.esleme().some(x => x.yol === onb && !x.kayip)); // eşlemede kalır: sonraki taramada yeniden eklenmez
  assert.ok(!t.esleme().some(x => /cihaz-koprusu-wt|claude-ikinci/.test(x.yol)));
  // Hariç "!" ile kaldırılırsa kaldığı yerden güncellenir.
  fs.writeFileSync(path.join(t.dizin, senkron.HARIC), JSON.stringify(['!~/.claude/cache']));
  await t.tur();
  assert.equal(t.istemci.kayitlar.get('b000000000000000').icerik, '# Değişiklikler\n\nyeni sürüm\n');
});

test('ara-doldur: tur sonunda kalan 0 olana dek çağrılır; uç yoksa (eski sunucu) tur bozulmaz', async () => {
  const t = ortam();
  let kalan = 120;
  const cagri = [];
  t.istemci.kutuphaneAraDoldur = async () => { const d = Math.min(50, kalan); kalan -= d; cagri.push(d); return { dolduruldu: d, kalan }; };
  await t.tur();
  assert.deepEqual(cagri, [50, 50, 20]);
  t.istemci.kutuphaneAraDoldur = async () => { throw new Error('404 bulunamadı'); };
  const r = await t.tur();
  assert.equal(r.hatalar, 0);
  // Kısmi tur (yalnız bir dosya) doldurma yapmaz.
  let n = 0;
  t.istemci.kutuphaneAraDoldur = async () => { n++; return { dolduruldu: 0, kalan: 0 }; };
  await t.tur({ yollar: [t.kaynak] });
  assert.equal(n, 0);
});
