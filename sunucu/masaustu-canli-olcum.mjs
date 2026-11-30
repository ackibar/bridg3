#!/usr/bin/env node
// Masaüstü canlı bağlantı ölçümü (önce/sonra): Worker (src/index.js) geçici SQLite ile Node'da, 127.0.0.1'de HTTP ve
// yalın bir WebSocket yayını (Durable Object yerine; mac-sunucu gibi etiketli). Ağ yok, gerçek sunucuya yazılmaz.
//   görev: Mac görevin durumunu değiştirir → masaüstü ana ekranının verisi (durum + kullanım) yeni durumu görene dek
//          önce: 15 sn yoklama; sonra: masaustu/ana/canli.js (gerçek WebSocket istemcisi) → arayuz/canli.js → yenile
//   terminal: Mac'te yavaş komut, masaüstü uzak terminal kaydıyla; sunucuya yazılan her çıktı parçasından masaüstünün
//          okumasına dek. önce: 700 ms yoklama; sonra: hedefli haberle (ekranlar/terminal.js yokla gibi), yedek 3 sn
// Kullanım: node sunucu/masaustu-canli-olcum.mjs [görev denemesi, varsayılan 4]

import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ortamKur, yavasKomut } from './terminal-ortam.mjs';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const imza = require('../yerel/imza.js');
const { Istemci } = require('../mcp/istemci.js');
const { CanliBaglanti } = require('../masaustu/ana/canli.js');
registerHooks({ resolve: (s, b, sonraki) => (s.startsWith('/ortak/') ? { url: pathToFileURL(path.join(BURASI, 'public', s.slice(7))).href, shortCircuit: true } : sonraki(s, b)) });
const arayuz = await import('../masaustu/arayuz/canli.js');
const { degisimBekleyici } = await import('./public/canli.js');
const { default: worker } = await import('./src/index.js');

const GOREV_DENEME = Number(process.argv[2]) || 4;
const uyu = ms => new Promise(r => setTimeout(r, ms));
const ozet = l => {
  const s = [...l].sort((a, b) => a - b), q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return `n=${s.length} ort ${Math.round(s.reduce((a, b) => a + b, 0) / s.length)} ms · medyan ${q(0.5)} · p90 ${q(0.9)} · en çok ${s[s.length - 1]}`;
};

// --- Ortam: Worker + SQLite; telefon, Mac (terminal hedefi), Win (masaüstünün makinesi), masaüstü terminal kaydı ---
const o = await ortamKur();
const tel = await o.telefon();
const mac = o.makine('Mac', { guvenilen: [tel], ayar: { terminal_telefon: true } });
const win = o.makine('Win');
await mac.yokla();
await o.istek('GET', '/cihaz?cihaz=Win&platform=win32', { anahtar: win.anahtar });
const m = o.masaustu({ makine: win });
const k = await m.ut.kaydol({ ad: m.ad, cihaz: 'Win' });
await tel.api('POST', `/telefon/${k.id}/onay`, { karar: 'onay' });
const kayit = (await o.istek('GET', '/telefonlar', { anahtar: mac.anahtar })).veri.find(t => t.id === k.id);
imza.guvenEkle(mac.dizin, kayit.id, kayit.ad, kayit.imza_acik, kayit.kullanici, { tur: kayit.tur });
await m.ut.kilidiAc();

