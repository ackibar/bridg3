// Mac içi (aynı makinedeki yuvalar arası) görevlerin telefon özeti. Görevin kendisi sunucuya gitmez, yerel depoda durur
// (mcp/yerel-gorev.js); makine yalnız durum değişince bu uca tek özet yazar (mcp/yerel-ayna.js) ki telefon
// görevi görsün, iptal ve onay verebilsin. Kimliği "y-" ile başlar; gövdesi (metin) kırpılır, ekler ve nabız gelmez.
// Haber yalnız telefonlara gider (cihaz: 'telefon'); makine servisleri bunu kendilerine ait saymayıp atlar.

import { json, hata, cihazAdi, kullaniciAl, sahipZorunlu, kisalt, VARSAYILAN_KULLANICI } from './ortak.js';
import { bildirimYaz, bildirimDurumGuncelle } from './bildirim.js';
import { herkeseBildir } from './push.js';
import { olayli } from './yayin.js';
import { oturumSahipYaz } from './makine.js';

const DURUMLAR = ['bekliyor', 'basladi', 'bitti', 'reddedildi', 'iptal'];
const KIMLIK = /^y-[0-9a-f]{16}$/;
const KAPALI_KARAR = ['iptal', 'reddedildi']; // telefonun verdiği karar makinenin eski durumuyla ezilmez
const NABIZ_ARALIK_MS = 5 * 60000; // aynı durumda guncel en az bu kadar ilerlemeden yazılmaz (D1 yazması az)
const kaynakAl = g => (['havuz', 'rutin', 'devir'].includes(g.kaynak) ? g.kaynak : 'devir');
const kisa = (v, n) => (v == null || v === '' ? null : String(v).slice(0, n));

