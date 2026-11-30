// Önbellek Bekçisi durumu (yalnız OKUR): ~/.claude/onbellek-bekcisi/ içinde bekçi kancalarının yazdığı dosyalardan
// "son bekçi uyarısı" çıkarılır. Bekçiye yazılmaz, bekçi tarafında değişiklik gerekmez.
//   sayac.jsonl  — her engellemede { t, bekci: 'yazma' | 'gorsel' | 'sessiz', oturum } satırı (hooks/bekci.js)
//   <oturum>.soguk — soğumuş önbellekte ilk istemi durdurunca yazılır; dosya zamanı uyarı zamanıdır (hooks/soguk-uyari.js)
// Döner: { sonUyari: { tur: 'yazma' | 'gorsel' | 'sessiz' | 'diger' | 'soguk', t, oturum } | null }.
// Bağlam boyutu ve önbellek sıcak/soğuk bilgisi zaten baglam-izle.js listesindedir; arayüz ikisini birleştirir.

const fs = require('fs');
const os = require('os');
const path = require('path');

const SAYAC_OKU = 64 * 1024; // dosyanın yalnız son parçası okunur (sayac.jsonl zamanla büyür)
const BILINEN = new Set(['yazma', 'gorsel', 'sessiz']);

function varsayilanDizin() {
  return path.join(process.env.BEKCI_CLAUDE_DIR || path.join(os.homedir(), '.claude'), 'onbellek-bekcisi');
}

// Dosyanın son satırı (boş ve bozuk satırlar atlanır); okunamazsa null.
function sonSayacSatiri(dosya, fsMod) {
  let fd;
  try {
    const st = fsMod.statSync(dosya);
    const boy = Math.min(st.size, SAYAC_OKU);
    if (!boy) return null;
    fd = fsMod.openSync(dosya, 'r');
    const buf = Buffer.alloc(boy);
    fsMod.readSync(fd, buf, 0, boy, st.size - boy);
    const satirlar = buf.toString('utf8').split('\n');
    for (let i = satirlar.length - 1; i >= 0; i--) {
      try {
        const o = JSON.parse(satirlar[i]);
        if (o && Number.isFinite(o.t) && o.bekci) return o;
      } catch {}
    }
  } catch {}
  finally { if (fd !== undefined) try { fsMod.closeSync(fd); } catch {} }
  return null;
}

function sonSoguk(dizin, fsMod) {
  let en = null;
  try {
    for (const f of fsMod.readdirSync(dizin)) {
      if (!f.endsWith('.soguk')) continue;
      let m;
      try { m = fsMod.statSync(path.join(dizin, f)).mtimeMs; } catch { continue; }
      if (!en || m > en.t) en = { t: m, oturum: f.slice(0, -6) };
    }
  } catch {}
  return en;
}

function durumOku({ dizin = varsayilanDizin(), fsMod = fs } = {}) {
  const sayac = sonSayacSatiri(path.join(dizin, 'sayac.jsonl'), fsMod);
  const soguk = sonSoguk(dizin, fsMod);
  const adaylar = [];
  if (sayac) adaylar.push({ tur: BILINEN.has(sayac.bekci) ? sayac.bekci : 'diger', t: sayac.t, oturum: sayac.oturum || null });
  if (soguk) adaylar.push({ tur: 'soguk', t: soguk.t, oturum: soguk.oturum });
  adaylar.sort((a, b) => b.t - a.t);
  return { sonUyari: adaylar[0] || null };
}

module.exports = { durumOku, sonSayacSatiri, sonSoguk };
