// Son sağlam sürüm (geri dönüş): duman testi (duman/calistir.js) geçince kaynağın çalışan parçaları
// ~/.cihaz-koprusu-masaustu/saglam/<commit>/ altına depo düzeniyle kopyalanır (son 3 tutulur):
//   masaustu/ana, masaustu/arayuz, masaustu/package.json, masaustu/node_modules (kaynağa bağ), ortak, eklenti, yerel,
//   sunucu/public, simge
// Böylece hem arayüz (güvenli kipteki "Son sağlam sürümle aç": bridg3:// protokol kökü geçici olarak buraya çevrilir) hem de
// ana süreç kodu (Bridg3.app başlatıcısı: baslatici/baslatici.js, açılışta çökerse BRIDG3_DEPO=<bu dizin> ile buradan açar)
// aynı commit'ten gelir. son.json son sağlam olanı gösterir. fs ve git dışarıdan verilir (test/saglam.test.js).
// Paketli uygulamada (paket/giris.js) duman testi yoktur: paketKopyasi uygulamanın kendi ağacını (paket.json dahil, node_modules kopyalanarak)
// 20 sn ayakta kalınca alır; ad paket.json'daki commit'tir.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../../ortak/kimlik.cjs');

const KOPYALANACAK = ['masaustu/ana', 'masaustu/arayuz', 'masaustu/package.json', 'ortak', 'mcp', 'yerel', 'sunucu/public', 'simge'];
const ISTEGE_BAGLI = ['paket.json']; // paketli uygulamada köktedir (paketli kipin işareti); kaynakta yoktur
// Kendi kurulumu paketinde (paket.json tur 'kendi') yerel sunucu da uygulamanın içindedir: yerel-sunucu.js mac-sunucu/sunucu.mjs'i
// DEPO'dan çözer, o da sunucu/src ve ws ister. Sağlam kopyadan açılınca da çalışsın diye bunlar varsa alınır; mac-sunucu/node_modules
// (ws) bağ değil kopyadır. Bizim kurulumda liste aynı kalır.
const KENDI_EK = ['mac-sunucu', 'sunucu/src', 'sunucu/sema.sql', 'sunucu/package.json'];
const kendiMi = (fsMod, depo) => { try { return JSON.parse(fsMod.readFileSync(path.join(depo, 'paket.json'), 'utf8'))?.tur === 'kendi'; } catch { return false; } };
const ATLANAN = new Set(['node_modules', '.git', '.DS_Store']);
const TUTULAN = 3;
const AD_DESENI = /^[0-9a-f]{7,40}(-kirli)?$|^zaman-\d{10,}$/;

const varsayilanKok = (ev = os.homedir()) => path.join(KIMLIK.kopruDizini('masaustu', ev), 'saglam');

