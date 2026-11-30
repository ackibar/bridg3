// Açık projedeki yarım işi öbür cihaza taşıma (git deposuysa): çalışma klasörüne ve geçerli dala dokunmadan, geçici bir
// index ile bütün değişiklikler (izlenmeyen dosyalar dahil, .gitignore'a uyarak) tek bir 'wip' commit'ine yazılır ve
// wip/<makine> dalına itilir. Hep Drive'daki çıplak depoya (uzak depo kullanılmaz): <kd>/git/<proje>.git.
// Değişiklik yoksa (ağaç son wip ile aynıysa) hiçbir şey yapılmaz.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

function gitCalistir(arg, { cwd, env } = {}) {
  return new Promise(tamam => {
    execFile('git', arg, { cwd, env: { ...process.env, ...env }, windowsHide: true, timeout: 60000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' },
      (h, out, err) => tamam({ kod: h ? (typeof h.code === 'number' ? h.code : 1) : 0, cikti: String(out || '').trim(), hata: String(err || '').trim() }));
  });
}

const dalAdi = makine => `wip/${String(makine || 'cihaz').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'cihaz'}`;

async function kokBul(cwd, git = gitCalistir) {
  const r = await git(['rev-parse', '--show-toplevel'], { cwd });
  return r.kod === 0 && r.cikti ? r.cikti : null;
}

// o: { cwd, makine, kd (Drive kullanıcı dizini), git, sonAgac (önceki wip ağacı), simdi }.
// Döner: null (git değil) | { degisiklikYok: true, agac } | { dal, uzak, sha, agac }.
// uzakHazirla(uzak) → Promise<boolean>: çıplak depo var mı (yoksa klasörü açar); verilirse Drive'a eşzamanlı fs çağrısı yapılmaz.
async function wipKaydet({ cwd, makine, kd, git = gitCalistir, sonAgac = null, simdi = Date.now(), uzakHazirla = null, fsx = fs }) {
  const kok = await kokBul(cwd, git);
  if (!kok) return null;
  const gecici = path.join(os.tmpdir(), `bridg3-wip-${process.pid}-${simdi}.index`);
  const env = { GIT_INDEX_FILE: gecici };
  try {
    const bas = await git(['rev-parse', '--verify', '-q', 'HEAD'], { cwd: kok });
    const ebeveyn = bas.kod === 0 && bas.cikti ? bas.cikti : null;
    if (ebeveyn) { const r = await git(['read-tree', 'HEAD'], { cwd: kok, env }); if (r.kod) throw new Error(r.hata); }
    const ek = await git(['add', '-A'], { cwd: kok, env });
    if (ek.kod) throw new Error(ek.hata);
    const agac = (await git(['write-tree'], { cwd: kok, env })).cikti;
    if (!agac) throw new Error('write-tree');
    const basAgac = ebeveyn ? (await git(['rev-parse', `${ebeveyn}^{tree}`], { cwd: kok })).cikti : null;
    if (agac === sonAgac || agac === basAgac) return { degisiklikYok: true, agac };
    const mesaj = `wip: ${makine || 'cihaz'} ${new Date(simdi).toISOString()}`;
    const c = await git(['commit-tree', agac, ...(ebeveyn ? ['-p', ebeveyn] : []), '-m', mesaj], {
      cwd: kok, env: { GIT_AUTHOR_NAME: 'Bridg3', GIT_AUTHOR_EMAIL: 'bridg3@yerel', GIT_COMMITTER_NAME: 'Bridg3', GIT_COMMITTER_EMAIL: 'bridg3@yerel' },
    });
    if (c.kod || !c.cikti) throw new Error(c.hata || 'commit-tree');
    const sha = c.cikti;
    const dal = dalAdi(makine);
    // Hep Drive'daki çıplak depoya; GitHub'a (origin) hiç gitmez.
    if (!kd) throw new Error('no-drive');
    const uzak = path.join(kd, 'git', `${path.basename(kok)}.git`);
    const var_ = uzakHazirla ? await uzakHazirla(uzak) : (() => { const v = fsx.existsSync(path.join(uzak, 'HEAD')); if (!v) fsx.mkdirSync(uzak, { recursive: true }); return v; })();
    if (!var_) {
      const i = await git(['init', '--bare', '-q', uzak], { cwd: kok });
      if (i.kod) throw new Error(i.hata);
    }
    const it = await git(['push', '-q', '--force', uzak, `${sha}:refs/heads/${dal}`], { cwd: kok });
    if (it.kod) return { dal, uzak, sha, agac, itilemedi: it.hata.split('\n').pop() || 'push' };
    return { dal, uzak, sha, agac };
  } finally {
    try { fsx.unlinkSync(gecici); } catch {}
  }
}

module.exports = { wipKaydet, dalAdi, kokBul, gitCalistir };
