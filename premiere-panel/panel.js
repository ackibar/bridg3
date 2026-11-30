// Köprü Render paneli: ~/.cihaz-koprusu/premiere-is/*.jsx dosyalarını sırayla Premiere'de çalıştırır.
// Dosya önce .calisiyor adına taşınır (iki uzantı aynı anda açıksa yalnız biri alır), sonra evalScript.
// Sonucu JSX'in kendisi yazar (<iş>.sonuc.json); burada yalnız günlük tutulur.
/* global require, window, document */
(function () {
  var fs = require('fs'), path = require('path'), os = require('os');
  var DIZIN = path.join(os.homedir(), '.cihaz-koprusu', 'premiere-is');
  var mesgul = false;
  function gunluk(s) {
    var el = document.getElementById('gunluk');
    el.textContent = new Date().toLocaleTimeString() + ' ' + s + '\n' + el.textContent.split('\n').slice(0, 30).join('\n');
    try { fs.appendFileSync(path.join(DIZIN, 'panel.log'), new Date().toISOString() + ' ' + s + '\n'); } catch (e) {}
  }
  function evalScript(kod, cb) { window.__adobe_cep__.evalScript(kod, cb); }
  try { fs.mkdirSync(DIZIN, { recursive: true }); } catch (e) {}
  function tur() {
    if (mesgul) return;
    var liste;
    try { liste = fs.readdirSync(DIZIN).filter(function (f) { return /\.jsx$/.test(f) && !/\.calisiyor\.jsx$/.test(f); }).sort(); } catch (e) { return; }
    if (!liste.length) return;
    var f = path.join(DIZIN, liste[0]), alinan = f.replace(/\.jsx$/, '.calisiyor.jsx');
    try { fs.renameSync(f, alinan); } catch (e) { return; }
    mesgul = true;
    gunluk('çalışıyor: ' + liste[0]);
    evalScript(fs.readFileSync(alinan, 'utf8'), function (sonuc) {
      gunluk(liste[0] + ' → ' + sonuc);
      try { fs.renameSync(alinan, alinan.replace(/\.calisiyor\.jsx$/, '.bitti.jsx')); } catch (e) {}
      mesgul = false;
    });
  }
  setInterval(tur, 2000);
  gunluk('izleniyor: ' + DIZIN);
})();
