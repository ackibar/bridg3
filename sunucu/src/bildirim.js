// Tek bildirim merkezi (sunucu): aynı kullanıcının bütün cihazlarından (Mac, Mac-2, Windows, işçiler)
// gelen bildirimler (görev bitti, onay bekliyor, hata, kanca engeli, disk uyarısı, uyarı, güvenlik)
// burada saklanır. Okundu bilgisi cihazlar arası eşittir; onay bekleyenler listeden doğrudan onaylanabilir.
// Telefon push kuralları (push.js telefonaPushIzinli, bildirim-kural.js) değişmez.

import { json, hata, kisalt, cihazAdi, sha256, VARSAYILAN_KULLANICI, kullaniciAl, kaydet } from './ortak.js';
import { metinCoz, herkeseBildir } from './push.js';
import { olayli } from './yayin.js';
import { istekDurumu } from './erisim.js';

const BILDIRIM_TURLERI = ['onay', 'gorev', 'hata', 'bekci', 'disk', 'uyari', 'oturum', 'guvenlik'];
const DISK_DUSUK_BAYT = 10 * 1024 ** 3;
const DISK_DUSUK_ORAN = 0.05;

function metinVeKod(deger, azami = 300) {
  if (deger == null) return { metin: null, kod: null };
  if (typeof deger === 'object' && typeof deger.k === 'string') {
    const cozulmus = String(metinCoz('tr', deger) || '').trim();
    return { metin: kisalt(cozulmus || deger.k, azami), kod: kisalt(JSON.stringify(deger), 2000) };
  }
  return { metin: kisalt(String(deger), azami), kod: null };
}

function kodCoz(dil, metin, kodJson) {
  if (!kodJson || dil !== 'en') return metin;
  try {
    const k = JSON.parse(kodJson);
    return String(metinCoz('en', k) || metin);
  } catch {
    return metin;
  }
}

export async function bildirimYaz(env, b) {
  if (!b || !b.id || !BILDIRIM_TURLERI.includes(b.tur)) return;
  const simdi = Number(b.zaman) || Date.now();
  const kullanici = VARSAYILAN_KULLANICI; // eski sütun; tek kullanıcıda herkes aynı
  const cihaz = b.cihaz ? cihazAdi(b.cihaz) || String(b.cihaz).slice(0, 64) : null;
  const bas = metinVeKod(b.baslik, 240);
  const gov = metinVeKod(b.govde, 1000);
  if (!bas.metin) return;
  const okundu = b.okundu ? 1 : 0;
  try {
    await env.DB.prepare(`INSERT INTO bildirimler (
      id, kullanici, cihaz, tur, durum, baslik, govde, baslik_kod, govde_kod,
      oturum, gorev_id, izin_id, erisim_id, ozet_hash, okundu, olusma, guncel
    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16)
    ON CONFLICT(id) DO UPDATE SET
      kullanici = COALESCE(excluded.kullanici, bildirimler.kullanici),
      cihaz = COALESCE(excluded.cihaz, bildirimler.cihaz),
      tur = excluded.tur,
      durum = COALESCE(excluded.durum, bildirimler.durum),
      baslik = COALESCE(excluded.baslik, bildirimler.baslik),
      govde = COALESCE(excluded.govde, bildirimler.govde),
      baslik_kod = COALESCE(excluded.baslik_kod, bildirimler.baslik_kod),
      govde_kod = COALESCE(excluded.govde_kod, bildirimler.govde_kod),
      oturum = COALESCE(excluded.oturum, bildirimler.oturum),
      gorev_id = COALESCE(excluded.gorev_id, bildirimler.gorev_id),
      izin_id = COALESCE(excluded.izin_id, bildirimler.izin_id),
      erisim_id = COALESCE(excluded.erisim_id, bildirimler.erisim_id),
      ozet_hash = COALESCE(excluded.ozet_hash, bildirimler.ozet_hash),
      okundu = excluded.okundu,
      guncel = excluded.guncel`).bind(
      String(b.id).slice(0, 140), kullanici, cihaz, b.tur,
      b.durum ? String(b.durum).slice(0, 32) : null, bas.metin, gov.metin, bas.kod, gov.kod,
      b.oturum ? String(b.oturum).slice(0, 80) : null, b.gorevId ? String(b.gorevId).slice(0, 80) : null,
      b.izinId ? String(b.izinId).slice(0, 80) : null, b.erisimId ? String(b.erisimId).slice(0, 80) : null,
      b.ozetHash ? String(b.ozetHash).slice(0, 128) : null, okundu, simdi
    ).run();
  } catch {}
}

