#!/usr/bin/env node
// Bridg3 ortak Chrome MCP sunucusu (stdio, bağımlılıksız). Chrome'a doğrudan bağlanmaz;
// Bridg3 servisinin unix soketine (~/.cihaz-koprusu/chrome/arac.sock) anahtarla bağlanır.

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const readline = require('readline');

const SUNUCU_ADI = 'bridg3-chrome';
const HATA_SERVIS_KAPALI = 'Bridg3 servisi çalışmıyor.';
// Servisle aynı hesap (yerel/chrome-araci.js varsayilanSoket): Windows'ta adlandırılmış boru.
const varsayilanSoket = chromeDizini => process.platform === 'win32'
  ? `\\\\.\\pipe\\bridg3-chrome-${crypto.createHash('sha256').update(path.resolve(chromeDizini).toLowerCase()).digest('hex').slice(0, 16)}`
  : path.join(chromeDizini, 'arac.sock');
const UYARI = 'Ödeme, şifre, hesap ayarı, gönderim/yayın gibi geri alınamaz işlerden önce kullanıcıya sor; captcha çıkınca dur.';

const ARACLAR = [
  {
    name: 'chrome_ac',
    description: `Arka planda yeni Chrome sekmesi açar ve sekme kimliğini döner. ${UYARI}`,
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'Açılacak adres (varsayılan about:blank)' } },
    },
  },
  {
    name: 'chrome_sekmeler',
    description: `Açık tüm sayfa sekmelerini (kimlik, url, başlık ve bu sürecin açtığı "benim" işaretiyle) listeler. ${UYARI}`,
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'chrome_one_getir',
    description: `Verilen sekmeyi Chrome'da öne (etkin sekme durumuna) getirir. ${UYARI}`,
    inputSchema: {
      type: 'object',
      properties: { sekme: { type: 'string', description: 'Sekme kimliği' } },
      required: ['sekme'],
    },
  },
  {
    name: 'chrome_git',
    description: `Sekmeyi verilen adrese yönlendirir (chrome://, file://, devtools:// yasaktır). ${UYARI}`,
    inputSchema: {
      type: 'object',
      properties: {
        sekme: { type: 'string', description: 'Sekme kimliği' },
        url: { type: 'string', description: 'Gidilecek adres' },
      },
      required: ['sekme', 'url'],
    },
  },
  {
    name: 'chrome_bekle',
    description: `Sekmede CSS seçicinin belirmesini ya da verilen süreyi bekler (en fazla 60 sn). ${UYARI}`,
    inputSchema: {
      type: 'object',
      properties: {
        sekme: { type: 'string', description: 'Sekme kimliği' },
        secici: { type: 'string', description: 'İsteğe bağlı CSS seçici' },
        ms: { type: 'number', description: 'Bekleme süresi (ms, en çok 60000)' },
      },
      required: ['sekme'],
    },
  },
  {
    name: 'chrome_metin',
    description: `Sekmenin ya da seçicinin innerText metnini okur (20.000 karakterde kesilir). ${UYARI}`,
    inputSchema: {
      type: 'object',
      properties: {
        sekme: { type: 'string', description: 'Sekme kimliği' },
        secici: { type: 'string', description: 'İsteğe bağlı CSS seçici' },
      },
      required: ['sekme'],
    },
  },
  {
    name: 'chrome_ekran',
    description: `Sekmenin PNG ekran görüntüsünü ~/.cihaz-koprusu/chrome/ekran/ altına yazar ve dosya yolunu döner; resim içeriği yalnız goster:true verilirse döner. ${UYARI}`,
    inputSchema: {
      type: 'object',
      properties: {
        sekme: { type: 'string', description: 'Sekme kimliği' },
        dosya: { type: 'string', description: 'İsteğe bağlı dosya adı ya da mutlak yol' },
        goster: { type: 'boolean', description: 'true ise PNG verisini yanıtta da döndürür' },
        tam: { type: 'boolean', description: 'true ise yalnız görünen alanı değil, kaydırınca görülen kısım dahil tüm sayfayı çeker (en çok 12000 px yükseklik). Kullanıcıya gösterilecek görsellerde kullan.' },
      },
      required: ['sekme'],
    },
  },
  {
    name: 'chrome_tikla',
    description: `Sekmede CSS seçiciye ya da (x, y) koordinatına gerçek fare olayıyla insan hızında tıklar. ${UYARI}`,
    inputSchema: {
      type: 'object',
      properties: {
        sekme: { type: 'string', description: 'Sekme kimliği' },
        secici: { type: 'string', description: 'Tıklanacak öğenin CSS seçicisi' },
        x: { type: 'number', description: 'Yatay koordinat (secici verilmezse)' },
        y: { type: 'number', description: 'Dikey koordinat (secici verilmezse)' },
      },
      required: ['sekme'],
    },
  },
  {
    name: 'chrome_yaz',
    description: `Sekmede seçiciyle bulunan alana gerçek giriş olayıyla insan hızında metin yazar (type=password alanları reddedilir). ${UYARI}`,
    inputSchema: {
      type: 'object',
      properties: {
        sekme: { type: 'string', description: 'Sekme kimliği' },
        secici: { type: 'string', description: 'Yazılacak alanın CSS seçicisi' },
        metin: { type: 'string', description: 'Yazılacak metin' },
        enter: { type: 'boolean', description: 'Yazdıktan sonra Enter tuşuna basılsın mı' },
      },
      required: ['sekme', 'secici', 'metin'],
    },
  },
  {
    name: 'chrome_js',
    description: `Sekmede JavaScript ifadesini çalıştırır (Runtime.evaluate, returnByValue) ve sonucu döner. ${UYARI}`,
    inputSchema: {
      type: 'object',
      properties: {
        sekme: { type: 'string', description: 'Sekme kimliği' },
        ifade: { type: 'string', description: 'Çalıştırılacak JS ifadesi' },
      },
      required: ['sekme', 'ifade'],
    },
  },
  {
    name: 'chrome_kapat',
    description: `Sekmeyi kapatır (kullanıcının kendi sekmesi yalnız eminim:true ile kapatılabilir). ${UYARI}`,
    inputSchema: {
      type: 'object',
      properties: {
        sekme: { type: 'string', description: 'Sekme kimliği' },
        eminim: { type: 'boolean', description: 'Kullanıcının kendi sekmesini kapatmak için true verilmeli' },
      },
      required: ['sekme'],
    },
  },
];

