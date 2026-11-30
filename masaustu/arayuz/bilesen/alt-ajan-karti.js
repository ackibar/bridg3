// Sohbette alt ajan (Agent / Task aracı) kartı: VS Code Claude eklentisindeki gibi katlanabilir ayrıntı kartı.
// Durum (saf, testli) ile görünüm (HTML dizesi) ayrıdır; sohbet.js kartı olaylarla günceller. Olaylar ana/alt-ajan.js'ten gelir
// ve ana karta `ust` (Agent aracının tool_use kimliği) ile bağlanır. Metinler t ile sözlükten (masaustu.altajan.*).

export const ISTEM_KISA = 600;
const BITIS = new Set(['bitti', 'hata', 'durdu']);
const kac = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Agent aracının arac olayından yeni kart durumu. durum: calisiyor | arka | bitti | hata | durdu.
export function yeniKart(e, simdi = Date.now()) {
  const a = e.alt || {};
  return { id: e.id, tip: a.tip || 'general-purpose', aciklama: a.aciklama || '', model: a.model || null, istem: a.istem || '', arka: !!a.arka,
    durum: 'calisiyor', baslangic: simdi, bitis: null, sure: null, aracSayisi: null, ogeler: [], sonuc: '', acik: false, istemTam: false };
}

export const kartBitti = k => BITIS.has(k.durum);

function bitir(k, durum, simdi) { k.durum = durum; k.bitis = simdi; }

// Karta bağlı bir olayı uygular; ilgisiz olay false döner. Durum tek yönlüdür: biten kart "arka planda"ya dönmez.
export function kartUygula(k, e, simdi = Date.now()) {
  switch (e.tur) {
    case 'alt-metin': k.ogeler.push({ tur: 'metin', metin: e.metin }); return true;
    case 'alt-arac': k.ogeler.push({ tur: 'arac', id: e.id, ad: e.ad, ozet: e.ozet, durum: 'bekliyor', cikti: '' }); return true;
    case 'alt-arac-sonuc': {
      const o = k.ogeler.find(x => x.tur === 'arac' && x.id === e.id);
      if (o) { o.durum = e.hata ? 'hata' : 'bitti'; o.cikti = e.metin || ''; }
      return !!o;
    }
    case 'arac-sonuc': {
      if (kartBitti(k)) return false;
      const a = e.alt || {};
      if (a.model && !k.model) k.model = a.model;
      if (Number.isFinite(a.sure)) k.sure = a.sure;
      if (Number.isFinite(a.arac)) k.aracSayisi = a.arac;
      if (k.arka || a.durum === 'arka') { k.arka = true; k.durum = e.hata ? 'hata' : 'arka'; if (e.hata) bitir(k, 'hata', simdi); return true; }
      if (e.metin) k.sonuc = e.metin;
      bitir(k, e.hata || a.durum === 'hata' ? 'hata' : 'bitti', simdi);
      return true;
    }
    case 'alt-bitti':
      if (Number.isFinite(e.sure)) k.sure = e.sure;
      if (Number.isFinite(e.arac)) k.aracSayisi = e.arac;
      if (e.metin) k.sonuc = e.metin;
      else if (e.ozet && !k.sonuc) k.sonuc = e.ozet;
      bitir(k, e.durum === 'durdu' ? 'durdu' : e.durum === 'hata' ? 'hata' : 'bitti', simdi);
      return true;
  }
  return false;
}

// Tur biterken hâlâ "çalışıyor" görünen (arka plan olmayan) kart biter: arac satırlarıyla aynı davranış.
export function turBitti(k, simdi = Date.now()) {
  if (k.durum === 'calisiyor') { bitir(k, 'bitti', simdi); for (const o of k.ogeler) if (o.durum === 'bekliyor') o.durum = 'bitti'; }
}

export const katla = k => { k.acik = !k.acik; return k.acik; };
export const istemTamDegistir = k => { k.istemTam = !k.istemTam; return k.istemTam; };
export const aracSayisi = k => (k.ogeler.filter(o => o.tur === 'arac').length || k.aracSayisi || 0);
export const kisaIstem = (k, sinir = ISTEM_KISA) => (k.istemTam || k.istem.length <= sinir ? { metin: k.istem, kisaltildi: false } : { metin: `${k.istem.slice(0, sinir).trimEnd()}…`, kisaltildi: true });

export function sureMetni(k, t, simdi = Date.now()) {
  const ms = k.sure ?? ((k.bitis ?? simdi) - k.baslangic);
  const sn = Math.max(0, Math.round(ms / 1000));
  return sn < 60 ? t('masaustu.altajan.sn', { n: sn }) : t('masaustu.altajan.dk_sn', { n: Math.floor(sn / 60), s: sn % 60 });
}

const modelYazi = m => String(m || '').replace(/^claude-/, '');

