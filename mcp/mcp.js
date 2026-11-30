#!/usr/bin/env node
// Cihaz Köprüsü MCP sunucusu (stdio, bağımlılıksız). Claude Code'a görev/dosya araçları verir.

const path = require('path');
const readline = require('readline');
const { zamanMetni, ZAMAN_TURLERI } = require('./rutin-ortak');
const { Istemci, gorevIstemi, parcaAdi } = require('./istemci');
const raporOzet = require('./rapor-ozet');
const altGorev = require('./alt-gorev'); // başsız işçinin alt görev kapısı (ücretli/kendine/derinlik/sayı, kapalı araçlar)

// İşçi seçimi (isci-sec.js) saf ve bağımlılıksız: her araç çağrısında diskteki dosya değiştiyse
// require önbelleğinden atılıp yeniden yüklenir. Köprü dizinindeki kopya tazelenince (mcp/mcp-kopya.js)
// açık Claude oturumları yeniden bağlanmadan yeni seçim mantığını alır. Yeni sürüm yüklenemezse ya da
// bu dosyanın kullandığı bir adı artık vermiyorsa eskisiyle sürülür. Yalnız bu dosya: diğer modüller
// (istemci, ekip, rutin-ortak) durum/dosya/ağ taşır ya da birbirine bağlıdır, yeniden yüklenmez.
const ISCI_SEC = require.resolve('./isci-sec');
const ISCI_ADLARI = ['sec', 'kimeCoz', 'hesapOzeti', 'yuvaHesabi', 'yuvaMakinesi', 'doluluk', 'hesapKullanimi', 'doluHatasi', 'bilinmeyenHata', 'gerekenlerTemizle', 'eksikGerekenler', 'yetenekOzeti', 'OLCUM_ESKI_MS', 'GEREKENLER'];
const dosyaOzeti = f => { try { return require('crypto').createHash('sha256').update(require('fs').readFileSync(f)).digest('hex'); } catch { return null; } };
// Kullanıcının ek gerekenleri (roller.json "gerekenler"; yol: BRIDG3_ROLLER_DOSYA ya da ~/.cihaz-koprusu/roller.json). Dosya yoksa
// hiçbir şey yapılmaz, liste tabandır. isci-sec saf kaldığı için dosyayı burada okuyup veririz (yeniden yüklenince de).
const ROLLER_DOSYA = () => process.env.BRIDG3_ROLLER_DOSYA ? path.resolve(process.env.BRIDG3_ROLLER_DOSYA) : path.join(require('./kok').veriKoku(), 'roller.json');
// Depoda ortak/roller.cjs varsa onun doğrulaması geçerlidir (bozuk dosya = gömülü düzen = ek yok); köprü dizinine tek başına
// kopyalanan mcp'de (../ortak yok) yalnız katalog denetlenir.
function ekGerekenleriUygula(m) {
  if (typeof m.gerekenlerAyarla !== 'function') return;
  let roller = null;
  try { roller = require('../ortak/roller.cjs'); } catch {}
  try {
    if (roller) { const y = roller.yukle({ yol: ROLLER_DOSYA() }); if (y.kaynak === 'kullanici' && y.ayar.gerekenler) m.gerekenlerAyarla(m.rollerGerekenleri(y.ayar)); return; }
    let metin;
    try { metin = require('fs').readFileSync(ROLLER_DOSYA(), 'utf8'); } catch { return; }
    m.gerekenlerAyarla(m.rollerGerekenleri(metin));
  } catch {}
}
let I = require('./isci-sec'), isciOzet = dosyaOzeti(ISCI_SEC);
ekGerekenleriUygula(I);
function isciSecTazele() {
  const o = dosyaOzeti(ISCI_SEC);
  if (!o || o === isciOzet) return false;
  isciOzet = o; // bozuk sürüm her çağrıda yeniden denenmesin
  const eski = require.cache[ISCI_SEC];
  delete require.cache[ISCI_SEC];
  try {
    const yeni = require(ISCI_SEC);
    if (ISCI_ADLARI.some(a => typeof yeni[a] !== typeof I[a])) throw new Error('uyumsuz');
    ekGerekenleriUygula(yeni);
    I = yeni;
    return true;
  } catch {
    require.cache[ISCI_SEC] = eski;
    return false;
  }
}

const CEVRIMICI_MS = 5 * 60 * 1000; // yedek yoklama 3 dk

