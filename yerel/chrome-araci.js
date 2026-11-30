// Bridg3 ortak Chrome aracı (servis tarafı): Chrome'a TEK kalıcı CDP WebSocket bağlantısı tutar,
// kopunca DevToolsActivePort'u yeniden okuyup 30 sn aralıkla (veya ilk araç çağrısında anında) bağlanır.
// MCP süreçleri Chrome'a doğrudan bağlanmaz; ~/.cihaz-koprusu/chrome/arac.sock unix soketinden konuşur.
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { gizliDosyaMi } = require('./maske');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

const KILIT_SURESI_MS = 2 * 60 * 1000;
const YENIDEN_BAGLAN_MS = 30000;
const IZIN_BEKLE_MS = 2 * 60 * 1000;
const METIN_SINIRI = 20000;
const TAM_EKRAN_SINIRI = 12000; // tam sayfa görüntüsünde en çok yükseklik (px); çok uzun sayfalar dev PNG üretmesin
const BEKLE_AZAMI_MS = 60000;
const GUNLUK_SINIRI = 1024 * 1024;
const AZAMI_TAMPON = 1024 * 1024;
const HATA_CHROME_KAPALI = "Chrome açık değil ya da chrome://inspect'te uzaktan hata ayıklama kapalı.";
const HATA_YASAK_ADRES = 'Güvenlik nedeniyle chrome://, file:// ve devtools:// adresleri kullanılamaz.';
const HATA_PAROLA_ALANI = 'Parola (type=password) alanına yazma güvenlik nedeniyle reddedildi.';
const HATA_KULLANICI_SEKMESI = 'Kullanıcının açık sekmesini kapatmak için eminim:true verilmelidir.';
const VARSAYILAN_PORT_DOSYASI = () => process.platform === 'win32'
  ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Google', 'Chrome', 'User Data', 'DevToolsActivePort')
  : path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome', 'DevToolsActivePort');
// Windows'ta unix soketi yerine adlandırılmış boru; ad köprü dizininden türer, istemci de aynısını hesaplar.
const varsayilanSoket = chromeDizini => process.platform === 'win32'
  ? `\\\\.\\pipe\\bridg3-chrome-${crypto.createHash('sha256').update(path.resolve(chromeDizini).toLowerCase()).digest('hex').slice(0, 16)}`
  : path.join(chromeDizini, 'arac.sock');
const yasakAdresMi = url => /^(chrome|file|devtools|chrome-extension|javascript):/i.test(String(url || '').trim());

function aktifPortOku(portDosyasi = VARSAYILAN_PORT_DOSYASI()) {
  let icerik;
  try { icerik = fs.readFileSync(portDosyasi, 'utf8'); } catch { throw new Error(HATA_CHROME_KAPALI); }
  const [portSatir, yolSatir] = icerik.trim().split(/\r?\n/);
  const port = Number(portSatir), wsYolu = String(yolSatir || '').trim();
  if (!Number.isInteger(port) || port <= 0 || port > 65535 || !wsYolu.startsWith('/')) throw new Error(HATA_CHROME_KAPALI);
  return { port, yol: wsYolu, url: `ws://127.0.0.1:${port}${wsYolu}` };
}

function anahtarHazirla(chromeDizini) {
  fs.mkdirSync(chromeDizini, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(chromeDizini, 0o700); } catch {}
  const dosya = path.join(chromeDizini, 'anahtar');
  try {
    const mevcut = fs.readFileSync(dosya, 'utf8').trim();
    if (mevcut.length >= 64) return mevcut;
  } catch {}
  const yeni = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(dosya, yeni + '\n', { mode: 0o600 });
  try { fs.chmodSync(dosya, 0o600); } catch {}
  return yeni;
}

