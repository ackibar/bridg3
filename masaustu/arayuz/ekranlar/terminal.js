// Terminal: her makine ayrı sekmede. "Bu makine" var olan yerel kabuktur (ana/terminal.js, node-pty + xterm;
// sohbetteki panelle aynı API). Öbür sekmeler köprüdeki çevrimiçi cihazlardır: komut telefondaki terminalle
// aynı akıştan gider (ana/uzak-terminal.js → /t/terminal), çıktı canlı akar, Durdur süreci öldürür, geçmiş
// bu masaüstünde durur. Komutlar Windows Hello'ya bağlı anahtarla imzalanır: Hello'dan sonra 10 dakika açık
// kalır (telefondaki parmak izi kilidi gibi). Hello yoksa uzak sekmeler açılmaz; parola sorulmaz.
// Uzak komut etkileşimsizdir (TERM=dumb, stdin yok): parola ya da onay soran komut beklemeden biter.
// Metinler sözlükte (masaustu.terminal.*; telefondaki terminalle ortak olanlar terminal.*).

import { Terminal } from '/modul/@xterm/xterm/lib/xterm.mjs';
import { FitAddon } from '/modul/@xterm/addon-fit/lib/addon-fit.mjs';
import { esc, simge, hataBildir, bildir } from '../ortak.js';
import { t, sayi, tarihSaat, kodluMetin } from '/ortak/dil/dil.js';
import { degisimBekleyici } from '/ortak/canli.js';
import { terminalCanli } from '../canli.js';

const TEMA = { background: '#070708', foreground: '#B8B8BE', cursor: '#4C8DFF', cursorAccent: '#070708', selectionBackground: '#4C8DFF55',
  black: '#151517', red: '#C2353B', green: '#3FB97A', yellow: '#FF7A59', blue: '#4C8DFF', magenta: '#FFB39E', cyan: '#7FB0FF', white: '#CFCFD4',
  brightBlack: '#8A8A92', brightRed: '#F2A3A3', brightGreen: '#8FD9B0', brightYellow: '#FFB39E', brightBlue: '#7FB0FF', brightMagenta: '#FFB39E', brightCyan: '#B3D0FF', brightWhite: '#EDEDEF' };
const SURELER = [60000, 300000, 600000, 1800000, 3600000];
const sureAdi = ms => t('zaman.dk', { n: ms / 60000 });
const VARSAYILAN_SURE = 600000;
// Uzak işin çıktısı: canlı haber ({kaynak:'terminal', id}) gelince hemen çekilir; haber gelmezse yedek yoklama. Hedefli
// haber yalnız bağlantı masaüstünün terminal kaydıyla açıldıysa gelir (ana/canli.js); öyle değilse eski aralık.
const YOKLAMA_MS = 700, CANLI_YEDEK_MS = 3000;
const BITIS = ['bitti', 'hata', 'durduruldu', 'zaman_asimi'];
const DURUMLAR = ['bekliyor', 'alindi', 'calisiyor', ...BITIS];
const durumAdi = d => (DURUMLAR.includes(d) ? t(`terminal.durum.${d}`) : d);

