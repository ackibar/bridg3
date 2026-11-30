'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const calistir = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const yoluCoz = p => path.resolve(String(p).replace(/^~(?=\/)/, os.homedir()));
const evKisa = p => { const rel = path.relative(os.homedir(), p); return rel.startsWith('..') ? p : `~/${rel}`; };
const gercekYol = p => { const tam = yoluCoz(p); try { return fs.realpathSync.native(tam); } catch { return tam; } };

const VARSAYILAN_T = (key, p = {}) => ({
  'makine.havuz.temizle_kaldirildi': `Kaldırıldı: ${p.yol} (dal ${p.dal})`,
  'makine.havuz.temizle_kuru': `Kuru: kaldırılacak ${p.yol} (dal ${p.dal})`,
  'makine.havuz.temizle_atlandi': `Atlandı: ${p.yol} (dal ${p.dal}) — ${p.neden}`,
  'makine.havuz.temizle_ozet': `${p.temizlenen} kaldırıldı, ${p.atlanan} atlandı.`,
  'makine.havuz.temizle_ozet_kuru': `${p.temizlenen} kaldırılacak, ${p.atlanan} atlandı.`,
  'makine.havuz.temizle_yok': 'Temizlenecek çalışma klasörü yok.',
  'makine.havuz.temizle_canli': 'canlı dal',
  'makine.havuz.temizle_detached': 'dal yok (detached)',
  'makine.havuz.temizle_kirli': `kirli: ${p.liste}`,
  'makine.havuz.temizle_birlesmemis': 'canlı dala birleşmemiş',
  'makine.havuz.temizle_gorev': `havuzda ${p.durum} görev: ${p.id}`,
  'makine.havuz.temizle_hata': `kaldırılamadı: ${p.neden}`,
  'makine.havuz.temizle_canli_yok': `Canlı dal bulunamadı: ${p.dal}`,
  'makine.havuz.temizle_dal_kaldi': `Klasör kaldırıldı, dal kaldı: ${p.dal} (${p.neden})`,
}[key]);

function canliDal(kok, runner) {
  const ad = path.basename(kok);
  if (ad === 'cihaz-koprusu') return 'havuz-duzelt';
  if (ad === '3d-istasyon') return 'main';
  return runner(['branch', '--show-current'], kok).trim();
}