// Araç tanımlarındaki örnek hesap ve makine adları. Bizimde bugünküyle aynı; kendi kurulumunda (MCP adı bizimkinden farklı)
// bizim abonelik ve makine adlarımız (Claude Max/Teams, PC1) çıkmaz, genel örnek verilir.
const KENDI_MCP = require('./kok').mcpAdi() !== 'cihaz-koprusu';
const KIME_ORNEK = KENDI_MCP
  ? 'Hesap adı (İşçiler ekranındaki ad, ör. "Claude", "Gemini", "Codex")'
  : 'Hesap adı ("Claude Max", "Claude Teams", "Gemini", "Codex"; "Hesap 1", "Hesap 2" da sıradaki Claude hesabı)';
const MAKINE_ORNEK = KENDI_MCP ? '"Mac", "Win"' : '"Mac", "PC1"';
const ARACLAR = [
  {
    name: 'cihazlar',
    description: 'Köprüdeki hesapları ("Hesap 1", "Hesap 2", "Gemini", "Codex": hesap başına tek kota, açık olduğu makineler) ve yuvaları (cihazlar: bir hesabın bir makinedeki yeri; ad, makine, hesap, çevrimiçi) listeler. Görevi hesaba ver (gorev_gonder kime: hesap adı ya da "otomatik"); makineyi sistem seçer. olcum_zamani: yüzdelerin ölçüldüğü an; 30 dakikadan eski ölçüm "bilinmiyor" gösterilir (son_olcum yalnız bilgi içindir, güvenme). dolu/dolu_sifirlanma: hesap oturum sınırına takıldı, o saate kadar iş verme. ayni_hesap: bu cihazla aynı Claude hesabı (oraya iş vermek kota kazandırmaz). Kullanım bilgisi olmayanlar Gemini CLI (Gemini) ve Codex (ChatGPT) gibi ayrı kotalı işçilerdir.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'gorev_gonder',
    description: 'Başka bir cihazdaki Claude oturumuna görev gönderir. Karşı tarafta kullanıcı onaylayınca başlar. Metin tek başına anlaşılır olmalı: karşı taraf bu konuşmayı görmez.',
    inputSchema: {
      type: 'object',
      properties: {
        kime: { type: 'string', description: KIME_ORNEK + ', "otomatik" ya da eski yuva (cihaz) adı ("Mac-2"). Bilinmeyen ad hata verir (görev gönderilmez). otomatik: en boş Claude hesabı; Gemini ve Codex yalnız açıkça seçilince ya da Claude hesapları doluyken. Makineyi sistem seçer (yetenek, proje klasörünün yeri, boşluk); eski yuva adı verilirse doğrudan oraya gider (makine sabit). Oturum sınırındaki hesap ya da yuva verilirse hata döner.' },
        makine: { type: 'string', description: 'İsteğe bağlı: makineyi sabitle (' + MAKINE_ORNEK + '). Hesap o makinede açık değilse hata döner.' },
        baslik: { type: 'string', description: 'Kısa başlık' },
        metin: { type: 'string', description: 'Görevin tam tarifi: bağlam, dosya yolları, kabul ölçütü' },
        proje: { type: 'string', description: 'İsteğe bağlı: proje/depo adı' },
        dosyalar: { type: 'array', items: { type: 'string' }, description: 'İsteğe bağlı: görevle gidecek yerel dosya/klasör yolları' },
        model: { type: 'string', enum: ['opus', 'sonnet', 'haiku', 'fable'], description: 'İsteğe bağlı: işçide çalışacak Claude modeli. Kolay/mekanik işte sonnet ya da haiku kota korur. Gemini CLI ve Codex işçilerinde yok sayılır (Gemini CLI yuvanın gm_model ayarını ya da kendi varsayılanını kullanır).' },
        efor: { type: 'string', enum: ['low', 'medium', 'high', 'xhigh', 'max'], description: 'İsteğe bağlı: düşünme düzeyi' },
        kutuphane: { type: 'array', items: { type: 'string' }, description: 'İsteğe bağlı: göreve eklenecek kütüphane kayıtlarının kimlikleri (kutuphane aracından). Alıcı imzayı doğrulayıp içeriği görevin başına koyar.' },
        gerekenler: { type: 'array', items: { type: 'string', enum: Object.keys(I.GEREKENLER) }, description: 'İsteğe bağlı: işin gerektirdiği uygulama/araç/donanım (ör. ["premiere"], ["ame"], ["ffmpeg"], ["whisper"], ["gpu"]). kime "otomatik" ise yalnız bunları karşılayan işçi seçilir; belirli cihaz verilirse karşılamıyorsa hata.' },
      },
      required: ['kime', 'baslik', 'metin'],
    },
  },
  {
    name: 'kutuphane',
    description: `Kütüphane (kişi başı): bu oturumun sahibinin kayıtları ve paylaşılanlar. Birinci hesabınki Mac'teki bütün MD dosyaları (skill'ler, hafıza, planlar, proje belgeleri; ~1300 belge) ve elle eklenen talimatlardır; öbür kişilerin özel kayıtları görünmez. Parametresiz çağrı yalnız kategorileri ve belge sayılarını verir. q: ad, kategori ve içerikte arar (en çok 50 sonuç, içerikten eşleşen parça "eslesme" alanında). kategori: o kategorinin kayıtları (q ile birlikte verilirse aramayı süzer). Satırlar: kimlik, kategori, ad, boyut. Büyük dosyalar parçalı saklanır; böyle kayıt tek satırdır (parca: "4 parça") ve kimliği ilk parçanındır, gerisini alıcı kendisi ekler. Görev verirken uygun olanların kimliklerini gorev_gonder kutuphane alanına koy.`,
    inputSchema: { type: 'object', properties: { q: { type: 'string', description: 'Ad, kategori ya da içerikte aranacak metin' }, kategori: { type: 'string', description: 'Kategori adı (parametresiz çağrının listesinden)' } } },
  },
  {
    name: 'kutuphane_oku',
    description: 'Bir kütüphane kaydının içeriğini getirir; parçalı kayıtta bütün parçalar birleşik gelir. İmzası doğrulanamayan kayıt (sunucuda değiştirilmiş olabilir) verilmez.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'kutuphane_yaz',
    description: 'Oturum sahibinin kütüphanesine yeni MD talimatı ekler ya da (id verilirse) kendi kaydını günceller. Varsayılan özeldir; paylasilan: true öbür kullanıcılara da gösterir. Bu makinenin ekip anahtarıyla imzalanır.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Güncellenecek kaydın kimliği; yeni kayıtta verme' },
        kategori: { type: 'string', description: 'Örn. Roller, Kurallar, Proje, Şablonlar' },
        ad: { type: 'string' },
        icerik: { type: 'string', description: 'Markdown talimat metni' },
        paylasilan: { type: 'boolean', description: 'true: öbür kullanıcılar da görür (varsayılan özel)' },
      },
      required: ['kategori', 'ad', 'icerik'],
    },
  },
  {
    name: 'rutinler',
    description: 'Rutinleri (zamanı gelince kendiliğinden görev olan tekrarlayan işler) listeler: zaman, kim, açık mı, sıradaki çalışma, son çalışma ve sonucu.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'rutin_yaz',
    description: 'Yeni rutin ekler ya da (id verilirse) var olanı günceller; verilmeyen alanlar korunur. Bu makinenin ekip anahtarıyla imzalanır: işçi rutin görevini yalnız imzası tutan kayda birebir uyuyorsa onaysız başlatır. Metin tek başına anlaşılır olmalı: her çalışmada yeni bir oturum yalnız bu metni görür.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Güncellenecek rutinin kimliği; yenisinde verme' },
        ad: { type: 'string', description: 'Kısa ad (bildirimde "<ad> bitti" olarak görünür)' },
        metin: { type: 'string', description: 'Her çalışmada yapılacak işin tam tarifi' },
        zaman: {
          type: 'object',
          description: 'tur: gunluk (her gün), haftaici, haftalik (gun: 1 Pazartesi … 7 Pazar), aylik (gun: 1 … 31; ay kısaysa son gün), saatlik (her saat, saat alanının dakikasında). saat: "SS:DD".',
          properties: { tur: { type: 'string', enum: ZAMAN_TURLERI }, saat: { type: 'string' }, gun: { type: 'integer' } },
          required: ['tur', 'saat'],
        },
        saat_dilimi: { type: 'string', description: 'IANA saat dilimi; varsayılan Europe/Istanbul' },
        kime: { type: 'string', description: '"otomatik" (her çalışmada en boş çevrimiçi Claude işçisi) ya da cihaz adı; varsayılan otomatik' },
        model: { type: 'string', enum: ['opus', 'sonnet', 'haiku', 'fable'] },
        efor: { type: 'string', enum: ['low', 'medium', 'high', 'xhigh', 'max'] },
        kutuphane: { type: 'array', items: { type: 'string' }, description: 'Göreve eklenecek kütüphane kayıtlarının kimlikleri' },
        bildir: { type: 'boolean', description: 'Bitince telefona bildirim (varsayılan açık)' },
        onay_iste: { type: 'boolean', description: 'Her çalışmada başlamadan önce onay beklensin (varsayılan kapalı)' },
        acik: { type: 'boolean', description: 'Rutin açık mı (varsayılan açık)' },
      },
    },
  },
  {
    name: 'rutin_sil',
    description: 'Rutini siler. Daha önce oluşmuş görevlere dokunmaz.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'gorevler',
    description: 'Bu cihaza gelen ve bu cihazın gönderdiği görevleri durum ve raporlarıyla listeler. takili: true, "basladi" görevin işçisinden 15 dakikadır ses gelmediğini gösterir.',
    inputSchema: {
      type: 'object',
      properties: { durum: { type: 'string', enum: ['bekliyor', 'basladi', 'bitti', 'reddedildi', 'iptal'], description: 'İsteğe bağlı süzgeç' } },
    },
  },
  {
    name: 'gorev_oku',
    description: 'Tek bir görevin tam metnini ve raporunu getirir.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'gorev_guncelle',
    description: 'Bu cihaza gelen görevin durumunu bildirir. İş bitince durum "bitti" ve rapor; yapılamıyorsa "reddedildi" ve neden. Gönderen taraf kendi görevini "iptal" edebilir.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        durum: { type: 'string', enum: ['basladi', 'bitti', 'reddedildi', 'iptal'] },
        rapor: { type: 'string', description: 'Yapılanlar, değişen dosyalar, açık kalanlar' },
      },
      required: ['id', 'durum'],
    },
  },
  {
    name: 'dosya_gonder',
    description: 'Yerel dosya ya da klasörü başka cihaza gönderir (dosya başına en çok 100 MB; node_modules ve .git atlanır).',
    inputSchema: {
      type: 'object',
      properties: {
        kime: { type: 'string' },
        yol: { type: 'string', description: 'Mutlak yol' },
        gorev: { type: 'string', description: 'İsteğe bağlı: ilişkili görev id' },
      },
      required: ['kime', 'yol'],
    },
  },
  {
    name: 'gelen_dosyalar',
    description: 'Bu cihaza gönderilip henüz indirilmemiş dosyaları listeler.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'dosya_indir',
    description: 'Gelen dosyayı indirir (varsayılan: gelen klasörü) ve sunucudan siler. Dönen yol yerel dosyadır.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, hedef_klasor: { type: 'string', description: 'İsteğe bağlı mutlak klasör' } },
      required: ['id'],
    },
  },
];

