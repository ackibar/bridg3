const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const {
  TELEFON_ETIKETI,
  telefonMesajiCoz,
  telefonOlayiCoz,
  telefonOlaylariSuz
} = require('../arayuz/bilesen/telefon-mesaj.js');
const { cevir, Oturum } = require('../ana/motor');
const { gecmis } = require('../ana/oturumlar');

test('telefon mesajı: Stop hook feedback ve blocking error komut satırını ve teknik başlığı temizler', () => {
  const feedbackMetni = 'Stop hook feedback:\n[Kullanıcıdan telefonla gelen mesaj]\n\nSelam, testleri çalıştırır mısın?';
  const r1 = telefonMesajiCoz(feedbackMetni);
  assert.equal(r1.telefon, true);
  assert.equal(r1.bos, false);
  assert.equal(r1.etiket, TELEFON_ETIKETI);
  assert.equal(r1.metin, 'Selam, testleri çalıştırır mısın?');
  assert.ok(!r1.metin.includes('Stop hook'));
  assert.ok(!r1.metin.includes('Kullanıcıdan telefonla gelen mesaj'));

  const blockingMetni = 'Stop hook blocking error from command: "KOPRU_DIZIN="/Users/kullanici/.cihaz-koprusu" "/usr/local/bin/node" "/Users/kullanici/cihaz-koprusu/yerel/kanca.js"": [Kullanıcıdan telefonla gelen mesaj]\n\nSelam, testleri çalıştırır mısın?';
  const r2 = telefonMesajiCoz(blockingMetni);
  assert.equal(r2.telefon, true);
  assert.equal(r2.bos, false);
  assert.equal(r2.etiket, 'Telefondan');
  assert.equal(r2.metin, 'Selam, testleri çalıştırır mısın?');
  assert.ok(!r2.metin.includes('KOPRU_DIZIN'));
  assert.ok(!r2.metin.includes('kanca.js'));

  const sistemSarili = `<system-reminder>\n${blockingMetni}\n</system-reminder>`;
  const r3 = telefonMesajiCoz(sistemSarili);
  assert.equal(r3.telefon, true);
  assert.equal(r3.metin, 'Selam, testleri çalıştırır mısın?');
});

