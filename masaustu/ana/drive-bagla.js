// Drive eşitleyicisinin (drive-esitle.js) ana sürece bağlanması: IPC kanalları, yuvarlanan devam notu, md yedeği zamanlayıcısı
// ve kapanış notları. ana.js yalnız bağımlılıkları verir; sohbet olayları sohbetOlayi'na, kapanış kapanis()'a gelir.
// Deneme örneğinde (devreDisi) zamanlayıcılar çalışmaz, Drive'a yazılmaz.
// Drive'a dokunan her iş ayrı süreçte çalışır (drive-kopru.js): Drive yavaşlayınca pencere donmaz; takılan tur atlanır.

const os = require('os');
const path = require('path');
const { driveEsitleyici } = require('./drive-esitle');
const { DriveKopru } = require('./drive-kopru');
const { YuvarlakNot } = require('./drive-devam');

const DAKIKA = 60 * 1000;
const MD_ARALIK = 10 * DAKIKA;

const KULLANICI = 'yerel'; // tek kullanıcı: oturum sahibi alanı için sabit anahtar

// o: { ipcMain (korunanIpc), dialog, pencere(), ayarAl, ayarYaz, hesaplar (HESAPLAR),
//      oturumKoku(h), oturumHesabi(id), oturumlar, devamNotuMod, claudeYolu, claudeOrtami, veri, sunucuVar(),
//      sahipliMi(id), sohbetler (Map), devreDisi }
function ipcBagla(o) {
  const h = (kanal, fn) => o.ipcMain.handle(kanal, async (_e, ...a) => fn(...a));
  const kullaniciAdi = () => 'Orhan';
  const cihaz = () => require('./hesaplar').hesapOzeti(o.hesaplar[0]).cihaz || os.hostname();
  const claudeKoku = hs => hs.claude || process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const sunucu = {
    yaz: k => (o.sunucuVar() ? o.veri.devamYaz(k) : Promise.resolve(null)),
    liste: () => (o.sunucuVar() ? o.veri.devamListe() : Promise.resolve([])),
    al: id => (o.sunucuVar() ? o.veri.devamAl(id) : Promise.resolve(null)),
    bitir: id => (o.sunucuVar() ? o.veri.devamBitir(id) : Promise.resolve(null)),
  };
  const gecmis = id => o.oturumlar.gecmis(id, { dizin: o.oturumKoku(o.oturumHesabi(id) || o.hesaplar[0]) });
  const kopru = o.kopru || new DriveKopru();
  const es = driveEsitleyici({
    kopru, ayarAl: o.ayarAl, etkin: () => KULLANICI, kullaniciAdi, cihaz, makine: cihaz, sunucu, gecmis,
    oturumBilgi: id => { const hs = o.oturumHesabi(id); return hs ? { jsonl: o.oturumlar.bul(id, o.oturumKoku(hs)), hesap: hs.no } : null; },
    notUret: (g, x = {}) => {
      const hs = o.hesaplar[0];
      return o.devamNotuMod.devamNotuUret(g, { claude: o.claudeYolu(), cwd: g.cwd && require('fs').existsSync(g.cwd) ? g.cwd : os.homedir(), ortam: o.claudeOrtami(hs), ...(x.model ? { model: x.model } : {}) });
    },
    claudeDizinleri: () => [...new Set(o.hesaplar.map(claudeKoku))].map(dizin => ({ dizin, sahip: KULLANICI })),
    yerelClaudeKok: () => claudeKoku(o.hesaplar[0]),
    oturumSahibi: () => KULLANICI,
  });

  // Yuvarlanan not: görev ve istasyon sohbetleri hariç, yalnız oturum kimliği olan sohbetler.
  const yuvarlak = new YuvarlakNot({
    acikMi: () => !o.devreDisi && o.ayarAl().driveOtoNot !== false,
    uret: async (anahtar, neden) => {
      const s = o.sohbetler.get(anahtar);
      if (!s?.o?.kimlik || s.gorev || s.istasyon) return;
      await es.notKaydet(s.o.kimlik, { neden });
    },
  });
  let sonMd = null;
  const mdCalistir = async () => {
    if (o.devreDisi || o.ayarAl().driveMdYedek === false) return null;
    sonMd = await es.mdYedekle({ arka: true }).catch(e => ({ hata: e.message, zaman: Date.now() }));
    return sonMd;
  };
  // Zamanlanmış turlar: aynı tur sürerken yenisi başlamaz, geri çekilmede atlanır (sessiz).
  const turYuvarlak = () => kopru.tek('yuvarlak', () => yuvarlak.tik()).catch(() => {});
  const turMd = () => kopru.tek('md', mdCalistir).catch(() => {});
  const zamanlayicilar = [];
  if (!o.devreDisi) {
    zamanlayicilar.push(setInterval(turYuvarlak, DAKIKA));
    zamanlayicilar.push(setInterval(turMd, MD_ARALIK));
    zamanlayicilar.push(setTimeout(() => { kopru.tek('kok', () => es.kok({ arka: true })).catch(() => {}); turMd(); }, 2 * DAKIKA));
    for (const z of zamanlayicilar) z.unref?.();
  }

  h('drive-durum', async () => ({ ...(await es.durum()), md: sonMd }));
  h('drive-klasor-sec', async () => {
    const r = await o.dialog.showOpenDialog(o.pencere(), { properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    o.ayarYaz({ driveKok: r.filePaths[0] });
    return es.durum();
  });
  // Depolama sağlayıcısı: bulunanlar listesi ve seçim. tur: google-drive | dropbox | onedrive | icloud | klasor.
  h('depolama-liste', async () => {
    const bul = await require('./drive').depolamaBulunanlar({});
    const a = o.ayarAl().depolama || null;
    return { secili: a, bulunan: bul, turler: require('./depolama').SIRA };
  });
  h('depolama-sec', async (tur, yol) => {
    const dp = require('./depolama');
    if (!dp.TURLER.includes(tur)) return null;
    let y = typeof yol === 'string' ? yol : '';
    if (tur === 'klasor' && !y) {
      const r = await o.dialog.showOpenDialog(o.pencere(), { properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      y = r.filePaths[0];
    }
    o.ayarYaz({ depolama: tur === 'google-drive' && !y ? { tur } : { tur, ...(y ? { yol: y } : {}) } });
    return es.durum();
  });
  h('drive-klasor-sifirla', async () => { o.ayarYaz({ driveKok: null }); return es.durum(); });
  h('md-yedekle', async () => {
    if (o.devreDisi) return null;
    sonMd = await es.mdYedekle();
    return sonMd;
  });
  h('baska-cihazda-devam', async id => {
    if (!o.sahipliMi(String(id || ''))) throw new Error(require('./dil').t('masaustu.hata.oturum_yok'));
    const k = await es.notKaydet(String(id), { neden: 'elle' });
    return { oturum: k.oturum, baslik: k.baslik, git: k.git || null, proje: k.proje || null, jsonl: !!k.jsonl, zaman: k.zaman };
  });
  h('kaldigin-isler', () => es.kaldiginIsler());
  h('kaldigin-is-devam', async (id, x = {}) => {
    const r = await es.devamEt(String(id || ''), { tam: x?.tam === true, hedefCwd: typeof x?.hedefCwd === 'string' ? x.hedefCwd : null });
    return r;
  });
  h('kaldigin-is-bitir', id => es.bitir(String(id || '')));
  // Eşleme: kaynak (öbür cihazdaki klasör) → hedef (bu cihazdaki). Aynı kaynak yeniden verilirse güncellenir.
  h('yol-esleme-ekle', (kaynak, hedef) => {
    const l = (o.ayarAl().yolEslemeleri || []).filter(e => e.kaynak !== kaynak);
    return o.ayarYaz({ yolEslemeleri: [...l, { kaynak: String(kaynak || ''), hedef: String(hedef || '') }] }).yolEslemeleri || [];
  });
  h('yol-esleme-sil', kaynak => o.ayarYaz({ yolEslemeleri: (o.ayarAl().yolEslemeleri || []).filter(e => e.kaynak !== kaynak) }).yolEslemeleri || []);

  return {
    es,
    // Sohbet olayı (ana.js sohbetAc): yanıt bitti → yuvarlak sayacı; kullanıcı yazdı → etkinlik; kapandı → bırak.
    sohbetOlayi(anahtar, e) {
      if (e.tur === 'bitti') yuvarlak.yanit(anahtar);
      else if (e.tur === 'ben' || e.tur === 'ben-islendi') yuvarlak.etkinlik(anahtar);
      else if (e.tur === 'kapandi') yuvarlak.kapandi(anahtar);
    },
    // Bridg3 kapanırken açık sohbetler için kısa not (model çağrılmaz). Alt süreçte, en çok 3 sn beklenir; sonra kapanılır.
    async kapanis() {
      if (o.devreDisi || o.ayarAl().driveOtoNot === false) return 0;
      const l = [...o.sohbetler.values()].filter(s => s.o?.kimlik && !s.gorev && !s.istasyon)
        .map(s => ({ oturum: s.o.kimlik, sahip: KULLANICI, sahipAd: kullaniciAdi() }));
      return es.kapanisNotlari(l, { sureMs: 3000 });
    },
    durdur() { for (const z of zamanlayicilar) { clearInterval(z); clearTimeout(z); } },
    kapat() { kopru.kapat(); },
  };
}

module.exports = { ipcBagla };
