// Token tasarrufu 1. aşama: günlük ölçüm kaydı. Modelsiz ve ağsız; yalnız Claude oturum dökümlerini (projects/**/*.jsonl) okur.
// Her tamamlanmış gün ve hesap için ~/.cihaz-koprusu/tasarruf-olcum.jsonl'a bir satır ekler:
//   { tarih, hesap, girdi, cikti, onbellekOkuma, onbellekYazma, cagri, enBuyukBaglam, enBuyukOturum, olcum }
// girdi/cikti: input_tokens / output_tokens toplamı; onbellekOkuma/Yazma: cache_read / cache_creation toplamı (alt ajan dökümleri
// dahil); enBuyukBaglam: ana oturumlarda tek çağrıdaki en büyük bağlam (input + cache_read + cache_creation).
// Gün yerel saatle sayılır; bugün yazılmaz (gün bitmedi). Eksik kalan son 7 gün tek geçişte tamamlanır, yazılmış gün yinelenmez.
// Çağıranlar: `kopru baglam gunluk` ve servisin seyrek turu (servis.js tasarrufOlcumTuru → ayrı süreç, günde bir).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const GERI_GUN = 7;
const varsayilanDosya = () => path.join(KIMLIK.veriKoku(), 'tasarruf-olcum.jsonl');
const varsayilanDizinler = () => require('../ortak/roller.cjs').claudeDizinleri(); // Kural A: ikinci dizin yalnız bizim kipinde
const sayi = n => (Number.isFinite(Number(n)) ? Number(n) : 0);
const iki = n => String(n).padStart(2, '0');

function yerelGun(an) { const d = new Date(an); return `${d.getFullYear()}-${iki(d.getMonth() + 1)}-${iki(d.getDate())}`; }
function gunBasi(gun) { const [y, a, g] = gun.split('-').map(Number); return new Date(y, a - 1, g).getTime(); }
function oncekiGun(gun) { const [y, a, g] = gun.split('-').map(Number); return yerelGun(new Date(y, a - 1, g - 1).getTime()); }
const hesapAdi = kok => (path.basename(kok) === '.claude-ikinci' ? 'Mac-2' : 'Mac');

// Kayıtlı günler (dosyadaki tarih değerleri). Dosya günde bir-iki satır büyür; tamamı okunur.
function kayitliGunler(dosya) {
  const s = new Set();
  let metin = ''; try { metin = fs.readFileSync(dosya, 'utf8'); } catch { return s; }
  for (const satir of metin.split('\n')) { try { const o = JSON.parse(satir); if (o?.tarih) s.add(o.tarih); } catch {} }
  return s;
}

// Yazılması gereken günler: dünden geriye en çok geriGun gün, kayıtlı olmayanlar (eskiden yeniye).
function eksikGunler(dosya, simdi = Date.now(), geriGun = GERI_GUN) {
  const var_ = kayitliGunler(dosya), l = [];
  let g = oncekiGun(yerelGun(simdi));
  for (let i = 0; i < geriGun; i++, g = oncekiGun(g)) if (!var_.has(g)) l.push(g);
  return l.reverse();
}

// Servis kapısı: dünün kaydı yoksa true (ucuz; dökümler okunmaz).
const gerekliMi = (dosya = varsayilanDosya(), simdi = Date.now()) => !kayitliGunler(dosya).has(oncekiGun(yerelGun(simdi)));

// Bir hesabın taranacak dökümleri: projects/<proje>/*.jsonl (ana) ve projects/<proje>/<oturum>/subagents/*.jsonl (alt ajan).
function dokumler(kok, altSinir) {
  const l = [];
  const ekle = (yol, ana) => { try { if (fs.statSync(yol).mtimeMs >= altSinir) l.push({ yol, ana }); } catch {} };
  let projeler = []; try { projeler = fs.readdirSync(path.join(kok, 'projects'), { withFileTypes: true }); } catch { return l; }
  for (const p of projeler) {
    if (!p.isDirectory()) continue;
    const pd = path.join(kok, 'projects', p.name);
    let ogeler = []; try { ogeler = fs.readdirSync(pd, { withFileTypes: true }); } catch { continue; }
    for (const o of ogeler) {
      if (o.isFile() && o.name.endsWith('.jsonl')) ekle(path.join(pd, o.name), true);
      else if (o.isDirectory()) {
        const ad = path.join(pd, o.name, 'subagents');
        let alt = []; try { alt = fs.readdirSync(ad); } catch { continue; }
        for (const f of alt) if (f.endsWith('.jsonl')) ekle(path.join(ad, f), false);
      }
    }
  }
  return l;
}