export async function bildirimDurumGuncelle(env, kosul, { durum, okundu = 1, guncel = Date.now(), izinId, ozetHash } = {}) {
  try {
    if (kosul.id) {
      await env.DB.prepare('UPDATE bildirimler SET durum = COALESCE(?1, durum), okundu = ?2, guncel = ?3, izin_id = COALESCE(?4, izin_id), ozet_hash = COALESCE(?5, ozet_hash) WHERE id = ?6')
        .bind(durum || null, okundu ? 1 : 0, guncel, izinId || null, ozetHash || null, kosul.id).run();
    }
    if (kosul.izinId) {
      await env.DB.prepare('UPDATE bildirimler SET durum = COALESCE(?1, durum), okundu = ?2, guncel = ?3 WHERE izin_id = ?4').bind(durum || null, okundu ? 1 : 0, guncel, kosul.izinId).run();
    }
    if (kosul.gorevId) {
      await env.DB.prepare("UPDATE bildirimler SET durum = COALESCE(?1, durum), okundu = ?2, guncel = ?3 WHERE gorev_id = ?4 AND tur = 'onay'").bind(durum || null, okundu ? 1 : 0, guncel, kosul.gorevId).run();
    }
    if (kosul.erisimId) {
      await env.DB.prepare('UPDATE bildirimler SET durum = COALESCE(?1, durum), okundu = ?2, guncel = ?3 WHERE erisim_id = ?4').bind(durum || null, okundu ? 1 : 0, guncel, kosul.erisimId).run();
    }
  } catch {}
}

export async function diskBildirimiDenetle(env, cihaz, disk) {
  if (!cihaz || !disk || !Number.isFinite(disk.bos) || disk.bos < 0) return;
  const toplam = Number.isFinite(disk.toplam) && disk.toplam > 0 ? disk.toplam : 0;
  const dusuk = disk.bos < DISK_DUSUK_BAYT || (toplam > 0 && disk.bos / toplam < DISK_DUSUK_ORAN);
  const id = `disk:${cihaz}`;
  if (!dusuk) { await bildirimDurumGuncelle(env, { id }, { durum: 'bitti', okundu: 1 }); return; }
  const bosGb = String(Math.round((disk.bos / (1024 ** 3)) * 10) / 10);
  const yuzde = toplam > 0 ? Math.round((disk.bos / toplam) * 100) : 0;
  await bildirimYaz(env, {
    id, cihaz, tur: 'disk', durum: 'uyari',
    baslik: { k: 'push.uyari.disk_baslik', d: { cihaz } },
    govde: { k: 'push.uyari.disk_govde', d: { bos: bosGb, yuzde } },
    okundu: 0,
  });
}

export async function izinOzetHash(ozet) {
  return sha256(String(ozet || '').trim());
}

