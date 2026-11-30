// Bağlantı algılama denemeleri: node --test yerel/baglanti-izle.test.js
// Gerçek netstat/last ve günlük dosyaları okunmaz: sahte kaynaklar ve geçici dizin.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const izle = require('./baglanti-izle');

const PC1 = '100.64.50.20';
const NETSTAT = `Active Internet connections (including servers)
Proto Recv-Q Send-Q  Local Address          Foreign Address        (state)
tcp4       0      0  100.64.50.10.22       ${PC1}.63719      ESTABLISHED
tcp4       0      0  127.0.0.1.22           127.0.0.1.50000        ESTABLISHED
tcp4       0      0  100.64.50.10.443      ${PC1}.50001      ESTABLISHED
tcp4       0      0  *.22                   *.*                    LISTEN
`;

function ortam() {
  const dizin = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-izle-'));
  const rd = path.join(dizin, 'rustdesk.log');
  fs.writeFileSync(rd, '[2026-10-18 01:00:00.1 +03:00] DEBUG [src/server/connection.rs:1498] #1 Connection opened from 100.64.50.20:1000.\n');
  const k = { netstat: '', last: '' };
  const kaynaklar = {
    netstat: async () => k.netstat, last: async () => k.last,
    rustdeskDosyalari: () => [rd], kendi: () => new Set(['100.64.50.10']),
  };
  return { dizin, rd, k, tur: simdi => izle.tur(dizin, { kaynaklar, simdi }) };
}

test('ayrıştırıcılar: netstat yalnız yerel 22 ESTABLISHED; last ve RustDesk satırları', () => {
  assert.deepEqual(izle.netstatAyristir(NETSTAT), [{ ip: PC1, port: 63719 }, { ip: '127.0.0.1', port: 50000 }]);
  const simdi = new Date(2026, 9, 18, 15, 0).getTime();
  const l = izle.lastAyristir(`yerel       ttys028  ${PC1}      Sun Oct 18 04:53 - 04:53  (00:00)\ncan       console                   Sat Oct 17 09:00   still logged in\n`, simdi);
  assert.deepEqual(l, [{ kullanici: 'yerel', tty: 'ttys028', ip: PC1, zaman: new Date(2026, 9, 18, 4, 53).getTime() }]);
  assert.equal(izle.lastAyristir(`yerel ttys1 ${PC1} Thu Dec 31 23:00 - 23:10 (00:10)`, simdi)[0].zaman, new Date(2025, 11, 31, 23, 0).getTime(), 'gelecekteki tarih geçen yıl');
  const r = izle.rustdeskAyristir('[2026-10-18 01:09:14.187518 +03:00] DEBUG [src/server/connection.rs:1498] #1150 Connection opened from 100.64.50.20:63719.');
  assert.deepEqual(r, { no: '1150', ip: PC1, port: 63719, zaman: Date.parse('2026-10-18T01:09:14+03:00') });
  assert.equal(izle.rustdeskAyristir('[2026-10-18 01:09:14 +03:00] INFO Connection closed'), null);
});

