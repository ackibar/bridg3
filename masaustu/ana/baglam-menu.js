// Bağlam (sağ tık) menüsü şablonu: webContents 'context-menu' parametrelerini menü maddelerine dönüştürür.
// Saf modül (Electron Menu'ye doğrudan bağımlı değil; params -> şablon maddeleri).

const fs = require('fs');
const os = require('os');
const path = require('path');

const KABUK_KOMUTLARI = new Set([
  'npm', 'npx', 'pnpm', 'yarn', 'bun',
  'git', 'node', 'deno', 'python', 'python3', 'pip', 'pip3', 'ruby', 'gem',
  'cargo', 'rustc', 'go', 'docker', 'docker-compose', 'podman', 'kubectl',
  'wrangler', 'brew', 'apt', 'apt-get', 'dnf', 'yum', 'pacman',
  'cd', 'ls', 'pwd', 'cat', 'mkdir', 'rm', 'cp', 'mv', 'touch', 'echo',
  'curl', 'wget', 'grep', 'egrep', 'rg', 'ag', 'find', 'sed', 'awk',
  'export', 'source', 'ssh', 'scp', 'rsync', 'sudo', 'kill', 'killall', 'ps',
  'tar', 'zip', 'unzip', 'gzip', 'gunzip',
  'make', 'cmake', 'code', 'open', 'which', 'where', 'head', 'tail', 'less', 'more',
  'chmod', 'chown', 'df', 'du', 'uname', 'env', 'top', 'htop', 'tree',
  'zsh', 'bash', 'sh', 'powershell', 'pwsh', 'cmd',
  'claude', 'codex', 'gemini', 'kopru', 'ffmpeg', 'ffprobe', 'magick',
]);

function yolGenislet(yol) {
  if (typeof yol !== 'string') return '';
  let y = yol.trim();
  if ((y.startsWith('"') && y.endsWith('"')) || (y.startsWith("'") && y.endsWith("'")) || (y.startsWith('`') && y.endsWith('`'))) {
    y = y.slice(1, -1).trim();
  }
  if (y === '~') return os.homedir();
  if (y.startsWith('~/') || y.startsWith('~\\')) return path.join(os.homedir(), y.slice(2));
  return y;
}

