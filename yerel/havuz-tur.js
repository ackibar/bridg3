'use strict';

const { listele, gonderimeAl, gonderimiBitir, gonderimiGeriAl, bayatGonderimleriAc, geciciRetMi } = require('./havuz');
const { planla, yuvaSec } = require('./dagitici');
const { yuvaHesabi, yuvaMakinesi } = require('../mcp/istemci');
const { makineTahmini } = require('../mcp/isci-sec');

async function tur({ ayar = {}, dizin, kararlar = [], calisanOturumlar = [], isciSinirlari = {}, gonder, durum, iptalEt }) {
  if (ayar.havuz_otomatik !== true) return [];
  bayatGonderimleriAc(dizin);
  const plan = planla(listele(dizin), kararlar, calisanOturumlar, isciSinirlari, ayar), sonuc = [];
  for (const p of plan) {
    if (!gonderimeAl(dizin, p.kayit.id)) continue;
    // Planlayıcı zaten yuvayı seçti: seçim bilgisini de imzaya kat ki alıcı aynı
    // güveni görsün; durum() yanıtındaki yerel kullanıcı sahipliği de imzalanır.
    const bilgi = await durum?.(p.isci);
    // Plandaki işçi bir hesap; hesabın başka makinede yuvası varsa (Win-GM, Win-OC) çevrimiçi olana gider.
    const hedef = yuvaSec(p.isci, p.kayit, bilgi?.cihazlar, Date.now(), ayar.havuz_kapali_isciler);
    if (!hedef) { gonderimiGeriAl(dizin, p.kayit.id); continue; }
    const c = bilgi?.cihazlar?.find(x => x.ad === hedef);
    const secim = { kime: hedef, hesap: yuvaHesabi(c || { ad: hedef }, bilgi?.kullanim || {}),
      makine: c ? yuvaMakinesi(c) : null, sabit: true, neden: null };
    let gorev;
    try {
      gorev = await gonder({ kime: hedef, baslik: p.kayit.baslik, metin: p.kayit.metin,
        proje: p.kayit.proje, gerekenler: p.kayit.gerekenler, model: p.model,
        secim, kullanici: bilgi?.yerel || undefined, kaynak: 'havuz' });
    } catch (e) {
      if (!geciciRetMi(e)) { gonderimiGeriAl(dizin, p.kayit.id); throw e; }
      const deneme = (Number(listele(dizin).find(x => x.id === p.kayit.id)?.deneme) || 0) + 1;
      gonderimiGeriAl(dizin, p.kayit.id, { deneme: Math.min(5, deneme), sonHata: String(e.message || e) });
      continue;
    }
    // makine: işin çalıştığı makine (Mac/Win); Mac kapalıyken devralacak yönetici hangi işin nerede sürdüğünü buradan bilir.
    const bitis = gonderimiBitir(dizin, p.kayit.id, { gorevId: gorev.id, isci: p.isci, ...(hedef !== p.isci ? { yuva: hedef } : {}),
      makine: secim.makine || makineTahmini(hedef) });
    if (!bitis.tamam) {
      // Gönderim sürerken kayıt iptal edildi: köprüdeki görevi de iptal et.
      try { await iptalEt?.(gorev.id, 'Havuz kaydı gönderim sırasında iptal edildi'); } catch {}
      continue;
    }
    sonuc.push({ ...p, gorevId: gorev.id });
  }
  return sonuc;
}

module.exports = { tur };
