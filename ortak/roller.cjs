'use strict';
// Roller okuma katmanı (belgeler: ~/Kopru-Gelen/tasarim-ucuncu-sahis/SARTNAME.md §2). Koda gömülü rol kuralları (işçi yuvaları,
// kademe → model, yasak listeleri, önce-ücretsiz zinciri, dağıtım sırası) tek düzenlenebilir ayardan okunur.
//
// Öncelik: kullanıcı dosyası (~/.cihaz-koprusu/roller.json; ortam BRIDG3_ROLLER_DOSYA yolu ezer) geçerliyse o, yoksa ya da
// geçersizse gömülü varsayılan = roller-sablon/bizim-duzen.json (bugünkü kodun birebir dökümü, davranış değişmez).
// Kullanıcı dosyasında olmayan katalog bölümleri (kademe_modelleri, ucretsiz_zincir, dagitim) gömülüden tamamlanır.
//
// GÜVENLİK (KESİN): SILME_YASAK ve GUVENLIK_YASAK taban listedir; hiçbir ayar onları kaldıramaz, kullanıcı yalnız ekler.
// Ücretli işçi (Mac-API, saglayici "claude-api") ayarla ücretsiz sayılamaz; ücretli OpenRouter yedeği yine yalnız
// ayar.opencode_ucretli === true ile çalışır (yerel/opencode-arka.js, bu katman o bayrağa dokunmaz).
//
// Bu dosya CommonJS'tir (.cjs): yerel/ ve masaustu/ana/ CommonJS modülleri require(esm)'e (Node 22.12+) bağlı kalmadan,
// servis eski Node ile de açılsın diye. ES modülü isteyen (sunucu, arayüz) ortak/roller.js'i kullanır (aynı işlevler).
// Bağımlılıksız; dosyaya YAZMAZ.

const fs = require('fs');
const os = require('os');
const path = require('path');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('./kimlik.cjs');

const SURUM = 1;
const KADEMELER = ['ucuz', 'normal', 'guclu'];
const TURLER = ['yonetici', 'isci'];
// Şartnamedeki sağlayıcılar + bugünkü işçilerin gerektirdikleri: claude-api (Claude API, token başına ücretli) ve
// gemini-api (Gemini API, token başına ücretli). gemini: Gemini CLI işçisi (abonelik girişi).
const SAGLAYICILAR = ['claude', 'claude-api', 'gemini-api', 'codex', 'gemini', 'opencode', 'openrouter', 'yerel'];
const EFORLAR = ['low', 'medium', 'high', 'xhigh', 'max'];
// ortak/bildirim-kural.js SEVIYELER ile aynı (o dosya ES modülü ve sunucuyla ortak; eşdeğerlik testi denetler).
const BILDIRIM_SEVIYELERI = ['onemli', 'kapali'];
const YASAK_PAKET_ADLARI = ['silme', 'guvenlik'];
const IZIN_ANAHTARLARI = ['yazma', 'ag', 'git_push', 'silme', 'disari_gonder', 'uzak_terminal'];
// Ayarla ücretsiz sayılamayan sağlayıcılar (onaysız ücretli çağrı yok).
const UCRETLI_SAGLAYICILAR = ['claude-api', 'gemini-api'];

// --- Taban yasak listeleri ---
// İzinsiz kipte de engellenen silme komutları (önek eşleşir; sudo silmeyi sarabildiği için listede).
const SILME_YASAK = Object.freeze(['rm', 'rmdir', 'unlink', 'shred', 'srm', 'trash', 'sudo', 'dd', 'diskutil', 'git clean', 'git reset --hard',
  'git push --force', 'git push -f', 'git branch -D', 'git branch -d', 'git checkout --', 'git restore', 'git stash drop', 'git stash clear',
  'git worktree remove', 'git rm',
  // Windows (PowerShell / cmd) karşılıkları
  'Remove-Item', 'ri', 'del', 'erase', 'rd', 'Clear-RecycleBin', 'Format-Volume', 'cmd /c del', 'cmd /c rd', 'cmd /c rmdir']);
// Güvenlik yasakları (kullanıcı kararı 7 Kas): işçi yayın yapamaz, uzak makineye bağlanamaz, Anahtar Zinciri'ni okuyamaz,
// kalıcı arka plan işi kuramaz, süreç öldüremez, Bridg3'ü yeniden başlatamaz. Komutu "bash -c" içine sarmak da yasak
// (sarılınca deny kuralı içeriği görmüyor, 7 Kas denendi). Normal iş (node, python, ffmpeg, git commit, yazma) serbest.
const GUVENLIK_YASAK = Object.freeze(['git push', ...['deploy', 'publish', 'd1', 'secret', 'r2', 'kv'].flatMap(k => [`wrangler ${k}`, `npx wrangler ${k}`]), 'npx vercel', 'firebase deploy', 'eas submit', 'fastlane',
  'ssh', 'scp', 'sftp', 'rsync -e ssh', 'security', 'launchctl', 'crontab', 'pkill', 'killall', 'shutdown', 'reboot',
  'bash -c', 'sh -c', 'zsh -c', 'eval',
  'node yerel/kopru.js guvenli-yeniden-baslat', 'node yerel/kopru.js kur', 'kopru guvenli-yeniden-baslat', 'kopru kur',
  'Stop-Process', 'Restart-Computer', 'Stop-Computer', 'schtasks', 'reg add', 'reg delete', 'powershell -c', 'powershell -Command', 'cmd /c']);
