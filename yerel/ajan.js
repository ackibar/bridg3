// VS Code eklentisi olmayan işçi yuvaları (Codex, Gemini CLI, OpenCode, Gemini API, terminal Claude): görev ve dosya
// akışını servis yürütür. Gelen dosyalar indirilir; gelen görev için masaüstünde Başlat / Reddet sorulur.
// Başlat → yuvanın başlatıcısı (servis.js ajanTuru: codexteBaslat, gm-baslat.js, opencode-arka.js, ga-baslat.js, terminaldeBaslat).

const sohbetDevam = require('./sohbet-devam');
const { spawn } = require('child_process');
const { Istemci, gorevIstemi } = require('../mcp/istemci');
const limit = require('./limit');
const yerelGorev = require('../mcp/yerel-gorev');
const gorevOnay = require('./gorev-onay');

const SORU_SURESI_SN = 600;
// Yuva türünün okunur adı (rapor metinleri); bilinmeyen tür Claude'dur.
const TUR_ADI = { codex: 'Codex', opencode: 'OpenCode', gemini: 'Gemini CLI', 'gemini-api': 'Gemini API' };
const durumlar = new Map(); // dizin → { since, soruluyor:Set, gorevler:Set }

// Yedek pencere (osascript / MessageBox): yalnız Bridg3 kapalıyken açılır (gorev-onay.js). Döner: { sonuc: Promise<'basla' | 'reddet' | ''>, iptal() }.
// Normal yol Bridg3 açılır bildirimi ve telefondur; servis launchd altında çalıştığı için bu pencere çoğu zaman görünmez.
function pencere(g, { baslat = spawn, platform = process.platform } = {}) {
  const ozet = `${g.kimden} → ${g.kime}: ${g.baslik}\n\n${String(g.metin).slice(0, 700)}`;
  let c = null, ham = '', coz;
  const sonuc = new Promise(r => { coz = r; });
  const bitir = ciktiyi => coz(ciktiyi);
  if (platform === 'darwin') {
    const betik = `on run argv
  set r to display dialog (item 1 of argv) with title "Cihaz Köprüsü — " & (item 2 of argv) buttons {"Reddet", "Başlat"} default button "Başlat" giving up after ${SORU_SURESI_SN}
  if gave up of r then return ""
  return button returned of r
end run`;
    c = baslat('osascript', ['-e', betik, ozet, g.kime], { stdio: ['ignore', 'pipe', 'ignore'] });
    c.stdout.on('data', d => { ham += d; });
    c.on('close', () => { const t = ham.trim(); bitir(t === 'Başlat' ? 'basla' : t === 'Reddet' ? 'reddet' : ''); });
  } else if (platform === 'win32') {
    // Cevap ASCII döner: PowerShell çıktısında "ş" kod sayfasıyla bozulup ret sayılıyordu.
    const ps = `Add-Type -AssemblyName PresentationFramework; $r=[System.Windows.MessageBox]::Show($env:KOPRU_SORU,$env:KOPRU_BASLIK,'YesNo','Question'); if($r -eq 'Yes'){'BASLA'}else{'RED'}`;
    c = baslat('powershell.exe', ['-NoProfile', '-Command', ps], { env: { ...process.env, KOPRU_SORU: `${ozet}\n\nBaşlatılsın mı?`, KOPRU_BASLIK: `Cihaz Köprüsü — ${g.kime}` }, stdio: ['ignore', 'pipe', 'ignore'] });
    c.stdout.on('data', d => { ham += d; });
    c.on('close', () => { const t = ham.trim(); bitir(t === 'BASLA' ? 'basla' : t === 'RED' ? 'reddet' : ''); });
  } else bitir('');
  c?.on('error', () => bitir(''));
  return { sonuc, iptal() { try { c?.kill(); } catch {} bitir(''); } };
}