class ChromeIstemci {
  constructor(secenek = {}) {
    this.kopruDizini = secenek.kopruDizini || process.env.KOPRU_DIZIN || require('./kok').veriKoku();
    this.chromeDizini = secenek.chromeDizini || path.join(this.kopruDizini, 'chrome');
    this.soketYolu = secenek.soketYolu || varsayilanSoket(this.chromeDizini);
    this.anahtarYolu = secenek.anahtarYolu || path.join(this.chromeDizini, 'anahtar');
    this.anahtar = secenek.anahtar; // undefined ise dosyadan okunur
    this.model = secenek.model || process.env.BRIDG3_MODEL || 'bilinmeyen';
    this.soket = null;
    this.baglaniyor = null;
    this.sayac = 0;
    this.bekleyenler = new Map();
  }

  anahtarOku() {
    if (this.anahtar !== undefined) return this.anahtar;
    try { return fs.readFileSync(this.anahtarYolu, 'utf8').trim(); } catch { return ''; }
  }

  baglan() {
    if (this.soket && !this.soket.destroyed) return Promise.resolve(this.soket);
    if (this.baglaniyor) return this.baglaniyor;
    this.baglaniyor = new Promise((coz, reddet) => {
      const s = net.createConnection(this.soketYolu);
      let acildi = false;
      let tampon = '';
      s.on('connect', () => {
        acildi = true;
        this.soket = s;
        this.baglaniyor = null;
        coz(s);
      });
      s.on('data', parca => {
        tampon += parca;
        let i;
        while ((i = tampon.indexOf('\n')) >= 0) {
          const satir = tampon.slice(0, i).trim();
          tampon = tampon.slice(i + 1);
          if (!satir) continue;
          let m;
          try { m = JSON.parse(satir); } catch { continue; }
          if (m.id && this.bekleyenler.has(m.id)) {
            const b = this.bekleyenler.get(m.id);
            this.bekleyenler.delete(m.id);
            if (m.hata) b.reddet(new Error(m.hata));
            else b.coz(m.sonuc);
          }
        }
      });
      s.on('error', () => {
        if (!acildi) {
          this.baglaniyor = null;
          reddet(new Error(HATA_SERVIS_KAPALI));
        }
      });
      s.on('close', () => {
        if (this.soket === s) this.soket = null;
        for (const [, b] of this.bekleyenler) b.reddet(new Error(HATA_SERVIS_KAPALI));
        this.bekleyenler.clear();
      });
    });
    return this.baglaniyor;
  }

