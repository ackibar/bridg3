// Görev gönderme (#gorev): işi bir hesaba verirsin ("Otomatik", "Hesap 1", "Ek hesap", "Gemini", "Codex"); makineyi seçim
// belirler (yetenek, proje klasörünün yeri, boşluk) ya da sen sabitlersin (hesap.js hesapSecici, sunucu /t/sec).
// Görev seçilen yuvanın Köprü panelinde onaya düşer; durum değişince telefona bildirim gelir.

import { api, esc, proje, toast } from './depo.js';
import { geriDugmesi } from './simge.js';
import { ekAraclari } from './ekleme.js';
import { kutuphaneSecici } from './kutuphane.js';
import { modelSecenek, eforSecenek, klasorEtiketi } from './ekranlar.js';
import { hesapSecici, yuvaBilgisi, yuvaMetni, yuvaEtiketi, hesapAdi, secimHatasi } from './hesap.js';
import { t } from './dil/dil.js';

const bosProje = () => t('gorev.bos_proje');

// Görevin gerektirdikleri (mcp/istemci.js GEREKENLER ile aynı adlar); işçide yoksa görevi oraya gönderme.
const GEREKENLER = [['premiere', 'Premiere'], ['ame', 'Media Encoder'], ['after-effects', 'After Effects'], ['resolve', 'DaVinci Resolve'], ['ffmpeg', 'ffmpeg'], ['whisper', 'whisper'], ['gpu', 'GPU']];

const kimdenSecenek = (d, secili) => (d?.cihazlar || []).map(c => `<option value="${esc(c.ad)}" ${c.ad === secili ? 'selected' : ''}>${esc(yuvaMetni(d, c.ad))}${c.cevrimici ? '' : t('gorev.cevrimdisi')}</option>`).join('');
// Canlı yenilemede yalnız bunlar değişince çizilir (makine çevrimiçi/dışı, yuva hesabı, hesap adı).
const cihazImzasi = d => JSON.stringify([(d?.cihazlar || []).map(c => [c.ad, !!c.cevrimici]), d?.yuvalar || null, (d?.hesaplar || []).map(h => [h.id, h.ad])]);