function worktreeListesi(kok, runner) {
  const metin = runner(['worktree', 'list', '--porcelain'], kok);
  return metin.split(/\r?\n\r?\n/).map(blok => {
    const satirlar = blok.split(/\r?\n/);
    const yol = (satirlar.find(s => s.startsWith('worktree ')) || '').slice('worktree '.length);
    if (!yol) return null;
    const dalSatiri = satirlar.find(s => s.startsWith('branch '));
    return {
      yol: gercekYol(yol),
      dal: dalSatiri ? dalSatiri.slice('branch '.length).replace(/^refs\/heads\//, '') : null,
      detached: satirlar.includes('detached'),
      cikis: satirlar.includes('bare'),
    };
  }).filter(Boolean);
}

// opencode.json dışındaki her değişiklik "kirli" sayılır. Yalnız opencode.json değişmişse worktree remove --force kullanılır.
function kirliSatirlar(yol, runner) {
  const metin = runner(['status', '--porcelain'], yol);
  if (!metin.trim()) return { degisiklik: [], opencode: false };
  const yollar = metin.split(/\r?\n/).filter(Boolean)
    .map(s => s.slice(3).trim().split(' -> ').pop().replace(/^"|"$/g, ''));
  const digerleri = yollar.filter(y => y !== 'opencode.json');
  return { degisiklik: digerleri, opencode: digerleri.length < yollar.length };
}

// Dalın canlı dala birleştiğini deponun HEAD'inden bağımsız doğrular.
function canliyaBirlesik(kok, dal, ad, runner) {
  const metin = runner(['branch', '--merged', `refs/heads/${dal}`, '--format=%(refname:short)'], kok);
  return new Set(metin.split(/\r?\n/).map(s => s.trim()).filter(Boolean)).has(ad);
}

function projeEsit(kayitProje, yol) {
  if (!kayitProje) return false;
  try { return gercekYol(kayitProje) === yol; } catch { return false; }
}

function gorevVarMi(kayitlar, yol, dal) {
  const dalDeseni = new RegExp(`\\(dal\\s+${String(dal).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`);
  return (kayitlar || []).find(k => {
    if (!['bekliyor', 'gonderildi'].includes(k.durum)) return false;
    if (k.proje) return projeEsit(k.proje, yol);
    return dalDeseni.test(String(k.metin || ''));
  });
}

function temizle({ depo, kuru = false, kayitlar = [], runner = calistir, t = VARSAYILAN_T } = {}) {
  const kok = gercekYol(depo || '~/cihaz-koprusu');
  const dal = canliDal(kok, runner);
  let dalVar = false;
  if (dal) {
    try { dalVar = Boolean(runner(['rev-parse', '--verify', `refs/heads/${dal}`], kok).trim()); } catch {}
  }
  if (!dalVar) throw new Error(t('makine.havuz.temizle_canli_yok', { dal: dal || '?' }));
  const sonuc = [], temizlenen = [], atlanan = [];
  for (const w of worktreeListesi(kok, runner)) {
    if (w.yol === kok || w.cikis) continue;
    if (w.yol.split(path.sep).join('/').includes('/.claude/worktrees/')) continue;
    const nedenler = [];
    if (!w.dal) nedenler.push(t('makine.havuz.temizle_detached'));
    else if (w.dal === dal) nedenler.push(t('makine.havuz.temizle_canli'));
    if (w.dal && w.dal !== dal) {
      const gorev = gorevVarMi(kayitlar, w.yol, w.dal);
      if (gorev) nedenler.push(t('makine.havuz.temizle_gorev', { durum: gorev.durum, id: gorev.id.slice(0, 8) }));
      const kirli = kirliSatirlar(w.yol, runner);
      if (kirli.degisiklik.length) nedenler.push(t('makine.havuz.temizle_kirli', { liste: kirli.degisiklik.slice(0, 3).join(', ') }));
      let birlesik = false;
      try { runner(['merge-base', '--is-ancestor', `refs/heads/${w.dal}`, `refs/heads/${dal}`], kok); birlesik = true; } catch {}
      if (!birlesik) nedenler.push(t('makine.havuz.temizle_birlesmemis'));
      if (!nedenler.length) {
        if (kuru) {
          temizlenen.push(w); sonuc.push(t('makine.havuz.temizle_kuru', { yol: evKisa(w.yol), dal: w.dal }));
        } else {
          try {
            runner(['worktree', 'remove', ...(kirli.opencode ? ['--force'] : []), w.yol], kok);
          } catch (e) {
            atlanan.push(w);
            sonuc.push(t('makine.havuz.temizle_atlandi', { yol: evKisa(w.yol), dal: w.dal,
              neden: t('makine.havuz.temizle_hata', { neden: String(e.stderr || e.message || e).split(/\r?\n/)[0] }) }));
            continue;
          }
          let dalSilindi = false, dalNedeni = '';
          try {
            if (!canliyaBirlesik(kok, dal, w.dal, runner)) dalNedeni = t('makine.havuz.temizle_birlesmemis');
            else { runner(['branch', '-D', w.dal], kok); dalSilindi = true; }
          } catch (e) {
            dalNedeni = String(e.stderr || e.message || e).split(/\r?\n/)[0];
          }
          if (dalSilindi) {
            temizlenen.push(w); sonuc.push(t('makine.havuz.temizle_kaldirildi', { yol: evKisa(w.yol), dal: w.dal }));
          } else {
            atlanan.push(w); sonuc.push(t('makine.havuz.temizle_dal_kaldi', { dal: w.dal, neden: dalNedeni }));
          }
        }
        continue;
      }
    }
    if (!nedenler.length) continue;
    atlanan.push(w);
    sonuc.push(t('makine.havuz.temizle_atlandi', { yol: evKisa(w.yol), dal: w.dal || '-', neden: nedenler.join('; ') }));
  }
  if (!sonuc.length) sonuc.push(t('makine.havuz.temizle_yok'));
  else sonuc.push(t(kuru ? 'makine.havuz.temizle_ozet_kuru' : 'makine.havuz.temizle_ozet',
    { temizlenen: temizlenen.length, atlanan: atlanan.length }));
  return { kuru, canli: dal, temizlenen, atlanan, sonuc };
}

module.exports = { temizle, worktreeListesi, kirliSatirlar, gorevVarMi, canliDal, VARSAYILAN_T };
