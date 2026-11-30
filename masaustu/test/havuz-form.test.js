require('./kip-bizim'); // bizim kipi değerlerini denetler; kipi kendisi ayarlar (test/kip-bizim.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');
const moduleMod = require('module');
const isciler = require('../ana/isciler');
const havuz = require('../../yerel/havuz');

if (typeof moduleMod.registerHooks === 'function') {
  const kok = path.join(__dirname, '..', '..');
  moduleMod.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '/ortak/dil/dil.js') return nextResolve(pathToFileURL(path.join(kok, 'ortak', 'dil', 'dil.js')).href, context);
      if (specifier.startsWith('/ortak/')) return nextResolve(pathToFileURL(path.join(kok, 'sunucu', 'public', specifier.slice('/ortak/'.length))).href, context);
      return nextResolve(specifier, context);
    },
  });
}

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

async function bilesenler() {
  const mantik = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-mantik.js')).href);
  const kart = await import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'isci-kart.js')).href);
  return { ...mantik, ...kart };
}

test('dal adı önerisi: Türkçe karakterleri sadeleştirir, özel işaretleri tireye çevirir ve kırpar', async () => {
  const { dalOner, dalGecerliMi } = await bilesenler();
  assert.equal(dalOner("Bridg3'ten havuza iş ekleme formu"), 'bridg3-ten-havuza-is-ekleme-formu');
  assert.equal(dalOner('  ĞÜŞİÖÇ ğüşıöç: Çağrı & Şablon Özeti!  '), 'gusioc-gusioc-cagri-sablon-ozeti');
  assert.equal(dalOner('3D İstasyon — Işık / Gölge Düzeltmesi'), '3d-istasyon-isik-golge-duzeltmesi');
  assert.equal(dalOner(''), '');
  assert.equal(dalOner('   ---   '), '');
  assert.equal(dalOner('Çok uzun başlık metni sınırda kesilir', 16), 'cok-uzun-baslik');
  assert.equal(dalGecerliMi('havuz-form'), true);
  assert.equal(dalGecerliMi('ozellik/is-1'), true);
  assert.equal(dalGecerliMi('gecersiz..dal'), false);
  assert.equal(dalGecerliMi('bosluklu dal'), false);
  assert.equal(dalGecerliMi('-tire-basta'), false);
});

test('Mac-OC kademe kısıtı: yalnız izinli kademeleri açar, diğer işçilerde üç kademe açıktır', async () => {
  const { izinliKademeler, kademeSec, havuzFormHtml } = await bilesenler();
  assert.deepEqual(izinliKademeler('Mac-OC'), ['ucuz']);
  assert.deepEqual(izinliKademeler('Mac-OC', ['ucuz', 'normal']), ['ucuz', 'normal']);
  assert.deepEqual(izinliKademeler('Mac-2'), ['ucuz', 'normal', 'guclu']);
  assert.deepEqual(izinliKademeler(''), ['ucuz', 'normal', 'guclu']);

  assert.equal(kademeSec('Mac-OC', 'guclu'), 'ucuz');
  assert.equal(kademeSec('Mac-OC', 'normal', ['ucuz', 'normal']), 'normal');
  assert.equal(kademeSec('Mac-2', 'guclu'), 'guclu');

  const ocFormHtml = havuzFormHtml({ kime: 'Mac-OC', kademe: 'normal', ocKademeler: ['ucuz'] });
  assert.match(ocFormHtml, /<option value="ucuz" selected>Ucuz<\/option>/);
  assert.match(ocFormHtml, /<option value="normal" disabled>Normal<\/option>/);
  assert.match(ocFormHtml, /<option value="guclu" disabled>Güçlü<\/option>/);

  const otoFormHtml = havuzFormHtml({ kime: '', kademe: 'guclu', ocKademeler: ['ucuz'] });
  assert.match(otoFormHtml, /<option value="guclu" selected>Güçlü<\/option>/);
  assert.doesNotMatch(otoFormHtml, /<option value="normal" disabled>/);
});

