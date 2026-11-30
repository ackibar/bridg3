// Duman testinin uygulama içi yarısı (BRIDG3_DUMAN=<rapor.json> ile açılan deneme kopyasında; dış yarısı duman/calistir.js).
// Pencere açılırken bağlanır, arayüzün ilk çizimini bekler ve şunları denetler; sonucu rapor dosyasına yazıp çıkış koduyla çıkar:
//   ana-surec     ana süreç hazır, yakalanmamış hata yok, render süreci çökmedi, yükleme hatası ve güvenli kip yok
//   arayuz-hazir  html[data-hazir] beklenen değerde (arayuz/uygulama.js: 'ana' = ana ekran modülü yüklendi ve ilk bölüm çizildi,
//                 'kilit' = kilit ekranı çizildi)
//   konsol        arayüz konsolunda error yok
//   nabiz         bekçinin ilk sağlıklı nabzı geldi (acilis.js → ana/bekci.js)
//   piksel        capturePage görüntüsü siyah/boş değil (piksel çeşitliliği)
// Saf kısımlar (pikselCesitliligi, karar) electron'suz sınanır (test/duman.test.js).

const fs = require('fs');
const path = require('path');

const SINIR_MS = 25000; // iç yarı süreç başlangıcından sayar; dış yarı 30 sn'de öldürür (ikisi yarışmaz)
const EN_AZ_RENK = 6, EN_AZ_FARKLI_ORAN = 0.005;
const surecBaslangici = () => Date.now() - Math.round((process.uptime?.() || 0) * 1000);

// Takılmada rapora yazılacak son açılış günlüğü satırı (acilis.log); dosya yoksa/okunamazsa null.
function sonGunlukSatiri(yol, fsMod = fs) {
  if (!yol) return null;
  try {
    const satirlar = fsMod.readFileSync(yol, 'utf8').split('\n').filter(Boolean);
    return satirlar.length ? satirlar[satirlar.length - 1].slice(0, 400) : null;
  } catch { return null; }
}

// Süreç bazlı bellek özeti (app.getAppMetrics + process.getProcessMemoryInfo): MB cinsinden ana, GPU ve renderer toplamı.
function bellekOzeti(app, surec = process, surecBilgi = null) {
  try {
    const m = app?.getAppMetrics?.();
    if (!Array.isArray(m) || !m.length) return null;
    const mb = kb => Math.round(((Number(kb) || 0) / 1024) * 10) / 10;
    let ana = 0, gpu = 0, renderer = 0, rendererSayi = 0, diger = 0;
    for (const p of m) {
      const kb = p?.memory?.workingSetSize || p?.memory?.privateBytes || 0;
      if (p?.type === 'Browser') ana += kb;
      else if (p?.type === 'GPU') gpu += kb;
      else if (p?.type === 'Tab' || p?.type === 'Renderer') { renderer += kb; rendererSayi++; }
      else diger += kb;
    }
    const ozelKb = surecBilgi?.private || surecBilgi?.residentSet || 0;
    return {
      anaMb: mb(ana || ozelKb || Math.round((surec?.memoryUsage?.()?.rss || 0) / 1024)),
       ...(ozelKb ? { anaOzelMb: mb(ozelKb) } : {}),
      gpuMb: mb(gpu),
      rendererMb: mb(renderer),
      rendererSayi,
      toplamMb: mb((ana || ozelKb) + gpu + renderer + diger),
      surecSayi: m.length,
    };
  } catch { return null; }
}

// BGRA (ya da RGBA) tampon: kanal başına 4 bite indirilmiş farklı renk sayısı ve baskın rengin oranı. En çok ~40 bin örnek.
function pikselCesitliligi(tampon, genislik, yukseklik, { ornek = 40000 } = {}) {
  const n = Math.floor(Math.min(tampon.length, genislik * yukseklik * 4) / 4);
  if (n <= 0) return { toplam: 0, renk: 0, baskinOran: 1, bos: true };
  const adim = Math.max(1, Math.floor(n / ornek));
  const sayac = new Map();
  let toplam = 0;
  for (let i = 0; i < n; i += adim) {
    const o = i * 4;
    const k = ((tampon[o] >> 4) << 8) | ((tampon[o + 1] >> 4) << 4) | (tampon[o + 2] >> 4);
    sayac.set(k, (sayac.get(k) || 0) + 1); toplam++;
  }
  const baskin = Math.max(...sayac.values());
  const baskinOran = baskin / toplam;
  return { toplam, renk: sayac.size, baskinOran, bos: sayac.size < EN_AZ_RENK || 1 - baskinOran < EN_AZ_FARKLI_ORAN };
}

