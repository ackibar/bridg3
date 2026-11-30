// Oturum ayrıntısı, yeni oturum ekranı ve iki ekranın paylaştığı izin kartı.

import { medyaYollari, medyaKartlari, medyaBagla, yerindeCiz } from './medya.js';
import { api, esc, proje, once, rozet, toast, DURUM, imzaliApi, ozetHex } from './depo.js';
import { ekAraclari } from './ekleme.js';
import { kutuphaneSecici } from './kutuphane.js';
import { onbellekBilgisi, onbellekCipi, sikistir } from './eklentiler.js';
import { simge, geriDugmesi } from './simge.js';
import { t, etkinDil, yerelKod, kodluCevir } from './dil/dil.js';
import { terminaleGonder } from './terminal.js';
import { hesapNoktasi, yuvaEtiketi, yuvaMetni, yuvaBilgisi, hesapSecici, hesapAdi, secimHatasi } from './hesap.js';
import { soruOlayi } from './soru-olay.js';

// Her hesap kendi rengiyle görünür (aynı hesabın yuvaları aynı renk); yeşil yalnız "çevrimiçi" ve başarı içindir.
// Çevrimdışı yuvanın noktası içi boş halka olur (CSP style="" engellediği için sınıfla). Bkz. hesap.js.
export const cihazNoktasi = hesapNoktasi;

// Yanıttaki kod bloğu kartı: Kopyala; "Terminalde çalıştır" komutu Terminal ekranında düzenlenebilir açar
// (doğrudan çalıştırmaz; kullanıcı orada Çalıştır der, bkz. terminal.js).
const kodKarti = (kod, cihaz) => `<div class="kod-kart"><div class="kod">${esc(kod)}</div><div class="kod-alt">`
  + `<button type="button" class="calistir" data-terminal="${esc(cihaz)}">${simge('terminal', 16)}${t('oturum.kod.terminalde_calistir', { cihaz: esc(cihaz) })}</button>`
  + `<button type="button" data-kopyala>${t('ortak.kopyala')}</button></div></div>`;

// Açık oturumun klasörü: kod kartındaki komut Terminal'de bu klasörde açılır (aynı cihazdaysa).
let sohbetBaglami = null;

document.addEventListener('click', async e => {
  const hedef = e.target.closest('[data-terminal]');
  if (hedef) {
    const komut = hedef.closest('.kod-kart')?.querySelector('.kod')?.textContent || '';
    return terminaleGonder({ komut, cihaz: hedef.dataset.terminal, cwd: sohbetBaglami?.cihaz === hedef.dataset.terminal ? sohbetBaglami.cwd : '' });
  }
  const b = e.target.closest('[data-kopyala]');
  if (!b) return;
  const metin = b.closest('.kod-kart')?.querySelector('.kod')?.textContent || '';
  try { await navigator.clipboard.writeText(metin); }
  catch {
    // Güvenli bağlam (https) yoksa pano API'si çalışmaz: gizli metin kutusuyla kopyalanır.
    const alan = document.createElement('textarea');
    alan.value = metin; alan.setAttribute('readonly', ''); alan.className = 'gizli-pano';
    document.body.append(alan); alan.select();
    const tamam = document.execCommand('copy');
    alan.remove();
    if (!tamam) return toast(t('oturum.kod.kopyalanamadi'));
  }
  b.textContent = t('ortak.kopyalandi');
  setTimeout(() => { b.textContent = t('ortak.kopyala'); }, 1500);
});

