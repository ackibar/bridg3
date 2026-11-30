// Mac'teki VS Code eklentileriyle köprü:
// - Önbellek Bekçisi: açık oturumların önbellek geri sayımı ve bağlam
//   boyutu (sessiz veri; uyarı/bildirim yok) ve bekci.json anahtarlarının telefondan değiştirilmesi.
// - Claude Ekip: ekipler.json (yönetici/işçi) telefonda görünür ve düzenlenir.
// Eklentilerin dosya biçimleri kendi kaynaklarından alınmıştır; dosya yoksa o bölüm boş kalır.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const limit = require('./limit');

const claudeDizini = ayar => ayar.claude_dizin || path.join(os.homedir(), '.claude');
const bekciDizini = ayar => path.join(claudeDizini(ayar), 'onbellek-bekcisi');
// Claude Ekip yalnız ~/.claude'u okur (EKIP_CLAUDE_DIR verilmedikçe).
const ekipDosyasi = ayar => path.join(claudeDizini(ayar), 'claude-ekip', 'ekipler.json');

function jsonOku(dosya, varsayilan = null) {
  try { return JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch { return varsayilan; }
}

function atomikYaz(dosya, veri) {
  fs.mkdirSync(path.dirname(dosya), { recursive: true, mode: 0o700 });
  const gecici = `${dosya}.${process.pid}.tmp`;
  fs.writeFileSync(gecici, JSON.stringify(veri, null, 2), { mode: 0o600 });
  fs.renameSync(gecici, dosya);
}

// VS Code kullanıcı ayarlarından Önbellek Bekçisi değerleri (JSONC; okunamazsa varsayılanlar).
function bekciAyarlari() {
  const v = { ttlDakika: 60, uyariDakika: 50, bostaMinBaglam: 150000, sikistirmaTalimati: '' };
  try {
    const ham = fs.readFileSync(path.join(os.homedir(), 'Library/Application Support/Code/User/settings.json'), 'utf8');
    const temiz = ham.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, s) => s || '').replace(/,(\s*[}\]])/g, '$1');
    const a = JSON.parse(temiz);
    for (const k of Object.keys(v)) if (a[`onbellekBekcisi.${k}`] != null) v[k] = a[`onbellekBekcisi.${k}`];
  } catch {}
  return v;
}

// Çalışan Claude Code oturumları (<claude>/sessions/<pid>.json, süreç yaşıyorsa).
function canliOturumlar(ayar) {
  const kok = path.join(claudeDizini(ayar), 'sessions');
  let dosyalar = [];
  try { dosyalar = fs.readdirSync(kok).filter(f => /^\d+\.json$/.test(f)); } catch { return []; }
  const sonuc = [];
  for (const f of dosyalar) {
    const o = jsonOku(path.join(kok, f));
    if (!o?.sessionId || !o.pid) continue;
    try { process.kill(o.pid, 0); } catch { continue; }
    sonuc.push({ id: o.sessionId, durum: o.status === 'busy' ? 'calisiyor' : 'bosta', ad: o.name || null, cwd: o.cwd || null, giris: o.entrypoint || null });
  }
  return sonuc;
}

const kayitYolu = new Map(); // oturum → transcript dosyası
function sinirla(harita, sinir = 500) {
  while (harita.size > sinir) harita.delete(harita.keys().next().value);
}
function kayitBul(ayar, oturum) {
  if (kayitYolu.has(oturum) && fs.existsSync(kayitYolu.get(oturum))) return kayitYolu.get(oturum);
  const kok = path.join(claudeDizini(ayar), 'projects');
  try {
    for (const p of fs.readdirSync(kok)) {
      const f = path.join(kok, p, `${oturum}.jsonl`);
      if (fs.existsSync(f)) { kayitYolu.set(oturum, f); sinirla(kayitYolu); return f; }
    }
  } catch {}
  return null;
}

