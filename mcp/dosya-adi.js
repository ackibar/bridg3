// Windows dosya adı süzgeci (yerel/dosyalar.js telefondan yazma ve mcp/istemci.js gelenYolu ortak kullanır).
// Windows sondaki nokta ve boşluğu atar ("a.exe." = "a.exe"), "ad:akış" başka dosyanın NTFS akışına (ADS) yazar,
// "CON", "NUL", "COM1"… aygıttır (uzantılısı da: "nul.txt"), "PROGRA~1" gibi 8.3 kısa ad başka bir dosyaya ya da
// klasöre denk gelebilir. Bağımlılıksız; eklenti paketine ve MCP kopyasına girer (mcp/mcp-kopya.js).

const AYGIT_ADI = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])( *\.|$)/i;
// Windows'un gördüğü ad: akış kısmı ve sondaki nokta/boşluk atılmış, küçük harf.
const adNorm = ad => String(ad).split(':')[0].replace(/[. ]+$/, '').toLowerCase();
// Windows'ta yazılamayan ya da başka bir şeye denk gelen ad (yasak karakter, sonda nokta/boşluk, aygıt adı).
const windowsKorunanAdMi = ad => /[:<>"|?*\x00-\x1f]/.test(String(ad)) || /[. ]$/.test(String(ad)) || AYGIT_ADI.test(adNorm(ad));
const kisaAdMi = ad => /~\d/.test(String(ad));

module.exports = { AYGIT_ADI, adNorm, windowsKorunanAdMi, kisaAdMi };
