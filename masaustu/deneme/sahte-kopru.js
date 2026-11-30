// Geliştirme: ekran görüntüsü için sahte köprü sunucusu (gerçek sunucuya, Gemini'ye ya da görev kuyruğuna dokunmaz).
// Kullanım: node deneme/sahte-kopru.js <ayar-dizini> <port> [görsel-dosyası...]
// <ayar-dizini>'ne ayar.json yazar; uygulama KOPRU_DIZIN=<ayar-dizini> ile açılırsa yalnız bu sunucuyla konuşur.
// Görev sonucu istem metninden belirlenir: "yavaş" → hep sürüyor, "hata" → reddedildi (uzun hata), "iki" → iki görsel,
// başka → ~3 sn sonra bitti ({"tur":"gorsel","dosyalar":[...]}).

const fs = require('fs');
const http = require('http');
const path = require('path');

const [dizin, port = '8799', ...dosyalar] = process.argv.slice(2);
if (!dizin) { console.error('ayar dizini gerekli'); process.exit(1); }
fs.mkdirSync(dizin, { recursive: true });
fs.writeFileSync(path.join(dizin, 'ayar.json'), JSON.stringify({ sunucu: `http://127.0.0.1:${port}`, anahtar: 'deneme', cihaz: 'Mac-Deneme' }, null, 2), { mode: 0o600 });

const HATA = 'Gemini görseli üretemedi: istem güvenlik filtresine takıldı (SAFETY). İstemi daha sade bir ifadeyle yeniden deneyin.';
const gorevler = [];

function sonuc(g, simdi) {
  const gecen = simdi - g.olusma;
  if (/yavaş|yavas/i.test(g.metin)) return { durum: 'basladi', rapor: 'Çalışıyor · 3 adım · son: görsel istemi gönderildi' };
  if (gecen < 3000) return { durum: 'basladi', rapor: 'Çalışıyor · 1 adım' };
  if (/hata/i.test(g.metin)) return { durum: 'reddedildi', rapor: HATA };
  const l = /\biki\b/i.test(g.metin) ? [dosyalar[0], dosyalar[0]] : dosyalar.slice(0, 1);
  return { durum: 'bitti', rapor: JSON.stringify({ tur: 'gorsel', dosyalar: l }) };
}

const yanit = (res, kod, govde) => { res.writeHead(kod, { 'content-type': 'application/json' }); res.end(JSON.stringify(govde)); };

http.createServer((req, res) => {
  const parca = [];
  req.on('data', c => parca.push(c));
  req.on('end', () => {
    const simdi = Date.now();
    const yol = new URL(req.url, 'http://x').pathname;
    if (req.method === 'POST' && yol === '/gorev') {
      const g = JSON.parse(Buffer.concat(parca).toString() || '{}');
      const kayit = { id: `deneme${gorevler.length + 1}`, olusma: simdi, guncel: simdi, kimden: g.kimden, kime: g.kime, baslik: g.baslik, metin: g.metin || '' };
      gorevler.push(kayit);
      console.log('[sahte-kopru] gorev', kayit.id, JSON.stringify(kayit.baslik));
      return yanit(res, 200, { id: kayit.id });
    }
    if (yol === '/durum') {
      const cihazlar = [{ ad: 'Mac-Deneme', platform: 'darwin', son: simdi }, { ad: 'Mac-GM', platform: 'darwin', son: simdi, hesap: 'gemini' }];
      const liste = gorevler.map(g => ({ ...g, ...sonuc(g, simdi), guncel: simdi }));
      return yanit(res, 200, { simdi, cihazlar, hesaplar: [], gorevler: liste, isler: [], klasorler: {} });
    }
    if (yol === '/kullanim') return yanit(res, 200, { kullanim: {}, simdi });
    return yanit(res, 200, {});
  });
}).listen(Number(port), '127.0.0.1', () => console.log('[sahte-kopru] dinliyor', port));