const TABAN_YASAK = Object.freeze({ silme: SILME_YASAK, guvenlik: GUVENLIK_YASAK });

const SABLON_DIZINI = path.join(__dirname, 'roller-sablon');
const SABLON_ADI = /^[a-z0-9][a-z0-9-]{0,39}$/;
const ROL_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const BAGLANTI_ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/;
const AZAMI_YASAK = 200;

const kopya = d => JSON.parse(JSON.stringify(d));
const nesneMi = d => !!d && typeof d === 'object' && !Array.isArray(d);
const metinMi = d => typeof d === 'string';
const doluMetin = d => typeof d === 'string' && d.trim().length > 0;
const essiz = l => [...new Set(l)];

function sablonOku(ad) {
  if (!SABLON_ADI.test(String(ad || ''))) throw new Error(`Geçersiz şablon adı: ${ad}`);
  return JSON.parse(fs.readFileSync(path.join(SABLON_DIZINI, `${ad}.json`), 'utf8'));
}
function sablonlar() {
  return fs.readdirSync(SABLON_DIZINI).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort();
}

// Şartname adlarını (doldurenler, hesap{etiket, veri_dizini}, gunluk_ust_usd) bu katmanın adlarına çevirir.
// Kanonik adlar görev tanımı ve envanterdekilerdir: baglantilar, hesap_etiketi, veri_dizini, gunluk_ust.
function normallestir(ham) {
  if (!nesneMi(ham)) return ham;
  const o = kopya(ham);
  if (!Array.isArray(o.baglantilar) && Array.isArray(o.doldurenler)) o.baglantilar = o.doldurenler;
  delete o.doldurenler;
  if (Array.isArray(o.baglantilar)) {
    o.baglantilar = o.baglantilar.map(b => {
      if (!nesneMi(b)) return b;
      const y = { ...b };
      if (nesneMi(y.hesap)) {
        if (y.hesap_etiketi == null && y.hesap.etiket != null) y.hesap_etiketi = y.hesap.etiket;
        if (y.veri_dizini == null && y.hesap.veri_dizini != null) y.veri_dizini = y.hesap.veri_dizini;
        delete y.hesap;
      }
      return y;
    });
  }
  if (Array.isArray(o.roller)) {
    o.roller = o.roller.map(r => {
      if (!nesneMi(r) || !nesneMi(r.maliyet)) return r;
      const m = { ...r.maliyet };
      if (m.gunluk_ust == null && m.gunluk_ust_usd != null) m.gunluk_ust = m.gunluk_ust_usd;
      delete m.gunluk_ust_usd;
      return { ...r, maliyet: m };
    });
  }
  return o;
}

function metinListesi(l, ad, hatalar, { bos = true } = {}) {
  if (!Array.isArray(l)) { hatalar.push(`${ad} bir liste olmalı`); return; }
  if (!bos && !l.length) hatalar.push(`${ad} boş olamaz`);
  for (const x of l) if (!doluMetin(x) || x.length > AZAMI_YASAK) { hatalar.push(`${ad} içinde geçersiz öğe: ${JSON.stringify(x)}`); return; }
}
function secimliMetin(d, ad, hatalar) {
  if (d != null && !metinMi(d)) hatalar.push(`${ad} metin olmalı`);
}

