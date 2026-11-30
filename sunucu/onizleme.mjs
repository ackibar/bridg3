// Geliştirme önizlemesi: tek kullanıcılı örnek veriyle geçici SQLite'lı gerçek Worker.
// Yalnız 127.0.0.1; gerçek köprü ayarına, sunucuya ve D1'e dokunulmaz, push gönderilmez (kullanici-ortam.mjs).
//   node sunucu/onizleme.mjs [--kapi 8787]
// Telefon:  http://127.0.0.1:<kapı>/onizleme/giris?dil=tr|en   (IndexedDB'ye telefonun anahtarı yazılır)
// Masaüstü: http://127.0.0.1:<kapı+1>/[?dil=oto|tr|en]   (arayüz tarayıcıda; window.kopru masaustu/ana/veri.js'i bu Worker'la çağırır;
//           dil Ayarlar'dan da seçilir, önizleme süresince bellekte durur, oto = tarayıcının dili)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { kullaniciOrtami } from './kullanici-ortam.mjs';
import { dilCoz } from './public/dil/dil.js';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const DEPO = path.join(BURASI, '..');
const PUBLIC = path.join(BURASI, 'public');
const ARAYUZ = path.join(DEPO, 'masaustu', 'arayuz');
const i = process.argv.indexOf('--kapi');
const KAPI = Number(i > 0 ? process.argv[i + 1] : 8787);
const TURLER = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const H1 = 'aaaaaaaaaaaa', H2 = 'bbbbbbbbbbbb';
const dk = 60 * 1000;

function dosya(kok, yol) {
  const tam = path.resolve(kok, '.' + decodeURIComponent(yol));
  if (!tam.startsWith(kok) || !fs.existsSync(tam) || fs.statSync(tam).isDirectory()) return null;
  return { govde: fs.readFileSync(tam), tur: TURLER[path.extname(tam)] || 'application/octet-stream' };
}

// --- Örnek veri ---
const t = await kullaniciOrtami();
delete t.env.VAPID_ACIK; // önizlemede push aboneliği denenmez
// Telefon önizlemesinde canlı bağlantı yok: WebSocket hemen "açık" sayılır (durum satırında "bağlanıyor…" çıkmasın).
const SAHTE = 'window.WebSocket = class { constructor() { setTimeout(() => this.onopen && this.onopen(), 10); } send() {} close() {} };';
t.env.ASSETS = { fetch: async istek => {
  const yol = new URL(istek.url).pathname;
  if (yol === '/onizleme/sahte.js') return new Response(SAHTE, { headers: { 'content-type': 'text/javascript' } });
  const d = dosya(PUBLIC, yol === '/' ? '/index.html' : yol);
  if (!d) return new Response('yok', { status: 404 });
  const govde = yol === '/' || yol === '/index.html' ? d.govde.toString('utf8').replace('<script src="/uygulama.js"', '<script src="/onizleme/sahte.js"></script>\n<script src="/uygulama.js"') : d.govde;
  return new Response(govde, { headers: { 'content-type': d.tur } });
} };

const yerel = await t.telefon('Telefon', 'yerel', { abone: false }), sema = yerel;
const yuvalar = {};
for (const ad of ['Mac', 'Mac-2', 'Mac-GM', 'Win', 'Win-2']) { yuvalar[ad] = t.makine(ad); await yuvalar[ad].yokla(); }
const olcum = (hesap, bes, yedi) => ({ hesap, zaman: Date.now() - 2 * dk, bes: { yuzde: bes, sifirlanma: Date.now() + 140 * dk }, yedi: { yuzde: yedi, sifirlanma: Date.now() + 3 * 24 * 60 * dk } });
const klasorler = ['/Users/kullanici/kopru-gelistirme', '/Users/kullanici/site', '/Users/kullanici/Belgeler/Tez', '/Users/kullanici/Belgeler/Sunum'];
await yuvalar.Mac.gonder('/eklenti', { veri: { kullanim: olcum(H1, 62, 38), klasorler } });
await yuvalar['Mac-2'].gonder('/eklenti', { veri: { kullanim: olcum(H2, 24, 51), klasorler } });
await yuvalar.Win.gonder('/eklenti', { veri: { kullanim: olcum(H1, 62, 38) } });
await yuvalar['Win-2'].gonder('/eklenti', { veri: { kullanim: olcum(H2, 24, 51) } });

