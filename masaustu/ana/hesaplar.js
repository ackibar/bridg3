// Yerel hesaplar: bu makinedeki Claude hesapları tek uygulamada çalışır (eski ayrı "Bridg3 2" örneğinin yerine).
// Hesap 1: köprü dizini ~/.cihaz-koprusu (ortamda KOPRU_DIZIN verilmişse o: deneme örneği), Claude dizini ayar.json'daki
// claude_dizin, yoksa ortamınki (CLAUDE_CONFIG_DIR ya da ~/.claude). Ek hesap: ~/.cihaz-koprusu-2 dizini varsa (deneme
// örneğinde yalnız ortamdaki KOPRU_DIZIN_2); Claude dizini ayar.json claude_dizin ya da ~/.claude-ikinci. Ek hesap dizini
// yoksa uygulama tek hesapla çalışır, arayüzde hesap seçimi görünmez.
// Her sohbet süreci kendi hesabının ortamıyla açılır (ortam: CLAUDE_CONFIG_DIR, KOPRU_DIZIN). Gelen görev ve dosya
// alıcısı, komut kuyruğu ve kurulum hesap başınadır (ana.js). veri.js (Ana ekranın özeti, görev gönderme) Hesap 1'in köprüsüdür.
// Eski --profil=2 bayrağı yok sayılır: tek örnek kilidi ortaktır, ikinci açılış var olan pencereyi öne getirir.

const fs = require('fs');
const os = require('os');
const path = require('path');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../../ortak/kimlik.cjs');

const VARSAYILAN_KOPRU = ev => KIMLIK.veriKoku(ev);

function ayarDosyasi(dizin) {
  try { return JSON.parse(fs.readFileSync(path.join(dizin, 'ayar.json'), 'utf8')) || {}; } catch { return {}; }
}

// Saf: ortamdan ve diskten hesap listesini çözer. ayarOku(dizin) köprü ayar.json'unu, varMi(dizin) dizinin varlığını
// döner (testte sahte). Döner: [{ no, kopru, claude, cihaz, ortamdanKopru }]; claude null ise ortamınki kullanılır.
// Kural A: kendi kipinde (KIMLIK.kendiPaketi) ek hesap yoktur: ~/.bridg3-2 dizini olsa da liste tek hesaptır, arayüzde
// hesap seçimi, rozet ve "Hesap 1/2" görünmez. bizim kipinde ek hesap bugünkü gibi.
function hesaplariCoz({ env = process.env, ev = os.homedir(), ayarOku = ayarDosyasi, varMi = d => fs.existsSync(d), kendi = KIMLIK.kendiPaketi() } = {}) {
  const ortamdanKopru = !!env.KOPRU_DIZIN;
  const k1 = env.KOPRU_DIZIN || VARSAYILAN_KOPRU(ev);
  const a1 = ayarOku(k1);
  const liste = [{ no: 1, kopru: k1, claude: a1.claude_dizin || null, cihaz: a1.cihaz || null, ortamdanKopru }];
  if (kendi) return liste;
  // Deneme örneği (ortamda KOPRU_DIZIN) gerçek Ek hesap dizinine bakmaz; isterse KOPRU_DIZIN_2 verir.
  const k2 = env.KOPRU_DIZIN_2 || (ortamdanKopru ? null : KIMLIK.kopruDizini('2', ev));
  if (k2 && path.resolve(k2) !== path.resolve(k1) && varMi(k2)) {
    const a2 = ayarOku(k2);
    liste.push({ no: 2, kopru: k2, claude: a2.claude_dizin || path.join(ev, '.claude-ikinci'), cihaz: a2.cihaz || null, ortamdanKopru: !!env.KOPRU_DIZIN_2 });
  }
  return liste;
}

// Hesabın claude süreç ortamı: taban ortamın kopyası üstüne hesabın dizinleri. Hesap 1'de köprü dizini varsayılansa
// KOPRU_DIZIN eklenmez (bugünkü davranış); claude dizini yoksa tabanınki kalır.
function hesapOrtami(h, taban = process.env, ev = os.homedir()) {
  const o = { ...taban };
  // Kural E5: claude / codex / gemini alt süreçlerine giriş tokenı ortamla geçmez (ortak/cli-ortam.cjs).
  require('../../ortak/cli-ortam.cjs').tokenlariSil(o);
  if (h.claude) o.CLAUDE_CONFIG_DIR = h.claude;
  if (h.no === 1 && path.resolve(h.kopru) === path.resolve(VARSAYILAN_KOPRU(ev))) delete o.KOPRU_DIZIN;
  else o.KOPRU_DIZIN = h.kopru;
  return o;
}

// Arayüze giden özet (yollar Ayarlar'da gösterilir; ayar içeriğinden yalnız cihaz adı, taze okunur: kurulumdan sonra değişebilir).
// gorevYeri: 'terminal' ise gelen görevleri o hesabın arka plan servisi yürütür, uygulama karışmaz; değilse 'masaustu'.
function hesapOzeti(h, ayarOku = ayarDosyasi) {
  const a = ayarOku(h.kopru);
  return { no: h.no, cihaz: a.cihaz || h.cihaz || null, kopru: h.kopru, claude: h.claude || null, gorevYeri: a.gorev_yeri === 'terminal' ? 'terminal' : 'masaustu' };
}

// Eski Ek hesap bayrağı (--profil=2 / BRIDG3_PROFIL=2) verilmiş mi: ikinci örnek açılmaz, açık pencere Sohbet'te öne gelir.
const eskiProfilMi = (argv = process.argv, env = process.env) => argv.some(a => /^--profil=\d+$/.test(a)) || !!env.BRIDG3_PROFIL;

module.exports = { hesaplariCoz, hesapOrtami, hesapOzeti, eskiProfilMi, ayarDosyasi };