function rolDogrula(r, i, hatalar, gerekenler) {
  const ad = `roller[${i}]`;
  if (!nesneMi(r)) { hatalar.push(`${ad} nesne olmalı`); return; }
  if (!ROL_ID.test(String(r.id || ''))) hatalar.push(`${ad}.id geçersiz: ${JSON.stringify(r.id)}`);
  if (!doluMetin(r.ad)) hatalar.push(`${ad}.ad boş olamaz`);
  secimliMetin(r.aciklama, `${ad}.aciklama`, hatalar);
  if (!TURLER.includes(r.tur)) hatalar.push(`${ad}.tur yonetici ya da isci olmalı`);
  if (!nesneMi(r.kademe)) hatalar.push(`${ad}.kademe nesne olmalı`);
  else {
    if (!KADEMELER.includes(r.kademe.varsayilan)) hatalar.push(`${ad}.kademe.varsayilan geçersiz`);
    const iz = r.kademe.izinli;
    if (!Array.isArray(iz) || !iz.length || iz.some(k => !KADEMELER.includes(k))) hatalar.push(`${ad}.kademe.izinli geçersiz`);
    else if (!iz.includes(r.kademe.varsayilan)) hatalar.push(`${ad}.kademe.izinli varsayılanı içermeli`);
  }
  if (r.gerekenler != null) {
    if (!Array.isArray(r.gerekenler)) hatalar.push(`${ad}.gerekenler bir liste olmalı`);
    else for (const g of r.gerekenler) if (gerekenler && !gerekenler.includes(g)) hatalar.push(`${ad}.gerekenler bilinmeyen: ${JSON.stringify(g)}`);
  }
  if (r.izinler != null) {
    if (!nesneMi(r.izinler)) hatalar.push(`${ad}.izinler nesne olmalı`);
    else {
      for (const k of IZIN_ANAHTARLARI) if (r.izinler[k] != null && typeof r.izinler[k] !== 'boolean') hatalar.push(`${ad}.izinler.${k} doğru/yanlış olmalı`);
      if (r.izinler.klasorler != null) metinListesi(r.izinler.klasorler, `${ad}.izinler.klasorler`, hatalar);
    }
  }
  if (r.yasak_paketleri != null) {
    if (!Array.isArray(r.yasak_paketleri) || r.yasak_paketleri.some(p => !YASAK_PAKET_ADLARI.includes(p))) hatalar.push(`${ad}.yasak_paketleri yalnız silme/guvenlik içerebilir`);
  }
  if (r.yasaklar != null) metinListesi(r.yasaklar, `${ad}.yasaklar`, hatalar);
  if (r.maliyet != null) {
    if (!nesneMi(r.maliyet)) hatalar.push(`${ad}.maliyet nesne olmalı`);
    else {
      for (const k of ['ucretsiz_once', 'ucretli_yedek']) if (r.maliyet[k] != null && typeof r.maliyet[k] !== 'boolean') hatalar.push(`${ad}.maliyet.${k} doğru/yanlış olmalı`);
      const u = r.maliyet.gunluk_ust;
      if (u != null && !(typeof u === 'number' && Number.isFinite(u) && u >= 0)) hatalar.push(`${ad}.maliyet.gunluk_ust sıfır ya da pozitif sayı olmalı`);
    }
  }
  if (r.bildirim != null) {
    if (!nesneMi(r.bildirim) || !BILDIRIM_SEVIYELERI.includes(r.bildirim.seviye)) hatalar.push(`${ad}.bildirim.seviye onemli ya da kapali olmalı`);
    else if (r.bildirim.turler != null) metinListesi(r.bildirim.turler, `${ad}.bildirim.turler`, hatalar);
  }
  secimliMetin(r.ozel_istem, `${ad}.ozel_istem`, hatalar);
}

function baglantiDogrula(b, i, hatalar, rolIdleri) {
  const ad = `baglantilar[${i}]`;
  if (!nesneMi(b)) { hatalar.push(`${ad} nesne olmalı`); return; }
  if (!BAGLANTI_ID.test(String(b.id || ''))) hatalar.push(`${ad}.id geçersiz: ${JSON.stringify(b.id)}`);
  if (!rolIdleri.has(b.rol)) hatalar.push(`${ad}.rol bilinmeyen rol: ${JSON.stringify(b.rol)}`);
  if (!SAGLAYICILAR.includes(b.saglayici)) hatalar.push(`${ad}.saglayici geçersiz: ${JSON.stringify(b.saglayici)}`);
  for (const k of ['cli_yolu', 'veri_dizini', 'hesap_etiketi', 'model', 'cihaz']) secimliMetin(b[k], `${ad}.${k}`, hatalar);
  if (b.efor != null && !EFORLAR.includes(b.efor)) hatalar.push(`${ad}.efor geçersiz`);
  if (b.yedek_sira != null) metinListesi(b.yedek_sira, `${ad}.yedek_sira`, hatalar);
  if (b.aktif != null && typeof b.aktif !== 'boolean') hatalar.push(`${ad}.aktif doğru/yanlış olmalı`);
  if (b.sira != null && !(Number.isInteger(b.sira) && b.sira >= 1)) hatalar.push(`${ad}.sira 1 ya da büyük tam sayı olmalı`);
  if (b.yuvalar != null) metinListesi(b.yuvalar, `${ad}.yuvalar`, hatalar, { bos: false });
  if (b.havuz != null) {
    if (!nesneMi(b.havuz)) hatalar.push(`${ad}.havuz nesne olmalı`);
    else {
      if (b.havuz.yuvalar != null) metinListesi(b.havuz.yuvalar, `${ad}.havuz.yuvalar`, hatalar, { bos: false });
      if (b.havuz.ucretli != null && typeof b.havuz.ucretli !== 'boolean') hatalar.push(`${ad}.havuz.ucretli doğru/yanlış olmalı`);
    }
  }
}