// Son ana asistan yanıtının zamanı ve bağlam boyutu (önbelleğe giren toplam girdi).
// Dosya {boyut, mtime} değişmedikçe son 512 KB yeniden okunmaz.
const durumBellek = new Map();
function onbellekDurumu(dosya, onbellek = durumBellek) {
  const st = fs.statSync(dosya);
  const b0 = onbellek.get(dosya);
  if (b0 && b0.boyut === st.size && b0.mtime === st.mtimeMs) return b0.deger;
  const n = Math.min(st.size, 512 * 1024);
  const fd = fs.openSync(dosya, 'r');
  const b = Buffer.alloc(n);
  fs.readSync(fd, b, 0, n, st.size - n);
  fs.closeSync(fd);
  const satirlar = b.toString('utf8').split('\n');
  let deger = null;
  for (let i = satirlar.length - 1; i >= 0; i--) {
    if (!satirlar[i].includes('"usage"')) continue;
    let o;
    try { o = JSON.parse(satirlar[i]); } catch { continue; }
    const u = o.message?.usage;
    if (o.type !== 'assistant' || o.isSidechain || !u) continue;
    deger = { son: Date.parse(o.timestamp) || st.mtimeMs, baglam: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0) };
    break;
  }
  onbellek.set(dosya, { boyut: st.size, mtime: st.mtimeMs, deger });
  sinirla(onbellek);
  return deger;
}

// Tasarruf bildirimleri (önbellek soğuyor/soğudu, bekçi engellemeleri, *.soguk blokları, %85 kullanım limiti) KALDIRILDI
// (kullanıcı kararı 26 Eki: token tasarrufu telefona da masaüstüne de bildirim göndermez). Ölçümler /eklenti verisiyle sessizce gider.

// Bir köprü kimliği için eklenti izleyicisi. bildir(yol, govde) sunucuya POST yapar.
// Hesabın kullanım limitleri (5 saatlik ve haftalık). Kaynaklar (her pencere için en yenisi):
// - .claude.json → cachedUsageUtilization: Claude Code yalnız ara sıra çeker (saatlerce eski kalabilir).
// - kopru-limit.json: durum satırı komutu yazar (bkz. durum-satiri.js), yalnız terminaldeki etkileşimli oturumda
//   (VS Code eklentisindeki oturum statusLine çalıştırmaz: o hesapta bu dosya hiç oluşmayabilir).
// - kopru-oran.json: köprünün başlattığı claude -p'nin rate_limit_event'i (bkz. limit.js); yalnız görev çalışırken
//   ve kullanım yüzdesi ya da durum değişince gelir. utilization kesirdir, sınırda 1'i aşar.
// Her pencere ölçüm zamanıyla gider; eskiyse ya da sıfırlanma geçmişse alıcı (istemci.js doluluk) "bilinmiyor" sayar.
// Oturum sınıra takıldıysa dolu: { sifirlanma } eklenir (limit.js). Döner: { zaman, bes, yedi, hesap, dolu } ya da null.
function kullanim(ayar, simdi = Date.now()) {
  const zamanMs = v => (v == null ? null : typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v) || null);
  const pencere = (w, alan, zaman) => (w && w[alan] != null ? { yuzde: Math.round(w[alan]), sifirlanma: zamanMs(w.resets_at), zaman } : null);
  const adaylar = [];
  const ad = ayar.claude_dizin ? path.join(ayar.claude_dizin, '.claude.json') : path.join(os.homedir(), '.claude.json');
  const cj = jsonOku(ad);
  const c = cj?.cachedUsageUtilization;
  if (c?.utilization && c.fetchedAtMs) adaylar.push({ bes: pencere(c.utilization.five_hour, 'utilization', c.fetchedAtMs), yedi: pencere(c.utilization.seven_day, 'utilization', c.fetchedAtMs) });
  const s = jsonOku(path.join(claudeDizini(ayar), 'kopru-limit.json'));
  if (s?.rate_limits && s.zaman) adaylar.push({ bes: pencere(s.rate_limits.five_hour, 'used_percentage', s.zaman), yedi: pencere(s.rate_limits.seven_day, 'used_percentage', s.zaman) });
  const o = limit.oranOku(ayar);
  if (o?.zaman && o.pencereler) {
    const p = w => (w ? { yuzde: w.yuzde, sifirlanma: w.sifirlanma, zaman: w.zaman || o.zaman } : null); // pencere başına zaman (limit.js)
    adaylar.push({ bes: p(o.pencereler.five_hour), yedi: p(o.pencereler.seven_day) });
  }
  const enYeni = alan => adaylar.map(a => a[alan]).filter(Boolean).sort((x, y) => y.zaman - x.zaman)[0] || null;
  const sonuc = { bes: enYeni('bes'), yedi: enYeni('yedi') };
  sonuc.zaman = Math.max(sonuc.bes?.zaman || 0, sonuc.yedi?.zaman || 0) || null;
  const dolu = limit.doluOku(ayar, simdi);
  if (dolu) sonuc.dolu = { sifirlanma: dolu.sifirlanma, zaman: dolu.zaman };
  // Aynı Claude hesabını kullanan cihazları ayırt etmek için hesap kimliğinin kısa özeti (kimliğin kendisi gitmez).
  const hesap = cj?.oauthAccount?.accountUuid;
  if (hesap) sonuc.hesap = crypto.createHash('sha256').update(`bridg3-hesap\n${hesap}`).digest('hex').slice(0, 12);
  return sonuc.zaman || sonuc.dolu || sonuc.hesap ? sonuc : null;
}