function yolMu(secim, { dosyaVarMi, platform = process.platform } = {}) {
  if (!secim || typeof secim !== 'string') return false;
  if (secim.includes('\n') || secim.includes('\r')) return false;
  const y = yolGenislet(secim);
  if (!y || y.length > 500) return false;
  if (/^https?:\/\//i.test(y)) return false;
  const yolBenzeri = y.startsWith('~') || y.startsWith('/') || y.startsWith('.') ||
    (platform === 'win32' && /^[a-zA-Z]:[/\\]/.test(y)) ||
    y.includes('/') || y.includes('\\') ||
    /\.[a-zA-Z0-9_-]{1,10}$/.test(y);
  if (!yolBenzeri) return false;
  const denetle = dosyaVarMi || (p => {
    try {
      const tam = path.isAbsolute(p) ? p : path.resolve(p);
      return fs.existsSync(tam);
    } catch {
      return false;
    }
  });
  return Boolean(denetle(y));
}

function temizKomut(metin) {
  if (!metin || typeof metin !== 'string') return '';
  return metin.trim().replace(/^\s*(?:\$|PS [^>]*>|PS>|%|>)\s+/, '').trim();
}

function komutMu(secim) {
  if (!secim || typeof secim !== 'string') return false;
  if (secim.includes('\n') || secim.includes('\r')) return false;
  const k = temizKomut(secim);
  if (!k || k.length > 500) return false;
  if (/^https?:\/\//i.test(k)) return false;
  const m = k.match(/^([a-zA-Z0-9_.-]+)/);
  if (!m) return false;
  const ilk = m[1].toLowerCase();
  if (KABUK_KOMUTLARI.has(ilk)) return true;
  if (k.startsWith('./') || k.startsWith('../') || k.startsWith('~/') || /^\/(?:bin|usr|opt|etc)\//.test(k)) return true;
  if (/\s(?:\|{1,2}|&&|;)\s/.test(k)) return true;
  if (/^[a-zA-Z0-9_.-]+\s+-[a-zA-Z0-9-]/.test(k)) return true;
  return false;
}

function urlMu(metin) {
  if (!metin || typeof metin !== 'string') return false;
  if (metin.includes('\n') || metin.includes('\r')) return false;
  const t = metin.trim();
  if (!t || /\s/.test(t)) return false;
  return /^https?:\/\/[^\s]+$/i.test(t);
}

function menuGerekiyorMu(olay) {
  if (!olay) return true;
  if (olay.defaultPrevented) return false;
  return true;
}

function baglamMenuSablonu(params = {}, secenekler = {}) {
  const { t, platform = process.platform, dosyaVarMi, eylem = {} } = secenekler;
  const tr = (k, o) => (t ? t(k, o) : k);
  const maddeler = [];

  const secim = (params.selectionText || '').trim();
  const linkUrl = params.linkURL && /^https?:\/\//i.test(params.linkURL) ? params.linkURL : '';
  const gorselMi = params.mediaType === 'image' || params.hasImageContents === true || (Boolean(params.srcURL) && !secim);

  if (params.isEditable) {
    const ef = params.editFlags || {};
    maddeler.push(
      { role: 'undo', label: tr('masaustu.menu.geri_al'), enabled: Boolean(ef.canUndo) },
      { role: 'redo', label: tr('masaustu.menu.yinele'), enabled: Boolean(ef.canRedo) },
      { type: 'separator' },
      { role: 'cut', label: tr('masaustu.menu.kes'), enabled: Boolean(ef.canCut) },
      { role: 'copy', label: tr('masaustu.menu.kopyala'), enabled: Boolean(ef.canCopy) },
      { role: 'paste', label: tr('masaustu.menu.yapistir'), enabled: Boolean(ef.canPaste) },
      { role: 'selectAll', label: tr('masaustu.menu.tumunu_sec'), enabled: Boolean(ef.canSelectAll) },
    );
  } else if (gorselMi) {
    maddeler.push(
      { label: tr('masaustu.baglam.gorseli_kopyala'), click: () => eylem.gorseliKopyala?.(params.x, params.y, params.srcURL) },
      { label: tr('masaustu.baglam.gorseli_kaydet'), click: () => eylem.gorseliFarkliKaydet?.(params.srcURL) },
    );
  } else if (linkUrl && !secim) {
    maddeler.push(
      { label: tr('masaustu.baglam.tarayicida_ac'), click: () => eylem.tarayicidaAc?.(linkUrl) },
      { label: tr('masaustu.baglam.baglantiyi_kopyala'), click: () => eylem.baglantiKopyala?.(linkUrl) },
    );
  } else if (secim) {
    const urlHedef = linkUrl || (urlMu(secim) ? secim : '');
    const yolHedef = !urlHedef && yolMu(secim, { dosyaVarMi, platform });
    const komutHedef = !urlHedef && !yolHedef && komutMu(secim);

    if (urlHedef) {
      maddeler.push(
        { label: tr('masaustu.baglam.tarayicida_ac'), click: () => eylem.tarayicidaAc?.(urlHedef) },
        { label: tr('masaustu.baglam.baglantiyi_kopyala'), click: () => eylem.baglantiKopyala?.(urlHedef) },
        { label: tr('masaustu.baglam.yeni_sohbette_sor'), click: () => eylem.yeniSohbetteSor?.(secim) },
        { label: tr('masaustu.baglam.googleda_ara'), click: () => eylem.googledaAra?.(secim) },
      );
    } else if (yolHedef) {
      const gosterEtiketi = platform === 'darwin' ? tr('masaustu.baglam.finderda_goster') : tr('masaustu.baglam.klasorde_goster');
      maddeler.push(
        { label: gosterEtiketi, click: () => eylem.finderdanGoster?.(yolGenislet(secim)) },
        { label: tr('masaustu.baglam.varsayilan_uygulamayla_ac'), click: () => eylem.varsayilanUygulamaylaAc?.(yolGenislet(secim)) },
        { label: tr('masaustu.baglam.yolu_kopyala'), click: () => eylem.yoluKopyala?.(secim) },
        { label: tr('masaustu.baglam.yeni_sohbette_sor'), click: () => eylem.yeniSohbetteSor?.(secim) },
      );
    } else if (komutHedef) {
      const komut = temizKomut(secim);
      maddeler.push(
        { label: tr('masaustu.baglam.terminalde_calistir'), click: () => eylem.terminaldeYaz?.(komut) },
        { role: 'copy', label: tr('masaustu.menu.kopyala'), click: () => eylem.panoKopyala?.(secim) },
        { label: tr('masaustu.baglam.yeni_sohbette_sor'), click: () => eylem.yeniSohbetteSor?.(secim) },
        { label: tr('masaustu.baglam.googleda_ara'), click: () => eylem.googledaAra?.(secim) },
      );
    } else {
      maddeler.push(
        { role: 'copy', label: tr('masaustu.menu.kopyala'), click: () => eylem.panoKopyala?.(secim) },
        { label: tr('masaustu.baglam.yeni_sohbette_sor'), click: () => eylem.yeniSohbetteSor?.(secim) },
        { label: tr('masaustu.baglam.googleda_ara'), click: () => eylem.googledaAra?.(secim) },
      );
    }
  }

  if (maddeler.length > 0) maddeler.push({ type: 'separator' });
  maddeler.push({
    label: tr('masaustu.menu.yenile'),
    accelerator: 'CmdOrCtrl+R',
    click: () => eylem.yenile?.(),
  });

  return maddeler;
}

module.exports = {
  KABUK_KOMUTLARI,
  yolGenislet,
  yolMu,
  temizKomut,
  komutMu,
  urlMu,
  menuGerekiyorMu,
  baglamMenuSablonu,
};