export function kartHtml(k, t, simdi = Date.now()) {
  const n = aracSayisi(k);
  const bas = `<button type="button" class="alt-bas" data-alt-katla aria-expanded="${k.acik}"><span class="ok"></span>
    <span class="alt-tip">${kac(k.tip)}</span>${k.aciklama ? `<span class="alt-acik">${kac(k.aciklama)}</span>` : ''}
    ${k.model ? `<span class="alt-rozet">${kac(modelYazi(k.model))}</span>` : ''}
    <span class="alt-rozet durum ${k.durum}">${kac(t(`masaustu.altajan.durum_${k.durum}`))}</span>
    <span class="alt-bilgi"><span class="alt-sure">${kac(sureMetni(k, t, simdi))}</span> · ${kac(t('masaustu.altajan.arac_sayisi', { n }))}</span></button>`;
  let govde = '';
  if (k.acik) {
    const ist = kisaIstem(k);
    govde = `<div class="alt-govde">
      ${k.istem ? `<div class="alt-bolum"><div class="alt-etiket">${kac(t('masaustu.altajan.istem'))}</div><pre class="alt-metin">${kac(ist.metin)}</pre>${ist.kisaltildi || k.istemTam ? `<button type="button" class="alt-link" data-alt-istem>${kac(t(k.istemTam ? 'masaustu.altajan.kisalt' : 'masaustu.altajan.tamamini_goster'))}</button>` : ''}</div>` : ''}
      <div class="alt-bolum"><div class="alt-etiket">${kac(t('masaustu.altajan.adimlar'))}</div>${k.ogeler.length ? k.ogeler.map(o => (o.tur === 'metin'
        ? `<div class="alt-ara">${kac(o.metin)}</div>`
        : `<div class="alt-adim ${o.durum}"><i></i><span class="ad">${kac(o.ozet)}</span>${o.cikti ? `<span class="alt-cikti">${kac(o.cikti)}</span>` : ''}</div>`)).join('')
        : `<div class="alt-bos">${kac(t(k.durum === 'arka' ? 'masaustu.altajan.arka_bilgi' : 'masaustu.altajan.adim_yok'))}</div>`}</div>
      ${k.sonuc ? `<div class="alt-bolum"><div class="alt-etiket">${kac(t('masaustu.altajan.sonuc'))}</div><pre class="alt-metin">${kac(k.sonuc)}</pre></div>` : ''}
    </div>`;
  }
  return `<div class="alt-kart ${k.durum}${k.acik ? ' acik' : ''}" data-alt-id="${kac(k.id)}">${bas}${govde}</div>`;
}

// Bir sohbet görünümünün alt ajan kartları. ekle(html): akışa öğe ekleyip döndürür (sohbet.js ekle). Kart açık/kapalı durumu
// kartın kendi durumunda tutulur: yeniden çizimde (canlı güncelleme) açık kart açık kalır. aralik: süren kartların süresini
// saniyede bir tazeleyen zamanlayıcı (testte null).
export function altKartYoneticisi({ ekle, t, simdi = Date.now, aralik = typeof setInterval === 'function' ? setInterval : null }) {
  const kartlar = new Map();
  let zaman = null;
  const ciz = g => { g.el.innerHTML = kartHtml(g.k, t, simdi()); };
  const suren = () => [...kartlar.values()].filter(g => !kartBitti(g.k));
  function tik() {
    const liste = suren();
    if (!liste.length && zaman) { clearInterval(zaman); zaman = null; return; }
    if (globalThis.document?.hidden) return;
    for (const g of liste) {
      if (g.el.isConnected === false || g.el.closest?.('[hidden]')) continue;
      const n = g.el.querySelector?.('.alt-sure');
      if (n) { const yazi = sureMetni(g.k, t, simdi()); if (n.textContent !== yazi) n.textContent = yazi; }
    }
  }
  const baslat = () => { if (!zaman && aralik) zaman = aralik(tik, 1000); };
  return {
    var: id => kartlar.has(id),
    ac(e) {
      const g = { k: yeniKart(e, simdi()), el: ekle('<div class="alt-sarma"></div>') };
      kartlar.set(e.id, g);
      ciz(g);
      baslat();
    },
    // Karta bağlı olay (alt-*: ust, arac-sonuc/alt-bitti: id). Döner: bir karta ait miydi.
    olay(e) {
      const g = kartlar.get(e.tur === 'alt-bitti' || e.tur === 'arac-sonuc' ? e.id : e.ust);
      if (!g) return false;
      if (kartUygula(g.k, e, simdi())) ciz(g);
      return true;
    },
    // Tıklama: başlık katlar, "tamamını göster" istemi açar/kapatır. Döner: işlendi mi.
    tikla(hedef) {
      const kart = hedef?.closest?.('.alt-kart');
      const g = kart && kartlar.get(kart.dataset.altId);
      if (!g) return false;
      if (hedef.closest('[data-alt-istem]')) istemTamDegistir(g.k);
      else if (hedef.closest('[data-alt-katla]')) katla(g.k);
      else return false;
      ciz(g);
      return true;
    },
    turBitti() { for (const g of kartlar.values()) { const once = g.k.durum; turBitti(g.k, simdi()); if (g.k.durum !== once) ciz(g); } },
    tik,
  };
}