const olay = (yuva, oturum, tur, ek = {}) => yuvalar[yuva].gonder('/olay', { oturum, olay: tur, zaman: Date.now(), ...ek });
// Orhan: Mac'te (yerel) iki oturum; biri izin bekliyor.
await olay('Mac', 'o-yerel-1', 'basladi', { cwd: '/Users/kullanici/kopru-gelistirme', baslik: 'Çok kullanıcı testleri' });
for (const m of ['Göç 027 testini yaz', 'Süzgeç testini çalıştır', 'Bildirim yönünü denetle']) await olay('Mac', 'o-yerel-1', 'istem', { metin: m });
for (const m of ['Bash: node --test', 'Edit: telefon.js', 'Read: push.js', 'Bash: git status']) await olay('Mac', 'o-yerel-1', 'arac', { metin: m });
await olay('Mac', 'o-yerel-1', 'yazi', { metin: 'Süzgeç testleri geçti; şimdi bildirimleri deniyorum.' });
await yuvalar.Mac.gonder('/izin', { oturum: 'o-yerel-1', arac: 'Bash', ozet: 'npm test -- --watch=false', cwd: '/Users/kullanici/kopru-gelistirme' });
await olay('Mac-2', 'o-yerel-2', 'basladi', { cwd: '/Users/kullanici/site', baslik: 'Ana sayfa metni' });
await olay('Mac-2', 'o-yerel-2', 'istem', { metin: 'Başlığı kısalt' });
await olay('Mac-2', 'o-yerel-2', 'bitti', { metin: 'Başlığı iki satıra indirdim. Yayına alayım mı?', bekleyecek: true });
// Sema: telefonundan Mac'te (Hesap 1) oturum açtı; servis oturumu ve doğruladığı kullanıcıyı bildirdi.
const niyet = { tur: 'yeni', cihaz: 'Mac', cwd: '/Users/kullanici/Belgeler/Tez', metin: "Kaynakçayı APA 7'ye göre düzenle", yer: 'arka' };
const k = await sema.api('POST', '/komut', { ...niyet, imzali: await sema.imzala(niyet) });
await yuvalar.Mac.yokla();
await yuvalar.Mac.gonder(`/komut/${k.veri.id}`, { durum: 'calisiyor', oturum: 'o-sema-1' });
await olay('Mac', 'o-sema-1', 'basladi', { cwd: '/Users/kullanici/Belgeler/Tez', baslik: 'Kaynakça düzeni', kaynak: 'telefon' });
await olay('Mac', 'o-sema-1', 'istem', { metin: niyet.metin, kaynak: 'telefon' });
for (const m of ['Read: kaynakca.bib', 'Edit: bolum2.md', 'Edit: bolum3.md']) await olay('Mac', 'o-sema-1', 'arac', { metin: m });
await olay('Mac', 'o-sema-1', 'yazi', { metin: '42 kaynaktan 30\'u düzenlendi.' });
await yuvalar.Mac.gonder('/izin', { oturum: 'o-sema-1', arac: 'Write', ozet: 'Belgeler/Tez/kaynakca.bib', cwd: '/Users/kullanici/Belgeler/Tez' });
// Görevler: Orhan'ın görevi Ek hesapta (Win) çalışıyor; Sema'nınki Ek hesapta (Mac) onay bekliyor.
const cg = (await yerel.api('POST', '/gorev', { kimden: 'Win', kime: 'Win-2', baslik: 'Bağımlılıkları güncelle', metin: 'npm outdated, güncelle, test et', hesap: H2, neden: 'en boş (%24 dolu)' })).veri.id;
await yuvalar['Win-2'].gonder(`/gorev/${cg}`, { durum: 'basladi' });
await yuvalar['Win-2'].gonder(`/gorev/${cg}/nabiz`, { ilerleme: '9 adım · son: Bash: npm test' });
await sema.api('POST', '/gorev', { kimden: 'Win', kime: 'Mac-2', baslik: 'Sunum notlarını özetle', metin: 'Sunum klasöründeki notları tek sayfada özetle', hesap: H2 });
// İstasyonlar (Orhan'ın Mac'i yollar): Tezgâh'ta 2 kargolanacak; Yayın Merkezi'nde 3 onay. Tezgâh sohbetinde medya, Yayın
// Merkezi sohbetinde seçenekli soru.
const TZ = '/Users/kullanici/tezgah', YM = '/Users/kullanici/Uygulamalar/yayin-merkezi';
await olay('Mac', 'o-yerel-tezgah', 'basladi', { cwd: TZ, baslik: 'Tezgâh' });
await olay('Mac', 'o-yerel-tezgah', 'istem', { metin: 'Pazardan aldığım ceketin fotoğraflarını hazırla, kısa bir tanıtım videosu da yap', kaynak: 'telefon' });
for (const m of ['Read: urunler.json', 'Bash: sips -Z 2048 foto/*.jpg']) await olay('Mac', 'o-yerel-tezgah', 'arac', { metin: m });
await olay('Mac', 'o-yerel-tezgah', 'bitti', { metin: 'Hazır. Fotoğraflar: ~/tezgah/foto/ceket-on.jpg ve ~/tezgah/foto/ceket-arka.jpg\nTanıtım videosu: ~/tezgah/video/ceket-tanitim.mp4\nSesli açıklama: ~/tezgah/ses/ceket-aciklama.m4a' });
await olay('Mac', 'o-yerel-yayin', 'basladi', { cwd: YM, baslik: 'Yayın Merkezi' });
await olay('Mac', 'o-yerel-yayin', 'istem', { metin: 'Bu haftaki gönderileri planla', kaynak: 'telefon' });
await yuvalar.Mac.gonder('/izin', { oturum: 'o-yerel-yayin', arac: 'AskUserQuestion', ozet: 'Soru', cwd: YM, sorular: [{ question: 'Cuma gönderisi hangi saatte çıksın?', header: 'Saat', multiSelect: false,
  options: [{ label: '10:00', description: 'Sabah, en çok etkileşim' }, { label: '19:30', description: 'Akşam, iş çıkışı' }, { label: 'Yayın Merkezi seçsin', description: 'Geçmiş verilere göre' }] }] });
