// Oturum dizini: her oturum için ücretsiz bir OpenCode modeliyle 1-2 cümlelik özet ve 5-12 anahtar kelime.
// Kayıt makine başına ~/.cihaz-koprusu/oturum-dizini.json (atomik yazma): oturum kimliği → { ozet, kelimeler,
// boyut, zaman }. Yalnız biten ya da 10 dakikadır sessiz oturumlar üretilir; döküm %30'dan çok büyüdüyse yeniden
// üretilir. Model zinciri ortak/modeller.json'daki ücretsiz OpenCode listesidir; hepsi hata verirse sessizce atlanır
// ve sonraki turda yeniden denenir. Gizli değerler modele gitmeden yerel/maske.js ile maskelenir.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { cevir } = require('./motor');
const { katla, parcaCikar } = require('./oturum-ara');
const kelimeler = q => katla(q).split(/\s+/).filter(Boolean);
const { maskeleMetin } = require('../../yerel/maske');

const DOSYA = 'oturum-dizini.json';
const SESSIZ_MS = 10 * 60 * 1000;
const BUYUME_ORANI = 1.3;
const AZAMI_GIRDI = 6000;
const AZAMI_KAYIT = 2000;
const BAS_OKUMA = 96 * 1024;
const SON_OKUMA = 256 * 1024;
const ZAMAN_ASIMI = 120 * 1000;
const YENIDEN_DENEME_MS = 30 * 60 * 1000;
// Yeni/değişen oturum yoksa hiç modele gidilmez; tur seyrek ve tur başına en çok 2 oturum işlenir.
const ARALIK_MS = 5 * 60 * 1000;
const ILK_TUR_MS = 60 * 1000;
const TURDA_AZAMI = 2;

const ISTEM = [
  'Sen bir oturum dizini üreticisisin. Aşağıdaki konuşma dökümünden 1-2 cümlelik kısa bir özet ve 5-12 anahtar kelime çıkar.',
  'Yanıtı YALNIZ şu JSON biçiminde ver: {"baslik":"3-6 kelimelik kısa başlık","ozet":"...","kelimeler":["...","..."]}',
  'Başlık konunun adı gibi olsun (ilk mesajı kopyalama; tırnak, köşeli parantez, nokta kullanma).',
  'Kelimeler Türkçe olmalı; konuşmada geçen özel adları, kişi, yer, ürün ve dosya adlarını da ekle. Yeni bilgi uydurma.',
  'Özet kısa ve doğal olsun; kod, komut ya da gizli değer yazma.',
].join('\n');

// Yalnız ücretsiz modeller: liste ortak/modeller.json'dan gelse de ücretli olan (ucretsizModelMi değil) elenir.
function ucretsizModeller() {
  try {
    const arka = require('../../yerel/opencode-arka');
    return arka.UCRETSIZ_MODELLER.filter(m => arka.ucretsizModelMi(m));
  } catch {}
  try {
    return require('../../ortak/modeller.json').opencode.modeller.map(m => m[0]).filter(m => /[:-]free$/.test(m));
  } catch {}
  return [];
}

// Oturum boyutu: liste satırında yoksa (CLI kayıtları) dosyadan okunur; büyüme ölçüsü buna dayanır.
function boyutu(o) {
  const b = Number(o?.boyut);
  if (b > 0) return b;
  try { return fs.statSync(o.dosya).size; } catch { return 0; }
}

function kisalt(s, n) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
}

function parcaOku(dosya, konum, uzunluk) {
  const fd = fs.openSync(dosya, 'r');
  try {
    const b = Buffer.alloc(uzunluk);
    const n = fs.readSync(fd, b, 0, uzunluk, konum);
    return b.subarray(0, n).toString('utf8');
  } finally { fs.closeSync(fd); }
}

function metinler(ham) {
  const r = [];
  for (const satir of String(ham || '').split('\n')) {
    if (!satir || (!satir.includes('"type":"user"') && !satir.includes('"type":"assistant"'))) continue;
    let o;
    try { o = JSON.parse(satir); } catch { continue; }
    for (const e of cevir(o)) {
      if ((e.tur === 'ben' || e.tur === 'metin') && e.metin) r.push({ ben: e.tur === 'ben', metin: String(e.metin) });
    }
  }
  return r;
}

