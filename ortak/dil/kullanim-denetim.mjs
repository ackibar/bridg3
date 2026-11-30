// Dil kullanım denetimi: sözlük anahtarları ile kodda geçen anahtarları karşılaştırır.
// Rapor: node ortak/dil/kullanim-denetim.mjs (rapor ~/Kopru-Gelen/dil-denetim.txt, ayrıca stdout).
// kullanim.test.mjs bu modülü kullanır; kod davranışına dokunmaz.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import tr from './tr.js';
import en from './en.js';
import { yorumsuz } from './tara.mjs';

export { yorumsuz };

export function tekrarliAnahtarlar(dosya) {
  const gorulen = new Map();
  const tekrar = [];
  fs.readFileSync(dosya, 'utf8').split(/\r?\n/).forEach((satir, i) => {
    const m = satir.match(/^\s*"([^"]+)"\s*:/);
    if (!m) return;
    if (gorulen.has(m[1])) tekrar.push(`${m[1]} (satır ${gorulen.get(m[1])} ve ${i + 1})`);
    else gorulen.set(m[1], i + 1);
  });
  return tekrar;
}

const BURASI = path.dirname(fileURLToPath(import.meta.url));
export const KOK = path.join(BURASI, '..', '..');
export const KOKLER = ['masaustu', 'sunucu/public', 'yerel'];
// Kullanım taraması bütün depoyu kapsar: anahtar başka modülde (sunucu/src, eklenti, android) geçebilir.
export const KULLANIM_KOKLERI = ['masaustu', 'sunucu', 'yerel', 'mcp', 'android', 'mac-sunucu', 'ortak', 'kutuphane', 'premiere-panel', 'tasarim'];
const ATLA = new Set(['sunucu/public/dil/tr.js', 'sunucu/public/dil/en.js', 'sunucu/public/dil/dil.js', 'ortak/dil/tr.js', 'ortak/dil/en.js', 'ortak/dil/dil.js']);

export function dosyalar(kokler = KULLANIM_KOKLERI) {
  const cikti = [];
  const gez = d => {
    for (const ad of fs.readdirSync(d)) {
      if (ad === 'node_modules' || ad === '.git') continue;
      const p = path.join(d, ad);
      if (fs.statSync(p).isDirectory()) gez(p);
      else if (/\.(js|mjs|html)$/.test(ad)) cikti.push(path.relative(KOK, p).split(path.sep).join('/'));
    }
  };
  for (const dizin of kokler) {
    const tam = path.join(KOK, dizin);
    if (fs.existsSync(tam)) gez(tam);
  }
  return cikti.filter(f => !ATLA.has(f));
}

const satirNo = (metin, indis) => metin.slice(0, indis).split('\n').length;