// Parçalı kayıt ("Ad (i/n)") tek satır: ilk parçanın kimliği, temel ad, toplam boyut.
function kutuphaneSatirlari(liste) {
  const satirlar = [], gruplar = new Map();
  for (const x of liste) {
    const p = parcaAdi(x.ad);
    if (!p) { satirlar.push(x); continue; }
    const anahtar = JSON.stringify([x.kategori, p.temel, p.n]);
    let s = gruplar.get(anahtar);
    if (!s) gruplar.set(anahtar, s = { ...x, ad: p.temel, parca: `${p.n} parça`, boyut: 0, sira: Infinity }), satirlar.push(s);
    s.boyut += x.boyut || 0;
    s.guncel = Math.max(s.guncel || 0, x.guncel || 0);
    if (p.i < s.sira) Object.assign(s, { sira: p.i, id: x.id });
  }
  // Paylaşılan kayıtta sahibi de yazılır (öbür kişinin kaydı olabilir); özel kayıt zaten oturum sahibinindir.
  return satirlar.map(({ sira, kullanici, paylasilan, ...s }) => (paylasilan ? { ...s, paylasilan: true, sahip: kullanici } : s));
}

// Kütüphane aracı. Parametresiz: yalnız kategoriler ve belge sayıları (1300 satır dökülmez).
// q: sunucu araması; kategori: o kategorinin kayıtları (çok uzunsa ilk KATEGORI_SINIRI satır).
const KATEGORI_SINIRI = 200;
async function kutuphaneAraci(k, a = {}) {
  const q = String(a.q || '').trim(), kategori = String(a.kategori || '').trim();
  if (!q && !kategori) {
    const o = await k.kutuphaneOzet();
    return {
      belge: o.belge, kategoriler: o.kategoriler.map(x => ({ kategori: x.kategori, belge: x.sayi })),
      ...(o.esitlendi ? { esitlendi: new Date(o.esitlendi).toISOString() } : {}),
      not: 'Kayıtlar için kategori ya da q (ad/içerik araması) ver.',
    };
  }
  if (q) {
    const l = kutuphaneSatirlari((await k.kutuphaneAra(q)).filter(x => !kategori || x.kategori === kategori));
    return l.length ? l.map(({ boyut, ...x }) => (x.parca ? x : { ...x, boyut })) : { sonuc: [], not: `"${q}" için kayıt bulunamadı.` };
  }
  const l = kutuphaneSatirlari((await k.kutuphane()).filter(x => x.kategori === kategori));
  if (!l.length) return { sonuc: [], not: `"${kategori}" adlı kategori yok; parametresiz çağrı kategorileri listeler.` };
  return l.length > KATEGORI_SINIRI ? { toplam: l.length, ilk: l.slice(0, KATEGORI_SINIRI), not: 'Liste kısaltıldı; q ile daralt.' } : l;
}

