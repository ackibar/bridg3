// Canlı yayın: telefonlar ve Mac servisi /canli üzerinden WebSocket ile bağlanır; sunucudaki her
// yazma işleminden sonra "değişti" haberi gider, istemciler hemen yeniler.
// Tek bir Durable Object tüm bağlantıları tutar (hibernation: boşta ücret/bellek yok).
// Kimlik, tarayıcı WebSocket'e başlık koyamadığı için Sec-WebSocket-Protocol ile gelir: "kopru, <anahtar>".
// Bağlantılar etiketlidir: "telefon:<id>", "makine:<cihaz>" (ya da ortak anahtarla "makine").
//
// Haber: { tur: 'degisti', yol, zaman, kaynak, id?, cihaz?, kim? }. Eski istemciler yalnız tur ve yola bakar;
// öbürleri ek alandır. kaynak: ne değişti (gorev, terminal, dosya_is, kutuphane, acil, erisim, kilit, olay, ...);
// id: tek bir iş/kayıt değiştiyse onun kimliği (istemci yalnız onu çeker); cihaz: haber yalnız o makineyi
// ilgilendiriyorsa adı (servis başkasınınkini süzer); kim: yazan makine (servis kendi yazdığının yankısını süzer).
// Terminal çıktısı ve dosya işinin sonucu yalnız işi başlatan telefona gider (hedefli: etiketle).

import { DurableObject } from 'cloudflare:workers';

export class Yayin extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(istek) {
    const { 0: istemci, 1: sunucu } = new WebSocketPair();
    this.ctx.acceptWebSocket(sunucu, [istek.headers.get('x-kopru-kim') || 'telefon']);
    return new Response(null, { status: 101, webSocket: istemci, headers: { 'sec-websocket-protocol': 'kopru' } });
  }

  // etiketler verilirse yalnız o bağlantılara (hedefli haber).
  async yayinla(metin, etiketler) {
    const hedef = etiketler?.length ? [...new Set(etiketler.flatMap(e => this.ctx.getWebSockets(e)))] : this.ctx.getWebSockets();
    for (const ws of hedef) {
      try { ws.send(metin); } catch {}
    }
  }

  // Süre dolumu (uzak erişim, erişim isteği, parmak izi onayı): o an gelince haber gider. Saklanır, alarm kurulur.
  async zamanla(zaman, metin, etiketler) {
    const liste = (await this.ctx.storage.get('zamanli')) || [];
    liste.push({ zaman, metin, etiketler: etiketler || null });
    liste.sort((a, b) => a.zaman - b.zaman);
    await this.ctx.storage.put('zamanli', liste.slice(0, 500));
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm == null || alarm > liste[0].zaman) await this.ctx.storage.setAlarm(liste[0].zaman);
  }

  async alarm() {
    const simdi = Date.now();
    const liste = (await this.ctx.storage.get('zamanli')) || [];
    const gelen = liste.filter(z => z.zaman <= simdi), kalan = liste.filter(z => z.zaman > simdi);
    // Aynı an için birden çok kayıt (ör. iki erişim aynı dakikada) tek habere iner.
    for (const metin of new Set(gelen.filter(z => !z.etiketler).map(z => z.metin))) await this.yayinla(metin);
    for (const z of gelen.filter(z => z.etiketler)) await this.yayinla(z.metin, z.etiketler);
    await this.ctx.storage.put('zamanli', kalan);
    if (kalan.length) await this.ctx.storage.setAlarm(kalan[0].zaman);
  }

  // İptal edilen telefonun açık bağlantıları kesilir.
  async kes(etiket) {
    for (const ws of this.ctx.getWebSockets(etiket)) { try { ws.close(4001, 'iptal'); } catch {} }
  }

  async webSocketClose(ws, kod) {
    try { ws.close(kod, 'kapandı'); } catch {}
  }
}

const nesne = env => env.YAYIN.get(env.YAYIN.idFromName('genel'));

// Yoldan haberin kaynağı (işleyici özel bir kaynak vermediyse). Telefon yolları /t/ önekini taşır.
const KAYNAKLAR = [
  [/^gorev(\/|$)|^gorevler/, 'gorev'], [/^terminal(\/|$)/, 'terminal'], [/^dosya-(is|yukle)(\/|$)/, 'dosya_is'],
  [/^kutuphane(\/|$)/, 'kutuphane'], [/^dosya(\/|$)/, 'dosya'], [/^acil(\/|$)/, 'acil'], [/^erisim(\/|$)/, 'erisim'],
  [/^kilit(\/|$)/, 'kilit'], [/^(olay|izin|mesaj|komut|oturum)(\/|$)/, 'oturum'], [/^rutin(\/|$)/, 'rutin'],
  [/^pano(\/|$)/, 'pano'], [/^(hesap|makine|cihaz|kullanici|telefon)(\/|$)/, 'ayar'], [/^bildirim(ler)?(\/|$)/, 'bildirim'],
];
export function olayKaynagi(yol) {
  const p = String(yol || '').replace(/^\/(t\/)?/, '');
  return (KAYNAKLAR.find(([d]) => d.test(p)) || [, 'diger'])[1];
}

// Haberin kendisi: eski biçim (tur, yol, zaman) korunur; kaynak her zaman, öbürleri varsa eklenir.
export function olay(yol, ek = {}) {
  const o = { tur: 'degisti', yol, zaman: Date.now(), kaynak: ek.kaynak || olayKaynagi(yol) };
  for (const k of ['id', 'cihaz', 'kim']) if (ek[k] != null) o[k] = ek[k];
  return o;
}

export function yayinla(env, veri, etiketler) {
  if (!env.YAYIN) return Promise.resolve();
  return nesne(env).yayinla(JSON.stringify(veri), etiketler).catch(() => {});
}

// Hedefli haber: yalnız verilen telefona (terminal çıktısı, dosya işi sonucu).
export const telefonaYayinla = (env, telefon, veri) => (telefon ? yayinla(env, veri, [`telefon:${telefon}`]) : Promise.resolve());

// zaman gelince haber (Durable Object alarmı). Mac sunucusunda (mac-sunucu) zamanlayıcıyla.
export function zamanliYayinla(env, zaman, veri, etiketler) {
  if (!env.YAYIN || !(zaman > Date.now())) return Promise.resolve();
  return Promise.resolve().then(() => nesne(env).zamanla(zaman, JSON.stringify(veri), etiketler)).catch(() => {});
}

// İşleyici yanıtına haberin ayrıntısını iliştirir (kaynak, id, cihaz, hedef etiketler; yok: haber gitmesin).
// index.js her başarılı yazmadan sonra bunu okur. Yanıt nesnesi değişmeden döndüğü için ek alan gerekmez.
const EKLER = new WeakMap();
export const olayli = (yanit, ek) => { EKLER.set(yanit, ek); return yanit; };
export const olayEki = yanit => EKLER.get(yanit);

// Protokol başlığından anahtarı çıkarır: "kopru, <anahtar>".
export function protokolAnahtari(istek) {
  const parca = (istek.headers.get('sec-websocket-protocol') || '').split(',').map(s => s.trim());
  return parca[0] === 'kopru' && parca[1] && !parca[1].startsWith('kapi.') ? parca[1] : null;
}

export function baglantiKes(env, kim) {
  if (!env.YAYIN) return Promise.resolve();
  return nesne(env).kes(kim).catch(() => {});
}

export function baglan(env, istek, kim) {
  const yeni = new Request(istek, { headers: new Headers(istek.headers) });
  yeni.headers.set('x-kopru-kim', kim);
  return nesne(env).fetch(yeni);
}