// Toplanan gözlemlerden denetim listesi: [{ ad, tamam, ayrinti }]. g: { hazirDeger, beklenen, hatalar, konsol, nabiz, piksel, url, sonuclar }
function karar(g) {
  const ana = [];
  if (g.hatalar.length) ana.push(`yakalanmamis hata: ${g.hatalar[0]}`);
  if (g.cokme) ana.push(`render-process-gone: ${g.cokme}`);
  if (g.yuklemeHatasi) ana.push(`did-fail-load: ${g.yuklemeHatasi}`);
  if (/guvenli\.html/.test(g.url || '')) ana.push('guvenli kip sayfasina dusuldu');
  return [
    { ad: 'ana-surec', tamam: !ana.length, ayrinti: ana.join('; ') || 'hazir' },
    { ad: 'arayuz-hazir', tamam: g.hazirDeger === g.beklenen, ayrinti: g.hazirDeger === g.beklenen ? `data-hazir=${g.hazirDeger}` : `beklenen ${g.beklenen}, gelen ${g.hazirDeger ?? 'yok'}` },
    { ad: 'konsol', tamam: !g.konsol.length, ayrinti: g.konsol.length ? g.konsol.slice(0, 3).join(' | ') : 'error yok' },
    { ad: 'nabiz', tamam: !!g.nabiz, ayrinti: g.nabiz ? 'saglikli nabiz geldi' : 'saglikli nabiz gelmedi' },
    { ad: 'piksel', tamam: !!g.piksel && !g.piksel.bos, ayrinti: g.piksel ? `${g.piksel.renk} renk, baskin %${Math.round(g.piksel.baskinOran * 100)}` : 'goruntu alinamadi' },
  ];
}

// İsteğe bağlı görsel denetim: BRIDG3_DUMAN_KARE=<klasör> ve BRIDG3_DUMAN_ADIM=<adımlar.json> ([{ ad, js, bekle }]) verilirse
// her adımın js'i arayüzde çalıştırılır, beklenir ve <klasör>/<ad>.png kaydedilir (Bridg3'ü yeniden başlatmadan ekran görüntüsü).
async function kareler(wc, uyu, env = process.env, fsMod = fs) {
  if (!env.BRIDG3_DUMAN_KARE || !env.BRIDG3_DUMAN_ADIM) return;
  let adimlar = [];
  try { adimlar = JSON.parse(fsMod.readFileSync(env.BRIDG3_DUMAN_ADIM, 'utf8')); } catch { return; }
  fsMod.mkdirSync(env.BRIDG3_DUMAN_KARE, { recursive: true });
  for (const a of adimlar) {
    try { if (a.js) await wc.executeJavaScript(a.js); } catch {}
    await uyu(a.bekle || 600);
    try { wc.invalidate?.(); await uyu(200); const r = await wc.capturePage(); fsMod.writeFileSync(path.join(env.BRIDG3_DUMAN_KARE, `${a.ad}.png`), r.toPNG()); } catch {}
  }
}

