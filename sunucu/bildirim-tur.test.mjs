// Bildirim yalnız kullanıcının turundan (kullanıcı kuralı KESİN, 26 Eki): alt ajan bitişiyle kendiliğinden açılan ana oturum
// turu, işçi/havuz/görev oturumunun bitişi telefona/saate gitmez; kullanıcının açtığı turun bitişi, izin isteği ve hata gider.
// node --test sunucu/bildirim-tur.test.mjs — D1 yerine bellekte Node SQLite (mac-sunucu/d1.mjs), ağ yok.
// "Push denendi" = olay işleyicisinin ctx.waitUntil(kullaniciyaBildir(...)) çağrısı.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const SHIM = new URL('../mac-sunucu/cf-shim.mjs', import.meta.url).href;
registerHooks({ resolve: (s, b, sonraki) => (s === 'cloudflare:workers' ? { url: SHIM, shortCircuit: true } : sonraki(s, b)) });
const { D1 } = await import('../mac-sunucu/d1.mjs');
const { makineYonlendir } = await import('./src/makine.js');
const { kullaniciTuruMu, kullaniciIstemiMi } = await import('./src/bildirim-kural.js');

const ID = '11111111-2222-3333-4444-555555555555';
function ortam() {
  const DB = new D1(':memory:');
  DB.db.exec(fs.readFileSync(new URL('./sema.sql', import.meta.url), 'utf8'));
  const env = { DB };
  let push = 0;
  const ctx = { waitUntil(p) { push++; Promise.resolve(p).catch(() => {}); } };
  const cagir = async (yol, govde) => {
    const r = await makineYonlendir({ method: govde ? 'POST' : 'GET' }, env, ctx, new URL(`https://x${yol}${yol.includes('?') ? '&' : '?'}cihaz=Mac`), async () => govde);
    return { kod: r.status, veri: await r.json() };
  };
  const olay = (olay, ek = {}, oturum = ID) => cagir('/olay', { cihaz: 'Mac', oturum, olay, cwd: '/Users/kullanici', ...ek });
  // Olay gönderir, push denenip denenmediğini döner.
  const pushVarMi = async (...a) => { const once = push; await olay(...a); return push > once; };
  return { DB, cagir, olay, pushVarMi, sayac: () => push };
}

test('kural: kullanıcı istemi / sistem iletisi ayrımı', () => {
  assert.equal(kullaniciIstemiMi('şunu düzelt'), true);
  for (const m of ['<task-notification><summary>Agent "x" finished</summary></task-notification>',
    'Another Claude session sent a message: <agent-message from="a1">', '[Cross-session idle notice] "uds:/tmp/x"',
    'Stop hook feedback: [Cihaz Köprüsü] Gönderdiğin görevin raporu geldi.', '[Cihaz Köprüsü] "Mac" cihazından görev #12\nBaşlık: x',
    'DEVİR: önceki oturumdan devam', 'ÇALIŞMA KLASÖRÜ (HAZIR): ~/x (dal y). Tüm işi burada yap', '', null]) {
    assert.equal(kullaniciIstemiMi(m), false, String(m));
  }
  assert.equal(kullaniciTuruMu([]), false);
  assert.equal(kullaniciTuruMu([{ tur: 'telefon', metin: 'devam' }]), true);
  assert.equal(kullaniciTuruMu([{ tur: 'istem', metin: '<task-notification>' }, { tur: 'istem', metin: 'bak' }]), true);
});

test('kullanıcının açtığı turun bitişi bildirim üretir', async () => {
  const t = ortam();
  await t.olay('istem', { metin: 'raporu hazırla', kaynak: 'sdk-cli' });
  await t.olay('arac', { metin: 'Bash: ls' });
  assert.equal(await t.pushVarMi('bitti', { metin: 'Rapor hazır.' }), true);
});