// Gereken adları: taban (mcp/isci-sec.js TABAN_GEREKENLER; eski isci-sec'te GEREKENLER) ∪ dosyanın kendi "gerekenler"
// kataloğu ({ ad: görünen ad }, yalnız ekler; kurallar isci-sec ekGerekenHatalari). Taban okunamazsa denetim atlanır (null).
let isciSecOnbellek;
function isciSecAl() {
  if (isciSecOnbellek === undefined) { try { isciSecOnbellek = require('../mcp/isci-sec.js'); } catch { isciSecOnbellek = null; } }
  return isciSecOnbellek;
}
function gerekenAdlari(o) {
  const I = isciSecAl();
  if (!I) return null;
  const ek = nesneMi(o && o.gerekenler) ? Object.keys(o.gerekenler) : [];
  return [...Object.keys(I.TABAN_GEREKENLER || I.GEREKENLER), ...ek];
}

// Şema doğrulama. Döner: { gecerli, hatalar[], deger } (deger normalleştirilmiş kopya; geçersizse null).
function dogrula(ham) {
  const hatalar = [];
  const o = normallestir(ham);
  if (!nesneMi(o)) return { gecerli: false, hatalar: ['kök bir nesne olmalı'], deger: null };
  if (o.surum !== SURUM) hatalar.push(`surum ${SURUM} olmalı`);
  secimliMetin(o.sablon, 'sablon', hatalar);
  if (!Array.isArray(o.roller) || !o.roller.length) hatalar.push('roller boş olmayan bir liste olmalı');
  else {
    o.roller.forEach((r, i) => rolDogrula(r, i, hatalar, gerekenAdlari(o)));
    const idler = o.roller.map(r => r && r.id);
    if (new Set(idler).size !== idler.length) hatalar.push('rol kimlikleri tekrar ediyor');
    const yon = o.roller.filter(r => r && r.tur === 'yonetici').length;
    if (yon !== 1) hatalar.push(`tam bir yönetici rolü olmalı (bulunan: ${yon})`);
  }
  if (o.gerekenler != null) {
    const I = isciSecAl();
    if (I && typeof I.ekGerekenHatalari === 'function') hatalar.push(...I.ekGerekenHatalari(o.gerekenler));
    else if (!nesneMi(o.gerekenler)) hatalar.push('gerekenler nesne olmalı');
  }
  if (o.baglantilar != null && !Array.isArray(o.baglantilar)) hatalar.push('baglantilar bir liste olmalı');
  const baglantilar = Array.isArray(o.baglantilar) ? o.baglantilar : [];
  const rolIdleri = new Set(Array.isArray(o.roller) ? o.roller.map(r => r && r.id) : []);
  baglantilar.forEach((b, i) => baglantiDogrula(b, i, hatalar, rolIdleri));
  const bIdler = baglantilar.map(b => b && b.id);
  if (new Set(bIdler).size !== bIdler.length) hatalar.push('bağlantı kimlikleri tekrar ediyor');
  for (const b of baglantilar) for (const y of (nesneMi(b) && Array.isArray(b.yedek_sira) ? b.yedek_sira : [])) if (!bIdler.includes(y)) hatalar.push(`${b.id}.yedek_sira bilinmeyen bağlantı: ${y}`);
  if (o.kademe_modelleri != null) {
    if (!nesneMi(o.kademe_modelleri)) hatalar.push('kademe_modelleri nesne olmalı');
    else for (const [s, t] of Object.entries(o.kademe_modelleri)) {
      if (!nesneMi(t) || KADEMELER.some(k => !doluMetin(t[k]))) hatalar.push(`kademe_modelleri.${s} her kademe için model adı içermeli`);
    }
  }
  if (o.yasak_paketleri != null) {
    if (!nesneMi(o.yasak_paketleri)) hatalar.push('yasak_paketleri nesne olmalı');
    else for (const [p, l] of Object.entries(o.yasak_paketleri)) {
      if (!YASAK_PAKET_ADLARI.includes(p)) hatalar.push(`yasak_paketleri.${p} bilinmeyen paket`);
      else metinListesi(l, `yasak_paketleri.${p}`, hatalar);
    }
  }
  if (o.ucretsiz_zincir != null) {
    const z = o.ucretsiz_zincir;
    if (!nesneMi(z)) hatalar.push('ucretsiz_zincir nesne olmalı');
    else {
      if (z.yuva_birincil != null && (!nesneMi(z.yuva_birincil) || !doluMetin(z.yuva_birincil.A) || !doluMetin(z.yuva_birincil.B))) hatalar.push('ucretsiz_zincir.yuva_birincil A ve B model adı içermeli');
      if (z.ucretli_yedek_model != null && !doluMetin(z.ucretli_yedek_model)) hatalar.push('ucretsiz_zincir.ucretli_yedek_model metin olmalı');
    }
  }
  if (o.dagitim != null) {
    if (!nesneMi(o.dagitim)) hatalar.push('dagitim nesne olmalı');
    else if (o.dagitim.ucuz_once != null) metinListesi(o.dagitim.ucuz_once, 'dagitim.ucuz_once', hatalar);
  }
  return { gecerli: hatalar.length === 0, hatalar, deger: hatalar.length ? null : o };
}

