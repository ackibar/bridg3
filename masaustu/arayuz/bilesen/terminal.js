// Sohbetin altındaki terminal paneli: xterm.js + (ana süreçte) node-pty, sekmeli.
// Sekmeler: "Bu makine" ve ayardaki SSH hedefleri. Kod bloğundan gelen komut çalistir() ile
// etkin sekmeye gider; ana süreç önce onay penceresinde komutu gösterir.

import { Terminal } from '/modul/@xterm/xterm/lib/xterm.mjs';
import { FitAddon } from '/modul/@xterm/addon-fit/lib/addon-fit.mjs';
import { esc, simge, hataBildir } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

const TEMA = { background: '#070708', foreground: '#B8B8BE', cursor: '#4C8DFF', cursorAccent: '#070708', selectionBackground: '#4C8DFF55',
  black: '#151517', red: '#C2353B', green: '#3FB97A', yellow: '#FF7A59', blue: '#4C8DFF', magenta: '#FFB39E', cyan: '#7FB0FF', white: '#CFCFD4',
  brightBlack: '#8A8A92', brightRed: '#F2A3A3', brightGreen: '#8FD9B0', brightYellow: '#FFB39E', brightBlue: '#7FB0FF', brightMagenta: '#FFB39E', brightCyan: '#B3D0FF', brightWhite: '#EDEDEF' };

export function terminalPaneli(kok, u, { kapandi } = {}) {
  const sekmeler = []; // { id, ad, term, fit, kap, bitti }
  let etkin = null, hedefler = [];

  kok.className = 'terminal';
  kok.innerHTML = `<div class="tutamak" title="${esc(t('masaustu.terminal.boyutlandir'))}"></div>
    <div class="sekmeler" role="tablist"></div>
    <div class="terminal-govde"></div>`;
  const serit = kok.querySelector('.sekmeler'), govde = kok.querySelector('.terminal-govde');

  u.kopru.onTerminal((id, tur, v) => {
    const s = sekmeler.find(x => x.id === id);
    if (!s) return;
    if (tur === 'veri') s.term.write(v);
    if (tur === 'kapandi') { s.bitti = true; s.term.write(`\r\n\x1b[90m[${t('masaustu.terminal.kapandi')}${v ? ` · ${t('masaustu.terminal.kod', { kod: v })}` : ''}]\x1b[0m\r\n`); seritCiz(); }
  });

  function seritCiz() {
    serit.innerHTML = `${sekmeler.map(s => `<button type="button" role="tab" class="${s === etkin ? 'secili' : ''}" data-sekme="${s.id}">${esc(s.ad)}${s.bitti ? ` · ${t('ortak.kapali')}` : ''}
      <span class="kapat-s" data-kapat="${s.id}" title="${esc(t('ortak.kapat'))}">${simge('kapat', 12)}</span></button>`).join('')}
      <button type="button" id="yeniSekme" title="${esc(t('masaustu.terminal.yeni_sekme'))}">${simge('arti', 14)}</button>
      <button type="button" class="sag" id="gizle">${t('masaustu.terminal.gizle')}</button>`;
    serit.querySelectorAll('[data-sekme]').forEach(b => b.onclick = e => {
      if (e.target.closest('[data-kapat]')) return kapat(sekmeler.find(s => s.id === e.target.closest('[data-kapat]').dataset.kapat));
      sec(sekmeler.find(s => s.id === b.dataset.sekme));
    });
    serit.querySelector('#yeniSekme').onclick = menuAc;
    serit.querySelector('#gizle').onclick = () => kapandi?.();
  }

  function menuAc(e) {
    e.stopPropagation();
    kok.querySelector('.sekme-menu')?.remove();
    const m = document.createElement('div');
    m.className = 'sekme-menu';
    m.innerHTML = hedefler.map(h => `<button type="button" data-hedef="${esc(h.id)}">${esc(h.ad)}${h.tur === 'ssh' ? ` <span class="ipucu">ssh ${esc(h.ssh)}</span>` : ''}</button>`).join('');
    kok.append(m);
    m.querySelectorAll('[data-hedef]').forEach(b => b.onclick = () => { m.remove(); ac(b.dataset.hedef); });
    setTimeout(() => document.addEventListener('click', () => m.remove(), { once: true }));
  }

  async function ac(hedefId) {
    const kap = document.createElement('div');
    govde.append(kap);
    const term = new Terminal({ fontFamily: "'JetBrains Mono', Consolas, monospace", fontSize: 12.5, lineHeight: 1.25, theme: TEMA, cursorBlink: true, scrollback: 5000, allowProposedApi: false });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(kap);
    try { fit.fit(); } catch {}
    let r;
    try { r = await u.kopru.terminalAc(hedefId, term.cols, term.rows); }
    catch (e) { term.dispose(); kap.remove(); hataBildir(e); return null; }
    const s = { id: r.id, ad: r.ad, term, fit, kap, bitti: false };
    term.onData(v => u.kopru.terminalYaz(s.id, v));
    term.onResize(({ cols, rows }) => u.kopru.terminalBoyut(s.id, cols, rows));
    sekmeler.push(s);
    sec(s);
    return s;
  }

  function sec(s) {
    if (!s) return;
    etkin = s;
    for (const x of sekmeler) x.kap.hidden = x !== s;
    seritCiz();
    requestAnimationFrame(() => { try { s.fit.fit(); } catch {} s.term.focus(); });
  }

  function kapat(s) {
    if (!s) return;
    u.kopru.terminalKapat(s.id);
    s.term.dispose(); s.kap.remove();
    sekmeler.splice(sekmeler.indexOf(s), 1);
    if (etkin === s) etkin = sekmeler[sekmeler.length - 1] || null;
    if (etkin) sec(etkin); else seritCiz();
  }

  // Panel yüksekliği tutamakla değişir.
  kok.querySelector('.tutamak').onpointerdown = e => {
    const bas = e.clientY, boy = kok.offsetHeight;
    const hareket = m => { kok.style.height = `${Math.max(120, Math.min(window.innerHeight - 260, boy + bas - m.clientY))}px`; boyutla(); };
    const birak = () => { removeEventListener('pointermove', hareket); removeEventListener('pointerup', birak); };
    addEventListener('pointermove', hareket); addEventListener('pointerup', birak);
  };
  const boyutla = () => { if (etkin && !kok.hidden) try { etkin.fit.fit(); } catch {} };
  new ResizeObserver(boyutla).observe(govde);

  return {
    async hazirla() {
      hedefler = await u.kopru.terminalHedefler();
      if (!sekmeler.length) await ac('yerel'); else boyutla();
    },
    // Kod bloğundaki komut etkin sekmeye (yoksa yeni "Bu makine" sekmesine) gider.
    async calistir(metin) {
      await this.hazirla();
      let s = etkin && !etkin.bitti ? etkin : await ac('yerel');
      if (!s) return;
      try {
        const r = await u.kopru.terminalCalistir(s.id, metin);
        if (r.calisti) s.term.focus();
        else if (r.neden !== 'iptal') hataBildir(r.neden);
      } catch (e) { hataBildir(e); }
    },
    // Bağlam menüsünden gelen komut: terminale yazar ama çalıştırmaz (Enter basmaz).
    async yaz(metin) {
      await this.hazirla();
      let s = etkin && !etkin.bitti ? etkin : await ac('yerel');
      if (!s) return;
      u.kopru.terminalYaz(s.id, metin);
      s.term.focus();
    },
    boyutla,
  };
}
