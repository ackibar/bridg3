// Google Drive eşitleyicisi: ortak veriyi Drive'ım/Bridg3/Ortak/ altında tutar; Mac kapalıyken bile öbür
// cihazdan kaldığı yerden devam edilebilsin. Küçük veri (kayıt listesi, kim nerede) sunucuda, büyük veri Drive'da.
//   devam/      devam notları (.md + .json)       oturumlar/  oturum jsonl aynası
//   kilit/      oturum sahipliği                   git/        uzak deposu olmayan projelerin çıplak deposu
//   projeler/   git olmayan proje aynası           md-yedek/   Claude .md yedeği (dizin başına)
// Bağımlılıklar dışarıdan verilir (ana.js; testte sahte): Drive'a gerçek yazma testte geçici klasöre gider.

const fs = require('fs');
const os = require('os');
const path = require('path');
const drive = require('./drive');
const devam = require('./drive-devam');
const { yerelKopru } = require('./drive-isler');
const yolEsle = require('./yol-esle');
const wipGit = require('./wip-git');
const { yedekDevamNotu, oturumOzetiCikar, yeniSohbetIstemi } = require('./devam-notu');
const { t } = require('./dil');

const AZAMI_NOT = 20000;

// d: { ayarAl, etkin, kullaniciAdi(id), cihaz(), makine(), platform, ev, oturumBilgi(id) → { jsonl, claudeKok } | null,
//      gecmis(id), notUret(gecmis, o) → Promise<{ not, kaynak, baslik, cwd }>, sunucu: { yaz, liste, al, bitir } | null,
//      claudeDizinleri() → [{ dizin, sahip }], yerelClaudeKok(), oturumSahibi(id), kopru, kokBul, diskBilgisi, diskKoku, git }
// kopru: Drive'a dokunan her iş onun cagir(op, args, { arka }) çağrısından geçer (drive-kopru.js: ayrı süreç, süre sınırı).
// Verilmezse (test) aynı işler aynı süreçte çalışır. Bu dosya Drive yoluna eşzamanlı fs çağrısı yapmaz.
function driveEsitleyici(d) {
  const platform = d.platform || process.platform;
  const ev = d.ev || os.homedir();
  const kopru = d.kopru || yerelKopru({ kokBul: d.kokBul });
  const cag = (op, args, arka = false) => kopru.cagir(op, args, { arka });
  const ARKA_BUTCE_MS = 12000; // tek çağrıda kopya süresi; 20 sn'lik sınırdan önce temiz durur, sonraki tur sürdürür
  const diskBilgisi = d.diskBilgisi || (y => yolEsle.diskBilgisi(y, { platform }));
  const diskKoku = d.diskKoku || (e => yolEsle.diskKoku(e, { platform }));
  const git = d.git || wipGit.gitCalistir;
  let kokOnbellek = null; // { kok, kaynak, zaman } | { hata }
  const sonAgaclar = new Map(); // cwd → son wip ağacı
  const sonProjeAyna = new Map(); // cwd → zaman

  async function kok({ tazele = false, arka = false } = {}) {
    if (!tazele && kokOnbellek && Date.now() - kokOnbellek.zaman < 60000) {
      if (kokOnbellek.hata) throw kokOnbellek.hata;
      return kokOnbellek.kok;
    }
    try {
      const r = await cag('kokBul', { ayarKok: d.ayarAl().driveKok || '', depolama: d.ayarAl().depolama || null, platform, ev }, arka);
      kokOnbellek = { ...r, zaman: Date.now() };
      return r.kok;
    } catch (e) {
      kokOnbellek = { hata: e, zaman: Date.now() };
      throw e;
    }
  }
  const kd = async (_kim, arka = false) => drive.ortakDizini(await kok({ arka }));
  // Kapanışta yalnız önbellekteki kök kullanılır (kök aramak için beklenmez).
  const kdEszamanli = () => (kokOnbellek?.kok ? drive.ortakDizini(kokOnbellek.kok) : null);

  async function durum() {
    try {
      const k = await kok({ tazele: true });
      return { ok: true, kok: k, kaynak: kokOnbellek.kaynak, kullaniciDizini: await kd(d.etkin()) };
    } catch (e) {
      return { ok: false, hata: e.message, kod: e.kod || null };
    }
  }

  // Projeyi öbür cihaza taşınabilir yap: git deposuysa wip dalı, değilse (ayar açıksa) Drive aynası.
  async function projeyiTasi(cwd, dizin, arka = false) {
    if (!cwd || !fs.existsSync(cwd) || path.resolve(cwd) === path.resolve(ev)) return {};
    try {
      // git işleri çocuk süreçte (ana süreci bloklamaz); Drive'daki çıplak depo klasörü alt süreçte hazırlanır.
      const r = await wipGit.wipKaydet({ cwd, makine: d.makine(), kd: dizin, git, sonAgac: sonAgaclar.get(cwd) || null,
        uzakHazirla: uzak => cag('uzakHazirla', { uzak }, arka) });
      if (r) {
        if (r.agac) sonAgaclar.set(cwd, r.agac);
        return r.dal ? { git: { dal: r.dal, sha: r.sha, uzak: r.uzak, itilemedi: r.itilemedi || null } } : {};
      }
    } catch { return {}; }
    const a = d.ayarAl();
    if (a.driveProjeAyna === false) return {};
    if (Date.now() - (sonProjeAyna.get(cwd) || 0) < 10 * 60 * 1000) return {};
    const r = await cag('projeAyna', { cwd, kd: dizin, sinirMb: a.driveProjeSinirMb || 500, butceMs: ARKA_BUTCE_MS }, arka);
    if (!r.sureDoldu) sonProjeAyna.set(cwd, Date.now()); // süre dolduysa sonraki tur kaldığı yerden sürdürür
    return { proje: { yol: r.yol, sinirAsildi: r.sinirAsildi } };
  }

  // Devam notu üretir ve Drive'a + sunucuya yazar. neden: 'elle' (Başka cihazda devam et) | 'yuvarlak' | 'bosta'.
  async function notKaydet(oturum, { neden = 'elle', model } = {}) {
    if (!devam.oturumGecerli(oturum)) throw new Error(t('masaustu.hata.oturum_yok'));
    const sahip = d.oturumSahibi?.(oturum) || d.etkin() || 'yerel';
    const arka = neden !== 'elle';
    const dizin = await kd(sahip, arka);
    const cihaz = d.cihaz();
    if (arka && !(await cag('yazabilir', { kd: dizin, oturum, cihaz }, arka))) return { atlandi: 'kilit' };
    const g = d.gecmis(oturum);
    const ozet = oturumOzetiCikar(g);
    if (neden !== 'elle' && !ozet.dokumMetni) return { atlandi: 'bos' };
    const n = await d.notUret(g, { model });
    const cwd = g.cwd || n.cwd || '';
    const bilgi = d.oturumBilgi(oturum);
    const tasima = await projeyiTasi(cwd, dizin, arka);
    const { kayit, kilit } = await cag('notYaz', {
      kd: dizin, oturum, cihaz, zorla: neden === 'elle', yerelJsonl: bilgi?.jsonl || null,
      kayit: {
        oturum, kullanici: sahip, cihaz, makine: d.makine(), platform, ev,
        baslik: g.baslik || n.baslik || '', cwd, disk: cwd ? await diskBilgisi(cwd).catch(() => null) : null,
        not: String(n.not || '').slice(0, AZAMI_NOT), notKaynak: n.kaynak || null, neden, ...tasima, zaman: Date.now(),
      },
    }, arka);
    if (d.sunucu?.yaz) await d.sunucu.yaz(sunucuKaydi(kayit)).catch(() => {});
    return { ...kayit, kilit };
  }

  const sunucuKaydi = k => ({ oturum: k.oturum, kullanici: k.kullanici, makine: k.makine, baslik: k.baslik, cwd: k.cwd, disk: k.disk || null, not: k.not, git: k.git || null, jsonl: !!k.jsonl, zaman: k.zaman, ev: k.ev, platform: k.platform });

  // Bridg3 kapanırken: model çağrılmaz (süre yok), dökümden çıkarılan kısa notla yazılır. Yazma alt süreçte, kısa süre
  // sınırıyla (sureMs): Drive yetiştirmezse bırakılır ve Bridg3 kapanır. Drive kökü önbellekte değilse yazılmaz.
  // oturumlar: [{ oturum, sahip, sahipAd }]. Döner: Promise<yazılan sayısı>.
  async function kapanisNotlari(oturumlar = [], { sureMs = 3000 } = {}) {
    const kayitlar = [];
    for (const { oturum, sahip, sahipAd } of oturumlar) {
      try {
        const dizin = kdEszamanli(sahip, sahipAd);
        if (!dizin || !devam.oturumGecerli(oturum)) continue;
        const g = d.gecmis(oturum);
        const ozet = oturumOzetiCikar(g);
        if (!ozet.dokumMetni) continue;
        kayitlar.push({ kd: dizin, oturum, cihaz: d.cihaz(), yerelJsonl: d.oturumBilgi(oturum)?.jsonl || null, yedekNot: yedekDevamNotu(ozet),
          alanlar: { kullanici: sahip, makine: d.makine(), platform, ev, baslik: g.baslik || '', cwd: g.cwd || '' } });
      } catch {}
    }
    if (!kayitlar.length) return 0;
    try { return await kopru.cagir('kapanisYaz', { kayitlar }, { sureMs }); } catch { return 0; }
  }

  // Kaldığın işler: sunucu + Drive; her öğede disk takılı mı, tam geçmiş var mı, başka cihazda açık mı.
  async function kaldiginIsler() {
    const kim = d.etkin() || 'yerel';
    let dizin = null, hata = null;
    try { dizin = await kd(kim); } catch (e) { hata = e.message; }
    let driveListe = [];
    if (dizin) { try { driveListe = await cag('listele', { kd: dizin }); } catch (e) { hata = e.message; dizin = null; } }
    let sunucuListe = [];
    if (d.sunucu?.liste) {
      try {
        sunucuListe = await Promise.race([d.sunucu.liste(kim), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 2500))]);
      } catch {}
    }
    const cihaz = d.cihaz();
    const liste = devam.birlestir(sunucuListe, driveListe, { buCihaz: cihaz });
    let durumlar = {};
    if (dizin && liste.length) { try { durumlar = await cag('durumlar', { kd: dizin, oturumlar: liste.map(k => k.oturum) }); } catch {} }
    for (const k of liste) {
      if (k.disk?.etiket) k.diskTakili = !!(await diskKoku(k.disk.etiket).catch(() => null));
      k.tamGecmis = !!durumlar[k.oturum]?.tam;
      const kl = durumlar[k.oturum]?.kilit || null;
      if (kl && kl.cihaz !== cihaz && Date.now() - (kl.zaman || 0) < devam.KILIT_MS) k.baskaCihazda = kl.cihaz;
      delete k.ev;
    }
    return { liste, hata, drive: !!dizin };
  }

  // Öbür cihazda devam: kayıt bulunur, klasör bu cihaza eşlenir, kilit alınır. tam: jsonl içe alınıp aynı oturum açılır;
  // olmazsa ya da tam istenmezse notla yeni sohbet. hedefCwd: kullanıcının seçtiği klasör (eşleme yoksa).
  async function devamEt(oturum, { tam = false, hedefCwd = null } = {}) {
    if (!devam.oturumGecerli(oturum)) throw new Error(t('masaustu.hata.oturum_yok'));
    const kim = d.etkin() || 'yerel';
    let dizin = null;
    try { dizin = await kd(kim); } catch {}
    let kayit = null;
    if (dizin) { try { kayit = await cag('kayitOku', { kd: dizin, oturum }); } catch {} }
    if (!kayit && d.sunucu?.liste) {
      const l = await d.sunucu.liste(kim).catch(() => []);
      kayit = (Array.isArray(l) ? l : []).find(x => x.oturum === oturum) || null;
    }
    if (!kayit) return { durum: 'yok' };
    const a = d.ayarAl();
    const e = hedefCwd ? { durum: 'tamam', yol: hedefCwd } : await yolEsle.yolEsle(kayit, { platform, ev, eslemeler: a.yolEslemeleri || [], diskKokuBul: diskKoku });
    if (e.durum !== 'tamam') return { ...e, oturum, baslik: kayit.baslik || '' };
    const cwd = e.yol;
    if (d.sunucu?.al) d.sunucu.al(oturum).catch(() => {});
    if (dizin) {
      const r = await cag('devamKilitle', { kd: dizin, oturum, cihaz: d.cihaz(), tam, claudeKok: tam ? d.yerelClaudeKok() : null, eskiCwd: kayit.cwd, yeniCwd: cwd });
      if (r?.jsonl) return { tur: 'tam', oturum, cwd, jsonl: r.jsonl, baslik: kayit.baslik || '' };
    }
    const satirlar = [String(kayit.not || '').trim()];
    if (kayit.git?.dal) satirlar.push(t('masaustu.drive.not_git', { dal: kayit.git.dal, sha: String(kayit.git.sha || '').slice(0, 10), uzak: kayit.git.uzak || '' }));
    if (kayit.proje?.yol) satirlar.push(t('masaustu.drive.not_proje', { yol: kayit.proje.yol }));
    return { tur: 'not', oturum, cwd, baslik: kayit.baslik || '', istem: yeniSohbetIstemi(satirlar.filter(Boolean).join('\n\n')), not: kayit.not || '' };
  }

  // md yedeği: her Claude dizini ortak klasöre (Bridg3/Ortak/md-yedek/<dizin adı>/). arka: zamanlanmış tur.
  async function mdYedekle({ arka = false } = {}) {
    const sonuc = { dizinler: 0, kopyalanan: 0, hatalar: 0 };
    const hedefler = [];
    for (const item of d.claudeDizinleri()) {
      const dizin = typeof item === 'string' ? item : item?.dizin;
      if (!dizin) continue;
      try { hedefler.push({ dizin, kd: await kd(null, arka) }); } catch { sonuc.hatalar++; }
    }
    if (hedefler.length) {
      try {
        const r = await cag('mdYedekle', { hedefler, butceMs: ARKA_BUTCE_MS }, arka);
        sonuc.dizinler += r.dizinler; sonuc.kopyalanan += r.kopyalanan; sonuc.hatalar += r.hatalar;
      } catch { sonuc.hatalar++; }
    }
    sonuc.zaman = Date.now();
    return sonuc;
  }

  async function bitir(oturum) {
    const dizin = await kd(d.etkin());
    await cag('bitir', { kd: dizin, oturum });
    if (d.sunucu?.bitir) await d.sunucu.bitir(oturum).catch(() => {});
    return true;
  }

  return { kok, durum, notKaydet, kapanisNotlari, kaldiginIsler, devamEt, mdYedekle, bitir, kokOnbellek: () => kokOnbellek };
}

module.exports = { driveEsitleyici };
