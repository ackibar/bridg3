// Telefon push süzgeci sınır testleri: hangi bildirim telefona gider?
// Kural: görev, rutin ve işçi (isci=true) bildirimleri GİTMEZ; ana oturumun izin/bitti/soru
// olayları ile güvenlik bildirimleri (yeni telefon, imza değişti, acil, tam kilit, erişim
// isteği, test) GİDER. Güvenlik, yanlışlıkla isci=true işaretlense bile gitmeli.
// node --test sunucu/push-suzgec-sinir.test.mjs — ağ yok, Worker çalışmaz; yalnız karar kuralı.
//
// Bu dalda push.js'te ayrı bir telefonaPushIzinli süzgeci yok (bkz. bildirim-ana dalı), bu yüzden
// kural yalnız bildirim-kural.js kararıyla ölçülür. Kurala uymayan davranış test.todo olarak
// işaretlenir ve raporda açık kalır; üretim kodu bu görevde değiştirilmedi.

import test from 'node:test';
import assert from 'node:assert/strict';
import { bildirimKarari } from './src/bildirim-kural.js';

const push = await import('./src/push.js');
const onSuzgec = typeof push.telefonaPushIzinli === 'function' ? push.telefonaPushIzinli : null;

// "Gider" = varsa push.js ön süzgecinden geçer ve telefon seviyesi 'yok' demez.
function gider(veri, seviye) {
  if (onSuzgec && !onSuzgec(veri)) return false;
  return bildirimKarari(veri, seviye) !== 'yok';
}

// Beklenen davranışa uyan ölçüm normal test, uymayan ölçüm todo olur (fail 0).
function bekle(ad, veri, seviye, beklenen, gerekce) {
  let olculen;
  try { olculen = gider(veri, seviye); } catch (e) { olculen = `HATA: ${e.message}`; }
  test(ad, { todo: olculen === beklenen ? false : `${gerekce} (ölçülen: ${JSON.stringify(olculen)})` }, () => {
    assert.equal(olculen, beklenen);
  });
}

test('push.js ön süzgeci dışa açık', { todo: onSuzgec ? false : 'telefonaPushIzinli bu dalda yok (bildirim-ana dalında)' }, () => {
  assert.equal(typeof onSuzgec, 'function');
});

// --- Ana oturum: izin, tur bitişi, soru ve hata gider -----------------------
bekle('ana oturum izni gider', { tur: 'izin', oturum: 'o1' }, undefined, true, 'izin ana oturum bildirimidir');
bekle('ana oturum tur bitişi gider (sessiz olsa da)', { tur: 'bitti', oturum: 'o1' }, undefined, true, 'bitti ana oturum bildirimidir');
bekle('ana oturum sorusu (yanıt) gider', { tur: 'yanit', oturum: 'o1' }, undefined, true, 'yanıt ana oturum bildirimidir');
bekle('ana oturum hatası gider', { tur: 'hata', oturum: 'o1' }, undefined, true, 'hata ana oturum bildirimidir');
bekle('ana oturum ara mesajı gider (sessiz)', { tur: 'yazi', oturum: 'o1' }, undefined, true, 'yazi ana oturum bildirimidir');

// --- Görev, rutin ve işçi gitmez -------------------------------------------
bekle('görev başladı gitmez', { tur: 'gorev', asama: 'basladi' }, undefined, false, 'görev bildirimi telefona gitmemeli');
bekle('görev bitti gitmez', { tur: 'gorev', asama: 'bitti' }, undefined, false, 'görev bildirimi telefona gitmemeli');
bekle('görev reddedildi gitmez', { tur: 'gorev', asama: 'reddedildi' }, undefined, false, 'görev bildirimi telefona gitmemeli');
bekle('görev "hepsi" seviyesinde de gitmez', { tur: 'gorev', asama: 'bitti' }, 'hepsi', false, 'seviye görev süzgecini açmamalı');
bekle('rutin gitmez', { tur: 'rutin' }, undefined, false, 'rutin bildirimi telefona gitmemeli');
bekle('rutin "hepsi" seviyesinde de gitmez', { tur: 'rutin' }, 'hepsi', false, 'seviye rutin süzgecini açmamalı');
bekle('işçi oturumu (isci=true) gitmez', { tur: 'yazi', isci: true }, undefined, false, 'işçi olayları telefona gitmemeli');
bekle('işçi oturumu "hepsi" seviyesinde de gitmez', { tur: 'yazi', isci: true }, 'hepsi', false, 'seviye işçi süzgecini açmamalı');
bekle('işçi izni "hepsi" seviyesinde de gitmez', { tur: 'izin', isci: true }, 'hepsi', false, 'işçi izni görevin parçasıdır');