// Telefonda sade görünüm: kod blokları kart olur, markdown işaretleri temizlenir.
export function sadeMetin(m, cihaz = 'Mac') {
  const parca = String(m ?? '').split(/```[^\n]*\n?([\s\S]*?)(?:```|$)/);
  return parca.map((p, i) => {
    if (i % 2) return p.trim() ? kodKarti(p.replace(/^\n+/, '').trimEnd(), cihaz) : '';
    // Kod kartı blok öğedir: çevresindeki boş satırlar (balon pre-wrap) büyük boşluk bırakmasın.
    if (i > 0) p = p.replace(/^[ \t]*\n\s*/, '');
    if (i < parca.length - 1) p = p.replace(/\s*\n[ \t]*$/, '');
    return esc(p.replace(/^#{1,6}\s+/gm, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`\n]+)`/g, '$1').replace(/\n{3,}/g, '\n\n'));
  }).join('').trim();
}

// Komut/araç özetinde yalnız ilk satır görünür, tamamı dokununca açılır.
function kisaKod(m) {
  const s = String(m ?? '').trim(), ilk = s.split('\n')[0];
  return ilk.length > 90 || s.includes('\n')
    ? `<details class="kod-kat"><summary>${esc(ilk.slice(0, 90))}…</summary><div class="kod">${esc(s)}</div></details>`
    : `<div class="kod">${esc(s)}</div>`;
}

// Claude'un seçenekli sorusu: her soru için seçenek düğmeleri (çoklu seçimde birden fazla) ve "Diğer".
function soruKarti(i, sorular) {
  return `<div class="kart izin soru" data-izin="${esc(i.id)}">
    <div class="bas"><span>${simge('soru', 18)}${t('izin.soru.baslik')}</span></div>
    <div class="alt">${esc(proje(i.cwd))}${i.baslik ? ` · ${esc(i.baslik)}` : ''}</div>
    ${sorular.map((q, n) => `<div class="soru-blok" data-soru="${n}" data-coklu="${q.multiSelect ? 1 : ''}">
      <p class="soru-metin">${q.header ? `<b>${esc(q.header)}</b> · ` : ''}${esc(q.question)}</p>
      ${(q.options || []).map(o => `<button class="secenek" data-etiket="${esc(o.label)}"><b>${esc(o.label)}</b>${o.description ? `<small>${esc(o.description)}</small>` : ''}</button>`).join('')}
      <input class="diger" placeholder="${esc(t('izin.soru.diger'))}" maxlength="2000"></div>`).join('')}
    <div class="satir">
      <button class="dugme ana" data-cevapla>${t('izin.soru.cevapla')}</button>
      <button class="dugme tehlike" data-karar="red">${t('ortak.reddet')}</button>
    </div></div>`;
}

function planKarti(i) {
  return `<div class="kart izin plan" data-izin="${esc(i.id)}">
    <div class="bas"><span>${simge('plan', 18)}${t('izin.plan.baslik')}</span></div>
    <div class="alt">${esc(proje(i.cwd))}${i.baslik ? ` · ${esc(i.baslik)}` : ''}</div>
    <div class="plan-metin">${sadeMetin(i.ozet || '', i.cihaz)}</div>
    <div class="satir">
      <button class="dugme ana" data-karar="izin">${t('izin.plan.onayla')}</button>
      <button class="dugme tehlike" data-karar="red">${t('izin.plan.reddet')}</button>
    </div></div>`;
}

// Kanca özeti bazen aracın adıyla başlar ("Bash: npm test"): kartta "Bash: Bash: …" olmasın diye önek atılır.
const aracsiz = (arac, ozet) => { const k = String(ozet ?? '').trim(); return arac && k.startsWith(`${arac}:`) ? k.slice(arac.length + 1).trim() : k; };

// Görev başlatma onayı (yerel/gorev-onay.js): işçi yuvasına gelen görev başlasın mı. Özet "başlık\nkimden → kime\n\nmetin";
// onay özete bağlı imzayla gider (izinBagla), Başlat izin, Reddet red sayılır.
function gorevOnayKarti(i) {
  const [baslik = '', yol = '', ...metin] = String(i.ozet || '').split('\n');
  return `<div class="kart izin" data-izin="${esc(i.id)}">
    <div class="bas"><span>${simge('kilit', 18)}${t('izin.gorev.baslik')}</span><span class="izin-durum">${esc(yol)}</span></div>
    <p><b>${esc(baslik)}</b></p>
    <div class="plan-metin">${esc(metin.join('\n').trim())}</div>
    <div class="satir">
      <button class="dugme ana" data-karar="izin">${t('izin.gorev.baslat')}</button>
      <button class="dugme tehlike" data-karar="red">${t('ortak.reddet')}</button>
    </div></div>`;
}

// sade: ana ekrandaki kısa kart ("Win-2 · izin bekliyor · Bash: npm run build", İzin ver / Reddet).
// Komutun tamamı, "Hep izin ver" ve oturuma geçiş, özete dokununca açılan ayrıntıdadır.
export function izinKarti(i, { sade = false, durum = null } = {}) {
  let sorular = null;
  try { sorular = i.veri ? JSON.parse(i.veri) : null; } catch {}
  if (sorular?.length) return soruKarti(i, sorular);
  if (i.arac === 'ExitPlanMode') return planKarti(i);
  if (i.arac === 'GorevOnay') return gorevOnayKarti(i);
  if (sade) {
    const komut = aracsiz(i.arac, i.ozet);
    return `<div class="kart izin sade" data-izin="${esc(i.id)}">
    <div class="bas">${cihazNoktasi(durum, i.cihaz)}<span class="izin-proje">${esc(proje(i.cwd))}</span><span class="izin-durum">${t('izin.bekliyor')}</span></div>
    <details class="izin-detay"><summary><span>${esc(i.arac)}${komut ? `: ${esc(komut.split('\n')[0])}` : ''}</span></summary>
      ${komut ? `<div class="kod">${esc(komut)}</div>` : ''}
      ${i.baslik ? `<div class="alt">${esc(i.baslik)}</div>` : ''}
      <div class="satir bosluk"><button class="dugme kucuk" data-karar="hep">${t('izin.hep')}</button>${i.oturum ? `<button class="dugme kucuk" data-git="${esc(i.oturum)}">${t('izin.oturumu_ac')}</button>` : ''}</div>
    </details>
    <div class="satir">
      <button class="dugme ana" data-karar="izin">${t('ortak.izin_ver')}</button>
      <button class="dugme tehlike" data-karar="red">${t('ortak.reddet')}</button>
    </div></div>`;
  }
  return `<div class="kart izin" data-izin="${esc(i.id)}">
    <div class="bas"><span>${simge('kilit', 18)}${esc(i.arac)}</span></div>
    <div class="alt">${esc(proje(i.cwd))}${i.baslik ? ` · ${esc(i.baslik)}` : ''}</div>
    ${i.ozet ? kisaKod(aracsiz(i.arac, i.ozet)) : ''}
    <div class="satir">
      <button class="dugme ana" data-karar="izin">${t('ortak.izin_ver')}</button>
      <button class="dugme" data-karar="hep">${t('izin.hep')}</button>
      <button class="dugme tehlike" data-karar="red">${t('ortak.reddet')}</button>
    </div></div>`;
}

export function izinBagla(kok, u) {
  kok.querySelectorAll('.soru .secenek').forEach(b => b.onclick = () => {
    const blok = b.closest('.soru-blok');
    if (!blok.dataset.coklu) blok.querySelectorAll('.secenek').forEach(x => x !== b && x.classList.remove('secili'));
    b.classList.toggle('secili');
  });
  kok.querySelectorAll('.soru [data-cevapla]').forEach(b => b.onclick = async () => {
    const kart = b.closest('[data-izin]'), id = kart.dataset.izin;
    let sorular = [];
    try { sorular = JSON.parse((u.durum?.izinler || []).find(x => x.id === id)?.veri || '[]'); } catch {}
    const cevaplar = {};
    for (const blok of kart.querySelectorAll('.soru-blok')) {
      const q = sorular[Number(blok.dataset.soru)];
      const secilen = [...blok.querySelectorAll('.secenek.secili')].map(x => x.dataset.etiket);
      const diger = blok.querySelector('.diger').value.trim();
      if (diger) secilen.push(diger);
      if (!secilen.length) return toast(t('izin.soru.cevaplanmadi', { soru: q?.header || q?.question || t('izin.soru.soru') }));
      cevaplar[q.question] = secilen.join(', ');
    }
    kart.querySelectorAll('button').forEach(x => { x.disabled = true; });
    try {
      const ozet = await ozetHex(((u.durum?.izinler || []).find(x => x.id === id)?.ozet || '').trim());
      await imzaliApi(`/t/izin/${id}`, { karar: 'izin', cevaplar }, { tur: 'izin', izin: id, karar: 'izin', ozet, cevaplar });
      toast(t('izin.soru.gonderildi'));
    } catch (e) { toast(e.message); }
    u.yenile();
  });
  kok.querySelectorAll('[data-izin] [data-karar]').forEach(b => b.onclick = async () => {
    const id = b.closest('[data-izin]').dataset.izin;
    let mesaj;
    if (b.dataset.karar === 'red') {
      mesaj = prompt(t('izin.red_neden'));
      if (mesaj === null) return;
    }
    b.closest('.kart').querySelectorAll('button').forEach(x => { x.disabled = true; });
    try {
      const karar = b.dataset.karar;
      const ozet = await ozetHex(((u.durum?.izinler || []).find(x => x.id === id)?.ozet || '').trim());
      await imzaliApi(`/t/izin/${id}`, { karar, mesaj: mesaj || undefined }, { tur: 'izin', izin: id, karar, ozet, mesaj: mesaj || undefined });
      toast(t({ izin: 'izin.verildi', hep: 'izin.hep_verildi', red: 'ortak.reddedildi' }[b.dataset.karar]));
    } catch (e) { toast(e.message); }
    u.yenile();
  });
}

// --- Oturum ayrıntısı ---

const SISTEM = ['basladi', 'kapandi'];

// Claude'un sorusu (AskUserQuestion): soru metni ve numaralı seçenekler; cevap izin kartından (soruKarti) verilir.
function soruOlayHtml(sorular, izin) {
  return `<div class="olay soru-olay${izin ? ' izin' : ''}">${simge('soru', 12)}<div>${sorular.map(q => `<p>${q.baslik ? `<b>${esc(q.baslik)}</b> · ` : ''}${esc(q.soru)}</p>${q.secenekler.length ? `<ol>${q.secenekler.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}`).join('')}</div></div>`;
}

function olayHtml(o, cihaz) {
  if ((o.tur === 'arac' || o.tur === 'izin') && soruOlayi(o.metin)) return soruOlayHtml(soruOlayi(o.metin), o.tur === 'izin');
  const zaman = `<span class="zaman">${esc(once(o.zaman))}</span>`;
  switch (o.tur) {
    case 'istem': return `<div class="balon ben">${esc(o.metin)}<span class="kaynak">${esc(once(o.zaman))}</span></div>`;
    case 'telefon': return `<div class="balon ben">${esc(o.metin)}<span class="kaynak">${simge('telefon', 12)}${t('oturum.telefondan')} · ${esc(once(o.zaman))}</span></div>`;
    // Yanıtta geçen ses, video ve görseller balonun altında kart olur (medya.js; dosya Mac'ten dokununca gelir).
    case 'bitti': return o.metin ? `<div class="balon claude" data-olay="${o.id}">${sadeMetin(o.metin, cihaz)}<span class="zaman-satir">${zaman}<button class="oku" data-oku="${o.id}" aria-label="${esc(t('oturum.sesli_oku'))}">${simge('ses', 16)}</button></span></div>${medyaKartlari(medyaYollari(o.metin), cihaz)}` : '';
    case 'yazi': return `<div class="balon claude ara">${sadeMetin(o.metin, cihaz)}${zaman}</div>`;
    case 'hata': return `<div class="balon claude hata">${simge('uyari', 16)} ${esc(o.metin || t('durum.hata'))}${zaman}</div>`;
    case 'arac': return `<div class="olay">${esc(o.metin)}</div>`;
    case 'izin': return `<div class="olay izin">${simge('kilit', 12)} ${esc(o.metin)}</div>`;
    case 'uyari': { const c = o.metinKod ? kodluCevir(o.metinKod) : null; return `<div class="olay uyari">${esc(c || o.metin)} · ${esc(once(o.zaman))}</div>`; }
    case 'onay': return `<div class="olay sistem">${esc(o.metin || t('durum.onay'))}</div>`;
    default: return SISTEM.includes(o.tur) ? `<div class="olay sistem">${t(`oturum.sistem.${o.tur}`)} · ${esc(once(o.zaman))}</div>` : '';
  }
}

// Art arda gelen araç adımları tek satırda toplanır: "6 adım · Bash, Read, Edit".
const degisimVerisi = o => { try { return JSON.parse(o.metin); } catch { return null; } };
const dosyaAdi = d => String(d || '?').split('/').pop();

// Metni telefonun sesiyle okur: kod blokları ve markdown işaretleri atlanır.
function sesliOku(m) {
  if (!('speechSynthesis' in window)) return toast(t('oturum.sesli_desteklenmiyor'));
  speechSynthesis.cancel();
  const metin = String(m || '').replace(/```[\s\S]*?(```|$)/g, ` ${t('oturum.sesli_kod')} `).replace(/[#*`_>|]/g, '').replace(/\[(.+?)\]\(.+?\)/g, '$1').replace(/\s+/g, ' ').trim();
  // Uzun metin parçalara bölünür (bazı Android sesleri uzun metni yarıda keser).
  const parcalar = metin.match(/[^.!?…]{1,220}[.!?…]*/g) || [];
  // Telefonun seçili dilindeki ses.
  const dil = etkinDil();
  const ses = speechSynthesis.getVoices().find(v => v.lang?.toLowerCase().startsWith(dil));
  for (const p of parcalar) {
    const s = new SpeechSynthesisUtterance(p.trim());
    s.lang = yerelKod(dil);
    if (ses) s.voice = ses;
    speechSynthesis.speak(s);
  }
  okumaCubugu();
}

