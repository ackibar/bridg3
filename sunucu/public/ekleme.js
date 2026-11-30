// Yazma alanına ses ve ek araçları: mikrofon → Whisper deşifresi metin kutusuna (konuşurken
// birkaç saniyede bir o ana kadarki kayıt deşifre edilip taslak olarak yazılır, bitince kesin metin),
// ataç → ses dosyasıysa deşifre, görselse küçültülüp yüklenir ve mesaja eklenir.

import { apiIkili, esc, toast, ozetHex } from './depo.js';
import { simge } from './simge.js';
import { t } from './dil/dil.js';

const SES_SIMGE = simge('mikrofon', 20);

const AZAMI_KENAR = 2000;
const AZAMI_KAYIT_SN = 600;
const CANLI_SINIR_SN = 180; // bundan uzun kayıtlarda taslak durur, yalnız bitince deşifre edilir

// O ana kadarki kayıt bu aralıkla deşifre edilir; kayıt uzadıkça seyrekleşir.
const canliAralik = sn => (sn < 60 ? 2500 : 5000);

// Görseli Claude için yeterli boyuta indirir; GIF ve küçük dosyalar olduğu gibi kalır.
async function kucult(dosya) {
  if (dosya.type === 'image/gif' || dosya.size < 400 * 1024) return dosya;
  const bmp = await createImageBitmap(dosya).catch(() => null);
  if (!bmp) return dosya;
  const oran = Math.min(1, AZAMI_KENAR / Math.max(bmp.width, bmp.height));
  const tuval = document.createElement('canvas');
  tuval.width = Math.round(bmp.width * oran); tuval.height = Math.round(bmp.height * oran);
  tuval.getContext('2d').drawImage(bmp, 0, 0, tuval.width, tuval.height);
  const blob = await new Promise(r => tuval.toBlob(r, 'image/jpeg', 0.86));
  return blob && blob.size < dosya.size ? new File([blob], dosya.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : dosya;
}

const iki = n => String(n).padStart(2, '0');
// Kamera girdisinden gelen dosyanın adı boşsa ya da "image.jpg" gibi genelse zaman damgalı ad verilir.
export function fotoAdi(ad, d = new Date()) {
  const s = String(ad || '').trim();
  if (s && !/^(image|photo|capture|camera|picture|unnamed|blob)(\.[a-z0-9]+)?$/i.test(s)) return s;
  return `foto-${d.getFullYear()}${iki(d.getMonth() + 1)}${iki(d.getDate())}-${iki(d.getHours())}${iki(d.getMinutes())}${iki(d.getSeconds())}.jpg`;
}

export function fotoDosyasi(dosya, simdi) {
  const ad = fotoAdi(dosya?.name, simdi);
  const tur = dosya?.type || 'image/jpeg';
  return ad === dosya?.name && tur === dosya?.type ? dosya : new File([dosya], ad, { type: tur, lastModified: dosya?.lastModified });
}

function metneEkle(alan, metin) {
  if (!metin) return toast(t('ekle.konusma_yok'));
  alan.value = alan.value.trim() ? `${alan.value.trimEnd()} ${metin}` : metin;
  alan.dispatchEvent(new Event('input'));
  alan.focus();
}

export function ekAraclari(araclarKutusu, listeKutusu, alan) {
  const ekler = []; // { id, ad, tur, onizleme }
  let kayit = null, sayac = null, baslangic = 0;
  araclarKutusu.innerHTML = `
    <button class="dugme yuvarlak" type="button" id="ekle" title="${esc(t('ekle.ekle_ipucu'))}" aria-label="${esc(t('ekle.dosya_ekle'))}">${simge('arti', 20)}<span class="yazi">${t('ekle.ek')}</span></button>
    <button class="dugme yuvarlak" type="button" id="ses" title="${esc(t('ekle.sesle_yaz'))}" aria-label="${esc(t('ekle.sesle_yaz'))}">${SES_SIMGE}<span class="yazi">${t('ekle.sesle_yaz')}</span></button>
    <input type="file" id="dosya" accept="image/*,audio/*,application/pdf" multiple hidden>
    <input type="file" id="fotoGirdi" accept="image/*" capture="environment" hidden>
    <div class="ek-menu" id="ekMenu" role="menu" hidden>
      <button type="button" role="menuitem" data-ek="cihaz">${simge('belge', 18)}<span>${t('ekle.cihazdan')}</span></button>
      <button type="button" role="menuitem" data-ek="foto">${simge('kamera', 18)}<span>${t('ekle.foto_cek')}</span></button>
    </div>`;
  const sesDugme = araclarKutusu.querySelector('#ses');
  const dosyaGirdi = araclarKutusu.querySelector('#dosya');
  const fotoGirdi = araclarKutusu.querySelector('#fotoGirdi');

  function listeCiz() {
    listeKutusu.hidden = !ekler.length;
    listeKutusu.innerHTML = ekler.map((e, i) => `
      <span class="ek">${e.onizleme ? `<img src="${e.onizleme}" alt="">` : simge('belge', 16)}
        <span>${esc(e.ad)}</span><button type="button" data-sil="${i}" aria-label="${esc(t('ekle.kaldir'))}">${simge('kapat', 16)}</button></span>`).join('');
    listeKutusu.querySelectorAll('[data-sil]').forEach(b => b.onclick = () => {
      const [e] = ekler.splice(Number(b.dataset.sil), 1);
      if (e.onizleme) URL.revokeObjectURL(e.onizleme);
      listeCiz();
    });
  }

  async function desifreEt(blob, taban) {
    const eski = sesDugme.innerHTML;
    sesDugme.disabled = true; sesDugme.classList.add('mesgul'); sesDugme.innerHTML = `<span class="donen" aria-hidden="true"></span><span class="yazi">${t('ekle.cevriliyor')}</span>`;
    try {
      const { metin } = await apiIkili('/t/desifre', blob);
      if (taban !== undefined) alan.value = taban; // canlı taslak kesin metinle değişir
      metneEkle(alan, metin);
    } catch (e) { toast(t('ekle.desifre_hata', { mesaj: e.message })); }
    sesDugme.disabled = false; sesDugme.classList.remove('mesgul'); sesDugme.innerHTML = eski;
    alan.classList.remove('taslak');
  }

  // Ses düzeyi: düğmenin çevresindeki halka sesle büyür; sessizlik sürerse uyarılır.
  let ses = null;
  function duzeyBaslat(akis) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const analiz = ctx.createAnalyser();
      analiz.fftSize = 512;
      ctx.createMediaStreamSource(akis).connect(analiz);
      const veri = new Uint8Array(analiz.fftSize);
      let enYuksek = 0, uyarildi = false;
      const t0 = Date.now();
      const dongu = () => {
        if (!ses) return;
        analiz.getByteTimeDomainData(veri);
        let top = 0;
        for (const v of veri) top += (v - 128) ** 2;
        const duzey = Math.min(1, Math.sqrt(top / veri.length) / 40);
        enYuksek = Math.max(enYuksek, duzey);
        sesDugme.style.boxShadow = `0 0 0 ${Math.round(3 + duzey * 14)}px color-mix(in srgb, var(--kirmizi) ${Math.round(25 + duzey * 45)}%, transparent)`;
        if (!uyarildi && Date.now() - t0 > 3000 && enYuksek < 0.08) { uyarildi = true; toast(t('ekle.ses_yok')); }
        ses.kare = requestAnimationFrame(dongu);
      };
      ses = { ctx };
      dongu();
    } catch { ses = null; }
  }
  function duzeyDurdur() {
    if (ses) { cancelAnimationFrame(ses.kare); ses.ctx.close().catch(() => {}); ses = null; }
    sesDugme.style.boxShadow = '';
  }

  function kaydiBitir() {
    clearInterval(sayac);
    if (kayit?.state === 'recording') kayit.stop();
  }

  sesDugme.onclick = async () => {
    if (kayit?.state === 'recording') return kaydiBitir();
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast(t('ekle.kayit_desteklenmiyor'));
    let akis;
    try { akis = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast(t('ekle.mikrofon_izni')); }
    const tur = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(x => MediaRecorder.isTypeSupported(x)) || '';
    const parcalar = [];
    const taban = alan.value; // kayıttan önce yazılmış metin; taslak bunun arkasına gelir
    const butun = () => new Blob(parcalar, { type: (kayit.mimeType || 'audio/webm').split(';')[0] });
    let canliMesgul = false, sonCanli = 0, sonBoy = 0, bitti = false;
    kayit = new MediaRecorder(akis, tur ? { mimeType: tur } : undefined);
    kayit.ondataavailable = e => e.data.size && parcalar.push(e.data);
    kayit.onstop = () => {
      bitti = true;
      akis.getTracks().forEach(iz => iz.stop());
      duzeyDurdur();
      sesDugme.classList.remove('kayit'); sesDugme.innerHTML = `${SES_SIMGE}<span class="yazi">${t('ekle.sesle_yaz')}</span>`;
      const blob = butun();
      if (blob.size) desifreEt(blob, taban); else alan.classList.remove('taslak');
    };
    // Konuşurken taslak: o ana kadarki kaydın tamamı deşifre edilir (parçalar tek başına çözülemez).
    async function canli(sn) {
      if (canliMesgul || bitti || sn > CANLI_SINIR_SN || Date.now() - sonCanli < canliAralik(sn) || parcalar.length === sonBoy) return;
      canliMesgul = true; sonCanli = Date.now(); sonBoy = parcalar.length;
      try {
        const { metin } = await apiIkili('/t/desifre', butun());
        if (!bitti && metin) {
          alan.value = taban.trim() ? `${taban.trimEnd()} ${metin}` : metin;
          alan.dispatchEvent(new Event('input'));
        }
      } catch {}
      canliMesgul = false;
    }
    kayit.start(1000);
    duzeyBaslat(akis);
    alan.classList.add('taslak');
    baslangic = Date.now();
    sesDugme.classList.add('kayit');
    const goster = () => {
      const sn = Math.floor((Date.now() - baslangic) / 1000);
      sesDugme.innerHTML = `${simge('durdur', 16)}<span>${Math.floor(sn / 60)}:${String(sn % 60).padStart(2, '0')}</span>`;
      if (sn >= AZAMI_KAYIT_SN) kaydiBitir(); else canli(sn);
    };
    goster();
    sayac = setInterval(goster, 500);
  };

  async function dosyalariEkle(girdi) {
    const dosyalar = [...girdi.files];
    girdi.value = '';
    for (const ham of dosyalar) {
      if (ham.type.startsWith('audio/') || ham.type.startsWith('video/')) { await desifreEt(ham); continue; }
      if (ekler.length >= 10) { toast(t('ekle.en_cok')); break; }
      const d = girdi === fotoGirdi || ham.type.startsWith('image/') || !ham.name ? fotoDosyasi(ham) : ham;
      try {
        toast(t('ekle.yukleniyor', { ad: d.name }));
        const k = d.type.startsWith('image/') ? await kucult(d) : d;
        const v = await apiIkili(`/t/ek?ad=${encodeURIComponent(k.name)}`, k);
        // İçeriğin özeti niyete girer; Mac indirdiği dosyayı buna göre doğrular.
        ekler.push({ ...v, ozet: await ozetHex(k), onizleme: k.type.startsWith('image/') ? URL.createObjectURL(k) : null });
        listeCiz();
      } catch (e) { toast(`${d.name}: ${e.message}`); }
    }
  }
  // Artı: küçük menü — cihazdan dosya seç ya da kamerayla fotoğraf çek.
  const ekMenu = araclarKutusu.querySelector('#ekMenu');
  araclarKutusu.style.position = 'relative';
  const menuKapat = () => { ekMenu.hidden = true; document.removeEventListener('pointerdown', disTik, true); };
  const disTik = e => { if (!ekMenu.contains(e.target) && !e.target.closest('#ekle')) menuKapat(); };
  araclarKutusu.querySelector('#ekle').onclick = () => {
    if (!ekMenu.hidden) return menuKapat();
    ekMenu.hidden = false;
    document.addEventListener('pointerdown', disTik, true);
  };
  ekMenu.querySelector('[data-ek="cihaz"]').onclick = () => { menuKapat(); dosyaGirdi.click(); };
  ekMenu.querySelector('[data-ek="foto"]').onclick = () => { menuKapat(); fotoGirdi.click(); };
  dosyaGirdi.onchange = () => dosyalariEkle(dosyaGirdi);
  fotoGirdi.onchange = () => dosyalariEkle(fotoGirdi);

  listeCiz();
  return {
    ekler: () => ekler.map(e => e.id),
    ekImza: () => ekler.map(e => ({ id: e.id, ozet: e.ozet })),
    temizle() { ekler.splice(0).forEach(e => e.onizleme && URL.revokeObjectURL(e.onizleme)); listeCiz(); },
  };
}