const iso = t => (t ? new Date(t).toISOString() : null);
const rutinOzeti = r => ({
  id: r.id, ad: r.ad, zaman: `${zamanMetni(r.zaman)} (${r.saat_dilimi})`, kime: r.kime, model: r.model || undefined, efor: r.efor || undefined,
  acik: r.acik, bildir: r.bildir, onay_iste: r.onay_iste, kutuphane: r.kutuphane?.length ? r.kutuphane : undefined,
  sonraki: r.acik ? iso(r.sonraki) : undefined, son_calisma: iso(r.son_calisma) || undefined, son_durum: r.son_durum || undefined, son_ozet: r.son_ozet || undefined,
  imza: r.imza?.tur, metin: r.metin,
});
const kisa = g => ({ id: g.id, kimden: g.kimden, kime: g.kime, baslik: g.baslik, durum: g.durum, takili: g.takili || undefined, rapor: g.rapor || undefined, guncel: new Date(g.guncel).toISOString() });

// Prompt injection ile anahtar sızdırılmasın ya da başlangıç dosyası yazılmasın: gizli klasörler
// (~/.ssh, ~/.cihaz-koprusu, ~/.claude…), Library ve ev dizini dışı yollar MCP ile gönderilemez/yazılamaz.
function gizliDegil(yol) {
  const ev = require('os').homedir();
  const tam = path.resolve(String(yol || ''));
  const goreli = path.relative(ev, tam);
  if (goreli.startsWith('..') || path.isAbsolute(goreli)) throw new Error('Yalnız ev dizini altındaki yollar kullanılabilir.');
  const parcalar = goreli.split(path.sep);
  if (parcalar.some(p => p.startsWith('.')) || parcalar[0] === 'Library') throw new Error('Gizli klasörler ve Library kullanılamaz.');
}