// Görev başlatma onayı (gorev-onay.js): Bridg3 kartı + telefon + (Bridg3 kapalıysa) yedek pencere; ilk cevap kazanır.
// İstekler servisin ana köprü dizinine bırakılır (Bridg3 orayı izler); onayDizini verilmezse yuvanın kendi dizini (test).
let onayDizini = null;
const pencereGosterilen = new Set(); // yedek pencere görev başına bir kez (cevapsız kalıp yeniden sorulunca tekrar açılmaz)
function sinirla(kume, sinir = 500) {
  while (kume.size > sinir) kume.delete(kume.keys().next().value);
}
function onayDizinAyarla(d) { onayDizini = d || null; }
// ayar.onay_sure_sn: tek soruşta beklenen süre (varsayılan 600); dolunca istek ve telefon kaydı yerinde kalır, sonraki turda yeniden bağlanılır.
function onayIste(dizin, ayar, k, g, gunluk, secenek = {}) {
  sinirla(pencereGosterilen);
  return gorevOnay.sor({ dizin: onayDizini || dizin, imzaDizini: dizin, istemci: k, g, pencere, bildirilen: pencereGosterilen,
    gorevDurumu: () => k.gorev(g.id).then(x => x?.durum ?? null), gunluk: (...p) => gunluk(dizin, ...p),
    ...(Number(ayar?.onay_sure_sn) > 0 ? { sureMs: Number(ayar.onay_sure_sn) * 1000 } : {}), ...secenek });
}

// baslatEki (kendi kipi, kural E1): () → { abonelik, sinir } | null; "basladi" isteğine eklenir. Sunucu hesabı dolu bulursa
// (409 abonelik_dolu) görev bekliyor kalır: hesapDolu(g) ertelemeyi yapar, oturum açılmaz.
async function gorevSor(dizin, ayar, k, g, gunluk, otomatik, baslat, { baslatEki = null, hesapDolu = null } = {}) {
  const cevap = otomatik ? 'basla' : await onayIste(dizin, ayar, k, g, gunluk);
  if (cevap === 'artik') return gunluk(dizin, 'görev artık bekliyor değil', g.id);
  if (!cevap) {
    // Cevapsız: görev düşmez; onay Bridg3'te ve telefonda durur, sonraki turda aynı isteğe yeniden bağlanılır.
    durumlar.get(dizin)?.gorevler.delete(g.id);
    return gunluk(dizin, 'görev onay bekliyor', g.id);
  }
  const guncel = await k.gorev(g.id).catch(() => g);
  if (guncel.durum !== 'bekliyor') return gunluk(dizin, 'görev artık bekliyor değil', g.id, guncel.durum);
  if (cevap === 'reddet') { await k.gorevGuncelle(g.id, 'reddedildi', `Kullanıcı ${TUR_ADI[ayar.tur] || 'Claude'} cihazında reddetti.`); return gunluk(dizin, 'görev reddedildi', g.id); }
  // Görevin ekleri önceden indirildi (aşağıdaki dosya döngüsü); yolları istemle birlikte verilir.
  const d = durumlar.get(dizin);
  const ekler = [...d.indirilen.entries()].filter(([, f]) => f.gorev === g.id).map(([yol]) => yol);
  const ek = typeof baslatEki === 'function' ? baslatEki() : null;
  try {
    await k.gorevGuncelle(g.id, 'basladi', `Arka planda ${TUR_ADI[ayar.tur] || 'Claude'} oturumu açıldı.`, ek || undefined);
  } catch (e) {
    if (e?.kod === 'abonelik_dolu' && typeof hesapDolu === 'function') return hesapDolu(g, e);
    throw e;
  }
  baslat(dizin, ayar, g, gorevIstemi(g, ekler, g.kutuphane ? await k.kutuphaneMetinleri(g.kutuphane, g) : null));
  gunluk(dizin, 'görev başladı', g.id);
}

function durumu(dizin) {
  if (!durumlar.has(dizin)) durumlar.set(dizin, { since: 0, soruluyor: new Set(), gorevler: new Set(), indirilen: new Map() });
  return durumlar.get(dizin);
}

