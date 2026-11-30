// İşçi hesaplarının kota okuması (Bridg3 sürekli üretim: hız ayarlayıcı bu veriyle iş dağıtacak). Yalnız okur:
// hiçbir hesap ayarına, oturuma ya da kimlik dosyasına dokunmaz, belirteç kullanmaz, ağa çıkmaz.
// Kaynaklar:
// - Claude (Mac: ~/.claude, Mac-2: ~/.claude-ikinci). Her pencere için en taze ölçüm seçilir:
//   · .claude.json → cachedUsageUtilization (Claude Code ara sıra çeker; five_hour, seven_day, model başına
//     haftalık: limits[] weekly_scoped ya da seven_day_opus/seven_day_sonnet). Değerler 0-100.
//   · kopru-limit.json: durum satırı girdisindeki rate_limits (durum-satiri.js; yalnız terminaldeki etkileşimli oturum).
//   · kopru-oran.json: köprünün claude -p'sinin rate_limit_event'i (limit.js oranKaydet; yalnız görev çalışırken).
// - Codex (Mac-CX): $CODEX_HOME/sessions/**/rollout-*.jsonl içindeki son token_count olayının rate_limits'i
//   (primary/secondary: used_percent, window_minutes, resets_at sn).
// - Gemini CLI (Mac-GM): model çağırmadan okunabilen kota yok; kayıt hep 'okunamadi' (bilinmiyor).
// Döner: [{ hesap, kaynak, pencere: '5s'|'hafta'|'ay'|'<n>dk', kapsam?, yuzde, sifirlanma, okunma, tahmini }].
// Okunamayan hesap/pencere: { hesap, pencere?, hata }. tahmini: ölçüm ESKI_MS'den eski ya da sıfırlanma geçmiş
// (o zaman yuzde 0 sayılır: pencere yenilendi, yeni kullanım bilinmiyor).

const fs = require('fs');
const os = require('os');
const path = require('path');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const ESKI_MS = 30 * 60000;
const KUYRUK_BAYT = 512 * 1024; // Codex günlüğünün yalnız sonu okunur (dosyalar onlarca MB olabilir)
const AZAMI_GUNLUK = 20; // rate_limits'i olan olay bulunamazsa bakılan en çok günlük sayısı

const fsYol = (y, fsMod = fs) => (process.platform !== 'win32' && fsMod === fs ? String(y).replace(/\\/g, '/') : y);
const jsonOku = (dosya, fsMod = fs) => { try { return JSON.parse(fsMod.readFileSync(fsYol(dosya, fsMod), 'utf8')); } catch { return null; } };
const varMi = (dosya, fsMod = fs) => { try { return fsMod.existsSync(fsYol(dosya, fsMod)); } catch { return false; } };
const zamanMs = v => (v == null || v === '' ? null : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v) || null);
const sayi = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