// Okuma sürdükçe (sohbetten çıkılsa da) üstte çubuk görünür; Durdur sırayı boşaltır.
function okumaCubugu() {
  const cubuk = document.getElementById('okuma');
  if (!cubuk) return;
  document.getElementById('okumaDur').onclick = () => { speechSynthesis.cancel(); cubuk.hidden = true; };
  cubuk.hidden = false;
  clearInterval(okumaCubugu.z);
  okumaCubugu.z = setInterval(() => {
    if (speechSynthesis.speaking || speechSynthesis.pending) return;
    cubuk.hidden = true; clearInterval(okumaCubugu.z);
  }, 700);
}

// Turun dosya değişiklikleri: dosya başına toplam +/− ve fark; "Geri al" Claude'a geri aldırır.
function degisimKarti(liste) {
  const dosyalar = new Map();
  for (const x of liste) {
    const v = dosyalar.get(x.d) || { d: x.d, a: 0, s: 0, f: [], yeni: false };
    v.a += Number(x.a) || 0; v.s += Number(x.s) || 0; v.yeni ||= !!x.yeni; if (x.f) v.f.push(x.f);
    dosyalar.set(x.d, v);
  }
  const d = [...dosyalar.values()];
  const a = d.reduce((n, x) => n + x.a, 0), s = d.reduce((n, x) => n + x.s, 0);
  return `<details class="degisim"><summary>${simge('belge', 16)}${t('oturum.degisim.ozet', { n: d.length })} · <span class="arti">+${a}</span> <span class="eksi">−${s}</span></summary>
    ${d.map(x => `<details class="dosya"><summary><span>${x.yeni ? `<em class="etiket">${t('oturum.degisim.yeni')}</em> ` : ''}${esc(dosyaAdi(x.d))}</span><span><span class="arti">+${x.a}</span> <span class="eksi">−${x.s}</span></span></summary>
      <div class="alt">${esc(x.d)}</div>
      <div class="kod fark">${x.f.join('\n…\n').split('\n').map(l => `<span class="${l.startsWith('+') ? 'arti' : l.startsWith('-') ? 'eksi' : ''}">${esc(l)}</span>`).join('')}</div>
      <button class="dugme kucuk" data-geri="${esc(x.d)}">${simge('geriAl', 16)}${t('oturum.degisim.geri_al')}</button></details>`).join('')}</details>`;
}