// Gövde: { id, kimden, gonderen, kime, baslik, metin, proje, durum, rapor, olusma, guncel, oturum, hesap, makine, sabit, neden, kullanici, kaynak, model, imzali, cihaz }
// Yazan makine (cihaz) satırın göndereni ya da alıcısı olmalı; yeni satırda ikisi de aynı makinenin yuvasıdır. Gönderen ayrı alanla (gonderen) gelir:
// özeti ilk alıcı yazarsa kimden yine gönderendir. Satırdakinden eski guncel taşıyan özet atlanır.
// Telefon iptal ettiyse (sunucuda 'iptal') makinenin eski durumu onu ezmez; yeni kayıt zaten iptalle gelebilir.
export async function yerelOzetYaz(env, govde) {
  const id = String(govde.id || ''), yazan = cihazAdi(govde.cihaz);
  if (!KIMLIK.test(id) || !yazan) return hata('yerel görev özeti geçersiz');
  const durum = String(govde.durum || '');
  if (!DURUMLAR.includes(durum)) return hata('durum geçersiz');
  const eski = await env.DB.prepare('SELECT durum, kullanici, kaynak, guncel, kimden, kime, oturum FROM gorevler WHERE id = ?').bind(id).first();
  let kimden, kime;
  if (eski) {
    if (yazan !== eski.kimden && yazan !== eski.kime) return hata('bu cihaz bu görevi yazamaz', 403);
    ({ kimden, kime } = eski);
  } else {
    kimden = cihazAdi(govde.gonderen) || cihazAdi(govde.kimden); kime = cihazAdi(govde.kime);
    if (!kimden || !kime) return hata('yerel görev özeti geçersiz');
    if (yazan !== kimden && yazan !== kime) return hata('bu cihaz bu görevi yazamaz', 403);
    const m = (await env.DB.prepare('SELECT ad, makine FROM cihazlar WHERE ad IN (?, ?)').bind(kimden, kime).all()).results;
    const mk = ad => m.find(r => r.ad === ad)?.makine;
    if (!mk(kimden) || mk(kimden) !== mk(kime)) return hata('gönderen ve alıcı aynı makinenin yuvası olmalı', 403);
  }
  const baslik = kisa(govde.baslik, 200), simdi = Date.now();
  if (!baslik) return hata('başlık gerekli');
  const metin = kisa(govde.metin, 600) || baslik, rapor = kisa(govde.rapor, 2000);
  const olusma = Number(govde.olusma) || simdi, guncel = Math.min(Number(govde.guncel) || simdi, simdi);
  const oturum = /^[\w-]{1,64}$/.test(String(govde.oturum || '')) ? govde.oturum : null;
  // Sahip: sunucudaki gorevOlustur ile aynı çözüm (tek kullanıcıda varsayılan sahip).
  const kullanici = eski ? eski.kullanici : sahipZorunlu(VARSAYILAN_KULLANICI);
  if (!eski) {
    await env.DB.prepare('INSERT INTO gorevler (id, kimden, kime, baslik, metin, proje, durum, olusma, guncel, rapor, model, hesap, makine, sabit, neden, kullanici, kaynak, oturum) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, kimden, kime, baslik, metin, kisa(govde.proje, 200), durum, olusma, guncel, rapor, kisa(govde.model, 80), kisa(govde.hesap, 80), kisa(govde.makine, 80),
        govde.sabit ? 1 : 0, kisa(govde.neden, 2000), kullanici, ['havuz', 'rutin', 'devir'].includes(govde.kaynak) ? govde.kaynak : 'devir', oturum).run();
    // İmzasız görev telefonda da onay bekler (sunucudaki gorevOlustur ile aynı bildirim).
    if (!govde.imzali && durum === 'bekliyor') {
      await bildirimYaz(env, { id: `gorev-onay:${id}`, kullanici, cihaz: kime, tur: 'onay', durum: 'bekliyor', gorevId: id,
        baslik: { k: 'push.izin.baslik_gorev', d: { kimden, kime } }, govde: `${baslik}\n${kisalt(metin, 240)}`, zaman: simdi });
    }
  } else if (KAPALI_KARAR.includes(eski.durum) && durum !== eski.durum) {
    // Telefon iptal etmiş ya da reddetmiş; makine bunu henüz görmedi. Kaydı değiştirme, makine kararı yanıttan alır.
    return olayli(json({ ok: true, durum: eski.durum }), { yok: true });
  } else if (Number(govde.guncel) && Number(govde.guncel) < eski.guncel) {
    // Sırası geçmiş özet (uçuştaki eski durum): satırı geri götürmez.
    return json({ ok: true, durum: eski.durum });
  } else if (eski.durum !== durum || rapor || (durum === 'basladi' && (guncel - eski.guncel >= NABIZ_ARALIK_MS || (oturum && oturum !== eski.oturum)))) {
    // Aynı durumda yalnız seyrek nabız (guncel en az 5 dk ilerlemiş) ve yeni oturum yazılır.
    await env.DB.prepare('UPDATE gorevler SET durum = ?, rapor = COALESCE(?, rapor), guncel = ?, model = COALESCE(?, model), oturum = COALESCE(?, oturum) WHERE id = ?')
      .bind(durum, rapor, guncel, kisa(govde.model, 80), oturum, id).run();
  }
  if (oturum && oturum !== eski?.oturum) {
    // Görevi yürüten oturum görevin sahibine bağlanır (izin bildirimleri işçi olarak gider, sunucu gorevNabiz ile aynı).
    await env.DB.prepare('UPDATE oturumlar SET kaynak = ? WHERE id = ? AND kaynak IN (\'gorev\', \'isci\', \'devir\', \'havuz\', \'rutin\')').bind(eski?.kaynak || kaynakAl(govde), oturum).run();
    await oturumSahipYaz(env, oturum, eski ? eski.kullanici : kullanici);
  }
  if (!eski || eski.durum !== durum) {
    const g = { id, kimden, kime, baslik, kullanici, kaynak: eski?.kaynak || govde.kaynak };
    if (durum === 'basladi' || durum === 'iptal') await bildirimDurumGuncelle(env, { id: `gorev-onay:${id}`, gorevId: id }, { durum, okundu: 1 });
    if (durum === 'bitti' || durum === 'reddedildi') {
      await bildirimDurumGuncelle(env, { id: `gorev-onay:${id}`, gorevId: id }, { durum, okundu: 1 });
      await bildirimYaz(env, { id: `gorev:${id}`, kullanici: kullaniciAl(g), cihaz: kime, tur: durum === 'bitti' ? 'gorev' : 'hata', durum, gorevId: id,
        baslik: { k: `push.gorev.baslik_${durum}`, d: { kime } }, govde: `${baslik}${rapor ? `\n${rapor.slice(0, 300)}` : ''}` });
    }
    if (['basladi', 'bitti', 'reddedildi'].includes(durum)) {
      await herkeseBildir(env, { tur: 'gorev', cihaz: kime, kaynak: g.kaynak || 'gorev', isci: !!(oturum || eski?.oturum), asama: durum, etiket: `gorev-${id}`,
        baslik: { k: `push.gorev.baslik_${durum}`, d: { kime } }, govde: `${baslik}${rapor && durum !== 'basladi' ? `\n${rapor.slice(0, 200)}` : ''}` });
    }
  }
  return olayli(json({ ok: true, durum: durum }), { kaynak: 'gorev', id, cihaz: 'telefon' });
}
