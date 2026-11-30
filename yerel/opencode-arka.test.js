'use strict';

const test = require('node:test');
// Yerel model tarifi ortak/kimlik-bizim.json'dan gelir (açık kaynak kopyada yok, örnek: kimlik-bizim.example.json); yoksa bu testler atlanır.
const YEREL_MODEL_YOK = !require('../ortak/kimlik.cjs').bizimYerelModel().id && 'ortak/kimlik-bizim.json yok';
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const oc = require('./opencode-arka');

function geciciDizin() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-oc-test-'));
}

function sahteSurec({ kod = 0, stdout = '', stderr = '', gecikmeMs = 5 } = {}) {
  const surec = new EventEmitter();
  surec.stdout = new EventEmitter();
  surec.stderr = new EventEmitter();
  surec.pid = Math.floor(Math.random() * 50000) + 10000;
  surec.kill = s => {
    surec.olduruldu = s;
    setImmediate(() => surec.emit('close', 143));
  };
  setTimeout(() => {
    if (stdout) surec.stdout.emit('data', Buffer.from(stdout));
    if (stderr) surec.stderr.emit('data', Buffer.from(stderr));
    surec.emit('close', kod);
  }, gecikmeMs);
  return surec;
}

test('izin yapılandırması ve arglar: yalnızca izinli komutlara izin verir, dangerous veya --auto içermez', () => {
  const izin = oc.izinYapilandirmasi();
  assert.equal(izin.$schema, 'https://opencode.ai/config.json');
  assert.equal(izin.permission.edit, 'allow');
  assert.equal(izin.permission.external_directory, 'deny');
  assert.equal(izin.permission.webfetch, 'deny');
  assert.equal(izin.permission.websearch, 'deny');
  assert.equal(izin.permission.bash['*'], 'deny');
  assert.equal(izin.permission.bash['swift test --filter*'], undefined, 'Swift izni diğer OpenCode işçilerine açılmaz');

  for (const komut of [
    'git status*', 'git diff*', 'git log*', 'git add*', 'git commit*',
    'ls*', 'cat *', 'grep *', 'head *', 'tail *',
    'node --test*', 'npm test*', 'npm run duman*', 'node ortak/dil/kopyala.mjs*',
  ]) {
    assert.equal(izin.permission.bash[komut], 'allow', `${komut} izinli olmalı`);
  }

  const d = geciciDizin();
  const dosya = oc.izinDosyasiYaz(d);
  const okunan = JSON.parse(fs.readFileSync(dosya, 'utf8'));
  assert.deepEqual(okunan, izin);

  const a = oc.arglar('openrouter/thinkingmachines/inkling-small:free', 'merhaba');
  assert.deepEqual(a, ['run', '-m', 'openrouter/thinkingmachines/inkling-small:free', 'merhaba']);
  assert.equal(a.includes('--auto'), false);
  assert.equal(a.some(x => /danger|yolo/i.test(x)), false);
  assert.equal(oc.izinYapilandirmasi('yerel/model', true).permission.bash['swift test --filter*'], 'allow');
});