// --- HTTP + WebSocket: istekler Worker'a; /canli kimliği Worker doğrular (etiket x-kopru-kim), yayın etiketle dağıtılır ---
const nesne = o.env.YAYIN.get();
nesne.fetch = async istek => new Response(null, { headers: { 'x-ws-kabul': istek.headers.get('x-kopru-kim') || 'telefon' } });
const ctx = { waitUntil: p => Promise.resolve(p).catch(() => {}), passThroughOnException() {} };
const istekYap = (q, govde) => new Request(`http://kopru.deneme${q.url}`, { method: q.method, headers: Object.entries(q.headers).filter(([, d]) => typeof d === 'string'), body: govde });
const sunucu = http.createServer(async (q, c) => {
  const p = [];
  for await (const x of q) p.push(x);
  const y = await worker.fetch(istekYap(q, ['GET', 'HEAD'].includes(q.method) ? undefined : Buffer.concat(p)), o.env, ctx);
  c.writeHead(y.status, { 'content-type': y.headers.get('content-type') || 'application/octet-stream' });
  c.end(Buffer.from(await y.arrayBuffer()));
});
const baglantilar = new Set();
const cerceve = metin => { const v = Buffer.from(metin); return Buffer.concat([Buffer.from(v.length < 126 ? [0x81, v.length] : [0x81, 126, v.length >> 8, v.length & 255]), v]); };
sunucu.on('upgrade', async (q, soket) => {
  const y = await worker.fetch(istekYap(q), o.env, ctx);
  const etiket = y.status === 200 && y.headers.get('x-ws-kabul');
  if (!etiket) { soket.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
  const kabul = crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  soket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${kabul}\r\nSec-WebSocket-Protocol: kopru\r\n\r\n`);
  const b = { soket, etiket };
  baglantilar.add(b);
  soket.on('data', () => {}); // ping'e yanıt gerekmez (ölçüm nabızdan kısa)
  soket.on('close', () => baglantilar.delete(b));
  soket.on('error', () => baglantilar.delete(b));
});
o.yayin.dinle(({ veri, etiketler }) => {
  for (const b of baglantilar) if (!etiketler?.length || etiketler.includes(b.etiket)) b.soket.write(cerceve(JSON.stringify(veri)));
});
await new Promise(r => sunucu.listen(0, '127.0.0.1', r));
const adres = `http://127.0.0.1:${sunucu.address().port}`;
const masaustuAyar = { sunucu: adres, anahtar: win.anahtar, cihaz: 'Win' };
const ist = new Istemci(masaustuAyar, win.dizin);
const macIst = new Istemci({ sunucu: adres, anahtar: mac.anahtar, cihaz: 'Mac' }, mac.dizin);

// --- Masaüstü: ana süreçteki bağlantı ve arayüzün dağıtımı (gerçek modüller); ana ekranın verisi veri.js ozet gibi ---
let anaYenile = () => {};
let dinleyici = () => {};
const c = new CanliBaglanti({ ayarOku: () => masaustuAyar, belirtec: () => m.ut._belirtec(), olay: x => dinleyici(x) });
arayuz.canliKur({
  kopru: { onCanli: f => { dinleyici = f; }, canliDurum: async () => c.durum() },
  ekranlar: () => ({ ana: { canli: () => anaYenile() } }),
  belge: { hidden: false, addEventListener() {} },
});
c.baslat();
for (let i = 0; i < 50 && !arayuz.terminalCanli(); i++) await uyu(50);
if (!arayuz.terminalCanli()) throw new Error('canlı bağlantı açılmadı');
console.log(`canlı bağlantı açık (${[...baglantilar].map(b => b.etiket).join(', ')})`);
const anaVerisi = async () => (await Promise.all([ist.durum(Date.now() - 24 * 3600e3), ist.kullanim().catch(() => ({}))]))[0];

// --- Görev ---
const { id: gid } = await ist.gorevGonder({ kime: 'Mac', baslik: 'ölçüm', metin: 'ölçüm görevi' });
const DURUMLAR = ['basladi', 'bitti'];
let sira = 0;
async function gorevOlc(kip) {
  const hedef = DURUMLAR[sira++ % 2];
  if (hedef === 'basladi') await o.sql("UPDATE gorevler SET durum = 'bekliyor' WHERE id = ?", gid); // yeniden başlatılabilsin
  let bitti;
  const gordu = new Promise(r => { bitti = r; });
  const bak = async () => { const d = await anaVerisi(); if (d.gorevler.find(g => g.id === gid)?.durum === hedef) bitti(Date.now()); };
  let zaman = null;
  if (kip === 'once') {
    // 15 sn yoklama (ana.js setInterval); değişim yoklama evresinin rastgele bir anında
    zaman = setInterval(bak, 15000);
    await uyu(Math.random() * 15000);
  } else { anaYenile = bak; await uyu(200); }
  const bas = Date.now();
  await macIst.gorevGuncelle(gid, hedef, `ölçüm ${hedef}`);
  const son = await gordu;
  clearInterval(zaman); anaYenile = () => {};
  return son - bas;
}

const sonuc = {};
for (const kip of ['once', 'sonra']) {
  const l = [];
  for (let i = 0; i < (kip === 'once' ? GOREV_DENEME : GOREV_DENEME * 3); i++) l.push(await gorevOlc(kip));
  sonuc[`gorev_${kip}`] = l;
  console.log(`görev → ana ekran (${kip === 'once' ? '15 sn yoklama' : 'canlı'}): ${ozet(l)}`);
}

// --- Terminal: Mac'in servisi 200 ms'de bir yoklar (makinenin alma süresi önce/sonra aynıdır, ölçülmez) ---
let yoklama = true;
const servis = (async () => { while (yoklama) { await mac.yokla().catch(() => {}); await uyu(200); } })();
const BITIS = ['bitti', 'hata', 'durduruldu', 'zaman_asimi'];
async function terminalOlc(kip) {
  const { id } = await m.ut.calistir({ cihaz: 'Mac', komut: yavasKomut(25, 250), sure: 60000 });
  const yazimlar = []; // sunucunun çıktı yazdığı anlar (hedefli haber, Worker'da yazmadan hemen sonra)
  const birak = o.yayin.dinle(({ veri }) => { if (veri.kaynak === 'terminal' && veri.id === id && /\/cikti$/.test(veri.yol)) yazimlar.push(Date.now()); });
  const okumalar = []; // { bas, son, n }
  let sonra = 0, is = { durum: 'bekliyor' };
  const b = kip === 'sonra' ? degisimBekleyici('terminal', id, () => (arayuz.terminalCanli() ? 3000 : 700)) : null;
  while (!BITIS.includes(is.durum)) {
    const bas = Date.now();
    const r = await m.ut.oku(id, sonra);
    okumalar.push({ bas, son: Date.now(), n: r.parcalar.length });
    for (const p of r.parcalar) sonra = p.sira;
    is = r.is;
    if (r.parcalar.length === 200) continue;
    if (!BITIS.includes(is.durum)) { if (b) await b.bekle(); else await uyu(700); }
  }
  b?.kapat(); birak();
  // Her yazım, ondan sonra başlayan ilk okumayla ekrana gelir.
  const gecikme = yazimlar.map(t => okumalar.find(x => x.bas >= t)).filter(Boolean).map((x, i) => x.son - yazimlar[i]);
  return { gecikme, okuma: okumalar.length, yazim: yazimlar.length };
}
for (const kip of ['once', 'sonra']) {
  const r = await terminalOlc(kip);
  sonuc[`terminal_${kip}`] = r.gecikme;
  console.log(`terminal parçası → masaüstü (${kip === 'once' ? '700 ms yoklama' : 'canlı, yedek 3 sn'}): ${ozet(r.gecikme)} · ${r.yazim} yazım, ${r.okuma} okuma`);
}
yoklama = false; await servis;
c.kapat();
for (const b of baglantilar) b.soket.destroy();
sunucu.close();
console.log(JSON.stringify(Object.fromEntries(Object.entries(sonuc).map(([a, l]) => [a, l.map(Math.round)]))));
process.exit(0);
