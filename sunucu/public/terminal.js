// Telefondan terminal (1. aşama): çevrimiçi bir makinede etkileşimsiz kabuk komutu çalıştırır, çıktıyı
// canlı gösterir (#terminal). Her komut telefonun imza anahtarıyla imzalanır (niyet türü 'terminal':
// hedef cihaz, komut, klasör, zaman aşımı; zaman ve nonce depo.js imzala'dan). Makine imzayı kendisi
// doğrular, ayarı açık değilse reddeder (yerel/terminal.js); sunucu yalnız taşır (src/terminal.js).
// Parmak izi: ekran açılırken istenir; sonra 10 dakika komutlar parmak izisiz imzalanır. Süre dolunca
// ya da uygulama arka plana gidince yeniden sorulur. Onay yalnız bellekte durur.
// Geçmiş: bu telefonda son 20 komut (IndexedDB); her biri düzenlenip yeniden çalıştırılabilir.

import { api, esc, toast, idbOku, idbYaz, imzala, UYGULAMA } from './depo.js';
import { kilitVarMi, kilitDogrula } from './kilit.js';
import { simge, geriDugmesi } from './simge.js';
import { t, sayi, kodluMetin } from './dil/dil.js';
import { degisimBekleyici } from './canli.js';

const KILIT_MS = 10 * 60 * 1000;
const GECMIS_SAYI = 20;
// Çıktı canlı haberle gelir (sunucu yeni parçada {kaynak: 'terminal', id} yollar): haber gelince hemen çekilir.
// Canlı bağlıyken yoklama yalnız yedektir (YEDEK_MS; haber kaçarsa); bağlantı kopukken eski aralıkla yoklanır.
const YOKLAMA_MS = 700, YEDEK_MS = 3000;
const SESSIZ_MS = 30 * 1000; // makineden bu kadar haber gelmezse uyarı
const SURELER = [1, 5, 10, 30, 60].map(n => [n * 60000, n]);
const sureAdi = n => t('zaman.dk', { n });
const VARSAYILAN_SURE = 600000;
const BITIS = ['bitti', 'hata', 'durduruldu', 'zaman_asimi'];
const DURUMLAR = ['bekliyor', 'alindi', 'calisiyor', 'bitti', 'hata', 'durduruldu', 'zaman_asimi'];
const durumAdi = d => (DURUMLAR.includes(d) ? t(`terminal.durum.${d}`) : d);

let acildi = 0; // parmak izinin alındığı an
document.addEventListener('visibilitychange', () => { if (document.hidden) acildi = 0; });
const kilitAcik = () => Date.now() - acildi < KILIT_MS;

async function kilidiAc() {
  if (kilitAcik()) return;
  if (UYGULAMA) await window.bridg3Yerel.parmakIzi(t('terminal.parmak_neden'));
  else if (await kilitVarMi()) await kilitDogrula(); // sunucu da 10 dakikalık tazeliği denetler
  else throw Object.assign(new Error(t('terminal.kilit_yok')), { kilitYok: true });
  acildi = Date.now();
}

// Sohbetteki kod kartından: komut Terminal ekranında düzenlenebilir biçimde açılır, kendiliğinden çalışmaz.
let taslak = null;
export function terminaleGonder({ komut, cihaz, cwd }) {
  taslak = { komut: String(komut || '').trim(), cihaz, cwd: cwd || '' };
  location.hash = '#terminal';
}

// Son seçimler ve çalışan iş ekran değişse de durur (geri gelince kaldığı yerden).
const secim = { cihaz: null, cwd: '', sure: VARSAYILAN_SURE };
let aktif = null; // { id, cihaz, cwd, komut, sure, parcalar, sonra, is, sonHaber }
let gorunum = 'cikti'; // 'cikti' | 'gecmis'
let ekran = null; // açık ekranın çizim işlevleri