await yuvalar.Mac.gonder('/istasyon', { cihaz: 'Mac', istasyonlar: [
  { ad: 'tezgah', klasor: TZ, oturum: 'o-yerel-tezgah', zaman: Date.now() - 3 * dk, ozet: { stok: { toplam: 148, satista: 112, tezgahta: 36 }, buAy: { satis: 23, yatan: 18450.5, kdvHaric: 15375 }, siparis: { kargoBekliyor: 2, kargoda: 3, teslim: 14, odeme: 1, iade: 0 } } },
  { ad: 'yayin', klasor: YM, oturum: 'o-yerel-yayin', zaman: Date.now() - 3 * dk, ozet: { onay: 3, harcama: [{ bugun: 0, otuz: 1240, aktif: 2, para: 'TRY' }],
    markalar: [{ ad: 'Ornekapp', kanallar: [{ tur: 'instagram', durum: 'bagli' }, { tur: 'tiktok', durum: 'bagli' }, { tur: 'youtube', durum: 'yenilenmeli' }] }, { ad: 'Uygulama2', kanallar: [{ tur: 'instagram', durum: 'incelemede' }] }] } },
] });
t.bildirimAl();

// --- Telefon sunucusu (gerçek Worker) ---
const giris = dil => {
  const ben = yerel;
  const yazilar = { token: ben.token, telefonId: ben.id, ...(dil ? { dil } : {}) };
  return `<!doctype html><meta charset="utf-8"><script>
const yazilar = ${JSON.stringify(yazilar)};
const r = indexedDB.open('kopru', 1);
r.onupgradeneeded = () => r.result.createObjectStore('ayar');
r.onsuccess = () => { const tx = r.result.transaction('ayar', 'readwrite'); const s = tx.objectStore('ayar'); s.clear();
  for (const [k, v] of Object.entries(yazilar)) s.put(v, k); tx.oncomplete = () => { location.href = '/'; }; };
</script>`;
};
const telefonSunucu = await t.dinle();
const vekil = http.createServer(async (q, c) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/onizleme/giris') { c.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return c.end(giris(u.searchParams.get('dil'))); }
  // Statik dosyalar ve API aynı Worker'dan (ASSETS önce): istek olduğu gibi deneme dinleyicisine gider.
  const parcalar = [];
  for await (const p of q) parcalar.push(p);
  const basliklar = Object.fromEntries(['authorization', 'content-type', 'x-onay'].filter(b => q.headers[b]).map(b => [b, q.headers[b]]));
  const y = await fetch(telefonSunucu.adres + q.url, { method: q.method, headers: basliklar, body: ['GET', 'HEAD'].includes(q.method) ? undefined : Buffer.concat(parcalar) });
  c.writeHead(y.status, { 'content-type': y.headers.get('content-type') || 'application/octet-stream' });
  c.end(Buffer.from(await y.arrayBuffer()));
});
await new Promise(r => vekil.listen(KAPI, '127.0.0.1', r));