export function akisHtml(olaylar, cihaz) {
  const sonuc = [];
  let tur = []; // son istemden beri dosya değişiklikleri; tur bitince özet kartı olur
  for (let i = 0; i < olaylar.length; i++) {
    const o = olaylar[i];
    if (o.tur === 'istem' || o.tur === 'telefon') tur = [];
    if ((o.tur !== 'arac' && o.tur !== 'degisim') || soruOlayi(o.metin)) { // soru araç adımlarına katlanmaz
      sonuc.push(olayHtml(o, cihaz));
      if (o.tur === 'bitti' && tur.length) { sonuc.push(degisimKarti(tur)); tur = []; }
      continue;
    }
    const grup = [];
    while (i < olaylar.length && (olaylar[i].tur === 'arac' || olaylar[i].tur === 'degisim') && !soruOlayi(olaylar[i].metin)) {
      const x = olaylar[i++];
      if (x.tur === 'degisim') {
        const v = degisimVerisi(x);
        if (v) tur.push(v);
        grup.push({ ...x, tur: 'arac', metin: v ? `${v.yeni ? 'Write' : 'Edit'}: ${v.d} (+${v.a} −${v.s})` : x.metin });
      } else grup.push(x);
    }
    i--;
    const adlar = [...new Set(grup.map(o => String(o.metin || '').split(':')[0]))];
    sonuc.push(`<details class="araclar"><summary>${t('oturum.adim', { n: grup.length })} · ${esc(adlar.slice(0, 4).join(', '))}${adlar.length > 4 ? '…' : ''}</summary>${grup.map(x => olayHtml(x, cihaz)).join('')}</details>`);
  }
  return sonuc.join('');
}

// Yalnız mesajın nereye gideceği belirsizken kısa bir not.
function yazmaNotu(d) {
  if (d === 'onay') return t('oturum.not.onay');
  if (d === 'calisiyor') return t('oturum.not.calisiyor');
  if (d === 'kapandi') return t('oturum.not.kapandi');
  if (d && d !== 'yanit') return t('oturum.not.masaustu');
  return '';
}