async function canliDurumlariEsitle(env, satirlar, simdi) {
  const bekleyenler = satirlar.filter(s => s.tur === 'onay' && s.durum === 'bekliyor');
  if (!bekleyenler.length) return;
  const izinIds = [...new Set(bekleyenler.map(s => s.izin_id).filter(Boolean))];
  const gorevIds = [...new Set(bekleyenler.map(s => s.gorev_id).filter(Boolean))];
  const erisimIds = [...new Set(bekleyenler.map(s => s.erisim_id).filter(Boolean))];
  const [izinMap, gorevMap, erisimMap] = await Promise.all([
    izinIds.length ? env.DB.prepare(`SELECT id, durum FROM izinler WHERE id IN (${izinIds.map(() => '?').join(',')})`).bind(...izinIds).all().then(r => new Map(r.results.map(x => [x.id, x]))) : new Map(),
    gorevIds.length ? env.DB.prepare(`SELECT id, durum FROM gorevler WHERE id IN (${gorevIds.map(() => '?').join(',')})`).bind(...gorevIds).all().then(r => new Map(r.results.map(x => [x.id, x]))) : new Map(),
    erisimIds.length ? env.DB.prepare(`SELECT id, durum, olusma FROM erisim_istekleri WHERE id IN (${erisimIds.map(() => '?').join(',')})`).bind(...erisimIds).all().then(r => new Map(r.results.map(x => [x.id, x]))) : new Map(),
  ]);
  for (const s of bekleyenler) {
    if (s.izin_id) {
      const iz = izinMap.get(s.izin_id);
      if (iz && iz.durum !== 'bekliyor') {
        s.durum = iz.durum === 'izin' || iz.durum === 'hep' ? 'onaylandi' : iz.durum === 'red' ? 'reddedildi' : iz.durum;
        s.okundu = 1;
        await bildirimDurumGuncelle(env, { id: s.id }, { durum: s.durum, okundu: 1, guncel: simdi });
      }
    }
    if (s.gorev_id && s.durum === 'bekliyor') {
      const g = gorevMap.get(s.gorev_id);
      if (g && g.durum !== 'bekliyor') {
        s.durum = g.durum;
        s.okundu = 1;
        await bildirimDurumGuncelle(env, { id: s.id }, { durum: s.durum, okundu: 1, guncel: simdi });
      }
    }
    if (s.erisim_id && s.durum === 'bekliyor') {
      const e = erisimMap.get(s.erisim_id);
      const ed = e ? istekDurumu(e, simdi) : 'dustu';
      if (ed !== 'bekliyor') {
        s.durum = ed;
        s.okundu = 1;
        await bildirimDurumGuncelle(env, { id: s.id }, { durum: s.durum, okundu: 1, guncel: simdi });
      }
    }
  }
}

