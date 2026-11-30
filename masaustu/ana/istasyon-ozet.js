// İstasyon özetinin telefona gidişi: telefonda anahtar tutulmaz. Ana süreç her istasyonun özetini kendi anahtarıyla okur
// (istasyon-ym.js, istasyon-tezgah.js telefonOzeti) ve köprünün makine anahtarıyla sunucuya yollar (POST /istasyon;
// sunucu/src/istasyon.js). Telefon son bilinen değeri ve saatini sunucudan alır; Mac kapalıyken o kalır.
// Yollanan: { ad, ozet | null, hata | null (anahtar | yetki | uc_yok | zaman | sunucu), zaman }.
// 5 dakikada bir yollanır. Köprü kurulmamışsa hiçbir şey yapılmaz.

const AZAMI_SURE = 15000;
const ARALIK_MS = 5 * 60 * 1000;
const OZET_ARALIK_MS = 15 * 60 * 1000;
const GERI_CEKILME_MS = [30 * 1000, 60 * 1000, 2 * 60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000];

// Hata nesnesinden telefona giden kısa kod (metin telefonda, telefonun dilinde).
function hataKodu(h) {
  if (h?.kod === 'anahtar') return 'anahtar';
  if (h?.durum === 401 || h?.durum === 403) return 'yetki';
  if (h?.durum === 404) return 'uc_yok';
  if (h?.name === 'TimeoutError') return 'zaman';
  return 'sunucu';
}

class IstasyonOzeti {
  // istasyonlar: { ad: modül }; ayarOku(): köprü ayarı { sunucu, anahtar, cihaz }; erisimBasliklari(ayar): kapı başlıkları;
  // aktif(ad): kapalı modülün istasyonu okunmaz ve yollanmaz (hepsi kapalıysa istek de yok); gunluk(...): hata kaydı. fetchFn, zamanla: testte sahte.
  constructor({ istasyonlar, aktif = () => true, ayarOku, erisimBasliklari = () => ({}), gunluk = () => {}, fetchFn = fetch,
    zamanla = setTimeout, zamanlayiciIptal = clearTimeout, aralik = setInterval, simdi = () => Date.now() }) {
    Object.assign(this, { istasyonlar, aktif, ayarOku, erisimBasliklari, gunluk, fetchFn, zamanla, zamanlayiciIptal, aralik, simdi });
    this.calisiyor = null;
    this.bekleyen = null;
    this.periyodik = false;
    this.hataSayisi = 0;
    this.sonHataMetni = null;
    this.tekrarSayisi = 0;
    this.sonRaporZamani = 0;
    this.ipucuVerildi = false;
    this.sonrakiDenemeZamani = 0;
  }

  // Bir istasyonun telefona gidecek satırı. Özet okunamazsa hata kodu; sunucu son bilinen özeti korur.
  async satir(ad, m) {
    const s = { ad, zaman: this.simdi() };
    try { return { ...s, ozet: await m.telefonOzeti({ fetchFn: this.fetchFn }), hata: null }; }
    catch (h) { return { ...s, ozet: null, hata: hataKodu(h) }; }
  }

  geriCekilmeSuresi() {
    const i = Math.min(this.hataSayisi, GERI_CEKILME_MS.length - 1);
    return GERI_CEKILME_MS[i];
  }

  basariSifirla() {
    this.hataSayisi = 0;
    this.sonHataMetni = null;
    this.tekrarSayisi = 0;
    this.sonRaporZamani = 0;
    this.ipucuVerildi = false;
    this.sonrakiDenemeZamani = 0;
  }