function anahtarEsitMi(beklenen, gelen) {
  const a = Buffer.from(String(beklenen || '')), b = Buffer.from(String(gelen || ''));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

function baslat(secenek = {}) {
  const kopruDizini = secenek.kopruDizini || KIMLIK.veriKoku();
  const chromeDizini = secenek.chromeDizini || path.join(kopruDizini, 'chrome');
  const soketYolu = secenek.soketYolu || varsayilanSoket(chromeDizini);
  const portDosyasi = secenek.portDosyasi || VARSAYILAN_PORT_DOSYASI();
  const gunluk = secenek.gunluk || (() => {});
  const simdi = secenek.simdi || (() => Date.now());
  const yenidenBaglanMs = secenek.yenidenBaglanMs ?? YENIDEN_BAGLAN_MS;
  const kilitSuresiMs = secenek.kilitSuresiMs ?? KILIT_SURESI_MS;
  const gunlukSiniri = secenek.gunlukSiniri ?? GUNLUK_SINIRI;
  const azamiTampon = secenek.azamiTampon ?? AZAMI_TAMPON;
  const wsOlustur = secenek.wsOlustur || (url => new WebSocket(url));
  const insanBekle = secenek.insanBekle || (() => new Promise(r => setTimeout(r, 300 + Math.floor(Math.random() * 501))));

  const anahtar = anahtarHazirla(chromeDizini);
  const ekranDizini = path.join(chromeDizini, 'ekran');
  fs.mkdirSync(ekranDizini, { recursive: true, mode: 0o700 });
  const gunlukDosyasi = path.join(chromeDizini, 'gunluk.jsonl');

  let ws = null, baglanmaSurer = null, durduruldu = false;
  let cdpSayac = 0, baglantiSayac = 0, ekranSayac = 0, wsBaglantiSayisi = 0;
  const bekleyenler = new Map(), oturumlar = new Map(), sahipler = new Map();
  const kilitler = new Map(), aktifBaglantilar = new Map();

  function eylemGunluguYaz(kayit) {
    const satir = JSON.stringify({ zaman: new Date(simdi()).toISOString(), ...kayit }) + '\n';
    try {
      try { if (fs.statSync(gunlukDosyasi).size >= gunlukSiniri) fs.renameSync(gunlukDosyasi, gunlukDosyasi + '.1'); } catch {}
      fs.appendFileSync(gunlukDosyasi, satir, { mode: 0o600 });
    } catch {}
  }

  const bagliMi = () => Boolean(ws && ws.readyState === 1);

  function wsTemizle() {
    ws = null;
    oturumlar.clear();
    for (const [, b] of bekleyenler) { clearTimeout(b.zaman); b.reddet(new Error(HATA_CHROME_KAPALI)); }
    bekleyenler.clear();
  }

  function baglan() {
    if (durduruldu) return Promise.reject(new Error(HATA_CHROME_KAPALI));
    if (bagliMi()) return Promise.resolve(ws);
    if (baglanmaSurer) return baglanmaSurer;
    baglanmaSurer = new Promise((coz, reddet) => {
      let hedef, aday, acildi = false;
      try { hedef = aktifPortOku(portDosyasi); aday = wsOlustur(hedef.url); } catch (e) {
        baglanmaSurer = null;
        return reddet(e.message === HATA_CHROME_KAPALI ? e : new Error(HATA_CHROME_KAPALI));
      }
      // Chrome izin penceresi açıkken bağlantı onaya kadar bekler; erken vazgeçilirse sonraki istek
      // yeni bağlantı açar ve izin yeniden sorulur. Bu yüzden bekleme uzun, deneme tek.
      const asim = setTimeout(() => {
        if (!acildi) { try { aday.close(); } catch {} baglanmaSurer = null; reddet(new Error(HATA_CHROME_KAPALI)); }
      }, IZIN_BEKLE_MS);
      asim.unref?.();
      aday.onopen = () => { gunluk(kopruDizini, 'chrome bağlandı'); acildi = true; clearTimeout(asim); ws = aday; wsBaglantiSayisi++; baglanmaSurer = null; coz(aday); };
      aday.onmessage = e => {
        let m;
        try { m = JSON.parse(typeof e.data === 'string' ? e.data : String(e.data)); } catch { return; }
        if (m.id && bekleyenler.has(m.id)) {
          const b = bekleyenler.get(m.id);
          bekleyenler.delete(m.id); clearTimeout(b.zaman);
          if (m.error) b.reddet(new Error(m.error.message || JSON.stringify(m.error)));
          else b.coz(m.result || {});
          return;
        }
        if (m.method === 'Target.detachedFromTarget' && m.params?.sessionId) {
          for (const [tid, sid] of oturumlar) if (sid === m.params.sessionId) oturumlar.delete(tid);
        } else if (m.method === 'Target.targetDestroyed' && m.params?.targetId) {
          const tid = m.params.targetId;
          oturumlar.delete(tid); sahipler.delete(tid); kilitler.delete(tid);
        }
      };
      aday.onclose = e => {
        gunluk(kopruDizini, 'chrome bağlantısı kapandı:', e?.code ?? '', e?.reason || '', acildi ? '(açıktı)' : '(açılmadan)');
        clearTimeout(asim);
        if (ws === aday) wsTemizle();
        if (!acildi) { baglanmaSurer = null; reddet(new Error(HATA_CHROME_KAPALI)); }
      };
      aday.onerror = () => { try { aday.close(); } catch {} };
    });
    return baglanmaSurer;
  }

  async function cdpGonder(method, params = {}, sessionId = null) {
    await baglan();
    return new Promise((coz, reddet) => {
      const id = ++cdpSayac;
      const zaman = setTimeout(() => { bekleyenler.delete(id); reddet(new Error(`CDP zaman aşımı: ${method}`)); }, 30000);
      zaman.unref?.();
      bekleyenler.set(id, { coz, reddet, zaman });
      try { ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); } catch {
        clearTimeout(zaman); bekleyenler.delete(id); reddet(new Error(HATA_CHROME_KAPALI));
      }
    });
  }

  function kilitDenetleVeAl(sekme, baglantiId, model) {
    if (!sekme) throw new Error('Sekme kimliği gerekli.');
    const mevcut = kilitler.get(sekme), an = simdi();
    if (mevcut) {
      if (mevcut.bitis <= an || !aktifBaglantilar.has(mevcut.baglantiId)) kilitler.delete(sekme);
      else if (mevcut.baglantiId !== baglantiId) throw new Error(`Bu sekmeyi şu an ${mevcut.model} kullanıyor`);
    }
    kilitler.set(sekme, { baglantiId, model, bitis: an + kilitSuresiMs });
  }

  async function sayfaHedefleri() {
    const { targetInfos = [] } = await cdpGonder('Target.getTargets');
    return targetInfos.filter(t => t.type === 'page');
  }

  async function sekmeBilgisiVeDenetimi(sekme) {
    const h = (await sayfaHedefleri()).find(t => t.targetId === sekme);
    if (!h) throw new Error(`Sekme bulunamadı: ${sekme}`);
    if (yasakAdresMi(h.url)) throw new Error(HATA_YASAK_ADRES);
    return h;
  }

  async function kilitliOturum(sekmeHam, baglantiId, model) {
    const sekme = String(sekmeHam || '');
    kilitDenetleVeAl(sekme, baglantiId, model);
    const h = await sekmeBilgisiVeDenetimi(sekme);
    if (oturumlar.has(sekme)) return { sekme, sessionId: oturumlar.get(sekme), url: h.url };
    const { sessionId } = await cdpGonder('Target.attachToTarget', { targetId: sekme, flatten: true });
    oturumlar.set(sekme, sessionId);
    return { sekme, sessionId, url: h.url };
  }

  async function aracCalistir(baglantiId, model, arac, arg = {}) {
    switch (arac) {
      case 'chrome_ac': {
        const url = String(arg.url || 'about:blank').trim();
        if (yasakAdresMi(url)) throw new Error(HATA_YASAK_ADRES);
        const { targetId } = await cdpGonder('Target.createTarget', { url, background: true });
        sahipler.set(targetId, baglantiId);
        kilitDenetleVeAl(targetId, baglantiId, model);
        eylemGunluguYaz({ model, arac, sekme: targetId, url });
        return { sekme: targetId, url };
      }
      case 'chrome_sekmeler': {
        const hedefler = await sayfaHedefleri();
        eylemGunluguYaz({ model, arac, url: null });
        return { sekmeler: hedefler.map(t => ({ kimlik: t.targetId, url: t.url, baslik: t.title, benim: sahipler.get(t.targetId) === baglantiId })) };
      }
      case 'chrome_one_getir': {
        const sekme = String(arg.sekme || '');
        kilitDenetleVeAl(sekme, baglantiId, model);
        const h = await sekmeBilgisiVeDenetimi(sekme);
        await cdpGonder('Target.activateTarget', { targetId: sekme });
        eylemGunluguYaz({ model, arac, sekme, url: h.url });
        return { ok: true, sekme };
      }
      case 'chrome_git': {
        const url = String(arg.url || '').trim();
        if (!url || yasakAdresMi(url)) throw new Error(HATA_YASAK_ADRES);
        const { sekme, sessionId } = await kilitliOturum(arg.sekme, baglantiId, model);
        await cdpGonder('Page.navigate', { url }, sessionId);
        eylemGunluguYaz({ model, arac, sekme, url });
        return { ok: true, sekme, url };
      }
      case 'chrome_bekle': {
        const { sekme, sessionId, url } = await kilitliOturum(arg.sekme, baglantiId, model);
        const sure = Math.min(Math.max(0, Number(arg.ms) || (arg.secici ? 10000 : 1000)), BEKLE_AZAMI_MS);
        eylemGunluguYaz({ model, arac, sekme, url });
        if (arg.secici) {
          const ifade = `Boolean(document.querySelector(${JSON.stringify(String(arg.secici))}))`;
          const bitis = Date.now() + sure;
          for (;;) {
            const r = await cdpGonder('Runtime.evaluate', { expression: ifade, returnByValue: true }, sessionId);
            if (r?.result?.value === true) return { ok: true, sekme };
            if (Date.now() >= bitis) throw new Error(`Seçici zaman aşımında bulunamadı: ${arg.secici}`);
            await new Promise(coz => setTimeout(coz, Math.min(200, Math.max(10, bitis - Date.now()))));
          }
        }
        await new Promise(coz => setTimeout(coz, sure));
        return { ok: true, sekme };
      }
      case 'chrome_metin': {
        const { sekme, sessionId, url } = await kilitliOturum(arg.sekme, baglantiId, model);
        const ifade = arg.secici
          ? `(() => { const el = document.querySelector(${JSON.stringify(String(arg.secici))}); if (!el) throw new Error('Seçici bulunamadı'); return el.innerText ?? el.textContent ?? ''; })()`
          : `(document.body ? document.body.innerText : (document.documentElement ? document.documentElement.innerText : ''))`;
        const r = await cdpGonder('Runtime.evaluate', { expression: ifade, returnByValue: true, awaitPromise: true }, sessionId);
        if (r?.exceptionDetails) throw new Error(`Metin okunamadı: ${arg.secici || ''}`);
        const tam = String(r?.result?.value ?? ''), kesildi = tam.length > METIN_SINIRI;
        const metin = kesildi ? `${tam.slice(0, METIN_SINIRI)}\n[20.000 karakterde kesildi]` : tam;
        eylemGunluguYaz({ model, arac, sekme, url });
        return { metin, kesildi, uzunluk: tam.length };
      }
      case 'chrome_ekran': {
        const ad = arg.dosya ? path.basename(String(arg.dosya)) : `ekran-${simdi()}-${++ekranSayac}.png`;
        const hedef = arg.dosya && path.isAbsolute(String(arg.dosya)) ? path.resolve(String(arg.dosya)) : path.join(ekranDizini, ad);
        if (gizliDosyaMi(hedef) || gizliDosyaMi(ad)) throw new Error('Gizli dosya yoluna ekran görüntüsü yazılamaz.');
        const { sekme, sessionId, url } = await kilitliOturum(arg.sekme, baglantiId, model);
        // tam:true → yalnız görünen alan değil, kaydırınca görülen kısım da (yükseklik TAM_EKRAN_SINIRI ile sınırlı)
        let secenek = { format: 'png' }, kesildi = false;
        if (arg.tam === true) {
          const m = await cdpGonder('Page.getLayoutMetrics', {}, sessionId);
          const b = m?.cssContentSize || m?.contentSize;
          if (b?.width && b?.height) {
            const yukseklik = Math.min(Math.ceil(b.height), TAM_EKRAN_SINIRI);
            kesildi = Math.ceil(b.height) > TAM_EKRAN_SINIRI;
            secenek = { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: Math.ceil(b.width), height: yukseklik, scale: 1 } };
          }
        }
        const r = await cdpGonder('Page.captureScreenshot', secenek, sessionId);
        fs.mkdirSync(path.dirname(hedef), { recursive: true, mode: 0o700 });
        fs.writeFileSync(hedef, Buffer.from(String(r?.data || ''), 'base64'), { mode: 0o600 });
        eylemGunluguYaz({ model, arac, sekme, url });
        const ek = kesildi ? { kesildi: true } : {};
        return arg.goster === true ? { yol: hedef, goster: true, mimeType: 'image/png', data: r.data, ...ek } : { yol: hedef, ...ek };
      }
      case 'chrome_tikla': {
        const { sekme, sessionId, url } = await kilitliOturum(arg.sekme, baglantiId, model);
        let x = Number(arg.x), y = Number(arg.y);
        if (arg.secici) {
          const ifade = `(() => { const el = document.querySelector(${JSON.stringify(String(arg.secici))}); if (!el) return null; el.scrollIntoView?.({ block: 'center', inline: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;
          const r = await cdpGonder('Runtime.evaluate', { expression: ifade, returnByValue: true }, sessionId);
          if (!r?.result?.value) throw new Error(`Seçici bulunamadı: ${arg.secici}`);
          ({ x, y } = r.result.value);
        }
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Tıklama için secici ya da x,y gerekli.');
        await insanBekle();
        await cdpGonder('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }, sessionId);
        await cdpGonder('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }, sessionId);
        await cdpGonder('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }, sessionId);
        eylemGunluguYaz({ model, arac, sekme, url });
        return { ok: true, x, y };
      }
      case 'chrome_yaz': {
        const secici = String(arg.secici || ''), metin = String(arg.metin ?? '');
        if (!secici) throw new Error('Seçici gerekli.');
        const { sekme, sessionId, url } = await kilitliOturum(arg.sekme, baglantiId, model);
        if (/type\s*=\s*['"]?password/i.test(secici)) {
          eylemGunluguYaz({ model, arac, sekme, url });
          throw new Error(HATA_PAROLA_ALANI);
        }
        const ifade = `(() => { const el = document.querySelector(${JSON.stringify(secici)}); if (!el) return { yok: true }; const t = String(el.type || el.getAttribute?.('type') || '').toLowerCase(); if (t === 'password') return { parola: true }; el.focus?.(); const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 }; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;
        const bilgi = (await cdpGonder('Runtime.evaluate', { expression: ifade, returnByValue: true }, sessionId))?.result?.value;
        if (!bilgi || bilgi.yok) throw new Error(`Seçici bulunamadı: ${secici}`);
        if (bilgi.parola) {
          eylemGunluguYaz({ model, arac, sekme, url });
          throw new Error(HATA_PAROLA_ALANI);
        }
        await insanBekle();
        await cdpGonder('Input.insertText', { text: metin }, sessionId);
        if (arg.enter === true) {
          await insanBekle();
          const tus = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
          await cdpGonder('Input.dispatchKeyEvent', { type: 'keyDown', ...tus }, sessionId);
          await cdpGonder('Input.dispatchKeyEvent', { type: 'keyUp', ...tus }, sessionId);
        }
        // Yazılan metin günlüğe ASLA yazılmaz.
        eylemGunluguYaz({ model, arac, sekme, url });
        return { ok: true };
      }
      case 'chrome_js': {
        const { sekme, sessionId, url } = await kilitliOturum(arg.sekme, baglantiId, model);
        const r = await cdpGonder('Runtime.evaluate', { expression: String(arg.ifade || ''), returnByValue: true, awaitPromise: true }, sessionId);
        eylemGunluguYaz({ model, arac, sekme, url });
        if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'JS çalışma hatası');
        return { deger: r?.result?.value };
      }
      case 'chrome_kapat': {
        const sekme = String(arg.sekme || ''), benim = sahipler.get(sekme) === baglantiId;
        kilitDenetleVeAl(sekme, baglantiId, model);
        const h = (await sayfaHedefleri()).find(t => t.targetId === sekme);
        if (!benim && arg.eminim !== true) throw new Error(HATA_KULLANICI_SEKMESI);
        await cdpGonder('Target.closeTarget', { targetId: sekme });
        sahipler.delete(sekme); kilitler.delete(sekme); oturumlar.delete(sekme);
        eylemGunluguYaz({ model, arac, sekme, url: h?.url || null });
        return { ok: true, sekme };
      }
      default:
        throw new Error(`Bilinmeyen Chrome aracı: ${arac}`);
    }
  }

  function baglantiKoptu(baglantiId) {
    aktifBaglantilar.delete(baglantiId);
    for (const [sekme, k] of kilitler) if (k.baglantiId === baglantiId) kilitler.delete(sekme);
    for (const [sekme, sahip] of sahipler) {
      if (sahip === baglantiId) {
        sahipler.delete(sekme); kilitler.delete(sekme); oturumlar.delete(sekme);
        if (bagliMi()) cdpGonder('Target.closeTarget', { targetId: sekme }).catch(() => {});
      }
    }
  }

  try { fs.unlinkSync(soketYolu); } catch {}
  const sunucu = net.createServer(soket => {
    const baglantiId = `b-${++baglantiSayac}`;
    aktifBaglantilar.set(baglantiId, soket);
    let tampon = '';
    const gonder = m => { try { soket.write(JSON.stringify(m) + '\n'); } catch {} };

    soket.on('data', parca => {
      tampon += parca;
      if (tampon.length > azamiTampon) {
        tampon = '';
        try { soket.destroy(); } catch {}
        return;
      }
      let i;
      while ((i = tampon.indexOf('\n')) >= 0) {
        const satir = tampon.slice(0, i).trim();
        tampon = tampon.slice(i + 1);
        if (!satir) continue;
        let istek;
        try { istek = JSON.parse(satir); } catch { continue; }
        const model = String(istek.model || 'bilinmeyen').slice(0, 64);
        if (!anahtarEsitMi(anahtar, istek.anahtar)) {
          gunluk(kopruDizini, 'chrome-araci yetkisiz istek reddedildi:', model);
          eylemGunluguYaz({ model, arac: istek.arac || 'yetkisiz', hata: 'yetkisiz' });
          gonder({ id: istek.id, hata: 'Yetkisiz erişim: geçersiz ya da eksik anahtar.' });
          continue;
        }
        aracCalistir(baglantiId, model, istek.arac, istek.arg || {})
          .then(sonuc => gonder({ id: istek.id, sonuc }))
          .catch(e => gonder({ id: istek.id, hata: e.message }));
      }
    });
    soket.on('close', () => baglantiKoptu(baglantiId));
    soket.on('error', () => {});
  });

  sunucu.on('error', e => gunluk(kopruDizini, 'chrome-araci soket hatası:', e.message));
  const hazir = new Promise(coz => {
    sunucu.listen(soketYolu, () => { try { fs.chmodSync(soketYolu, 0o600); } catch {} coz(); });
  });

  baglan().catch(() => {});
  const zamanlayici = setInterval(() => { if (!bagliMi() && !baglanmaSurer) baglan().catch(() => {}); }, yenidenBaglanMs);
  zamanlayici.unref?.();

  function durdur() {
    durduruldu = true;
    clearInterval(zamanlayici);
    for (const s of aktifBaglantilar.values()) { try { s.destroy(); } catch {} }
    aktifBaglantilar.clear();
    try { sunucu.close(); } catch {}
    try { fs.unlinkSync(soketYolu); } catch {}
    if (ws) { try { ws.close(); } catch {} wsTemizle(); }
  }

  return {
    hazir, soketYolu, anahtarYolu: path.join(chromeDizini, 'anahtar'),
    gunlukDosyasi, ekranDizini, baglan, bagliMi, durdur,
    wsBaglantiSayisi: () => wsBaglantiSayisi,
  };
}

module.exports = {
  KILIT_SURESI_MS, YENIDEN_BAGLAN_MS, METIN_SINIRI, BEKLE_AZAMI_MS,
  HATA_CHROME_KAPALI, HATA_YASAK_ADRES, HATA_PAROLA_ALANI, HATA_KULLANICI_SEKMESI,
  yasakAdresMi, aktifPortOku, anahtarHazirla, baslat,
};
