// Olay geldikçe çalışır; boşta zamanlayıcı veya kare döngüsü yoktur.
export function topluCizim(ciz, zamanla = queueMicrotask) {
  const bekleyen = new Set();
  return oge => {
    if (!oge) return;
    if (!bekleyen.size) zamanla(() => {
      const ogeler = [...bekleyen];
      bekleyen.clear();
      for (const o of ogeler) ciz(o);
    });
    bekleyen.add(oge);
  };
}

// Aynı karedeki input olayları bir ölçüm yapar. Önizleme yalnız yazmaya ara
// verilince alınır; gönderme işlemi kendi güncel girdisini kullanmaya devam eder.
export function girdiZamanlayici({ boyutla, onizle, kare = requestAnimationFrame,
  zamanla = setTimeout, iptal = clearTimeout }) {
  let kareBekliyor = false, zaman = null;
  const onizlemeyiIptalEt = () => { if (zaman !== null) iptal(zaman); zaman = null; };
  return {
    onizlemeyiIptalEt,
    degisti(uzak) {
      if (!kareBekliyor) {
        kareBekliyor = true;
        kare(() => { kareBekliyor = false; boyutla(); });
      }
      onizlemeyiIptalEt();
      if (uzak) zaman = zamanla(() => { zaman = null; onizle(); }, 180);
    },
  };
}

// DOM ataması aynı değerle bile alt düğümleri/animasyonları yeniden kurabilir.
export function degisinceYaz(el, alan, deger) {
  if (el[alan] !== deger) el[alan] = deger;
}

// Metin kutusu büyürken taşma yoksa style.height = 'auto' yazmadan (zorunlu reflow
// olmadan) çıkar; yalnız küçülme veya taşma anında yüksekliği günceller.
export function kutuBoyutlayici(el, azami = 220) {
  let sonUzunluk = 0;
  return {
    sifirla() {
      if (el.style.height && el.style.height !== 'auto') el.style.height = 'auto';
      sonUzunluk = 0;
    },
    guncelle() {
      const uzunluk = el.value.length;
      if (!uzunluk) {
        if (el.style.height && el.style.height !== 'auto') el.style.height = 'auto';
        sonUzunluk = 0;
        return false;
      }
      if (uzunluk > sonUzunluk && el.style.height && el.style.height !== 'auto') {
        const yeni = Math.min(azami, el.scrollHeight);
        sonUzunluk = uzunluk;
        if (yeni > el.clientHeight) { el.style.height = `${yeni}px`; return true; }
        return false;
      }
      el.style.height = 'auto';
      el.style.height = `${Math.min(azami, el.scrollHeight)}px`;
      sonUzunluk = uzunluk;
      return true;
    },
  };
}