export async function bildirimListele(env, url) {
  const simdi = Date.now();
  const dil = url.searchParams.get('dil') === 'en' ? 'en' : 'tr';
  const cihazFiltre = cihazAdi(url.searchParams.get('filtre_cihaz'));
  const turFiltre = url.searchParams.get('tur');
  const yalnizOkunmamis = url.searchParams.get('okunmamis') === '1';
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 120, 1), 250);

  let satirlar = [];
  let cihazSatirlari = [];
  try {
    const [bRes, cRes] = await env.DB.batch([
      env.DB.prepare('SELECT * FROM bildirimler ORDER BY guncel DESC, olusma DESC LIMIT ?').bind(limit),
      env.DB.prepare('SELECT ad, makine, platform, son, hesap FROM cihazlar ORDER BY ad'),
    ]);
    satirlar = bRes.results || [];
    cihazSatirlari = cRes.results || [];
  } catch {
    return json({ simdi, okunmamis: 0, bekleyenOnay: 0, bildirimler: [], cihazlar: [] });
  }

  await canliDurumlariEsitle(env, satirlar, simdi);

  const cihazHaritasi = new Map(cihazSatirlari.map(c => [c.ad, c]));
  const okunmamis = satirlar.filter(s => !s.okundu).length;
  const bekleyenOnay = satirlar.filter(s => s.tur === 'onay' && s.durum === 'bekliyor').length;

  const suzulen = satirlar.filter(s => {
    if (cihazFiltre && s.cihaz !== cihazFiltre && cihazHaritasi.get(s.cihaz)?.makine !== cihazFiltre) return false;
    if (turFiltre && BILDIRIM_TURLERI.includes(turFiltre) && s.tur !== turFiltre) return false;
    if (yalnizOkunmamis && s.okundu) return false;
    return true;
  });

  const bildirimler = suzulen.map(s => {
    const c = s.cihaz ? cihazHaritasi.get(s.cihaz) : null;
    let baslikKod = null, govdeKod = null;
    try { if (s.baslik_kod) baslikKod = JSON.parse(s.baslik_kod); } catch {}
    try { if (s.govde_kod) govdeKod = JSON.parse(s.govde_kod); } catch {}
    return {
      id: s.id,
      cihaz: s.cihaz || null,
      makine: c?.makine || null,
      hesap: c?.hesap || null,
      tur: s.tur,
      durum: s.durum || null,
      baslik: kodCoz(dil, s.baslik, s.baslik_kod),
      govde: kodCoz(dil, s.govde, s.govde_kod),
      ...(baslikKod ? { baslikKod } : {}),
      ...(govdeKod ? { govdeKod } : {}),
      oturum: s.oturum || null,
      gorevId: s.gorev_id || null,
      izinId: s.izin_id || null,
      erisimId: s.erisim_id || null,
      ozetHash: s.ozet_hash || null,
      okundu: !!s.okundu,
      olusma: s.olusma,
      guncel: s.guncel,
    };
  });

  return json({
    simdi,
    okunmamis,
    bekleyenOnay,
    bildirimler,
    cihazlar: cihazSatirlari.map(c => ({ ad: c.ad, makine: c.makine || null, platform: c.platform || null, son: c.son || 0 })),
  });
}

export async function bildirimOku(env, govde) {
  const okundu = govde?.okundu === false ? 0 : 1;
  const simdi = Date.now();
  let degisen = 0;
  try {
    if (govde?.hepsi) {
      const cihaz = cihazAdi(govde.filtreCihaz || govde.cihaz);
      const tur = BILDIRIM_TURLERI.includes(govde.tur) ? govde.tur : null;
      const r = cihaz && tur
        ? await env.DB.prepare('UPDATE bildirimler SET okundu = ?, guncel = ? WHERE cihaz = ? AND tur = ? AND okundu != ?').bind(okundu, simdi, cihaz, tur, okundu).run()
        : cihaz
          ? await env.DB.prepare('UPDATE bildirimler SET okundu = ?, guncel = ? WHERE cihaz = ? AND okundu != ?').bind(okundu, simdi, cihaz, okundu).run()
          : tur
            ? await env.DB.prepare('UPDATE bildirimler SET okundu = ?, guncel = ? WHERE tur = ? AND okundu != ?').bind(okundu, simdi, tur, okundu).run()
            : await env.DB.prepare('UPDATE bildirimler SET okundu = ?, guncel = ? WHERE okundu != ?').bind(okundu, simdi, okundu).run();
      degisen = Number(r?.meta?.changes) || 0;
    } else {
      const liste = Array.isArray(govde?.idler) ? govde.idler : (govde?.id ? [govde.id] : []);
      const temiz = [...new Set(liste.map(x => String(x || '').trim()).filter(Boolean))].slice(0, 100);
      if (!temiz.length) return hata('id gerekli');
      const yer = temiz.map(() => '?').join(', ');
      const r = await env.DB.prepare(`UPDATE bildirimler SET okundu = ?, guncel = ? WHERE id IN (${yer})`)
        .bind(okundu, simdi, ...temiz).run();
      degisen = Number(r?.meta?.changes) || 0;
    }
  } catch {
    return hata('bildirim güncellenemedi', 500);
  }
  return olayli(json({ ok: true, degisen, okundu: !!okundu }), { kaynak: 'bildirim' });
}