// Telefondan başlatma/sürdürmede seçilebilen modeller (değer: claude --model / masaüstünde /model).
// İşlev: metinler çizim anında etkin dilde (modül yüklenirken dil henüz seçilmemiş olabilir). bos: ilk seçeneğin adı.
export const modelSecenek = (bos = t('oturum.model.varsayilan')) => [['', bos], ['opus', 'Opus 5.5'], ['sonnet', 'Sonnet 5.5'], ['haiku', 'Haiku 4.5'], ['fable', 'Fable 5.1']]
  .map(([d, ad]) => `<option value="${d}">${esc(ad)}</option>`).join('');
export const eforSecenek = (bos = t('oturum.efor.varsayilan')) => [['', bos], ...['low', 'medium', 'high', 'xhigh', 'max'].map(d => [d, t(`oturum.efor.${d}`)])]
  .map(([d, ad]) => `<option value="${d}">${esc(ad)}</option>`).join('');

// Başlıktaki model: oturumun bildirdiği, yoksa telefondan bu oturuma son seçilen (komut ya da "Değiştir").
const MODEL_AD = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable' };
function modelAdi(oturum, d) {
  let yerel = '';
  try { yerel = localStorage.getItem(`model:${oturum.id}`) || ''; } catch {}
  const komut = (d?.komutlar || []).filter(k => k.oturum === oturum.id && k.model).sort((a, b) => b.guncel - a.guncel)[0];
  const m = String(oturum.model || yerel || komut?.model || '').toLowerCase();
  return MODEL_AD[Object.keys(MODEL_AD).find(k => m.includes(k))] || ''; // bilinmiyorsa hiç yazılmaz
}

