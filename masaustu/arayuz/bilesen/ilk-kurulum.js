// İlk kurulum ekranı (paketli Bridg3.app, ana/ilk-kurulum.js): köprüye katılmamış / kurulmamış makinede açılışta bir kez çıkar.
// Davet kodunu sorar (makine zaten katılmışsa sormaz); "Kur" kopru katil + kopru kur + MCP kaydını çalıştırır, çıktı satır satır akar.
// Kilit ekranıyla aynı çerçeve (kilit.css sınıfları). "Şimdi değil" ya da kurulum sonrası "Devam" ile söz çözülür ve uygulama kurulur;
// kurulum bitince servis ve yeni ayarlar için yeniden başlatma önerilir. Davet kodu yalnız ana sürece gider, ekrana geri yazılmaz.

import { esc, LOGO } from '../ortak.js';
import { t } from '/ortak/dil/dil.js';

// Hata kodu → metin: katıl/konum/davet bu ekranın, node/kur/mcp "Köprüyü kur" bölümünün sözlüğünden.
const YEREL_HATALAR = ['yerel_bulunamadi', 'yerel_kod_gecersiz', 'yerel_reddedildi', 'yerel_sure_doldu', 'yerel_kimlik_tutmadi', 'yerel_cok_deneme'];
export const hataMetni = kod => t(['katil', 'konum', 'konum_win', 'davet'].includes(kod) ? `masaustu.ilk.hata.${kod}` : String(kod).startsWith('yerel_') ? `masaustu.ilk.hata.${YEREL_HATALAR.includes(kod) ? kod : 'yerel_bulunamadi'}` : `masaustu.kurulum.hata.${kod}`);
// Adım "ad" ya da "ad:değer" gelir (ana/kurulum.js "mcp:<MCP adı>"); değer metne {ad} olarak girer.
export const adimMetni = metin => {
  const s = String(metin);
  const i = s.indexOf(':');
  const ad = i < 0 ? s : s.slice(0, i);
  const deger = i < 0 ? '' : s.slice(i + 1);
  return t(ad === 'katil' || ad === 'yerel_ara' || ad === 'yerel_bekle' ? `masaustu.ilk.adim.${ad}` : `masaustu.kurulum.adim.${ad}`, { ad: deger || 'cihaz-koprusu' });
};

