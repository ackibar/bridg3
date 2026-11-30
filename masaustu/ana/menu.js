// Menü şablonları: tepsi / menü çubuğu menüsü ve Mac'in uygulama menüsü, verilen çeviriciyle (t). Electron'a bağlı değil;
// ana.js Menu.buildFromTemplate ile kurar, dil değişince yeniden kurar. eylem: { ac, git(bolum), cik }.

function tepsiSablonu(t, eylem, bildirim = {}) {
  return [
    { label: t('masaustu.menu.ac'), click: () => eylem.ac() },
    ...(bildirim.katman !== null && bildirim.katman !== undefined ? [{ label: t('masaustu.katman.menu'), type: 'checkbox', checked: !!bildirim.katman, click: () => eylem.katmanDegistir?.() }] : []),
    { label: bildirim.kritik ? `! ${t('masaustu.acilir.onay_bekliyor', { n: bildirim.kritik })}` : t('masaustu.acilir.onay_yok'), enabled: bildirim.kritik > 0, click: () => eylem.git('sohbet') },
    ...(bildirim.sessiz && bildirim.sayi ? [{ label: t('masaustu.acilir.sessiz_sayi', { n: bildirim.sayi }), enabled: false }] : []),
    { label: bildirim.sessiz ? t('masaustu.acilir.sessizi_kapat') : t('masaustu.acilir.bir_saat_sessiz'), click: () => eylem.sessiziDegistir?.() },
    { type: 'separator' },
    { label: t('masaustu.bolum.sohbet'), click: () => eylem.git('sohbet') },
    { label: t('masaustu.bolum.kutuphane'), click: () => eylem.git('kutuphane') },
    { label: t('masaustu.bolum.ayarlar'), click: () => eylem.git('ayarlar') },
    { type: 'separator' },
    { label: t('masaustu.bolum.acil'), click: () => eylem.git('acil') },
    { type: 'separator' },
    { label: t('masaustu.menu.cik'), click: () => eylem.cik() },
  ];
}

// baslik: uygulama menüsünün adı (iki hesap tek uygulamada: her zaman "Bridg3").
function macUygulamaSablonu(t, eylem, baslik = 'Bridg3') {
  return [
    { label: baslik, submenu: [
      { role: 'about', label: t('masaustu.menu.hakkinda') }, { type: 'separator' },
      { label: t('masaustu.menu.ayarlar'), accelerator: 'Cmd+,', click: () => eylem.git('ayarlar') }, { type: 'separator' },
      { role: 'hide', label: t('masaustu.menu.gizle') }, { role: 'hideOthers', label: t('masaustu.menu.digerlerini_gizle') }, { type: 'separator' },
      { label: t('masaustu.menu.cik'), accelerator: 'Cmd+Q', click: () => eylem.cik() }] },
    { label: t('masaustu.menu.duzen'), submenu: [
      { role: 'undo', label: t('masaustu.menu.geri_al') }, { role: 'redo', label: t('masaustu.menu.yinele') }, { type: 'separator' },
      { role: 'cut', label: t('masaustu.menu.kes') }, { role: 'copy', label: t('masaustu.menu.kopyala') }, { role: 'paste', label: t('masaustu.menu.yapistir') },
      { role: 'selectAll', label: t('masaustu.menu.tumunu_sec') }] },
    { label: t('masaustu.menu.gorunum'), submenu: [
      { label: t('masaustu.bolum.sohbet'), accelerator: 'Cmd+1', click: () => eylem.git('sohbet') },
      { label: t('masaustu.bolum.kutuphane'), accelerator: 'Cmd+2', click: () => eylem.git('kutuphane') }, { type: 'separator' },
      { label: t('masaustu.menu.yenile'), accelerator: 'CmdOrCtrl+R', click: () => eylem.yenile?.() }, { role: 'toggleDevTools', label: t('masaustu.menu.gelistirici') }] },
    { role: 'windowMenu', label: t('masaustu.menu.pencere') },
  ];
}

module.exports = { tepsiSablonu, macUygulamaSablonu };
