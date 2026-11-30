'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const chromeAraci = require('./chrome-araci');

function geciciDizin(t) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-araci-test-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

function sahteWs() {
  const ws = {
    readyState: 0,
    send(veri) {
      const m = JSON.parse(veri);
      let result = {};
      if (m.method === 'Target.getTargets') {
        result = { targetInfos: [{ targetId: 's1', type: 'page', url: 'https://example.com', title: 'Test' }] };
      } else if (m.method === 'Target.attachToTarget') {
        result = { sessionId: 'oturum-1' };
      } else if (m.method === 'Page.captureScreenshot') {
        result = { data: Buffer.from('sahte-png').toString('base64') };
      }
      setImmediate(() => ws.onmessage?.({ data: JSON.stringify({ id: m.id, result }) }));
    },
    close() { this.readyState = 3; this.onclose?.(); },
  };
  setImmediate(() => { ws.readyState = 1; ws.onopen?.(); });
  return ws;
}

function istekGonder(soketYolu, istek) {
  return new Promise((coz, reddet) => {
    const s = net.createConnection(soketYolu, () => s.write(JSON.stringify(istek) + '\n'));
    let veri = '';
    s.on('data', p => {
      veri += p;
      const i = veri.indexOf('\n');
      if (i >= 0) { s.destroy(); coz(JSON.parse(veri.slice(0, i))); }
    });
    s.on('error', reddet);
  });
}

test('chrome-araci: gunluk.jsonl sınırı aşınca .1 dosyasına döndürülür', async t => {
  const d = geciciDizin(t);
  const portDosyasi = path.join(d, 'DevToolsActivePort');
  fs.writeFileSync(portDosyasi, '9222\n/devtools/browser/1\n');
  const s = chromeAraci.baslat({ kopruDizini: d, portDosyasi, wsOlustur: sahteWs, gunlukSiniri: 120 });
  t.after(() => s.durdur());
  await s.hazir;
  const anahtar = fs.readFileSync(s.anahtarYolu, 'utf8').trim();
  await istekGonder(s.soketYolu, { id: 1, anahtar, model: 'test', arac: 'chrome_sekmeler', arg: {} });
  await istekGonder(s.soketYolu, { id: 2, anahtar, model: 'test', arac: 'chrome_sekmeler', arg: {} });
  await istekGonder(s.soketYolu, { id: 3, anahtar, model: 'test', arac: 'chrome_sekmeler', arg: {} });
  assert.equal(fs.existsSync(s.gunlukDosyasi + '.1'), true);
});

test('chrome-araci: chrome_ekran gizli dosya yollarını reddeder', async t => {
  const d = geciciDizin(t);
  const portDosyasi = path.join(d, 'DevToolsActivePort');
  fs.writeFileSync(portDosyasi, '9222\n/devtools/browser/1\n');
  const s = chromeAraci.baslat({ kopruDizini: d, portDosyasi, wsOlustur: sahteWs });
  t.after(() => s.durdur());
  await s.hazir;
  const anahtar = fs.readFileSync(s.anahtarYolu, 'utf8').trim();
  const y1 = await istekGonder(s.soketYolu, {
    id: 1, anahtar, model: 'test', arac: 'chrome_ekran',
    arg: { sekme: 's1', dosya: path.join(d, 'ayar.json') },
  });
  assert.match(y1.hata || '', /Gizli dosya/);
  assert.equal(fs.existsSync(path.join(d, 'ayar.json')), false);
});

test('chrome-araci: soket tampon sınırı aşılırsa bağlantıyı kapatır', async t => {
  const d = geciciDizin(t);
  const portDosyasi = path.join(d, 'DevToolsActivePort');
  fs.writeFileSync(portDosyasi, '9222\n/devtools/browser/1\n');
  const s = chromeAraci.baslat({ kopruDizini: d, portDosyasi, wsOlustur: sahteWs, azamiTampon: 256 });
  t.after(() => s.durdur());
  await s.hazir;
  await new Promise((coz, reddet) => {
    const istemci = net.createConnection(s.soketYolu, () => istemci.write('x'.repeat(400)));
    istemci.on('close', () => coz());
    istemci.on('error', () => coz());
    setTimeout(() => reddet(new Error('Soket kapatılmadı')), 2000).unref?.();
  });
});