test('KURALLAR ve istemOlustur: güvenlik kurallarını ve çalışma yerini içerir', () => {
  assert.match(oc.KURALLAR, /Deploy yok/);
  assert.match(oc.KURALLAR, /yerel\/kanca\.js/);
  assert.match(oc.KURALLAR, /npm run duman/);
  const istem = oc.istemOlustur({ id: 'g-1', kimden: 'Mac', baslik: 'Deneme ~/cihaz-koprusu-wt/oc', metin: 'Test ekle' });
  assert.match(istem, /#g-1/);
  assert.match(istem, /Deneme/);
  assert.equal(oc.calismaYeriCoz('İş ~/cihaz-koprusu-wt/opencode-isci üzerinde', os.homedir()), path.join(os.homedir(), 'cihaz-koprusu-wt', 'opencode-isci'));
});

test('çok sağlayıcılı sayaç, 1000 sınırına yaklaşma ve 15 dk 429 soğuması', () => {
  const dizin = geciciDizin();
  const simdi = Date.parse('2026-10-19T12:00:00Z');

  oc.sayacArtir(dizin, 'openrouter/thinkingmachines/inkling-small:free', simdi);
  oc.sayacArtir(dizin, 'groq/llama-3.3-70b', simdi + 1000);
  const s1 = oc.sayacOku(dizin, simdi + 2000);
  assert.equal(s1.toplam, 2);
  assert.equal(s1.saglayicilar.openrouter.gunluk, 1);
  assert.equal(s1.saglayicilar.groq.gunluk, 1);
  assert.equal(s1.sonModel, 'groq/llama-3.3-70b');

  // Bilinmeyen sağlayıcı varsayılan olarak sınırsızdır, ama 429'da 15 dk soğumaya alınır.
  assert.equal(oc.saglayiciUygunMu(dizin, 'groq', {}, simdi + 2000).uygun, true);
  oc.sogumayaAl(dizin, 'groq/llama-3.3-70b', simdi + 2000);
  const sogumaDurum = oc.saglayiciUygunMu(dizin, 'groq', {}, simdi + 3000);
  assert.equal(sogumaDurum.uygun, false);
  assert.equal(sogumaDurum.neden, 'soguma');
  assert.equal(oc.saglayiciUygunMu(dizin, 'groq', {}, simdi + 2000 + oc.SOGUMA_SURESI_MS + 1).uygun, true);

  // OpenRouter 1000 günlük sınırına yaklaşınca (>= 950) atlanır.
  const hamDosya = path.join(dizin, 'opencode-sayac.json');
  const mevcut = JSON.parse(fs.readFileSync(hamDosya, 'utf8'));
  mevcut.saglayicilar.openrouter.gunluk = 955;
  fs.writeFileSync(hamDosya, JSON.stringify(mevcut));
  const orUygun = oc.saglayiciUygunMu(dizin, 'openrouter', {}, simdi + 5000);
  assert.equal(orUygun.uygun, false);
  assert.equal(orUygun.neden, 'gunluk_sinir');
});

test('model zinciri geçişi: sahte 429 ve bağlı olmayan sağlayıcıda sıradaki modele geçer', async () => {
  const dizin = geciciDizin();
  const cwd = geciciDizin();
  const cagrilar = [];
  const guncellemeler = [];

  const baslatFn = (komut, arg, sec) => {
    cagrilar.push({ komut, arg, cwd: sec.cwd });
    const model = arg[arg.indexOf('-m') + 1];
    if (model === 'openrouter/thinkingmachines/inkling-small:free') {
      return sahteSurec({ kod: 1, stderr: 'Error: 429 Too Many Requests - rate limit exceeded' });
    }
    if (model === 'opencode/deepseek-v4.1-flash-free') {
      return sahteSurec({ kod: 1, stdout: 'Error: This API key has expired. Create a new API key in OpenCode Console.' });
    }
    return sahteSurec({ kod: 0, stdout: `> build · ${model}\n→ Read a.js\nİş başarıyla tamamlandı.\n` });
  };

  const istek = async (yontem, yol, govde) => {
    if (yol === '/gorev/guncelle') guncellemeler.push(govde);
    if (yol.startsWith('/gorev/')) return { id: 'g-zincir', durum: 'basladi' };
    return {};
  };

  const ayar = {
    opencode_modeller: [
      'openrouter/thinkingmachines/inkling-small:free',
      'opencode/deepseek-v4.1-flash-free',
      'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free',
    ],
  };

  const { bitti } = await oc.baslat(
    { id: 'g-zincir', baslik: 'Zincir testi', metin: 'Yap' },
    istek,
    { dizin, ayar, calismaYeri: cwd, baslat: baslatFn }
  );
  const sonuc = await bitti;
  assert.equal(sonuc.durum, 'bitti');
  assert.equal(sonuc.model, 'openrouter/nvidia/nemotron-3-ultra-550b-a55b:free');
  assert.equal(cagrilar.length, 3);
  assert.equal(guncellemeler.at(-1).durum, 'bitti');
  assert.match(guncellemeler.at(-1).rapor, /İş başarıyla tamamlandı/);

  // Bağlı olmayan sağlayıcı (opencode) sayaca yazılmaz; yalnız denenen openrouter modelleri sayılır.
  const sayac = oc.sayacOku(dizin);
  assert.equal(sayac.saglayicilar.openrouter.gunluk, 2);
  assert.equal(sayac.saglayicilar.opencode, undefined);
});

test('modelZinciri: ayar verilmezse varsayılan listeyi döner, ilk eleman opencode/deepseek-v4.1-flash-free', () => {
  const zincir = oc.modelZinciri();
  assert.deepEqual(zincir, oc.VARSAYILAN_MODELLER);
  assert.equal(zincir[0], 'opencode/deepseek-v4.1-flash-free');
});

test('modelZinciri: onay varken boşlukları kırpar, başka ücretli modeli eler ve tek ücretli modeli en sona koyar', () => {
  const zincir = oc.modelZinciri({
    opencode_ucretli: true,
    opencode_modeller: [
      ' openrouter/deepseek/deepseek-v4.1-flash ',
      '',
      'opencode/deepseek-v4.1-flash-free',
      'openrouter/baska/ucretli-model',
      'openrouter/thinkingmachines/inkling-small:free',
    ],
  });
  assert.deepEqual(zincir, [
    'opencode/deepseek-v4.1-flash-free',
    'openrouter/thinkingmachines/inkling-small:free',
    'openrouter/deepseek/deepseek-v4.1-flash',
  ]);
});

test('onay varken ücretli model yalnız tüm ücretsizler başarısız olunca kullanılır; görev kaydına ve günlük sayaca ücretli işareti düşer', async () => {
  const dizin = geciciDizin();
  const cwd = geciciDizin();
  const denenenModeller = [];
  const guncellemeler = [];

  const baslatFn = (komut, arg) => {
    const model = arg[arg.indexOf('-m') + 1];
    denenenModeller.push(model);
    if (oc.ucretsizModelMi(model)) {
      return sahteSurec({ kod: 1, stderr: 'HTTP 429 rate_limit_exceeded' });
    }
    return sahteSurec({ kod: 0, stdout: 'Zor durumda ücretli model ile tamamlandı.\n' });
  };

  const istek = async (yontem, yol, govde) => {
    if (yol === '/gorev/guncelle') guncellemeler.push(govde);
    return { id: 'g-ucretli', durum: 'basladi' };
  };

  const ayar = {
    opencode_ucretli: true,
    opencode_modeller: [
      'opencode/deepseek-v4.1-flash-free',
      'openrouter/thinkingmachines/inkling-small:free',
      'openrouter/deepseek/deepseek-v4.1-flash',
    ],
  };

  const { bitti } = await oc.baslat(
    { id: 'g-ucretli', baslik: 'Zor durum testi', metin: 'Yap' },
    istek,
    { dizin, ayar, calismaYeri: cwd, baslat: baslatFn }
  );
  const sonuc = await bitti;
  assert.equal(sonuc.durum, 'bitti');
  assert.equal(sonuc.model, 'openrouter/deepseek/deepseek-v4.1-flash');
  assert.equal(sonuc.ucretli, true);
  assert.deepEqual(denenenModeller, [
    'opencode/deepseek-v4.1-flash-free',
    'openrouter/thinkingmachines/inkling-small:free',
    'openrouter/deepseek/deepseek-v4.1-flash',
  ]);
  assert.match(guncellemeler.at(-1).rapor, /\[ücretli\]/);
  const sayac = oc.sayacOku(dizin);
  assert.equal(sayac.ucretli, 1);
  assert.equal(sayac.sonUcretli, true);
});

test('tüm modeller sınırda veya doluysa görev bekliyor durumuna döner', async () => {
  const dizin = geciciDizin();
  const cwd = geciciDizin();
  const guncellemeler = [];

  const baslatFn = () => sahteSurec({ kod: 1, stderr: 'HTTP 429 rate_limit_exceeded' });
  const istek = async (yontem, yol, govde) => {
    if (yol === '/gorev/guncelle') guncellemeler.push(govde);
    return { id: 'g-dolu', durum: 'basladi' };
  };

  const ayar = {
    opencode_modeller: ['openrouter/thinkingmachines/inkling-small:free', 'groq/llama-3.3-70b:free'],
  };

  const { bitti } = await oc.baslat(
    { id: 'g-dolu', baslik: 'Dolu testi', metin: 'Yap' },
    istek,
    { dizin, ayar, calismaYeri: cwd, baslat: baslatFn }
  );
  const sonuc = await bitti;
  assert.equal(sonuc.durum, 'bekliyor');
  assert.equal(guncellemeler.at(-1).durum, 'bekliyor');
  assert.match(guncellemeler.at(-1).rapor, /bekliyor/);
  assert.equal(oc.saglayiciUygunMu(dizin, 'groq', ayar).uygun, false, 'bilinmeyen sağlayıcı 429 sonrası 15 dk soğumada');
});

test('Mac-Yerel: kapıdan sonra sunucu açılır; bekçi durdurunca görev bekler ve sunucu kapanır', async () => {
  const dizin = geciciDizin(), cwd = geciciDizin(), olaylar = [], guncellemeler = [];
  let olcum = 0;
  const server = {
    async sunucuBaslat() { olaylar.push('sunucu+aç'); return { basladi: true, pid: 77 }; },
    async sunucuDurdur() { olaylar.push('sunucu+kapat'); },
  };
  const baslatFn = (komut, args) => {
    olaylar.push(komut === 'caffeinate' ? 'uyku-engelle' : 'opencode');
    return sahteSurec({ kod: 0, stdout: 'deneme\n', gecikmeMs: 100 });
  };
  const istek = async (yontem, yol, govde) => {
    if (yol === '/gorev/guncelle') guncellemeler.push(govde);
    if (yol === '/gorev/g-yerel-bekci') return { id: 'g-yerel-bekci', durum: guncellemeler.at(-1)?.durum || 'basladi' };
    return {};
  };
  const gorev = { id: 'g-yerel-bekci', baslik: 'yerel test', metin: 'test', kademe: 'ucuz', deneme: 2 };
  const sonuc = await oc.baslat(gorev, istek, {
    dizin, ayar: { havuz_isci: 'Mac-Yerel', opencode_modeller: ['yerel/mlx-mtp'] },
    calismaYeri: cwd, sunucu: server, olcumAl: () => ({ ramGb: 23, pressure: ++olcum === 1 ? 1 : 2, diskGb: 20, processes: [] }),
    bekciAralikMs: 5, baslat: baslatFn, gunluk: (...args) => olaylar.push(args[1]),
  });
  const bitis = await sonuc.bitti;
  assert.equal(bitis.durum, 'bekliyor');
  assert.equal(gorev.deneme, 2, 'bekçi durdurması deneme sayacını değiştirmez');
  assert.ok(olaylar.indexOf('sunucu+aç') < olaylar.indexOf('opencode'));
  assert.ok(olaylar.includes('uyku-engelle'));
  assert.equal(olaylar.at(-1), 'sunucu+kapat');
  assert.equal(guncellemeler.at(-1).durum, 'reddedildi');
  assert.match(guncellemeler.at(-1).rapor, /Mac-Yerel bekliyor/);
});

async function ocCalistir(ayar, model) {
  const dizin = geciciDizin(), cwd = geciciDizin(); let cagri = null;
  const server = { async sunucuBaslat() { return { basladi: true, pid: 77 }; }, async sunucuDurdur() {} };
  const baslatFn = (komut, args, opts) => { if (komut !== 'caffeinate') cagri = { args, env: opts.env }; return sahteSurec({ kod: 0, stdout: 'tamam\n', gecikmeMs: 5 }); };
  const istek = async () => ({});
  const sonuc = await oc.baslat({ id: 'g-ajan', baslik: 't', metin: 'm', kademe: 'ucuz' }, istek, {
    dizin, ayar: { ...ayar, ...(model ? { opencode_modeller: [model] } : {}) }, calismaYeri: cwd, sunucu: server,
    olcumAl: () => ({ ramGb: 23, pressure: 1, diskGb: 20, processes: [] }), baslat: baslatFn, bekciAralikMs: 100000,
  });
  const bit = await sonuc.bitti;
  if (!cagri) throw new Error('opencode başlamadı ' + ayar.havuz_isci + model + ': ' + JSON.stringify(bit));
  return { cagri, dizin, ayarJson: JSON.parse(cagri.env.OPENCODE_CONFIG_CONTENT) };
}

test('Mac-Yerel: ayarda sağlayıcı, hafif yerel ajan, kapalı başlık/özet ajanları; run --agent yerel; yalıtım ortamı', { skip: YEREL_MODEL_YOK }, async () => {
  const { cagri, dizin, ayarJson } = await ocCalistir({ havuz_isci: 'Mac-Yerel' });
  const m = require('../ortak/kimlik.cjs').bizimYerelModel();
  const p = ayarJson.provider.yerel;
  assert.equal(p.options.baseURL, `http://127.0.0.1:${m.sunucu.port}/v1`);
  assert.deepEqual(p.models[m.id].limit, { context: 32768, output: 8192 });
  assert.equal(m.id, 'mlx-mtp');
  assert.equal(ayarJson.default_agent, 'yerel');
  for (const anahtar of ['agent', 'agents']) {
    assert.equal(ayarJson[anahtar].yerel.mode, 'primary');
    assert.equal(ayarJson[anahtar].yerel.tools.task, false);
    assert.equal(ayarJson[anahtar].title.disable, true);
    assert.equal(ayarJson[anahtar].summary.disable, true);
  }
  assert.ok(ayarJson.permission && ayarJson.permission.bash['*'] === 'deny', 'izinler izinYapilandirmasi\'ndan');
  const i = cagri.args.indexOf('--agent');
  assert.ok(i > 0 && cagri.args[i + 1] === 'yerel');
  assert.equal(cagri.env.XDG_CONFIG_HOME, path.join(dizin, 'opencode-ayar'));
  assert.equal(fs.existsSync(cagri.env.XDG_CONFIG_HOME), true);
  assert.equal(cagri.env.OPENCODE_DISABLE_CLAUDE_CODE, '1');
  assert.equal(cagri.env.OPENCODE_DISABLE_AUTOUPDATE, '1');
  assert.equal(cagri.env.OPENCODE_DISABLE_MODELS_FETCH, '1');
});

test('yerel olmayan işçilerde (Mac-OC, Mac-OC2, Mac-OR) ajan, provider ve yalıtım ortamı yok', async () => {
  const varsayilanXdg = process.env.XDG_CONFIG_HOME;
  for (const [ayar, model] of [[{ havuz_isci: 'Mac-OC' }, 'opencode/deepseek-v4.1-flash-free'], [{ havuz_isci: 'Mac-OC2' }, 'opencode/deepseek-v4.1-flash-free'], [{ havuz_isci: 'Mac-OR' }, 'openrouter/deepseek/deepseek-v4.1-flash:free']]) {
    const { cagri, ayarJson } = await ocCalistir(ayar, model);
    for (const k of ['agent', 'agents', 'default_agent', 'provider']) assert.equal(k in ayarJson, false, `${ayar.havuz_isci}: ${k}`);
    assert.equal(cagri.args.includes('--agent'), false);
    assert.equal(cagri.env.XDG_CONFIG_HOME, varsayilanXdg);
    for (const k of ['OPENCODE_DISABLE_CLAUDE_CODE', 'OPENCODE_DISABLE_AUTOUPDATE', 'OPENCODE_DISABLE_MODELS_FETCH']) assert.equal(cagri.env[k], process.env[k], `${ayar.havuz_isci}: ${k}`);
  }
});

// Havuzdan gelen görevde kademe alanı yok (sunucu taşımıyor): yerel işçi kademeyi havuz kaydından okur.
async function yerelGunduz(kademeBul) {
  const dizin = geciciDizin(), cwd = geciciDizin(); let basladi = false; const guncel = [];
  const server = { async sunucuBaslat() { return { basladi: true, pid: 77 }; }, async sunucuDurdur() {} };
  const baslatFn = (komut) => { if (komut !== 'caffeinate') basladi = true; return sahteSurec({ kod: 0, stdout: 'tamam\n', gecikmeMs: 5 }); };
  const istek = async (y, yol, govde) => { if (yol === '/gorev/guncelle') guncel.push(govde); return {}; };
  const sonuc = await oc.baslat({ id: 'g-havuz', baslik: 't', metin: 'm' }, istek, {
    dizin, ayar: { havuz_isci: 'Mac-Yerel' }, calismaYeri: cwd, sunucu: server, kademeBul, now: new Date(2026, 10, 29, 14, 0),
    olcumAl: () => ({ ramGb: 23, pressure: 1, diskGb: 20, processes: [] }), baslat: baslatFn, bekciAralikMs: 100000,
  });
  if (sonuc.bitti) await sonuc.bitti;
  return { basladi, sonuc, guncel };
}

test('Mac-Yerel gündüz: kademesiz havuz görevi, havuz kaydı ucuz ise başlar', { skip: YEREL_MODEL_YOK }, async () => {
  const istenen = [];
  const r = await yerelGunduz(id => { istenen.push(id); return 'ucuz'; });
  assert.deepEqual(istenen, ['g-havuz']);
  assert.equal(r.basladi, true);
});

test('Mac-Yerel gündüz: havuz kaydı yoksa normal sayılır, gece penceresi dışında reddedilir', async () => {
  const r = await yerelGunduz(() => null);
  assert.equal(r.basladi, false);
  assert.equal(r.sonuc.neden, 'gece penceresi dışında');
});
