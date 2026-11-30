// Oturum notu: eski bir oturum kaydı silinmeden önce nitelikli nota çevrilir (oturum-arsiv.js kullanır).
// Önce modelsiz işler yapılır: oturumun değeri (değersizse tek satırlık kayıt yeter), modele gidecek dar girdi (yalnız kullanıcı
// mesajları, dokunulan dosyalar ve son yanıtlar; araç çıktıları ve tekrarlar ayıklanır) ve üretilen notun KALİTE KAPISI.
// Model gerekirse yalnız ücretsiz OpenCode modelleri (oturum-dizini.js yolu) ve en çok iki deneme; ikincisi daha dar girdiyle.
'use strict';

const fs = require('fs');
const { cevir } = require('./motor');
const { maskeleMetin } = require('../../yerel/maske');

const BASLIKLAR = [
  { anahtar: 'hedef', ad: 'Hedef', desen: /^hedef\b/, bos: false },
  { anahtar: 'kararlar', ad: 'Kullanıcı kararları ve düzeltmeleri', desen: /^kullanici karar/, bos: true },
  { anahtar: 'yapilanlar', ad: 'Yapılanlar', desen: /^yapilanlar\b/, bos: false },
  { anahtar: 'acik', ad: 'Açık işler', desen: /^acik isler\b/, bos: true },
  { anahtar: 'olculen', ad: 'Ölçülmüş değerler / tuzaklar', desen: /^olculmus deger/, bos: true },
];
const ASCII = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };
const duz = s => String(s || '').toLocaleLowerCase('tr').replace(/[çğıöşü]/g, c => ASCII[c]).replace(/\s+/g, ' ').trim();
const YOK = /^[-*•\s]*(yok|bulunmuyor|açık iş yok|henüz yok|—|-)\.?\s*$/i;
const YOL = /(?:[\w.@~-]+\/)+[\w.@-]+\.\w{1,8}\b|\b[\w-]+\.(?:js|mjs|cjs|ts|tsx|json|md|css|html|py|sh|txt|yml|yaml|swift|rs|go|java)\b/;
const OLCU = /\d+(?:[.,]\d+)?\s*(?:%|(?:ms|sn|saniye|dk|dakika|mb|gb|kb|px|satır|token|test|adet|kat|fps|gün|saat)(?![a-zçğıöşü]))/i;
const BOS_CUMLE = [/çeşitli\s+(iş|çalışma|değişiklik|düzenleme|konu)/i, /bazı\s+(iş|çalışma|değişiklik|düzenleme)/i, /genel olarak/i,
  /gerekli\s+(düzenleme|değişiklik|işlem)/i, /(işler|çalışmalar|değişiklikler|düzenlemeler)\s+yapıldı/i, /çeşitli\s+şeyler/i, /birçok\s+(iş|şey)/i];
const MOJIBAKE = /Ã[\u0080-\u00BF]|Ä[±°\u009f\u009e]|Å[\u009f\u009e]|\uFFFD/;
const TURKCE = /[çğıöşüÇĞİÖŞÜ]/;

const madde = s => s.replace(/^\s*(?:[-*•>]+|\d+[.)])\s+/, '').trim();
const bosSatir = s => BOS_CUMLE.some(r => r.test(s)) && !YOL.test(s) && !/\d/.test(s);