// Doğrudan aktarımla (yerel/dogrudan.js) gelen dosya: R2'den inenler gibi görev ekleri listesine girer.
function dosyaGeldi(dizin, yol, f) { const d = durumu(dizin); d.indirilen.set(yol, f); sinirla(d.indirilen); }

// Servis döngüsünden her turda çağrılır.
// baslat: görevi başlatan işlev (zorunlu; Claude işçisi servis.js terminaldeBaslat, Codex işçisi codexteBaslat, Gemini CLI
// gm-baslat.js ...). Soru ve onay akışı hepsinde aynı; oturum sınırı bekletmesi Claude'a özgüdür.
// indi: inen her dosyadan sonra (dizin, yol) ile çağrılır (Premiere paketi denetimi, bkz. servis.js).
// yerel: hızlı yerel tur (yerel dosya izlemesinden); sunucuya gitmez, yalnız Mac içi görevlere bakar.
// kapi (kendi kipi, yerel/kural-e.js): (g, bekleyen) → null ya da { neden, ms, ret? }. Engelli görev başlamaz:
// ms sonra yeniden bakılmak üzere ertelenir (bekliyor kalır), ret ise reddedilir. basladi: görev başlatılırken (g).
// baslatEki: kendi kipinde "basladi" isteğine kural E1 alanları (servis.js guvenliSecenek). kapi üçüncü bağımsız değişken
// olarak sunucu durumunu (r: abonelikIsleri) alır.
async function tur(dizin, ayar, gunluk, baslat, indi, { yerel = false, kapi = null, basladi = null, baslatEki = null } = {}) {
  if (typeof baslat !== 'function') return;
  const baslatici = typeof basladi === 'function' ? (d0, a0, g0, i0) => { try { basladi(g0); } catch {} return baslat(d0, a0, g0, i0); } : baslat;
  const d = durumu(dizin);
  const k = new Istemci(ayar, dizin);
  k.yerelModu = yerel;
  const r = await k.durum(Math.max(0, d.since - 5000));
  // Sunucuya gidilmediyse (yerel tur, sunucu kapalı) since ilerlemez: sunucu görevleri dönüşte kaçmaz.
  if (!r.cevrimdisi) d.since = r.simdi;
  for (const f of r.dosyalar) {
    if (f.kime !== ayar.cihaz || f.durum !== 'bekliyor') continue;
    try { const yol = await k.dosyaIndir(f); d.indirilen.set(yol, f); sinirla(d.indirilen); gunluk(dizin, 'dosya alındı', f.ad); indi?.(dizin, yol); }
    catch (e) { gunluk(dizin, 'dosya indirilemedi', f.ad, e.message); }
  }
  const basla = (g, otomatik) => {
    sohbetDevam.hazirla(g); // sohbetin sonraki mesajı: "[[bridg3-devam:…]]" işareti → g.devam
    d.soruluyor.add(g.id);
    // Bu işaret süreç ömrüyle sınırlıdır. Eski servisin bildirilen.json kaydı,
    // yeni servisin görevi yeniden ele almasını engellememelidir.
    d.gorevler.add(g.id);
    sinirla(d.gorevler);
    gorevSor(dizin, ayar, k, g, gunluk, otomatik, baslatici, { baslatEki, hesapDolu }).catch(e => gunluk(dizin, 'işçi görevi', g.id, e.message)).finally(() => d.soruluyor.delete(g.id));
  };
  // Claude işçisinin hesabı oturum sınırındaysa (limit.js) görev başlatılmaz: ertelenen.json'a yazılır ve
  // sıfırlanınca aşağıda yeniden denenir. ayar.limit_yeniden_dene: false ise beklenmez (eski davranış).
  const bekle = ayar.tur !== 'codex' && ayar.tur !== 'opencode' && limit.yenidenDenensin(ayar);
  const dolu = bekle ? limit.doluOku(ayar) : null;
  // Kapılı yuvada (kendi kipi) ertelenen görevler her yuva türünde izlenir; Claude'a özgü "hesap dolu" okuması değişmez.
  const ertelemeli = bekle || (typeof kapi === 'function' && limit.yenidenDenensin(ayar));
  const engelle = async (g, e, onceki = {}) => {
    if (e.ret) {
      d.gorevler.add(g.id); sinirla(d.gorevler);
      await k.gorevGuncelle(g.id, 'reddedildi', e.neden).catch(() => {});
      return gunluk(dizin, 'görev reddedildi', g.id, e.neden);
    }
    limit.ertele(dizin, g.id, Date.now() + (Number(e.ms) > 0 ? Number(e.ms) : 60000), { ...onceki, kapi: true });
    gunluk(dizin, 'görev bekletiliyor', g.id, e.neden);
  };
  // Kural E1: başka bilgisayar aynı hesapla arada başlatmışsa sunucu "basladi"yı reddeder; onaylanmış görev onaysız
  // yeniden denenmek üzere ertelenir (ertelemesiz yuvada bir sonraki turda yeniden ele alınır).
  const hesapDolu = (g, e) => {
    d.gorevler.delete(g.id);
    if (ertelemeli) limit.ertele(dizin, g.id, Date.now() + 60000, { kapi: true, onayli: true });
    gunluk(dizin, 'görev bekletiliyor', g.id, e?.message || 'abonelik hesabı dolu');
  };
  const kapiSor = g => (typeof kapi === 'function' ? kapi(g, d.soruluyor.size, r) : null);
  for (const g of r.gorevler) {
    if (g.kime !== ayar.cihaz || g.durum !== 'bekliyor' || d.soruluyor.has(g.id)) continue;
    // Ekli Mac içi görev: ekler hazır ve inmiş olmadan başlamaz (mcp/yerel-gorev.js ekHazirMi); süre aşımında eksiz başlar.
    if (g.ek_sayi && !yerelGorev.ekHazirMi(g, [...d.indirilen.values()].filter(f => f.gorev === g.id).length)) continue;
    if (ertelemeli && limit.ertelenenler(dizin)[g.id]) continue;
    if (d.gorevler.has(g.id)) continue;
    if (dolu) { limit.ertele(dizin, g.id, dolu.sifirlanma); gunluk(dizin, 'hesap oturum sınırında, görev bekletiliyor', g.id, limit.saatMetni(dolu.sifirlanma)); continue; }
    const engel = kapiSor(g);
    if (engel) { await engelle(g, engel); continue; }
    basla(g, await k.otomatikMi(g, r));
  }
  // Durum yoklaması yalnız değişen görevleri getirir; sırası gelen ertelenmiş görev kimliğiyle okunur.
  if (ertelemeli && !dolu) {
    for (const [id, kayit] of Object.entries(limit.ertelenenler(dizin))) {
      if (kayit.sifirlanma > Date.now() || d.soruluyor.has(id)) continue;
      const g = await k.gorev(id).catch(() => null);
      if (!g) { if (Date.now() - kayit.zaman > 7 * 86400000) limit.erteleKaldir(dizin, id); continue; } // ağ hatası: sonraki turda
      limit.erteleKaldir(dizin, id);
      if (g.kime !== ayar.cihaz || g.durum !== 'bekliyor') { gunluk(dizin, 'ertelenen görev artık bekliyor değil', id, g.durum); continue; }
      const engel = kapiSor(g);
      if (engel) { await engelle(g, engel, kayit); continue; }
      gunluk(dizin, 'oturum sınırı geçti, görev yeniden deneniyor', id);
      basla({ ...g, onceki: kayit }, kayit.yarida || kayit.onayli ? true : await k.otomatikMi(g, r));
    }
  }
}

module.exports = { tur, dosyaGeldi, onayDizinAyarla, onayIste, pencere, TUR_ADI };
