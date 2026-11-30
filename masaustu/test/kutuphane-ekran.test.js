// Kütüphane ekranı (ana/veri.js kutuphane, kutuphaneAra, kutuphaneKaydi): tek kullanıcı, kişi süzgeci yok; sunucunun
// döndürdüğü bütün kayıtlar ekrana gelir, istekte kişi gönderilmez. 403 yutulmaz. Sahte HTTP sunucusu ve geçici köprü
// dizini; gerçek sunucuya dokunulmaz.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-ekran-'));
delete process.env.KOPRU_DIZIN_ZORLA;
process.env.KOPRU_DIZIN = dizin;

const KAYITLAR = [
  { id: 'aaaaaaaaaaaaaaa1', kategori: 'Hafıza', ad: 'yerel-gizli', boyut: 5, kullanici: 'yerel', paylasilan: 0, icerik: 'gizli' },
  { id: 'aaaaaaaaaaaaaaa2', kategori: 'Kurallar', ad: 'ortak', boyut: 5, kullanici: 'yerel', paylasilan: 1, icerik: 'ortak' },
  { id: 'aaaaaaaaaaaaaaa3', kategori: 'Notlar', ad: 'sema-notu', boyut: 4, kullanici: 'sema', paylasilan: 0, icerik: 'sema' },
];

async function sahteSunucu() {
  const istekler = [], durum = { red: false };
  const s = http.createServer((q, y) => {
    const u = new URL(q.url, 'http://x');
    istekler.push(u);
    const gonder = (kod, v) => { y.writeHead(kod, { 'content-type': 'application/json' }); y.end(JSON.stringify(v)); };
    if (durum.red) return gonder(403, { hata: 'bu makineden o kişinin kütüphanesine erişilemez' });
    const parca = u.pathname.split('/').filter(Boolean);
    if (parca.length === 1) {
      const q_ = u.searchParams.get('q');
      return gonder(200, KAYITLAR.filter(k => !q_ || k.icerik.includes(q_) || k.ad.includes(q_)).map(({ icerik, ...k }) => ({ ...k, eslesme: q_ ? icerik : undefined })));
    }
    const k = KAYITLAR.find(x => x.id === parca[1]);
    return k ? gonder(200, { ...k, imza: {} }) : gonder(404, { hata: 'kayıt yok' });
  });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify({ sunucu: `http://127.0.0.1:${s.address().port}`, anahtar: 'deneme', cihaz: 'Mac' }));
  return { istekler, durum, kapat: () => new Promise(r => s.close(r)) };
}

test('tek kullanıcı: ekran bütün kayıtları gösterir, kişi gönderilmez; 403 yutulmaz', async () => {
  const s = await sahteSunucu();
  // veri ilk bağlantıda ayarı okur: sunucu ayarı yazıldıktan sonra yüklenir.
  const veri = require('../ana/veri');
  try {
    const liste = await veri.kutuphane();
    assert.deepEqual(liste.map(k => k.ad).sort(), ['ortak', 'sema-notu', 'yerel-gizli']);
    for (const u of s.istekler) {
      assert.equal(u.searchParams.get('kullanici'), null);
      assert.equal(u.searchParams.get('arka'), null, 'ekran makinenin işi değildir');
    }
    assert.deepEqual((await veri.kutuphaneAra('gizli')).map(k => k.ad), ['yerel-gizli']);
    assert.deepEqual((await veri.kutuphaneAra('ortak')).map(k => k.ad), ['ortak']);
    assert.equal((await veri.kutuphaneKaydi(['aaaaaaaaaaaaaaa2'])).icerik, 'ortak');
    assert.equal((await veri.kutuphaneKaydi(['aaaaaaaaaaaaaaa1'])).icerik, 'gizli');
    // Sunucu reddederse hata ekrana çıkar, boş liste sayılmaz.
    s.durum.red = true;
    await assert.rejects(veri.kutuphane(), /^Error: 403/);
  } finally { await s.kapat(); fs.renameSync(dizin, `${dizin}-silinecek`); }
});
