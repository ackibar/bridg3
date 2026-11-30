// Geliştirme aracı: BRIDG3_DENEME=<adımlar.json> verilirse pencere yüklenince adımları sırayla yürütür
// ve ekran görüntülerini BRIDG3_FOTO (varsayılan: deneme/foto) klasörüne yazar. Adım: { js?, gonder?, bekle?, boyut?, yakin?, foto?, ustte?, cik? }.
// Açılır bildirim: acilir (kart ya da kart listesi; kural uygulanır, zorla: true ile uygulanmaz), acilirKaldir (kimlik),
// gizle (ana pencereyi gizle: arkadaki uygulama görünsün), ekran (tüm ekranın görüntüsü: Mac'te screencapture), acilirFoto
// (yalnız açılır pencerenin kendi capturePage'i), acilirJs (açılır pencerede betik: düğmeye tıklama gibi).
// gonder: [kanal, ...veri] ana süreçten arayüze olay (sahte gelen görev kartı gibi; arayüz kendi IPC'sini taklit edemez).
// Paketlenmiş uygulamada kullanılmaz; yalnız arayüzü elle değil betikle gezip incelemek içindir.

const fs = require('fs');
const path = require('path');

module.exports = async function surucu(pencere, app, { acilir = () => null } = {}) {
  const adimlar = JSON.parse(fs.readFileSync(process.env.BRIDG3_DENEME, 'utf8'));
  const dizin = process.env.BRIDG3_FOTO || path.join(__dirname, 'foto');
  fs.mkdirSync(dizin, { recursive: true });
  const uyu = ms => new Promise(r => setTimeout(r, ms));
  for (const a of adimlar) {
    if (a.js) {
      try { const r = await pencere.webContents.executeJavaScript(a.js, true); if (r !== undefined) console.log('[deneme]', JSON.stringify(r).slice(0, 2000)); }
      catch (e) { console.log('[deneme] hata', e.message); }
    }
    if (a.gonder) pencere.webContents.send(...a.gonder);
    if (a.bekle) await uyu(a.bekle);
    if (a.yakin) pencere.webContents.setZoomFactor(a.yakin); // yakin: sayfa yakınlaştırma çarpanı (0.75: uzun ekranı tek karede görmek)
    if (a.boyut) { pencere.setSize(a.boyut[0], a.boyut[1]); await uyu(800); } // boyut: [genişlik, yükseklik] (uzun ekranları tek karede görmek için)
    // Kare tazelensin: yeniden çizim istenir, biraz beklenir (yoksa capturePage bir önceki kareyi verebilir).
    if (a.foto) { pencere.webContents.invalidate(); await uyu(400); await pencere.webContents.capturePage().catch(() => null); await uyu(300); }
    // Sayfa az önce yeniden yüklendiyse (kilit açıldı) ilk yakalama hata verebilir: birkaç kez denenir.
    if (a.foto) {
      for (let i = 0; i < 5; i++) {
        try { const r = await pencere.webContents.capturePage(); fs.writeFileSync(path.join(dizin, `${a.foto}.png`), r.toPNG()); console.log('[deneme] foto', a.foto); break; }
        catch (e) { console.log('[deneme] foto yeniden', a.foto, e.message); await uyu(700); }
      }
    }
    if (a.acilir) for (const b of [].concat(a.acilir)) acilir()?.acilir.olay(b, { zorla: !!a.zorla });
    if (a.acilirDurum) console.log('[deneme] acilir', JSON.stringify(acilir()?.acilir.yigin.ogeler.map(b => b.kimlik)));
    if (a.acilirKaldir) acilir()?.acilir.kaldir(a.acilirKaldir);
    if (a.gizle) pencere.hide();
    if (a.ekran) {
      await uyu(500);
      const yol = path.join(dizin, `${a.ekran}.png`);
      const ok = await new Promise(r => require('child_process').execFile('screencapture', ['-x', yol], h => r(!h && fs.existsSync(yol) && fs.statSync(yol).size > 0)));
      console.log('[deneme] ekran', a.ekran, ok ? 'tamam' : 'alınamadı');
    }
    if (a.acilirJs) {
      const w = require('electron').BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/acilir/'));
      try { console.log('[deneme] acilirJs', JSON.stringify(await w?.webContents.executeJavaScript(a.acilirJs, true))); } catch (e) { console.log('[deneme] acilirJs hata', e.message); }
    }
    if (a.acilirFoto) {
      const w = require('electron').BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('/acilir/'));
      if (w) { const r = await w.webContents.capturePage(); fs.writeFileSync(path.join(dizin, `${a.acilirFoto}.png`), r.toPNG()); console.log('[deneme] acilir foto', a.acilirFoto); }
    }
    if (a.ustte !== undefined) { pencere.setAlwaysOnTop(!!a.ustte); pencere.show(); pencere.focus(); }
    if (a.cik) { app.exit(0); return; }
  }
};
