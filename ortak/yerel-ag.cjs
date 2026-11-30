// Yerel ağ adresleri (kendi sunucun modu): bu bilgisayarın Wi-Fi / Ethernet IPv4 adresleri.
// Masaüstü (masaustu/ana/yerel-sunucu.js) ve yerel sunucu (mac-sunucu/sunucu.mjs) aynı listeyi kullanır.
// Atılanlar: iç (127.x), bağlantı-yerel (169.254.x), Tailscale/CGNAT (100.64.0.0/10), sanal ve tünel arayüzleri.
'use strict';
const os = require('os');

const SANAL = /^(lo|utun|awdl|llw|bridge|docker|veth|vmnet|vboxnet|virbr|tailscale|zt|gif|stf|anpi|ap\d|tun|tap|wg)|vEthernet|VirtualBox|VMware|Hyper-V|Loopback|Tailscale|ZeroTier/i;
// Önce bilinen gerçek arayüzler (Mac en0/en1, Linux eth/wlan, Windows "Wi-Fi"/"Ethernet").
const ONCELIK = [/^en0$/, /^en\d+$/, /^(eth|eno|enp|wlan|wlp)/i, /^Wi-?Fi/i, /^Ethernet/i];

function ozelMi(ip) {
  const p = ip.split('.').map(Number);
  return p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168);
}

// arayuzler: os.networkInterfaces() biçimi (testte elle verilir). Döner: ['192.168.1.20', ...] (tekrarsız, öncelik sırasıyla).
function yerelAdresler(arayuzler = os.networkInterfaces()) {
  const adaylar = [];
  for (const [ad, liste] of Object.entries(arayuzler || {})) {
    if (SANAL.test(ad)) continue;
    for (const a of liste || []) {
      const ipv4 = a && (a.family === 'IPv4' || a.family === 4);
      if (!ipv4 || a.internal || !ozelMi(String(a.address))) continue;
      const sira = ONCELIK.findIndex(r => r.test(ad));
      adaylar.push({ ip: a.address, sira: sira < 0 ? ONCELIK.length : sira });
    }
  }
  return [...new Set(adaylar.sort((x, y) => x.sira - y.sira).map(x => x.ip))];
}

module.exports = { yerelAdresler, ozelMi };
