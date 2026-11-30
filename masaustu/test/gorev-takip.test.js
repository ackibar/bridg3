const test = require('node:test');
const assert = require('node:assert');
const yukle = () => import('../arayuz/bilesen/gorev-takip.js');

test('sonraki mesaj aynı işçiye devam işaretiyle gider', async () => {
  const m = await yukle();
  assert.equal(m.devamHedefi({ hedef: 'Mac-OC' }), null);
  assert.deepEqual(m.devamHedefi({ hedef: 'otomatik', sonGorev: 'a1', sonGorevKime: 'Mac-OC', sonGorevHedef: 'otomatik' }), { kime: 'Mac-OC', devam: 'a1' });
  assert.equal(m.devamHedefi({ hedef: 'Mac-CX', sonGorev: 'a1', sonGorevKime: 'Mac-OC', sonGorevHedef: 'Mac-OC' }), null);
  assert.equal(m.devamMetni('selam', 'a1'), 'selam\n\n[[bridg3-devam:a1]]');
  assert.equal(m.devamMetni('selam', null), 'selam');
});

test('bekleme uyarısı ve sonuç sohbete düşer, ilerleme göstergede kalır', async () => {
  const m = await yukle();
  const t = (k, d) => (d ? `${k}:${d.yer}` : k);
  const iz = { gonderim: 0 };
  let a = m.gorevAdimi(iz, { id: '1', durum: 'bekliyor', kime: 'Win' }, { cihazlar: [{ ad: 'Win', cevrimici: false }], simdi: 60000, t });
  assert.deepEqual(a.olaylar, [{ tur: 'bilgi', metin: 'masaustu.sohbet.isci_cevrimdisi:Win' }]);
  a = m.gorevAdimi(iz, { id: '1', durum: 'bekliyor', kime: 'Win' }, { simdi: 90000, t });
  assert.equal(a.olaylar.length, 0); // bir kez uyarır
  a = m.gorevAdimi(iz, { id: '1', durum: 'basladi', rapor: '3 adım · son: Araç: bash' }, { t });
  // Sohbet gibi: ilerleme akışa satır düşmez, yalnız gösterge satırında
  assert.equal(a.olaylar.length, 0);
  assert.equal(a.durum, '3 adım · son: Araç: bash');
  assert.equal(m.gorevAdimi(iz, { id: '1', durum: 'basladi', rapor: '3 adım · son: Araç: bash' }, { t }).olaylar.length, 0);
  a = m.gorevAdimi(iz, { id: '1', durum: 'bitti', rapor: 'Şarkı açıldı.' }, { t });
  assert.deepEqual(a, { olaylar: [{ tur: 'metin', metin: 'Şarkı açıldı.' }], durum: null, bitti: true });
});