const bosSatir = (tarih, hesap) => ({ tarih, hesap, girdi: 0, cikti: 0, onbellekOkuma: 0, onbellekYazma: 0, cagri: 0, enBuyukBaglam: 0, enBuyukOturum: null });

// gunler: ['YYYY-AA-GG', ...]. Döner: [{ tarih, hesap, ... }] (her gün × varolan hesap; kullanım yoksa sıfırlarla).
function olc({ claudeDizinleri = varsayilanDizinler(), gunler = [] } = {}) {
  if (!gunler.length) return [];
  const istenen = new Set(gunler);
  const bas = gunBasi(gunler.reduce((a, b) => (a < b ? a : b)));
  const bit = gunBasi(gunler.reduce((a, b) => (a > b ? a : b))) + 36 * 3600000; // yaz saati kayması için geniş üst sınır
  const sonuc = [];
  for (const kok of claudeDizinleri) {
    if (!fs.existsSync(path.join(kok, 'projects'))) continue;
    const hesap = hesapAdi(kok), satirlar = new Map(gunler.map(g => [g, bosSatir(g, hesap)])), gorulen = new Set();
    for (const { yol, ana } of dokumler(kok, bas)) {
      let metin; try { metin = fs.readFileSync(yol, 'utf8'); } catch { continue; }
      const oturum = path.basename(yol, '.jsonl');
      for (const s of metin.split('\n')) {
        if (!s.includes('"usage"')) continue; // JSON.parse pahalı: kullanım satırı olmayanı baştan at
        let o; try { o = JSON.parse(s); } catch { continue; }
        const u = o?.type === 'assistant' && o.message?.usage;
        if (!u) continue;
        const t = Date.parse(o.timestamp);
        if (!(t >= bas && t < bit)) continue;
        const gun = yerelGun(t);
        if (!istenen.has(gun)) continue;
        const cagri = `${o.message.id || ''}|${o.requestId || ''}`;
        if (cagri !== '|') { if (gorulen.has(cagri)) continue; gorulen.add(cagri); } // devam eden oturum geçmişi yinelenmesin
        const r = satirlar.get(gun);
        const okuma = sayi(u.cache_read_input_tokens), yazma = sayi(u.cache_creation_input_tokens), girdi = sayi(u.input_tokens);
        r.girdi += girdi; r.cikti += sayi(u.output_tokens); r.onbellekOkuma += okuma; r.onbellekYazma += yazma; r.cagri++;
        const baglam = girdi + okuma + yazma;
        if (ana && !o.isSidechain && baglam > r.enBuyukBaglam) { r.enBuyukBaglam = baglam; r.enBuyukOturum = oturum.slice(0, 8); }
      }
    }
    sonuc.push(...satirlar.values());
  }
  return sonuc.sort((a, b) => a.tarih.localeCompare(b.tarih) || a.hesap.localeCompare(b.hesap));
}

// Eksik günleri ölçüp dosyaya ekler. Döner: { yazilan: [satır], dosya }.
function gunlukYaz({ dosya = varsayilanDosya(), claudeDizinleri = varsayilanDizinler(), simdi = Date.now(), geriGun = GERI_GUN } = {}) {
  const gunler = eksikGunler(dosya, simdi, geriGun);
  const yazilan = olc({ claudeDizinleri, gunler }).map(r => ({ ...r, olcum: simdi }));
  if (yazilan.length) {
    fs.mkdirSync(path.dirname(dosya), { recursive: true });
    fs.appendFileSync(dosya, yazilan.map(r => JSON.stringify(r)).join('\n') + '\n');
  }
  return { yazilan, dosya };
}

// Son n günün kayıtları (kopru baglam gunluk çıktısı için).
function sonKayitlar(dosya = varsayilanDosya(), n = 7) {
  let metin = ''; try { metin = fs.readFileSync(dosya, 'utf8'); } catch { return []; }
  const l = [];
  for (const s of metin.split('\n')) { try { const o = JSON.parse(s); if (o?.tarih) l.push(o); } catch {} }
  const gunler = [...new Set(l.map(o => o.tarih))].sort().slice(-n);
  return l.filter(o => gunler.includes(o.tarih));
}

module.exports = { olc, gunlukYaz, gerekliMi, eksikGunler, kayitliGunler, sonKayitlar, yerelGun, oncekiGun, varsayilanDosya, GERI_GUN };