// Depodaki commit (kısa); git yoksa ya da depo değilse zaman damgası. Çalışma ağacında değişiklik varsa "-kirli" eki.
function commitAl(depo, { calistir = execFileSync, simdi = Date.now } = {}) {
  try {
    const sha = String(calistir('git', ['-C', depo, 'rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).trim();
    if (!/^[0-9a-f]{7,40}$/.test(sha)) throw new Error('sha');
    const kirli = String(calistir('git', ['-C', depo, 'status', '--porcelain', '--', ...KOPYALANACAK], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).trim();
    return kirli ? `${sha}-kirli` : sha;
  } catch { return `zaman-${simdi()}`; }
}

const okuJson = (fsMod, yol) => { try { return JSON.parse(fsMod.readFileSync(yol, 'utf8')); } catch { return null; } };
// Bir kopya sağlam sayılır: işareti var, ana kod ve arayüz girişi yerinde.
function gecerli(fsMod, dizin) {
  const i = okuJson(fsMod, path.join(dizin, 'saglam.json'));
  return i && typeof i.zaman === 'number' && fsMod.existsSync(path.join(dizin, 'masaustu', 'arayuz', 'index.html')) && fsMod.existsSync(path.join(dizin, 'masaustu', 'ana', 'ana.js')) ? i : null;
}
// Kökteki geçerli kopyalar, yeniden eskiye.
function liste({ kok = varsayilanKok(), fsMod = fs } = {}) {
  let adlar = [];
  try { adlar = fsMod.readdirSync(kok); } catch { return []; }
  return adlar.filter(a => AD_DESENI.test(a)).map(a => ({ commit: a, dizin: path.join(kok, a), isaret: gecerli(fsMod, path.join(kok, a)) })).filter(k => k.isaret)
    .sort((a, b) => b.isaret.zaman - a.isaret.zaman).map(k => ({ commit: k.commit, dizin: k.dizin, zaman: k.isaret.zaman }));
}
// Commit adını arayüz için parçalar: { commit, kisa, kirli } ("-kirli" ayrılır, uzun sha 12 haneye kısaltılır).
function commitBicimle(commit) {
  const c = String(commit || '').trim();
  if (!c) return { commit: '', kisa: '', kirli: false };
  const kirli = c.endsWith('-kirli');
  const taban = kirli ? c.slice(0, -6) : c;
  const kisa = /^[0-9a-f]{13,}$/.test(taban) ? taban.slice(0, 12) : taban;
  return { commit: c, kisa, kirli };
}

// son.json okuma: { commit, dizin, zaman, duman }. Eski kayıtta duman alanı yoksa zaman damgasından 3/3 geçti varsayılır.
function sonOku({ kok = varsayilanKok(), fsMod = fs } = {}) {
  const s = okuJson(fsMod, path.join(kok, 'son.json'));
  if (!s || typeof s !== 'object') return null;
  const commit = typeof s.commit === 'string' && AD_DESENI.test(s.commit) ? s.commit : null;
  const dizin = typeof s.dizin === 'string' ? s.dizin : null;
  const zaman = typeof s.zaman === 'number' ? s.zaman : null;
  let duman = null;
  if (s.duman && typeof s.duman === 'object' && typeof s.duman.tamam === 'boolean' && typeof s.duman.zaman === 'number') {
    duman = { tamam: s.duman.tamam, gecti: Number(s.duman.gecti ?? (s.duman.tamam ? 3 : 0)), toplam: Number(s.duman.toplam ?? 3), zaman: s.duman.zaman };
  } else if (s.duman === undefined && commit && zaman !== null) {
    duman = { tamam: true, gecti: 3, toplam: 3, zaman };
  }
  if (!commit && !duman) return null;
  return { commit, dizin, zaman, duman };
}

// Duman testi sonucunu son.json'a yazar (mevcut son sağlam commit bilgisini korur).
function dumanKaydet({ kok = varsayilanKok(), tamam = true, gecti = 3, toplam = 3, fsMod = fs, simdi = Date.now } = {}) {
  fsMod.mkdirSync(kok, { recursive: true });
  const onceki = okuJson(fsMod, path.join(kok, 'son.json')) || {};
  const duman = { tamam: !!tamam, gecti: Number(gecti), toplam: Number(toplam), zaman: simdi() };
  const veri = { ...(onceki.commit ? { commit: onceki.commit, dizin: onceki.dizin, zaman: onceki.zaman } : {}), duman };
  fsMod.writeFileSync(path.join(kok, 'son.json'), JSON.stringify(veri));
  return duman;
}

// En son (ya da seçilen commit'teki) sağlam kopya: { commit, dizin, arayuz, ortak, zaman } ya da null.
function sonSaglam({ kok = varsayilanKok(), fsMod = fs, commit = null } = {}) {
  const l = liste({ kok, fsMod });
  const k = commit ? l.find(x => x.commit === commit) : l[0];
  return k ? { ...k, arayuz: path.join(k.dizin, 'masaustu', 'arayuz'), ortak: path.join(k.dizin, 'sunucu', 'public') } : null;
}

// Ayarlar ekranı için biçimlendirilmiş sağlam sürüm listesi (yeniden eskiye; hangisi en son ve hangisi etkin işaretlenir).
function surumListesi({ kok = varsayilanKok(), fsMod = fs, etkinCommit = null } = {}) {
  const l = liste({ kok, fsMod });
  const son = sonOku({ kok, fsMod });
  const enSonCommit = son?.commit && l.some(k => k.commit === son.commit) ? son.commit : (l[0]?.commit || null);
  return l.map(k => ({ ...commitBicimle(k.commit), zaman: k.zaman, enSon: k.commit === enSonCommit, etkin: k.commit === etkinCommit }));
}

function calisanCommit(depo, { fsMod = fs, calistir = execFileSync, simdi = Date.now } = {}) {
  const s = okuJson(fsMod, path.join(depo, 'saglam.json'));
  if (s && AD_DESENI.test(String(s.commit || ''))) return s.commit;
  const p = okuJson(fsMod, path.join(depo, 'paket.json'));
  if (p && AD_DESENI.test(String(p.commit || ''))) return p.commit;
  return commitAl(depo, { calistir, simdi });
}

// Ayarlar → Güvenlik ağı özeti: çalışan kodun commit'i, son duman testi, saklanan sağlam sürümler ve günlük durumu.
function guvenlikAgiDurumu({ depo, kok = varsayilanKok(), gunlukYolu = '', saglamKipi = null, fsMod = fs, calistir = execFileSync, simdi = Date.now } = {}) {
  const calisanHam = depo ? calisanCommit(depo, { fsMod, calistir, simdi }) : '';
  const etkinCommit = saglamKipi || calisanHam || null;
  const son = sonOku({ kok, fsMod });
  const surumler = surumListesi({ kok, fsMod, etkinCommit });
  return {
    calisan: commitBicimle(calisanHam),
    saglamKipi: saglamKipi ? commitBicimle(saglamKipi) : null,
    sonDuman: son?.duman || null,
    sonCommit: son?.commit || surumler[0]?.commit || null,
    surumler,
    gunlukYolu,
    gunlukVar: !!(gunlukYolu && fsMod.existsSync(gunlukYolu)),
  };
}

// modulKopya: node_modules bağ yerine kopyalanır (paketli uygulama: uygulama güncellenince bağ boşta kalır; yalnız node-pty ve xterm var).
function kopyaAl({ depo, kok = varsayilanKok(), commit, duman, fsMod = fs, simdi = Date.now, tut = TUTULAN, modulKopya = false, kopyala = (k, h) => fsMod.cpSync(k, h, { recursive: true, filter: y => !ATLANAN.has(path.basename(y)) }) }) {
  commit ??= commitAl(depo);
  if (!AD_DESENI.test(commit)) throw new Error(`gecersiz commit adi: ${commit}`);
  const hedef = path.join(kok, commit), gecici = `${hedef}.yeni`;
  fsMod.mkdirSync(kok, { recursive: true });
  if (fsMod.existsSync(gecici)) fsMod.rmSync(gecici, { recursive: true, force: true });
  fsMod.mkdirSync(gecici, { recursive: true });
  for (const g of KOPYALANACAK) {
    const k = path.join(depo, g);
    if (!fsMod.existsSync(k)) throw new Error(`kopyalanacak yok: ${g}`);
    fsMod.mkdirSync(path.dirname(path.join(gecici, g)), { recursive: true });
    kopyala(k, path.join(gecici, g));
  }
  for (const g of ISTEGE_BAGLI) if (fsMod.existsSync(path.join(depo, g))) kopyala(path.join(depo, g), path.join(gecici, g));
  if (kendiMi(fsMod, depo)) {
    for (const g of KENDI_EK) {
      if (!fsMod.existsSync(path.join(depo, g))) continue;
      fsMod.mkdirSync(path.dirname(path.join(gecici, g)), { recursive: true });
      kopyala(path.join(depo, g), path.join(gecici, g));
    }
    const ws = path.join(depo, 'mac-sunucu', 'node_modules');
    if (fsMod.existsSync(ws)) fsMod.cpSync(ws, path.join(gecici, 'mac-sunucu', 'node_modules'), { recursive: true, dereference: true });
  }
  const modul = path.join(depo, 'masaustu', 'node_modules');
  if (fsMod.existsSync(modul)) {
    if (modulKopya) fsMod.cpSync(modul, path.join(gecici, 'masaustu', 'node_modules'), { recursive: true, dereference: true });
    else fsMod.symlinkSync(modul, path.join(gecici, 'masaustu', 'node_modules'), 'dir'); // electron, node-pty, xterm: kaynaktan
  }
  const an = simdi();
  fsMod.writeFileSync(path.join(gecici, 'saglam.json'), JSON.stringify({ commit, zaman: an, depo }));
  if (fsMod.existsSync(hedef)) fsMod.renameSync(hedef, `${hedef}.eski`);
  fsMod.renameSync(gecici, hedef);
  if (fsMod.existsSync(`${hedef}.eski`)) fsMod.rmSync(`${hedef}.eski`, { recursive: true, force: true });
  const kalan = liste({ kok, fsMod });
  const atilan = [];
  for (const k of kalan.slice(tut)) { fsMod.rmSync(k.dizin, { recursive: true, force: true }); atilan.push(k.commit); } // yalnız kökün doğrudan, adı desenli çocukları
  const oncekiSon = okuJson(fsMod, path.join(kok, 'son.json'));
  const dumanKaydi = duman === null ? (oncekiSon?.duman ?? null) : { tamam: true, gecti: 3, toplam: 3, ...(duman || {}), zaman: duman?.zaman ?? an };
  fsMod.writeFileSync(path.join(kok, 'son.json'), JSON.stringify({ commit, dizin: hedef, zaman: an, duman: dumanKaydi }));
  return { commit, hedef, atilan, tutulan: kalan.slice(0, tut).map(k => k.commit) };
}

// Paketli uygulamanın kendi ağacının kopyası (paket/giris.js, 20 sn ayakta kalınca): ad paket.json'daki commit (yoksa derleme zamanı), yani
// aynı sürümün her açılışı kopyayı yeniden yazmaz; kopya zaten geçerliyse yalnız son.json bu sürümü gösterir.
function paketKopyasi({ depo, kok = varsayilanKok(), fsMod = fs, simdi = Date.now, ...ek }) {
  const b = okuJson(fsMod, path.join(depo, 'paket.json')) || {};
  const commit = AD_DESENI.test(String(b.commit || '')) ? b.commit : (AD_DESENI.test(`zaman-${b.zaman}`) ? `zaman-${b.zaman}` : undefined);
  const hedef = commit && path.join(kok, commit);
  if (hedef && gecerli(fsMod, hedef)) {
    const oncekiSon = okuJson(fsMod, path.join(kok, 'son.json'));
    fsMod.writeFileSync(path.join(kok, 'son.json'), JSON.stringify({ commit, dizin: hedef, zaman: simdi(), duman: oncekiSon?.duman ?? null }));
    return { commit, hedef, atilan: [], tutulan: liste({ kok, fsMod }).slice(0, TUTULAN).map(k => k.commit), atlandi: true };
  }
  return kopyaAl({ depo, kok, commit, duman: null, fsMod, simdi, modulKopya: true, ...ek });
}

module.exports = { kopyaAl, paketKopyasi, sonSaglam, sonOku, dumanKaydet, commitBicimle, surumListesi, guvenlikAgiDurumu, liste, commitAl, varsayilanKok, KOPYALANACAK, KENDI_EK, TUTULAN };