export async function bildirimOnay(env, ctx, govde, { kaynakKim = 'masaustu' } = {}) {
  const hamKarar = String(govde?.karar || '');
  if (!['izin', 'hep', 'basla', 'onay', 'red', 'reddet'].includes(hamKarar)) return hata('hata.karar_gecersiz');
  const redMi = hamKarar === 'red' || hamKarar === 'reddet';
  const simdi = Date.now();

  let b = null;
  try {
    if (govde?.id) {
      b = await env.DB.prepare('SELECT * FROM bildirimler WHERE id = ?').bind(String(govde.id)).first();
    }
  } catch {}

  let izinId = govde?.izinId || b?.izin_id || null;
  const gorevId = govde?.gorevId || b?.gorev_id || (b?.id?.startsWith('gorev-onay:') ? b.id.slice(11) : null);
  const erisimId = govde?.erisimId || b?.erisim_id || (b?.id?.startsWith('erisim:') ? b.id.slice(7) : null);

  if (!izinId && gorevId) {
    const iz = await env.DB.prepare("SELECT id FROM izinler WHERE oturum = ? AND durum = 'bekliyor' ORDER BY olusma DESC LIMIT 1")
      .bind(`gorev-${gorevId}`).first();
    if (iz?.id) izinId = iz.id;
  }

  const niyet = govde?.niyet || govde?.imzali?.ham || null;
  const imza = govde?.imza || govde?.imzali?.imza || null;
  const mesaj = govde?.mesaj != null ? kisalt(String(govde.mesaj), 2000) : null;
  const cevap = govde?.cevaplar && typeof govde.cevaplar === 'object'
    ? kisalt(JSON.stringify(Object.fromEntries(Object.entries(govde.cevaplar).slice(0, 4).map(([k, v]) => [String(k).slice(0, 1000), String(v).slice(0, 2000)]))), 12000)
    : null;

  let islenen = false;

  if (izinId) {
    const i = await env.DB.prepare('SELECT id, oturum, cihaz, durum FROM izinler WHERE id = ?').bind(String(izinId)).first();
    if (!i) return hata('hata.izin_yok', 404);
    if (!redMi && (!niyet || !imza)) return hata('imza gerekli', 400);
    const karar = hamKarar === 'hep' ? 'hep' : (redMi ? 'red' : 'izin');
    const r = await env.DB.prepare("UPDATE izinler SET durum = ?, mesaj = ?, yanit = ?, niyet = ?, imza = ?, guncel = ? WHERE id = ? AND durum = 'bekliyor'")
      .bind(karar, mesaj, cevap, niyet, imza, simdi, izinId).run();
    if (r.meta?.changes) {
      islenen = true;
      await kaydet(env, kaynakKim, `izin_${karar}`, izinId);
      ctx?.waitUntil?.(herkeseBildir(env, { tur: 'kapat', etiket: `izin-${izinId}` }));
    }
    await bildirimDurumGuncelle(env, { id: b?.id, izinId, gorevId }, { durum: redMi ? 'reddedildi' : 'onaylandi', okundu: 1, guncel: simdi });
  }

  if (gorevId) {
    const g = await env.DB.prepare('SELECT * FROM gorevler WHERE id = ?').bind(String(gorevId)).first();
    if (!g && !islenen) return hata('görev yok', 404);
    if (g) {
      if (redMi && g.durum === 'bekliyor') {
        await env.DB.prepare("UPDATE gorevler SET durum = 'reddedildi', rapor = ?, guncel = ? WHERE id = ? AND durum = 'bekliyor'")
          .bind(mesaj || 'Kullanıcı reddetti.', simdi, gorevId).run();
        islenen = true;
      } else if (!redMi && g.durum === 'bekliyor') {
        const ekipImza = /^[0-9a-f]{64}$/.test(govde?.ekipImza || '') ? govde.ekipImza : null;
        if (!izinId && !ekipImza && govde?.durum !== 'basladi') return hata('imza gerekli', 400);
        if (ekipImza) {
          await env.DB.prepare("UPDATE gorevler SET ekip_imza = ?, olusma = ?, guncel = ? WHERE id = ? AND durum = 'bekliyor'")
            .bind(ekipImza, simdi, simdi, gorevId).run();
          islenen = true;
        }
        if (govde?.durum === 'basladi') {
          await env.DB.prepare("UPDATE gorevler SET durum = 'basladi', guncel = ? WHERE id = ? AND durum = 'bekliyor'")
            .bind(simdi, gorevId).run();
          islenen = true;
        }
      }
      await bildirimDurumGuncelle(env, { id: b?.id || `gorev-onay:${gorevId}`, gorevId }, {
        durum: redMi ? 'reddedildi' : (govde?.durum === 'basladi' ? 'basladi' : 'onaylandi'),
        okundu: 1,
        guncel: simdi,
      });
    }
  }

  if (erisimId && !islenen) {
    const e = await env.DB.prepare('SELECT * FROM erisim_istekleri WHERE id = ?').bind(String(erisimId)).first();
    if (!e) return hata('hata.istek_yok', 404);
    if (!redMi) return hata('uzak erişim onayı telefondan imzalanır', 400);
    const r = await env.DB.prepare("UPDATE erisim_istekleri SET durum = 'reddedildi', guncel = ? WHERE id = ? AND durum = 'bekliyor'")
      .bind(simdi, erisimId).run();
    if (!r.meta?.changes) return hata('hata.istek_beklemiyor', 409);
    await bildirimDurumGuncelle(env, { id: b?.id || `erisim:${erisimId}`, erisimId }, { durum: 'reddedildi', okundu: 1, guncel: simdi });
    ctx?.waitUntil?.(herkeseBildir(env, { tur: 'kapat', etiket: `erisim-${erisimId}` }));
    islenen = true;
  }

  if (!islenen && !b) return hata('onaylanacak bildirim bulunamadı', 404);
  const yeniDurum = redMi ? 'reddedildi' : (govde?.durum === 'basladi' ? 'basladi' : 'onaylandi');
  if (b) await bildirimDurumGuncelle(env, { id: b.id }, { durum: yeniDurum, okundu: 1, guncel: simdi });
  return olayli(json({ ok: true, durum: yeniDurum }), { kaynak: 'bildirim', id: b?.id || izinId || gorevId || erisimId });
}