// Gömülü düzen: bizim kurulumda bizim-duzen; dağıtılan "kendi kurulumu" paketinde (paket.json tur 'kendi') tek-claude —
// roller.json yokken yeni kullanıcı bizim işçi/hesap düzenimize düşmesin.
function gomuluSablonAdi(depo, fsMod) {
  try { return require('./kimlik.cjs').kendiPaketi(depo, fsMod) ? 'tek-claude' : 'bizim-duzen'; } catch { return 'bizim-duzen'; }
}
// Kendi paketinin gömülü şablonu (tek-claude) yalnız rol ve bağlantı taşır; eksik katalog bölümleri genel değerlerle tamamlanır:
// kademe → model ve ücretsiz zincir model adları bizim-duzen'den (kişisel değil), dağıtım sırası boş (oradaki işçi adları bize özel).
// Yoksa dagitici.js yüklenirken kademeModelleri() çöker ve uygulama açılmaz. bizim-duzen'de hepsi dosyada var, değişmez.
function gomuluHazirla(ad) {
  const d = dogrula(sablonOku(ad));
  if (!d.gecerli) throw new Error('Gömülü roller şablonu geçersiz: ' + d.hatalar.join('; '));
  const o = d.deger;
  if (ad !== 'bizim-duzen' && (o.kademe_modelleri == null || o.ucretsiz_zincir == null || o.dagitim == null)) {
    const genel = sablonOku('bizim-duzen');
    if (o.kademe_modelleri == null) o.kademe_modelleri = kopya(genel.kademe_modelleri);
    if (o.ucretsiz_zincir == null) o.ucretsiz_zincir = kopya(genel.ucretsiz_zincir);
    if (o.dagitim == null) o.dagitim = { ucuz_once: [] };
  }
  return o;
}
let gomuluOnbellek = null;
function gomulu() {
  if (!gomuluOnbellek) gomuluOnbellek = gomuluHazirla(gomuluSablonAdi());
  return kopya(gomuluOnbellek);
}

function rollerYolu({ env = process.env, ev = os.homedir() } = {}) {
  return env.BRIDG3_ROLLER_DOSYA ? path.resolve(env.BRIDG3_ROLLER_DOSYA) : path.join(KIMLIK.veriKoku(ev), 'roller.json');
}

// Döner: { kaynak: 'kullanici' | 'gomulu', yol, hatalar[], ayar }. Dosya yoksa sessizce gömülü; okunamaz ya da geçersizse
// gömülü + hatalar (servis bozuk dosyayla çökmez, eski davranışla sürer).
function yukle(secenek = {}) {
  const yol = secenek.yol || rollerYolu(secenek);
  let metin;
  try { metin = fs.readFileSync(yol, 'utf8'); } catch (e) {
    if (e && e.code === 'ENOENT') return { kaynak: 'gomulu', yol, hatalar: [], ayar: gomulu() };
    return { kaynak: 'gomulu', yol, hatalar: [`okunamadı: ${e.message}`], ayar: gomulu() };
  }
  let ham;
  try { ham = JSON.parse(metin); } catch (e) { return { kaynak: 'gomulu', yol, hatalar: [`JSON hatası: ${e.message}`], ayar: gomulu() }; }
  const d = dogrula(ham);
  if (!d.gecerli) return { kaynak: 'gomulu', yol, hatalar: d.hatalar, ayar: gomulu() };
  const varsayilan = gomulu();
  const ayar = d.deger;
  for (const k of ['kademe_modelleri', 'ucretsiz_zincir', 'dagitim']) if (ayar[k] == null) ayar[k] = varsayilan[k];
  if (ayar.baglantilar == null) ayar.baglantilar = [];
  return { kaynak: 'kullanici', yol, hatalar: [], ayar };
}

// Süreç başına bir kez yüklenir (modüller sabitlerini yüklenirken alır; değişiklik yeniden başlatmayla geçerli olur).
let etkinOnbellek = null;
function etkin() {
  if (!etkinOnbellek) {
    etkinOnbellek = yukle();
    // Kullanıcı dosyasındaki ek gerekenler bu süreçteki işçi seçimine de geçer (dosya yoksa dokunulmaz).
    if (etkinOnbellek.kaynak === 'kullanici' && etkinOnbellek.ayar.gerekenler) {
      try { const I = isciSecAl(); if (I && I.gerekenlerAyarla) I.gerekenlerAyarla(etkinOnbellek.ayar.gerekenler); } catch {}
    }
    if (etkinOnbellek.hatalar.length) {
      try { console.error(`[roller] ${etkinOnbellek.yol} kullanılmadı, gömülü düzenle sürülüyor: ${etkinOnbellek.hatalar.slice(0, 5).join('; ')}`); } catch {}
    }
  }
  return etkinOnbellek;
}
function sifirla() { etkinOnbellek = null; }
const ayarAl = a => (a && a.roller ? a : etkin().ayar);

