// Oturum listesi: claude'un ~/.claude/projects/<proje>/<oturum>.jsonl dökümleri.
// Başlık ilk kullanıcı mesajından, klasör dökümdeki cwd'den gelir. Döküm, motorun çevirisiyle
// (motor.cevir) akış olaylarına dönüştürülüp sohbet ekranında baştan çizilir.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { StringDecoder } = require('string_decoder');
const { cevir, aracOzeti } = require('./motor');
const altAjan = require('./alt-ajan');
const { t, etkinDil } = require('./dil');
const gecmisBellek = require('./gecmis-bellek').bellekKur();
const { telefonOlaylariSuz } = require('../arayuz/bilesen/telefon-mesaj.js');

const kok = (claudeDizin = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')) => path.join(claudeDizin, 'projects');
const KIMLIK = /^[\w-]{1,64}$/;
const BAS_BOYUT = 256 * 1024, SON_BOYUT = 256 * 1024;

// Köprü görevinin istemi "[Cihaz Köprüsü] … görev #id\nBaşlık: …" ile başlar: başlık o satırdan.
const gorevBasligi = m => (/^\[Cihaz Köprüsü\][^\n]*\nBaşlık: ([^\n]+)/.exec(m) || [])[1] || null;
// Görev oturumu: ilk istem köprü görevinin istemi (mcp/istemci.js gorevIstemi; önünde kütüphane öneki olabilir).
// Servisin (ya da Mac-2'nin) arka planda başlattığı ve masaüstünün kendiliğinden başlattığı görevler böyledir; telefondan
// ya da elle açılan oturumda bu satır olmaz. Rapor kancasının "[Cihaz Köprüsü] … raporu geldi" iletisi "Başlık:" taşımaz.
const GOREV_ISTEMI = /\[Cihaz Köprüsü\][^\n]*görev #[^\n]*\nBaşlık: /;
const gorevIstemiMi = m => GOREV_ISTEMI.test(String(m || '').slice(0, 4000));
// İşçi istemi (havuz/worktree görevi): ilk mesajın içinde geçer (kullanici-oturum.js isIsareti).
const ISCI_METNI = /Bu bir git worktree'si|\u00c7ALI\u015eMA KLAS\u00d6R\u00dc|Bridg3 \/ Cihaz K\u00f6pr\u00fcs\u00fc g\u00f6revi/i;

// Devir notu (oturum-devir.js, Önbellek Bekçisi) YAML ön bilgiyle başlar: "---\noturum: <eski id>\ncwd: …\n---\n# Devir: …".
// Ön bilgi mesajın başında ya da tek bir giriş satırından sonra ("Önceki oturumdan devir notu; …:") olabilir.
// Döner: { alanlar, govde, devirMi } ya da ön bilgi yoksa null. Ön bilgi satırları hiçbir zaman başlık olmaz.
const ON_BILGI = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
function onBilgiAyir(metin) {
  const m = String(metin || '');
  const bas = m.replace(/^\s+/, '');
  let r = ON_BILGI.exec(bas), giris = '';
  if (!r) {
    const ilkSatir = /^([^\n]{1,200})\n\s*/.exec(bas);
    if (ilkSatir && !ilkSatir[1].startsWith('---')) { r = ON_BILGI.exec(bas.slice(ilkSatir[0].length)); giris = ilkSatir[0]; }
    if (!r || !/^oturum:/m.test(r[1])) return null; // giriş satırlı biçimde yalnız devir notu sayılır
  }
  const alanlar = {};
  for (const s of r[1].split(/\r?\n/)) { const a = /^([\w-]+):\s*(.*)$/.exec(s.trim()); if (a) alanlar[a[1]] = a[2].trim(); }
  const onceki = KIMLIK.test(alanlar.oturum || '') ? alanlar.oturum : null;
  return { alanlar, onceki, govde: bas.slice(giris.length + r[0].length) };
}
// Devir notunun kendi başlığı: "# Devir: …" satırı, yoksa "## Hedef" altındaki ilk satır, yoksa ilk düz (başlık olmayan) satır.
function notBasligi(govde) {
  const satirlar = String(govde || '').split('\n').map(s => s.trim());
  const devir = satirlar.map(s => /^#{1,3}\s*Devir\s*:\s*(.+)$/i.exec(s)).find(Boolean);
  if (devir) return devir[1].trim();
  const h = satirlar.findIndex(s => /^#{1,3}\s*(Hedef|Goal)\b/i.test(s));
  const hedef = h >= 0 ? satirlar.slice(h + 1).find(s => s && !s.startsWith('#')) : null;
  return (hedef || satirlar.find(s => s && !s.startsWith('#') && s !== '---') || '').replace(/^[-*]\s+/, '') || null;
}

// Dosyanın başından okunan özet: başlık, klasör, model, görev oturumu mu. Başlık: son custom-title (/rename ya da
// listeden yeniden adlandırma) varsa o, yoksa ilk istem. varsayilan: özel ad olmasaydı görünecek başlık.
// Devam oturumu (ilk mesaj devir notu, ön bilgide "oturum: <eski id>"): başlık eski oturumunkidir. eskiOzet(id) eski oturumun
// (kendi zinciri çözülmüş) özetini verir; bulunamazsa notun "# Devir:" / "## Hedef" satırı. Devam alanları: devam, onceki,
// oncekiler (yeniden eskiye zincir), kok (zincirin bulunan en eski halkası), zincirOzel (başlık bir custom-title'dan mı).
function ozetCikar(metin, { eskiOzet = null } = {}) {
  let ilk = null, ozel = null, cwd = null, model = null, gorev = false, benGoruldu = false, onBilgi = null;
  let giris = null, ilkZaman = 0, yanZincir = false, isciMetni = false;
  for (const satir of metin.split('\n')) {
    let o;
    try { o = JSON.parse(satir); } catch { continue; }
    if (!cwd && o.cwd) cwd = o.cwd;
    if (!giris && o.entrypoint) giris = String(o.entrypoint).slice(0, 32);
    if (!ilkZaman && o.timestamp) ilkZaman = Date.parse(o.timestamp) || 0;
    if (!model && o.type === 'assistant' && o.message?.model) model = o.message.model;
    if (o.type === 'custom-title') ozel = o.customTitle || null;
    if (!benGoruldu && o.type === 'user' && o.isSidechain === true) yanZincir = true; // alt ajan dökümü (motor.cevir yan zinciri atlar)
    if (!benGoruldu && o.type === 'user') {
      const ben = cevir(o).find(e => e.tur === 'ben');
      if (ben) {
        benGoruldu = true; gorev = gorevIstemiMi(ben.metin); onBilgi = onBilgiAyir(ben.metin);
        isciMetni = ISCI_METNI.test(String(ben.metin).slice(0, 4000));
        ilk = gorevBasligi(ben.metin) || (onBilgi ? notBasligi(onBilgi.govde) : ben.metin.split('\n').find(s => s.trim())) || null;
      }
    }
  }
  const kisa = b => (b ? b.slice(0, 90) : null);
  // giris: Claude'un entrypoint'i (sdk-cli: Bridg3 ya da claude -p; cli / claude-vscode: elle açılan); ilkZaman: dökümün ilk satırı;
  // yanZincir / isciMetni: alt ajan ya da işçi istemi. Sohbet listesinin "kullanıcı açtı" süzgeci (kullanici-oturum.js) bunlara bakar.
  const oz = { baslik: kisa(ozel || ilk), varsayilan: kisa(ilk), ilkBaslik: kisa(ilk), cwd, model, gorev, ozel: !!ozel, giris, ilkZaman };
  if (yanZincir) oz.yanZincir = true;
  if (isciMetni) oz.isciMetni = true;
  if (onBilgi?.onceki) {
    let e = null;
    try { e = eskiOzet ? eskiOzet(onBilgi.onceki) : null; } catch {}
    const devam = { devam: true, onceki: onBilgi.onceki, oncekiler: [onBilgi.onceki], kok: onBilgi.onceki, zincirOzel: false };
    if (e?.baslik) {
      Object.assign(devam, { oncekiler: [onBilgi.onceki, ...(e.oncekiler || [])], kok: e.kok || onBilgi.onceki, zincirOzel: !!(e.ozel || e.zincirOzel) });
      oz.varsayilan = oz.ilkBaslik = kisa(e.baslik);
      if (!ozel) oz.baslik = oz.varsayilan;
    }
    Object.assign(oz, devam);
  }
  return oz;
}

// Büyük dökümde sonradan eklenen ad (custom-title satırı) dosyanın sonundadır: son SON_BOYUT bayta bakılır.
function sonOzelAd(dosya, boyut) {
  if (boyut <= BAS_BOYUT) return undefined;
  const fd = fs.openSync(dosya, 'r');
  let metin;
  try {
    const n = Math.min(SON_BOYUT, boyut - BAS_BOYUT);
    const t = Buffer.alloc(n);
    fs.readSync(fd, t, 0, n, boyut - n);
    metin = t.toString('utf8');
  } finally { fs.closeSync(fd); }
  let ad;
  for (const satir of metin.split('\n')) {
    if (!satir.includes('"custom-title"')) continue;
    try { const o = JSON.parse(satir); if (o.type === 'custom-title') ad = o.customTitle || null; } catch {}
  }
  return ad;
}

// Baştan özet + büyük dökümde sondaki özel ad. dizin verilirse devam oturumunun zinciri aynı projeler kökünde çözülür
// (okuma anında; diske bir şey yazılmaz). ziyaret: döngü ve derinlik koruması.
const ZINCIR_AZAMI = 20;
function ozetOku(dosya, boyut, dizin = null, ziyaret = new Set()) {
  ziyaret.add(dosya);
  const eskiOzet = dizin && ziyaret.size <= ZINCIR_AZAMI ? id => {
    const d = bul(id, dizin);
    if (!d || ziyaret.has(d)) return null;
    const st = fs.statSync(d), e = { dosya: d, boyut: st.size, guncel: st.mtimeMs };
    const eoz = ozetBellekli(e, dizin, ziyaret);
    bagimli.push(e, ...(eoz.bagimli || []));
    return eoz;
  } : null;
  const bagimli = [];
  const oz = ozetCikar(basOku(dosya), { eskiOzet });
  const son = sonOzelAd(dosya, boyut);
  if (son !== undefined) { oz.baslik = (son || oz.varsayilan || '').slice(0, 90) || null; oz.ozel = !!son; }
  // Zincirdeki eski dökümler (bellek geçerliliği için): sayılamaz alan, listeye ve IPC'ye taşınmaz.
  if (bagimli.length) Object.defineProperty(oz, 'bagimli', { value: bagimli, enumerable: false });
  return oz;
}

function basOku(dosya, n = BAS_BOYUT) {
  const fd = fs.openSync(dosya, 'r');
  try {
    const t = Buffer.alloc(n);
    const okunan = fs.readSync(fd, t, 0, n, 0);
    return t.subarray(0, okunan).toString('utf8');
  } finally { fs.closeSync(fd); }
}

// Özet, dosya değişmedikçe (boyut + zaman) bellekten: liste her açılışta 60 dökümün 512 KB'ını yeniden okumasın.
// Devam oturumunun özeti zincirdeki eski dökümlere de bağlıdır: onlardan biri değiştiyse (ör. yeniden adlandırıldı) yeniden okunur.
const ozetBellek = new Map();
const degismedi = e => { try { const st = fs.statSync(e.dosya); return st.size === e.boyut && st.mtimeMs === e.guncel; } catch { return false; } };
function ozetBellekli(a, dizin = null, ziyaret) {
  const b = ozetBellek.get(a.dosya);
  if (b && b.boyut === a.boyut && b.guncel === a.guncel && b.dizin === dizin && (b.oz.bagimli || []).every(degismedi)) return b.oz;
  const oz = ozetOku(a.dosya, a.boyut, dizin, ziyaret);
  ozetBellek.delete(a.dosya);
  ozetBellek.set(a.dosya, { boyut: a.boyut, guncel: a.guncel, dizin, oz });
  if (ozetBellek.size > 500) ozetBellek.delete(ozetBellek.keys().next().value);
  return oz;
}

// En yeni oturumlar. Döner: [{ id, dosya, proje, baslik, cwd, model, guncel, boyut }]
// suz(aday): dökümün özeti okunmadan önceki süzgeç (çok kullanıcı: yalnız etkin kullanıcının oturumları; sınır ondan sonra).
// kabul(satır): özet okunduktan sonraki süzgeç (sohbet listesi: yalnız kullanıcının açtığı oturumlar; sınır süzülenleri saymaz).
// devamGizle: devir zincirinde yalnız en yeni halka listelenir (eski oturumlar silinmez; satırın oncekiler alanından ve
// arşivden ulaşılır). Sohbet listesi false verir: devir zinciri kullanıcı oturumunu gizlemez (kullanıcı kararı 25 Eki).
function listele({ dizin = kok(), sinir = 60, suz = null, devamGizle = true, kabul = null } = {}) {
  const adaylar = [];
  let projeler = [];
  try { projeler = fs.readdirSync(dizin, { withFileTypes: true }).filter(d => d.isDirectory()); } catch { return []; }
  for (const p of projeler) {
    let dosyalar = [];
    try { dosyalar = fs.readdirSync(path.join(dizin, p.name)).filter(a => a.endsWith('.jsonl')); } catch { continue; }
    for (const a of dosyalar) {
      const dosya = path.join(dizin, p.name, a);
      try { const st = fs.statSync(dosya); if (st.size > 0) adaylar.push({ id: a.slice(0, -6), dosya, proje: p.name, guncel: st.mtimeMs, boyut: st.size }); } catch {}
    }
  }
  adaylar.sort((a, b) => b.guncel - a.guncel);
  const sonuc = [], gizli = new Set();
  const gorunur = () => sonuc.filter(o => !gizli.has(o.id));
  for (const a of adaylar) {
    if (gorunur().length >= sinir) break;
    if (suz && !suz(a)) continue;
    if (devamGizle && gizli.has(a.id)) continue; // daha yeni bir devam oturumu yerine geçti
    let oz;
    try { oz = ozetBellekli(a, dizin); } catch { continue; }
    if (!oz.baslik) continue; // içi boş ya da yalnız sistem satırları
    if (kabul && !kabul({ ...a, ...oz })) continue;
    if (devamGizle && oz.devam) for (const id of oz.oncekiler || []) gizli.add(id);
    sonuc.push({ ...a, ...oz });
  }
  return devamGizle ? gorunur() : sonuc;
}

// Dökümü 1 MB'lik bloklarla akıtır: tamamı tek dizgeye + satır dizisine çevrilmez (bellek tepesi düşer),
// çıktı ve satır sırası aynıdır. StringDecoder blok sınırında bölünen UTF-8 karakteri birleştirir.
function* satirlarAkis(dosya, blok = 1024 * 1024) {
  const fd = fs.openSync(dosya, 'r'), b = Buffer.allocUnsafe(blok), cozucu = new StringDecoder('utf8');
  let artik = '';
  try {
    for (;;) {
      const n = fs.readSync(fd, b, 0, blok, null);
      if (n <= 0) break;
      const parcalar = (artik + cozucu.write(b.subarray(0, n))).split('\n');
      artik = parcalar.pop();
      yield* parcalar;
    }
    artik += cozucu.end();
    if (artik) yield artik;
  } finally { fs.closeSync(fd); }
}

// Oturumun dökümü arayüz olayları olarak. Ana akış; alt ajanların adımları <oturum>/subagents/ dökümlerinden Agent kartlarına eklenir.
function gecmis(id, { dizin = kok() } = {}) {
  if (!KIMLIK.test(String(id))) throw new Error(t('masaustu.hata.oturum_gecersiz'));
  const dosya = bul(id, dizin);
  if (!dosya) throw new Error(t('masaustu.hata.oturum_bulunamadi'));
  const olaylar = gecmisBellek.oku(dosya, etkinDil(), () => {
    const olaylar = [];
    for (const satir of satirlarAkis(dosya)) {
      let o;
      try { o = JSON.parse(satir); } catch { continue; }
      if (o.type !== 'user' && o.type !== 'assistant' && o.type !== 'attachment') continue;
      olaylar.push(...cevir(o));
    }
    return telefonOlaylariSuz(olaylar);
  });
  const zengin = altAjan.gecmisiZenginlestir(olaylar, altAjan.altDosyalari(dosya), aracOzeti);
  return { olaylar: zengin, ...ozetOku(dosya, fs.statSync(dosya).size, dizin) };
}

// Oturumun adını değiştirir: Claude'un /rename'i gibi kayda custom-title satırı eklenir (yerel/izleyici.js adYaz ile
// aynı satır; servisin izleyicisi bunu sunucuya "ad" olarak iletir, telefonda ve sekmelerde aynı ad görünür).
// Boş ad varsayılana döner: ilk istemden çıkan başlık özel ad olarak yazılır (sunucuda elle verilen ad yapay adla
// ezilmediği için silmek yerine varsayılanı yazmak her yerde aynı sonucu verir). Döner: geçerli başlık.
function adYaz(id, ad, { dizin = kok() } = {}) {
  if (!KIMLIK.test(String(id))) throw new Error(t('masaustu.hata.oturum_gecersiz'));
  const dosya = bul(id, dizin);
  if (!dosya) throw new Error(t('masaustu.hata.oturum_bulunamadi'));
  let yeni = String(ad ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!yeni) yeni = ozetOku(dosya, fs.statSync(dosya).size, dizin).ilkBaslik || t('masaustu.sohbet.oturum');
  const st = fs.statSync(dosya);
  // Son satır yarım kalmışsa (yazılırken) yeni satır öncekine yapışmasın.
  let onek = '';
  if (st.size) { const fd = fs.openSync(dosya, 'r'); try { const b = Buffer.alloc(1); fs.readSync(fd, b, 0, 1, st.size - 1); if (b[0] !== 0x0a) onek = '\n'; } finally { fs.closeSync(fd); } }
  fs.appendFileSync(dosya, `${onek}${JSON.stringify({ type: 'custom-title', customTitle: yeni, sessionId: id })}\n`);
  return yeni.slice(0, 90);
}

// Projeler kökündeki bütün oturum kimlikleri (döküm okunmaz): sunucudaki satırın bu makinede yerel karşılığı var mı.
function kimlikler(dizin = kok()) {
  const k = new Set();
  let projeler = [];
  try { projeler = fs.readdirSync(dizin, { withFileTypes: true }).filter(d => d.isDirectory()); } catch { return k; }
  for (const p of projeler) {
    try { for (const a of fs.readdirSync(path.join(dizin, p.name))) if (a.endsWith('.jsonl')) k.add(a.slice(0, -6)); } catch {}
  }
  return k;
}

function bul(id, dizin = kok()) {
  let projeler = [];
  try { projeler = fs.readdirSync(dizin); } catch { return null; }
  for (const p of projeler) {
    const d = path.join(dizin, p, `${id}.jsonl`);
    if (fs.existsSync(d)) return d;
  }
  return null;
}

// Oturum devri (oturum-devir.js) için bağlam ölçümü: son ana-akış assistant satırının usage toplamı (input + önbellek okuma +
// önbellek yazma) ve dökümdeki sıkıştırma sayısı (compact_boundary). Sıkıştırma sayımı artımlıdır: dosya büyüdükçe yalnız yeni
// baytlar okunur. Döner: { token, sikistirma } ya da okunamazsa null.
const olcBellek = new Map();
function baglamOlc(dosya) {
  let st;
  try { st = fs.statSync(dosya); } catch { return null; }
  const b = olcBellek.get(dosya);
  const bas = b && b.boyut <= st.size ? b.boyut : 0;
  let sikistirma = bas ? b.sikistirma : 0, token = bas ? b.token : 0, artik = bas ? b.artik : '';
  if (st.size > bas) {
    const fd = fs.openSync(dosya, 'r');
    try {
      for (let konum = bas; konum < st.size;) {
        const n = Math.min(1024 * 1024, st.size - konum), t = Buffer.alloc(n);
        fs.readSync(fd, t, 0, n, konum); konum += n;
        const satirlar = (artik + t.toString('utf8')).split('\n');
        artik = satirlar.pop();
        for (const satir of satirlar) {
          if (satir.includes('compact_boundary')) { try { const o = JSON.parse(satir); if (o.subtype === 'compact_boundary') sikistirma++; } catch {} }
          if (!satir.includes('"usage"')) continue;
          try {
            const o = JSON.parse(satir), u = o.type === 'assistant' && !o.isSidechain && o.message?.usage;
            if (u) token = ['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'].reduce((t2, k) => t2 + (Number(u[k]) || 0), 0);
          } catch {}
        }
      }
    } finally { fs.closeSync(fd); }
  }
  olcBellek.set(dosya, { boyut: st.size, sikistirma, token, artik });
  if (olcBellek.size > 200) olcBellek.delete(olcBellek.keys().next().value);
  return { token, sikistirma };
}

module.exports = { listele, gecmis, bul, kimlikler, ozetCikar, onBilgiAyir, notBasligi, gorevBasligi, gorevIstemiMi, adYaz, kok, baglamOlc };
