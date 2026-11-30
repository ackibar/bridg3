const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { pathToFileURL } = require('node:url');
const { ayarDeposu } = require('../ana/ayar');
const { t } = require('../ana/dil');
const devamNotu = require('../ana/devam-notu');

const otoModelYukle = () => import(pathToFileURL(path.join(__dirname, '..', 'arayuz', 'bilesen', 'otomatik-model.js')).href);

function sahteSpawn({ cikti = '', kod = 0, hata = null } = {}) {
  const cagrilar = [];
  const spawnFn = (komut, arg, sec) => {
    const c = new EventEmitter();
    c.stdout = new EventEmitter();
    c.stderr = new EventEmitter();
    let girdi = '';
    c.stdin = {
      write(v) { girdi += String(v); },
      end() {
        cagrilar.push({ komut, arg, sec, girdi });
        setImmediate(() => {
          if (hata) { c.emit('error', new Error(hata)); return; }
          if (cikti) c.stdout.emit('data', Buffer.from(cikti, 'utf8'));
          c.emit('close', kod);
        });
      },
    };
    c.kill = () => {};
    return c;
  };
  return { spawnFn, cagrilar };
}

test('devam-notu: oturumOzetiCikar oturum geçmişinden istekleri, değişen dosyaları ve yanıtları çıkarır', () => {
  const gecmis = {
    baslik: 'Devam notu geliştirme',
    cwd: '/Users/kullanici/proje',
    olaylar: [
      { tur: 'ben', metin: 'Sohbet menüsüne devam notu ekle' },
      { tur: 'arac', ad: 'Read', ozet: 'Read: /Users/kullanici/proje/sohbet.js' },
      { tur: 'arac', ad: 'Edit', ozet: 'Edit: /Users/kullanici/proje/sohbet.js' },
      { tur: 'arac', ad: 'Write', ozet: 'Write: /Users/kullanici/proje/devam-notu.js' },
      { tur: 'metin', metin: 'Menüye seçenek eklendi, testler kaldı.' },
    ],
  };
  const oz = devamNotu.oturumOzetiCikar(gecmis);
  assert.equal(oz.baslik, 'Devam notu geliştirme');
  assert.equal(oz.cwd, '/Users/kullanici/proje');
  assert.deepEqual(oz.istekler, ['Sohbet menüsüne devam notu ekle']);
  assert.deepEqual(oz.degisenDosyalar, ['/Users/kullanici/proje/sohbet.js', '/Users/kullanici/proje/devam-notu.js']);
  assert.deepEqual(oz.yanitlar, ['Menüye seçenek eklendi, testler kaldı.']);
  assert.match(oz.dokumMetni, /Sohbet menüsüne devam notu ekle/);
  assert.match(oz.dokumMetni, /Edit: \/Users\/kullanici\/proje\/sohbet\.js/);
});

test('devam-notu: devamNotuUret ucuz model (haiku) ile kısa devam notu üretir ve yeni sohbet istemini kurar', async () => {
  const { spawnFn, cagrilar } = sahteSpawn({
    cikti: '- Yapılanlar: sohbet menüsü güncellendi\n- Değişen dosyalar: sohbet.js\n- Sırada: testlerin çalıştırılması',
  });
  const gecmis = {
    baslik: 'Menü güncellemesi',
    cwd: '/Users/kullanici/proje',
    olaylar: [
      { tur: 'ben', metin: 'Menüyü güncelle' },
      { tur: 'arac', ad: 'Edit', ozet: 'Edit: sohbet.js' },
      { tur: 'metin', metin: 'Menü güncellendi.' },
    ],
  };
  const sonuc = await devamNotu.devamNotuUret(gecmis, { claude: '/usr/local/bin/claude', spawnFn });
  assert.equal(cagrilar.length, 1);
  assert.equal(cagrilar[0].komut, '/usr/local/bin/claude');
  assert.ok(cagrilar[0].arg.includes('--model'));
  assert.equal(cagrilar[0].arg[cagrilar[0].arg.indexOf('--model') + 1], 'haiku', 'ucuz model (haiku) kullanılmalı');
  assert.ok(cagrilar[0].arg.includes('--no-session-persistence'));
  assert.equal(sonuc.model, 'haiku');
  assert.equal(sonuc.kaynak, 'model');
  assert.match(sonuc.not, /Yapılanlar: sohbet menüsü güncellendi/);
  assert.ok(sonuc.istem.startsWith(t('masaustu.sohbet.devam_notu_baslik')));
  assert.match(sonuc.istem, /Değişen dosyalar: sohbet\.js/);
});

test('devam-notu: CLI hata verirse ya da boş dönerse yedek devam notuna düşer', async () => {
  const { spawnFn } = sahteSpawn({ kod: 1 });
  const gecmis = {
    baslik: 'Ayarlar ekranı',
    cwd: '/Users/kullanici/proje',
    olaylar: [
      { tur: 'ben', metin: 'Otomatik model seçimini ekle' },
      { tur: 'arac', ad: 'Edit', ozet: 'Edit: ayarlar.js' },
      { tur: 'metin', metin: 'Ayarlar ekranına anahtar eklendi.' },
    ],
  };
  const sonuc = await devamNotu.devamNotuUret(gecmis, { spawnFn });
  assert.equal(sonuc.kaynak, 'yedek');
  assert.equal(sonuc.model, 'haiku');
  assert.match(sonuc.not, /Ayarlar ekranı/);
  assert.match(sonuc.not, /ayarlar\.js/);
  assert.match(sonuc.not, /Ayarlar ekranına anahtar eklendi/);
});