// Telefondan yeni oturum açılabilecek klasörler: ev dizininin iki seviyesine kadar alt klasörleri
// (gizli, sistem ve bağımlılık klasörleri hariç). 10 dakikada bir yenilenir.
const ATLANAN_KLASOR = new Set(['Library', 'Applications', 'Pictures', 'Music', 'Movies', 'Public', 'node_modules', 'Kopru-Gelen', 'Kopru-Gelen-2']);
let klasorOnbellek = { zaman: 0, liste: [] };
function klasorListesi() {
  if (Date.now() - klasorOnbellek.zaman < 10 * 60000) return klasorOnbellek.liste;
  const ev = os.homedir(), liste = [];
  const alt = d => { try { return fs.readdirSync(d, { withFileTypes: true }).filter(x => x.isDirectory() && !x.name.startsWith('.') && !ATLANAN_KLASOR.has(x.name)).map(x => path.join(d, x.name)); } catch { return []; } };
  for (const a of alt(ev)) { liste.push(a); for (const b of alt(a).slice(0, 60)) liste.push(b); }
  klasorOnbellek = { zaman: Date.now(), liste: liste.slice(0, 400) };
  return klasorOnbellek.liste;
}

function baslat(ayar, bildir, gunluk) {
  let sonVeri = '', sonGonderim = 0;

  function tara() {
    const ba = bekciAyarlari();
    const canli = canliOturumlar(ayar);
    const onbellek = {};
    for (const o of canli) {
      const f = kayitBul(ayar, o.id);
      if (!f) continue;
      let d;
      try { d = onbellekDurumu(f); } catch {}
      if (!d) continue;
      onbellek[o.id] = d;
    }
    const bekci = jsonOku(path.join(bekciDizini(ayar), 'bekci.json'));
    const ekipVar = fs.existsSync(path.dirname(ekipDosyasi(ayar))) || claudeDizini(ayar) === path.join(os.homedir(), '.claude');
    const veri = {
      canli, onbellek, ttl: ba.ttlDakika,
      bekci: bekci || null,
      ekipler: ekipVar ? (jsonOku(ekipDosyasi(ayar), { ekipler: [] }).ekipler || []) : null,
      kullanim: kullanim(ayar),
      klasorler: klasorListesi(),
    };
    // Önbellek zamanları dakikada bir değişmez; yalnız değişince ya da 5 dk'da bir gönderilir.
    const ham = JSON.stringify(veri);
    if (ham !== sonVeri || Date.now() - sonGonderim > 5 * 60000) {
      sonVeri = ham; sonGonderim = Date.now();
      Promise.resolve(bildir('/eklenti', { veri })).then(r => { if (!r) sonVeri = ''; }); // başarısızsa sonra yeniden
    }
  }

  const calis = f => () => { try { f(); } catch (e) { gunluk('eklenti', e.message); } };
  setInterval(calis(tara), 60000).unref?.(); // dosya değişimini fs.watch yakalar; yoklama yalnız yedek
  setTimeout(calis(tara), 2000).unref?.();
  // Ekip ya da oturum değişince hemen yenilenir.
  for (const d of [path.join(claudeDizini(ayar), 'sessions'), path.dirname(ekipDosyasi(ayar))]) {
    try { fs.watch(d, () => { clearTimeout(baslat.z); baslat.z = setTimeout(calis(tara), 500); }); } catch {}
  }
  return { tara: calis(tara) };
}