export function gorevEkrani(kok, u) {
  // Doğrudan açıldıysa (yenileme, bildirim) cihaz listesi henüz gelmemiştir: gelince yeniden çizilir.
  if (!u.durum) { kok.innerHTML = `<p class="bos">${t('ortak.yukleniyor')}</p>`; return { durumGeldi: () => u.git(location.hash) }; }
  const cihazlar = u.durum.cihazlar || [];
  // Gönderen: sonuç dosyaları ona döner. Varsayılan ilk çevrimiçi Claude yuvası (alfabede ilk: Mac).
  const claude = cihazlar.filter(c => !['gemini', 'codex'].includes(yuvaBilgisi(u.durum, c.ad).hesapId));
  const ilk = (claude.find(c => c.cevrimici) || cihazlar[0])?.ad;
  kok.innerHTML = `
    <div class="ust">${geriDugmesi()}<h1>${t('gorev.baslik')}</h1></div>
    <label>${t('yeni.hesap')}</label>
    <div id="hesapKutu"></div>
    <label for="proje">${t('gorev.proje')}</label>
    <select id="proje"><option value="">${bosProje()}</option></select>
    <label for="gBaslik">${t('gorev.gorev_basligi')}</label>
    <input id="gBaslik" maxlength="200" placeholder="${esc(t('gorev.kisa_baslik'))}">
    <label for="gMetin">${t('gorev.metin')}</label>
    <textarea id="gMetin" rows="5" placeholder="${esc(t('gorev.metin_ipucu'))}"></textarea>
    <div class="satir bosluk arac-dugmeler yazili" id="araclar"></div>
    <div class="ek-liste" id="ekListe" hidden></div>
    <label for="gModel">${t('yeni.model')}</label><select id="gModel">${modelSecenek()}</select>
    <label for="gEfor">${t('yeni.efor')}</label><select id="gEfor">${eforSecenek()}</select>
    <details id="gerekAc"><summary>${t('gorev.gerekenler')}</summary><p class="ipucu">${t('gorev.gerekenler_ipucu')}</p>${GEREKENLER.map(([k, ad]) => `<label class="secim"><input type="checkbox" data-gerek="${k}"><span>${ad}</span></label>`).join('')}</details>
    <details id="kutupAc"><summary>${t('yeni.kutuphaneden')}</summary><div id="kutupKutu"></div></details>
    <details id="kimdenAc"><summary>${t('gorev.gonderen')} <span id="kimdenOzet" class="rozetler">${yuvaEtiketi(u.durum, ilk)}</span></summary>
      <p class="ipucu">${t('gorev.gonderen_ipucu')}</p>
      <select id="kimden">${kimdenSecenek(u.durum, ilk)}</select></details>
    <p class="ipucu">${t('gorev.ipucu')}</p>
    <button class="dugme ana buyuk genis-dugme" id="gonder">${t('gorev.gonder')}</button>`;
  kok.querySelector('.geri').onclick = () => u.git('');
  const projeSec = kok.querySelector('#proje'), kimden = kok.querySelector('#kimden');
  const gerekenler = () => [...kok.querySelectorAll('[data-gerek]:checked')].map(x => x.dataset.gerek);
  const secici = hesapSecici(kok.querySelector('#hesapKutu'), u, { baglam: () => ({ proje: projeSec.value || undefined, gerekenler: gerekenler() }), degisti: () => projeler() });
  // Projeler: seçili hesabın açık olduğu makinelerde oturum açılmış klasörler (makine adıyla).
  let yukleme = 0;
  async function projeler() {
    const n = ++yukleme, onceki = projeSec.value, yuvalar = secici.yuvalar();
    const listeler = await Promise.all(yuvalar.map(y => api('GET', `/t/klasorler?cihaz=${encodeURIComponent(y)}`).then(l => l.map(k => [k, yuvaBilgisi(u.durum, y).makine])).catch(() => [])));
    if (n !== yukleme) return;
    const harita = new Map();
    for (const [k, m] of listeler.flat()) harita.set(k, [...new Set([...(harita.get(k) || []), m])]);
    const coklu = new Set(yuvalar.map(y => yuvaBilgisi(u.durum, y).makine)).size > 1;
    projeSec.innerHTML = `<option value="">${bosProje()}</option>` + [...harita].map(([k, m]) => `<option value="${esc(k)}" title="${esc(k)}" ${k === onceki ? 'selected' : ''}>${esc(klasorEtiketi(k, coklu ? m.join(', ') : ''))}</option>`).join('');
  }
  projeSec.onchange = () => secici.yenile();
  kok.querySelectorAll('[data-gerek]').forEach(x => x.onchange = () => secici.yenile());
  kimden.onchange = () => { kok.querySelector('#kimdenOzet').innerHTML = yuvaEtiketi(u.durum, kimden.value); };
  projeler();
  ekAraclari(kok.querySelector('#araclar'), kok.querySelector('#ekListe'), kok.querySelector('#gMetin'));
  let kutup = null;
  kok.querySelector('#kutupAc').ontoggle = e => { if (e.target.open && !kutup) kutup = kutuphaneSecici(kok.querySelector('#kutupKutu')); };
  kok.querySelector('#gonder').onclick = async () => {
    const baslik = kok.querySelector('#gBaslik').value.trim(), metin = kok.querySelector('#gMetin').value.trim();
    if (!baslik || !metin) return toast(t('gorev.gerekli'));
    const s = await secici.sonuc();
    if (!s || s.hata) return toast(secimHatasi(s) || t('yeni.uygun_hesap_yok'));
    if (s.kime === kimden.value) return toast(t('gorev.kendisi', { yuva: yuvaMetni(u.durum, s.kime) }));
    const g = { kimden: kimden.value, kime: s.kime, proje: projeSec.value || undefined, baslik, metin, kutuphane: kutup?.secili(),
      model: kok.querySelector('#gModel').value || undefined, efor: kok.querySelector('#gEfor').value || undefined, gerekenler: gerekenler(),
      hesap: s.hesap, makine: s.makine, sabit: s.sabit ? 1 : 0, neden: s.neden, nedenler: s.nedenler };
    try { await api('POST', '/t/gorev', g); toast(t('gorev.gonderildi', { hesap: hesapAdi(s.hesapAd), makine: s.makine })); u.git(''); } catch (e) { toast(e.message); }
  };
  // Canlı: makine çevrimiçi/dışı olunca ya da yuva/hesap değişince gönderen listesi ve hesap seçimi yenilenir;
  // yazılan başlık, metin ve seçimler korunur.
  let imza = cihazImzasi(u.durum);
  return { durumGeldi: () => {
    const y = cihazImzasi(u.durum);
    if (y === imza) return;
    imza = y;
    const secili = kimden.value;
    kimden.innerHTML = kimdenSecenek(u.durum, secili);
    kok.querySelector('#kimdenOzet').innerHTML = yuvaEtiketi(u.durum, kimden.value);
    secici.tazele();
    projeler();
  } };
}
