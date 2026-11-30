// Canlı sesle yazmanın saf parçaları (testli): örnekleme, WAV, ses enerjisi, bölümleme kararı ve metnin kutuya yerleşmesi.
// Akış (ses-canli-kayit.js): mikrofon → 16 kHz PCM → 100 ms'lik enerji kareleri → plan() → whisper (ana/ses-canli.js).
// Konuşma duraklayınca bölüm kesinleşir; o ana dek her ~1 sn'de bölümün tamamı ara sonuç olarak yeniden çevrilir.

export const HIZ = 16000;
export const KARE = 1600; // 100 ms

// Aygıt hızından (48 kHz vb.) 16 kHz'e: her çıkış örneği kendi aralığındaki girişlerin ortalaması (kutu süzgeci).
export function ornekleyici(girisHizi) {
  const r = girisHizi / HIZ;
  let kalan = new Float32Array(0);
  return parca => {
    const g = new Float32Array(kalan.length + parca.length);
    g.set(kalan); g.set(parca, kalan.length);
    const n = Math.floor(g.length / r), c = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const a = Math.floor(j * r), b = Math.max(a + 1, Math.floor((j + 1) * r));
      let t = 0;
      for (let i = a; i < b; i++) t += g[i];
      c[j] = t / (b - a);
    }
    kalan = g.slice(Math.floor(n * r));
    return c;
  };
}

// Float32 PCM (-1..1) → 16 bit mono WAV baytları.
export function wavYap(pcm, hiz = HIZ) {
  const b = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(b);
  const yaz = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  yaz(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); yaz(8, 'WAVE');
  yaz(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, hiz, true); v.setUint32(28, hiz * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  yaz(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) { const s = Math.max(-1, Math.min(1, pcm[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
  return new Uint8Array(b);
}

export function rms(pcm, bas = 0, son = pcm.length) {
  let t = 0;
  for (let i = bas; i < son; i++) t += pcm[i] * pcm[i];
  return son > bas ? Math.sqrt(t / (son - bas)) : 0;
}

// Konuşma eşiği: ortam gürültüsünün (karelerin alt %20'si) ~3 katı, en az 0,01. Sessiz odada ve fanlı makinede uyum sağlar.
export function esikBul(kareler) {
  if (!kareler.length) return 0.01;
  const s = [...kareler].sort((a, b) => a - b);
  return Math.max(0.01, s[Math.floor(s.length * 0.2)] * 3);
}

// Bölüm kararı (kareler: bölümün 100 ms'lik enerjileri). Döner:
//  { tur: 'bekle' }                 — konuşma yok, çevirecek bir şey yok
//  { tur: 'at', kare }              — baştaki uzun sessizliği at (whisper'a sessizlik gitmez: uydurma/döngü yapmasın)
//  { tur: 'kesin', kare }           — ilk `kare` kare kesinleşsin (duraklama ya da 20 sn sınırı)
//  { tur: 'ara' }                   — bölüm sürüyor, ara sonuç alınabilir
export function plan(kareler, esik, { enAz = 25, sessiz = 5, enCok = 200 } = {}) {
  const ilk = kareler.findIndex(e => e > esik);
  if (ilk < 0) return kareler.length > 10 ? { tur: 'at', kare: kareler.length - 3 } : { tur: 'bekle' };
  if (ilk > 10) return { tur: 'at', kare: ilk - 3 };
  // Konuşmadan sonraki en son duraklamayı ara (sondaki ya da araya düşmüş: istek uçuştayken geçen duraklama da
  // kaçmasın). Uzun bölümde 0,5 sn duraklama yeter; kısa söz ("evet") 1 sn susunca kesinleşir.
  for (let b = kareler.length; b > ilk;) {
    if (kareler[b - 1] > esik) { b--; continue; }
    let a = b;
    while (a > ilk && kareler[a - 1] <= esik) a--;
    const uzunluk = b - a;
    if (uzunluk >= sessiz && (b >= enAz || uzunluk >= 2 * sessiz)) return { tur: 'kesin', kare: a + 3 };
    b = a;
  }
  if (kareler.length >= enCok) {
    // Duraklama gelmedi: son 3 sn'nin en sessiz karesinden kes.
    let en = kareler.length - 30;
    for (let i = en; i < kareler.length; i++) if (kareler[i] < kareler[en]) en = i;
    return { tur: 'kesin', kare: en + 1 };
  }
  return { tur: 'ara' };
}

// Kesinleşen parçalar + ara metin → kutuya yazılacak canlı metin.
export const canliMetin = (kesin, ara) => [...kesin, ara].map(s => String(s || '').trim()).filter(Boolean).join(' ');

// Canlı metni kutuda yerinde günceller; kullanıcının yazdığı metne dokunmaz. d: { bas, onceki } (önceki yerleşim).
// Kullanıcı canlı metnin içini değiştirdiyse ya da silindiyse kopuk: true döner, sonraki metin kutunun sonuna eklenir.
// Döner: { deger, bas, onceki, imlec, araBas, kopuk }; araBas: soluk gösterilecek ara metnin başı (yoksa imlec).
export function canliYaz(deger, d, metin, araUzunluk = 0) {
  let { bas, onceki } = d, kopuk = false;
  if (deger.slice(bas, bas + onceki.length) !== onceki) {
    const i = onceki ? deger.indexOf(onceki) : -1;
    if (i >= 0) bas = i;
    else { kopuk = !!onceki; bas = kopuk ? deger.length : Math.min(bas, deger.length); onceki = kopuk ? '' : onceki; }
  }
  const once = deger.slice(0, bas), sonra = deger.slice(bas + onceki.length);
  const m = String(metin || '').trim();
  const sol = m && once && !/\s$/.test(once) ? ' ' : '';
  const sag = m && sonra && !/^\s/.test(sonra) ? ' ' : '';
  const yeni = sol + m + sag;
  const imlec = bas + sol.length + m.length;
  return { deger: once + yeni + sonra, bas, onceki: yeni, imlec, araBas: imlec - Math.min(araUzunluk, m.length), kopuk };
}

// Mikrofon düğmesindeki çubuklar: frekans kutularından (konuşma bandı ~150 Hz–4 kHz) adet kadar düzey, 0..1.
// Sessizlikte (seviye eşiğin altında) hepsi 0: çubuklar durgun kalır.
export function cubukDuzeyleri(frekans, hiz, adet = 5, sessizMi = false) {
  if (sessizMi) return new Array(adet).fill(0);
  const kutu = hiz / 2 / frekans.length, a = Math.max(1, Math.floor(150 / kutu)), b = Math.min(frekans.length, Math.ceil(4000 / kutu));
  const adim = (b - a) / adet, c = [];
  for (let k = 0; k < adet; k++) {
    let en = 0;
    for (let i = Math.floor(a + k * adim); i < Math.floor(a + (k + 1) * adim); i++) en = Math.max(en, frekans[i]);
    c.push(Math.min(1, Math.max(0, (en - 90) / 140))); // getByteFrequencyData: 0..255; ~90 altı oda gürültüsü
  }
  return c;
}
