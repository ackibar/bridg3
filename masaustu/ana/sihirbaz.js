// İlk kurulum sihirbazı (kendi kurulumu, üçüncü kişi): Başla → Depolama → Modeller → Rol düzeni → Telefon → Bilmen gerekenler.
// Arayüz: arayuz/bilesen/sihirbaz.js. Belgeler: ~/Kopru-Gelen/tasarim-ucuncu-sahis/SARTNAME.md §1.
//
// NE ZAMAN ÇIKAR (gerekMi): yalnız köprü hiç kurulmamışsa (köprü ayar.json'da sunucu_modu, sunucu ve anahtar yok) ya da
// sihirbaz yarıda kaldıysa (uygulama ayarı sihirbaz: 'suruyor'). Bulut sunucusuna bağlı bizim kurulumumuzda köprü ayarı dolu
// olduğu için hiç çıkmaz; deneme örneğinde (BRIDG3_DENEME, duman) de çıkmaz. "Var olan Bridg3'üme bağla" seçilirse burada
// hiçbir şey yazılmaz, mevcut katılma ekranı (ilk-kurulum.js) açılır.
//
// YAZILANLAR: uygulama ayarı sihirbaz ('suruyor' | 'bitti'); depolama mevcut depolama-sec kanalıyla; roller.json seçilen
// şablondan (roller.rollerYolu: ~/.cihaz-koprusu/roller.json ya da BRIDG3_ROLLER_DOSYA; önceki dosya .yedek-<zaman>);
// köprü ayar.json'a sunucu_modu 'yerel' (telefon adımından önce, yerel sunucu ve tünel o an başlar).
'use strict';
const fs = require('fs');
const path = require('path');
const roller = require('../../ortak/roller.cjs');

// Sihirbazda gösterilen şablonlar. bizim-duzen bize özel, burada yok.
const SABLONLAR = Object.freeze(['tek-claude', 'claude-ucretsiz']);
const DURUMLAR = Object.freeze(['suruyor', 'bitti']);
const UCRETSIZ_SAGLAYICILAR = ['opencode', 'openrouter'];

const okuJson = (f, v) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return v; } };
const bulutaBagliMi = a => !!(a && a.sunucu && !/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(String(a.sunucu)));

function gerekMi({ kopruAyar, uygulamaAyar, deneme = false, zorla = false } = {}) {
  if (deneme) return false;
  const s = uygulamaAyar?.sihirbaz;
  if (s === 'bitti') return false;
  if (s === 'suruyor') return !bulutaBagliMi(kopruAyar);
  // zorla: BRIDG3_SIHIRBAZ ya da kendi kurulumu paketi (ayrı userData, ilk açılış). Buluta ya da başka Bridg3'e bağlı köprüde yine çıkmaz.
  if (zorla) return !bulutaBagliMi(kopruAyar);
  const k = kopruAyar || {};
  return !k.sunucu_modu && !k.sunucu && !k.anahtar;
}

// Seçilen sağlayıcılara göre önerilen şablon.
function sablonOner(secili = []) {
  const s = new Set(secili);
  return s.has('claude') && UCRETSIZ_SAGLAYICILAR.some(x => s.has(x)) ? 'claude-ucretsiz' : 'tek-claude';
}

// Şablonu seçime göre hazırlar: işaretlenmeyen ücretsiz sağlayıcıların bağlantıları kapalı gelir (aktif:false).
// Claude bağlantıları kalır (iki şablon da Claude ile çalışır). Döner: { ayar, hatalar }.
function sablonHazirla(ad, secili = []) {
  if (!SABLONLAR.includes(ad)) throw Object.assign(new Error(`sablon:${ad}`), { kod: 'sablon' });
  const ayar = roller.sablonOku(ad);
  delete ayar._aciklama;
  ayar.sablon = ad;
  const s = new Set(secili);
  for (const b of ayar.baglantilar || []) if (b.saglayici !== 'claude' && !s.has(b.saglayici)) b.aktif = false;
  const d = roller.dogrula(ayar);
  return { ayar, hatalar: d.gecerli ? [] : d.hatalar };
}

const zamanEtiketi = (t = new Date()) => t.toISOString().replace(/[:.]/g, '-');

// roller.json yazar (geçici adla, sonra yeniden adlandırma; 0600). Var olan dosya önce .yedek-<zaman> olur; içerik aynıysa
// hiç yazılmaz ve yedek alınmaz (her açılışta yeni .yedek-* birikmesin).
function sablonYaz({ ad, secili = [], yol = roller.rollerYolu(), simdi = () => new Date() }) {
  const { ayar, hatalar } = sablonHazirla(ad, secili);
  if (hatalar.length) throw Object.assign(new Error(hatalar.slice(0, 3).join('; ')), { kod: 'gecersiz' });
  const metin = JSON.stringify(ayar, null, 2) + '\n';
  let eski = null;
  try { eski = fs.readFileSync(yol, 'utf8'); } catch {}
  if (eski !== null && eskiAyniMi(eski, ayar)) return { yol, sablon: ad, yedek: null, degisti: false };
  fs.mkdirSync(path.dirname(yol), { recursive: true, mode: 0o700 });
  let yedek = null;
  if (eski !== null) { yedek = `${yol}.yedek-${zamanEtiketi(simdi())}`; fs.copyFileSync(yol, yedek); }
  const gecici = `${yol}.${process.pid}.yaziliyor`;
  fs.writeFileSync(gecici, metin, { mode: 0o600 });
  fs.renameSync(gecici, yol);
  try { roller.sifirla(); } catch {}
  return { yol, sablon: ad, yedek, degisti: true };
}

