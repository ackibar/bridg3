// Tezgâh fatura fişi: ~/Desktop'taki GİB faturalarını mevcut yerel betiklerle işler.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { t } = require('./dil');

const BETIKLER = path.join(os.homedir(), 'fatura-termal');
const PYTHON = path.join(BETIKLER, 'venv', 'bin', 'python');
const DOSYA = /^AC\d{14}\.pdf$/;
const ciktiOku = s => String(s || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
function faturaFis({ masaustu = path.join(os.homedir(), 'Desktop'), betikler = BETIKLER, python = PYTHON, fsMod = fs, exec = execFile, tarih = () => new Date() } = {}) {
  const guvenliYol = ad => { if (typeof ad !== 'string' || !DOSYA.test(ad)) throw new Error(t('masaustu.tezgah.fis_gecersiz')); return path.join(masaustu, ad); };
  function listele() {
    return fsMod.readdirSync(masaustu, { withFileTypes: true }).filter(d => d.isFile() && DOSYA.test(d.name)).map(d => {
      const st = fsMod.statSync(path.join(masaustu, d.name));
      return { ad: d.name, tarih: st.mtime.toISOString(), boyut: st.size };
    }).sort((a, b) => b.tarih.localeCompare(a.tarih));
  }
  function calistir(betik, args) {
    return new Promise((resolve, reject) => exec(python, [path.join(betikler, betik), ...args], { timeout: 60000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
      const satirlar = ciktiOku(stdout);
      if (err) { err.stdout = satirlar; err.stderr = ciktiOku(stderr); reject(err); } else resolve(satirlar);
    }));
  }
  function taslakAt(cikti) {
    if (!fsMod.existsSync(cikti)) return;
    const cop = path.join(os.homedir(), '.Trash');
    fsMod.mkdirSync(cop, { recursive: true });
    const hedef = path.join(cop, `${path.basename(cikti, '.pdf')}-${Date.now()}.pdf`);
    fsMod.renameSync(cikti, hedef);
  }
  return {
    listele,
    async fisYap(ad) {
      const giris = guvenliYol(ad), satirlar = await calistir('termal.py', [giris]);
      const taslak = satirlar.some(s => /TASLAKTIR|taslak olabilir/i.test(s));
      const cikti = path.join(masaustu, `${ad.slice(0, -4)}-termal-55mm.pdf`);
      if (taslak) taslakAt(cikti);
      return { cikti: taslak ? null : cikti, satirlar, taslak };
    },
    async birlesik(ogeler) {
      if (!Array.isArray(ogeler) || !ogeler.length) throw new Error(t('masaustu.tezgah.fis_secim_yok'));
      const args = [];
      for (const o of ogeler) {
        args.push(guvenliYol(o.ad), String(o.urun || ''), String(o.firma || ''), String(o.kod || ''));
      }
      const cikti = path.join(masaustu, `birlesik-${tarih().toISOString().slice(0, 10)}-55mm.pdf`);
      const satirlar = await calistir('birlesik.py', [cikti, ...args]);
      const taslak = satirlar.some(s => /TASLAKTIR|taslak olabilir/i.test(s));
      if (taslak) taslakAt(cikti);
      return { cikti: taslak ? null : cikti, satirlar, taslak };
    },
  };
}
module.exports = { faturaFis, DOSYA };