test('iki kopya: hem feedback hem blocking error kopyası geldiğinde tek mesaj döner', () => {
  const feedback = 'Stop hook feedback:\n[Kullanıcıdan telefonla gelen mesaj]\n\nBunu düzelt';
  const blocking = 'Stop hook blocking error from command: "KOPRU_DIZIN=~/.cihaz-koprusu node /yol/yerel/kanca.js": [Kullanıcıdan telefonla gelen mesaj]\n\nBunu düzelt';

  // Aynı metin bloğunda iki kopya birleşmişse
  const birlesik = telefonMesajiCoz(`${feedback}\n${blocking}`);
  assert.equal(birlesik.telefon, true);
  assert.equal(birlesik.metin, 'Bunu düzelt');

  // Ayrı olaylar olarak arka arkaya geldiğinde telefonOlaylariSuz tekilleştirir
  const suzulmus = telefonOlaylariSuz([
    { tur: 'ben', metin: feedback },
    { tur: 'ben', metin: blocking }
  ]);
  assert.equal(suzulmus.length, 1);
  assert.deepEqual(suzulmus[0], {
    tur: 'ben',
    metin: 'Bunu düzelt',
    telefon: true,
    etiket: 'Telefondan'
  });

  // motor.cevir tek satırda iki içerik bloğu varsa tekilleştirir
  const tekSatirdaIkiBlok = cevir({
    type: 'user',
    isMeta: true,
    uuid: 'u-tel-1',
    message: {
      content: [
        { type: 'text', text: feedback },
        { type: 'text', text: blocking }
      ]
    }
  });
  assert.equal(tekSatirdaIkiBlok.length, 1);
  assert.equal(tekSatirdaIkiBlok[0].telefon, true);
  assert.equal(tekSatirdaIkiBlok[0].metin, 'Bunu düzelt');

  // Canlı Oturum akışında peş peşe user + attachment satırları geldiğinde tek olay yayılır
  const sahteSurec = new EventEmitter();
  sahteSurec.stdout = new EventEmitter();
  sahteSurec.stderr = new EventEmitter();
  sahteSurec.stdin = { write() {}, on() {} };
  const oturum = new Oturum({ spawnFn: () => sahteSurec });
  oturum.baslat();
  const gelenler = [];
  oturum.on('olay', e => gelenler.push(e));

  sahteSurec.stdout.emit('data', JSON.stringify({
    type: 'user',
    isMeta: true,
    message: { content: [{ type: 'text', text: feedback }] }
  }) + '\n');
  sahteSurec.stdout.emit('data', JSON.stringify({
    type: 'attachment',
    attachment: {
      type: 'hook_blocking_error',
      blockingError: {
        command: 'KOPRU_DIZIN=~/.cihaz-koprusu node /yol/yerel/kanca.js',
        blockingError: '[Kullanıcıdan telefonla gelen mesaj]\n\nBunu düzelt'
      }
    },
    rendered: [{ type: 'text', content: blocking }]
  }) + '\n');

  assert.equal(gelenler.length, 1);
  assert.equal(gelenler[0].tur, 'ben');
  assert.equal(gelenler[0].telefon, true);
  assert.equal(gelenler[0].etiket, 'Telefondan');
  assert.equal(gelenler[0].metin, 'Bunu düzelt');

  // Döküm geçmişinde (oturumlar.gecmis) user + attachment satırları tek balona iner
  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-tel-'));
  const projeDizin = path.join(gecici, 'proje');
  fs.mkdirSync(projeDizin, { recursive: true });
  const oturumId = 'tel-test-oturum-1';
  const satirlar = [
    JSON.stringify({ type: 'user', cwd: '/tmp', message: { content: 'İlk masaüstü mesajı' } }),
    JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'İlk yanıt' }] } }),
    JSON.stringify({ type: 'user', isMeta: true, message: { content: [{ type: 'text', text: feedback }] } }),
    JSON.stringify({ type: 'attachment', rendered: [{ type: 'text', content: blocking }] })
  ];
  fs.writeFileSync(path.join(projeDizin, `${oturumId}.jsonl`), satirlar.join('\n') + '\n');
  const dokum = gecmis(oturumId, { dizin: gecici });
  const telOlaylari = dokum.olaylar.filter(x => x.telefon);
  assert.equal(telOlaylari.length, 1);
  assert.equal(telOlaylari[0].metin, 'Bunu düzelt');
  assert.equal(telOlaylari[0].etiket, 'Telefondan');
});

test('telefon olmayan hook metni: diğer Stop hook çıktıları ve normal mesajlar olduğu gibi kalır', () => {
  const raporKancasi = 'Stop hook feedback:\n[Cihaz Köprüsü] Gönderdiğin görevin raporu geldi ("Mac" — "Test" #123, durum: bitti):\n\nTamamlandı.';
  const r1 = telefonMesajiCoz(raporKancasi);
  assert.equal(r1.telefon, false);
  assert.equal(r1.metin, raporKancasi);

  const baskaHook = 'Stop hook blocking error from command: "npm test": Testler başarısız oldu';
  const r2 = telefonMesajiCoz(baskaHook);
  assert.equal(r2.telefon, false);
  assert.equal(r2.metin, baskaHook);

  const olay = telefonOlayiCoz({ tur: 'ben', metin: raporKancasi });
  assert.equal(olay.telefon, undefined);
  assert.equal(olay.metin, raporKancasi);

  // Meta olmayan normal Stop hook geri bildirimi cevir() içinden bugünkü gibi geçer
  const cevrilen = cevir({
    type: 'user',
    message: { content: raporKancasi }
  });
  assert.deepEqual(cevrilen, [{ tur: 'ben', metin: raporKancasi }]);
});

test('boş mesaj: başlık var ama gövde boşsa balon üretilmez', () => {
  const bosFeedback = 'Stop hook feedback:\n[Kullanıcıdan telefonla gelen mesaj]\n   \n\t ';
  const r = telefonMesajiCoz(bosFeedback);
  assert.equal(r.telefon, true);
  assert.equal(r.bos, true);
  assert.equal(r.metin, '');

  assert.equal(telefonOlayiCoz({ tur: 'ben', metin: bosFeedback }), null);
  assert.equal(telefonOlayiCoz(bosFeedback), null);
  assert.deepEqual(telefonOlaylariSuz([{ tur: 'ben', metin: bosFeedback }]), []);
  assert.deepEqual(cevir({ type: 'user', message: { content: bosFeedback } }), []);
});
