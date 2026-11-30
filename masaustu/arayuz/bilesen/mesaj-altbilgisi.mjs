// Mesaj altbilgisinde kullanılan yerel saat ve tarih.
// Intl kurucusu uzun geçmişte her mesaj başına iki kez çalışmasın. Dil ve
// saat dilimi anahtardadır; sistem saat dilimi değişirse yeni biçimleyici alınır.
const bicimler = new Map();
let bolge;
function bicim(dil) {
  if (bolge === undefined) {
    bolge = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    queueMicrotask(() => { bolge = undefined; });
  }
  const anahtar = `${dil}|${bolge}`;
  if (!bicimler.has(anahtar)) {
    if (bicimler.size >= 8) bicimler.delete(bicimler.keys().next().value);
    bicimler.set(anahtar, {
      saat: new Intl.DateTimeFormat(dil, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: bolge }),
      tarih: new Intl.DateTimeFormat(dil, { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: bolge }),
    });
  }
  return bicimler.get(anahtar);
}
export function mesajZamani(timestamp, simdi = new Date(), dil = 'tr') {
  const tarih = timestamp ? new Date(timestamp) : new Date(simdi);
  const gecerli = Number.isNaN(tarih.getTime()) ? new Date(simdi) : tarih;
  const bugun = new Date(simdi);
  const format = bicim(dil);
  const saat = format.saat.format(gecerli);
  if (gecerli.getFullYear() === bugun.getFullYear() && gecerli.getMonth() === bugun.getMonth() && gecerli.getDate() === bugun.getDate()) return saat;
  const tarihMetni = format.tarih.format(gecerli);
  return `${tarihMetni} · ${saat}`;
}
