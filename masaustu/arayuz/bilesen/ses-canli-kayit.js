// Canlı sesle yazma denetçisi: mikrofon akımını 16 kHz PCM'e çevirir, duraklamalarda bölümleri kesinleştirir, arada
// ~1 sn'de bir ara sonuç alır ve metni yazma kutusuna akıtır (ara metin soluk). Mikrofon düğmesinde ses düzeyine tepki
// veren çubuklar ve kayıt süresi. Saf hesaplar ses-canli.js'te; yazıya çevirme ana süreçte (kopru.sesCanli).
// Sessiz bölümler whisper'a hiç gönderilmez (plan: 'bekle' / 'at'); ana süreçte ayrıca Silero VAD vardır.

import { HIZ, KARE, ornekleyici, wavYap, rms, esikBul, plan, canliMetin, canliYaz, cubukDuzeyleri } from './ses-canli.js';

const ARA_ARALIK = 600; // ara sonuç en sık bu kadar ms'de bir (istek ~0,65 sn: neredeyse art arda)
const SIRA = [3, 1, 0, 2, 4]; // en alçak (en güçlü) bant ortadaki çubukta: dalga simetrik görünür

// akim: getUserMedia akımı (izin ve hata metinleri çağıranda). olay.hata(e): çevirme hatası (kayıt sürer).
// Döner: { bitir(): Promise (son bölümü kesinleştirir), iptal(), metin() }.
export async function canliKayitBaslat({ akim, girdi, dugme, kopru, dil, olay = {} }) {
  kopru.sesCanliDurum?.(true)?.catch?.(() => {}); // whisper-server ilk sözden önce hazır olsun
  const ctx = new AudioContext();
  await ctx.audioWorklet.addModule(new URL('./ses-isleyici.js', import.meta.url).href);
  const kaynak = ctx.createMediaStreamSource(akim);
  const isleyici = new AudioWorkletNode(ctx, 'b3-toplayici');
  const analiz = ctx.createAnalyser();
  analiz.fftSize = 512; analiz.smoothingTimeConstant = 0.5;
  const sessizCikis = ctx.createGain(); sessizCikis.gain.value = 0; // işleyici grafikte kalsın diye; hoparlöre ses gitmez
  kaynak.connect(isleyici); kaynak.connect(analiz); isleyici.connect(sessizCikis).connect(ctx.destination);

  // Bölüm tamponu: son kesinleşmeden bu yana gelen PCM ve 100 ms'lik enerji kareleri; tum: eşik için son 60 sn.
  const ornekle = ornekleyici(ctx.sampleRate);
  let pcm = new Float32Array(HIZ * 30), n = 0, kareler = [];
  const tum = [];
  isleyici.port.onmessage = e => {
    const c = ornekle(e.data);
    if (n + c.length > pcm.length) { const b = new Float32Array(Math.max(pcm.length * 2, n + c.length)); b.set(pcm.subarray(0, n)); pcm = b; }
    pcm.set(c, n); n += c.length;
    while ((kareler.length + 1) * KARE <= n) {
      const en = rms(pcm, kareler.length * KARE, (kareler.length + 1) * KARE);
      kareler.push(en); tum.push(en); if (tum.length > 600) tum.shift();
    }
  };
  const konusmaKaresi = () => { const e = esikBul(tum); return kareler.filter(x => x > e).length; };
  const kes = kare => { const s = Math.min(n, kare * KARE); pcm.copyWithin(0, s, n); n -= s; kareler = kareler.slice(kare); };

  // --- Metin: kesinleşen parçalar + ara metin, kutuda imlecin olduğu yerde ---
  const kesin = [];
  let ara = '', atla = 0, yer = { bas: girdi.selectionStart ?? girdi.value.length, onceki: '' }, kendim = false;
  const katman = document.createElement('div');
  katman.className = 'ses-katman';
  katman.setAttribute('aria-hidden', 'true');
  girdi.before(katman);
  girdi.parentElement.classList.add('ses-canli');
  girdi.classList.add('ses-yaziyor');

  function katmanCiz(deger, araBas, araSon) {
    const s = getComputedStyle(girdi);
    for (const o of ['font', 'letterSpacing', 'lineHeight', 'padding', 'textIndent', 'wordSpacing', 'tabSize']) katman.style[o] = s[o];
    Object.assign(katman.style, { top: `${girdi.offsetTop}px`, left: `${girdi.offsetLeft}px`, width: `${girdi.clientWidth}px`, height: `${girdi.clientHeight}px` });
    const ara_ = document.createElement('span');
    ara_.className = 'ara';
    ara_.textContent = deger.slice(araBas, araSon);
    katman.replaceChildren(deger.slice(0, araBas), ara_, deger.slice(araSon) + '\n');
    katman.scrollTop = girdi.scrollTop;
  }

  function yaz() {
    const metin = canliMetin(kesin.slice(atla), ara);
    let r = canliYaz(girdi.value, yer, metin, ara.trim().length);
    if (r.kopuk) { atla = kesin.length; ara = ''; r = canliYaz(girdi.value, { bas: girdi.value.length, onceki: '' }, ''); }
    if (r.deger !== girdi.value) {
      // Kullanıcının imleci: canlı metnin önündeyse yerinde, arkasındaysa kayar, içindeyse ya da sonundaysa yeni sona.
      const eski = { bas: r.bas, son: r.bas + yer.onceki.length }, fark = r.onceki.length - yer.onceki.length;
      const tasi = p => (p < eski.bas ? p : p > eski.son ? p + fark : r.imlec);
      const [a, b] = [tasi(girdi.selectionStart), tasi(girdi.selectionEnd)];
      kendim = true;
      girdi.value = r.deger;
      girdi.dispatchEvent(new Event('input', { bubbles: true }));
      kendim = false;
      girdi.setSelectionRange(a, b);
    }
    yer = { bas: r.bas, onceki: r.onceki };
    katmanCiz(r.deger, r.araBas, r.imlec);
  }
  const elle = () => { if (!kendim) yaz(); };
  const kaydir = () => { katman.scrollTop = girdi.scrollTop; };
  girdi.addEventListener('input', elle);
  yaz(); // kutunun yazısı saydamlaştı: katman hemen çizilsin (yoksa ilk sonuca dek kullanıcı metni görünmez)
  girdi.addEventListener('scroll', kaydir);

  // --- Çevirme döngüsü: tek istek uçuşta; sırayla ---
  let isP = null, sonGonderim = 0, sonN = 0, bitti = false, hataGosterildi = false;
  async function cevir(parca) {
    sonGonderim = Date.now();
    // Önceki metin ipucu olarak verilmez: kısa/sessize yakın parçada whisper ipucunu kopyalıyor (ölçüldü).
    try { return (await kopru.sesCanli(wavYap(parca), dil)).metin || ''; }
    catch (e) { if (!hataGosterildi) { hataGosterildi = true; olay.hata?.(e); } return ''; }
  }
  async function adim() {
    const p = plan(kareler, esikBul(tum));
    if (p.tur === 'at') { kes(p.kare); sonN = 0; }
    else if (p.tur === 'kesin') {
      const parca = pcm.slice(0, Math.min(n, p.kare * KARE));
      kes(p.kare); sonN = 0;
      const m = await cevir(parca);
      if (m) kesin.push(m);
      ara = ''; yaz();
    } else if (p.tur === 'ara' && Date.now() - sonGonderim >= ARA_ARALIK && n - sonN >= HIZ * 0.3 && konusmaKaresi() >= 4) {
      sonN = n;
      const m = await cevir(pcm.slice(0, n));
      if (!bitti && m) { ara = m; yaz(); }
    }
  }
  const dongu = setInterval(() => { if (!isP && !bitti) isP = adim().finally(() => { isP = null; }); }, 200);

  // --- Düğme: ses düzeyine tepki veren çubuklar (requestAnimationFrame; sekme gizliyse durur). Süre gösterilmez (kullanıcı kararı). ---
  dugme.innerHTML = `<span class="dalga">${'<i></i>'.repeat(SIRA.length)}</span>`;
  const cubuklar = [...dugme.querySelectorAll('.dalga i')];
  const frekans = new Uint8Array(analiz.frequencyBinCount), zaman = new Float32Array(analiz.fftSize);
  const duzey = new Array(SIRA.length).fill(0);
  let kare = 0;
  (function ciz() {
    if (bitti) return;
    analiz.getByteFrequencyData(frekans);
    analiz.getFloatTimeDomainData(zaman);
    const d = cubukDuzeyleri(frekans, ctx.sampleRate, SIRA.length, rms(zaman) < esikBul(tum));
    SIRA.forEach((bant, i) => {
      duzey[i] = Math.max(d[bant], duzey[i] * 0.85);
      cubuklar[i].style.transform = `scaleY(${(0.22 + 0.78 * duzey[i]).toFixed(3)})`;
    });
    kare = requestAnimationFrame(ciz);
  })();

  function sesiKapat() {
    bitti = true;
    clearInterval(dongu);
    cancelAnimationFrame(kare);
    isleyici.port.onmessage = null;
    try { kaynak.disconnect(); isleyici.disconnect(); } catch {}
    try { akim.getTracks().forEach(x => x.stop()); } catch {}
    ctx.close().catch(() => {});
  }
  function sok() {
    girdi.removeEventListener('input', elle);
    girdi.removeEventListener('scroll', kaydir);
    katman.remove();
    girdi.classList.remove('ses-yaziyor');
    girdi.parentElement?.classList.remove('ses-canli');
  }

  let bitis = null;
  return {
    // Kalan bölümü (konuşma varsa) son kez çevirip metni kesinleştirir; ikinci çağrı aynı sözü döner.
    bitir: () => (bitis ||= (async () => {
      sesiKapat();
      await isP;
      if (kareler.some(e => e > esikBul(tum))) {
        const m = await cevir(pcm.slice(0, n));
        if (m) kesin.push(m);
      }
      ara = ''; yaz(); sok();
      return canliMetin(kesin, '');
    })()),
    iptal: () => { sesiKapat(); ara = ''; if (!bitis) yaz(); sok(); },
    metin: () => canliMetin(kesin, ara),
  };
}