// Dökümün başındaki ilk istek + son mesajlardaki kullanıcı mesajları ve son yanıtlar. En çok ~6000 karakter;
// gizli değerler kesmeden önce maskelenir.
function girdiCikar(dosya, { azami = AZAMI_GIRDI, maskele = maskeleMetin } = {}) {
  const st = fs.statSync(dosya);
  let bas = '', son = '';
  if (st.size <= BAS_OKUMA) son = bas = parcaOku(dosya, 0, st.size);
  else {
    bas = parcaOku(dosya, 0, BAS_OKUMA);
    son = parcaOku(dosya, Math.max(0, st.size - SON_OKUMA), Math.min(SON_OKUMA, st.size));
  }
  const ilkMetinler = metinler(bas);
  const sonMetinler = metinler(son);
  const ilk = ilkMetinler.find(m => m.ben)?.metin || '';
  const sonKullanicilar = sonMetinler.filter(m => m.ben).slice(-8);
  const sonYanitlar = sonMetinler.filter(m => !m.ben).slice(-3);
  const bolumler = [];
  if (ilk) bolumler.push(`İlk istek: ${kisalt(maskele(ilk), 1200)}`);
  for (const m of sonKullanicilar) if (m.metin !== ilk) bolumler.push(`Kullanıcı: ${kisalt(maskele(m.metin), 1200)}`);
  for (const m of sonYanitlar) bolumler.push(`Yanıt: ${kisalt(maskele(m.metin), 1600)}`);
  let metin = bolumler.join('\n\n').trim();
  if (metin.length > azami) {
    const ilkParca = bolumler[0] ? bolumler[0].slice(0, 1000) : '';
    const kalan = azami - ilkParca.length - 8;
    metin = ilkParca ? `${ilkParca}\n\n…\n\n${metin.slice(-Math.max(0, kalan))}` : metin.slice(-azami);
  }
  return metin.trim();
}

