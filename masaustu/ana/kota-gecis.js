// Kota dolunca onaylı geçiş + kayan devir notu (masaustu/ana/kota-gecis.js; test/kota-gecis.test.js).
// Hafif: kural tabanlı (model yok, ağ yok). Kota verisi isciler.js önbelleğinden gelir. Kayan not yalnız her N mesajda ve devirden
// hemen önce, tek seferde bir çağrıyla, OpenRouter şeridi uygunsa (ucuz model) güncellenir; sonuç aynıysa yeniden yazılmaz.
// Geçiş ASLA kendiliğinden olmaz: kart çıkar, kullanıcı onaylarsa mevcut devir akışı (aynı sayfada yeni bölüm) çalışır.
'use strict';

const KOTA_DESEN = /usage limit|limit reached|rate.?limit|quota|kota|resource.?exhausted|exceeded your|429|too many requests|credit balance is too low|hit your limit/i;
const SIRA = ['claude', 'codex', 'gemini', 'opencode'];
const NOT_ARALIK = 20; // her bu kadar mesajda bir not güncellenir
const NOT_AZAMI_MESAJ = 30; // modele giden son mesaj sayısı
const MESAJ_KIRP = 300;
const NOT_KIRP = 3000;

const kotaHatasiMi = metin => KOTA_DESEN.test(String(metin || '').slice(0, 2000));

// Kota kaydındaki hesap adından sağlayıcı (kota-oku varsayılan adları: Mac, Mac-2, Mac-CX, Mac-GM, Mac-OC).
function kayitTuru(k) {
  const h = String(k?.hesap || '');
  if (/-GM$/i.test(h)) return 'gemini';
  if (/-CX$/i.test(h)) return 'codex';
  if (/-(OC\d*|OR)$/i.test(h) || k?.kaynak === 'opencode-sayac') return 'opencode';
  return 'claude';
}

// Kotası olan (hata kaydı yok, hiçbir pencere %100 değil) sıradaki sağlayıcı: mevcut olan atlanır, en boş olan seçilir.
// Döner: { tur, bos } ya da null.
function siradakiSaglayici(kayitlar, mevcut = 'claude') {
  const grup = {};
  for (const k of Array.isArray(kayitlar) ? kayitlar : []) {
    if (!k) continue;
    (grup[kayitTuru(k)] ||= []).push(k);
  }
  let en = null;
  for (const tur of SIRA) {
    if (tur === mevcut || !grup[tur]) continue;
    const l = grup[tur];
    if (l.some(k => k.hata || !Number.isFinite(k.yuzde) || k.yuzde >= 100)) continue;
    const bos = 100 - Math.max(...l.map(k => k.yuzde));
    if (!en || bos > en.bos) en = { tur, bos };
  }
  return en;
}

// Kayan not: sohbet başına son mesajlar halkası + son not. ozetle(istem) → Promise<string> (OpenRouter Inkling şeridi);
// uygunMu() → şerit günlük sınırda değil. İkisi de yoksa not modelsiz (son mesajlardan) kurulur.
function kayanNotKur({ ozetle = null, uygunMu = () => true, istem = null, aralik = NOT_ARALIK, gunluk = () => {} } = {}) {
  const durum = new Map(); // anahtar -> { mesajlar, sayac, not, imza, bekleyen }
  const al = a => { let d = durum.get(a); if (!d) durum.set(a, d = { mesajlar: [], sayac: 0, not: '', imza: '', bekleyen: null }); return d; };

  const ham = d => d.mesajlar.map(m => `${m.kim}: ${m.metin}`).join('\n');

  async function guncelle(anahtar) {
    const d = al(anahtar);
    if (d.bekleyen) return d.bekleyen; // aynı anda tek çağrı
    const girdi = ham(d);
    if (!girdi || girdi === d.imza) return d.not; // değişiklik yok: aynı işi iki kez yaptırma
    d.sayac = 0;
    if (!ozetle || !uygunMu()) { d.not = girdi.slice(-NOT_KIRP); d.imza = girdi; return d.not; }
    d.bekleyen = (async () => {
      try {
        const r = String(await ozetle(`${istem ? istem(d.not) : ''}\n\n${girdi}`) || '').trim();
        d.not = (r || girdi).slice(0, NOT_KIRP);
      } catch (e) { gunluk('kayan-not-hata', e.message); d.not = d.not || girdi.slice(-NOT_KIRP); }
      d.imza = girdi;
      return d.not;
    })().finally(() => { d.bekleyen = null; });
    return d.bekleyen;
  }

  return {
    // kim: 'ben' | 'model'. Her aralik mesajda bir arka plan güncellemesi (beklenmez).
    mesaj(anahtar, kim, metin) {
      const t = String(metin || '').trim();
      if (!t) return;
      const d = al(anahtar);
      d.mesajlar.push({ kim, metin: t.slice(0, MESAJ_KIRP) });
      if (d.mesajlar.length > NOT_AZAMI_MESAJ) d.mesajlar.shift();
      if (++d.sayac >= aralik) guncelle(anahtar).catch(() => {});
    },
    // Devirden hemen önce: taze not (kota dolu ana model not yazamaz; bu not kullanılır).
    hazirla: guncelle,
    sonNot: anahtar => durum.get(anahtar)?.not || '',
    unut: anahtar => durum.delete(anahtar),
  };
}

module.exports = { kotaHatasiMi, kayitTuru, siradakiSaglayici, kayanNotKur, NOT_ARALIK };
