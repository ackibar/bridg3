// Ana süreç ile Drive alt süreci (drive-isci.js) arasındaki köprü. Drive yolu takılırsa yalnız alt süreç takılır:
// çağrı süre sınırını (sureMs) aşınca alt süreç sonlandırılır, bekleyen çağrılar reddedilir, sonraki çağrıda yeniden başlar.
// - Zamanlanmış (arka) işler üst üste binmez (tek) ve arka arkaya takılınca geri çekilir (1 → 2 → 5 dk); Drive düzelince sıfırlanır.
// - Alt süreç yalnız iş varken yaşar; boşta kısa süre sonra kapanır. Kullanıcıya bildirim gönderilmez.

const path = require('path');
const { fork } = require('child_process');
const { t } = require('./dil');

const GERI_CEKILME = [60 * 1000, 2 * 60 * 1000, 5 * 60 * 1000];

const hataYap = (mesaj, kod) => Object.assign(new Error(mesaj), { kod });

// o: { sureMs, geriCekilme, bostaMs, simdi, isciYolu, baslat() → alt süreç (send, on, kill)  (testte sahte) }
class DriveKopru {
  constructor({ sureMs = 20000, geriCekilme = GERI_CEKILME, bostaMs = 30000, simdi = Date.now, isciYolu = path.join(__dirname, 'drive-isci.js'), baslat } = {}) {
    Object.assign(this, { sureMs, geriCekilme, bostaMs, simdi, isciYolu });
    this.baslatici = baslat || (() => fork(this.isciYolu, [], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], windowsHide: true,
    }));
    this.alt = null; this.sayac = 0; this.bekleyen = new Map(); this.calisan = new Set();
    this.takilma = 0; this.bekleBitis = 0; this.bostaZamanlayici = null;
  }

  // Geri çekilme sürüyor mu (arka işler atlanır).
  geriCekildi() { return this.simdi() < this.bekleBitis; }

  _altSurec() {
    if (this.alt) return this.alt;
    const alt = this.baslatici();
    alt.on('message', m => this._yanit(m));
    alt.on('exit', () => { if (this.alt === alt) this._dusur(hataYap('drive worker exited', 'isci_kapandi')); });
    alt.on('error', () => { if (this.alt === alt) this._dusur(hataYap('drive worker error', 'isci_kapandi')); });
    alt.unref?.(); alt.channel?.unref?.();
    return (this.alt = alt);
  }

  // Alt süreç ölür: bekleyen çağrılar hatayla biter.
  _dusur(hata) {
    const alt = this.alt;
    this.alt = null;
    clearTimeout(this.bostaZamanlayici);
    try { alt?.kill('SIGKILL'); } catch {}
    const b = [...this.bekleyen.values()];
    this.bekleyen.clear();
    for (const x of b) { clearTimeout(x.zamanlayici); x.red(hata); }
  }

  _yanit(m) {
    const x = this.bekleyen.get(m?.id);
    if (!x) return;
    this.bekleyen.delete(m.id);
    clearTimeout(x.zamanlayici);
    this.takilma = 0; this.bekleBitis = 0; // Drive cevap verdi: normale dön.
    if (m.ok) x.tamam(m.sonuc); else x.red(hataYap(m.hata?.mesaj || 'hata', m.hata?.kod || null));
    this._bostaKur();
  }

  _bostaKur() {
    clearTimeout(this.bostaZamanlayici);
    if (this.bekleyen.size || !this.alt) return;
    this.bostaZamanlayici = setTimeout(() => { if (!this.bekleyen.size) this._dusur(hataYap('idle', 'isci_kapandi')); }, this.bostaMs);
    this.bostaZamanlayici.unref?.();
  }

  _takildi() {
    this.takilma++;
    this.bekleBitis = this.simdi() + this.geriCekilme[Math.min(this.takilma, this.geriCekilme.length) - 1];
    this._dusur(hataYap(t('masaustu.drive.hata_yavas'), 'drive_zaman_asimi'));
  }

  // op: drive-isler.js işlemi. arka: zamanlanmış iş (geri çekilmede hemen reddedilir). Döner: işin sonucu.
  cagir(op, args = {}, { sureMs = this.sureMs, arka = false } = {}) {
    if (arka && this.geriCekildi()) return Promise.reject(hataYap(t('masaustu.drive.hata_yavas'), 'drive_geri_cekilme'));
    return new Promise((tamam, red) => {
      let alt;
      try { alt = this._altSurec(); } catch (e) { red(e); return; }
      clearTimeout(this.bostaZamanlayici);
      const id = ++this.sayac;
      const zamanlayici = setTimeout(() => this._takildi(), sureMs);
      this.bekleyen.set(id, { tamam, red, zamanlayici });
      try { alt.send({ id, op, args }); } catch (e) { this.bekleyen.delete(id); clearTimeout(zamanlayici); red(e); }
    });
  }

  // Aynı adlı iş sürerken yenisi başlamaz (null döner); geri çekilmedeyken de başlamaz.
  async tek(ad, fn) {
    if (this.calisan.has(ad) || this.geriCekildi()) return null;
    this.calisan.add(ad);
    try { return await fn(); } finally { this.calisan.delete(ad); }
  }

  kapat() { this._dusur(hataYap('closed', 'isci_kapandi')); }
}

module.exports = { DriveKopru, GERI_CEKILME };