// cihazlar aracında bir cihazın kullanımı: yüzdeler ölçüm zamanıyla; 30 dakikadan eski ya da sıfırlanması geçmiş ölçüm "bilinmiyor" sayılır.
function kullanimOzeti(u, ad, benim, bu) {
  const x = I.hesapKullanimi(u.kullanim, ad), simdi = u.simdi || Date.now();
  const guncel = w => (w && w.zaman && simdi - w.zaman <= I.OLCUM_ESKI_MS && !(w.sifirlanma && w.sifirlanma <= simdi) ? w.yuzde : null);
  return {
    doluluk: I.doluluk(x, simdi) ?? 'bilinmiyor',
    bes_saat: guncel(x.bes) ?? 'bilinmiyor', haftalik: guncel(x.yedi) ?? 'bilinmiyor',
    olcum_zamani: iso(x.zaman), ...(x.bes?.yuzde != null && guncel(x.bes) == null ? { son_olcum: { bes_saat: x.bes.yuzde, zaman: iso(x.bes.zaman) } } : {}),
    ...(x.dolu?.sifirlanma > simdi ? { dolu: true, dolu_sifirlanma: iso(x.dolu.sifirlanma) } : {}),
    ayni_hesap: !!benim && u.kullanim[ad]?.hesap === benim && ad !== bu,
  };
}