function varsayilanHesaplar(ev = os.homedir(), ortam = process.env, secenek = {}) {
  if (ev && typeof ev === 'object') { secenek = ev; ev = secenek.ev || os.homedir(); ortam = secenek.ortam || process.env; }
  if (typeof secenek === 'string') secenek = { platform: secenek };
  const platform = secenek.platform || (/^[a-zA-Z]:[\\/]/.test(String(ev)) ? 'win32' : process.platform);
  const p = platform === 'win32' ? path.win32 : path;
  const fsMod = secenek.fs || fs;
  const okuAyar = d => jsonOku(p.join(d, 'ayar.json'), fsMod);
  const onek = platform === 'win32' ? 'Win' : 'Mac';

  const a1 = okuAyar(ortam.KOPRU_DIZIN || KIMLIK.veriKoku(ev));
  const c1Dizin = (typeof a1?.claude_dizin === 'string' && a1.claude_dizin.trim()) || p.join(ev, '.claude');
  const c1Json = (typeof a1?.claude_dizin === 'string' && a1.claude_dizin.trim()) ? p.join(c1Dizin, '.claude.json') : p.join(ev, '.claude.json');

  const a2 = okuAyar(ortam.KOPRU_DIZIN_2 || KIMLIK.kopruDizini('2', ev));
  const c2Dizin = (typeof a2?.claude_dizin === 'string' && a2.claude_dizin.trim()) || p.join(ev, '.claude-ikinci');
  const c2Json = p.join(c2Dizin, '.claude.json');

  const kCx = KIMLIK.kopruDizini('cx', ev);
  const aCx = okuAyar(kCx);
  const cxDizin = ortam.CODEX_HOME || p.join(ev, '.codex');
  const cxKurulu = platform !== 'win32' || Boolean(ortam.CODEX_HOME || aCx?.cihaz || aCx?.anahtar || varMi(cxDizin, fsMod) || varMi(kCx, fsMod));

  const aGm = okuAyar(KIMLIK.kopruDizini('gm', ev));
  const gmHesap = (typeof aGm?.cihaz === 'string' && aGm.cihaz.trim()) || `${onek}-GM`;

  const oc1Dizin = ortam.OPENCODE_KOPRU_DIZIN || KIMLIK.kopruDizini('oc', ev);
  const oc2Dizin = ortam.OPENCODE2_KOPRU_DIZIN || KIMLIK.kopruDizini('oc2', ev);
  const aOc1 = okuAyar(oc1Dizin);
  const aOc2 = okuAyar(oc2Dizin);
  const orDizin = ortam.OPENROUTER_KOPRU_DIZIN || KIMLIK.kopruDizini('or', ev);
  const aOr = okuAyar(orDizin);
  const yerelDizin = KIMLIK.kopruDizini('yerel', ev);
  const yerelAdi = { hesap: 'Mac-Yerel', dizin: yerelDizin, yalnizKurulu: true, yerel: true };
  const kendi = typeof secenek.kendi === 'boolean' ? secenek.kendi : KIMLIK.kendiPaketi();
  const orYuva = { hesap: (typeof aOr?.cihaz === 'string' && aOr.cihaz.trim()) || 'Mac-OR', dizin: orDizin, yalnizKurulu: true };

  const sonuc = {
    claude: [
      { hesap: (typeof a1?.cihaz === 'string' && a1.cihaz.trim()) || onek, dizin: c1Dizin, claudeJson: c1Json },
      { hesap: (typeof a2?.cihaz === 'string' && a2.cihaz.trim()) || `${onek}-2`, dizin: c2Dizin, claudeJson: c2Json },
    ],
    codex: cxKurulu ? { hesap: (typeof aCx?.cihaz === 'string' && aCx.cihaz.trim()) || `${onek}-CX`, dizin: cxDizin, ...(platform === 'win32' ? { yalnizKurulu: true } : {}) } : null,
    gemini: { hesap: gmHesap },
    // OpenCode yuvaları: Mac-OC Mac'te her zaman; Mac-OC2, Mac-OR (OpenRouter) ve Windows yuvaları yalnız köprü dizini
    // kuruluysa ölçülür.
    opencode: platform === 'win32'
      ? [
          { hesap: (typeof aOc1?.cihaz === 'string' && aOc1.cihaz.trim()) || 'Mac-OC', dizin: oc1Dizin, yalnizKurulu: true },
          { hesap: (typeof aOc2?.cihaz === 'string' && aOc2.cihaz.trim()) || 'Mac-OC2', dizin: oc2Dizin, yalnizKurulu: true },
          orYuva,
        ].filter(x => Boolean(okuAyar(x.dizin)?.anahtar || okuAyar(x.dizin)?.cihaz || varMi(p.join(x.dizin, 'opencode-sayac.json'), fsMod)))
      : [
          { hesap: (typeof aOc1?.cihaz === 'string' && aOc1.cihaz.trim()) || 'Mac-OC', dizin: oc1Dizin },
          { hesap: (typeof aOc2?.cihaz === 'string' && aOc2.cihaz.trim()) || 'Mac-OC2', dizin: oc2Dizin, yalnizKurulu: true },
          orYuva,
          ...(varMi(yerelDizin, fsMod) || okuAyar(yerelDizin)?.cihaz ? [yerelAdi] : []),
        ],
  };
  // Kural A + Madde 3: kendi kipinde tek Claude hesabı, ikinci OpenCode hesabı yok; adı belirsiz yuva (ayarında cihaz
  // yok) sabit adla uydurulmaz, ölçülmez.
  if (kendi) {
    sonuc.claude = sonuc.claude.slice(0, 1);
    sonuc.opencode = sonuc.opencode.filter(x => x.dizin !== oc2Dizin && okuAyar(x.dizin)?.cihaz);
    for (const x of sonuc.opencode) { const c = okuAyar(x.dizin)?.cihaz; if (typeof c === 'string' && c.trim()) x.hesap = c.trim(); }
    // Madde 4: Codex ve Gemini CLI hesabı kendi kipi yuva klasöründeki cihaz adıyla (türetilmiş işçi adı); yuva yoksa
    // Mac-CX / Mac-GM gibi sabit ad uydurulmaz. Claude ana yuvanın cihaz adıyla (yukarıda) okunur.
    const cxAd = typeof aCx?.cihaz === 'string' && aCx.cihaz.trim();
    sonuc.codex = cxAd ? { hesap: cxAd, dizin: cxDizin, ...(platform === 'win32' ? { yalnizKurulu: true } : {}) } : null;
    const gmAd = typeof aGm?.cihaz === 'string' && aGm.cihaz.trim();
    sonuc.gemini = gmAd ? { hesap: gmAd } : null;
  }
  return sonuc;
}

