// Güvenli kip sayfasının betiği: klasik betik (modül değil, içe aktarma yok). Dili seçer, ana sürecin verdiği hata özetini
// ve günlük yolunu yazar, iki düğmeyi bağlar. window.kopru yoksa (onyukle.js yüklenmediyse) "Yeniden yükle" doğrudan
// adrese gider; "Son sağlam sürümle aç" kapalı kalır. Türkçe satırlar `_tr` anahtarlıdır (tara.mjs istisnası).
(function () {
  var M = {
    hata_tr: 'Yapılamadı: ',
    hata_en: 'Failed: ',
  };
  var tr = /^tr/i.test(navigator.language || '');
  var d = function (k) { return tr ? M[k + '_tr'] : M[k + '_en']; };
  var $ = function (id) { return document.getElementById(id); };
  var k = window.kopru || {};
  document.documentElement.setAttribute('data-dil', tr ? 'tr' : 'en');

  var not = function (m) { $('not').textContent = m || ''; };
  $('yenile').onclick = function () {
    not('');
    var git = function () { location.href = 'bridg3://uygulama/index.html'; };
    if (k.guvenliYenile) k.guvenliYenile().catch(git); else git();
  };
  $('saglam').onclick = function () {
    not('');
    k.guvenliSaglamAc().catch(function (h) { not(d('hata') + String((h && h.message) || h).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); });
  };
  $('saglam').disabled = true;
  if (!k.guvenliBilgi) { $('not-yok').hidden = false; return; }
  k.guvenliBilgi().then(function (b) {
    $('neden').textContent = b.neden || '';
    if (b.gunluk) $('gunluk').textContent = b.gunluk;
    $('saglam').disabled = !b.saglamVar;
    $('not-yok').hidden = !!b.saglamVar;
  }).catch(function () { $('not-yok').hidden = false; });
})();