// --- Türetilmiş değerler (modüllerin bugünkü sabitleri) ---
const baglantiListesi = a => (ayarAl(a).baglantilar || []).filter(b => b.aktif !== false);

// Havuz işçileri (yerel/dagitici.js IS): havuz bölümü olan etkin bağlantılar, dosyadaki sırayla.
function havuzIscileri(a) {
  return baglantiListesi(a).filter(b => nesneMi(b.havuz)).map(b => b.id);
}
// Ücretli işçiler (dagitici UCRETLI_ISCILER): dosyada ücretli işaretli ya da sağlayıcısı ücretli olanlar. Ayarla
// ücretsizleştirilemez.
function ucretliIsciler(a) {
  return baglantiListesi(a).filter(b => nesneMi(b.havuz) && (b.havuz.ucretli === true || UCRETLI_SAGLAYICILAR.includes(b.saglayici))).map(b => b.id);
}
// Dağıtım yuvaları (dagitici HESAP_YUVALARI): havuz.yuvalar tanımlı işçiler.
function havuzYuvalari(a) {
  const o = {};
  for (const b of baglantiListesi(a)) if (nesneMi(b.havuz) && Array.isArray(b.havuz.yuvalar)) o[b.id] = b.havuz.yuvalar.slice();
  return o;
}
// Görünüm yuvaları (masaustu/ana/isciler.js HESAP_YUVALARI): yuvalar tanımlı bağlantılar.
function gorunumYuvalari(a) {
  const o = {};
  for (const b of baglantiListesi(a)) if (Array.isArray(b.yuvalar)) o[b.id] = b.yuvalar.slice();
  return o;
}
// Kademe → model (dagitici MODEL): KADEMELER sırasıyla dizi.
function kademeModelleri(a, saglayici = 'claude') {
  const t = (ayarAl(a).kademe_modelleri || {})[saglayici] || gomulu().kademe_modelleri[saglayici];
  return t ? KADEMELER.map(k => t[k]) : null;
}
// Bağlantının rolündeki izinli kademeler; rol ya da bağlantı yoksa null.
function izinliKademeler(baglantiId, a) {
  const ay = ayarAl(a);
  const b = (ay.baglantilar || []).find(x => x.id === baglantiId);
  const r = b && ay.roller.find(x => x.id === b.rol);
  return r && r.kademe && Array.isArray(r.kademe.izinli) ? r.kademe.izinli.slice() : null;
}
// Ucuz iş önce bunlara sorulur (dagitici planla).
function ucuzOnce(a) {
  const l = (ayarAl(a).dagitim || {}).ucuz_once;
  return Array.isArray(l) ? l.slice() : [];
}
// Yasak listesi: taban (silme + güvenlik, kaldırılamaz) ∪ dosyadaki paket ekleri ∪ işçi rollerinin ek yasakları.
// Sıra: taban silme, taban güvenlik, sonra ekler (tekrarsız). Dosya ne derse desin taban hep başta ve eksiksizdir.
function paketListesi(paket, a) {
  const ek = (ayarAl(a).yasak_paketleri || {})[paket];
  return essiz([...TABAN_YASAK[paket], ...(Array.isArray(ek) ? ek.filter(doluMetin) : [])]);
}
function isciYasaklari(a) {
  const ay = ayarAl(a);
  const ekler = [];
  for (const r of ay.roller) if (r.tur === 'isci' && Array.isArray(r.yasaklar)) ekler.push(...r.yasaklar.filter(doluMetin));
  return essiz([...paketListesi('silme', ay), ...paketListesi('guvenlik', ay), ...ekler]);
}
// Önce-ücretsiz zinciri (yerel/opencode-arka.js): yuva birincil modelleri ve tek ücretli yedek model adı. Ücretli yedeğin
// çalışması ayrıca ayar.opencode_ucretli === true ister (bu katman açamaz).
function ucretsizZincir(a) {
  const z = { ...gomulu().ucretsiz_zincir, ...(ayarAl(a).ucretsiz_zincir || {}) };
  return { yuva_birincil: { ...z.yuva_birincil }, ucretli_yedek_model: z.ucretli_yedek_model };
}
// OpenCode bağlantılarının ayrı veri dizinleri (opencode-arka VARSAYILAN_VERI_DIZINLERI).
function veriDizinleri(saglayicilar = ['opencode', 'openrouter'], a) {
  const o = {};
  for (const b of baglantiListesi(a)) if (saglayicilar.includes(b.saglayici) && doluMetin(b.veri_dizini)) o[b.id] = b.veri_dizini;
  return o;
}