export function oturumEkrani(kok, u, id, secenek = {}) {
  let olaylar = [], sonId = 0, oturum = null, bekleyen = [];
  kok.innerHTML = `
    <div class="ust sohbet-ust">${geriDugmesi()}
      <button class="hedef" id="modelAc" type="button" aria-label="${esc(t('oturum.hedef_aria'))}" aria-expanded="false"><span id="baslikNokta"></span><span id="hedefMetin">…</span>${simge('asagi', 14)}</button>
      <button class="dugme simge" id="otoOku" type="button" aria-label="${esc(t('oturum.oto_oku'))}" title="${esc(t('oturum.oto_oku'))}">${simge('sesKapali')}</button></div>
    <button class="oturum-adi" id="baslik" type="button" title="${esc(t('oturum.adini_degistir'))}"><span id="baslikMetin">…</span>${simge('kalem', 14)}</button>
    <div class="bilgi" id="bilgi"></div>
    <div class="akis" id="akis"></div>
    <div class="yazma"><div>
      <div class="not" id="not"></div>
      <div id="modelSatir" hidden><select class="cip-secim" id="model" title="${esc(t('yeni.model'))}">${modelSecenek(t('oturum.model_baslik'))}</select>
        <select class="cip-secim" id="efor" title="${esc(t('yeni.efor'))}">${eforSecenek(t('oturum.efor_baslik'))}</select>
        <button class="cip-secim" id="degistir" title="${esc(t('oturum.degistir_ipucu'))}">${t('oturum.degistir')}</button>
        <button class="cip-secim" id="sikistir" title="${esc(t('oturum.sikistir_ipucu'))}">${t('oturum.sikistir')}</button></div>
      <div class="ek-liste" id="ekListe" hidden></div>
      <div class="yaz-kutu"><span class="arac-dugmeler" id="araclar"></span>
        <textarea id="metin" rows="1" placeholder="${esc(t('oturum.mesaj_yaz'))}"></textarea>
        <span id="dugmeler"></span></div>
    </div></div>`;
  kok.querySelector('.geri').onclick = () => u.git('#sohbet');
  // Başlığa dokununca ad değişir; masaüstündeki oturum adı da değişir (/rename).
  kok.querySelector('#baslik').onclick = async () => {
    const ad = prompt(t('oturum.yeni_ad'), oturum?.baslik || '');
    if (!ad?.trim() || ad.trim() === oturum?.baslik) return;
    try {
      await imzaliApi(`/t/oturum/${id}/ad`, { ad: ad.trim() }, { tur: 'ad', oturum: id, ad: ad.trim().replace(/\s+/g, ' ').slice(0, 120) });
      oturum.baslik = ad.trim(); ciz();
      toast(t(oturum.durum === 'kapandi' ? 'oturum.ad_degisti' : 'oturum.ad_degisti_masaustu'));
    } catch (e) { toast(e.message); }
  };
  const metin = kok.querySelector('#metin');
  metin.oninput = () => { metin.style.height = 'auto'; metin.style.height = metin.scrollHeight + 'px'; };
  const araclar = ekAraclari(kok.querySelector('#araclar'), kok.querySelector('#ekListe'), metin);

  // Model/efor değişimi: oturuma masaüstünde "/model X" ve "/effort Y" komutları ayrı mesajlar olarak
  // gönderilir (ikincisi, birincisi işlensin diye biraz sonra).
  kok.querySelector('#modelAc').onclick = () => {
    const s = kok.querySelector('#modelSatir');
    s.hidden = !s.hidden;
    kok.querySelector('#modelAc').setAttribute('aria-expanded', String(!s.hidden));
  };
  kok.querySelector('#degistir').onclick = async () => {
    const komutlar = [kok.querySelector('#model').value && `/model ${kok.querySelector('#model').value}`,
      kok.querySelector('#efor').value && `/effort ${kok.querySelector('#efor').value}`].filter(Boolean);
    if (!komutlar.length) return toast(t('oturum.once_model_sec'));
    try {
      for (const [i, k] of komutlar.entries()) {
        if (i) { toast(t('oturum.komut_ardindan', { ilk: komutlar[0], sonraki: k })); await new Promise(r => setTimeout(r, 8000)); }
        await imzaliApi(`/t/oturum/${id}/surdur`, { metin: k, yer: 'masaustu' }, { tur: 'surdur', oturum: id, metin: k, yer: 'masaustu' });
      }
      toast(t('oturum.komut_gonderildi', { komutlar: komutlar.join(t('oturum.ve')) }));
      if (kok.querySelector('#model').value) try { localStorage.setItem(`model:${id}`, kok.querySelector('#model').value); } catch {}
      kok.querySelector('#model').value = kok.querySelector('#efor').value = '';
      kok.querySelector('#modelSatir').hidden = true;
      kok.querySelector('#modelAc').setAttribute('aria-expanded', 'false');
      yukle();
    } catch (e) { toast(e.message); }
  };

  if (secenek.odak) setTimeout(() => metin.focus(), 300);

  // Sesli okuma (telefonun kendi Türkçe sesi): hoparlör düğmesi o yanıtı okur; başlıktaki düğme açıkken
  // ekrandayken gelen her yeni yanıt kendiliğinden okunur.
  const okuDugme = kok.querySelector('#otoOku');
  let otoOku = false;
  try { otoOku = localStorage.getItem('otoOku') === '1'; } catch {}
  const okuCiz = () => { okuDugme.innerHTML = simge(otoOku ? 'ses' : 'sesKapali'); okuDugme.classList.toggle('acik', otoOku); okuDugme.setAttribute('aria-pressed', String(otoOku)); };
  okuCiz();
  okuDugme.onclick = () => {
    otoOku = !otoOku; okuCiz();
    try { localStorage.setItem('otoOku', otoOku ? '1' : '0'); } catch {}
    if (!otoOku) speechSynthesis?.cancel();
    toast(t(otoOku ? 'oturum.oto_oku_acik' : 'oturum.oto_oku_kapali'));
  };
  medyaBagla(kok.querySelector('#akis'));
  kok.querySelector('#akis').addEventListener('click', e => {
    const b = e.target.closest('[data-oku]');
    if (!b) return;
    const o = olaylar.find(x => String(x.id) === b.dataset.oku);
    if (o) sesliOku(o.metin);
  });
  // Değişiklik kartındaki "Geri al": Claude'a o dosyadaki son tur değişikliklerini geri aldırır.
  kok.querySelector('#akis').addEventListener('click', e => {
    const b = e.target.closest('[data-geri]');
    const ana = kok.querySelector('#dugmeler .ana');
    if (!b || !ana || !confirm(t('oturum.degisim.geri_al_onay', { dosya: b.dataset.geri.split('/').pop() }))) return;
    gonder(ana.dataset.t, t('oturum.degisim.geri_al_mesaj', { yol: b.dataset.geri }));
  });

  async function gonder(tur, hazir) {
    const m = hazir || metin.value.trim(), ekler = hazir ? [] : araclar.ekler(), ekImza = hazir ? [] : araclar.ekImza();
    if (!m && !ekler.length) return;
    try {
      if (tur === 'mesaj') {
        await imzaliApi(`/t/oturum/${id}/mesaj`, { metin: m, ekler }, { tur: 'mesaj', oturum: id, metin: m, ekler: ekImza });
        toast(t(oturum.durum === 'yanit' ? 'ortak.gonderildi' : 'oturum.siraya_alindi'));
      } else {
        const yer = tur === 'masaustu' ? 'masaustu' : 'arka';
        await imzaliApi(`/t/oturum/${id}/surdur`, { metin: m, ekler, yer }, { tur: 'surdur', oturum: id, metin: m, ekler: ekImza, yer });
        toast(t(tur === 'masaustu' ? 'oturum.masaustu_aciliyor' : 'oturum.arka_basladi'));
      }
      if (!hazir) { metin.value = ''; metin.oninput(); araclar.temizle(); }
      yukle();
    } catch (e) { toast(e.message); }
  }

  function ciz() {
    const d = oturum.durum;
    kok.querySelector('#baslikMetin').textContent = `${proje(oturum.cwd)} · ${oturum.baslik || t('oturum.varsayilan_ad')}`;
    kok.querySelector('#baslikNokta').innerHTML = cihazNoktasi(u.durum, oturum.cihaz);
    const model = modelAdi(oturum, u.durum);
    kok.querySelector('#hedefMetin').innerHTML = `${yuvaEtiketi(u.durum, oturum.cihaz)}${model ? `<small>${esc(model)}</small>` : ''}`;
    const ob = onbellekBilgisi(u, id);
    kok.querySelector('#bilgi').innerHTML = `${rozet(d)} <span title="${esc(oturum.cwd)}">${esc(oturum.cwd || '')}</span>`
      + (ob ? ` ${onbellekCipi(ob)}` : '');
    kok.querySelector('#sikistir').onclick = () => sikistir(oturum.cihaz, id);
    const izinler = (u.durum?.izinler || []).filter(i => i.oturum === id);
    const akis = kok.querySelector('#akis');
    const altta = window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;
    // Medya çalarken akış yeniden çizilmez (medya.js yerindeCiz); alınmış dosyalar kartlara geri konur.
    yerindeCiz(akis, akisHtml(olaylar, oturum.cihaz)
      + bekleyen.map(b => `<div class="balon ben sirada">${esc(b.metin)}<span class="zaman">${t('oturum.sirada')}</span></div>`).join('')
      + izinler.map(izinKarti).join(''));
    izinBagla(akis, u);
    if (altta) window.scrollTo(0, document.body.scrollHeight);
    kok.querySelector('#not').textContent = yazmaNotu(d, u.durum?.uzakta);
    const dugmeler = kok.querySelector('#dugmeler');
    const imza = `${d}|${u.durum?.uzakta}`;
    if (dugmeler.dataset.imza === imza) return;
    dugmeler.dataset.imza = imza;
    // Bekleyen/çalışan oturuma mesaj aynı turda girer; model yalnız sürdürürken seçilebilir.
    const liste = ['yanit', 'calisiyor', 'onay'].includes(d) ? [['mesaj', t('ortak.gonder'), 'ana']] : [['masaustu', t('oturum.mac_te_gonder'), 'ana']];
    dugmeler.innerHTML = liste.map(([tur, ad, s]) => `<button class="dugme yuvarlak ${s}" type="button" data-t="${tur}" aria-label="${esc(ad)}" title="${esc(ad)}">${simge('gonder', 20)}</button>`).join('');
    dugmeler.querySelectorAll('button').forEach(b => b.onclick = () => gonder(b.dataset.t));
  }

  async function yukle() {
    try {
      const v = await api('GET', `/t/oturum/${id}?sonra=${sonId}`);
      oturum = v.oturum; bekleyen = v.bekleyen;
      sohbetBaglami = { cihaz: oturum.cihaz, cwd: oturum.cwd || '' };
      // Canlı haber ve gönderme aynı anda yükletebilir: aynı olay iki kez eklenmesin.
      const yeni = v.olaylar.filter(o => o.id > sonId);
      // İlk yüklemede değil, sonradan gelen yanıtlar otomatik okunur.
      const okunacak = sonId && otoOku ? yeni.filter(o => o.tur === 'bitti' && o.metin).at(-1) : null;
      if (okunacak) sesliOku(okunacak.metin);
      if (yeni.length) { olaylar = olaylar.concat(yeni).slice(-400); sonId = yeni.at(-1).id; }
      ciz();
    } catch (e) { toast(e.message); }
  }

  // Geçmişten alınmış oturumun yazışması sunucuda yoksa Mac'ten istenir; gelince canlı haberle yenilenir.
  yukle().then(async () => {
    window.scrollTo(0, document.body.scrollHeight);
    if (oturum && !olaylar.length && oturum.kaynak === 'gecmis') {
      kok.querySelector('#akis').innerHTML = `<p class="bos">${t('oturum.gecmis_yukleniyor')}</p>`;
      try { await imzaliApi(`/t/oturum/${id}/gecmis`, {}, { tur: 'gecmis', oturum: id }); } catch (e) { toast(e.message); }
    }
  });
  return { yenile: yukle, durumGeldi: () => oturum && ciz() };
}