export function denetle() {
  const trK = new Set(Object.keys(tr));
  const enK = new Set(Object.keys(en));
  const hepsi = new Set([...trK, ...enK]);
  const onekler = new Set([...hepsi].map(k => k.split('.')[0]));
  const kullanilan = new Set();
  const aileler = [];
  const eksik = [];
  const dinamik = [];

  for (const dosya of dosyalar()) {
    const kapsamda = KOKLER.some(d => dosya === d || dosya.startsWith(`${d}/`));
    const k = yorumsuz(fs.readFileSync(path.join(KOK, dosya), 'utf8'));

    // 1) doğrudan t('...') / t("...")
    for (const m of k.matchAll(/\bt\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g)) {
      if (!hepsi.has(m[2])) { if (kapsamda) eksik.push({ dosya, satir: satirNo(k, m.index), anahtar: m[2] }); continue; }
      kullanilan.add(m[2]);
    }
    // 2) t(`sabit`) ve t(`onek.${...}`)
    for (const m of k.matchAll(/\bt\(\s*`((?:\\.|[^`\\])*)`/g)) {
      const govde = m[1];
      if (!govde.includes('${')) {
        if (!hepsi.has(govde)) { if (kapsamda) eksik.push({ dosya, satir: satirNo(k, m.index), anahtar: govde }); }
        else kullanilan.add(govde);
      } else {
        const onek = govde.split('${')[0];
        if (kapsamda) dinamik.push({ dosya, satir: satirNo(k, m.index), ifade: `t(\`${govde}\`)` });
        if (onek) aileler.push({ onek, dosya, satir: satirNo(k, m.index) });
      }
    }
    // 3) sarmalayıcılar: NAME = (k, ..) => ... t(`ONEK.${k}`) → NAME('ek') çağrıları
    const sarmal = [];
    for (const m of k.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:\(([^)]*)\)|([A-Za-z_$][\w$]*))\s*=>\s*[^;\n]*?\bt\(\s*`([^`$]*)\$\{\s*([A-Za-z_$][\w$]*)\s*\}`/g)) {
      const params = (m[2] || m[3] || '').split(',').map(x => x.trim().split(/\s|=/)[0]);
      if (params.includes(m[5])) sarmal.push({ ad: m[1], onek: m[4] });
    }
    for (const s of sarmal) {
      for (const m of k.matchAll(new RegExp(`\\b${s.ad}\\(\\s*(['"])((?:(?!\\1).)*)\\1`, 'g'))) {
        const anahtar = s.onek + m[2];
        if (!hepsi.has(anahtar)) { if (kapsamda) eksik.push({ dosya, satir: satirNo(k, m.index), anahtar: `${anahtar} (${s.ad}('${m[2]}'))` }); }
        else kullanilan.add(anahtar);
      }
    }
    // 4) kodluCevir k:, veri kodları, data-t ve doğrudan geçen anahtarlar (satır satır: kaçış/düzenli ifade
    //    karışmasın diye eşleştirme satır dışına taşmaz).
    for (const [i, satir] of k.split('\n').entries()) {
      if (kapsamda && /(?:^|[^\w$])(?:t|mt|km|trMetin|sunucuNedeni)\s*\(/.test(satir)) {
        // t(...) argümanındaki üç terimli/seçmeli anahtarlar da denetlenir; yalnız sözlükteki üst önekler.
        for (const m of satir.matchAll(/(['"])([a-z0-9_]+(?:\.[a-z0-9_]+)+)\1/g)) {
          if (!hepsi.has(m[2]) && onekler.has(m[2].split('.')[0])) eksik.push({ dosya, satir: i + 1, anahtar: m[2] });
        }
      }
      for (const m of satir.matchAll(/(['"])((?:\\.|(?!\1)[^\\])*)\1/g)) if (hepsi.has(m[2])) kullanilan.add(m[2]);
      for (const m of satir.matchAll(/(['"])([A-Za-z0-9_.]*[._])\1/g)) {
        if (m[2].length >= 4 && [...hepsi].some(x => x.startsWith(m[2]))) aileler.push({ onek: m[2], dosya, satir: i + 1 });
      }
    }
    // 5) herhangi bir şablon dizgesindeki sabit önek (neden.${kod} gibi): aile
    for (const m of k.matchAll(/`([^`$]*)\$\{/g)) {
      const onek = m[1];
      if (onek.length >= 4 && [...hepsi].some(x => x.startsWith(onek))) aileler.push({ onek, dosya, satir: 0 });
    }
  }

  for (const { onek } of aileler) for (const x of hepsi) if (x.startsWith(onek)) kullanilan.add(x);

  const kullanilmayan = [...hepsi].filter(x => !kullanilan.has(x)).sort();
  const gorulen = new Set();
  const eksikTek = eksik.filter(e => {
    const id = `${e.dosya}:${e.satir}:${e.anahtar}`;
    if (gorulen.has(id)) return false;
    gorulen.add(id);
    return true;
  }).sort((a, b) => (a.dosya + a.satir + a.anahtar).localeCompare(b.dosya + b.satir + b.anahtar));
  return {
    tr: trK.size,
    en: enK.size,
    enEksik: [...trK].filter(x => !enK.has(x)).sort(),
    trEksik: [...enK].filter(x => !trK.has(x)).sort(),
    eksik: eksikTek,
    dinamik,
    kullanilmayan,
  };
}

export function rapor(r) {
  const s = [];
  s.push('Dil denetimi — Bridg3 sözlüğü');
  s.push(`Tarih: ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`);
  s.push('Eksik anahtar kapsamı: masaustu/, sunucu/public/, yerel/ (*.js, *.mjs, *.html).');
  s.push('Kullanım (kullanılmayan) taraması: tüm depo (sözlük dosyaları ve node_modules hariç).');
  s.push('');
  s.push('## 1. Anahtar eşitliği');
  s.push(`tr.js: ${r.tr} anahtar · en.js: ${r.en} anahtar`);
  s.push(`en.js eksik: ${r.enEksik.length ? r.enEksik.join(', ') : 'yok'}`);
  s.push(`tr.js eksik: ${r.trEksik.length ? r.trEksik.join(', ') : 'yok'}`);
  s.push('');
  s.push('## 2. Kodda çağrılan ama sözlükte olmayan anahtarlar');
  if (!r.eksik.length) s.push('Yok.');
  for (const e of r.eksik) s.push(`${e.dosya}:${e.satir}: ${e.anahtar}`);
  s.push('');
  s.push('## 3. Sözlükte olup hiç kullanılmayan anahtarlar (silinmedi, yalnız listelendi)');
  s.push(`Toplam: ${r.kullanilmayan.length}`);
  if (!r.kullanilmayan.length) s.push('Yok.');
  for (const k of r.kullanilmayan) s.push(k);
  s.push('');
  s.push('## 4. Dinamik (statik olarak çözülemeyen) t() çağrıları');
  s.push(`${r.dinamik.length} çağrı; anahtar ailesi önekle eşleştirildi, tek tek doğrulanamaz.`);
  for (const d of r.dinamik) s.push(`${d.dosya}:${d.satir}: ${d.ifade}`);
  s.push('');
  s.push('## Yöntem');
  s.push('Yorumlar boşaltıldı; t(\'...\') ve t("...") sabitleri, t(`sabit`) ve bilinen');
  s.push('sarmalayıcılar (T/S/K/F gibi t(`önek.${k}`) tanımları) tarandı. Ayrıca kodluCevir');
  s.push('k: kodları, data-t ve sözlük anahtarıyla birebir aynı dizgeler kullanım sayıldı;');
  s.push('dinamik şablonların sabit önekiyle başlayan anahtarlar da kullanılmış kabul edildi.');
  return s.join('\n') + '\n';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = denetle();
  const metin = rapor(r);
  const hedef = path.join(os.homedir(), 'Kopru-Gelen', 'dil-denetim.txt');
  fs.mkdirSync(path.dirname(hedef), { recursive: true });
  fs.writeFileSync(hedef, metin);
  console.log(metin);
  console.log('rapor yazıldı:', hedef);
}