// --- İşçi adından sağlayıcı (sabit ad eşitliği yerine) ---
// Sıra: (1) roller.json bağlantısı (id, yuvalar ya da havuz.yuvalar adı içeriyorsa onun saglayici'si; pasif bağlantı da sayılır),
// (2) yalnız bizim kipinde eski ad tablosu (bizim-duzen.json bağlantısı yoksa da eski adlar aynı sağlayıcıya gider),
// (3) yuva eki: <ad>-CX codex, -GM gemini, -OC opencode, -OR openrouter, -Yerel yerel, -API claude-api, -GA gemini-api
// (kendi kipindeki yuva adları <ana cihaz>-<EK>). Kural A: kendi kipinde ikinci hesap adları (-2, -OC2) hiçbir sağlayıcıya
// eşlenmez (null). Bilinmeyen ad null.
const OPENCODE_AILESI = ['opencode', 'openrouter', 'yerel'];
const ESKI_ADLAR = Object.freeze({
  Mac: 'claude', Win: 'claude', 'Mac-2': 'claude', 'Win-2': 'claude', 'Mac-CX': 'codex', 'Win-CX': 'codex', 'Mac-GM': 'gemini', 'Win-GM': 'gemini',
  'Mac-OC': 'opencode', 'Win-OC': 'opencode', 'Mac-OC2': 'opencode', 'Mac-OR': 'opencode', 'Mac-Yerel': 'yerel',
  'Mac-API': 'claude-api', 'Mac-GA': 'gemini-api',
});
const YUVA_EKLERI = [[/-CX$/i, 'codex'], [/-GM$/i, 'gemini'], [/-OC2$/i, 'opencode'], [/-OC$/i, 'opencode'], [/-OR$/i, 'openrouter'],
  [/-YEREL$/i, 'yerel'], [/-API$/i, 'claude-api'], [/-GA$/i, 'gemini-api'], [/-2$/, 'claude']];
// İkinci hesap yuvası adı: ikinci Claude (…-2) ya da ikinci OpenCode veri dizini (…-OC2).
const ikinciHesapAdiMi = ad => /-(2|OC2)$/i.test(String(ad || ''));
const kendiMi = kendi => (typeof kendi === 'boolean' ? kendi : KIMLIK.kendiPaketi());
// Kural A: ikinci Claude / OpenCode hesabı yalnız bizim kipinde.
const ikinciHesapAcikMi = kendi => !kendiMi(kendi);
function saglayicisi(id, { ayar, kendi } = {}) {
  const ad = typeof id === 'string' ? id.trim() : '';
  if (!ad) return null;
  const k = kendiMi(kendi);
  if (k && ikinciHesapAdiMi(ad)) return null;
  let liste = [];
  try { liste = ayarAl(ayar).baglantilar || []; } catch {}
  for (const b of liste) {
    if (!nesneMi(b) || !SAGLAYICILAR.includes(b.saglayici)) continue;
    const yuvalar = [b.id, ...(Array.isArray(b.yuvalar) ? b.yuvalar : []), ...(nesneMi(b.havuz) && Array.isArray(b.havuz.yuvalar) ? b.havuz.yuvalar : [])];
    if (yuvalar.includes(ad)) return b.saglayici;
  }
  if (!k && ESKI_ADLAR[ad]) return ESKI_ADLAR[ad];
  for (const [desen, s] of YUVA_EKLERI) if (desen.test(ad)) return s;
  return null;
}
// Köprü yuvasının ayar.json'undan ({ tur, cihaz, havuz_isci }) sağlayıcı. tur yoksa Claude Code yuvası.
const TUR_SAGLAYICI = Object.freeze({ codex: 'codex', gemini: 'gemini', api: 'claude-api', 'gemini-api': 'gemini-api' });
function yuvaSaglayicisi(yuvaAyar, secenek = {}) {
  if (!nesneMi(yuvaAyar)) return null;
  const k = kendiMi(secenek.kendi);
  const ad = doluMetin(yuvaAyar.havuz_isci) ? yuvaAyar.havuz_isci : yuvaAyar.cihaz;
  if (k && (ikinciHesapAdiMi(yuvaAyar.cihaz) || ikinciHesapAdiMi(yuvaAyar.havuz_isci))) return null;
  if (TUR_SAGLAYICI[yuvaAyar.tur]) return TUR_SAGLAYICI[yuvaAyar.tur];
  if (yuvaAyar.tur === 'opencode') {
    const s = saglayicisi(ad, secenek);
    return OPENCODE_AILESI.includes(s) ? s : 'opencode';
  }
  return yuvaAyar.tur ? null : 'claude';
}
const opencodeAilesiMi = s => OPENCODE_AILESI.includes(s);
// Bir sağlayıcının bağlantıları (etkin olanlar, dosya sırasıyla): kendi kipinde işçi listesi buradan türetilir.
const saglayiciBaglantilari = (saglayici, a) => baglantiListesi(a).filter(b => (Array.isArray(saglayici) ? saglayici : [saglayici]).includes(b.saglayici));
// Claude yapılandırma dizinleri (oturum/kota/bağlam ölçümü): bizim kipinde ~/.claude ve ~/.claude-ikinci, kendi kipinde yalnız ~/.claude.
const claudeDizinleri = (ev = os.homedir(), kendi) => [path.join(ev, '.claude'), ...(ikinciHesapAcikMi(kendi) ? [path.join(ev, '.claude-ikinci')] : [])];