// Claude adayları: [{ kaynak, pencere, kapsam?, yuzde, sifirlanma, okunma }]. Girdiler ayrıştırılmış JSON (dosya
// okuma oku()'da), böylece testler sahte nesne verir.
function claudeAdaylari({ claudeJson, limitDosya, oranDosya } = {}) {
  const l = [];
  const ekle = (kaynak, pencere, kapsam, yuzde, sifirlanma, okunma) => {
    if (yuzde == null || !okunma) return;
    l.push({ kaynak, pencere, ...(kapsam ? { kapsam } : {}), yuzde: Math.round(yuzde), sifirlanma: zamanMs(sifirlanma), okunma });
  };
  const c = claudeJson?.cachedUsageUtilization;
  const u = c?.utilization;
  if (u && c.fetchedAtMs) {
    const k = 'claude.json', z = c.fetchedAtMs;
    ekle(k, '5s', null, sayi(u.five_hour?.utilization), u.five_hour?.resets_at, z);
    ekle(k, 'hafta', null, sayi(u.seven_day?.utilization), u.seven_day?.resets_at, z);
    const kapsamli = Array.isArray(u.limits) ? u.limits.filter(x => x?.kind === 'weekly_scoped') : [];
    for (const x of kapsamli) ekle(k, 'hafta', String(x.scope?.model?.display_name || x.scope?.model?.id || '?'), sayi(x.percent), x.resets_at, z);
    if (!kapsamli.length) {
      ekle(k, 'hafta', 'Opus', sayi(u.seven_day_opus?.utilization), u.seven_day_opus?.resets_at, z);
      ekle(k, 'hafta', 'Sonnet', sayi(u.seven_day_sonnet?.utilization), u.seven_day_sonnet?.resets_at, z);
    }
  }
  const r = limitDosya?.rate_limits;
  if (r && limitDosya.zaman) {
    ekle('durum-satiri', '5s', null, sayi(r.five_hour?.used_percentage), r.five_hour?.resets_at, limitDosya.zaman);
    ekle('durum-satiri', 'hafta', null, sayi(r.seven_day?.used_percentage), r.seven_day?.resets_at, limitDosya.zaman);
  }
  const p = oranDosya?.pencereler;
  if (p && oranDosya.zaman) {
    // Pencere başına ölçüm zamanı (limit.js oranKaydet önceki pencereyi kendi zamanıyla korur); eski dosyada üst düzey zaman.
    ekle('rate_limit_event', '5s', null, sayi(p.five_hour?.yuzde), p.five_hour?.sifirlanma, p.five_hour?.zaman || oranDosya.zaman);
    ekle('rate_limit_event', 'hafta', null, sayi(p.seven_day?.yuzde), p.seven_day?.sifirlanma, p.seven_day?.zaman || oranDosya.zaman);
  }
  return l;
}

