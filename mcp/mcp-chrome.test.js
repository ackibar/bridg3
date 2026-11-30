// Ortak Chrome MCP (mcp/mcp-chrome.js + yerel/chrome-araci.js) birim ve bütünleşik testleri.
// node --test mcp/mcp-chrome.test.js — gerçek Chrome'a ve kullanıcı ayarlarına dokunmaz.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const chromeAraci = require('../yerel/chrome-araci');
const mcpChrome = require('./mcp-chrome');

function geciciDizin(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-mcp-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

let sonEkran = null; // son Page.captureScreenshot parametreleri
// Sahte CDP ortamı: sahte WebSocket üzerinden Target, Page, Runtime, Input komutlarını taklit eder.
function sahteCdpOlustur(baslangicSekmeler = []) {
  let tarayiciNo = 1;
  let hedefSayac = 100;
  let oturumSayac = 0;
  let baglantiSayisi = 0;
  let acikMi = true;
  let aktifWs = null;
  const hedefler = new Map();
  for (const s of baslangicSekmeler) {
    hedefler.set(s.targetId, { targetId: s.targetId, type: 'page', url: s.url, title: s.title || '', metin: s.metin || 'Merhaba', parolaMi: !!s.parolaMi });
  }
  const komutlar = [];

  function portYaz(portDosyasi) {
    fs.writeFileSync(portDosyasi, `9222\n/devtools/browser/sahte-${tarayiciNo}\n`);
  }

  function wsOlustur(url) {
    if (!acikMi) {
      const kapali = {
        readyState: 0,
        close() { this.readyState = 3; },
      };
      setImmediate(() => { kapali.onerror?.(new Error('bağlantı reddedildi')); kapali.onclose?.(); });
      return kapali;
    }
    baglantiSayisi++;
    const ws = {
      url,
      readyState: 0,
      send(veri) {
        const m = JSON.parse(veri);
        komutlar.push(m);
        setImmediate(() => yanitla(ws, m));
      },
      close() {
        if (this.readyState === 3) return;
        this.readyState = 3;
        if (aktifWs === this) aktifWs = null;
        setImmediate(() => this.onclose?.());
      },
    };
    aktifWs = ws;
    setImmediate(() => {
      if (!acikMi) { ws.readyState = 3; ws.onclose?.(); return; }
      ws.readyState = 1;
      ws.onopen?.();
    });
    return ws;
  }

  function yanitla(ws, m) {
    if (ws.readyState !== 1) return;
    const gonder = result => ws.onmessage?.({ data: JSON.stringify({ id: m.id, result }) });
    const { method, params = {} } = m;
    switch (method) {
      case 'Target.getTargets':
        return gonder({ targetInfos: [...hedefler.values()] });
      case 'Target.createTarget': {
        const targetId = `sekme-${++hedefSayac}`;
        hedefler.set(targetId, { targetId, type: 'page', url: params.url || 'about:blank', title: 'Yeni Sekme', metin: 'Yeni içerik' });
        return gonder({ targetId });
      }
      case 'Target.attachToTarget':
        return gonder({ sessionId: `oturum-${++oturumSayac}-${params.targetId}` });
      case 'Target.activateTarget':
        return gonder({});
      case 'Target.closeTarget':
        hedefler.delete(params.targetId);
        return gonder({ success: true });
      case 'Page.navigate': {
        const tid = (m.sessionId || '').split('-').slice(2).join('-');
        const h = hedefler.get(tid);
        if (h) h.url = params.url;
        return gonder({ frameId: 'f1' });
      }
      case 'Page.getLayoutMetrics':
        return gonder({ cssContentSize: { x: 0, y: 0, width: 1280, height: 2400 } });
      case 'Page.captureScreenshot':
        sonEkran = params;
        return gonder({ data: Buffer.from('sahte-png-verisi').toString('base64') });
      case 'Input.dispatchMouseEvent':
      case 'Input.insertText':
      case 'Input.dispatchKeyEvent':
        return gonder({});
      case 'Runtime.evaluate': {
        const tid = (m.sessionId || '').split('-').slice(2).join('-');
        const h = hedefler.get(tid) || {};
        const expr = String(params.expression || '');
        if (expr.startsWith('Boolean(document.querySelector(')) {
          return gonder({ result: { type: 'boolean', value: !expr.includes('#yok') } });
        }
        if (expr.includes('innerText')) {
          return gonder({ result: { type: 'string', value: h.metin ?? 'Sayfa metni' } });
        }
        if (expr.includes('getBoundingClientRect') && expr.includes('password')) {
          if (expr.includes('#yok')) return gonder({ result: { type: 'object', value: { yok: true } } });
          if (h.parolaMi || expr.includes('#sifre')) return gonder({ result: { type: 'object', value: { parola: true } } });
          return gonder({ result: { type: 'object', value: { x: 40, y: 60 } } });
        }
        if (expr.includes('getBoundingClientRect')) {
          if (expr.includes('#yok')) return gonder({ result: { type: 'object', value: null } });
          return gonder({ result: { type: 'object', value: { x: 120, y: 240 } } });
        }
        return gonder({ result: { type: 'number', value: 42 } });
      }
      default:
        return gonder({});
    }
  }

  return {
    hedefler,
    komutlar,
    portYaz,
    wsOlustur,
    baglantiSayisi: () => baglantiSayisi,
    kapat() {
      acikMi = false;
      aktifWs?.close();
    },
    yenidenAc(portDosyasi) {
      tarayiciNo++;
      acikMi = true;
      portYaz(portDosyasi);
    },
  };
}

test('MCP protokolü: initialize bridg3-chrome döner ve araç açıklamalarında güvenlik uyarısı vardır', async () => {
  const yanitlar = [];
  await mcpChrome.isle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, m => yanitlar.push(m));
  await mcpChrome.isle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, m => yanitlar.push(m));
  assert.equal(yanitlar[0].result.serverInfo.name, 'bridg3-chrome');
  const araclar = yanitlar[1].result.tools;
  assert.ok(araclar.length >= 10);
  for (const a of araclar) {
    assert.match(a.description, /geri alınamaz işlerden önce kullanıcıya sor; captcha çıkınca dur/);
  }
});