// Seçicideki klasör: "proje — ~/…/yol" ortadan kısaltılır (seçici kendisi sondan keser, yarım harf kalır).
export function ortaKisalt(metin, n) {
  const s = String(metin);
  if (s.length <= n) return s;
  const bas = Math.ceil((n - 1) / 2), son = Math.floor((n - 1) / 2);
  return `${s.slice(0, bas)}…${s.slice(s.length - son)}`;
}
// Yol proje adıyla bitiyorsa yalnız yol ("~/kopru-gelistirme"); değilse "proje — ~/…/yol". n: seçicinin sığdırdığı harf.
export function klasorEtiketi(k, makine = '', n = 38) {
  const yol = String(k).replace(/^\/Users\/[^/]+|^[A-Z]:\\Users\\[^\\]+/i, '~'), ek = makine ? ` · ${makine}` : '', ad = proje(k);
  if (yol.endsWith(`/${ad}`) || yol.endsWith(`\\${ad}`)) return `${ortaKisalt(yol, n - ek.length)}${ek}`;
  const kalan = n - ad.length - ek.length - 3;
  return `${ortaKisalt(ad, n - ek.length)}${kalan >= 8 && yol !== ad ? ` — ${ortaKisalt(yol, kalan)}` : ''}${ek}`;
}

// --- Yeni oturum ---