// Seçim ortamı (mcp/isci-sec.js sec): /durum (secim=1: yuva başına klasör adları) ve /kullanim.
async function secimOrtami(k) {
  const [d, u] = await Promise.all([k.durum(Date.now(), { secim: true }), k.kullanim().catch(() => ({ kullanim: {} }))]);
  return { simdi: d.simdi || u.simdi || Date.now(), cihazlar: d.cihazlar || [], hesaplar: d.hesaplar, isler: d.isler, klasorler: d.klasorler, kullanim: u.kullanim || {}, gonderen: k.cihaz, gizli: k.ayar?.gizli_isciler };
}

// cihazlar aracı: hesaplar (hesap başına tek kota) ve yuvalar; eski alanlar (cihazlar[].ad, doluluk…) aynen durur.
async function cihazlarAraci(k) {
  const o = await secimOrtami(k);
  const u = { simdi: o.simdi, kullanim: o.kullanim };
  const benim = o.kullanim[k.cihaz]?.hesap;
  const hesapAdi = new Map(I.hesapOzeti(o).map(h => [h.id, h.ad]));
  return {
    bu_cihaz: k.cihaz,
    hesaplar: I.hesapOzeti(o).filter(h => h.tur !== 'bilinmiyor').map(h => ({
      ad: h.ad, tur: h.tur, acik_makineler: h.acik, yuvalar: h.yuvalar,
      doluluk: h.doluluk ?? 'bilinmiyor', ...(h.sinir ? { dolu: true, dolu_sifirlanma: iso(h.sinir) } : {}), olcum_zamani: iso(h.zaman),
    })),
    cihazlar: o.cihazlar.map(c => {
      const x = o.kullanim[c.ad], h = I.yuvaHesabi(c, o.kullanim);
      return { ad: c.ad, makine: I.yuvaMakinesi(c), hesap: hesapAdi.get(h || `yuva:${c.ad}`) || undefined, platform: c.platform, cevrimici: o.simdi - c.son < CEVRIMICI_MS, yetenek: I.yetenekOzeti(c.yetenek) || undefined,
        ...(x ? kullanimOzeti(u, c.ad, benim, k.cihaz) : {}) };
    }),
  };
}

// gorev_gonder: kime hesap adı, "otomatik" ya da eski yuva adı. Sonuç yine bir yuvadır; ekip imzası değişmez
// (hesap, makine, sabit, neden yalnız gösterim için gider).
async function gorevGonderAraci(k, a) {
  const gerekenler = I.gerekenlerTemizle(a.gerekenler);
  const o = await secimOrtami(k);
  const hedef = I.kimeCoz(a.kime, o);
  if (hedef.tur === 'bilinmiyor') throw new Error(I.bilinmeyenHata(hedef.ad, o).hata); // görev hiçbir işçiye gitmez
  let secim;
  if (hedef.tur === 'yuva') {
    // Gizli işçi (ayar.gizli_isciler) yuva adıyla da verilemez: açık hata (eski isci-sec kopyasında işlev yoksa denetim atlanır).
    const gizliHata = typeof I.gizliYuvaHata === 'function' ? I.gizliYuvaHata(hedef.ad, o) : null;
    if (gizliHata) throw new Error(gizliHata.hata);
    // Eski yuva adı: doğrudan oraya (makine sabitlenmiş sayılır), eskisi gibi doluluk ve yetenek denetimi.
    const hata = I.doluHatasi(hedef.ad, { simdi: o.simdi, kullanim: o.kullanim });
    if (hata) throw new Error(hata);
    const c = o.cihazlar.find(x => x.ad === hedef.ad);
    const eksik = gerekenler.length && c?.yetenek ? I.eksikGerekenler(c.yetenek, gerekenler) : [];
    if (eksik.length) throw new Error(`${hedef.ad} gerekenleri karşılamıyor (eksik: ${eksik.map(g => I.GEREKENLER[g]).join(', ')}). kime: "otomatik" ya da hesap adı uygun makineyi seçer.`);
    secim = { kime: hedef.ad, hesap: c ? I.yuvaHesabi(c, o.kullanim) : null, makine: c ? I.yuvaMakinesi(c) : null, sabit: true, neden: null };
  } else {
    secim = I.sec({ hesap: hedef.tur === 'otomatik' ? 'otomatik' : hedef.hesap.id, makine: a.makine, sabit: !!a.makine, gerekenler, proje: a.proje }, o);
    if (secim.hata) throw new Error(secim.hata);
  }
  // Başsız işçi (KOPRU_GOREV) alt görevi: ücretli işçiye, kendine, alt görevden ve sınır üstü gönderim yok (mcp/alt-gorev.js).
  const kapiHata = altGorev.gonderHatasi({ hedef: secim.kime, kendiCihaz: k.cihaz });
  if (kapiHata) throw new Error(kapiHata);
  // Görevin sahibi oturumun sahibidir (KOPRU_KULLANICI): ek denetimi ve görünürlük ona göre belirlenir.
  // Ekli görev ekler yüklenene dek alıcıda başlamaz (Mac içi görevde ekBekle; sunucu görevinde yok sayılır).
  const ekSayi = (a.dosyalar || []).length;
  const { id } = await k.gorevGonder({ ...a, kime: secim.kime, gerekenler, secim, kullanici: k.kutup?.kullanici || undefined, ekBekle: ekSayi });
  altGorev.kaydet(id);
  const ekler = [];
  try {
    for (const y of a.dosyalar || []) ekler.push(...(await k.dosyaGonder(secim.kime, y, { gorev: id })).map(d => d.ad));
  } catch (e) {
    if (/^y-/.test(id)) await k.gorevGuncelle(id, 'iptal', 'Ekler gönderilemedi.').catch(() => {});
    throw e;
  }
  if (ekSayi) await k.gorevEkHazir(id);
  return {
    id, kime: secim.kime, ...(secim.hesapAd ? { hesap: secim.hesapAd } : {}), ...(secim.makine ? { makine: secim.makine } : {}),
    ...(secim.neden ? { secim_nedeni: secim.neden } : {}), ekler,
    not: 'Alıcı kendi makinelerinden geldiğini doğrularsa hemen başlar (otomatik başlatma açıksa), değilse onay bekler. Turunu bitirince rapor bu oturuma kendiliğinden gelir.',
  };
}