  hataKaydet(e) {
    const metin = e?.message || String(e);
    const simdi = this.simdi();

    // 500 ve "no such table" ise ayrıca bir kez göç ipucu yaz
    const tamMetin = `${metin} ${e?.govde || ''}`;
    const durum500 = e?.durum === 500 || /500/.test(tamMetin);
    const tabloYok = /no such table/i.test(tamMetin);
    if (durum500 && tabloYok && !this.ipucuVerildi) {
      this.ipucuVerildi = true;
      this.gunluk('istasyon-ozet-ipucu', 'sunucu gocu eksik olabilir (goc-033)');
    }

    if (metin === this.sonHataMetni) {
      this.tekrarSayisi++;
      if (simdi - this.sonRaporZamani >= OZET_ARALIK_MS) {
        this.gunluk('istasyon-ozet-hata', `${this.tekrarSayisi} kez daha`);
        this.tekrarSayisi = 0;
        this.sonRaporZamani = simdi;
      }
    } else {
      this.sonHataMetni = metin;
      this.tekrarSayisi = 0;
      this.sonRaporZamani = simdi;
      this.gunluk('istasyon-ozet-hata', metin);
    }

    const bekleme = this.geriCekilmeSuresi();
    this.hataSayisi++;
    this.sonrakiDenemeZamani = simdi + bekleme;
    return bekleme;
  }

  sonrakiPlanla(ms) {
    if (this.bekleyen) {
      this.zamanlayiciIptal(this.bekleyen);
      this.bekleyen = null;
    }
    this.bekleyen = this.zamanla(() => {
      this.bekleyen = null;
      return this.tur();
    }, ms);
  }

  // Bir tur: bütün istasyonlar okunur ve tek istekle yollanır. Aynı anda tek tur.
  async tur() {
    if (this.calisiyor) return this.calisiyor;
    this.calisiyor = (async () => {
      let a;
      try { a = this.ayarOku() || {}; } catch { a = {}; }
      if (!a.sunucu || !a.anahtar || !a.cihaz) return false;
      const acik = Object.entries(this.istasyonlar).filter(([ad]) => this.aktif(ad));
      if (!acik.length && Object.keys(this.istasyonlar).length) return false;
      const istasyonlar = await Promise.all(acik.map(([ad, m]) => this.satir(ad, m)));
      const y = await this.fetchFn(`${String(a.sunucu).replace(/\/+$/, '')}/istasyon?cihaz=${encodeURIComponent(a.cihaz)}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${a.anahtar}`, 'content-type': 'application/json', ...this.erisimBasliklari(a) },
        body: JSON.stringify({ cihaz: a.cihaz, istasyonlar }),
        signal: AbortSignal.timeout(AZAMI_SURE),
      });
      if (!y.ok) {
        let govde = '';
        try { govde = typeof y.text === 'function' ? await y.text() : ''; } catch {}
        const h = new Error(`HTTP ${y.status}${govde ? `: ${govde}` : ''}`);
        h.durum = y.status;
        h.govde = govde;
        throw h;
      }
      this.basariSifirla();
      if (this.periyodik) this.sonrakiPlanla(ARALIK_MS);
      return true;
    })().catch(e => {
      const bekleme = this.hataKaydet(e);
      if (this.periyodik) this.sonrakiPlanla(bekleme);
      return false;
    }).finally(() => { this.calisiyor = null; });
    return this.calisiyor;
  }

  // Kısa süre sonra bir tur (art arda gelen değişiklikler birleşir; hata geri çekilmesindeyse erken çalıştırmaz).
  yakinda(ms = 2000) {
    const simdi = this.simdi();
    const hedef = this.hataSayisi > 0 ? Math.max(ms, Math.max(0, this.sonrakiDenemeZamani - simdi)) : ms;
    if (this.bekleyen) return;
    this.bekleyen = this.zamanla(() => {
      this.bekleyen = null;
      return this.tur();
    }, hedef);
  }

  baslat(ilk = 15000) {
    this.periyodik = true;
    this.yakinda(ilk);
    return this;
  }

  durdur() {
    this.periyodik = false;
    if (this.bekleyen) {
      this.zamanlayiciIptal(this.bekleyen);
      this.bekleyen = null;
    }
  }
}

module.exports = { IstasyonOzeti, hataKodu, ARALIK_MS, GERI_CEKILME_MS, OZET_ARALIK_MS };