// Renk kodları ve imleç hareketleri temizlenir (makine TERM=dumb verir ama her araç uymaz).
const sade = s => String(s).replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b[@-_]/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
const kisaYol = cwd => (!cwd || cwd === '~' ? '~' : cwd.replace(/^\/(Users|home)\/[^/]+/, '~').replace(/^[A-Za-z]:\\Users\\[^\\]+/, '~'));
const sureMetni = ms => (ms == null ? '' : ms < 1000 ? t('terminal.sure.ms', { n: ms })
  : ms < 60000 ? t('terminal.sure.sn', { n: sayi(ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
  : t('terminal.sure.dk_sn', { dk: Math.floor(ms / 60000), sn: Math.round((ms % 60000) / 1000) }));
const temiz = e => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

function stilYukle() {
  if (document.querySelector('link[data-tm]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = '/ekranlar/terminal.css'; l.dataset.tm = '1';
  document.head.append(l);
}

export function terminalEkrani(kok, u) {
  stilYukle();
  const sekmeler = []; // { id, tur: 'yerel' | 'uzak', ad, kap, ... }
  let secili = null, hedefler = [], hedefHata = null, durum = null, kalanBitis = 0;

  kok.innerHTML = `<div class="tm"><div class="serit"></div>
    <div class="tm-ust"><h1>${t('masaustu.bolum.terminal')}</h1><div class="tm-sekmeler" role="tablist" id="tmSekmeler"></div><span class="bosluk"></span><span class="ipucu" id="tmNot"></span></div>
    <div class="tm-govde" id="tmGovde"></div></div>`;
  const serit = kok.querySelector('#tmSekmeler'), govde = kok.querySelector('#tmGovde'), not = kok.querySelector('#tmNot');

  const helloVar = () => !!durum?.hello;
  const kalan = () => Math.max(0, kalanBitis - Date.now());

  // --- Sekme şeridi ---
  function seritCiz() {
    const uzaklar = hedefler.filter(h => h.cevrimici || sekmeler.some(s => s.id === `uzak:${h.ad}`));
    serit.innerHTML = `<button type="button" role="tab" class="tm-sekme${secili?.id === 'yerel' ? ' secili' : ''}" data-sekme="yerel">${simge('terminal', 15)}${t('masaustu.terminal.bu_makine')}</button>`
      + uzaklar.map(h => `<button type="button" role="tab" class="tm-sekme${secili?.id === `uzak:${h.ad}` ? ' secili' : ''}" data-sekme="uzak:${esc(h.ad)}"${helloVar() ? '' : ` disabled title="${esc(t('masaustu.terminal.hello_yok_sekme'))}"`}>
          <span class="nokta ${h.cevrimici ? 'yesil' : ''}"></span>${esc(h.ad)}${h.makine && h.makine !== h.ad ? ` <small>${esc(h.makine)}</small>` : ''}</button>`).join('');
    serit.querySelectorAll('[data-sekme]').forEach(b => b.onclick = () => sec(b.dataset.sekme));
    not.textContent = hedefHata ? t('masaustu.terminal.kopru_ulasilamadi', { hata: hedefHata })
      : durum && !helloVar() ? t('masaustu.terminal.hello_yok_not')
      : !uzaklar.length && durum ? t('masaustu.terminal.uzak_yok') : '';
  }

  function sec(id) {
    let s = sekmeler.find(x => x.id === id);
    if (!s) {
      if (id === 'yerel') s = yerelSekme();
      else {
        const h = hedefler.find(x => `uzak:${x.ad}` === id);
        if (!h || !helloVar()) return;
        s = uzakSekme(h);
      }
      sekmeler.push(s);
    }
    secili = s;
    for (const x of sekmeler) x.kap.hidden = x !== s;
    seritCiz();
    s.goster?.();
  }

  // --- Bu makine: var olan yerel kabuk (ana/terminal.js) ---
  function yerelSekme() {
    const kap = document.createElement('div');
    kap.className = 'tm-yerel';
    const ic = document.createElement('div');
    kap.append(ic);
    govde.append(kap);
    const s = { id: 'yerel', tur: 'yerel', ad: t('masaustu.terminal.bu_makine'), kap, term: null, fit: null, pty: null, bitti: false };
    async function ac() {
      const term = new Terminal({ fontFamily: "'JetBrains Mono', Consolas, monospace", fontSize: 13, lineHeight: 1.3, theme: TEMA, cursorBlink: true, scrollback: 5000 });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(ic);
      try { fit.fit(); } catch {}
      Object.assign(s, { term, fit, bitti: false });
      try { s.pty = (await u.kopru.terminalAc('yerel', term.cols, term.rows)).id; }
      catch (e) { term.write(`\x1b[31m${temiz(e)}\x1b[0m\r\n`); return; }
      term.onData(v => { if (s.bitti) { term.dispose(); ic.innerHTML = ''; ac(); } else u.kopru.terminalYaz(s.pty, v); });
      term.onResize(({ cols, rows }) => u.kopru.terminalBoyut(s.pty, cols, rows));
      term.focus();
    }
    u.kopru.onTerminal((id, tur, v) => {
      if (id !== s.pty || !s.term) return;
      if (tur === 'veri') s.term.write(v);
      if (tur === 'kapandi') { s.bitti = true; s.term.write(`\r\n\x1b[90m[${t('masaustu.terminal.kapandi')}${v ? ` · ${t('masaustu.terminal.kod', { kod: v })}` : ''} · ${t('masaustu.terminal.tusa_bas')}]\x1b[0m\r\n`); }
    });
    new ResizeObserver(() => { if (!kap.hidden) try { s.fit?.fit(); } catch {} }).observe(kap);
    s.goster = () => requestAnimationFrame(() => { if (!s.term) ac(); else { try { s.fit.fit(); } catch {} s.term.focus(); } });
    return s;
  }

  // --- Uzak cihaz: köprü üzerinden, Hello imzalı ---
  function uzakSekme(h) {
    const kap = document.createElement('div');
    kap.style.cssText = 'display:flex;flex-direction:column;flex:1;min-height:0';
    govde.append(kap);
    const s = { id: `uzak:${h.ad}`, tur: 'uzak', ad: h.ad, kap, isler: [], gorunum: 'cikti', cwd: '', sure: VARSAYILAN_SURE, taslak: '' };
    kap.innerHTML = `<div class="tm-bilgi"></div><div class="tm-ic" style="flex:1;min-height:0;display:flex;flex-direction:column"></div>
      <div class="tm-giris" hidden>
        <div class="ayar-s">
          <input class="girdi klasor-g" type="text" placeholder="${esc(t('terminal.klasor_yer'))}" aria-label="${esc(t('terminal.klasor_aria'))}" spellcheck="false" autocomplete="off">
          <select class="girdi" aria-label="${esc(t('terminal.sure_aria'))}">${SURELER.map(ms => `<option value="${ms}"${ms === VARSAYILAN_SURE ? ' selected' : ''}>${esc(sureAdi(ms))}</option>`).join('')}</select>
          <span class="ipucu">${t('masaustu.terminal.kisayollar')}</span>
        </div>
        <div class="tm-komut"><div class="alan"><span class="istem">%</span><textarea rows="1" placeholder="${esc(t('terminal.komut_yer'))}" aria-label="${esc(t('terminal.komut_aria'))}" spellcheck="false" autocomplete="off"></textarea></div>
          <button type="button" class="dugme ana">${simge('ok', 16)}${t('terminal.calistir')}</button></div>
      </div>`;
    const bilgi = kap.querySelector('.tm-bilgi'), ic = kap.querySelector('.tm-ic'), giris = kap.querySelector('.tm-giris');
    const klasor = giris.querySelector('.klasor-g'), sure = giris.querySelector('select'), komut = giris.querySelector('textarea'), dugme = giris.querySelector('.tm-komut .dugme');
    const cikti = document.createElement('div');
    cikti.className = 'tm-cikti';
    cikti.tabIndex = 0;
    cikti.innerHTML = `<div class="soluk">${t('masaustu.terminal.giris', { ad: esc(h.ad) })}\n</div>`;

    const calisan = () => s.isler.find(i => !BITIS.includes(i.is.durum));
    const boyAyarla = () => { komut.style.height = 'auto'; komut.style.height = `${Math.min(komut.scrollHeight, 180)}px`; };
    komut.oninput = boyAyarla;
    klasor.oninput = () => { s.cwd = klasor.value.trim(); };
    sure.onchange = () => { s.sure = Number(sure.value); };

    function bilgiCiz() {
      const k = kalan(), dk = Math.ceil(k / 60000);
      bilgi.innerHTML = `<b>${esc(h.ad)}</b>${h.makine && h.makine !== h.ad ? `<span class="makine-rozet">${esc(h.makine)}</span>` : ''}<span>${t('masaustu.terminal.kopru_uzerinden')}</span>
        <span class="ayrac"></span>${k ? `<span class="kilit-d">${simge('kilit', 14)}${t('masaustu.terminal.hello_acik', { dk })}</span>` : `<span>${simge('kilit', 14)}</span><span>${t('masaustu.terminal.kilitli_kisa')}</span>`}
        <span class="bosluk"></span>
        ${durum?.kod ? `<span title="${esc(t('masaustu.terminal.kod_karsilastir'))}">${t('masaustu.terminal.guvenlik_kodu')} <b class="mono">${esc(durum.kod)}</b></span>${k ? '<span class="ayrac"></span>' : ''}` : ''}
        ${k ? `<button type="button" class="dugme kucuk bos-d${s.gorunum === 'gecmis' ? ' secili' : ''}" data-e="gecmis">${t('terminal.gecmis')}</button>
          <button type="button" class="dugme kucuk bos-d" data-e="kilitle">${t('masaustu.terminal.kilitle')}</button>` : ''}`;
      if (!k) return;
      bilgi.querySelector('[data-e="gecmis"]').onclick = () => { s.gorunum = s.gorunum === 'gecmis' ? 'cikti' : 'gecmis'; ciz(); };
      bilgi.querySelector('[data-e="kilitle"]').onclick = async () => { await u.kopru.uzakKilitle(); kalanBitis = 0; hepsiniCiz(); };
    }

    // İçerik: Hello yok / kayıt / onay bekliyor / kilitli / çıktı ya da geçmiş.
    function ciz() {
      bilgiCiz();
      bilgi.hidden = !(durum?.hello && durum.kayitli && !['iptal', 'bekliyor'].includes(durum.onay) && !durum.anahtarDegisti);
      const kart = kartHtml();
      giris.hidden = !!kart || s.gorunum === 'gecmis';
      if (kart) { ic.innerHTML = `<div class="tm-kart-alan">${kart}</div>`; return kartBagla(); }
      if (s.gorunum === 'gecmis') return gecmisCiz();
      if (cikti.parentNode !== ic) { ic.innerHTML = ''; ic.append(cikti); }
      dugmeCiz();
    }

    function kartHtml() {
      if (!durum) return `<div class="tm-kart"><p>${t('ortak.yukleniyor')}</p></div>`;
      if (!durum.hello) return `<div class="tm-kart"><div class="kutu">${simge('kilit', 24)}</div><h3>${t('masaustu.terminal.hello_yok_baslik')}</h3>
        <p>${t('masaustu.terminal.hello_yok_aciklama')}</p>
        <p class="ipucu">${t('masaustu.terminal.hello_yok_ipucu')}</p>
        <div class="dugmeler"><button type="button" class="dugme" data-e="yenile">${simge('yenile', 16)}${t('ortak.yenile')}</button></div></div>`;
      if (!durum.kayitli || durum.onay === 'iptal' || durum.anahtarDegisti) return `<div class="tm-kart"><div class="kutu">${simge('terminal', 24)}</div>
        <h3>${t(durum.kayitli ? 'masaustu.terminal.yeniden_kaydet' : 'masaustu.terminal.kaydet')}</h3>
        <p>${durum.kayitli ? esc(durum.hata || t('masaustu.terminal.anahtar_degisti')) : t('masaustu.terminal.kayit_aciklama')}</p>
        <ol class="tm-adimlar"><li><span class="no">1</span><span>${t('masaustu.terminal.adim_anahtar')}</span></li>
          <li><span class="no">2</span><span>${t('masaustu.terminal.adim_telefon')}</span></li>
          <li><span class="no">3</span><span>${t('masaustu.terminal.adim_mac')}</span></li></ol>
        <div class="dugmeler"><button type="button" class="dugme ana" data-e="kaydol">${simge('kilit', 16)}${t('masaustu.terminal.kaydol')}</button></div><span class="hata-satir"></span></div>`;
      if (durum.onay === 'bekliyor') return `<div class="tm-kart"><div class="kutu">${simge('telefon', 24)}</div><h3>${t('masaustu.terminal.onay_bekleniyor')}</h3>
        <p>${t('masaustu.terminal.onay_aciklama', { ad: esc(durum.ad || '') })}</p>
        <div class="tm-kod">${esc(durum.kod)}</div>
        <ol class="tm-adimlar"><li class="tamam"><span class="no">1</span><span>${t('masaustu.terminal.adim_anahtar_tamam')}</span></li>
          <li><span class="no">2</span><span>${t('masaustu.terminal.adim_telefon_onayla')}</span></li>
          <li><span class="no">3</span><span>${t('masaustu.terminal.adim_mac_kod')}</span></li></ol>
        <div class="dugmeler"><button type="button" class="dugme" data-e="yenile">${simge('yenile', 16)}${t('ortak.yenile')}</button></div></div>`;
      if (!kalan()) return `<div class="tm-kart"><div class="kutu">${simge('kilit', 24)}</div><h3>${t('terminal.kilitli')}</h3>
        <p>${t('masaustu.terminal.kilit_aciklama')}</p>
        ${durum.onay === 'bilinmiyor' && durum.hata ? `<p class="hata-satir">${esc(durum.hata)}</p>` : ''}
        <p class="ipucu">${t('masaustu.terminal.kilit_kod', { kod: esc(durum.kod) })}</p>
        <div class="dugmeler"><button type="button" class="dugme ana" data-e="kilit">${simge('kilit', 16)}${t('masaustu.terminal.hello_ile_ac')}</button></div><span class="hata-satir"></span></div>`;
      return '';
    }

    function kartBagla() {
      const hataYaz = e => { const x = ic.querySelector('.hata-satir:last-child') || ic.querySelector('.hata-satir'); if (x) x.textContent = temiz(e); };
      const isle = (ad, fn) => { const b = ic.querySelector(`[data-e="${ad}"]`); if (b) b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { hataYaz(e); } finally { b.disabled = false; } }; };
      isle('yenile', () => durumYenile(true));
      isle('kaydol', async () => { const r = await u.kopru.uzakKaydol(); bildir(t(r.onayBekliyor ? 'masaustu.terminal.kaydoldu_onay' : 'masaustu.terminal.kaydoldu')); await durumYenile(); });
      isle('kilit', async () => { await kilidiAc(); });
    }

    function gecmisCiz() {
      u.kopru.uzakGecmis().then(g => {
        if (s.gorunum !== 'gecmis') return;
        const l = g.filter(x => x.cihaz === h.ad);
        ic.innerHTML = `<div class="tm-cikti"><div class="soluk">${t('masaustu.terminal.son_komutlar', { ad: esc(h.ad) })}</div><div class="tm-gecmis">${l.length ? l.map((k, i) => `<div class="tm-gecmis-oge">
            <div class="ic"><code>${esc(k.komut)}</code><small>${esc(kisaYol(k.cwd))} · ${esc(tarihSaat(k.zaman))}${k.durum ? ` · ${esc(k.durum === 'bitti' ? t('terminal.kod', { kod: k.kod }) : durumAdi(k.durum))}` : ''}</small></div>
            <button type="button" class="dugme kucuk" data-duzenle="${i}">${simge('kalem', 14)}${t('ortak.duzenle')}</button>
            <button type="button" class="dugme kucuk ana" data-tekrar="${i}">${simge('ok', 14)}${t('terminal.calistir')}</button></div>`).join('') : `<div class="soluk">${t('masaustu.terminal.henuz_yok')}</div>`}</div></div>`;
        const al = i => { const k = l[i]; komut.value = k.komut; klasor.value = s.cwd = k.cwd || ''; sure.value = String(s.sure = k.sure || VARSAYILAN_SURE); s.gorunum = 'cikti'; ciz(); boyAyarla(); komut.focus(); };
        ic.querySelectorAll('[data-duzenle]').forEach(b => b.onclick = () => al(Number(b.dataset.duzenle)));
        ic.querySelectorAll('[data-tekrar]').forEach(b => b.onclick = () => { al(Number(b.dataset.tekrar)); calistir(); });
      }).catch(hataBildir);
    }

    function dugmeCiz() {
      const c = calisan();
      dugme.className = `dugme ${c ? 'tehlike' : 'ana'}`;
      dugme.innerHTML = c ? `${simge('durdur', 16)}${t('ortak.durdur')}` : `${simge('ok', 16)}${t('terminal.calistir')}`;
    }

    function isCiz(i) {
      const a = i.el.querySelector('.tm-son');
      const altta = cikti.scrollHeight - cikti.scrollTop - cikti.clientHeight < 40;
      requestAnimationFrame(() => { if (altta) cikti.scrollTop = cikti.scrollHeight; });
      if (!BITIS.includes(i.is.durum)) {
        a.innerHTML = `<div class="calisiyor"><span class="imlec">▌</span>${esc(durumAdi(i.is.durum))}${i.hata ? ` · ${esc(i.hata)}` : ''}</div>`;
        return;
      }
      const is = i.is, basari = is.durum === 'bitti' && is.kod === 0;
      const parca = [is.durum === 'bitti' ? t('terminal.cikis_kodu', { kod: is.kod }) : durumAdi(is.durum), is.kod != null && is.durum !== 'bitti' ? t('terminal.kod', { kod: is.kod }) : '', sureMetni(is.sure), is.kesildi ? t('terminal.kesildi') : ''].filter(Boolean);
      a.innerHTML = `<div class="bitis ${basari ? 'basari' : 'hata'}">${esc(parca.join(' · '))}</div>${is.neden && is.durum !== 'bitti' ? `<div class="neden">${esc(kodluMetin(is.neden, is.nedenKod))}</div>` : ''}`;
    }

    function ciktiEkle(i, parcalar) {
      if (!parcalar.length) return;
      const altta = cikti.scrollHeight - cikti.scrollTop - cikti.clientHeight < 40;
      const f = document.createDocumentFragment();
      for (const p of parcalar) {
        const x = document.createElement('span');
        if (p.akis !== 'stdout') x.className = p.akis;
        x.textContent = sade(p.veri);
        f.append(x);
      }
      i.el.querySelector('.tm-akis').append(f);
      if (altta) cikti.scrollTop = cikti.scrollHeight;
    }

    async function yokla(i) {
      const b = degisimBekleyici('terminal', i.id, () => (terminalCanli() ? CANLI_YEDEK_MS : YOKLAMA_MS));
      while (!BITIS.includes(i.is.durum)) {
        try {
          const r = await u.kopru.uzakOku(i.id, i.sonra);
          for (const p of r.parcalar) i.sonra = p.sira;
          ciktiEkle(i, r.parcalar);
          i.is = r.is; i.hata = null;
          // Sayfa doluysa (200 parça) arkası beklemeden çekilir: haberi bu okumadan önce gelmiş olabilir.
          if (r.parcalar.length === 200) { if (BITIS.includes(r.is.durum)) i.is = { ...r.is, durum: 'calisiyor' }; continue; }
        } catch (e) { i.hata = temiz(e); }
        isCiz(i);
        if (!BITIS.includes(i.is.durum)) await b.bekle();
      }
      b.kapat();
      isCiz(i);
      dugmeCiz();
    }

    async function calistir() {
      const metin = komut.value.trim();
      if (!metin) return komut.focus();
      if (calisan()) return bildir(t('masaustu.terminal.once_bitsin'));
      if (!kalan()) { kalanBitis = 0; return ciz(); }
      dugme.disabled = true;
      try {
        const alanlar = { cihaz: h.ad, komut: metin, cwd: klasor.value.trim(), sure: Number(sure.value) || VARSAYILAN_SURE };
        const r = await u.kopru.uzakCalistir(alanlar);
        const el = document.createElement('div');
        el.className = 'tm-is';
        el.innerHTML = `<div class="soluk"># ${esc(h.ad)} · ${esc(kisaYol(alanlar.cwd))} · ${esc(SURELER.includes(alanlar.sure) ? sureAdi(alanlar.sure) : sureMetni(alanlar.sure))}</div><div><span class="istem">%</span> ${esc(metin)}</div><div class="tm-akis"></div><div class="tm-son"></div>`;
        cikti.append(el);
        cikti.scrollTop = cikti.scrollHeight;
        const i = { id: r.id, ...alanlar, sonra: 0, is: { durum: 'bekliyor' }, el };
        s.isler.push(i);
        komut.value = ''; boyAyarla();
        isCiz(i); dugmeCiz();
        yokla(i);
      } catch (e) {
        // Kilit hatası (ana/uzak-terminal.js kilitli): IPC'de yalnız metin geçer; iki dilde de tanınır.
        if (/kilitli|locked/i.test(temiz(e))) { kalanBitis = 0; hepsiniCiz(); }
        hataBildir(e);
      } finally { dugme.disabled = false; komut.focus(); }
    }

    async function durdur() {
      const c = calisan();
      if (!c) return;
      dugme.disabled = true;
      try { await u.kopru.uzakDurdur(c.id); bildir(t('terminal.durduruluyor')); } catch (e) { hataBildir(e); } finally { dugme.disabled = false; }
    }

    dugme.onclick = () => (calisan() ? durdur() : calistir());
    komut.onkeydown = e => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); calistir(); }
      else if (e.key === 'c' && (e.ctrlKey || e.metaKey) && calisan() && !window.getSelection()?.toString()) { e.preventDefault(); durdur(); }
      else if (e.key === 'ArrowUp' && !komut.value) {
        e.preventDefault();
        u.kopru.uzakGecmis().then(g => { const k = g.find(x => x.cihaz === h.ad); if (k) { komut.value = k.komut; boyAyarla(); } }).catch(() => {});
      }
    };
    s.ciz = ciz;
    s.goster = () => { ciz(); if (!giris.hidden) komut.focus(); };
    return s;
  }

  function hepsiniCiz() { for (const s of sekmeler) s.ciz?.(); seritCiz(); }

  async function kilidiAc() {
    const r = await u.kopru.uzakKilitAc();
    kalanBitis = Date.now() + r.kalan;
    hepsiniCiz();
    secili?.goster?.();
  }

  async function durumYenile(sor = true) {
    try { durum = await u.kopru.uzakDurum({ sunucuyaSor: sor }); }
    catch (e) { durum = { hello: false, helloHata: temiz(e) }; }
    kalanBitis = durum.kalan ? Date.now() + durum.kalan : 0;
    hepsiniCiz();
  }

  async function hedefleriAl() {
    try { hedefler = await u.kopru.uzakHedefler(); hedefHata = null; }
    catch (e) { hedefHata = temiz(e); }
    seritCiz();
  }

  // Kilit süresi: dakika göstergesi ve süre dolunca kilit kartı.
  let oncekiKalan = 0;
  setInterval(() => {
    if (kok.hidden || document.hidden) return;
    const k = kalan();
    if (k || oncekiKalan) hepsiniCiz();
    oncekiKalan = k;
  }, 15000);

  seritCiz();
  sec('yerel');

  return {
    async goster(arg) {
      await Promise.all([durumYenile(), hedefleriAl()]);
      if (arg) sec(`uzak:${arg}`);
      else secili?.goster?.();
    },
  };
}
