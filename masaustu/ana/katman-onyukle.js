// Üst katman penceresinin (arayuz/katman/) tek kapısı: window.katman. Durum dinleme ve dar komutlar; başka IPC açılmaz.
const { contextBridge, ipcRenderer } = require('electron');

const cagir = (kanal, ...a) => ipcRenderer.invoke(kanal, ...a);

contextBridge.exposeInMainWorld('katman', {
  platform: process.platform,
  durum: () => cagir('katman-durum'),
  onDurum: fn => ipcRenderer.on('katman-durum', (_e, d) => fn(d)),
  onOdak: fn => ipcRenderer.on('katman-odak', () => fn()), // panel açıldı: giriş kutusuna odaklan
  esc: () => cagir('katman-esc'), // panel → hap, önceki uygulamaya odak
  hapTikla: () => cagir('katman-hap-tikla'),
  hapBas: () => cagir('katman-hap-bas'), // sürükleme: basış / hareket / bırakış (konumu ana süreç imleçten okur)
  hapGit: () => cagir('katman-hap-git'),
  hapBirak: () => cagir('katman-hap-birak'),
  gonder: metin => cagir('katman-gonder', String(metin ?? '')),
  bekleyenEylem: eylem => cagir('katman-bekleyen-eylem', String(eylem ?? '')),
  panoEkle: () => cagir('katman-pano'),
  ekranEkle: () => cagir('katman-ekran'),
  ekKaldir: id => cagir('katman-ek-kaldir', String(id)),
  baglamAc: v => cagir('katman-baglam-ac', v === true),
  eylem: id => cagir('katman-eylem', String(id)),
  hesap: no => cagir('katman-hesap', Number(no)),
  yeni: () => cagir('katman-yeni'),
  izin: (id, karar) => cagir('katman-izin', String(id), karar === 'izin' ? 'izin' : 'red'),
  durdur: () => cagir('katman-durdur'),
  tema: () => cagir('katman-tema'),
  bridg3teAc: () => cagir('katman-bridg3te-ac'),
  sesCanliDurum: isit => cagir('katman-ses-canli-durum', !!isit),
  sesCanli: (wav, dil) => cagir('katman-ses-canli', wav, dil),
  sesDesifre: (ses, tur, dil) => cagir('katman-ses-desifre', ses, tur, dil),
});
