// Finans özeti (saf hesap): dönem gider toplamı, indirilecek KDV, kategoriye göre toplam, gelir tarafı ve "gelmedi" eksikleri.
// Döviz tutarlar para birimine göre ayrı toplanır; kur çevirisi yok. Makbuz (resmî faturası olmayan) KDV'ye sayılmaz ama gider toplamındadır.

const AYLAR = ['ocak', '\u015fubat', 'mart', 'nisan', 'may\u0131s', 'haziran', 'temmuz', 'a\u011fustos', 'eyl\u00fcl', 'ekim', 'kas\u0131m', 'aral\u0131k'];
const yuvarla = n => Math.round(n * 100) / 100;
const ekle = (o, pb, alan, n) => { o[pb] ??= { tutar: 0, kdv: 0, adet: 0 }; o[pb][alan] += n; };

// Klasör adındaki ay adları ("Ekim-Kasım Fatura" → [10, 11]); yoksa kayıtların aylarından.
function donemAylari(donemAdi, kayitlar) {
  const ad = String(donemAdi || '').toLocaleLowerCase('tr');
  const adlardan = AYLAR.map((a, i) => ({ i: i + 1, k: ad.indexOf(a) })).filter(x => x.k >= 0).sort((a, b) => a.k - b.k).map(x => x.i);
  const aylar = adlardan.length ? adlardan : [...new Set(kayitlar.map(f => f.tarih && +f.tarih.slice(5, 7)).filter(Boolean))].sort((a, b) => a - b);
  const yillar = {};
  for (const f of kayitlar) if (f.tarih) yillar[f.tarih.slice(0, 4)] = (yillar[f.tarih.slice(0, 4)] || 0) + 1;
  const yil = +(Object.entries(yillar).sort((a, b) => b[1] - a[1])[0]?.[0]) || null;
  return { aylar, yil };
}

// Toplamlar para birimine göre. gider: tur gider + makbuz; gelir: tur gelir. kdv yalnız tur 'gider' (indirilecek KDV).
function toplamlar(kayitlar) {
  const gider = {}, gelir = {}, kategori = {};
  for (const f of kayitlar) {
    if (typeof f.tutar !== 'number') continue;
    const pb = f.para_birimi || 'TRY';
    if (f.tur === 'gelir') { ekle(gelir, pb, 'tutar', f.tutar); ekle(gelir, pb, 'adet', 1); continue; }
    ekle(gider, pb, 'tutar', f.tutar); ekle(gider, pb, 'adet', 1);
    if (f.tur === 'gider' && typeof f.kdv === 'number') ekle(gider, pb, 'kdv', f.kdv);
    const k = f.kategori || '';
    kategori[k] ??= {};
    ekle(kategori[k], pb, 'tutar', f.tutar); ekle(kategori[k], pb, 'adet', 1);
  }
  const yv = o => { for (const v of Object.values(o)) for (const a of ['tutar', 'kdv']) v[a] = yuvarla(v[a]); return o; };
  yv(gider); yv(gelir); Object.values(kategori).forEach(yv);
  return { gider, gelir, kategori };
}

// Her ay beklenen kaynaklar: kapanmış (ay sonu + 5 gün geçmiş) ayda kaynaktan kayıt yoksa "gelmedi".
// beklenen: [{ ad, eslesme }]; bugun: Date. Döner: [{ kaynak, ay: 'YYYY-AA' }].
function eksikler(kayitlar, beklenen, donemAdi, bugun = new Date()) {
  const { aylar, yil } = donemAylari(donemAdi, kayitlar);
  if (!yil || !beklenen?.length) return [];
  const sonuc = [];
  for (const ay of aylar) {
    const yilAy = ay < aylar[0] && aylar[0] > 6 ? yil + 1 : yil; // Aralık-Ocak gibi yıl aşan dönem
    const vade = new Date(yilAy, ay, 5); // sonraki ayın 5'i
    if (bugun < vade) continue;
    const anahtar = `${yilAy}-${String(ay).padStart(2, '0')}`;
    for (const b of beklenen) {
      const e = String(b.eslesme || b.ad).toLocaleLowerCase('tr');
      const var_ = kayitlar.some(f => f.tarih?.startsWith(anahtar) && `${f.kaynak} ${f.dosya}`.toLocaleLowerCase('tr').includes(e));
      if (!var_) sonuc.push({ kaynak: b.ad, ay: anahtar });
    }
  }
  return sonuc;
}

// Gelir tarafı: Tezgâh özeti (yalnız sayılar) ve kayıtlı gelir faturaları. faturasiz: Tezgâh bildirmiyorsa null.
function gelirTarafi(tezgah, gelirKayitlari) {
  const b = tezgah?.buAy;
  return {
    tezgah: b ? { ay: tezgah.ay || null, satis: b.satis, yatan: b.yatan, kdvHaric: b.kdvHaric, faturasiz: Number.isFinite(b.faturasiz) ? b.faturasiz : null } : null,
    kesilen: gelirKayitlari.length,
  };
}

module.exports = { donemAylari, toplamlar, eksikler, gelirTarafi, AYLAR };