test('form doğrulama: zorunlu alanlar, Mac-OC kademe kısıtı, depo ve dal denetimi', async () => {
  const { havuzFormDogrula, hataMesaji } = await bilesenler();

  const bosBaslik = havuzFormDogrula({ baslik: '  ', metin: 'açıklama' });
  assert.equal(bosBaslik.gecerli, false);
  assert.equal(bosBaslik.alan, 'baslik');
  assert.match(hataMesaji(bosBaslik), /Başlık gerekli/);

  const bosMetin = havuzFormDogrula({ baslik: 'İş 1', metin: '   ' });
  assert.equal(bosMetin.gecerli, false);
  assert.equal(bosMetin.alan, 'metin');

  const gecersizIsci = havuzFormDogrula({ baslik: 'İş 1', metin: 'Metin', kime: 'Win-99' });
  assert.equal(gecersizIsci.gecerli, false);
  assert.equal(gecersizIsci.alan, 'kime');

  const ocYasakKademe = havuzFormDogrula(
    { baslik: 'OC işi', metin: 'Metin', kime: 'Mac-OC', kademe: 'guclu' },
    { ocKademeler: ['ucuz'] },
  );
  assert.equal(ocYasakKademe.gecerli, false);
  assert.equal(ocYasakKademe.kod, 'oc_kademe_kisitli');
  assert.match(hataMesaji(ocYasakKademe), /Mac-OC için yalnız izinli kademeler seçilebilir: Ucuz/);

  const gecersizDepo = havuzFormDogrula({ baslik: 'İş 1', metin: 'Metin', depo: '~/bilinmeyen' });
  assert.equal(gecersizDepo.gecerli, false);
  assert.equal(gecersizDepo.alan, 'depo');

  const gecersizDal = havuzFormDogrula({ baslik: 'İş 1', metin: 'Metin', dal: 'bozuk..dal' });
  assert.equal(gecersizDal.gecerli, false);
  assert.equal(gecersizDal.alan, 'dal');

  const gecerli = havuzFormDogrula({
    baslik: 'Türkçe Başlık Örneği',
    metin: 'Çok satırlı\niş tanımı',
    kime: 'otomatik',
    kademe: 'normal',
    depo: '3d-istasyon',
    dal: '',
  });
  assert.equal(gecerli.gecerli, true);
  assert.deepEqual(gecerli.veri, {
    baslik: 'Türkçe Başlık Örneği',
    metin: 'Çok satırlı\niş tanımı',
    kime: null,
    kademe: 'normal',
    depo: '~/3d-istasyon',
    dal: 'turkce-baslik-ornegi',
  });
});