test('servis kapalıysa MCP aracı Türkçe hata verir', async t => {
  const dizin = geciciDizin(t);
  const istemci = new mcpChrome.ChromeIstemci({ kopruDizini: dizin, model: 'Claude-1' });
  await assert.rejects(
    () => mcpChrome.calistir('chrome_sekmeler', {}, istemci),
    /Bridg3 servisi çalışmıyor\./
  );
});

test('Chrome kapalıysa ya da DevToolsActivePort yoksa anlaşılır Türkçe hata verir', async t => {
  const dizin = geciciDizin(t);
  const s = chromeAraci.baslat({
    kopruDizini: dizin,
    portDosyasi: path.join(dizin, 'olmayan-port'),
    yenidenBaglanMs: 60000,
    insanBekle: () => Promise.resolve(),
  });
  t.after(() => s.durdur());
  await s.hazir;

  const istemci = new mcpChrome.ChromeIstemci({ kopruDizini: dizin, model: 'Claude-1' });
  t.after(() => istemci.kapat());
  await assert.rejects(
    () => mcpChrome.calistir('chrome_sekmeler', {}, istemci),
    /Chrome açık değil ya da chrome:\/\/inspect'te uzaktan hata ayıklama kapalı\./
  );
});

test('anahtarsız ya da yanlış anahtarlı soket isteği reddedilir ve günlüğe yazılır', async t => {
  const dizin = geciciDizin(t);
  const portDosyasi = path.join(dizin, 'DevToolsActivePort');
  const cdp = sahteCdpOlustur();
  cdp.portYaz(portDosyasi);
  const gunlukler = [];
  const s = chromeAraci.baslat({
    kopruDizini: dizin,
    portDosyasi,
    wsOlustur: cdp.wsOlustur,
    gunluk: (...p) => gunlukler.push(p.join(' ')),
    insanBekle: () => Promise.resolve(),
  });
  t.after(() => s.durdur());
  await s.hazir;

  for (const yanlisAnahtar of ['', 'yanlis-anahtar-12345']) {
    const istemci = new mcpChrome.ChromeIstemci({ kopruDizini: dizin, anahtar: yanlisAnahtar, model: 'Sahte' });
    await assert.rejects(() => istemci.cagir('chrome_sekmeler', {}), /Yetkisiz erişim/);
    await istemci.kapat();
  }
  assert.ok(gunlukler.some(g => g.includes('yetkisiz istek reddedildi')));
  const kayitlar = fs.readFileSync(s.gunlukDosyasi, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(kayitlar.filter(k => k.hata === 'yetkisiz').length, 2);
});

test('tek CDP bağlantısı çok MCP istemcisine paylaştırılır, mevcut sekmeler listelenir, kilit ve düşen bağlantı çalışır', async t => {
  const dizin = geciciDizin(t);
  const portDosyasi = path.join(dizin, 'DevToolsActivePort');
  const cdp = sahteCdpOlustur([
    { targetId: 'kullanici-1', url: 'https://ornek.com/ana', title: 'Örnek Ana Sayfa', metin: 'Merhaba Dünya' },
  ]);
  cdp.portYaz(portDosyasi);
  let simdiMs = 1_700_000_000_000;
  const s = chromeAraci.baslat({
    kopruDizini: dizin,
    portDosyasi,
    wsOlustur: cdp.wsOlustur,
    simdi: () => simdiMs,
    insanBekle: () => Promise.resolve(),
  });
  t.after(() => s.durdur());
  await s.hazir;

  const c1 = new mcpChrome.ChromeIstemci({ kopruDizini: dizin, model: 'Claude-1' });
  const c2 = new mcpChrome.ChromeIstemci({ kopruDizini: dizin, model: 'Codex' });
  const c3 = new mcpChrome.ChromeIstemci({ kopruDizini: dizin, model: 'Gemini' });
  t.after(async () => { await c1.kapat(); await c2.kapat(); await c3.kapat(); });

  // C1 yeni sekme açar, C2 ve C3 sekmeleri listeler.
  const acilan = await mcpChrome.calistir('chrome_ac', { url: 'https://ornek.com/yeni' }, c1);
  assert.ok(acilan.sekme);

  const l1 = await mcpChrome.calistir('chrome_sekmeler', {}, c1);
  const l2 = await mcpChrome.calistir('chrome_sekmeler', {}, c2);
  await mcpChrome.calistir('chrome_sekmeler', {}, c3);

  // Tek CDP WebSocket bağlantısı üç istemciye paylaştırıldı (bağlantı sayısı 1 kalmalı).
  assert.equal(s.wsBaglantiSayisi(), 1);
  assert.equal(cdp.baglantiSayisi(), 1);

  // "benim" işareti yalnız açan istemcide true, diğerinde false.
  assert.equal(l1.sekmeler.find(x => x.kimlik === acilan.sekme).benim, true);
  assert.equal(l1.sekmeler.find(x => x.kimlik === 'kullanici-1').benim, false);
  assert.equal(l2.sekmeler.find(x => x.kimlik === acilan.sekme).benim, false);

  // C1 kullanıcının mevcut sekmesinde işlem yapınca 2 dakikalık kilit alır.
  await mcpChrome.calistir('chrome_one_getir', { sekme: 'kullanici-1' }, c1);
  const metinSonuc = await mcpChrome.calistir('chrome_metin', { sekme: 'kullanici-1' }, c1);
  assert.equal(metinSonuc.metin, 'Merhaba Dünya');

  // C2 aynı sekmeyi kullanmaya çalışınca kilit hatası alır.
  await assert.rejects(
    () => mcpChrome.calistir('chrome_metin', { sekme: 'kullanici-1' }, c2),
    /Bu sekmeyi şu an Claude-1 kullanıyor/
  );

  // C1 bağlantısı düşünce: C1'in kilidi kalkar ve C1'in kendi açtığı sekme kapatılır; kullanıcının sekmesi açık kalır.
  await c1.kapat();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(cdp.hedefler.has(acilan.sekme), false, 'düşen istemcinin açtığı sekme kapatılmalı');
  assert.equal(cdp.hedefler.has('kullanici-1'), true, 'kullanıcının sekmesi açık kalmalı');

  // Artık C2 kullanıcının sekmesini kullanabilir.
  const c2Metin = await mcpChrome.calistir('chrome_metin', { sekme: 'kullanici-1' }, c2);
  assert.equal(c2Metin.metin, 'Merhaba Dünya');

  // 2 dakika geçince C2'nin kilidi düşer, C3 kullanabilir.
  simdiMs += chromeAraci.KILIT_SURESI_MS + 1000;
  const c3Js = await mcpChrome.calistir('chrome_js', { sekme: 'kullanici-1', ifade: '21 * 2' }, c3);
  assert.equal(c3Js.deger, 42);
});

test('güvenlik, metin kesme, ekran görüntüsü ve Chrome kopunca yeniden bağlanma', async t => {
  const dizin = geciciDizin(t);
  const portDosyasi = path.join(dizin, 'DevToolsActivePort');
  const uzunMetin = 'A'.repeat(25000);
  const cdp = sahteCdpOlustur([
    { targetId: 'kullanici-sekme', url: 'https://ornek.com/form', title: 'Form', metin: uzunMetin },
    { targetId: 'ayar-sekme', url: 'chrome://settings', title: 'Ayarlar' },
  ]);
  cdp.portYaz(portDosyasi);
  const s = chromeAraci.baslat({
    kopruDizini: dizin,
    portDosyasi,
    wsOlustur: cdp.wsOlustur,
    yenidenBaglanMs: 40,
    insanBekle: () => Promise.resolve(),
  });
  t.after(() => s.durdur());
  await s.hazir;

  const istemci = new mcpChrome.ChromeIstemci({ kopruDizini: dizin, model: 'Claude-2' });
  t.after(() => istemci.kapat());

  // 1. Yasak adresler (chrome://, file://, devtools://) reddedilir.
  for (const yasak of ['chrome://inspect', 'file:///etc/passwd', 'devtools://devtools/bundled/inspector.html']) {
    await assert.rejects(() => mcpChrome.calistir('chrome_ac', { url: yasak }, istemci), /Güvenlik nedeniyle/);
    await assert.rejects(() => mcpChrome.calistir('chrome_git', { sekme: 'kullanici-sekme', url: yasak }, istemci), /Güvenlik nedeniyle/);
  }
  await assert.rejects(() => mcpChrome.calistir('chrome_metin', { sekme: 'ayar-sekme' }, istemci), /Güvenlik nedeniyle/);

  // 2. Parola alanına yazma reddedilir; normal alana yazılır ve metin günlüğe yazılmaz.
  await assert.rejects(
    () => mcpChrome.calistir('chrome_yaz', { sekme: 'kullanici-sekme', secici: 'input[type=password]', metin: 'gizli123' }, istemci),
    /Parola \(type=password\) alanına yazma güvenlik nedeniyle reddedildi/
  );
  await assert.rejects(
    () => mcpChrome.calistir('chrome_yaz', { sekme: 'kullanici-sekme', secici: '#sifre', metin: 'gizli123' }, istemci),
    /Parola \(type=password\) alanına yazma güvenlik nedeniyle reddedildi/
  );
  await mcpChrome.calistir('chrome_yaz', { sekme: 'kullanici-sekme', secici: '#arama', metin: 'cok-ozel-arama-metni', enter: true }, istemci);
  const gunlukMetni = fs.readFileSync(s.gunlukDosyasi, 'utf8');
  assert.doesNotMatch(gunlukMetni, /cok-ozel-arama-metni|gizli123/, 'yazılan metin günlüğe yazılmamalı');

  // 3. Metin 20.000 karakterde kesilir ve kesildiği belirtilir.
  const m = await mcpChrome.calistir('chrome_metin', { sekme: 'kullanici-sekme' }, istemci);
  assert.equal(m.kesildi, true);
  assert.equal(m.uzunluk, 25000);
  assert.ok(m.metin.startsWith('A'.repeat(20000)));
  assert.match(m.metin, /20\.000 karakterde kesildi/);

  // 4. Ekran görüntüsü varsayılan olarak yalnız dosya yolunu döner; goster:true ile veri de döner.
  const e1 = await mcpChrome.calistir('chrome_ekran', { sekme: 'kullanici-sekme' }, istemci);
  assert.ok(fs.existsSync(e1.yol));
  assert.equal(e1.data, undefined);
  const e2 = await mcpChrome.calistir('chrome_ekran', { sekme: 'kullanici-sekme', goster: true }, istemci);
  assert.ok(e2.data);
  assert.equal(sonEkran.captureBeyondViewport, undefined);
  // tam:true → kaydırınca görülen kısım dahil tüm sayfa
  const e3 = await mcpChrome.calistir('chrome_ekran', { sekme: 'kullanici-sekme', tam: true }, istemci);
  assert.ok(fs.existsSync(e3.yol));
  assert.equal(sonEkran.captureBeyondViewport, true);
  assert.deepEqual(sonEkran.clip, { x: 0, y: 0, width: 1280, height: 2400, scale: 1 });
  assert.equal(e3.kesildi, undefined);

  // 5. Kullanıcının sekmesi eminim:true olmadan kapatılamaz; eminim:true ile kapatılır.
  await assert.rejects(
    () => mcpChrome.calistir('chrome_kapat', { sekme: 'kullanici-sekme' }, istemci),
    /eminim:true verilmelidir/
  );
  await mcpChrome.calistir('chrome_kapat', { sekme: 'kullanici-sekme', eminim: true }, istemci);
  assert.equal(cdp.hedefler.has('kullanici-sekme'), false);

  // 6. Chrome kapanıp yeni DevToolsActivePort kimliğiyle açılınca servis yeniden bağlanır.
  cdp.kapat();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(s.bagliMi(), false);
  cdp.yenidenAc(portDosyasi);
  await new Promise(r => setTimeout(r, 100));
  assert.equal(s.bagliMi(), true);
  const yeniSekme = await mcpChrome.calistir('chrome_ac', { url: 'https://ornek.com/sonra' }, istemci);
  assert.ok(yeniSekme.sekme);
});