// Telefondan gelen eklenti işlemi (sunucuda doğrulanmış).
function uygula(ayar, islem) {
  if (islem.islem === 'bekci') {
    const dosya = path.join(bekciDizini(ayar), 'bekci.json');
    if (!fs.existsSync(dosya)) throw new Error('Önbellek Bekçisi bu hesapta kurulu değil.');
    atomikYaz(dosya, { ...jsonOku(dosya, {}), [islem.anahtar]: islem.deger });
    return `${islem.anahtar} = ${islem.deger}`;
  }
  if (islem.islem === 'ekip') {
    const dosya = ekipDosyasi(ayar);
    const tum = jsonOku(dosya, { ekipler: [] });
    const ekipler = Array.isArray(tum?.ekipler) ? tum.ekipler : [];
    for (const e of ekipler) if (e && !Array.isArray(e.uyeler)) e.uyeler = []; // bozuk kayıt çökertmesin
    const cikar = id => { for (const e of ekipler) { if (e.yonetici === id) e.yonetici = null; e.uyeler = e.uyeler.filter(u => u.id !== id); } };
    const ekip = ekipler.find(e => e.id === islem.ekip);
    const { alt, oturum } = islem;
    if (!['yeni', 'cikar', 'ad', 'sil', 'yonetici', 'ekle', 'rol'].includes(alt)) throw new Error(`bilinmeyen ekip işlemi: ${alt}`);
    if (alt === 'yeni') {
      if (oturum) cikar(oturum);
      ekipler.push({ id: crypto.randomUUID(), ad: islem.ad || 'Yeni ekip', yonetici: oturum || null, uyeler: [] });
    } else if (alt === 'cikar') {
      if (!oturum) throw new Error('oturum gerekli');
      cikar(oturum);
    } else {
      if (!ekip) throw new Error('Ekip bulunamadı.');
      if (alt === 'ad') ekip.ad = islem.ad || ekip.ad;
      else if (alt === 'sil') ekipler.splice(ekipler.indexOf(ekip), 1);
      else if (!oturum) throw new Error('oturum gerekli');
      else if (alt === 'yonetici') {
        cikar(oturum);
        if (ekip.yonetici) ekip.uyeler.unshift({ id: ekip.yonetici }); // eski yönetici işçiye iner
        ekip.yonetici = oturum;
      } else if (alt === 'ekle') {
        cikar(oturum);
        ekip.uyeler.push(islem.rol ? { id: oturum, rol: islem.rol } : { id: oturum });
      } else if (alt === 'rol') {
        const u = ekip.uyeler.find(x => x.id === oturum);
        if (!u) throw new Error('Üye bulunamadı.');
        if (islem.rol) u.rol = islem.rol; else delete u.rol;
      }
    }
    atomikYaz(dosya, { ...(tum && typeof tum === 'object' ? tum : {}), ekipler }); // öbür alanlar korunur
    return `ekip: ${alt}`;
  }
  throw new Error(`bilinmeyen eklenti işlemi: ${islem.islem}`);
}

// Sıkıştırma istemi: bekçinin VS Code'daki talimatıyla /compact.
const sikistirmaIstemi = () => `/compact ${bekciAyarlari().sikistirmaTalimati || ''}`.trim();

module.exports = { kullanim, baslat, uygula, sikistirmaIstemi, canliOturumlar, kayitBul, onbellekDurumu };