// pencere ana.js pencereAc'ta açıldıktan hemen sonra bağlanır (yükleme başlamış olabilir; konsol olayları sonradan gelir).
// baslangic: iç eşiğin başlangıcı (varsayılan süreç başlangıcı; açılışta geçen süre dış 30 sn sınırından düşülür).
function bagla(pencere, { app, bekci = () => null, rapor, beklenen = 'ana', yaz = () => {}, sinir = SINIR_MS, baslangic = surecBaslangici(),
  gunlukYolu = process.env.BRIDG3_USERDATA ? path.join(process.env.BRIDG3_USERDATA, 'acilis.log') : null, surec = process, fsMod = fs, kapanis = null } = {}) {
  const wc = pencere.webContents;
  const g = { hazirDeger: null, beklenen, hatalar: [], konsol: [], nabiz: false, piksel: null, url: '', cokme: '', yuklemeHatasi: '' };
  const uyu = ms => new Promise(r => setTimeout(r, ms));
  const icBitis = baslangic + sinir;
  const kalanSimdi = () => Math.max(0, icBitis - Date.now());
  const raporla = cikti => {
    const tamam = !!cikti.tamam;
    const sonGunluk = tamam ? null : sonGunlukSatiri(gunlukYolu, fsMod);
    try { if (rapor) fsMod.writeFileSync(rapor, JSON.stringify(sonGunluk ? { ...cikti, sonGunluk } : cikti)); } catch (h) { yaz('duman-rapor-yazilamadi', h?.message); }
    return { tamam, sonGunluk };
  };
  app.dock?.hide?.(); // deneme kopyası Dock'ta görünmez
  surec.on('uncaughtException', h => g.hatalar.push(String(h?.stack || h).split('\n')[0]));
  surec.on('unhandledRejection', h => g.hatalar.push(`unhandledRejection: ${String(h?.message || h)}`));
  wc.on('render-process-gone', (_e, d) => { if (d?.reason !== 'clean-exit') g.cokme = String(d?.reason); });
  wc.on('did-fail-load', (_e, kod, ac, url, ana) => { if (ana !== false && kod !== -3) g.yuklemeHatasi = `${kod} ${ac} ${url}`; });
  wc.on('preload-error', (_e, y, h) => g.hatalar.push(`preload-error: ${h?.message}`));
  wc.on('console-message', (e, level, message, line, kaynak) => {
    const d = e && typeof e === 'object' && 'level' in e ? e : { level, message, lineNumber: line, sourceId: kaynak };
    if (d.level === 'error' || d.level === 3) g.konsol.push(`${String(d.message).slice(0, 160)} (${String(d.sourceId || '').split('/').pop()}:${d.lineNumber ?? '?'})`);
  });

  async function kos() {
    const bas = Date.now(), kalan = kalanSimdi;
    while (kalan() > 0 && !g.cokme && !g.yuklemeHatasi) {
      try { g.hazirDeger = (await wc.executeJavaScript("document.documentElement.dataset.hazir || null")) ?? null; } catch {}
      if (g.hazirDeger) break;
      await uyu(250);
    }
    // Hazır sinyalinden sonra: ilk nabız (acilis.js çizimi görünce hemen yollar) ve çizimin oturması.
    while (kalan() > 0 && !g.cokme && !g.yuklemeHatasi && !(bekci()?.durum.saglikli)) await uyu(250);
    g.nabiz = !!bekci()?.durum.saglikli;
    await uyu(700);
    g.url = wc.getURL();
    try {
      wc.invalidate?.();
      await uyu(300);
      const r = await wc.capturePage();
      const { width, height } = r.getSize();
      g.piksel = pikselCesitliligi(r.toBitmap(), width, height);
    } catch (h) { g.konsol.push(`capturePage: ${h?.message}`); }
    await kareler(wc, uyu);
    let surecBilgi = null;
    try { surecBilgi = await surec.getProcessMemoryInfo?.(); } catch {}
    const bellek = bellekOzeti(app, surec, surecBilgi);
    const denetimler = karar(g);
    const tamam = denetimler.every(d => d.tamam);
    raporla({ tamam, beklenen, sureMs: Date.now() - bas, denetimler, ...(bellek ? { bellek } : {}) });
    yaz('duman', tamam ? 'gecti' : 'kaldi');
    try { await kapanis?.(); } catch {}
    app.exit(tamam ? 0 : 1);
  }
  kos().catch(async h => { raporla({ tamam: false, beklenen, denetimler: [{ ad: 'duman', tamam: false, ayrinti: String(h?.message || h) }] }); try { await kapanis?.(); } catch {} app.exit(1); });
  // Pencere hiç hazır olmadıysa da sınırda rapor yazılsın (kos döngüsü sınırı kendisi izler; bu yalnız donmuş executeJavaScript içindir).
  const yedekMs = kalanSimdi() + 3000;
  setTimeout(async () => { try { if (rapor && !fsMod.existsSync(rapor)) raporla({ tamam: false, beklenen, denetimler: [{ ad: 'sinir', tamam: false, ayrinti: `${yedekMs} ms icinde bitmedi` }] }); } catch {} try { await kapanis?.(); } catch {} app.exit(1); }, yedekMs).unref();
  return { g, kos };
}

module.exports = { bagla, karar, kareler, pikselCesitliligi, sonGunlukSatiri, bellekOzeti, SINIR_MS };