  async cagir(arac, arg = {}) {
    const s = await this.baglan();
    const id = ++this.sayac;
    const anahtar = this.anahtarOku();
    return new Promise((coz, reddet) => {
      this.bekleyenler.set(id, { coz, reddet });
      try {
        s.write(JSON.stringify({ id, anahtar, model: this.model, arac, arg }) + '\n');
      } catch {
        this.bekleyenler.delete(id);
        reddet(new Error(HATA_SERVIS_KAPALI));
      }
    });
  }

  kapat() {
    if (!this.soket) return Promise.resolve();
    const s = this.soket;
    this.soket = null;
    return new Promise(coz => {
      s.once('close', coz);
      try { s.end(); s.destroy(); } catch { coz(); }
    });
  }
}

let varsayilanIstemci = null;
function istemciAl(secenek) {
  if (secenek) return new ChromeIstemci(secenek);
  if (!varsayilanIstemci) varsayilanIstemci = new ChromeIstemci();
  return varsayilanIstemci;
}

async function calistir(ad, a = {}, istemci = istemciAl()) {
  if (!ARACLAR.some(x => x.name === ad)) throw new Error(`Bilinmeyen araç: ${ad}`);
  return istemci.cagir(ad, a);
}

const yaz = m => process.stdout.write(JSON.stringify(m) + '\n');

async function isle(m, yazici = yaz, istemci = istemciAl()) {
  if (m.id === undefined) return;
  const yanit = sonuc => yazici({ jsonrpc: '2.0', id: m.id, result: sonuc });
  switch (m.method) {
    case 'initialize':
      return yanit({
        protocolVersion: m.params?.protocolVersion || '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: SUNUCU_ADI, version: '0.1.1' },
      });
    case 'ping':
      return yanit({});
    case 'tools/list':
      return yanit({ tools: ARACLAR });
    case 'tools/call':
      try {
        const sonuc = await calistir(m.params.name, m.params.arguments || {}, istemci);
        const content = [{ type: 'text', text: JSON.stringify(sonuc, null, 2) }];
        if (m.params.name === 'chrome_ekran' && sonuc?.goster && sonuc?.data) {
          content.push({ type: 'image', data: sonuc.data, mimeType: sonuc.mimeType || 'image/png' });
        }
        return yanit({ content });
      } catch (e) {
        return yanit({ content: [{ type: 'text', text: `Hata: ${e.message}` }], isError: true });
      }
    default:
      return yazici({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `Yöntem yok: ${m.method}` } });
  }
}

if (require.main === module) {
  readline.createInterface({ input: process.stdin }).on('line', satir => {
    if (!satir.trim()) return;
    let m;
    try { m = JSON.parse(satir); } catch { return; }
    isle(m).catch(e => yaz({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: e.message } }));
  // İstemci (model) kapanınca süreç de kapanır; soket düşer, servis bu sürecin kilitlerini ve
  // açtığı sekmeleri temizler. Açık soket süreci tek başına ayakta tutmasın.
  }).on('close', () => process.exit(0));
}

module.exports = { SUNUCU_ADI, HATA_SERVIS_KAPALI, UYARI, ARACLAR, ChromeIstemci, calistir, isle };