export function yeniEkrani(kok, u) {
  // Doğrudan açıldıysa (yenileme, bildirim) cihaz listesi henüz gelmemiştir: gelince yeniden çizilir.
  if (!u.durum) { kok.innerHTML = `<p class="bos">${t('ortak.yukleniyor')}</p>`; return { durumGeldi: () => u.git(location.hash) }; }
  kok.innerHTML = `
    <div class="ust">${geriDugmesi()}<h1>${t('yeni.baslik')}</h1></div>
    <label>${t('yeni.hesap')}</label>
    <div id="hesapKutu"></div>
    <label for="klasor">${t('yeni.klasor')}</label><select id="klasor"></select>
    <label for="metin">${t('yeni.gorev')}</label>
    <textarea id="metin" rows="6" placeholder="${esc(t('yeni.gorev_ipucu'))}"></textarea>
    <div class="ek-liste" id="ekListe" hidden></div>
    <div class="satir bosluk arac-dugmeler yazili" id="araclar"></div>
    <details id="kutupAc"><summary>${t('yeni.kutuphaneden')}</summary><div id="kutupKutu"></div></details>
    <label for="yer">${t('yeni.nerede')}</label>
    <select id="yer">
      <option value="masaustu">${t('yeni.yer.masaustu')}</option>
      <option value="arka">${t('yeni.yer.arka')}</option>
    </select>
    <label for="mod">${t('yeni.izinler')}</label>
    <select id="mod">
      <option value="auto">${t('yeni.mod.auto')}</option>
      <option value="acceptEdits">${t('yeni.mod.accept_edits')}</option>
      <option value="default">${t('yeni.mod.default')}</option>
    </select>
    <label for="model">${t('yeni.model')}</label>
    <select id="model">${modelSecenek()}</select>
    <label for="efor">${t('yeni.efor')}</label>
    <select id="efor">${eforSecenek()}</select>
    <label class="secim anahtarli"><input type="checkbox" id="chrome"><span><b>${t('yeni.chrome')}</b><small>${t('yeni.chrome_ipucu')}</small></span></label>
    <p class="ipucu">${t('yeni.ipucu')}</p>
    <button class="dugme ana buyuk genis-dugme" id="baslat">${t('yeni.baslat')}</button>`;
  kok.querySelector('.geri').onclick = () => u.git('#sohbet');
  const klasor = kok.querySelector('#klasor');
  // Klasörler: seçili hesabın açık olduğu makinelerde bilinenler (yuva başına /t/klasorler, makineye göre birleşik).
  let yukleme = 0;
  async function klasorler() {
    const n = ++yukleme, onceki = klasor.value;
    klasor.innerHTML = '<option value="">…</option>';
    const yuvalar = secici.yuvalar();
    const listeler = await Promise.all(yuvalar.map(y => api('GET', `/t/klasorler?tumu=1&cihaz=${encodeURIComponent(y)}`)
      .then(l => ({ y, ...l })).catch(() => ({ y, bilinen: [], diger: [] }))));
    if (n !== yukleme) return;
    const harita = new Map();
    for (const { y, bilinen, diger } of listeler) {
      for (const [k, son] of [...bilinen.map(k => [k, true]), ...diger.map(k => [k, false])]) {
        const g = harita.get(k) || { makineler: new Set(), son: false };
        g.makineler.add(yuvaBilgisi(u.durum, y).makine);
        g.son ||= son;
        harita.set(k, g);
      }
    }
    const coklu = new Set(yuvalar.map(y => yuvaBilgisi(u.durum, y).makine)).size > 1;
    const sec = ([k, g]) => `<option value="${esc(k)}" title="${esc(k)}" ${k === onceki ? 'selected' : ''}>${esc(klasorEtiketi(k, coklu ? [...g.makineler].join(', ') : ''))}</option>`;
    const l = [...harita];
    // En üstte ev klasörü (boş değer): klasör seçmek zorunlu değil, makineyi hesap/makine seçici belirler, oturum orada ev klasöründe açılır.
    klasor.innerHTML = `<option value="">${esc(t('yeni.ev_klasoru'))}</option>`
      + ((l.some(([, g]) => g.son) ? `<optgroup label="${esc(t('yeni.son_kullanilanlar'))}">${l.filter(([, g]) => g.son).map(sec).join('')}</optgroup>` : '')
      + (l.some(([, g]) => !g.son) ? `<optgroup label="${esc(t('yeni.diger_klasorler'))}">${l.filter(([, g]) => !g.son).map(sec).join('')}</optgroup>` : '')
      || `<option value="" disabled>${t(yuvalar.length ? 'yeni.klasor_yok' : 'yeni.hesap_kapali')}</option>`);
    secici.yenile();
  }
  const secici = hesapSecici(kok.querySelector('#hesapKutu'), u, { tur: 'oturum', baglam: () => ({ cwd: klasor.value }), degisti: () => klasorler() });
  klasor.onchange = () => secici.yenile();
  klasorler();
  const araclar = ekAraclari(kok.querySelector('#araclar'), kok.querySelector('#ekListe'), kok.querySelector('#metin'));
  let kutup = null;
  kok.querySelector('#kutupAc').ontoggle = e => { if (e.target.open && !kutup) kutup = kutuphaneSecici(kok.querySelector('#kutupKutu')); };
  kok.querySelector('#baslat').onclick = async () => {
    const metin = kok.querySelector('#metin').value.trim(), ekler = araclar.ekler();
    if (!metin && !ekler.length) return toast(t('yeni.gerekli'));
    // Seçimin sonucu bir yuvadır; imzalı niyete o girer (sunucu işi başka yere kaydıramaz).
    const s = await secici.sonuc();
    if (!s || s.hata) return toast(secimHatasi(s) || t('yeni.uygun_hesap_yok'));
    try {
      // Klasör seçilmediyse '~': o makinenin ev klasörü (makine os.homedir()'e çevirir).
      const govde = { cihaz: s.kime, cwd: klasor.value || '~', metin, ekler, mod: kok.querySelector('#mod').value, yer: kok.querySelector('#yer').value, chrome: kok.querySelector('#chrome').checked, model: kok.querySelector('#model').value || undefined, efor: kok.querySelector('#efor').value || undefined, kutuphane: kutup?.secili().length ? kutup.secili() : undefined };
      await imzaliApi('/t/komut', govde, { tur: 'yeni', ...govde, ekler: araclar.ekImza() });
      toast(t('yeni.baslatiliyor', { hesap: hesapAdi(s.hesapAd), makine: s.makine }));
      u.git('#sohbet');
    } catch (e) { toast(e.message); }
  };
  return {};
}

export { DURUM }; // depo.js: etkin dilde durum adları
