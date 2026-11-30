// Açılır bildirim penceresinin (arayuz/acilir/) tek kapısı: window.acilir. Yalnız durum dinleme ve dar bildirimler
// (boy, tıklama, kapatma, cevap, +N, fare); başka IPC açılmaz.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('acilir', {
  platform: process.platform,
  onDurum: fn => ipcRenderer.on('acilir-durum', (_e, d) => fn(d)), // { ogeler, fazla, ses, dil }
  boy: h => ipcRenderer.send('acilir-boy', Number(h) || 0), // içeriğin yüksekliği: pencere ona göre (alt kenar sabit)
  tikla: kimlik => ipcRenderer.send('acilir-tikla', String(kimlik)),
  kapat: kimlik => ipcRenderer.send('acilir-kapat', String(kimlik)),
  // Karttan cevap: { karar: 'izin' | 'red' } ya da { secenek: <sıra> }; ana süreç açık izin kimliğiyle doğrular.
  cevap: (kimlik, c) => ipcRenderer.send('acilir-cevap', String(kimlik), { karar: c?.karar === 'izin' || c?.karar === 'red' ? c.karar : undefined, secenek: Number.isInteger(c?.secenek) ? c.secenek : undefined }),
  fazla: () => ipcRenderer.send('acilir-fazla'), // "+N": bekleyenleri aç / daralt
  fare: ustunde => ipcRenderer.send('acilir-fare', !!ustunde), // fare üstündeyken kendiliğinden kapanma durur
  sessiziDegistir: () => ipcRenderer.send('acilir-sessiz'),
});
