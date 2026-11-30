// Canlı haberlerin arayüzdeki dağıtımı. Ana süreç (ana/canli.js) sunucunun WebSocket yayınını tek kanaldan verir:
// haber { tur: 'degisti', kaynak?, id?, ... } ya da bağlantı durumu { tur: 'baglanti', acik, terminal }.
// Haber hangi ekranları ilgilendiriyorsa (ekranlarIcin) onların canli(o) işlevi çağrılır; kısa sürede gelenler ekran
// başına tek çağrıda birleşir. İş bekleyenler (uzak terminal) telefonla ortak dağıtımı (/ortak/canli.js) dinler.
// Pencere gizliyken (tepside) gelen haberler bekletilir, pencere görününce bir kez uygulanır.

import { olayYay, canliDurum } from '/ortak/canli.js';

export const EKRANLAR = ['sohbet', 'kutuphane', 'ayarlar', 'terminal', 'isciler'];

// kaynak (sunucu/src/yayin.js olayKaynagi) → yenilenecek ekranlar. sohbet: görevler (Görevler grubu), işçi bilgisi
// (hesaplar, makineler, seçimin gerekçesi); ayarlar: hesap ve makine adları; kütüphane: ağaç.
// diger: makine nabzı (/nabiz) ve kullanım ölçümü (/eklenti): çevrimiçi durumu ve kota değişir.
// isciler: görev (oturum listesi) ve diger (çevrimiçi durumu, kota) haberlerinde yenilenir.
const HARITA = {
  gorev: ['sohbet', 'isciler'],
  ayar: ['sohbet', 'ayarlar'],
  diger: ['sohbet', 'ayarlar', 'isciler'],
  kutuphane: ['kutuphane'],
  terminal: ['terminal'],
};

// Haber hangi ekranları yenilesin. Kaynaksız haber (eski sunucu ya da yeniden bağlanınca kaçırılanlar) hepsini.
export function ekranlarIcin(o) {
  if (!o || typeof o !== 'object' || o.tur !== 'degisti') return [];
  if (!o.kaynak) return [...EKRANLAR];
  return HARITA[o.kaynak] || [];
}

let durum = { acik: false, terminal: false };
export const canliBagli = () => durum.acik;
// Uzak terminal çıktısının hedefli haberi de geliyor mu (bağlantı masaüstünün terminal kaydıyla açıldıysa).
export const terminalCanli = () => durum.acik && durum.terminal;

// ekranlar(): { ad: { kok, canli?(o), canliDurum?(acik) } } (uygulama.js u.ekranlar). kopru: window.kopru.
// belge: document (testte sahte). gecikme: birleştirme süresi.
export function canliKur({ kopru, ekranlar, belge = globalThis.document, gecikme = 150, zamanla = setTimeout }) {
  const bekleyen = new Map(); // ekran → haber (aynı ekrana başka kayıttan haber de geldiyse kimliksiz: hepsi)
  let zaman = null;

  function uygula() {
    zaman = null;
    const l = [...bekleyen];
    bekleyen.clear();
    for (const [ad, o] of l) { try { ekranlar()[ad]?.canli?.(o); } catch {} }
  }
  const planla = () => { if (bekleyen.size && !zaman && !belge?.hidden) zaman = zamanla(uygula, gecikme); };
  function haber(o) {
    olayYay(o);
    for (const ad of ekranlarIcin(o)) {
      const a = bekleyen.get(ad);
      bekleyen.set(ad, !a || a.id === o.id ? o : { ...o, id: undefined });
    }
    planla();
  }
  // ilk: açılışta sorulan durum (ekranlar zaten yeni veriyle açılıyor; tazeleme gerekmez).
  function baglanti(d, ilk = false) {
    const once = durum.acik;
    durum = { acik: !!d.acik, terminal: !!d.terminal };
    canliDurum(durum.acik);
    for (const e of Object.values(ekranlar())) { try { e.canliDurum?.(durum.acik); } catch {} }
    // Yeniden bağlanınca kopukken kaçırılanlar için her şey bir kez tazelenir.
    if (durum.acik && !once && !ilk) haber({ tur: 'degisti' });
  }

  belge?.addEventListener?.('visibilitychange', planla);
  const birak = kopru.onCanli?.(o => (o?.tur === 'baglanti' ? baglanti(o) : haber(o)));
  kopru.canliDurum?.().then(d => { if (d) baglanti(d, true); }).catch(() => {});
  return { haber, baglanti, birak };
}
