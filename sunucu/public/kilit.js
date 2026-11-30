// Parmak izi / ekran kilidi (WebAuthn geçiş anahtarı, sunucuda doğrulanır; bkz. src/kilit.js).
// Açıksa uygulama açılırken ve 2 dakikadan uzun arka planda kaldıktan sonra kilit ekranı çıkar.
// Sunucu her isteği bellekteki onayla kabul eder: telefonun anahtarı çalınsa da parmak izi olmadan işlemez.

import { idbOku, idbYaz, api, onayYaz, BaglantiHatasi, UYGULAMA } from './depo.js';
import { simge } from './simge.js';
import { t } from './dil/dil.js';

// Bridg3 uygulamasında WebView geçiş anahtarını desteklemez: kilit Android'in kendi parmak izi
// penceresiyle telefonda açılır (window.bridg3Yerel, bkz. android/yerel/giris.js).
const yerel = () => window.bridg3Yerel;

const BEKLEME_MS = 2 * 60 * 1000;
const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlCoz = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export const kilitVarMi = async () => !!(await idbOku('kilit'));
export const kilitDestekli = () => (UYGULAMA ? !!yerel() : !!window.PublicKeyCredential);

// Kayıt: geçiş anahtarı oluşturulur, açık anahtarı sunucuya kaydedilir; sunucu ilk onayı verir.
export async function kilitKur() {
  if (UYGULAMA) { await yerel().parmakIzi(t('kilit.kur_neden')); return idbYaz('kilit', 'yerel'); }
  const m = await api('POST', '/t/kilit/meydan', { tur: 'kayit' });
  const k = await navigator.credentials.create({ publicKey: {
    challenge: b64urlCoz(m.meydan),
    rp: { name: t('kilit.webauthn_ad'), id: location.hostname },
    user: { id: b64urlCoz(m.kullanici), name: 'kopru', displayName: t('kilit.webauthn_ad') },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    timeout: 60000,
  } });
  const r = await api('POST', '/t/kilit/kayit', {
    id: b64url(k.rawId), istemci: b64url(k.response.clientDataJSON),
    acik: b64url(k.response.getPublicKey()), alg: k.response.getPublicKeyAlgorithm(),
  });
  onayYaz(r.onay);
  await idbYaz('kilit', b64url(k.rawId));
}

export async function kilitKaldir() {
  if (UYGULAMA) return idbYaz('kilit', null);
  await api('POST', '/t/kilit/kaldir');
  await idbYaz('kilit', null);
}

export async function kilitDogrula() { return dogrula(); }

// Açma ve acil işlemleri için her seferinde parmak izi: telefonun kilidi o an açık olsa bile sorulur.
// Bridg3 uygulamasında Android'in kendi penceresi; tarayıcıda kayıtlı geçiş anahtarı (sunucu yeni onay verir).
// Tarayıcıda kilit kurulu değilse sorulacak bir şey yoktur: işlem yapılmaz, kilidi kurmak istenir.
export async function parmakIziIste(neden) {
  if (UYGULAMA) {
    if (!yerel()) throw new Error(t('kilit.surum_yok'));
    await yerel().parmakIzi(neden);
    return true;
  }
  if (!(await kilitVarMi())) throw new Error(t('kilit.kurulu_degil'));
  return dogrula();
}

// Sunucunun meydan okumasını parmak iziyle imzalar; sunucu imzayı doğrulayıp onay verir.
async function dogrula() {
  if (UYGULAMA) { await yerel().parmakIzi(t('kilit.ac_neden')); return true; }
  const m = await api('POST', '/t/kilit/meydan', { tur: 'dogrula' });
  if (!m.anahtar) return true;
  const k = await navigator.credentials.get({ publicKey: {
    challenge: b64urlCoz(m.meydan), allowCredentials: [{ type: 'public-key', id: b64urlCoz(m.anahtar) }],
    userVerification: 'required', timeout: 60000,
  } });
  const r = await api('POST', '/t/kilit/dogrula', {
    id: b64url(k.rawId), istemci: b64url(k.response.clientDataJSON),
    dogrulayici: b64url(k.response.authenticatorData), imza: b64url(k.response.signature),
  });
  onayYaz(r.onay);
  return true;
}

// Kilit ekranını gösterir; doğrulanınca kapanır ve söz yerine gelir.
let acikPerde = null;
export function kilitle() {
  if (acikPerde) return acikPerde;
  const perde = document.createElement('div');
  perde.className = 'kilit-perde';
  // Düğme altta, başparmağın ve ekran altı parmak izi okuyucusunun olduğu bölgede (stil.css .kilit-alt).
  perde.innerHTML = '<div class="kilit-ust"><div class="kilit-simge">' + simge('kilit', 36) + '</div><p>' + t('kilit.kilitli') + '</p></div>'
    + '<div class="kilit-alt"><p class="ipucu" id="kilitHata"></p><button class="dugme ana buyuk">' + simge('parmak', 22) + t('kilit.kilidi_ac') + '</button></div>';
  document.body.appendChild(perde);
  acikPerde = new Promise(coz => {
    const ac = async () => {
      try { await dogrula(); perde.remove(); acikPerde = null; coz(); } catch (e) {
        perde.querySelector('#kilitHata').textContent = e instanceof BaglantiHatasi ? e.message
          : e?.name === 'NotAllowedError' ? t('kilit.iptal')
          : t('kilit.dogrulanamadi', { mesaj: e?.message || e });
      }
    };
    perde.querySelector('button').onclick = ac;
    ac(); // çoğu Android'de hemen sorulur; olmazsa düğmeyle
  });
  return acikPerde;
}

// Arka planda uzun kalınca yeniden kilitlenir.
let gizlendi = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { gizlendi = Date.now(); return; }
  if (gizlendi && Date.now() - gizlendi > BEKLEME_MS && await kilitVarMi()) kilitle();
});