// Çıktıdaki özet/kelime taşıyan ilk dengeli JSON nesnesi (model araya açıklama, günlük satırı ya da kod bloğu
// koyabilir). Özet/kelime alanı olmayan JSON satırları atlanır.
function jsonCoz(ham) {
  const s = String(ham || '').replace(/\x1b\[[0-9;]*m/g, '').replace(/```(?:json)?/gi, '');
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '{') continue;
    let derinlik = 0, tirnak = false, kacis = false;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (kacis) { kacis = false; continue; }
      if (c === '\\') { kacis = true; continue; }
      if (c === '"') { tirnak = !tirnak; continue; }
      if (tirnak) continue;
      if (c === '{') derinlik++;
      else if (c === '}' && --derinlik === 0) {
        try {
          const o = JSON.parse(s.slice(i, j + 1));
          if (o && typeof o === 'object' && ('ozet' in o || 'kelimeler' in o)) return o;
        } catch {}
        break;
      }
    }
  }
  return null;
}

function kayitCoz(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  const ozet = String(o.ozet || '').replace(/\s+/g, ' ').trim().slice(0, 400);
  const liste = Array.isArray(o.kelimeler) ? o.kelimeler : [];
  const kelimeler_ = [...new Set(liste.map(k => kisalt(k, 40)).filter(Boolean))].slice(0, 12);
  if (!ozet || kelimeler_.length < 5) return null;
  const baslik = baslikTemizle(o.baslik);
  return baslik ? { baslik, ozet, kelimeler: kelimeler_ } : { ozet, kelimeler: kelimeler_ };
}

// Modelin kısa başlığı: en çok 6 kelime / 50 karakter, süs işaretleri atılır. Boş kalırsa null (başlık eklenmez).
function baslikTemizle(b) {
  const s = String(b ?? '').replace(/[\[\]"“”`*#]/g, '').replace(/\s+/g, ' ').trim().replace(/[.:;,\-–\s]+$/, '');
  if (!s) return null;
  return s.split(' ').slice(0, 6).join(' ').slice(0, 50).trim() || null;
}

// Liste öğelerine dizindeki kısa başlığı uygular (ek model çağrısı yok; dizin zaten önbellekte). Kullanıcının elle
// verdiği başlık (baslik, ilk mesajtan türeyen varsayilan'dan farklıysa) her zaman üstündür. Döner: yeni dizi.
// Devam oturumu da kendi satırıdır: zincirin kökünün başlığı ona yazılmaz (kendiliğinden aktarma yok, kullanıcı kararı 25 Eki).
// baslikTur 'model': başlık model üretimi; sohbet listesi bunu ilk ad olarak dondurur (kullanici-oturum.js adDondur).
function baslikUygula(liste, index = {}) {
  return (liste || []).map(o => {
    const r = o?.id && index[o.id];
    if (!r) return o;
    const elle = o.ozel || (!!o.varsayilan && !!o.baslik && o.baslik !== o.varsayilan);
    const ek = { kelimeler: (r.kelimeler || []).slice(0, 12) };
    if (r.baslik && !elle) { ek.ilkBaslik = o.ilkBaslik || o.baslik; ek.baslik = r.baslik; ek.baslikTur = 'model'; }
    return { ...o, ...ek };
  });
}

function varsayilanCwd() {
  const d = path.join(os.tmpdir(), 'cihaz-koprusu-oturum-dizini');
  try { fs.mkdirSync(d, { recursive: true, mode: 0o700 }); } catch {}
  return d;
}

// Model yalnız metin üretir: tüm araçlar kapalı ve izinler reddedilir (dosya okuma/yazma, kabuk, ağ, alt ajan yok).
const ARACLAR = ['bash', 'edit', 'write', 'patch', 'read', 'grep', 'glob', 'list', 'webfetch', 'websearch', 'task', 'todowrite', 'todoread', 'skill'];
const YAPILANDIRMA = {
  tools: Object.fromEntries(ARACLAR.map(a => [a, false])),
  permission: { edit: 'deny', bash: 'deny', webfetch: 'deny', external_directory: 'deny' },
};
// small_model verilmezse OpenCode başlık üretimi için kendi seçtiği (ücretli olabilen) modele gider; aynı ücretsiz model kullanılır.
const yapilandirmaOlustur = model => ({ ...YAPILANDIRMA, small_model: model });
const etkinSurecler = new Set();
function surecOldur(surec, sinyal = 'SIGTERM') {
  try { process.kill(-surec.pid, sinyal); } catch { try { surec.kill(sinyal); } catch {} }
}
function hepsiniOldur() { for (const s of etkinSurecler) surecOldur(s, 'SIGKILL'); etkinSurecler.clear(); }

function varsayilanCalistir({ model, istem, cwd = varsayilanCwd(), ayar = {}, zamanAsimi = ZAMAN_ASIMI }) {
  const arka = require('../../yerel/opencode-arka');
  if (!arka.ucretsizModelMi(model)) return Promise.resolve({ kod: -1, hata: 'ücretli model', cikti: '' });
  const komut = arka.komutYolu(ayar);
  const yapilandirma = yapilandirmaOlustur(model);
  const ortam = { ...process.env, OPENCODE_CONFIG_CONTENT: JSON.stringify(yapilandirma) };
  try { const v = arka.veriDizini(ayar); if (v) ortam.XDG_DATA_HOME = v; } catch {}
  return new Promise(coz => {
    let cikti = '', hata = '', bitti = false, surec = null;
    let zaman = null;
    const bitir = r => { if (bitti) return; bitti = true; clearTimeout(zaman); etkinSurecler.delete(surec); coz(r); };
    // Ayrı süreç grubu: zaman aşımında opencode'un alt süreçleri de birlikte kapanır (sızıntı yok).
    try { surec = spawn(komut, arka.arglar(model, istem), { cwd, env: ortam, stdio: ['ignore', 'pipe', 'pipe'], detached: true }); }
    catch (e) { return coz({ kod: -1, hata: e.message, cikti: '' }); }
    etkinSurecler.add(surec);
    zaman = setTimeout(() => {
      surecOldur(surec);
      setTimeout(() => surecOldur(surec, 'SIGKILL'), 3000).unref?.();
      bitir({ kod: -1, hata: 'zaman aşımı', cikti });
    }, zamanAsimi);
    surec.stdout?.on('data', d => { cikti = (cikti + d).slice(-20000); });
    surec.stderr?.on('data', d => { hata = (hata + d).slice(-4000); });
    surec.on('error', e => bitir({ kod: -1, hata: e.message, cikti }));
    surec.on('close', kod => bitir({ kod, hata, cikti }));
  });
}

// Özet ve kelimeleri üretir; model sırayla denenir. Hepsi başarısızsa null (sessiz atlama).
async function uret(oturum, { calistir = varsayilanCalistir, modeller = ucretsizModeller(), ayar = {}, cwd, simdi = Date.now } = {}) {
  let girdi;
  try { girdi = girdiCikar(oturum.dosya); } catch { return null; }
  if (!girdi.trim()) return null;
  const istem = `${ISTEM}\n\n---\n${girdi}`;
  for (const model of modeller) {
    let r;
    try { r = await calistir({ model, istem, cwd, ayar }); } catch { continue; }
    if (!r || r.kod !== 0) continue;
    const kayit = kayitCoz(jsonCoz(maskeleMetin(r.cikti)));
    if (!kayit) continue;
    const an = typeof simdi === 'function' ? simdi() : Date.now();
    return { ...kayit, boyut: boyutu(oturum), zaman: an };
  }
  return null;
}

function oku(dizin) {
  try {
    const o = JSON.parse(fs.readFileSync(path.join(dizin, DOSYA), 'utf8'));
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch { return {}; }
}

let aramaBellek = { dizin: null, zaman: 0, boyut: -1, veri: null };
function okuBellekli(dizin) {
  try {
    const st = fs.statSync(path.join(dizin, DOSYA));
    if (aramaBellek.dizin === dizin && aramaBellek.zaman === st.mtimeMs && aramaBellek.boyut === st.size) return aramaBellek.veri;
    const veri = oku(dizin);
    aramaBellek = { dizin, zaman: st.mtimeMs, boyut: st.size, veri };
    return veri;
  } catch { return {}; }
}

function yaz(dizin, index) {
  const tutulan = Object.entries(index)
    .filter(([, v]) => v && typeof v === 'object' && v.ozet && Array.isArray(v.kelimeler))
    .sort((a, b) => (Number(b[1].zaman) || 0) - (Number(a[1].zaman) || 0))
    .slice(0, AZAMI_KAYIT);
  const veri = Object.fromEntries(tutulan);
  fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
  const hedef = path.join(dizin, DOSYA);
  const gecici = `${hedef}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(gecici, JSON.stringify(veri), { mode: 0o600 });
  fs.renameSync(gecici, hedef);
  return veri;
}

function kaydet(dizin, id, kayit) {
  if (!id || !kayit) return null;
  const index = oku(dizin);
  // İlk model başlığı donar: yeniden üretim özeti ve kelimeleri yeniler, başlığı değiştirmez.
  const eski = index[id]?.baslik;
  index[id] = eski ? { ...kayit, baslik: eski } : kayit;
  yaz(dizin, index);
  return index[id];
}

// Üretilecek oturumlar: 10 dakikadır sessiz, dizinde yok ya da döküm %30'dan çok büyümüş. Model hatası alan
// oturum bir süre yeniden denenmez.
function adaylariSuz(liste, { index = {}, simdi = Date.now(), sessizMs = SESSIZ_MS, oran = BUYUME_ORANI,
  basarisiz = new Map(), beklemeMs = YENIDEN_DENEME_MS } = {}) {
  const uygun = [];
  for (const o of liste || []) {
    if (!o?.id || !o?.dosya) continue;
    if (simdi - (Number(o.guncel) || 0) < sessizMs) continue;
    const r = index[o.id];
    const boyut = boyutu(o), eski = Number(r?.boyut) || 0;
    if (r && boyut >= eski && boyut < eski * oran) continue;
    const hata = basarisiz.get(o.id);
    if (hata && simdi - hata < beklemeMs) continue;
    uygun.push(o);
  }
  return uygun;
}

function parcaDizin(ozet, kelimeler_, k) {
  const m = katla(ozet);
  for (const w of k) {
    const i = m.indexOf(w);
    if (i >= 0) return parcaCikar(ozet, i, w.length);
  }
  const eslesen = kelimeler_.filter(x => k.some(w => katla(x).includes(w)));
  return (eslesen.length ? eslesen : kelimeler_.slice(0, 6)).join(' · ').slice(0, 160);
}

// Başlık arayüzde aranır; burada özet + kelimeler. Döner: [{ oturum, uuid: null, ben: false, adet, parca }].
function ara(sorgu, oturumlar, { dizin } = {}) {
  const k = kelimeler(sorgu);
  if (!k.length || !dizin) return [];
  const index = okuBellekli(dizin);
  const sonuc = [];
  for (const o of oturumlar || []) {
    const r = o?.id && index[o.id];
    if (!r || !r.ozet) continue;
    const kelimeler_ = (r.kelimeler || []).map(String);
    const havuz = katla([r.ozet, ...kelimeler_].join(' '));
    if (!k.every(w => havuz.includes(w))) continue;
    sonuc.push({ oturum: o.id, uuid: null, ben: false, adet: 1, parca: parcaDizin(String(r.ozet), kelimeler_, k), eslesme: 'dizin' });
    if (sonuc.length >= 60) break;
  }
  return sonuc;
}

// Arka plan taraması: ilk tur 30 sn sonra, sonra dakikada en çok bir oturum. Uygulama açılışını beklemez.
function kur(o = {}) {
  const dizin = o.dizin;
  if (!dizin) throw new Error('oturum dizini: dizin gerekli');
  const modeller = o.modeller || ucretsizModeller();
  const simdiFn = o.simdi || (() => Date.now());
  const basarisiz = new Map();
  let calisiyor = false, durdu = false, ilk = null, aralik = null;

  // o.acik(): kullanıcı ayarı (Ayarlar > Oturum arşivi > Oturum özetleri). false iken tur hiç modele gitmez; ayar her turda
  // okunur, yeniden başlatma gerekmez. Verilmezse açık (bizim kurulum, eski davranış).
  async function bir() {
    if (calisiyor || durdu) return null;
    if (typeof o.acik === 'function' && !o.acik()) return null;
    calisiyor = true;
    try {
      const liste = await o.oturumlar?.() || [];
      const index = oku(dizin);
      const azami = Math.max(1, Number(o.turdaAzami) || TURDA_AZAMI);
      const adaylar = adaylariSuz(liste, { index, simdi: simdiFn(), sessizMs: o.sessizMs, oran: o.oran, basarisiz, beklemeMs: o.beklemeMs }).slice(0, azami);
      if (!adaylar.length) return null;
      let son = null;
      for (const aday of adaylar) {
        if (durdu) break;
        const kayit = await uret(aday, { calistir: o.calistir, modeller, ayar: typeof o.ayar === 'function' ? o.ayar() : (o.ayar || {}), cwd: o.cwd, simdi: simdiFn });
        if (!kayit) {
          basarisiz.set(aday.id, simdiFn());
          o.gunluk?.('oturum dizini: model üretemedi, sonra denenecek', aday.id);
          continue;
        }
        kaydet(dizin, aday.id, kayit);
        basarisiz.delete(aday.id);
        o.gunluk?.('oturum dizini yazıldı', aday.id);
        son = kayit;
      }
      return son;
    } catch (e) {
      o.gunluk?.('oturum dizini hatası', e.message);
      return null;
    } finally { calisiyor = false; }
  }

  function baslat() {
    if (durdu || ilk || aralik) return;
    ilk = setTimeout(() => {
      ilk = null;
      bir();
      aralik = setInterval(bir, o.aralikMs || ARALIK_MS);
      aralik.unref?.();
    }, o.ilkMs ?? ILK_TUR_MS);
    ilk.unref?.();
  }

  function durdur() {
    durdu = true;
    clearTimeout(ilk); clearInterval(aralik);
    ilk = aralik = null;
    hepsiniOldur();
  }

  return { baslat, durdur, bir, ara: (sorgu, liste) => ara(sorgu, liste, { dizin }), kaydet: (id, kayit) => kaydet(dizin, id, kayit), oku: () => oku(dizin) };
}

module.exports = {
  DOSYA, SESSIZ_MS, BUYUME_ORANI, AZAMI_GIRDI, YENIDEN_DENEME_MS, ARALIK_MS, TURDA_AZAMI,
  baslikUygula, baslikTemizle, okuBellekli, adaylariSuz, girdiCikar, jsonCoz, kayitCoz, uret, ara, oku, yaz, kaydet, kur,
  ucretsizModeller, varsayilanCalistir, YAPILANDIRMA, yapilandirmaOlustur,
};