// Ölçümü kayda çevirir: eskiyse ya da sıfırlanma geçmişse tahmini.
function kayit(hesap, a, simdi) {
  const gecti = a.sifirlanma != null && a.sifirlanma <= simdi;
  return {
    hesap, kaynak: a.kaynak, pencere: a.pencere, ...(a.kapsam ? { kapsam: a.kapsam } : {}),
    yuzde: gecti ? 0 : a.yuzde, sifirlanma: gecti ? null : a.sifirlanma, okunma: a.okunma,
    tahmini: gecti || simdi - a.okunma > ESKI_MS,
  };
}

// Pencere (+kapsam) başına en taze aday. 5 saatlik ve genel haftalık hiç yoksa hata kaydı.
function claudeKayitlari(hesap, adaylar, simdi = Date.now()) {
  const enYeni = new Map();
  for (const a of adaylar) {
    const anahtar = `${a.pencere}|${a.kapsam || ''}`;
    if (!enYeni.has(anahtar) || enYeni.get(anahtar).okunma < a.okunma) enYeni.set(anahtar, a);
  }
  const sonuc = [...enYeni.values()].map(a => kayit(hesap, a, simdi));
  for (const p of ['5s', 'hafta']) {
    if (!enYeni.has(`${p}|`)) sonuc.push({ hesap, pencere: p, hata: 'Yerel kaynaklarda bu pencerenin ölçümü yok (.claude.json önbelleği, durum satırı, rate_limit_event).' });
  }
  return sonuc;
}

const pencereAdi = dk => (dk === 300 ? '5s' : dk === 10080 ? 'hafta' : dk >= 40320 && dk <= 44640 ? 'ay' : `${dk}dk`);

// Codex günlük satırlarından son rate_limits'li token_count olayı → kayıtlar ya da null.
function codexAyristir(metin, hesap = 'Mac-CX', simdi = Date.now()) {
  const satirlar = String(metin || '').split('\n');
  for (let i = satirlar.length - 1; i >= 0; i--) {
    const s = satirlar[i];
    if (!s.includes('"rate_limits"')) continue;
    let o;
    try { o = JSON.parse(s); } catch { continue; }
    const r = o?.payload?.type === 'token_count' ? o.payload.rate_limits : null;
    if (!r) continue;
    const okunma = zamanMs(o.timestamp) || simdi;
    const l = [];
    for (const ad of ['primary', 'secondary']) {
      const w = r[ad];
      const yuzde = sayi(w?.used_percent);
      if (yuzde == null) continue;
      const dk = sayi(w.window_minutes);
      l.push(kayit(hesap, { kaynak: 'codex-gunluk', pencere: dk ? pencereAdi(dk) : ad, kapsam: ad, yuzde, sifirlanma: zamanMs(w.resets_at), okunma }, simdi));
    }
    if (l.length) return l;
  }
  return null;
}

// sessions/YYYY/MM/DD/rollout-*.jsonl: en yeni değişenden geriye.
function codexGunlukleri(dizin) {
  const l = [];
  const gez = (d, derinlik) => {
    let ad;
    try { ad = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ad) {
      const y = path.join(d, e.name);
      if (e.isDirectory() && derinlik < 4) gez(y, derinlik + 1);
      else if (e.isFile() && e.name.endsWith('.jsonl')) { try { l.push({ y, m: fs.statSync(y).mtimeMs }); } catch {} }
    }
  };
  gez(path.join(dizin, 'sessions'), 0);
  return l.sort((a, b) => b.m - a.m).map(x => x.y);
}

function kuyruk(dosya, bayt = KUYRUK_BAYT) {
  const fd = fs.openSync(dosya, 'r');
  try {
    const boy = fs.fstatSync(fd).size, n = Math.min(boy, bayt);
    const b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, boy - n);
    return b.toString('utf8');
  } finally { fs.closeSync(fd); }
}