test('ilk tur geçmişi bildirmez; her bağlantı bir kez bildirilir, açık kaldıkça ve last kaydıyla tekrar etmez', async () => {
  const t = ortam();
  let simdi = Date.now();
  t.k.netstat = NETSTAT;
  assert.deepEqual(await t.tur(simdi), [], 'ilk tur: mevcut durum kaydedilir');
  // Yeni RustDesk bağlantısı, aynı SSH oturumu hâlâ açık.
  const saat = new Date(simdi - 5000);
  const iki = n => String(n).padStart(2, '0');
  const yerel = `${saat.getFullYear()}-${iki(saat.getMonth() + 1)}-${iki(saat.getDate())} ${iki(saat.getHours())}:${iki(saat.getMinutes())}:${iki(saat.getSeconds())}`;
  const ofs = -saat.getTimezoneOffset(), ofsMetin = `${ofs >= 0 ? '+' : '-'}${iki(Math.floor(Math.abs(ofs) / 60))}:${iki(Math.abs(ofs) % 60)}`;
  fs.appendFileSync(t.rd, `[${yerel}.5 ${ofsMetin}] DEBUG [x] #2 Connection opened from 100.64.50.20:2000.\n[${yerel}.6 ${ofsMetin}] DEBUG [x] #3 Connection opened from 127.0.0.1:2001.\n`);
  simdi += 30000;
  const b = await t.tur(simdi);
  assert.deepEqual(b.map(x => [x.hizmet, x.ip || x.kim]).sort(), [['rustdesk', PC1]]);
  // Hiçbir şey değişmedi: tekrar yok.
  for (let i = 0; i < 3; i++) { simdi += 30000; assert.deepEqual(await t.tur(simdi), []); }
  // SSH kapandı; last'ta aynı oturum görünür (eski zamanlı): yeni sayılmaz.
  t.k.netstat = '';
  const l = new Date(simdi - 120000);
  t.k.last = `yerel ttys028 ${PC1} Sun ${l.toLocaleString('en-US', { month: 'short' })} ${l.getDate()} ${iki(l.getHours())}:${iki(l.getMinutes())} - ${iki(l.getHours())}:${iki(l.getMinutes())} (00:00)\n`;
  simdi += 30000;
  assert.deepEqual(await t.tur(simdi), []);
  // Uzun aradan sonra aynı adresten yeni SSH: bir kez bildirilir.
  simdi += izle.BIRLESTIR_MS + 60000;
  t.k.netstat = NETSTAT;
  const s = await t.tur(simdi);
  assert.deepEqual(s.map(x => [x.hizmet, x.ip]), [['ssh', PC1]]);
  simdi += 30000;
  assert.deepEqual(await t.tur(simdi), []);
  // Durum dosyası korunur: yeni süreç (servis yeniden başladı) aynı bağlantıyı yeniden bildirmez.
  assert.ok(fs.existsSync(path.join(t.dizin, 'baglantilar.json')));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(t.dizin, 'baglantilar.json')).mode & 0o777, 0o600);
});

test('aynı turda netstat ve last aynı yeni oturumu gösterirse tek bildirim; Mac\'in kendi adresi sayılmaz', async () => {
  const t = ortam();
  let simdi = Date.now();
  await t.tur(simdi);
  simdi += izle.BIRLESTIR_MS + 1000;
  const n = new Date(simdi);
  const iki = x => String(x).padStart(2, '0');
  t.k.netstat = `${NETSTAT}tcp4 0 0 100.64.50.10.22 100.64.50.10.50100 ESTABLISHED\n`;
  t.k.last = `yerel ttys030 ${PC1} Sun ${n.toLocaleString('en-US', { month: 'short' })} ${n.getDate()} ${iki(n.getHours())}:${iki(n.getMinutes())}   still logged in\n`;
  const b = await t.tur(simdi);
  assert.equal(b.length, 1);
  assert.equal(b[0].hizmet, 'ssh');
});

test('yeniSatirlar: yarım satır sonraki tura kalır; döndürülen (küçülen) dosya baştan okunur', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kopru-izle-'));
  const f = path.join(d, 'a.log'), konum = {};
  fs.writeFileSync(f, 'eski\n');
  assert.deepEqual(izle.yeniSatirlar(f, konum, true), []);
  fs.appendFileSync(f, 'bir\niki');
  assert.deepEqual(izle.yeniSatirlar(f, konum, false), ['bir']);
  fs.appendFileSync(f, '\n');
  assert.deepEqual(izle.yeniSatirlar(f, konum, false), ['iki']);
  fs.writeFileSync(f, 'yeni\n');
  assert.deepEqual(izle.yeniSatirlar(f, konum, false), ['yeni']);
  assert.deepEqual(izle.yeniSatirlar(path.join(d, 'yok.log'), konum, false), []);
});