// kok: tam pencere; kopru: window.kopru; d: ilkKurulumDurum(). Döner: ekran kapanınca çözülen söz.
export function ilkKurulumEkrani(kok, kopru, d) {
  return new Promise(coz => {
    const davetGerek = !d.katilmis;
    const cikti = [];
    let calisiyor = false;
    kok.innerHTML = `<div class="kilit serit-ust"></div><div class="kilit-ic" role="dialog" aria-modal="true" aria-labelledby="ilkBaslik">
      <div class="kilit-logo">${LOGO}</div>
      <h1 id="ilkBaslik">${t('masaustu.ilk.baslik')}</h1>
      <p class="ipucu" style="margin:0">${t(davetGerek ? 'masaustu.ilk.aciklama' : 'masaustu.ilk.aciklama_davetsiz')}</p>
      ${d.konumUygun ? '' : `<p class="kilit-hata">${esc(hataMetni(d.konumKod || 'konum'))}</p>`}
      <div class="kilit-dogrula" style="max-width:380px">
        ${davetGerek ? `<label class="ipucu" for="ilkDavet" style="margin:0;text-align:left">${t('masaustu.ilk.davet_etiket')}</label>
          <input id="ilkDavet" class="girdi" type="password" autocomplete="off" autocapitalize="off" spellcheck="false">
          <p class="kilit-not" style="text-align:left;margin:0" id="ilkIpucu">${esc(t('masaustu.ilk.davet_ipucu'))}</p>
          <button type="button" class="dugme-metin" id="ilkYerel" style="align-self:flex-start">${esc(t('masaustu.ilk.yerel_bagla'))}</button>` : ''}
        <p class="kilit-hata" id="ilkHata" hidden></p>
        <button type="button" class="dugme ana genis" id="ilkKur"${d.konumUygun ? '' : ' disabled'}>${t('masaustu.ilk.kur')}</button>
        <button type="button" class="dugme genis" id="ilkYenidenAc" hidden>${t('masaustu.ilk.yeniden_ac')}</button>
        <button type="button" class="dugme-metin" id="ilkSonra">${t('masaustu.ilk.sonra')}</button>
      </div>
      <pre class="kurulum-cikti" id="ilkCikti" hidden style="width:100%;max-width:520px;text-align:left"></pre></div>`;
    const $ = s => kok.querySelector(s);
    const hata = m => { const e = $('#ilkHata'); e.textContent = m || ''; e.hidden = !m; };
    const ciz = () => { const p = $('#ilkCikti'); p.hidden = !cikti.length; p.innerHTML = cikti.map(c => `<span class="${c.tur}">${esc(c.metin)}</span>`).join('\n'); p.scrollTop = p.scrollHeight; };
    const dur = () => { kok.remove(); coz(); };
    const birak = kopru.onIlkKurulumCikti(({ metin, tur }) => {
      cikti.push({ tur, metin: tur === 'adim' ? adimMetni(metin) : tur === 'hata' ? hataMetni(metin) : metin });
      ciz();
    });

    $('#ilkSonra').onclick = () => { if (!calisiyor) { birak(); dur(); } };
    // "Var olan Bridg3'üme bağla": aynı alan 6 rakamı alır (o bilgisayarda Ayarlar > Cihazlar > Cihaz ekle).
    let yerelKip = false;
    if ($('#ilkYerel')) $('#ilkYerel').onclick = () => {
      yerelKip = !yerelKip;
      const g = $('#ilkDavet');
      g.value = '';
      g.type = yerelKip ? 'text' : 'password';
      g.inputMode = yerelKip ? 'numeric' : '';
      g.maxLength = yerelKip ? 7 : 4096;
      kok.querySelector('label[for="ilkDavet"]').textContent = t(yerelKip ? 'masaustu.ilk.yerel_etiket' : 'masaustu.ilk.davet_etiket');
      $('#ilkIpucu').textContent = t(yerelKip ? 'masaustu.ilk.yerel_ipucu' : 'masaustu.ilk.davet_ipucu');
      $('#ilkYerel').textContent = t(yerelKip ? 'masaustu.ilk.davet_kullan' : 'masaustu.ilk.yerel_bagla');
      hata('');
      g.focus();
    };
    $('#ilkKur').onclick = async () => {
      if (calisiyor) return;
      const davet = davetGerek ? $('#ilkDavet').value : '';
      if (davetGerek && !davet.trim()) { hata(hataMetni('davet')); return; }
      if (yerelKip && !/^\s*\d{3}[\s-]?\d{3}\s*$/.test(davet)) { hata(t('masaustu.ilk.hata.yerel_kod_gecersiz')); return; }
      hata('');
      calisiyor = true;
      $('#ilkKur').disabled = true;
      $('#ilkKur').textContent = t('masaustu.kurulum.suruyor');
      try {
        const r = await kopru.ilkKurulumCalistir(davet);
        if ($('#ilkDavet')) $('#ilkDavet').value = '';
        if (r.tamam) {
          cikti.push({ tur: 'tamam', metin: t('masaustu.ilk.bitti') });
          $('#ilkKur').hidden = true;
          $('#ilkYenidenAc').hidden = false;
          $('#ilkSonra').textContent = t('masaustu.ilk.devam');
        } else {
          if (r.hata === 'davet') hata(t('masaustu.ilk.davet_gecersiz'));
          else if (String(r.hata || '').startsWith('yerel_')) hata(hataMetni(r.hata));
          $('#ilkKur').disabled = !d.konumUygun;
          $('#ilkKur').textContent = t('masaustu.ilk.kur');
        }
      } catch (e) {
        hata(String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
        $('#ilkKur').disabled = false;
        $('#ilkKur').textContent = t('masaustu.ilk.kur');
      }
      calisiyor = false;
      ciz();
    };
    $('#ilkYenidenAc').onclick = () => kopru.ilkKurulumYenidenAc();
    kok.dataset.hazir = 'ilk-kurulum';
    ($('#ilkDavet') || $('#ilkKur')).focus();
  });
}