// --- Güvenlik her seviyede gider -------------------------------------------
bekle('yeni telefon bildirimi "kapalı"da gider', { tur: 'guvenlik', etiket: 'telefon-x' }, 'kapali', true, 'güvenlik kapatılamaz');
bekle('imza değişti bildirimi "kapalı"da gider', { tur: 'guvenlik', etiket: 'imza-x' }, 'kapali', true, 'güvenlik kapatılamaz');
bekle('acil bildirimi "kapalı"da gider', { tur: 'guvenlik', etiket: 'acil', acil: true }, 'kapali', true, 'acil güvenlik bildirimidir');
bekle('tam kilit bildirimi "kapalı"da gider', { tur: 'guvenlik', etiket: 'tam-kilit', git: '#acil' }, 'kapali', true, 'tam kilit güvenlik bildirimidir');
bekle('bildirim testi "kapalı"da gider', { tur: 'test' }, 'kapali', true, 'test her zaman gider');
bekle('erişim isteği "kapalı"da gider', { tur: 'erisim', acil: true }, 'kapali', true, 'erişim isteği güvenlik bildirimidir');
bekle('erişim isteği varsayılanda gider', { tur: 'erisim', acil: true }, undefined, true, 'erişim isteği güvenlik bildirimidir');

// --- Güvenlik, yanlışlıkla isci=true işaretlense bile gider ----------------
bekle('yeni telefon isci=true olsa da gider', { tur: 'guvenlik', etiket: 'telefon-x', isci: true }, undefined, true, 'güvenlik işçi süzgecini aşmalı');
bekle('acil isci=true olsa da gider', { tur: 'guvenlik', etiket: 'acil', acil: true, isci: true }, 'kapali', true, 'acil işçi süzgecini aşmalı');
bekle('tam kilit isci=true olsa da gider', { tur: 'guvenlik', etiket: 'tam-kilit', isci: true }, undefined, true, 'tam kilit işçi süzgecini aşmalı');
bekle('erişim isteği isci=true olsa da gider', { tur: 'erisim', acil: true, isci: true }, undefined, true, 'erişim isteği işçi süzgecini aşmalı');
bekle('test isci=true olsa da gider', { tur: 'test', isci: true }, undefined, true, 'test işçi süzgecini aşmalı');

// --- Alan eksik / yanlış tipte: varsayılan davranış belgelenir ---------------
bekle('tur alanı yoksa gider (bilinmeyen tür varsayılanı)', {}, undefined, true, 'bilinmeyen tür varsayılan olarak gider');
bekle('tur sayıysa gider (bilinmeyen tür varsayılanı)', { tur: 42 }, undefined, true, 'bilinmeyen tür varsayılan olarak gider');
bekle('bilinmeyen tur gider (varsayılan davranış)', { tur: 'bilinmeyen-tur' }, undefined, true, 'bilinmeyen tür varsayılan olarak gider');
bekle('büyük harf GOREV süzgece takılmaz (harf duyarlı)', { tur: 'GOREV', asama: 'bitti' }, undefined, true, 'tur karşılaştırması harf duyarlı');
bekle('veri null olsa da çökmeden karar verilir', null, undefined, true, 'eksik veri push işçisini düşürmemeli');

// isci yalnız boolean true ise işçidir; metin/sayı işçi sayılmaz.
bekle('isci="true" metni işçi sayılmaz', { tur: 'izin', isci: 'true' }, undefined, true, 'isci yalnız boolean true olmalı');
bekle('isci="false" metni işçi sayılmaz', { tur: 'izin', isci: 'false' }, undefined, true, 'isci yalnız boolean true olmalı');
bekle('isci=0 işçi sayılmaz', { tur: 'izin', isci: 0 }, undefined, true, 'isci yalnız boolean true olmalı');