test('ana süreç havuz işlemleri: yerel/havuz ve yerel/havuz-kolay ile doğrudan ekler, dağıtır, iptal eder ve rapor okur', async () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'havuz-islem-'));
  try {
    const depo = path.join(kok, 'cihaz-koprusu');
    fs.mkdirSync(depo, { recursive: true });
    git(['init', '-b', 'main'], depo);
    git(['config', 'user.name', 'Test'], depo);
    git(['config', 'user.email', 'test@example.invalid'], depo);
    fs.writeFileSync(path.join(depo, 'README.md'), 'test\n');
    git(['add', '.'], depo);
    git(['commit', '-m', 'ilk'], depo);

    const gonderilenler = [];
    const iptaller = [];
    const sahteIstemci = {
      durum: async () => ({
        yerel: 'yerel',
        cihazlar: [{ ad: 'Mac-2', hesap: 'hesap-2', makine: 'Mac' }],
        kullanim: {},
        gorevler: [],
      }),
      gorevGonder: async g => {
        gonderilenler.push(g);
        return { id: `gorev-${gonderilenler.length}` };
      },
      gorevGuncelle: async (id, durum, neden) => {
        iptaller.push({ id, durum, neden });
        return { ok: true };
      },
      gorev: async id => ({ id, durum: 'bitti', rapor: 'Tamamlandı: 3 dosya değişti, testler geçti.' }),
    };

    // 1. Ekle ve dağıt
    const eklenen = await isciler.havuzEkle(
      {
        baslik: 'Havuzdan Yeni İş',
        metin: 'Ayrıntılı görev açıklaması',
        kime: 'Mac-2',
        kademe: 'normal',
        depo: '~/cihaz-koprusu',
        dal: '',
      },
      {
        dizin: kok,
        home: kok,
        depoYolu: () => depo,
        istemci: sahteIstemci,
      },
    );

    assert.equal(eklenen.kayit.baslik, 'Havuzdan Yeni İş');
    // Bridg3 dağıtmaz: kayıt bekler, gönderimi servis turu yapar
    assert.equal(eklenen.kayit.durum, 'bekliyor');
    assert.deepEqual(eklenen.dagitilan, []);
    assert.equal(gonderilenler.length, 0);
    const { tur } = require('../../yerel/havuz-tur');
    const turAyar = () => tur({
      ayar: { havuz_otomatik: true },
      dizin: kok,
      kararlar: [{ hesap: 'Mac-2', vites: 'normal', eszamanli: 2, model: 'normal' }],
      durum: () => sahteIstemci.durum(),
      gonder: g => sahteIstemci.gorevGonder(g),
    });
    await turAyar();
    await turAyar(); // ikinci tur aynı kaydı yeniden göndermez
    const gonderilmis = havuz.listele(kok).find(x => x.id === eklenen.kayit.id);
    assert.equal(gonderilmis.durum, 'gonderildi');
    assert.equal(gonderilmis.gorevId, 'gorev-1');
    assert.equal(gonderilmis.isci, 'Mac-2');
    assert.equal(eklenen.kayit.proje, path.join(kok, 'cihaz-koprusu-wt', 'havuzdan-yeni-is'));
    assert.match(eklenen.kayit.metin, /^ÇALIŞMA KLASÖRÜ \(HAZIR\):/);
    assert.equal(gonderilenler.length, 1);
    assert.equal(gonderilenler[0].kime, 'Mac-2');

    // Listede hemen görünür
    const ozet1 = isciler.havuzOzeti(kok, Date.now());
    assert.equal(ozet1.isler.length, 1);
    assert.equal(ozet1.isler[0].dal, 'havuzdan-yeni-is');
    assert.equal(ozet1.isler[0].durum, 'gonderildi');

    // 2. İptal et (gönderilmiş işi sunucuda da iptal eder)
    const iptalKayit = await isciler.havuzIptal({ id: eklenen.kayit.id, neden: 'Kullanıcı iptal etti' }, { dizin: kok, istemci: sahteIstemci });
    assert.equal(iptalKayit.durum, 'iptal');
    assert.equal(iptaller.length, 1);
    assert.equal(iptaller[0].id, 'gorev-1');

    // 2b. Mevcut worktree yeniden kullanılıyorsa gorevMetni { mevcut: true } alır ("mevcut dal" yazar)
    assert.match(eklenen.kayit.metin, /\(dal havuzdan-yeni-is\)/);
    const yenidenEklenen = await isciler.havuzEkle(
      {
        baslik: 'Aynı Dalda İkinci İş',
        metin: 'Mevcut dalda devam işi',
        kime: 'Mac-2',
        kademe: 'normal',
        depo: '~/cihaz-koprusu',
        dal: 'havuzdan-yeni-is',
      },
      {
        dizin: kok,
        home: kok,
        depoYolu: () => depo,
        istemci: sahteIstemci,
      },
    );
    assert.equal(yenidenEklenen.kayit.proje, eklenen.kayit.proje);
    assert.match(yenidenEklenen.kayit.metin, /^ÇALIŞMA KLASÖRÜ \(HAZIR\): .* \(mevcut dal havuzdan-yeni-is\)\./);

    // 3. Bitmiş işin raporunu ve token dökümünü gör
    const bittiKayit = havuz.ekle(kok, { baslik: 'Biten İş', metin: 'Tamamlanan iş', kime: 'Mac-CX' });
    const ornekToken = { girdi: 1200, onbellek_okuma: 180000, onbellek_yazma: 500, cikti: 300, toplam: 182000 };
    havuz.isaretle(kok, bittiKayit.id, 'bitti', { gorevId: 'gorev-99', token: ornekToken });
    const raporSonuc = await isciler.havuzRapor({ id: bittiKayit.id }, { dizin: kok, istemci: sahteIstemci });
    assert.equal(raporSonuc.rapor, 'Tamamlandı: 3 dosya değişti, testler geçti.');
    assert.deepEqual(raporSonuc.token, ornekToken);
  } finally {
    fs.rmSync(kok, { recursive: true, force: true });
  }
});