// --- Masaüstü (arayüz tarayıcıda; veri.js bu Worker'a Win yuvası olarak bağlanır) ---
const kopruDizin = fs.mkdtempSync(path.join(os.tmpdir(), 'onizleme-win-'));
fs.writeFileSync(path.join(kopruDizin, 'ayar.json'), JSON.stringify({ sunucu: telefonSunucu.adres, anahtar: yuvalar.Win.anahtar, cihaz: 'Win' }));
process.env.KOPRU_DIZIN = kopruDizin;
const veri = createRequire(import.meta.url)(path.join(DEPO, 'masaustu', 'ana', 'veri.js'));
let dilTercih = 'oto', tarayiciDili = '', sorguDili = null;
const API = {
  ozet: () => veri.ozet(), kutuphane: () => veri.kutuphane(),
  ayarAl: () => ({ yaziBoyu: 'orta', ssh: [], model: 'opus', efor: 'high', kip: 'auto', cwd: '/', platform: 'win32', kopru: { cihaz: 'Win' },
    dilTercih, dil: dilCoz(dilTercih, tarayiciDili) }),
  ayarYaz: yama => { if (['oto', 'tr', 'en'].includes(yama?.dil)) dilTercih = yama.dil; return API.ayarAl(); },
  calisanlar: () => [], oturumlar: () => [], sunucuDurumu: () => veri.sunucuDurumu(), secimOnizle: o => veri.secimOnizle(o || {}),
};
const KOPRU = `window.kopru = new Proxy({ platform: 'win32' }, { get(h, ad) {
  if (ad in h) return h[ad];
  if (/^on[A-Z]/.test(ad)) return () => () => {};
  return (...a) => fetch('/onizleme/api/' + ad, { method: 'POST', body: JSON.stringify(a) }).then(async y => { const v = await y.json(); if (!y.ok) throw new Error(v.hata); return v; });
} });`;
const XTERM = 'export class Terminal { constructor() {} loadAddon() {} open() {} onData() {} onResize() {} write() {} focus() {} dispose() {} }';
const masaustu = http.createServer(async (q, c) => {
  const yol = new URL(q.url, 'http://x').pathname;
  const gonder = (govde, tur = 'text/javascript', kod = 200) => { c.writeHead(kod, { 'content-type': tur }); c.end(govde); };
  try {
    if (yol.startsWith('/onizleme/api/')) {
      const parcalar = [];
      for await (const p of q) parcalar.push(p);
      const ad = yol.slice(14), arg = JSON.parse(Buffer.concat(parcalar).toString() || '[]');
      return gonder(JSON.stringify(API[ad] ? (await API[ad](...arg)) ?? null : null), 'application/json');
    }
    if (yol === '/onizleme/kopru.js') return gonder(KOPRU);
    if (yol.startsWith('/modul/')) return yol.endsWith('.css') ? gonder('', 'text/css') : gonder(yol.includes('addon-fit') ? 'export class FitAddon { fit() {} }' : XTERM);
    if (yol === '/') {
      const u = new URL(q.url, 'http://x');
      // ?dil= yalnız değişince uygulanır: Ayarlar'dan seçip yeniden yüklenen sayfa seçimi korur.
      const sd = u.searchParams.get('dil');
      if (['oto', 'tr', 'en'].includes(sd) && sd !== sorguDili) { dilTercih = sd; sorguDili = sd; }
      tarayiciDili = String(q.headers['accept-language'] || '').split(',')[0];
      const html = fs.readFileSync(path.join(ARAYUZ, 'index.html'), 'utf8').replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '')
        .replace('<script type="module" src="/uygulama.js">', '<script src="/onizleme/kopru.js"></script>\n<script type="module" src="/uygulama.js">');
      return gonder(html, 'text/html; charset=utf-8');
    }
    const d = yol.startsWith('/ortak/') ? dosya(PUBLIC, yol.slice(6)) : yol.startsWith('/yazi/') ? dosya(PUBLIC, yol) : dosya(ARAYUZ, yol);
    return d ? gonder(d.govde, d.tur) : gonder('yok', 'text/plain', 404);
  } catch (e) { return gonder(JSON.stringify({ hata: e.message }), 'application/json', 500); }
});
await new Promise(r => masaustu.listen(KAPI + 1, '127.0.0.1', r));

console.log(`Telefon:  http://127.0.0.1:${KAPI}/onizleme/giris`);
console.log(`Masaüstü: http://127.0.0.1:${KAPI + 1}/`);
console.log('Çıkmak için Ctrl+C. Veritabanı geçici:', t.kok);