test('otomatik-model ayarı: varsayılan kapalı, ayarla açılıp kapanır, boolean dışı yok sayılır', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'oto-model-ayar-'));
  const depo = ayarDeposu({
    yol: () => path.join(d, 'ayar.json'),
    varsayilan: { model: 'opus', otomatikModel: false },
  });
  assert.equal(depo.al().otomatikModel, false, 'varsayılan kapalı');
  assert.equal(depo.guncelle({ otomatikModel: true }).otomatikModel, true, 'ayarla açılır');
  assert.equal(depo.guncelle({ otomatikModel: 'evet' }).otomatikModel, true, 'boolean dışı yok sayılır');
  assert.equal(depo.guncelle({ otomatikModel: false }).otomatikModel, false, 'ayarla kapatılır');
});

test('otomatikModelSec: kısa ve basit mesajlar (durum sorusu, kısa soru) Sonnet, kod ve uzun işler Opus seçer', async () => {
  const { otomatikModelSec } = await otoModelYukle();

  // Kısa ve basit mesajlar → Sonnet
  for (const m of [
    'Durum nedir?',
    'Ne durumda?',
    'İş bitti mi?',
    'Nasıl gidiyor?',
    'Bu ne işe yarar?',
    'Hangi daldayız?',
    'Selam, hazır mısın?',
    'What is the current status?',
  ]) {
    const r = otomatikModelSec(m, { otomatikAcik: true, elleSecildi: false, mevcutModel: 'opus' });
    assert.equal(r.model, 'sonnet', `"${m}" için Sonnet seçilmeli`);
    assert.equal(r.otomatik, true);
    assert.equal(r.neden, 'kisa_basit');
  }

  // Kod içeren ya da teknik değişiklik isteyen mesajlar → Opus
  for (const m of [
    'sohbet.js dosyasındaki hatayı düzelt',
    'Yeni bir fonksiyon yaz ve dışa aktar',
    'Şu kodu incele: `const x = () => 42;`',
    'npm test çalıştırıp kırılan testi onar',
    '/Users/kullanici/proje/ana.js içinde IPC kanalını ekle',
    ' Refactor the authentication module and update unit tests',
  ]) {
    const r = otomatikModelSec(m, { otomatikAcik: true, elleSecildi: false, mevcutModel: 'sonnet' });
    assert.equal(r.model, 'opus', `"${m}" için Opus seçilmeli`);
    assert.equal(r.otomatik, true);
    assert.equal(r.neden, 'kod_uzun');
  }

  // Uzun mesajlar (>160 karakter ya da çok satırlı) ve ekli mesajlar → Opus
  const uzunMesaj = 'Bu oturumda yapılan tüm değişiklikleri baştan sona kontrol et, eksik kalan sınır durumlarını tamamla, ardından bütün modüllerin birbiriyle uyumunu doğrula ve sonucu ayrıntılı olarak açıkla.';
  assert.equal(otomatikModelSec(uzunMesaj, { otomatikAcik: true, elleSecildi: false, mevcutModel: 'sonnet' }).model, 'opus');
  assert.equal(otomatikModelSec('Şuna bak', { otomatikAcik: true, elleSecildi: false, mevcutModel: 'sonnet', ekSayisi: 1 }).model, 'opus');
});

test('otomatikModelSec: ayar kapalıysa ya da kullanıcı elle model seçtiyse modele dokunmaz', async () => {
  const { otomatikModelSec } = await otoModelYukle();

  // Ayar kapalı (varsayılan) → mevcut modele dokunmaz
  const kapali = otomatikModelSec('Durum nedir?', { otomatikAcik: false, elleSecildi: false, mevcutModel: 'opus' });
  assert.equal(kapali.model, 'opus');
  assert.equal(kapali.otomatik, false);
  assert.equal(kapali.neden, 'kapali');

  // Kullanıcı elle model seçtiyse → kısa soruda da kod işinde de dokunmaz
  const elleOpus = otomatikModelSec('Durum nedir?', { otomatikAcik: true, elleSecildi: true, mevcutModel: 'opus' });
  assert.equal(elleOpus.model, 'opus');
  assert.equal(elleOpus.otomatik, false);
  assert.equal(elleOpus.neden, 'elle');

  const elleSonnet = otomatikModelSec('sohbet.js içindeki fonksiyonu baştan yaz', { otomatikAcik: true, elleSecildi: true, mevcutModel: 'sonnet' });
  assert.equal(elleSonnet.model, 'sonnet');
  assert.equal(elleSonnet.otomatik, false);
  assert.equal(elleSonnet.neden, 'elle');
});

test('modelEtiketiHtml: seçilen modeli mesajın yanında küçük etiket olarak biçimlendirir', async () => {
  const { modelEtiketiHtml } = await otoModelYukle();
  assert.equal(modelEtiketiHtml(''), '');
  assert.equal(modelEtiketiHtml(null), '');
  assert.equal(modelEtiketiHtml('sonnet'), '<span class="mesaj-model" data-mesaj-model="sonnet">Sonnet</span>');
  assert.equal(modelEtiketiHtml('opus'), '<span class="mesaj-model" data-mesaj-model="opus">Opus</span>');
});
