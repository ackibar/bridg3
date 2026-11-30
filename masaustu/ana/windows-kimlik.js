// Windows uygulama kimliği, görev çubuğu ve bildirimleri Electron'dan Bridg3'e bağlar.
// Kimlik ortak/kimlik.cjs'ten: bizim kurulumda kendi ters alan adımız, kendi kurulumu paketinde app.bridg3.desktop.
const KIMLIK = require('../../ortak/kimlik.cjs').paketKimligi().uygulamaKimligi;

function kur({ app, platform }) {
  app.setName('Bridg3');
  if (platform === 'win32') app.setAppUserModelId(KIMLIK);
}

module.exports = { KIMLIK, kur };