// Var olan roller.json yazılacakla aynı mı (boşluk/biçim farkı sayılmaz; bozuk JSON farklı sayılır).
function eskiAyniMi(eski, ayar) {
  try { return JSON.stringify(JSON.parse(eski)) === JSON.stringify(ayar); } catch { return false; }
}

// Köprü ayarına sunucu_modu 'yerel' (tünel ayarı yoksa hızlı). Bulut sunucusuna bağlı köprüye asla yazılmaz.
function sunucuModuYaz(ayarDizini) {
  const dosya = path.join(ayarDizini, 'ayar.json');
  const a = okuJson(dosya, {}) || {};
  if (bulutaBagliMi(a)) throw Object.assign(new Error('bulut'), { kod: 'bulut' });
  if (a.sunucu_modu === 'yerel') return { degisti: false };
  fs.mkdirSync(ayarDizini, { recursive: true, mode: 0o700 });
  fs.writeFileSync(dosya, JSON.stringify({ ...a, sunucu_modu: 'yerel', ...(a.tunel ? {} : { tunel: { tur: 'hizli' } }) }, null, 2), { mode: 0o600 });
  return { degisti: true };
}

// Ayarlar > Güvenlik durumu: tünel türü ve hali, eşleşmiş cihaz sayısı (bu bilgisayar hariç), uzak terminal açık mı (herhangi
// bir rolde izinler.uzak_terminal). Adres ve anahtar dönmez.
// disModel: arka planda konuşma metnini dış (ücretsiz) modele yollayan iş açık mı (oturum özetleri ya da otomatik arşiv).
async function guvenlikDurumu({ kopruAyar, sunucu, uygulamaAyar = {}, rollerYukle = () => roller.yukle() }) {
  const yerel = kopruAyar?.sunucu_modu === 'yerel';
  const disModel = uygulamaAyar?.oturumDiziniAcik !== false || uygulamaAyar?.oturumArsivAcik !== false;
  const d = { sunucuModu: yerel ? 'yerel' : null, tunelTur: 'kapali', tunelDurum: 'kapali', telefon: 0, bilgisayar: 0, uzakTerminal: false, disModel };
  try { d.uzakTerminal = (rollerYukle().ayar?.roller || []).some(r => r?.izinler?.uzak_terminal === true); } catch {}
  if (!yerel || !sunucu) return d;
  try { const t = sunucu.tunelDurum(); d.tunelTur = t.tur || 'kapali'; d.tunelDurum = t.durum || 'kapali'; } catch {}
  try {
    const l = await sunucu.yonet.cihazlar();
    d.telefon = (l.telefonlar || []).filter(c => !c.bu).length;
    d.bilgisayar = (l.bilgisayarlar || []).filter(c => !c.bu).length;
  } catch {}
  return d;
}

// IPC. ayarAl/ayarYaz: uygulama ayarı; kopruAyar(): köprü ayar.json; sunucuAc(): yerel sunucuyu ve kanallarını başlatır
// (ana.js); sunucu(): yerel sunucu nesnesi ya da null; modeller(): model-algila.algila.
function ipcBagla({ h, ayarAl, ayarYaz, kopruAyar, ayarDizini, deneme = () => false, zorla = false, sunucuAc = () => {}, sunucu = () => null,
  modeller = () => require('./model-algila').algila(), rollerYolu = () => roller.rollerYolu(), hata = k => k }) {
  const gerek = () => gerekMi({ kopruAyar: kopruAyar(), uygulamaAyar: ayarAl(), deneme: deneme(), zorla });
  const yazilabilir = () => { if (deneme() || !gerek()) throw new Error(hata('masaustu.sihirbaz.hata.kapali')); };
  h('sihirbaz-durum', () => ({ gerek: gerek(), suruyor: ayarAl()?.sihirbaz === 'suruyor', yerel: kopruAyar()?.sunucu_modu === 'yerel' }));
  h('sihirbaz-basla', () => { yazilabilir(); ayarYaz({ sihirbaz: 'suruyor' }); return true; });
  h('sihirbaz-modeller', () => modeller());
  h('sihirbaz-roller-yaz', (ad, secili) => {
    yazilabilir();
    const l = Array.isArray(secili) ? secili.filter(x => roller.SAGLAYICILAR.includes(x)) : [];
    try { const r = sablonYaz({ ad: String(ad || ''), secili: l, yol: rollerYolu() }); return { sablon: r.sablon, yedek: !!r.yedek }; }
    catch (e) { throw new Error(hata(`masaustu.sihirbaz.hata.${e.kod === 'sablon' ? 'sablon' : 'roller'}`)); }
  });
  h('sihirbaz-sunucu-ac', async () => {
    yazilabilir();
    try { sunucuModuYaz(ayarDizini()); } catch (e) { throw new Error(hata(e.kod === 'bulut' ? 'masaustu.sihirbaz.hata.bulut' : 'masaustu.sihirbaz.hata.sunucu')); }
    await sunucuAc();
    return true;
  });
  h('sihirbaz-bitir', () => { if (deneme()) return false; ayarYaz({ sihirbaz: 'bitti' }); return true; });
  h('guvenlik-durum', () => guvenlikDurumu({ kopruAyar: kopruAyar(), sunucu: sunucu(), uygulamaAyar: ayarAl() }));
}

module.exports = { SABLONLAR, DURUMLAR, gerekMi, sablonOner, sablonHazirla, sablonYaz, sunucuModuYaz, guvenlikDurumu, ipcBagla, bulutaBagliMi };