function codexOku({ hesap, dizin, yalnizKurulu = false }, simdi, secenek = {}) {
  const fsMod = secenek.fs || fs;
  if (yalnizKurulu && !varMi(dizin, fsMod)) return [];
  for (const y of codexGunlukleri(fsYol(dizin, fsMod)).slice(0, AZAMI_GUNLUK)) {
    let r = null;
    try { r = codexAyristir(kuyruk(y), hesap, simdi); } catch {}
    if (r) return r;
  }
  const p = secenek.platform === 'win32' || /^[a-zA-Z]:[\\/]/.test(String(dizin)) ? path.win32 : path;
  return [{ hesap, hata: `Codex oturum günlüklerinde rate_limits bulunamadı (${p.join(dizin, 'sessions')}).` }];
}

// Gemini CLI (Mac-GM): kota okunamaz (model çağırmadan yerel bir ölçüm yok); tek kayıt, durum 'okunamadi' (bilinmiyor).
function geminiKayitlari(hesap = 'Mac-GM') {
  return [{ hesap, durum: 'okunamadi', hata: 'okunamadı', yuzde: null }];
}

// OpenCode (Mac-OC, Mac-OC2, Mac-OR) günlük istek sayacı: sağlayıcı başına günlük sayaç ve OpenRouter (1000/gün) yüzdesi.
// Her yuva kendi köprü dizinindeki opencode-sayac.json'u okur. yalnizKurulu: yuva kurulu değilse kayıt dönmez.
function opencodeOku({ hesap = 'Mac-OC', dizin, ayar: DisAyar, yalnizKurulu = false } = {}, simdi = Date.now(), secenek = {}) {
  const fsMod = secenek.fs || fs;
  const p = secenek.platform === 'win32' || /^[a-zA-Z]:[\\/]/.test(String(dizin || '')) ? path.win32 : path;
  const oc = require('./opencode-arka');
  const hedefDizin = dizin || KIMLIK.kopruDizini('oc');
  const dosyaAyar = jsonOku(p.join(hedefDizin, 'ayar.json'), fsMod);
  if (hesap === 'Mac-Yerel') {
    if (yalnizKurulu && !dosyaAyar?.cihaz && !varMi(hedefDizin, fsMod)) return [];
    return [{ hesap, kaynak: 'yerel', pencere: 'yerel', yuzde: 0, okunma: simdi, tahmini: false }];
  }
  if (yalnizKurulu && !DisAyar && !dosyaAyar?.anahtar && !dosyaAyar?.cihaz) return [];
  if (!DisAyar && !dosyaAyar && !varMi(hedefDizin, fsMod)) return [];
  const ayar = DisAyar || dosyaAyar || {};
  const sayac = oc.sayacOku(fsYol(hedefDizin, fsMod), simdi);
  const sinirlar = oc.sinirlarCoz(ayar);
  const orSinir = Number.isFinite(sinirlar.openrouter?.gunluk) ? sinirlar.openrouter.gunluk : 1000;
  const orGunluk = sayac.saglayicilar?.openrouter?.gunluk || 0;
  const saglayicilar = { openrouter: orGunluk };
  for (const [ad, k] of Object.entries(sayac.saglayicilar || {})) saglayicilar[ad] = k.gunluk || 0;
  const yuzde = orSinir > 0 ? Math.min(100, Math.round((orGunluk / orSinir) * 100)) : 0;
  const calisanDosya = jsonOku(p.join(hedefDizin, 'opencode-calisan.json'), fsMod);
  const calisanlar = Array.isArray(calisanDosya)
    ? calisanDosya.filter(x => x && x.id).map(x => ({ id: x.id, yuva: x.yuva || 'A', model: x.model || null }))
    : [];
  return [{
    hesap,
    kaynak: 'opencode-sayac',
    pencere: 'gun',
    yuzde,
    istekSayisi: orGunluk,
    toplamIstek: sayac.toplam || 0,
    ucretsizIstek: sayac.ucretsiz || 0,
    ucretliIstek: sayac.ucretli || 0,
    gunlukSinir: orSinir,
    saglayicilar,
    ...(sayac.modelIstekleri && Object.keys(sayac.modelIstekleri).length ? { modelIstekleri: sayac.modelIstekleri } : {}),
    ...(calisanlar.length ? { calisanlar } : {}),
    sonModel: sayac.sonModel || oc.modelZinciri(ayar)[0] || null,
    sifirlanma: oc.yarinGeceYarisi(simdi),
    okunma: sayac.guncellenme || simdi,
    tahmini: false,
  }];
}

