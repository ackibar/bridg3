// Bridg3 Android uygulamasına Firebase Cloud Messaging (HTTP v1) bildirimi, bağımlılıksız.
// FCM_HESAP (gizli): { p: proje kimliği, e: hizmet hesabı e-postası, k: PEM özel anahtar }.
// Erişim jetonu hizmet hesabı JWT'siyle alınır ve izolat ömrü boyunca (≤55 dk) yeniden kullanılır.

const kodla = new TextEncoder();
const b64url = b => btoa(typeof b === 'string' ? b : String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
let onbellek = null; // { jeton, bitis }

async function erisimJetonu(hesap) {
  if (onbellek && onbellek.bitis > Date.now()) return onbellek.jeton;
  const der = Uint8Array.from(atob(hesap.k.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
  const anahtar = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const simdi = Math.floor(Date.now() / 1000);
  const govde = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
    iss: hesap.e, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: simdi, exp: simdi + 3600,
  }))}`;
  const imza = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', anahtar, kodla.encode(govde));
  const y = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${govde}.${b64url(imza)}`,
  });
  const v = await y.json();
  if (!v.access_token) throw new Error(`FCM jetonu alınamadı: ${y.status}`);
  onbellek = { jeton: v.access_token, bitis: Date.now() + 55 * 60 * 1000 };
  return v.access_token;
}

// Tek cihaza gönderir; jeton artık geçersizse false döner. Sessiz bildirimler (veri.sessiz: telefonun seviyesine göre, push.js)
// sessiz kanaldan gider.
// Aynı etiketli bildirim telefonda yenisiyle değişir. "kapat" (bildirimi kaldır) FCM'de desteklenmez, atlanır.
export const SAAT_ONAY_IPUCU = 'Oynat: onay · İleri: ret';

export function onayBildirimiMi(veri) {
  if (!veri || typeof veri !== 'object') return false;
  return veri.tur === 'izin' && !veri.soru;
}

export function onayIpucuEkle(govde, veri) {
  const metin = String(govde || '');
  if (!onayBildirimiMi(veri) || veri?.saatOnay === false) return metin;
  if (metin.includes(SAAT_ONAY_IPUCU)) return metin;
  return metin ? `${metin} · ${SAAT_ONAY_IPUCU}` : SAAT_ONAY_IPUCU;
}

export async function fcmGonder(env, jeton, veri) {
  if (veri.tur === 'kapat') return true;
  const hesap = JSON.parse(env.FCM_HESAP);
  const sessiz = veri.sessiz ?? (veri.tur === 'yazi' || veri.tur === 'bekci'); // push.js: telefonun seviyesine göre
  const git = veri.git || (veri.oturum ? `#o/${encodeURIComponent(veri.oturum)}` : '');
  const govde = veri.saatKisa ? String(veri.govde || '') : onayIpucuEkle(veri.govde, veri);
  const onay = onayBildirimiMi(veri);
  const y = await fetch(`https://fcm.googleapis.com/v1/projects/${hesap.p}/messages:send`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await erisimJetonu(hesap)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message: {
      token: jeton,
      notification: { title: String(veri.baslik || 'Bridg3').slice(0, 200), body: govde.slice(0, 1000) },
      // kullanici: aynı telefonda iki kullanıcı varken bildirimin sahibi (dokununca o kullanıcıya geçilir, push.js).
      data: { tur: String(veri.tur || ''), etiket: String(veri.etiket || ''), git, ...(onay ? { onay: '1' } : {}), ...(veri.kullanici ? { kullanici: String(veri.kullanici) } : {}) },
      android: {
        priority: sessiz ? 'normal' : 'high', ttl: '86400s',
        notification: { channel_id: sessiz ? 'sessiz' : 'kopru', tag: String(veri.etiket || veri.tur || 'kopru').slice(0, 100), icon: 'ic_stat_bridg3', color: '#2F7BFF' },
      },
    } }),
  });
  if (y.status === 404 || (y.status === 400 && /UNREGISTERED|INVALID_ARGUMENT.*token/i.test(await y.clone().text()))) return false;
  if (!y.ok) console.log('fcm hatası', y.status, (await y.text()).slice(0, 300));
  return true;
}