const gecmisOku = async () => { const g = await idbOku('terminalGecmis'); return Array.isArray(g) ? g : []; };
async function gecmisYaz(kayit) {
  const g = (await gecmisOku()).filter(x => !(x.komut === kayit.komut && x.cihaz === kayit.cihaz && x.cwd === kayit.cwd));
  await idbYaz('terminalGecmis', [kayit, ...g].slice(0, GECMIS_SAYI));
}
async function gecmisSonuc(id, is) {
  const g = await gecmisOku();
  const k = g.find(x => x.id === id);
  if (!k) return;
  k.durum = is.durum; k.kod = is.kod;
  await idbYaz('terminalGecmis', g);
}

// Renk kodları ve imleç hareketleri temizlenir (makine TERM=dumb verir ama her araç uymaz).
const sade = s => String(s).replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\x1b[@-_]/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
const kisaYol = cwd => (!cwd || cwd === '~' ? '~' : cwd.replace(/^\/(Users|home)\/[^/]+/, '~').replace(/^[A-Za-z]:\\Users\\[^\\]+/, '~'));
const sureMetni = ms => (ms == null ? '' : ms < 1000 ? t('terminal.sure.ms', { n: ms })
  : ms < 60000 ? t('terminal.sure.sn', { n: sayi(ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
  : t('terminal.sure.dk_sn', { dk: Math.floor(ms / 60000), sn: Math.round((ms % 60000) / 1000) }));

function bitisSatiri(is) {
  if (!is || !BITIS.includes(is.durum)) return '';
  const sinif = is.durum === 'bitti' && is.kod === 0 ? 'basari' : 'hata';
  const parca = [is.durum === 'bitti' ? t('terminal.cikis_kodu', { kod: is.kod }) : durumAdi(is.durum), is.kod != null && is.durum !== 'bitti' ? t('terminal.kod', { kod: is.kod }) : '', sureMetni(is.sure)].filter(Boolean);
  return `<div class="bitis ${sinif}">${esc(parca.join(' · '))}${is.kesildi ? `<span class="kesildi">${t('terminal.kesildi')}</span>` : ''}</div>${is.neden && is.durum !== 'bitti' ? `<div class="neden">${esc(kodluMetin(is.neden, is.nedenKod))}</div>` : ''}`;
}

async function yokla() {
  const a = aktif;
  if (!a || a.yoklaniyor) return;
  a.yoklaniyor = true;
  const degisim = degisimBekleyici('terminal', a.id, canli => (canli || document.hidden ? YEDEK_MS : YOKLAMA_MS));
  try {
    while (aktif === a && !BITIS.includes(a.is.durum) && ekran) {
      try {
        const r = await api('GET', `/t/terminal/${a.id}?sonra=${a.sonra}`);
        if (r.parcalar.length || r.is.guncel !== a.is.guncel || r.is.durum !== a.is.durum) a.sonHaber = Date.now();
        for (const p of r.parcalar) { a.parcalar.push(p); a.sonra = p.sira; }
        a.is = r.is;
        ekran?.ciktiEkle(r.parcalar);
        if (BITIS.includes(r.is.durum) && r.parcalar.length === 200) { a.is = { ...r.is, durum: 'calisiyor' }; continue; } // kalan parçalar
        if (BITIS.includes(r.is.durum)) await gecmisSonuc(a.id, r.is);
      } catch (e) { a.hata = e.message; }
      ekran?.durumCiz();
      if (!BITIS.includes(a.is.durum)) await degisim.bekle();
    }
  } finally { degisim.kapat(); a.yoklaniyor = false; }
}

export function terminalEkrani(kok, u) {
  if (taslak) { if (taslak.cihaz) secim.cihaz = taslak.cihaz; secim.cwd = taslak.cwd; }
  const ilkKomut = taslak?.komut ?? '';
  // Kod kartından gelince biten eski çıktı yerine geçmiş görünür; çalışan iş varsa onun çıktısı.
  if (taslak) gorunum = aktif && !BITIS.includes(aktif.is.durum) ? 'cikti' : 'gecmis';
  taslak = null;

  kok.innerHTML = `
    <div class="terminal">
      <div class="terminal-ust">${geriDugmesi()}<span class="sekmeler" id="sekmeler"></span>
        <button class="sekme" id="gecmisDugme" type="button" aria-pressed="false">${t('terminal.gecmis')}</button></div>
      <div class="cikti" id="cikti" tabindex="0" aria-live="polite"></div>
      <div class="terminal-ayar">
        <input id="klasor" class="mono" type="text" placeholder="${esc(t('terminal.klasor_yer'))}" aria-label="${esc(t('terminal.klasor_aria'))}" list="klasorListe" autocomplete="off" autocapitalize="off" spellcheck="false">
        <datalist id="klasorListe"></datalist>
        <select id="sure" aria-label="${esc(t('terminal.sure_aria'))}">${SURELER.map(([ms, n]) => `<option value="${ms}">${sureAdi(n)}</option>`).join('')}</select>
      </div>
      <div class="giris">
        <textarea id="komut" class="mono" rows="1" placeholder="${esc(t('terminal.komut_yer'))}" aria-label="${esc(t('terminal.komut_aria'))}" autocapitalize="off" autocomplete="off" spellcheck="false"></textarea>
        <button class="dugme ana kare" id="calistir" type="button" aria-label="${esc(t('terminal.calistir'))}">${simge('ok', 18)}</button>
      </div>
    </div>`;
  const $ = s => kok.querySelector(s);
  const cikti = $('#cikti'), komut = $('#komut'), klasor = $('#klasor'), sure = $('#sure'), dugme = $('#calistir');
  komut.value = ilkKomut;
  klasor.value = secim.cwd;
  sure.value = String(secim.sure);
  const boyAyarla = () => { komut.style.height = 'auto'; komut.style.height = `${Math.min(komut.scrollHeight, 160)}px`; };
  komut.oninput = boyAyarla;
  boyAyarla();
  klasor.oninput = () => { secim.cwd = klasor.value.trim(); };
  sure.onchange = () => { secim.sure = Number(sure.value); };
  $('.geri').onclick = () => u.git('');

  const cevrimici = () => (u.durum?.cihazlar || []).filter(c => c.cevrimici);
  function sekmeleriCiz() {
    const l = cevrimici();
    if (!l.some(c => c.ad === secim.cihaz)) secim.cihaz = l[0]?.ad || null;
    $('#sekmeler').innerHTML = l.length
      ? l.map(c => `<button class="sekme${c.ad === secim.cihaz ? ' secili' : ''}" type="button" data-cihaz="${esc(c.ad)}" aria-pressed="${c.ad === secim.cihaz}"><span class="nokta acik"></span>${esc(c.ad)}</button>`).join('')
      : `<span class="sekme">${u.durum ? t('terminal.makine_yok') : t('ortak.yukleniyor')}</span>`;
    for (const b of kok.querySelectorAll('[data-cihaz]')) b.onclick = () => { secim.cihaz = b.dataset.cihaz; sekmeleriCiz(); klasorleriAl(); };
    durumCiz();
  }

  let klasorCihaz = null;
  async function klasorleriAl() {
    if (!secim.cihaz || klasorCihaz === secim.cihaz) return;
    klasorCihaz = secim.cihaz;
    try {
      const l = await api('GET', `/t/klasorler?cihaz=${encodeURIComponent(secim.cihaz)}`);
      $('#klasorListe').innerHTML = (Array.isArray(l) ? l : []).map(k => `<option value="${esc(k)}"></option>`).join('');
    } catch {}
  }

  // Çıktı alanı: kilitliyse kilit, geçmiş görünümünde liste, yoksa son çalışan işin çıktısı.
  function ciz() {
    $('#gecmisDugme').classList.toggle('secili', gorunum === 'gecmis');
    $('#gecmisDugme').setAttribute('aria-pressed', String(gorunum === 'gecmis'));
    if (!kilitAcik()) {
      cikti.innerHTML = `<div class="terminal-kilit">${simge('parmak', 32)}<b>${t('terminal.kilitli')}</b>
        <span>${t('terminal.kilit_aciklama')}</span>
        <button class="dugme ana" type="button" id="kilitAc">${simge('parmak', 18)}${t('terminal.kilidi_ac')}</button><span class="ipucu" id="kilitHata"></span></div>`;
      $('#kilitAc').onclick = ac;
      return durumCiz();
    }
    if (gorunum === 'gecmis' || !aktif) return gecmisCiz();
    const a = aktif;
    const hazirSure = SURELER.find(s => s[0] === a.sure);
    cikti.innerHTML = `<div class="soluk"># ${esc(a.cihaz)} · ${esc(kisaYol(a.cwd))} · ${esc(hazirSure ? sureAdi(hazirSure[1]) : sureMetni(a.sure))}</div>`
      + `<div><span class="istem">%</span> ${esc(a.komut)}</div><div class="t-akis" id="akis"></div><div id="son"></div>`;
    ciktiEkle(a.parcalar, true);
    durumCiz();
  }

  function ciktiEkle(parcalar, hepsi = false) {
    const akis = $('#akis');
    if (!akis || !parcalar.length) return;
    const altta = hepsi || cikti.scrollHeight - cikti.scrollTop - cikti.clientHeight < 40;
    const parca = document.createDocumentFragment();
    for (const p of parcalar) {
      const s = document.createElement('span');
      if (p.akis !== 'stdout') s.className = p.akis === 'stderr' ? 'stderr' : 'soluk';
      s.textContent = sade(p.veri);
      parca.append(s);
    }
    akis.append(parca);
    if (altta) cikti.scrollTop = cikti.scrollHeight;
  }

  function durumCiz() {
    const a = aktif, calisiyor = a && !BITIS.includes(a.is.durum);
    dugme.innerHTML = calisiyor ? simge('durdur', 18) : simge('ok', 18);
    dugme.className = `dugme kare ${calisiyor ? 'tehlike-dolu' : 'ana'}`;
    dugme.setAttribute('aria-label', calisiyor ? t('ortak.durdur') : t('terminal.calistir'));
    dugme.disabled = !calisiyor && !secim.cihaz;
    const son = $('#son');
    if (!son || gorunum === 'gecmis') return;
    if (!calisiyor) { son.innerHTML = bitisSatiri(a?.is); return; }
    const sessiz = a.sonHaber && Date.now() - a.sonHaber > SESSIZ_MS && a.is.durum !== 'bekliyor';
    son.innerHTML = `<div class="calisiyor"><span class="imlec">▌</span>${esc(durumAdi(a.is.durum))}${sessiz ? t('terminal.sessiz') : ''}${a.hata ? ` · ${esc(a.hata)}` : ''}</div>`;
  }

  async function gecmisCiz() {
    const g = await gecmisOku();
    if (!kilitAcik() || (gorunum !== 'gecmis' && aktif)) return;
    cikti.innerHTML = g.length
      ? `<div class="soluk">${t('terminal.son_komutlar')}</div>${g.map((k, i) => `<div class="gecmis-oge">
          <div class="komut-metni">${esc(k.komut)}</div>
          <div class="alt">${esc(k.cihaz)} · ${esc(kisaYol(k.cwd))}${k.durum ? ` · ${esc(k.durum === 'bitti' ? t('terminal.kod', { kod: k.kod }) : durumAdi(k.durum))}` : ''}</div>
          <div class="satir"><button class="dugme kucuk" type="button" data-duzenle="${i}">${simge('kalem', 16)}${t('ortak.duzenle')}</button>
            <button class="dugme kucuk ana" type="button" data-tekrar="${i}">${simge('ok', 16)}${t('terminal.calistir')}</button></div></div>`).join('')}`
      : `<div class="soluk">${esc(t('terminal.bos'))}</div>`;
    const al = i => { const k = g[i]; komut.value = k.komut; klasor.value = secim.cwd = k.cwd || ''; sure.value = String(secim.sure = k.sure || VARSAYILAN_SURE); if (cevrimici().some(c => c.ad === k.cihaz)) secim.cihaz = k.cihaz; sekmeleriCiz(); boyAyarla(); return k; };
    for (const b of cikti.querySelectorAll('[data-duzenle]')) b.onclick = () => { al(Number(b.dataset.duzenle)); komut.focus(); };
    for (const b of cikti.querySelectorAll('[data-tekrar]')) b.onclick = () => { const k = al(Number(b.dataset.tekrar)); if (k.cihaz !== secim.cihaz) return toast(t('terminal.cevrimdisi', { cihaz: k.cihaz })); calistir(); };
  }

  async function ac() {
    try { await kilidiAc(); ciz(); komut.focus(); } catch (e) {
      const h = $('#kilitHata');
      if (h) h.textContent = e.kilitYok ? e.message : e?.name === 'NotAllowedError' ? t('terminal.parmak_iptal') : t('terminal.dogrulanamadi', { mesaj: e?.message || e });
    }
  }

  async function calistir() {
    const metin = komut.value.trim();
    if (!metin) return komut.focus();
    if (!secim.cihaz) return toast(t('terminal.makine_yok'));
    dugme.disabled = true;
    try {
      await kilidiAc();
      const alanlar = { tur: 'terminal', cihaz: secim.cihaz, komut: metin, cwd: klasor.value.trim(), sure: Number(sure.value) || VARSAYILAN_SURE };
      const imzali = await imzala(alanlar);
      if (!imzali) throw new Error(t('terminal.imza_yok'));
      const r = await api('POST', '/t/terminal', { imzali });
      aktif = { id: r.id, cihaz: alanlar.cihaz, cwd: alanlar.cwd, komut: metin, sure: alanlar.sure, parcalar: [], sonra: 0, is: { durum: 'bekliyor' }, sonHaber: Date.now() };
      await gecmisYaz({ id: r.id, komut: metin, cihaz: alanlar.cihaz, cwd: alanlar.cwd, sure: alanlar.sure, zaman: Date.now() });
      gorunum = 'cikti';
      komut.value = ''; boyAyarla();
      ciz();
      yokla();
    } catch (e) {
      if (e.kilitYok) toast(e.message);
      else if (e?.name === 'NotAllowedError') toast(t('ortak.parmak_izi_iptal'));
      else toast(e.message);
      ciz();
    } finally { durumCiz(); }
  }

  async function durdur() {
    if (!aktif) return;
    dugme.disabled = true;
    try { await api('POST', `/t/terminal/${aktif.id}/durdur`); toast(t('terminal.durduruluyor')); } catch (e) { toast(e.message); }
    finally { durumCiz(); }
  }

  dugme.onclick = () => (aktif && !BITIS.includes(aktif.is.durum) ? durdur() : calistir());
  komut.onkeydown = e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); calistir(); } };
  $('#gecmisDugme').onclick = () => { gorunum = gorunum === 'gecmis' ? 'cikti' : 'gecmis'; ciz(); };

  ekran = { ciktiEkle, durumCiz };
  const kapat = () => { if (location.hash !== '#terminal') { ekran = null; window.removeEventListener('hashchange', kapat); } };
  window.addEventListener('hashchange', kapat);
  // Arka plandan dönünce kilit yeniden istenir; süre dolunca da (15 saniyede bir bakılır).
  const kilitBekcisi = setInterval(() => { if (!ekran) return clearInterval(kilitBekcisi); if (!kilitAcik() && !cikti.querySelector('.terminal-kilit')) ciz(); }, 15000);
  document.addEventListener('visibilitychange', function don() { if (!ekran) return document.removeEventListener('visibilitychange', don); if (!document.hidden) ciz(); });

  sekmeleriCiz();
  klasorleriAl();
  ciz();
  if (aktif && !BITIS.includes(aktif.is.durum)) yokla();
  if (!kilitAcik()) ac(); // ekran açılırken parmak izi
  return { durumGeldi: sekmeleriCiz };
}