async function calistir(ad, a) {
  const k = new Istemci();
  // Kütüphane oturumun sahibinindir (servis ve masaüstü KOPRU_KULLANICI verir). Görev ve telefon komutu oturumunda iş de
  // gider: sunucu o işin sahibine göre süzer (makinede etkin kullanıcı başkası olsa da). Sahibi belli oturum makinenin işidir
  // (arka): oturum kendi sahibinin kütüphanesini kullanır.
  const e = process.env;
  k.kutup = { kullanici: e.KOPRU_KULLANICI || undefined, gorev: e.KOPRU_GOREV || undefined, komut: e.KOPRU_GOREV ? undefined : e.KOPRU_KOMUT || undefined,
    arka: e.KOPRU_KULLANICI ? 1 : undefined };
  const kapali = altGorev.aracHatasi(ad);
  if (kapali) throw new Error(kapali);
  switch (ad) {
    case 'cihazlar':
      return cihazlarAraci(k);
    case 'gorev_gonder':
      return gorevGonderAraci(k, a);
    case 'gorevler': {
      const d = await k.durum(0);
      const g = d.gorevler.filter(x => !a.durum || x.durum === a.durum);
      return { gelen: g.filter(x => x.kime === k.cihaz).map(kisa), giden: g.filter(x => x.kimden === k.cihaz).map(kisa) };
    }
    case 'gorev_oku': {
      const g = await k.gorev(a.id);
      return { ...g, istem: g.kime === k.cihaz ? gorevIstemi(g, [], g.kutuphane ? await k.kutuphaneMetinleri(g.kutuphane, g) : null) : undefined };
    }
    case 'kutuphane':
      return kutuphaneAraci(k, a);
    case 'kutuphane_oku': {
      const { gecerli, gecersiz } = await k.kutuphaneMetinleri([a.id]);
      if (!gecerli.length || gecersiz.length) throw new Error(`Kayıt yok ya da imzası doğrulanamadı; içeriği kullanma.${gecersiz.length > 1 ? ` (${gecersiz.join(', ')})` : ''}`);
      if (gecerli.length === 1) {
        const { id, kategori, ad, icerik, guncel } = gecerli[0];
        return { id, kategori, ad, icerik, guncel: new Date(guncel).toISOString() };
      }
      const { id, kategori, ad } = gecerli[0];
      return { id, kategori, ad: parcaAdi(ad)?.temel || ad, parca: `${gecerli.length} parça`, icerik: gecerli.map(x => x.icerik).join(''), guncel: new Date(Math.max(...gecerli.map(x => x.guncel))).toISOString() };
    }
    case 'kutuphane_yaz':
      return k.kutuphaneYaz(a);
    case 'rutinler':
      return (await k.rutinler()).map(rutinOzeti);
    case 'rutin_yaz': {
      const eski = a.id ? await k.rutin(a.id) : {};
      if (!a.id && (!a.ad || !a.metin || !a.zaman)) throw new Error('Yeni rutinde ad, metin ve zaman gerekli.');
      const sonuc = await k.rutinYaz({ ...eski, ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined)) });
      return { ...sonuc, sonraki: iso(sonuc.sonraki), not: 'Zamanı gelince sunucu görev oluşturur; işçi imzayı doğrulayıp ("Görevler otomatik başlasın" açıksa ve onay_iste kapalıysa) onaysız başlatır.' };
    }
    case 'rutin_sil':
      return k.rutinSil(a.id);
    case 'gorev_guncelle': {
      let rapor = a.rapor;
      // Havuz görevinin uzun raporu yöneticiye/sohbete özet olarak gider; tam metin dosyada kalır.
      if ((a.durum === 'bitti' || a.durum === 'reddedildi') && String(rapor || '').trim()) {
        try {
          const gorev = await k.gorev(a.id);
          if (gorev?.kaynak === 'havuz') {
            const o = raporOzet.ozetle({
              rapor,
              kayit: {
                id: a.id, baslik: gorev.baslik, durum: a.durum, isci: gorev.kime, proje: gorev.proje,
                eklenme: gorev.olusma, tamamlanma: gorev.guncel,
              },
              proje: process.cwd(), gorevId: a.id,
            });
            if (o.metin) rapor = o.metin;
          }
        } catch {}
      }
      await k.gorevGuncelle(a.id, a.durum, rapor);
      return { ok: true };
    }
    case 'dosya_gonder':
      gizliDegil(a.yol);
      return { gonderilen: await k.dosyaGonder(a.kime, a.yol, { gorev: a.gorev }) };
    case 'gelen_dosyalar': {
      const d = await k.durum(0);
      return d.dosyalar.filter(x => x.kime === k.cihaz && x.durum === 'bekliyor')
        .map(x => ({ id: x.id, kimden: x.kimden, ad: x.ad, boyut: x.boyut, gorev: x.gorev }));
    }
    case 'dosya_indir': {
      const d = await k.durum(0);
      const kayit = d.dosyalar.find(x => x.id === a.id && x.kime === k.cihaz);
      if (!kayit) throw new Error('Bu cihaza ait böyle bir dosya yok');
      if (kayit.durum !== 'bekliyor') throw new Error(`Dosya zaten ${kayit.durum}`);
      if (a.hedef_klasor) gizliDegil(a.hedef_klasor);
      return { yol: await k.dosyaIndir(kayit, a.hedef_klasor ? path.resolve(a.hedef_klasor) : undefined) };
    }
    default:
      throw new Error(`Bilinmeyen araç: ${ad}`);
  }
}

