// Üst katmanın arayüzü (ana/katman.js): ana süreç tüm durumu gönderir (kip, bağlam, ekler, eylemler, dökümü); burası çizer ve komut yollar.
// Metinlerin hepsi ana süreçten etkin dilde gelir (durum.metin). Pano, ekran ve bağlam yalnız düğmelere basılınca okunur (ana süreçte).
import { LOGO } from '/ortak/simge.js';
import { canliKayitBaslat } from '/bilesen/ses-canli-kayit.js';

const k = window.katman;
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let d = null, sonKip = null;
let canli = null, toplu = null, mikBas = 0, mikSaat = null, optTutulu = false;

$('logo').innerHTML = LOGO; $('hap').innerHTML = `<span class="damla">${LOGO}</span>`;
const girdi = $('girdi');

function ciz() {
  if (!d) return;
  const m = d.metin;
  document.documentElement.dataset.tema = d.tema;
  const panel = d.kip === 'panel';
  $('hap').hidden = d.kip !== 'hap'; $('panel').hidden = !panel;
  const hap = $('hap');
  hap.title = m.hap_ipucu; hap.classList.toggle('calisiyor', !!d.mesgul);
  if (d.hapKenar) hap.dataset.kenar = d.hapKenar; else delete hap.dataset.kenar;
  document.documentElement.style.setProperty('--kok', d.panelKok); // panel hapın olduğu köşeden büyüyerek açılır
  if (!panel) { sonKip = d.kip; return; }
  $('kisayol').textContent = d.kisayol.replace('Alt', d.platform === 'darwin' ? 'Option' : 'Alt');
  $('profil').hidden = !d.profil; $('profil').textContent = d.profil || '';
  $('yeni').textContent = '+'; $('yeni').title = m['sohbet.yeni'];
  $('tema').title = m['tema.degistir']; $('kucult').title = m['sohbet.kucult'];
  const h = $('hesap'); h.hidden = !d.hesaplar.length;
  if (d.hesaplar.length) { h.innerHTML = d.hesaplar.map(x => `<option value="${x.no}"${x.no === d.hesap ? ' selected' : ''}>${esc(x.ad)}</option>`).join(''); }
  $('baglam').classList.toggle('izinsiz', !d.baglam.izin);
  $('baglam-satir').textContent = d.baglam.satir; $('baglam').title = d.baglam.ipucu || '';
  $('baglam-ac').checked = d.baglamAcik; $('baglam-yazi').textContent = m['baglam.ekle'];
  $('eylemler').innerHTML = d.eylemler.map(e => `<button type="button" data-eylem="${esc(e.id)}">${esc(e.ad)}</button>`).join('');
  sohbetCiz();
  $('uyari').hidden = !d.uyari; $('uyari').textContent = d.uyari;
  $('ekler').innerHTML = d.ogeler.map(o => `<span class="ek"><span title="${esc(o.onizleme)}">${esc(o.ad)}${o.onizleme ? `: ${esc(o.onizleme)}` : ''}</span><button type="button" data-ek="${esc(o.id)}" title="${esc(m['sohbet.kaldir'])}">×</button></span>`).join('');
  $('pano').textContent = m['pano.ekle']; $('ekran').textContent = m['ekran.ekle']; $('bridg3te').textContent = m['sohbet.bridg3te_ac'];
  girdi.placeholder = m['sohbet.giris']; $('mik').title = m['sohbet.mikrofon'];
  $('gonder').textContent = d.mesgul ? m['sohbet.durdur'] : m['sohbet.gonder'];
  if (sonKip !== 'panel') girdi.focus();
  sonKip = 'panel';
}

// Döküm: alta yapışık kaydırma (kullanıcı yukarı kaydırdıysa yerinde kalır).
function sohbetCiz() {
  const s = $('sohbet'), m = d.metin;
  const altta = s.scrollHeight - s.scrollTop - s.clientHeight < 40;
  const mesajlar = d.mesajlar.map(x => `<div class="m ${esc(x.rol)}">${esc(x.metin)}${x.ekler?.length ? `<small>${esc(x.ekler.join(', '))}</small>` : ''}</div>`).join('');
  const bekleyen = d.bekleyen ? `<div class="izin kanca">${esc(d.bekleyen.metni)}<div class="d"><button type="button" data-bekleyen="yolla">${esc(m['sohbet.yine_de_gonder'])}</button><button type="button" class="i" data-bekleyen="compact">${esc(m['sohbet.once_sikistir'])}</button></div></div>` : '';
  const izinler = d.izinler.map(i => `<div class="izin">${esc(i.metin)}<div class="d">${i.soru ? `<button type="button" data-ac>${esc(m['sohbet.bridg3te_ac'])}</button>`
    : `<button type="button" data-izin="${esc(i.id)}" data-karar="izin">${esc(m['sohbet.izin_ver'])}</button><button type="button" class="i" data-izin="${esc(i.id)}" data-karar="red">${esc(m['sohbet.reddet'])}</button>`}</div></div>`).join('');
  s.innerHTML = (mesajlar || izinler || bekleyen ? '' : `<div class="bos">${esc(m['sohbet.bos'])}</div>`) + mesajlar + izinler + bekleyen + (d.mesgul && !d.izinler.length ? `<div class="calisiyor">${esc(m['sohbet.calisiyor'])}</div>` : '');
  if (altta) s.scrollTop = s.scrollHeight;
}