test('alt ajan bitince kendiliğinden açılan ana oturum turu (Stop) bildirim üretmez', async () => {
  const t = ortam();
  await t.olay('istem', { metin: 'arka planda ajan başlat' });
  assert.equal(await t.pushVarMi('bitti', { metin: 'Ajan başlatıldı.' }), true);
  // <task-notification> kancada 'istem' olarak gönderilmez: tur istemsiz açılır, araç adımı ve ara mesajı gelir.
  await t.olay('arac', { metin: 'Read: x' });
  assert.equal(await t.pushVarMi('yazi', { metin: 'Alt ajan bitti, sonuç şu.' }), false, 'ara mesaj gitmez');
  assert.equal(await t.pushVarMi('bitti', { metin: 'Alt ajan bitti, sonuç şu.' }), false, 'tur sonu gitmez');
  // Kancanın süzmediği çapraz oturum haberi istem olarak gelse de kullanıcının turu sayılmaz.
  await t.olay('istem', { metin: '[Cross-session idle notice] "uds:/tmp/cc-socks/1.sock"' });
  assert.equal(await t.pushVarMi('bitti', { metin: 'Tamam.', bekleyecek: true }), false, 'yanıt bekleme de gitmez');
  // Rapor kancasının geri bildirimiyle süren tur da.
  assert.equal(await t.pushVarMi('bitti', { metin: 'Rapor işlendi.' }), false);
  // Kullanıcı yeniden yazınca bildirim döner.
  await t.olay('istem', { metin: 'şimdi bak' });
  assert.equal(await t.pushVarMi('bitti', { metin: 'Baktım.' }), true);
});

test('alt ajanın bildirim (Notification) olayı ve araç adımları bildirim üretmez', async () => {
  const t = ortam();
  await t.olay('istem', { metin: 'başla' });
  // Kanca Notification'ı 'onay'/'bosta'ya çevirir; ikisi de push üretmez (izin push'u POST /izin'den gelir).
  assert.equal(await t.pushVarMi('onay', { metin: 'Claude needs your permission' }), false);
  assert.equal(await t.pushVarMi('bosta'), false);
  assert.equal(await t.pushVarMi('arac', { metin: 'Agent: alt iş' }), false);
});

test('telefondan gelen mesajla açılan tur bildirim üretir', async () => {
  const t = ortam();
  await t.olay('istem', { metin: 'başla' });
  await t.olay('bitti', { metin: 'Bitti.' });
  await t.cagir('/mesaj/teslim', { oturum: ID, metin: 'devam et' });
  assert.equal(await t.pushVarMi('bitti', { metin: 'Devam ettim.' }), true);
});

test('işçi oturumunun (görev, havuz, işçi istemi) bitişi bildirim üretmez', async () => {
  const t = ortam();
  // Köprü görevi istemiyle açılan işçi oturumu.
  const ISCI = '22222222-2222-3333-4444-555555555555';
  await t.olay('istem', { metin: '[Cihaz Köprüsü] "Mac" cihazından görev #7\nBaşlık: düzelt', kaynak: 'sdk-cli' }, ISCI);
  assert.equal(await t.pushVarMi('bitti', { metin: 'Görev bitti.' }, ISCI), false);
  // Havuz işçisi (ÇALIŞMA KLASÖRÜ istemi).
  const HAVUZ = '33333333-2222-3333-4444-555555555555';
  await t.olay('istem', { metin: 'Bridg3 / Cihaz Köprüsü görevi. Kimse ekranı izlemiyor.\nÇALIŞMA KLASÖRÜ (HAZIR): ~/x' }, HAVUZ);
  assert.equal(await t.pushVarMi('bitti', { metin: 'Commit edildi.' }, HAVUZ), false);
  // Görev nabzının bağladığı oturum (sunucu kaynağı 'havuz'): sonradan kullanıcı istemi görünse de işçidir.
  const BAGLI = '44444444-2222-3333-4444-555555555555';
  await t.olay('basladi', {}, BAGLI);
  t.DB.db.prepare("UPDATE oturumlar SET kaynak = 'havuz' WHERE id = ?").run(BAGLI);
  await t.olay('istem', { metin: 'işi yap' }, BAGLI);
  assert.equal(await t.pushVarMi('bitti', { metin: 'Yaptım.' }, BAGLI), false);
});

test('izin isteği her durumda bildirim üretir (alt ajanın izni ana oturum adına tek bildirim)', async () => {
  const t = ortam();
  // Ana oturum alt ajan bitişiyle kendi kendine çalışıyor (kullanıcı turu yok) — izin yine gider.
  await t.olay('basladi');
  const once = t.sayac();
  const r = await t.cagir('/izin', { cihaz: 'Mac', oturum: ID, cwd: '/Users/kullanici', arac: 'Bash', ozet: 'rm -rf build' });
  assert.equal(r.kod, 200);
  assert.equal(t.sayac() - once, 1);
});

test('hata (StopFailure) kullanıcının turu olmasa da bildirim üretir', async () => {
  const t = ortam();
  await t.olay('basladi');
  assert.equal(await t.pushVarMi('hata', { metin: 'API Error: rate limit' }), true);
});
