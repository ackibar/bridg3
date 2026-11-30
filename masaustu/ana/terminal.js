// Terminal sekmeleri: node-pty ile "Bu makine" (PowerShell / zsh) ve SSH hedefleri.
// Yanıttaki kod bloğundan gelen komut, ancak kullanıcı onay penceresinde komutu görüp kabul edince
// terminale yazılır (komutCalistir). Onay ana süreçte sorulur: arayüz onayı atlayamaz.

const os = require('os');
const { t } = require('./dil');

const AZAMI_KOMUT = 10000;
const SSH_HEDEFI = /^[\w.@-]{1,100}$/;

// Hedef listesi: "Bu makine" her zaman başta; SSH hedefleri ayardan ({ ad, ssh }).
function hedefler(ssh = []) {
  const yerel = { id: 'yerel', ad: t('masaustu.bu_makine'), tur: 'yerel' };
  const liste = [yerel];
  for (const h of ssh || []) {
    if (!h || !SSH_HEDEFI.test(String(h.ssh || ''))) continue;
    const id = `ssh:${h.ssh}`;
    if (!liste.some(x => x.id === id)) liste.push({ id, ad: String(h.ad || h.ssh).slice(0, 40), tur: 'ssh', ssh: h.ssh });
  }
  return liste;
}

// Sekmenin açacağı kabuk. platform/ortam test için verilebilir.
function kabuk(hedef, platform = process.platform, ortam = process.env) {
  if (hedef.tur === 'ssh') {
    if (!SSH_HEDEFI.test(hedef.ssh)) throw new Error(t('masaustu.hata.ssh_gecersiz'));
    return { dosya: platform === 'win32' ? 'ssh.exe' : 'ssh', arg: [hedef.ssh] };
  }
  if (platform === 'win32') return { dosya: 'powershell.exe', arg: ['-NoLogo'] };
  return { dosya: ortam.SHELL || (platform === 'darwin' ? '/bin/zsh' : '/bin/bash'), arg: ['-l'] };
}

// Kod bloğundaki metni terminale yazılacak hale getirir: satır sonları düzelir, baştaki "$ " ya da
// "PS> " istem işaretleri atılır, boş satırlar düşer. Boş ya da çok uzunsa hata.
function komutHazirla(metin) {
  const satirlar = String(metin ?? '').replace(/\r\n?/g, '\n').split('\n')
    .map(s => s.replace(/^\s*(?:\$|PS [^>]*>|PS>|%|>)\s+/, '').replace(/\s+$/, ''))
    .filter(s => s.trim());
  const komut = satirlar.join('\n');
  if (!komut) throw new Error(t('masaustu.terminal.komut_bos'));
  if (komut.length > AZAMI_KOMUT) throw new Error(t('masaustu.terminal.komut_uzun'));
  // Denetim karakterleri (ESC dahil) terminali yönetebilir: kod bloğundan gelmemeli.
  if (/[\x00-\x08\x0b-\x1f\x7f]/.test(komut)) throw new Error(t('masaustu.terminal.denetim_karakteri'));
  return komut;
}

// Onaylı çalıştırma. sor(komut, sekmeAdi) → Promise<boolean> (ana süreçte onay penceresi).
// yaz(veri): sekmenin pty'sine yazar. Döner: { calisti, komut } ya da { calisti: false, neden }.
async function komutCalistir({ metin, sekmeAdi, sor, yaz }) {
  let komut;
  try { komut = komutHazirla(metin); } catch (e) { return { calisti: false, neden: e.message }; }
  if (!(await sor(komut, sekmeAdi))) return { calisti: false, neden: 'iptal' };
  yaz(komut.split('\n').join('\r') + '\r');
  return { calisti: true, komut };
}

class Terminaller {
  constructor({ pty, olay }) {
    this.pty = pty; // node-pty modülü (test için sahte verilebilir)
    this.olay = olay; // (sekme, tur, veri)
    this.sekmeler = new Map();
    this.sayac = 0;
  }

  ac(hedef, { cols = 100, rows = 24 } = {}) {
    const { dosya, arg } = kabuk(hedef);
    const id = `t${++this.sayac}`;
    const p = this.pty.spawn(dosya, arg, { name: 'xterm-256color', cols, rows, cwd: os.homedir(), env: { ...process.env, TERM: 'xterm-256color' } });
    this.sekmeler.set(id, { id, p, hedef });
    p.onData(v => this.olay(id, 'veri', v));
    p.onExit(({ exitCode }) => { this.sekmeler.delete(id); this.olay(id, 'kapandi', exitCode); });
    return { id, ad: hedef.ad };
  }

  yaz(id, veri) { this.sekmeler.get(id)?.p.write(String(veri)); }
  boyut(id, cols, rows) { if (cols > 0 && rows > 0) try { this.sekmeler.get(id)?.p.resize(cols, rows); } catch {} }
  kapat(id) { const s = this.sekmeler.get(id); if (s) { try { s.p.kill(); } catch {} this.sekmeler.delete(id); } }
  hepsiniKapat() { for (const id of [...this.sekmeler.keys()]) this.kapat(id); }
  ad(id) { return this.sekmeler.get(id)?.hedef.ad || ''; }
}

module.exports = { hedefler, kabuk, komutHazirla, komutCalistir, Terminaller, SSH_HEDEFI };