// Notu başlıklarına böler: { onBilgi: [...], bolumler: { hedef: [satırlar], ... }, bulunan: [anahtar] }.
function bolumle(metin) {
  const bolumler = {}, bulunan = [];
  let simdiki = null, govde = false;
  const satirlar = String(metin || '').replace(/\r/g, '').split('\n');
  let i = 0;
  if (satirlar[0]?.trim() === '---') { i = satirlar.indexOf('---', 1) + 1 || 0; }
  for (; i < satirlar.length; i++) {
    const s = satirlar[i], bas = /^\s{0,3}#{1,4}\s+(.+?)\s*#*\s*$/.exec(s) || /^\s*\*\*([^*]+?)\*\*:?\s*$/.exec(s);
    if (bas) {
      const d = duz(bas[1].replace(/[*_`:]/g, ''));
      const b = BASLIKLAR.find(x => x.desen.test(d));
      simdiki = b ? b.anahtar : null;
      if (b && !bulunan.includes(b.anahtar)) { bulunan.push(b.anahtar); bolumler[b.anahtar] = []; }
      govde = true;
      continue;
    }
    if (simdiki && s.trim()) bolumler[simdiki].push(s.trim());
  }
  return { bolumler, bulunan, govde };
}

// Kalite kapısı (modelsiz): { gecti, nedenler: [...], satir }. girdi: { kullaniciMesaji } (uzunluk içerikle orantılı olsun diye).
function notKalitesi(metin, { kullaniciMesaji = 0 } = {}) {
  const nedenler = [];
  const m = String(metin || '');
  if (!m.trim()) return { gecti: false, nedenler: ['bos'], satir: 0 };
  if (MOJIBAKE.test(m)) nedenler.push('karakter-bozuk');
  const { bolumler, bulunan } = bolumle(m);
  const eksik = BASLIKLAR.filter(b => !bulunan.includes(b.anahtar));
  if (eksik.length) nedenler.push(`baslik-eksik:${eksik.map(b => b.anahtar).join(',')}`);
  const bos = [];
  for (const b of BASLIKLAR) {
    const l = bolumler[b.anahtar];
    if (!l) continue;
    const dolu = l.some(s => madde(s).length >= 8) || (b.bos && l.some(s => YOK.test(s)));
    if (!dolu) bos.push(b.anahtar);
  }
  if (bos.length) nedenler.push(`baslik-bos:${bos.join(',')}`);
  const icerik = Object.values(bolumler).flat().filter(s => !YOK.test(s));
  const metinSatir = icerik.length;
  const alt = kullaniciMesaji >= 40 ? 15 : kullaniciMesaji >= 15 ? 11 : 8;
  if (metinSatir < alt) nedenler.push(`kisa:${metinSatir}<${alt}`);
  // Somut bilgi: dosya yolu, karar, ölçülmüş değer, açık iş (en az ikisi).
  const dolumu = a => (bolumler[a] || []).some(s => !YOK.test(s) && madde(s).length >= 12);
  const somut = [icerik.some(s => YOL.test(s)), dolumu('kararlar'), (bolumler.olculen || []).some(s => OLCU.test(s) || (/\d/.test(s) && madde(s).length >= 12)), dolumu('acik')].filter(Boolean).length;
  if (somut < 2) nedenler.push(`somut-az:${somut}`);
  // Boş / genel cümleler.
  const bosSayi = icerik.filter(bosSatir).length;
  if (icerik.length && bosSayi / icerik.length > 0.3) nedenler.push('genel-cumle');
  // Tekrar / dolgu.
  const gor = new Set();
  let tekrar = 0;
  for (const s of icerik) { const k = duz(madde(s)); if (k.length < 12) continue; if (gor.has(k)) tekrar++; else gor.add(k); }
  if (icerik.length && tekrar / icerik.length > 0.2) nedenler.push('tekrar');
  // Türkçe karakterler: uzun bir not tek bir Türkçe harf içermiyorsa (ASCII'ye düşmüş ya da bozuk) zayıf sayılır.
  if (m.length > 400 && !TURKCE.test(m)) nedenler.push('turkce-karakter-yok');
  return { gecti: !nedenler.length, nedenler, satir: metinSatir };
}

// Devir notu (oturum-devir.js) zaten özet sayılır: boş / bozuk değilse yeter (en az 4 dolu satır).
function devirNotuUygunMu(metin) {
  const m = String(metin || '');
  if (MOJIBAKE.test(m)) return false;
  return m.split('\n').filter(s => s.trim().length >= 3).length >= 4;
}

// --- Oturumun değeri ve model girdisi (dökümden, modelsiz) ---
const BAS_OKUMA = 2 * 1024 * 1024, SON_OKUMA = 1024 * 1024;
function parcaOku(dosya, konum, uzunluk) {
  const fd = fs.openSync(dosya, 'r');
  try {
    const b = Buffer.alloc(uzunluk), n = fs.readSync(fd, b, 0, uzunluk, konum);
    return b.subarray(0, n).toString('utf8');
  } finally { fs.closeSync(fd); }
}
// Büyük dökümde baş + son parça; ortadaki yarım satır atılır.
function dokumMetni(dosya) {
  const boyut = fs.statSync(dosya).size;
  if (boyut <= BAS_OKUMA + SON_OKUMA) return { ham: parcaOku(dosya, 0, boyut), boyut, tam: true };
  const bas = parcaOku(dosya, 0, BAS_OKUMA), son = parcaOku(dosya, boyut - SON_OKUMA, SON_OKUMA);
  return { ham: `${bas.slice(0, bas.lastIndexOf('\n'))}\n${son.slice(son.indexOf('\n') + 1)}`, boyut, tam: false };
}
const SISTEM_MESAJ = /^\s*<(system-reminder|command-|local-command|user-prompt|task-notification)/;
function cozumle(ham) {
  const kullanici = [], yanit = [], dosyalar = new Set();
  let arac = 0;
  for (const satir of String(ham || '').split('\n')) {
    if (!satir || (!satir.includes('"type":"user"') && !satir.includes('"type":"assistant"'))) continue;
    let o; try { o = JSON.parse(satir); } catch { continue; }
    if (o.isSidechain) continue;
    if (o.type === 'assistant' && Array.isArray(o.message?.content)) {
      for (const c of o.message.content) {
        if (c?.type !== 'tool_use') continue;
        arac++;
        const y = c.input?.file_path || c.input?.notebook_path || c.input?.path;
        if (typeof y === 'string' && y.length < 300) dosyalar.add(y);
      }
    }
    for (const e of cevir(o)) {
      if (e.tur === 'ben' && e.metin && !SISTEM_MESAJ.test(e.metin)) kullanici.push(String(e.metin));
      else if (e.tur === 'metin' && e.metin) yanit.push(String(e.metin));
    }
  }
  return { kullanici, yanit, dosyalar: [...dosyalar], arac };
}

// Değersiz oturum: kullanıcı mesajı < 3 ve (araç işi az, döküm küçük): selamlaşma, tek soru, iptal, deneme.
// Köprü görevleri tek istemle uzun iş yapabilir: araç kullanımı ya da boyut büyükse değerlidir.
// azami: bu kadar kullanıcı mesajına kadar değersiz sayılır (varsayılan 2; "Denemeleri temizle" 3).
function degerlilik(dosya, { azami = 2 } = {}) {
  const { ham, boyut, tam } = dokumMetni(dosya);
  const c = cozumle(ham);
  const kullaniciMesaji = tam ? c.kullanici.length : Math.max(c.kullanici.length, azami + 1);
  const degersiz = kullaniciMesaji <= azami && c.arac < 8 && boyut < 200 * 1024;
  return { degersiz, kullaniciMesaji, arac: c.arac, boyut, ilk: c.kullanici[0] || '', c };
}

const kes = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
// Modele giden dar girdi. dar=true: ikinci deneme, daha kısa. Gizli değerler maskelenir.
function notGirdisi(c, { dar = false, maskele = maskeleMetin } = {}) {
  const azamiMesaj = dar ? 220 : 420, azamiToplam = dar ? 4500 : 9000;
  let ben = c.kullanici;
  if (ben.length > 36) {
    const orta = ben.slice(8, -22), adim = Math.max(1, Math.floor(orta.length / 6));
    ben = [...ben.slice(0, 8), ...orta.filter((_, i) => i % adim === 0).slice(0, 6), ...ben.slice(-22)];
  }
  const parcalar = [`Kullanıcı mesajları (kronolojik, ${c.kullanici.length} adet):`, ...ben.map((m, i) => `${i + 1}. ${kes(maskele(m), azamiMesaj)}`)];
  if (c.dosyalar.length) parcalar.push(`Dokunulan dosyalar: ${c.dosyalar.slice(-30).join(', ')}`);
  const son = c.yanit.slice(dar ? -1 : -3);
  if (son.length) parcalar.push('Son yanıtlar:', ...son.map(m => kes(maskele(m), dar ? 700 : 1400)));
  let metin = parcalar.join('\n');
  if (metin.length > azamiToplam) metin = `${metin.slice(0, 1800)}\n…\n${metin.slice(-(azamiToplam - 1810))}`;
  return metin;
}

const ISTEM = [
  'Aşağıdaki oturum özetinden Türkçe bir ARŞİV NOTU yaz. İLK SATIR şu biçimde ayırt edici başlık olsun: "BAŞLIK: <3-9 kelime>".',
  'Başlık oturumun asıl işini ve somut konusunu söylesin (örnek: "BAŞLIK: Reklam paneli: Google Ads bağlayıcısı ve ödeme ayarı", "BAŞLIK: Fatura uygulaması: giriş ekranı düzeltmesi").',
  '"Oturum notu", "Devir notu", "Önceki oturumdan", "Genel çalışma" gibi genel başlık YASAK; kullanıcının ilk cümlesini de kopyalama.',
  'Sonra yalnız şu beş başlığı (## ile) aynen kullan, başka metin ekleme:',
  '## Hedef  ·  ## Kullanıcı kararları ve düzeltmeleri  ·  ## Yapılanlar  ·  ## Açık işler  ·  ## Ölçülmüş değerler / tuzaklar',
  'Kurallar: Her başlığın altında kısa madde işaretli satırlar olsun (toplam 10-60 satır). Somut yaz: dosya yolu, karar, sayı/ölçü, açık iş.',
  '"Çeşitli işler yapıldı", "bazı değişiklikler" gibi genel cümle yazma; aynı şeyi tekrarlama. Girdide olmayan bilgiyi uydurma.',
  'Kullanıcının koyduğu kural ve düzeltmeleri "Kullanıcı kararları" altına, tuzak ve ölçüleri son başlığa yaz. Bir başlıkta gerçekten bilgi yoksa tek satır "Yok." yaz.',
  'Türkçe karakterleri (ç ğ ı ö ş ü) doğru kullan. Parola, anahtar, token yazma. Çıktıda yalnız notun kendisi olsun.',
].join('\n');

// Model çıktısından notun gövdesi: ilk "Hedef" başlığından itibaren, kod çiti ve renk kodları atılır, gizli değerler maskelenir.
function govdeCikar(cikti, maskele = maskeleMetin) {
  const s = String(cikti || '').replace(/\x1b\[[0-9;]*m/g, '').replace(/```(?:markdown|md)?/gi, '').replace(/\r/g, '');
  const satirlar = s.split('\n');
  const i = satirlar.findIndex(l => { const b = /^\s{0,3}#{1,4}\s+(.+?)\s*$/.exec(l) || /^\s*\*\*([^*]+)\*\*\s*$/.exec(l); return b && /^hedef\b/.test(duz(b[1].replace(/[*_`:]/g, ''))); });
  if (i < 0) return null;
  return maskele(satirlar.slice(i).join('\n')).trim();
}

// Genel / ayırt edici olmayan başlıklar ("Oturum notu", "Devir notu", "Önceki oturumdan…", "Bridg3 işleri"…).
const GENEL_BASLIK = [/^(oturum|devir|arsiv|arşiv)\s*(notu|ozeti|özeti)?$/, /^oncekı|^onceki oturum|^önceki oturum/, /^bridg3\s*(isleri|işleri|calismasi|çalışması)?$/,
  /^(genel|cesitli|çeşitli)\b/, /^(hedef|yapilanlar|yapılanlar)$/, /^(yeni )?(oturum|sohbet)$/, /^not$/];
function baslikGenelMi(b) {
  const d = duz(b).replace(/[.:…]+$/, '').trim();
  return !d || d.length < 8 || d.split(' ').length < 2 || GENEL_BASLIK.some(r => r.test(d)) || /^oturum notu|^devir notu|^onceki oturumdan/.test(d);
}
// Model çıktısındaki "BAŞLIK: ..." satırı; yoksa ya da genelse null.
function baslikCikar(cikti) {
  const s = String(cikti || '').replace(/\x1b\[[0-9;]*m/g, '');
  const m = /^\s*(?:#{1,3}\s*)?(?:\*\*)?(?:ba[şŞsS]l[iİıI]k)(?:\*\*)?\s*:\s*(?:\*\*)?(.+?)\s*$/im.exec(s);
  if (!m) return null;
  const b = m[1].replace(/[*_`"“”]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90);
  return baslikGenelMi(b) ? null : b;
}

// Dosya başı + gövde: ön bilgi (oturum, cwd, tarih, durum: arsiv) ve başlık.
function notBicimle(govde, { kimlik, cwd = '', tarih, baslik = '' }) {
  const t = tarih instanceof Date ? tarih : new Date(tarih || Date.now());
  const gun = Number.isFinite(t.getTime()) ? t.toISOString().slice(0, 10) : '';
  return `---\noturum: ${kimlik}\ncwd: ${String(cwd).replace(/\n/g, ' ')}\ntarih: ${gun}\ndurum: arsiv\n---\n# ${kes(baslik, 90) || kimlik}\n\n${String(govde).trim()}\n`;
}

// Not üretir: en çok iki deneme (ikincisi sıradaki model + daha dar girdi); her biri kalite kapısından geçmeli.
// calistir({ model, istem, cwd, ayar }) → { kod, cikti } (oturum-dizini.varsayilanCalistir ile aynı sözleşme).
// Döner: { metin } (geçti) | { zayif: true, nedenler, metin? } | { hata } (model yok / hiç yanıt yok).
async function notUret(deger, { calistir, modeller = [], ayar = {}, cwd, kimlik, baslik, tarih, kapi = notKalitesi, zorunluBaslik = false } = {}) {
  if (!modeller.length) return { hata: 'model-yok' };
  let son = null, yanit = false;
  for (let deneme = 0; deneme < 2; deneme++) {
    const model = modeller[deneme % modeller.length];
    const girdi = notGirdisi(deger.c, { dar: deneme > 0 });
    let r;
    try { r = await calistir({ model, istem: `${ISTEM}\n\n---\n${girdi}`, cwd, ayar }); } catch { continue; }
    if (!r || r.kod !== 0) continue;
    const govde = govdeCikar(r.cikti);
    if (!govde) { yanit = true; son = { zayif: true, nedenler: ['bicim'] }; continue; }
    yanit = true;
    const yeniBaslik = baslikCikar(r.cikti) || (zorunluBaslik ? null : baslik);
    if (!yeniBaslik) { son = { zayif: true, nedenler: ['baslik-genel'] }; continue; }
    const metin = notBicimle(govde, { kimlik, cwd: deger.cwd ?? '', tarih, baslik: yeniBaslik });
    const k = kapi(metin, { kullaniciMesaji: deger.kullaniciMesaji });
    if (k.gecti) return { metin, kapi: k, baslik: yeniBaslik };
    son = { zayif: true, nedenler: k.nedenler, metin };
  }
  return yanit ? son : { hata: 'model-yanit-yok' };
}

module.exports = { BASLIKLAR, bolumle, notKalitesi, devirNotuUygunMu, dokumMetni, cozumle, degerlilik, notGirdisi, govdeCikar, notBicimle, notUret, ISTEM, baslikGenelMi, baslikCikar };
