// Köprü service worker: uygulama kabuğunu önbellekler, push bildirimlerini gösterir,
// bildirimdeki İzin ver / Reddet düğmelerini uygulamayı açmadan sunucuya iletir.

const ONBELLEK = 'kopru-v70';
const KABUK = ['/', '/stil.css', '/uygulama.js', '/ekranlar.js', '/depo.js', '/ekleme.js', '/ayarlar.js', '/eklentiler.js', '/ekran.js', '/erisim.js', '/kilit.js', '/gorev.js', '/kutuphane.js', '/kapak.js', '/kapak-cizim.js', '/katla.js', '/bolumler.js', '/rutinler.js', '/rutin-alan.js', '/terminal.js', '/simge.js', '/hesap.js', '/kota.js', '/cihaz-suzgec.js', '/kota-renk.js', '/baglam-mantik.js', '/baglam-cip.js', '/soru-olay.js', '/dosyalar.js', '/dosya-is.js', '/paylas.js', '/paylas-mantik.js', '/saat-onay.js', '/saat-onay-mantik.js', '/dosyalar.css', '/canli.js',
  '/dil-secim.js', '/dil/dil.js', '/dil/tr.js', '/dil/en.js',
  '/yazi/dm-sans-latin.woff2', '/yazi/dm-sans-latin-ext.woff2', '/yazi/jetbrains-mono-latin.woff2', '/yazi/jetbrains-mono-latin-ext.woff2', '/yazi/geologica-latin.woff2', '/yazi/geologica-latin-ext.woff2',
  '/simge.svg', '/simge-192.png', '/manifest.webmanifest'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(ONBELLEK).then(c => c.addAll(KABUK)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(k => Promise.all(k.filter(a => a !== ONBELLEK).map(a => caches.delete(a))))
    .then(() => self.clients.claim()));
});

// Kabuk dosyaları ağdan, ağ yoksa (ya da 4 sn'de yanıt gelmezse: Tailscale kapalı) önbellekten;
// API çağrılarına dokunulmaz.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/t/')) return;
  e.respondWith(fetch(e.request, { signal: AbortSignal.timeout(4000) }).then(y => {
    if (y.ok) { const kopya = y.clone(); caches.open(ONBELLEK).then(c => c.put(e.request, kopya)); }
    return y;
  }).catch(() => caches.match(e.request).then(y => y || caches.match('/'))));
});

