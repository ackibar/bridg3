// KESİN KURAL testleri: Bildirimler YALNIZ 3 temel durumda üretilir.
// 1. Claude izin/onay istediğinde
// 2. Kullanıcının KENDİ açtığı ana oturum bittiğinde ya da kullanıcıya soru sorduğunda
// 3. Bir şey bozulduğunda (servis düştü, kota bitti, hata/arıza, acil durdurma/güvenlik)
// Başka HİÇBİR şey bildirim üretmez (işçi, görev, dosya, ara mesaj, önbellek, bekçi, özet, pano, istasyon...)

import test from 'node:test';
import assert from 'node:assert/strict';
import { bildirimKarari, bildirimOnemi, kullaniciTuruMu, kullaniciIstemiMi, SEVIYELER } from '../ortak/bildirim-kural.js';
import { bildirimKaydet, sonKayitlar, AZAMI_SATIR } from '../yerel/bildirim-kayit.js';

test('1. Durum: Claude izin/onay istediğinde bildirim gider', () => {
  const durumlar = [
    { tur: 'izin', oturum: 'o1' },
    { tur: 'gorev-onay', id: 'g1' },
    { tur: 'soru', oturum: 'o1' },
    { tur: 'rutin', onay_iste: true, id: 'r1' },
  ];
  for (const veri of durumlar) {
    for (const sev of ['onemli', 'hepsi', undefined]) {
      const k = bildirimKarari(veri, sev);
      assert.equal(k, 'sesli', `${veri.tur} ${sev} seviyesinde sesli olmalı`);
    }
  }
});

test('2. Durum: Kullanıcının KENDİ açtığı ana oturum bittiğinde ya da soru sorduğunda bildirim gider', () => {
  const durumlar = [
    { tur: 'bitti', oturum: 'o1' },
    { tur: 'yanit', oturum: 'o1' },
  ];
  for (const veri of durumlar) {
    for (const sev of ['onemli', 'hepsi', undefined]) {
      const k = bildirimKarari(veri, sev);
      assert.notEqual(k, 'yok', `${veri.tur} ${sev} seviyesinde bildirim üretmeli`);
    }
  }
});

test('3. Durum: Arıza, hata, güvenlik ve acil durumlarda bildirim kapalı dahil her seviyede gider', () => {
  const durumlar = [
    { tur: 'guvenlik', etiket: 'acil', acil: true },
    { tur: 'hata', hata: 'hata_oluştu' },
    { tur: 'gorev-hata', hata: 'işçi çöktü' },
    { tur: 'servis', uyari: 'dustu' },
    { tur: 'kota', uyari: 'bitti' },
    { tur: 'komut', durum: 'hata' },
    { tur: 'test' },
    { tur: 'kapat', etiket: 'izin-1' },
  ];
  for (const veri of durumlar) {
    for (const sev of ['onemli', 'kapali', 'hepsi', undefined]) {
      const k = bildirimKarari(veri, sev);
      assert.equal(k, 'sesli', `${veri.tur} ${sev} seviyesinde sesli gitmeli`);
    }
  }
});

test('Yasaklı türler hiçbir seviyede bildirim üretmez', () => {
  const yasaklilar = [
    { tur: 'gorev', asama: 'basladi' },
    { tur: 'gorev', asama: 'bitti' },
    { tur: 'gorev', asama: 'reddedildi' },
    { tur: 'gorev-geldi' },
    { tur: 'dosya', ad: 'belge.pdf' },
    { tur: 'basladi', oturum: 'o1' },
    { tur: 'kapandi', oturum: 'o1' },
    { tur: 'yazi', oturum: 'o1' },
    { tur: 'ara', oturum: 'o1' },
    { tur: 'onbellek', oran: 90 },
    { tur: 'uyari', uyari: 'onbellek' },
    { tur: 'bekci', tip: 'takilma' },
    { tur: 'ozet', tarih: '2026-11-07' },
    { tur: 'pano', metin: 'kopyalandi' },
    { tur: 'kopyalandi' },
    { tur: 'istasyon', ad: 'tezgah' },
    { tur: 'rutin', asama: 'bitti' },
    { tur: 'rutin', asama: 'calismadi' },
    { tur: 'devir' },
    { tur: 'bitti', isci: true },
    { tur: 'yanit', isci: true },
  ];

  for (const veri of yasaklilar) {
    for (const sev of ['onemli', 'kapali', 'hepsi', undefined]) {
      const k = bildirimKarari(veri, sev);
      assert.equal(k, 'yok', `${veri.tur} (${veri.asama || veri.uyari || ''}) ${sev} seviyesinde yok olmalı`);
    }
  }
});

test('Kullanıcı istemi süzgeci: alt ajan ve sistem turları kullanıcı istemi sayılmaz', () => {
  // Kullanıcı turu
  assert.equal(kullaniciIstemiMi('Kullanıcının yazdığı normal bir soru?'), true);
  assert.equal(kullaniciIstemiMi('Yardım eder misin'), true);
  // Kullanıcının kendi yazdığı, işçi adıyla başlayan istemler kullanıcı turudur
  assert.equal(kullaniciIstemiMi("Gemini'ye ver bu işi"), true);
  assert.equal(kullaniciIstemiMi('OpenCode kotası ne durumda'), true);
  assert.equal(kullaniciIstemiMi('Monitor ayarını aç'), true);

  // Sistem ve alt ajan bildirimleri (kullanıcı turu DEĞİL)
  const sistemIstemleri = [
    '<task-notification>\nAgent finished work\n</task-notification>',
    '[SYSTEM NOTIFICATION: Subagent completed]',
    'Another Claude session was opened: session_xyz',
    'ScheduleWakeup: cron trigger',
    'Task completed successfully\nSonuç:\nİş bitti',
    'Task 12345 failed with error',
  ];

  for (const istem of sistemIstemleri) {
    assert.equal(kullaniciIstemiMi(istem), false, `Sistem istemi engellenmeli: ${istem.slice(0, 30)}`);
  }

  // kullaniciTuruMu testleri (tetikler dizisi: [{ tur: 'istem', metin: '...' }])
  assert.equal(kullaniciTuruMu([{ tur: 'istem', metin: 'Merhaba' }]), true);
  assert.equal(kullaniciTuruMu([{ tur: 'istem', metin: '<task-notification>alt ajan</task-notification>' }]), false);
  assert.equal(kullaniciTuruMu([{ tur: 'istem', metin: 'ScheduleWakeup loop' }]), false);
  assert.equal(kullaniciTuruMu([{ tur: 'istem', metin: 'Task completed successfully\nSonuç: bitti' }]), false);
  assert.equal(kullaniciTuruMu([{ tur: 'telefon', metin: 'Telefondan gelen mesaj' }]), true);
  assert.equal(kullaniciTuruMu([]), false);
  assert.equal(kullaniciTuruMu(null), false);
});

test('Bildirim kayıt sistemi döner ve son kayıtları döker', () => {
  bildirimKaydet({ tur: 'test', kaynak: 'birim-test', karar: 'gonderildi', neden: 'kural_uygun' });
  const son = sonKayitlar(10);
  assert.ok(Array.isArray(son));
  assert.ok(son.length > 0);
  const sonEklenen = son[son.length - 1];
  assert.equal(sonEklenen.tur, 'test');
  assert.equal(sonEklenen.kaynak, 'birim-test');
  assert.equal(sonEklenen.karar, 'gonderildi');
});