async function gonder() {
  if (d?.mesgul) { await k.durdur(); return; }
  const metin = girdi.value;
  const r = await k.gonder(metin);
  if (!r?.bos && !r?.uyari && !r?.bekliyor) { girdi.value = ''; boyutla(); }
}
function boyutla() { girdi.style.height = 'auto'; girdi.style.height = `${Math.min(girdi.scrollHeight, 140)}px`; }

const mikD = $('mik'), mikSure = $('mik-sure');
function mikGoster() {
  const sn = Math.floor((Date.now() - mikBas) / 1000);
  mikSure.textContent = `${Math.floor(sn / 60)}:${String(sn % 60).padStart(2, '0')}`;
  mikSure.hidden = !(canli || toplu);
  mikD.classList.toggle('kayitta', !!(canli || toplu));
  mikD.title = canli || toplu ? d?.metin['sohbet.mikrofon_bitir'] : d?.metin['sohbet.mikrofon'];
  if (!canli && !toplu) mikD.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
}
function mikTemizle(iptal = true) {
  clearInterval(mikSaat); mikSaat = null;
  const c = canli; canli = null;
  if (c && iptal) c.iptal();
  mikGoster();
}
async function mikBaslat() {
  if (canli || toplu || d?.kip !== 'panel') return;
  if (!navigator.mediaDevices?.getUserMedia) { $('uyari').hidden = false; $('uyari').textContent = d?.metin['sohbet.mikrofon_destek_yok']; return; }
  let akim;
  try { akim = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch (e) {
    $('uyari').hidden = false;
    $('uyari').textContent = ['NotAllowedError', 'SecurityError'].includes(e?.name)
      ? d?.metin['sohbet.mikrofon_izin'] : (e?.message || d?.metin['sohbet.mikrofon_hata']);
    return;
  }
  if (d?.kip !== 'panel' || !mikD.isConnected || (!optTutulu && mikBekle)) { akim.getTracks().forEach(x => x.stop()); return; }
  try {
    const durum = await k.sesCanliDurum(true).catch(() => null);
    if (durum?.canli) canli = await canliKayitBaslat({ akim, girdi, dugme: mikD, kopru: k, dil: navigator.language });
    else {
      const tur = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(x => MediaRecorder.isTypeSupported(x)) || '';
      const kaydedici = new MediaRecorder(akim, tur ? { mimeType: tur } : undefined);
      const rec = { kaydedici, akim, parcalar: [], tur };
      toplu = rec;
      kaydedici.ondataavailable = e => { if (e.data.size) rec.parcalar.push(e.data); };
      kaydedici.start(1000);
    }
    mikBas = Date.now(); mikGoster(); mikSaat = setInterval(mikGoster, 250);
    mikSinir = setTimeout(mikBitir, 120000);
  } catch (e) { akim.getTracks().forEach(x => x.stop()); $('uyari').hidden = false; $('uyari').textContent = e?.message || d?.metin['sohbet.mikrofon_hata']; }
}
let mikSinir = null, mikBekle = false;
async function mikBitir(iptal = false) {
  clearTimeout(mikSinir); mikSinir = null;
  const c = canli, b = toplu; if (!c && !b) return;
  mikTemizle(false);
  if (b) {
    toplu = null;
    const kaydedici = b.kaydedici;
    if (iptal) { if (kaydedici.state !== 'inactive') kaydedici.stop(); b.parcalar.length = 0; b.akim.getTracks().forEach(x => x.stop()); mikGoster(); return; }
    await new Promise(resolve => { kaydedici.onstop = resolve; if (kaydedici.state === 'inactive') resolve(); else kaydedici.stop(); });
    b.akim.getTracks().forEach(x => x.stop());
    try {
      const blob = new Blob(b.parcalar, { type: kaydedici.mimeType || b.tur || 'audio/webm' }); b.parcalar.length = 0;
      if (blob.size) { const sonuc = await k.sesDesifre(new Uint8Array(await blob.arrayBuffer()), blob.type, navigator.language); if (sonuc?.metin) { girdi.setRangeText(`${girdi.value && !/\\s$/.test(girdi.value) ? ' ' : ''}${sonuc.metin}`, girdi.selectionStart, girdi.selectionEnd, 'end'); girdi.dispatchEvent(new Event('input', { bubbles: true })); } }
    } catch (e) { $('uyari').hidden = false; $('uyari').textContent = e?.message || d?.metin['sohbet.ses_hata']; }
    mikGoster(); return;
  }
  if (iptal) { c.iptal(); return; }
  try { await c.bitir(); } catch (e) { $('uyari').hidden = false; $('uyari').textContent = e?.message || d?.metin['sohbet.ses_hata']; }
  mikGoster(); girdi.focus();
}
mikD.onclick = () => (canli || toplu) ? mikBitir() : (mikBekle = false, mikBaslat());

// Hap: tıklama ile sürükleme ana süreçte ayrılır (eşik); burada yalnız işaretçi olayları iletilir.
const hapD = $('hap');
hapD.addEventListener('pointerdown', e => { if (e.button !== 0) return; hapD.setPointerCapture(e.pointerId); hapD.classList.add('surukleniyor'); k.hapBas(); });
hapD.addEventListener('pointermove', e => { if (hapD.hasPointerCapture(e.pointerId)) k.hapGit(); });
const hapBitir = e => { if (!hapD.hasPointerCapture(e.pointerId)) return; hapD.releasePointerCapture(e.pointerId); hapD.classList.remove('surukleniyor'); k.hapBirak(); };
hapD.addEventListener('pointerup', hapBitir);
hapD.addEventListener('pointercancel', hapBitir);
hapD.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); k.hapTikla(); } }); // klavyeyle açma korunur
$('kucult').onclick = () => k.esc();
$('tema').onclick = () => k.tema();
$('yeni').onclick = () => k.yeni();
$('hesap').onchange = e => k.hesap(e.target.value);
$('baglam-ac').onchange = e => k.baglamAc(e.target.checked);
$('pano').onclick = () => k.panoEkle();
$('ekran').onclick = () => k.ekranEkle();
$('bridg3te').onclick = () => k.bridg3teAc();
$('gonder').onclick = gonder;
$('eylemler').onclick = e => { const b = e.target.closest('[data-eylem]'); if (b) k.eylem(b.dataset.eylem); };
$('ekler').onclick = e => { const b = e.target.closest('[data-ek]'); if (b) k.ekKaldir(b.dataset.ek); };
$('sohbet').onclick = e => {
  const b = e.target.closest('[data-izin]');
  if (b) k.izin(b.dataset.izin, b.dataset.karar);
  else if (e.target.closest('[data-bekleyen]')) k.bekleyenEylem(e.target.closest('[data-bekleyen]').dataset.bekleyen);
  else if (e.target.closest('[data-ac]')) k.bridg3teAc();
};
girdi.addEventListener('input', boyutla);
girdi.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); gonder(); }
});
// Esc: HAP'a dön ve önceki uygulamaya odağı geri ver.
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); if (canli || toplu) mikBitir(true); k.esc(); return; }
  // ⌥ tek başına 0,5 sn basılı tutulursa kayıt başlar; araya başka tuş girerse (⌥ ile @, # gibi karakterler) iptal.
  const altMi = e.key === 'Alt' || e.code === 'AltLeft' || e.code === 'AltRight';
  if (!altMi) { clearTimeout(altSaat); altSaat = null; return; }
  if (e.repeat || altSaat || d?.kip !== 'panel' || canli || toplu) return;
  altSaat = setTimeout(() => { altSaat = null; mikBekle = false; optTutulu = true; mikBaslat(); }, 500);
});
let altSaat = null;
document.addEventListener('keyup', e => {
  if (!(e.key === 'Alt' || e.code === 'AltLeft' || e.code === 'AltRight')) return;
  clearTimeout(altSaat); altSaat = null;
  if (!optTutulu) return;
  optTutulu = false; if (canli || toplu) mikBitir(); else mikBekle = true;
});
window.addEventListener('blur', () => { optTutulu = false; if (canli || toplu) mikBitir(); });

k.onDurum(x => { d = x; if (d.kip !== 'panel' && (canli || toplu)) mikBitir(true); ciz(); });
k.onOdak(() => girdi.focus());
k.durum().then(x => { d = x; ciz(); });