function idbOku(anahtar) {
  return new Promise(coz => {
    const r = indexedDB.open('kopru', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('ayar');
    r.onerror = () => coz(null);
    r.onsuccess = () => {
      const g = r.result.transaction('ayar').objectStore('ayar').get(anahtar);
      g.onsuccess = () => coz(g.result || null);
      g.onerror = () => coz(null);
    };
  });
}
const tokenOku = () => idbOku('token');
// Metinler telefonun dilinde: sayfa (dil-secim.js) etkin dildeki karşılıkları "swMetin" olarak yazar; service worker sözlüğü
// içe aktaramaz. Sayfa hiç açılmadıysa Türkçe (sözlükteki bildirim.sw.* ile aynı).
const SW_TR = {
  izin_ver: 'İzin ver', reddet: 'Reddet', cevapla: 'Cevapla', ac_oku: 'Aç ve oku', yanitla: 'Yanıtla', sonnet_gec: "Sonnet'e geç", sikistir: 'Sıkıştır', ac: 'Aç',
  karar_iletilemedi: 'Karar iletilemedi; uygulamadan deneyin.', gonderildi: 'Gönderildi: {metin}', gonderilemedi: 'Gönderilemedi; uygulamadan deneyin.',
  model_degisimi: 'Model değişimi', model_iletilemedi: 'İletilemedi; uygulamadan deneyin.', model_gonderildi: '{cihaz}: {n} açık oturuma /model sonnet gönderildi.',
  model_oturum_yok: 'Açık oturum bulunamadı.', sikistirma_iletilemedi: 'Sıkıştırma iletilemedi; uygulamadan deneyin.',
};
async function metinler() {
  const m = await idbOku('swMetin');
  return (k, d = {}) => String((m && m[k]) || SW_TR[k] || k).replace(/\{(\w+)\}/g, (tam, ad) => (d[ad] ?? tam));
}
// Bildirimdeki tek dokunuşluk yanıt: hazır mesajların ilki (bkz. depo.js SABLON_VARSAYILAN).
const ilkSablon = async () => ((await idbOku('sablonlar')) || [])[0] || ((await idbOku('swMetin'))?.dil === 'en' ? 'Continue' : 'Devam et');

// Uçtan uca imza (depo.js ile aynı biçim): bildirim düğmeleri de Mac'te iş doğurduğu için imzalanır.
const kanonik = v => Array.isArray(v) ? `[${v.map(kanonik).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${kanonik(v[k])}`).join(',')}}`
  : JSON.stringify(v);
const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function imzala(alanlar) {
  const [a, telefon] = await Promise.all([idbOku('imza'), idbOku('telefonId')]);
  if (!a || !telefon) return null;
  const niyet = { v: 1, id: hex(crypto.getRandomValues(new Uint8Array(8))), telefon, zaman: Date.now(), ...alanlar };
  const imza = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, a.cift.privateKey, new TextEncoder().encode(`kopru-niyet-v1\n${kanonik(niyet)}`));
  return { niyet, imza: b64url(imza) };
}
const ozetHex = async m => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(m)));

async function cagir(yol, govde, alanlar) {
  if (alanlar) { const imzali = await imzala(alanlar); if (imzali) govde = { ...govde, imzali }; }
  const token = await tokenOku();
  return fetch(yol, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(govde),
  }).catch(() => null);
}

async function istemcilereHaber(veri) {
  for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage(veri);
}

// Bildirim seviyesi (Ayarlar > Bildirimler; sunucuda src/bildirim-kural.js ile aynı kural). Önemi sunucu bağlamıyla
// (görev oturumu, tur bitişi, yanıt bekleme) belirleyip v.onem olarak yollar; ses kararı burada. Seviye bu telefonda hiç
// seçilmediyse sunucunun kararı (v.sessiz), o da yoksa (eski sunucu) eski kural.
function sessizMi(v, seviye) {
  if (['guvenlik', 'test'].includes(v.tur)) return false;
  if (seviye === 'kapali') return true;
  return v.sessiz === true;
}

self.addEventListener('push', e => {
  let v = {};
  try { v = e.data.json(); } catch {}
  e.waitUntil((async () => {
    await istemcilereHaber({ yenile: true });
    if (v.tur === 'kapat') {
      for (const b of await self.registration.getNotifications({ tag: v.etiket })) b.close();
      return;
    }
    // Ara mesajlar ("yazi") aynı oturum bildirimini sessizce günceller: kilit ekranında canlı akış. Neyin ses/titreşimle
    // yeniden bildirileceğine telefonun bildirim seviyesi karar verir (sessizMi).
    const [kilitli, gizli, M, seviye] = await Promise.all([idbOku('kilit'), idbOku('gizliBildirim'), metinler(), idbOku('bildirimSeviye')]);
    const sessiz = sessizMi(v, seviye);
    const secenek = {
      body: gizli && v.tur !== 'guvenlik' ? '' : v.govde || '', tag: v.etiket, renotify: !sessiz, silent: sessiz, icon: '/simge-192.png', badge: '/simge-192.png',
      data: v, requireInteraction: ['izin', 'yanit', 'guvenlik'].includes(v.tur), timestamp: Date.now(),
    };
    // Soru uygulamada cevaplanır; plan ve diğer izinler bildirimden de onaylanabilir.
    if (v.tur === 'izin') {
      secenek.actions = v.tam ? [{ action: 'izin', title: M('izin_ver') }, { action: 'red', title: M('reddet') }]
        : [{ action: 'ac', title: M(v.soru ? 'cevapla' : 'ac_oku') }, { action: 'red', title: M('reddet') }];
    }
    if (['yanit', 'bitti', 'yazi', 'hata'].includes(v.tur) && v.oturum) {
      const sablon = await ilkSablon();
      secenek.data = { ...v, sablon };
      secenek.actions = [{ action: 'hizli', title: sablon.slice(0, 24) }, { action: 'yaz', title: M('yanitla') }];
    }
    // Önbellek soğumak üzereyken bildirimden doğrudan sıkıştırılır.
    if (v.tur === 'limit' && v.cihaz && v.modelGecis) secenek.actions = [{ action: 'sonnet', title: M('sonnet_gec') }, { action: 'ac', title: M('ac') }];
    if (v.tur === 'onbellek' && v.oturum && v.cihaz && v.sikistir) secenek.actions = [{ action: 'sikistir', title: M('sikistir') }, { action: 'ac', title: M('ac') }];
    // Parmak izi kilidi açıksa telefonu eline alan biri bildirimden iş yaptıramasın: yalnız Reddet kalır.
    if (kilitli && secenek.actions) secenek.actions = secenek.actions.filter(a => a.action === 'red');
    await self.registration.showNotification(v.baslik || 'Bridg3', secenek);
  })());
});

// Bildirimde görünen metin (v.tam iken komutun tamamı) onayın bağlandığı özettir.
async function imzaliGovde(v, karar) {
  const imzali = await imzala({ tur: 'izin', izin: v.id, karar, ozet: await ozetHex(String(v.govde || '').trim()) });
  return imzali ? { imzali } : {};
}

self.addEventListener('notificationclick', e => {
  const v = e.notification.data || {};
  e.notification.close();
  e.waitUntil((async () => {
    const [kilitli, M] = await Promise.all([idbOku('kilit'), metinler()]);
    const eylem = kilitli && e.action !== 'red' ? '' : e.action; // kilitliyken eski bildirimlerdeki düğmeler de işlemez
    if (v.tur === 'izin' && ((eylem === 'izin' && v.tam && !kilitli) || eylem === 'red')) {
      const token = await tokenOku();
      const y = await fetch(`/t/izin/${v.id}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ karar: eylem, ...(await imzaliGovde(v, eylem)) }),
      }).catch(() => null);
      if (y?.ok) return istemcilereHaber({ yenile: true });
      await self.registration.showNotification('Bridg3', { body: M('karar_iletilemedi'), tag: v.etiket, data: v });
      return;
    }
    // Hazır mesaj: yanıt bekleyen oturuma aynı turda, diğerlerine masaüstünde (Bridg3) sürdürerek gider.
    if (eylem === 'hizli' && v.oturum) {
      const y = v.tur === 'yanit'
        ? await cagir(`/t/oturum/${encodeURIComponent(v.oturum)}/mesaj`, { metin: v.sablon }, { tur: 'mesaj', oturum: v.oturum, metin: v.sablon, ekler: [] })
        : await cagir(`/t/oturum/${encodeURIComponent(v.oturum)}/surdur`, { metin: v.sablon, yer: 'masaustu' }, { tur: 'surdur', oturum: v.oturum, metin: v.sablon, yer: 'masaustu' });
      await self.registration.showNotification(v.baslik || 'Bridg3', {
        body: y?.ok ? M('gonderildi', { metin: v.sablon }) : M('gonderilemedi'),
        tag: v.etiket, silent: true, icon: '/simge-192.png', badge: '/simge-192.png', data: { ...v, tur: 'gonderildi' },
      });
      return istemcilereHaber({ yenile: true });
    }
    if (v.tur === 'limit' && eylem === 'sonnet') {
      const y = await cagir('/t/model-gecis', { cihaz: v.cihaz, model: 'sonnet' }, { tur: 'model', cihaz: v.cihaz, model: 'sonnet' });
      const n = y?.ok ? (await y.json().catch(() => ({}))).n : null;
      await self.registration.showNotification(M('model_degisimi'), {
        body: n == null ? M('model_iletilemedi') : n ? M('model_gonderildi', { cihaz: v.cihaz, n }) : M('model_oturum_yok'),
        tag: v.etiket, silent: true, icon: '/simge-192.png', badge: '/simge-192.png',
      });
      return;
    }
    if (v.tur === 'onbellek' && eylem === 'sikistir') {
      const y = await cagir('/t/eklenti', { islem: 'sikistir', cihaz: v.cihaz, oturum: v.oturum },
        { tur: 'eklenti', cihaz: v.cihaz, islem: { islem: 'sikistir', oturum: v.oturum } });
      if (y?.ok) return istemcilereHaber({ yenile: true });
      await self.registration.showNotification('Bridg3', { body: M('sikistirma_iletilemedi'), tag: v.etiket, data: v });
      return;
    }
    const ic = v.git ? `/${v.git}` : v.oturum ? `/#o/${encodeURIComponent(v.oturum)}${eylem === 'yaz' ? '/yaz' : ''}` : '/';
    const hedef = ic;
    const pencereler = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (pencereler.length) {
      await pencereler[0].focus();
      pencereler[0].postMessage({ git: hedef.slice(1) });
    } else {
      await self.clients.openWindow(hedef);
    }
  })());
});