const yaz = m => process.stdout.write(JSON.stringify(m) + '\n');

async function isle(m) {
  if (m.id === undefined) return; // bildirim
  const yanit = sonuc => yaz({ jsonrpc: '2.0', id: m.id, result: sonuc });
  switch (m.method) {
    case 'initialize':
      return yanit({
        protocolVersion: m.params?.protocolVersion || '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'cihaz-koprusu', version: '0.1.1' },
      });
    case 'ping': return yanit({});
    case 'tools/list': return yanit({ tools: ARACLAR });
    case 'tools/call':
      try {
        isciSecTazele();
        const sonuc = await calistir(m.params.name, m.params.arguments || {});
        return yanit({ content: [{ type: 'text', text: JSON.stringify(sonuc, null, 2) }] });
      } catch (e) {
        return yanit({ content: [{ type: 'text', text: `Hata: ${e.message}` }], isError: true });
      }
    default:
      return yaz({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `Yöntem yok: ${m.method}` } });
  }
}

// Denemeler modülü require eder (mcp/mcp-kutuphane.test.js); stdio yalnız doğrudan çalışınca dinlenir.
if (require.main === module) {
  readline.createInterface({ input: process.stdin }).on('line', satir => {
    if (!satir.trim()) return;
    let m;
    try { m = JSON.parse(satir); } catch { return; }
    isle(m).catch(e => yaz({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: e.message } }));
  });
}

module.exports = { ARACLAR, kutuphaneAraci, gorevGonderAraci, cihazlarAraci, isciSecTazele, isciSec: () => I };
