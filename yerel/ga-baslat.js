'use strict';
// Mac-GA yuvasında `/usr/local/bin/gemini -p "" --output-format json` başlatma, yalıtılmış ortam ve maliyet kaydı:
// kapı (kapalı varsayılan, aylık bütçe), anahtarın soketten alınması, ayrı HOME/GEMINI_CLI_HOME (~/.cihaz-koprusu-ga),
// sonuç JSON'undan token bazlı USD harcama kaydı, %80 bildirimi. Anahtar yalnız çocuk sürecin ortamında kalır;
// çıkan her metinden silinir. ~/.gemini (Gemini CLI işçisi, OAuth) dizinine ASLA dokunulmaz.

const fs = require('fs');
const { spawn } = require('child_process');
const gaIsci = require('./ga-isci');
const gaHarcama = require('./ga-harcama');
const { mt } = require('./dil');
const agac = require('./surec-agaci');

const calisanlar = new Map(); // görev kimliği → { dizin, surec, durduruldu }

// Döner: null (başlatma) ya da { komut, arglar, modelKimlik, configDizin, ortamDuzenle, bildir, gizle }.
async function hazirla({ ayar, k, bildir, ana, simdi = Date.now(), anahtarAl = gaIsci.anahtarIste, harcamaDizin, configDizin }) {
  const ret = anahtar => { bildir('hata', { sonuc: mt(ayar, anahtar) }); return null; };
  const a = ana() || {};
  if (!gaIsci.acikMi(a)) return ret('makine.ga.kapali');
  if (!(k.deneme > 0) && gaHarcama.butceDoldu(a, simdi, harcamaDizin)) return ret('makine.ga.sinir_doldu');
  const anahtar = await anahtarAl();
  if (!anahtar) return ret('makine.ga.anahtar_yok');
  const gizle = m => gaIsci.anahtariGizle(m, anahtar);
  const modelKimlik = gaIsci.modelSec(k.model, a);
  const ev = configDizin || ayar?.ga_dizin || gaIsci.CONFIG_DIZIN();
  const komut = ayar?.ga_yol || gaIsci.VARSAYILAN_YOL;
  const arglar = ['-p', '', '--output-format', 'json', '--approval-mode', 'yolo', '--model', modelKimlik];
  return {
    komut,
    arglar,
    modelKimlik,
    configDizin: ev,
    ortamDuzenle: taban => gaIsci.ortamKur(taban, anahtar, ev),
    gizle,
    bildir: (durum, ek = {}) => bildir(durum, ek.sonuc !== undefined ? { ...ek, sonuc: gizle(ek.sonuc) } : ek),
  };
}

// Görev bitince: JSON çıktısından harcama satırı ve (ay başına bir kez) %80 bildirimi. Çıktı yoksa satır yazılmaz.
function maliyetKaydet({ ayar, k, cikti, model, ana, bildirim, simdi = Date.now(), harcamaDizin }) {
  if (!cikti || typeof cikti !== 'object') return null;
  const baslik = k.baslik || String(k.metin || '').trim().split(/\r?\n/)[0].slice(0, 80);
  const satir = gaHarcama.satirOlustur({ cikti, gorevId: k.gorev || k.id, baslik, model: model || gaIsci.modelSec(k.model, ana() || {}), simdi });
  gaHarcama.ekle(satir, harcamaDizin);
  const o = gaHarcama.esikBildirimiGerekli(ana() || {}, simdi, harcamaDizin);
  if (o && bildirim) bildirim(mt(ayar, 'makine.ga.esik_baslik'), mt(ayar, 'makine.ga.esik_metin', { kullanilan: o.kullanilan.toFixed(2), sinir: o.sinir }));
  return satir;
}

// Mac-GA görevini başsız gemini süreciyle çalıştırır.
async function calistir({
  dizin, ayar, g, istem, cwd, bildir, ana = () => ({}), bildirim, gunluk = () => {},
  simdi = Date.now(), anahtarAl = gaIsci.anahtarIste, harcamaDizin, configDizin,
  spawnFn = spawn, tabanOrtam = process.env,
}) {
  const k = { id: g.id, gorev: g.id, baslik: g.baslik, metin: istem || g.metin, model: g.model, deneme: g.deneme || 0 };
  const h = await hazirla({ ayar, k, bildir, ana, simdi, anahtarAl, harcamaDizin, configDizin });
  if (!h) return null;

  fs.mkdirSync(h.configDizin, { recursive: true, mode: 0o700 });
  const ortam = h.ortamDuzenle({ ...tabanOrtam, KOPRU_DIZIN: dizin, KOPRU_GOREV: g.id });
  const surec = spawnFn(h.komut, h.arglar, { cwd, env: ortam, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32' });
  const kayit = { dizin, surec, durduruldu: false };
  calisanlar.set(g.id, kayit);
  gunluk(dizin, 'Mac-GA başladı', g.id, h.modelKimlik, 'pid', surec.pid || '-');

  surec.stdin?.on('error', () => {});
  surec.stdin?.end(String(istem || g.metin || ''));

  return new Promise(coz => {
    let stdout = '', stderr = '', bitti = false;
    surec.stdout?.on('data', d => { stdout += d; });
    surec.stderr?.on('data', d => { stderr = (stderr + d).slice(-8000); });
    const tamamla = (kod, err) => {
      if (bitti) return;
      bitti = true;
      calisanlar.delete(g.id);
      const cikti = gaHarcama.ciktiCoz(stdout);
      try { maliyetKaydet({ ayar, k, cikti, model: h.modelKimlik, ana, bildirim, simdi: Date.now(), harcamaDizin }); } catch (e) { gunluk(dizin, 'ga harcaması yazılamadı', g.id, e.message); }
      if (kayit.durduruldu) {
        h.bildir('bitti', { sonuc: 'Durduruldu.' });
        return coz({ kod, durduruldu: true, cikti });
      }
      if (err) {
        h.bildir('hata', { sonuc: err.message });
        return coz({ kod: -1, hata: err.message, cikti });
      }
      if (kod === 0) {
        const yanit = String(cikti?.response ?? stdout ?? '').trim();
        h.bildir('bitti', { sonuc: yanit.slice(0, 4000), oturum: cikti?.session_id || null });
        return coz({ kod, cikti, yanit: h.gizle(yanit) });
      }
      const hata = String(cikti?.error?.message || stderr || stdout || `çıkış kodu ${kod}`).trim();
      h.bildir('hata', { sonuc: hata.slice(0, 2000) });
      return coz({ kod, hata: h.gizle(hata), cikti });
    };
    surec.on('error', e => tamamla(-1, e));
    surec.on('close', kod => tamamla(kod, null));
  });
}

module.exports = { hazirla, maliyetKaydet, calistir, calisanlar, agaciOldur: agac.agaciOldur };