// Kendi kipinde işçi listesi: roller bağlantıları (etkin) ve kurulu köprü yuvaları (KIMLIK.kopruDizini(ek)/ayar.json'daki
// tur ve cihaz). Ad sabit değildir; sağlayıcı bağlantıdan, yoksa yuva türünden gelir. İkinci hesap yuvaları yalnız bizim kipinde.
const YUVA_DIZIN_EKLERI = Object.freeze(['gm', 'cx', 'oc', 'or', 'yerel', 'api', 'ga']);
function jsonOku(dosya) { try { return JSON.parse(fs.readFileSync(dosya, 'utf8')); } catch { return null; } }
function yuvaIscileri({ ev = os.homedir(), oku = jsonOku, kendi } = {}) {
  const k = kendiMi(kendi);
  const ekler = [null, ...(k ? [] : ['2']), ...YUVA_DIZIN_EKLERI, ...(k ? [] : ['oc2'])];
  const sonuc = [];
  for (const ek of ekler) {
    const dizin = ek ? KIMLIK.kopruDizini(ek, ev) : KIMLIK.veriKoku(ev);
    const a = oku(path.join(dizin, 'ayar.json'));
    if (!nesneMi(a) || !doluMetin(a.cihaz)) continue;
    const saglayici = yuvaSaglayicisi(a, { kendi: k });
    if (!saglayici) continue;
    sonuc.push({ ad: doluMetin(a.havuz_isci) ? a.havuz_isci : a.cihaz, cihaz: a.cihaz, saglayici, dizin, ana: !ek });
  }
  return sonuc;
}
function isciListesi({ ayar, ev, oku, kendi } = {}) {
  const k = kendiMi(kendi);
  const liste = [];
  const ekle = x => { if (x.ad && !liste.some(y => y.ad === x.ad) && !(k && ikinciHesapAdiMi(x.ad))) liste.push(x); };
  // Havuzu olan bağlantı dağıtım işçisidir (tek-claude gibi tek hesaplı düzende rol bağlantıları aynı hesaptır, işçi sayılmaz).
  for (const b of baglantiListesi(ayar)) if (nesneMi(b.havuz)) ekle({ ad: b.id, saglayici: b.saglayici, yonetici: false, havuz: true });
  for (const y of yuvaIscileri({ ev, oku, kendi: k })) ekle({ ad: y.ad, saglayici: y.saglayici, yonetici: y.ana });
  return liste;
}
// Eşzamanlı sınır tablosu: { işçi adı: sınır }; sınır sağlayıcıya göre (saglayiciSiniri[saglayici], işlevse işçi adıyla çağrılır).
function sinirTablosu(saglayiciSiniri, liste) {
  const o = {};
  for (const x of liste || []) {
    if (x.yonetici) continue;
    const v = saglayiciSiniri[x.saglayici];
    const n = typeof v === 'function' ? v(x.ad) : v;
    if (Number(n) > 0) o[x.ad] = Number(n);
  }
  return o;
}

module.exports = { gomuluSablonAdi, gomuluHazirla, YUVA_DIZIN_EKLERI, yuvaIscileri, isciListesi, sinirTablosu,
  OPENCODE_AILESI, ESKI_ADLAR, saglayicisi, yuvaSaglayicisi, opencodeAilesiMi, saglayiciBaglantilari, ikinciHesapAdiMi, ikinciHesapAcikMi, claudeDizinleri,
  SURUM, KADEMELER, TURLER, SAGLAYICILAR, EFORLAR, BILDIRIM_SEVIYELERI, YASAK_PAKET_ADLARI, UCRETLI_SAGLAYICILAR,
  SILME_YASAK, GUVENLIK_YASAK, TABAN_YASAK, SABLON_DIZINI,
  sablonOku, sablonlar, normallestir, dogrula, gomulu, rollerYolu, yukle, etkin, sifirla,
  havuzIscileri, ucretliIsciler, havuzYuvalari, gorunumYuvalari, kademeModelleri, izinliKademeler, ucuzOnce,
  paketListesi, isciYasaklari, ucretsizZincir, veriDizinleri,
};
