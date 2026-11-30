// Arayüz taraması: yorumlar atıldıktan sonra kodda Türkçe harf geçen satır sözlüğe taşınmamış metindir.
// dil.test.mjs kullanır; elle: node ortak/dil/tara.mjs [dosya ...]   (dosya verilmezse bütün arayüz)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ARAYUZ = [
  ['sunucu/public', /\.(js|html)$/],
  ['masaustu/arayuz', /\.(js|html)$/],
  ['masaustu/ana', /\.js$/],
  ['android/yerel', /\.js$/],
];
// Bu turda çevrilmeyenler (rapor: "çevrilmeyen istisnalar"). [dosya, satırda geçen desen]
export const ISTISNALAR = [
  // Oturum dizini: modele giden Türkçe istem (kelimeler Türkçe istenir) ve yalnız günlüğe yazılan iç hata metinleri; arayüzde görünmez.
  ['masaustu/ana/oturum-dizini.js', /./],
  // Oturum notu: modele giden Türkçe istem, notun Türkçe başlık/kalıp denetimleri ve kütüphane kategori adı; arayüzde görünmez.
  ['masaustu/ana/oturum-not.js', /./],
  ['masaustu/ana/oturum-kutuphane.js', /./],
  ['masaustu/ana/ana.js', "acilisYaz('oturum dizini kurulamadı'"],
  // Service worker sözlüğü içe aktaramaz: sayfa hiç açılmadıysa kullanılan Türkçe yedek (dil.test.mjs sözlükle aynılığını denetler).
  ['sunucu/public/sw.js', /^\s*(izin_ver|karar_iletilemedi|model_degisimi|model_oturum_yok):/],
  // Türkçe dilbilgisi kodu (metin değil): iyelik ve bulunma ekleri, yalnız Türkçede çalışır.
  ['sunucu/public/kullanici.js', "sesliler = 'aeıioöuü'"],
  ['sunucu/public/kullanici.js', "{ a: 'ın', ı: 'ın'"],
  ['sunucu/public/hesap.js', 'match(/[aıoueiöü]'],
  ['sunucu/public/hesap.js', '/[çfhkpsşt]$/i'],
  ['sunucu/public/bolumler.js', "sesliler = 'aeıioöuü'"],
  ['sunucu/public/bolumler.js', 'cihazının`'],
  ['sunucu/public/bolumler.js', "{ a: 'ın'"],
  ['masaustu/arayuz/ortak.js', "sesliler = 'aeıioöuü'"],
  ['masaustu/arayuz/ortak.js', "{ a: 'ın', ı: 'ın'"],
  // Düzenli ifade: görev isteminin Türkçe başlık biçimi (mcp/istemci.js gorevIstemi) ve kopru çıktısı.
  ['masaustu/ana/oturumlar.js', 'Cihaz Köprüsü'],
  ['masaustu/ana/veri.js', '/Vazgeçildi|'],
  ['sunucu/public/rutin-alan.js', "const EK = { 0: 'u'"], // ayın günü eki; mcp/rutin-ortak.js ile aynı
  // Kütüphane kategori adları veri (Mac'teki klasör adlarıyla eşleşir), arayüz metni değil.
  ['sunucu/public/kutuphane.js', 'const ONERILEN = ['],
  ['sunucu/public/kutuphane.js', 'const ONCELIK = ['],
  // Güvenli kip sayfası (masaustu/arayuz/guvenli.html + guvenli.js): arayüz ve sözlük yüklenemese de açılmalı, bu yüzden hiçbir
  // modüle bağlı değildir; en kısa metinler TR/EN ikisi birden gömülüdür (html'de lang="tr" satırları, betikte _tr anahtarları).
  ['masaustu/arayuz/guvenli.html', 'lang="tr"'],
  ['masaustu/arayuz/guvenli.js', /^\s*[a-z]+_tr:/],
  // Arama katlama tablosu (Türkçe harfleri ASCII'ye indirir; sunucu kutuphane.js ile aynı).
  ['sunucu/public/katla.js', 'const HARITA'],
  // whisper'ın sessizlikteki Türkçe uydurmalarını tanıyan düzenli ifadeler (eşleme, arayüz metni değil).
  ['masaustu/ana/ses-canli.js', /^\s*\/\^/],
];
// Sözlüğün kendisi (telefon kopyası sunucu/public/dil) taranmaz; metin oradadır.
export const SOZLUK = new Set(['sunucu/public/dil/tr.js', 'sunucu/public/dil/en.js', 'sunucu/public/dil/dil.js']);
// Kapsam dışı dosyalar (şimdilik yok).
export const KAPSAM_DISI = new Set([]);

export function yorumsuz(kaynak) {
  const bosalt = m => m.replace(/[^\n]/g, ' ');
  return kaynak.replace(/<!--[\s\S]*?-->/g, bosalt).replace(/\/\*[\s\S]*?\*\//g, bosalt)
    .split(/\r?\n/).map(l => l.replace(/(^|[\s;,{}()])\/\/.*$/, '$1')).join('\n');
}

function dosyalar(dizin, desen) {
  const tam = path.join(DEPO, dizin);
  if (!fs.existsSync(tam)) return [];
  return fs.readdirSync(tam, { recursive: true }).map(f => path.join(dizin, f).split(path.sep).join('/'))
    .filter(f => desen.test(f) && !f.includes('node_modules') && fs.statSync(path.join(DEPO, f)).isFile());
}

export function turkceSatirlar(dosya) {
  const satirlar = yorumsuz(fs.readFileSync(path.join(DEPO, dosya), 'utf8')).split('\n');
  return satirlar.map((s, i) => [i + 1, s]).filter(([, s]) => /[çğıöşüÇĞİÖŞÜ]/.test(s))
    .filter(([, s]) => !ISTISNALAR.some(([d, x]) => d === dosya && (x instanceof RegExp ? x.test(s) : s.includes(x))));
}


export function kalanSatirlar(liste) {
  const kalan = [];
  const hepsi = liste?.length ? liste.map(f => path.relative(DEPO, path.resolve(f)).split(path.sep).join('/'))
    : ARAYUZ.flatMap(([dizin, desen]) => dosyalar(dizin, desen)).filter(f => !SOZLUK.has(f) && !KAPSAM_DISI.has(f));
  for (const f of hepsi) for (const [n, s] of turkceSatirlar(f)) kalan.push(`${f}:${n}: ${s.trim().slice(0, 140)}`);
  return kalan;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const kalan = kalanSatirlar(process.argv.slice(2));
  for (const s of kalan) console.log(s);
  console.log(`${kalan.length} satır`);
}