export async function bildirimMakine(env, ctx, y, parca, url, govde, kimlik) {
  if (parca[0] !== 'bildirimler' && parca[0] !== 'bildirim') return null;
  const cihaz = kimlik?.cihaz || cihazAdi(url.searchParams.get('cihaz'));
  if (y === 'GET' && parca[0] === 'bildirimler' && parca.length === 1) return bildirimListele(env, url);
  if (y === 'POST' && (parca[0] === 'bildirim' || parca[0] === 'bildirimler') && parca.length === 2) {
    const g = await govde();
    if (parca[1] === 'oku') return bildirimOku(env, g);
    if (parca[1] === 'onay') return bildirimOnay(env, ctx, g, { kaynakKim: `makine:${cihaz || '?'}` });
  }
  return null;
}

export async function bildirimTelefon(env, ctx, t, y, parca, url, govde) {
  if (parca[0] !== 'bildirimler' && parca[0] !== 'bildirim') return null;
  if (y === 'GET' && parca[0] === 'bildirimler' && parca.length === 1) return bildirimListele(env, url);
  if (y === 'POST' && (parca[0] === 'bildirim' || parca[0] === 'bildirimler') && parca.length === 2) {
    const g = await govde();
    if (parca[1] === 'oku') return bildirimOku(env, g);
    if (parca[1] === 'onay') return bildirimOnay(env, ctx, g, { kaynakKim: `${kullaniciAl(t)}@${t.id}` });
  }
  return null;
}