// secenek: { hesaplar (varsayilanHesaplar biçimi), ev, ortam, platform, fs, simdi }.
async function oku(secenek = {}) {
  const simdi = secenek.simdi || Date.now();
  const fsMod = secenek.fs || fs;
  const platform = secenek.platform || (secenek.ev && /^[a-zA-Z]:[\\/]/.test(String(secenek.ev)) ? 'win32' : process.platform);
  const p = platform === 'win32' ? path.win32 : path;
  const h = secenek.hesaplar || varsayilanHesaplar(secenek.ev, secenek.ortam, { platform, fs: fsMod });
  const sonuc = [];
  for (const c of h.claude || []) {
    try {
      const cp = /^[a-zA-Z]:[\\/]/.test(String(c.dizin || '')) ? path.win32 : p;
      const adaylar = claudeAdaylari({
        claudeJson: jsonOku(c.claudeJson, fsMod),
        limitDosya: jsonOku(cp.join(c.dizin, 'kopru-limit.json'), fsMod),
        oranDosya: jsonOku(cp.join(c.dizin, 'kopru-oran.json'), fsMod),
      });
      sonuc.push(...claudeKayitlari(c.hesap, adaylar, simdi));
    } catch (e) { sonuc.push({ hesap: c.hesap, hata: e.message }); }
  }
  if (h.codex) {
    try { sonuc.push(...codexOku(h.codex, simdi, { fs: fsMod, platform })); } catch (e) { sonuc.push({ hesap: h.codex.hesap, hata: e.message }); }
  }
  if (h.gemini) sonuc.push(...geminiKayitlari(h.gemini.hesap));
  for (const o of [].concat(h.opencode || [])) {
    try { sonuc.push(...opencodeOku(o, simdi, { fs: fsMod, platform })); } catch (e) { sonuc.push({ hesap: o.hesap || 'Mac-OC', pencere: 'gun', hata: e.message }); }
  }
  return sonuc;
}

// kopru kota çıktısı: hizalı tablo (saatler İstanbul).
function tablo(kayitlar, simdi = Date.now()) {
  const saat = an => (an ? new Date(an).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–');
  const once = an => { const dk = Math.round((simdi - an) / 60000); return dk < 60 ? `${dk} dk önce` : dk < 2880 ? `${Math.round(dk / 60)} sa önce` : `${Math.round(dk / 1440)} gün önce`; };
  const satirlar = [['Hesap', 'Pencere', 'Kapsam', 'Yüzde', 'Sıfırlanma', 'Okunma', 'Kaynak', '']];
  for (const k of kayitlar) {
    if (k.durum === 'okunamadi' || k.hata === 'okunamadı') satirlar.push([k.hesap, k.pencere || '', '', '–', '', '', '', 'okunamadı']);
    else if (k.hata) satirlar.push([k.hesap, k.pencere || '', '', '?', '', '', '', `hata: ${k.hata}`]);
    else satirlar.push([k.hesap, k.pencere, k.kapsam || '', `%${k.yuzde}`, saat(k.sifirlanma), once(k.okunma), k.kaynak, k.tahmini ? 'tahmini' : '']);
  }
  const gen = satirlar[0].map((_, i) => Math.max(...satirlar.map(s => s[i].length)));
  return satirlar.map(s => s.map((h, i) => h.padEnd(gen[i])).join('  ').trimEnd()).join('\n');
}

module.exports = { oku, tablo, claudeAdaylari, claudeKayitlari, codexAyristir, codexGunlukleri, codexOku, geminiKayitlari, opencodeOku, varsayilanHesaplar, pencereAdi, ESKI_MS };