test('havuz özeti satır çizimi: İş ekle düğmesi, her satırda İptal, bitmiş işte Raporu gör, token eki ve dökümü', async () => {
  const { havuzSatirHtml } = await bilesenler();
  const token = { girdi: 1200, onbellek_okuma: 180000, onbellek_yazma: 500, cikti: 300, toplam: 182000 };
  const havuzVeri = {
    toplam: 3,
    durumlar: { bekliyor: 1, gonderildi: 0, bitti: 2, hata: 0 },
    isciler: { 'Mac-2': { bekliyor: 1, gonderildi: 0, bitti: 2, hata: 0 } },
    enEskiBekleyen: { id: 'is-1', baslik: 'Bekleyen iş', bekleyenDakika: 5 },
    isler: [
      { id: 'is-1', baslik: 'Bekleyen iş', kime: 'Mac-2', kademe: 'normal', durum: 'bekliyor', dal: 'bekleyen-is' },
      { id: 'is-2', baslik: 'Tamamlanan iş', kime: 'Mac-2', kademe: 'ucuz', durum: 'bitti', dal: 'tamamlanan-is', rapor: 'Rapor özeti burada' },
      { id: 'is-3', baslik: 'Tokenli iş', kime: 'Mac-2', kademe: 'normal', durum: 'bitti', dal: 'tokenli-is', rapor: 'Tokenli rapor', token },
    ],
  };
  const acikRaporlar = new Map([
    ['is-2', 'Rapor özeti burada'],
    ['is-3', { rapor: 'Tokenli rapor', token }],
  ]);
  const html = havuzSatirHtml(havuzVeri, { acikRaporlar });
  assert.match(html, /data-havuz-ekle-ac[^>]*>İş ekle<\/button>/);
  assert.match(html, /data-havuz-iptal="is-1"[^>]*>İptal<\/button>/);
  assert.match(html, /data-havuz-iptal="is-2"[^>]* disabled>İptal<\/button>/);
  assert.match(html, /data-havuz-rapor="is-2"/);
  assert.match(html, /data-havuz-rapor-kutu="is-2">Rapor özeti burada<\/pre>/);
  assert.match(html, /data-havuz-token>· 182k<\/span>/);
  assert.equal((html.match(/data-havuz-token/g) || []).length, 1, 'token olmayan görev satırında ek çizilmez');
  assert.match(html, /Token: girdi 1200 · önbellek okuma 180000 · önbellek yazma 500 · çıktı 300 · toplam 182000/);
});

test('Mac-OC2 kademe kısıtı: Mac-OC gibi yalnız izinli kademeler, hata metni işçinin adını taşır', async () => {
  const { izinliKademeler, kademeSec, havuzFormDogrula, hataMesaji, HAVUZ_ISCILER } = await bilesenler();
  assert.ok(HAVUZ_ISCILER.includes('Mac-OC2'));
  assert.deepEqual(izinliKademeler('Mac-OC2'), ['ucuz']);
  assert.equal(kademeSec('Mac-OC2', 'guclu'), 'ucuz');
  const d = havuzFormDogrula({ baslik: 'OC2 işi', metin: 'Metin', kime: 'Mac-OC2', kademe: 'normal' }, { ocKademeler: ['ucuz'] });
  assert.equal(d.kod, 'oc_kademe_kisitli');
  assert.equal(d.isci, 'Mac-OC2');
  assert.match(hataMesaji(d), /Mac-OC2 için yalnız izinli kademeler seçilebilir: Ucuz/);
  assert.equal(havuzFormDogrula({ baslik: 'OC2 işi', metin: 'Metin', kime: 'Mac-OC2', kademe: 'ucuz' }, { ocKademeler: ['ucuz'] }).gecerli, true);
});
