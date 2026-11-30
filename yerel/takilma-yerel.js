'use strict';

const fs = require('fs');
const path = require('path');
const { isciAdi } = require('./dagitici');

const TUR_ARALIGI_MS = 60 * 1000;

// Kayıt bu makinedeki bir köprü yuvasının işi mi? Kayıt yuvası (yuva) varsa yalnız yuva adı, yoksa hesap adı da eşleşir.
function yerelIsciMi(kayit, ayarlar) {
  const ad = kayit?.yuva || kayit?.isci || kayit?.kime;
  return (ayarlar || []).some(a => a && (a.cihaz === ad || (!kayit.yuva && isciAdi(a) === kayit.isci)));
}

// Servisin kendisinin başlatıp süreç listesinde (cocuklar, codex, gmBaslat, opencodeArka, opencode-calisan.json) izleyebildiği iş mi?
// Gemini CLI, Codex, OpenCode arka yuvaları ve terminal görev yeri evet; Bridg3 masaüstü / VS Code
// (gorev_yeri terminal değil) işleri listede görünmez, onlarda sunucunun durumuna güvenilir.
function izlenebilirMi(kayit, ayarlar) {
  const ad = kayit?.yuva || kayit?.isci || kayit?.kime;
  const a = (ayarlar || []).find(x => x && (x.cihaz === ad || (!kayit?.yuva && isciAdi(x) === kayit?.isci)));
  if (!a) return false;
  if (a.tur === 'gemini' || a.tur === 'codex' || a.tur === 'opencode' || a.tur === 'gemini-api') return true;
  return a.gorev_yeri === 'terminal';
}

const PIDSIZ_MS = 5 * 60 * 1000; // pid'i henüz yazılmamış (süreç açılıyor) girdi yalnız bu kadar süre çalışıyor sayılır
const varsayilanYasiyor = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const zamanMs = v => { const n = typeof v === 'number' ? v : Date.parse(v); return Number.isFinite(n) ? n : 0; };

// Diskteki çalışan görev kayıtları: opencode-calisan.json (OpenCode) ile codex/ klasöründeki görev başına kayıtlar
// ({ gorev, pid }). Servis yeniden başlayınca bellek listesi boşalır; süreci hâlâ yaşayan Codex işi buradan çalışıyor sayılır.
// Süreci ölmüş girdi sayılmaz; pid'siz girdi yalnız yeni ise (PIDSIZ_MS) sayılır.
function dosyadakiCalisanlar(dizinler, yasiyor = varsayilanYasiyor, simdi = Date.now()) {
  const kume = new Set();
  const say = (id, pid, zaman) => {
    if (!id) return;
    if (pid ? yasiyor(pid) : simdi - zamanMs(zaman) < PIDSIZ_MS) kume.add(id);
  };
  for (const d of dizinler || []) {
    let liste;
    try { liste = JSON.parse(fs.readFileSync(path.join(d, 'opencode-calisan.json'), 'utf8')); } catch { liste = null; }
    if (Array.isArray(liste)) for (const k of liste) say(k?.id, k?.pid, k?.baslangic);
    for (const klasor of ['codex']) {
      let dosyalar;
      try { dosyalar = fs.readdirSync(path.join(d, klasor)).filter(f => f.endsWith('.json')); } catch { continue; }
      for (const f of dosyalar) {
        let k;
        try { k = JSON.parse(fs.readFileSync(path.join(d, klasor, f), 'utf8')); } catch { continue; }
        say(k?.gorev, k?.pid, k?.zaman);
      }
    }
  }
  return kume;
}

// Dakikada bir tur kapısı (sunucu yoklaması yok): sınır dolmadıysa false, doluysa saati ilerletir ve true döner.
function turSirasi(durum, simdi = Date.now(), aralik = TUR_ARALIGI_MS) {
  if (simdi - (durum.son || 0) < aralik) return false;
  durum.son = simdi;
  return true;
}

module.exports = { yerelIsciMi, izlenebilirMi, dosyadakiCalisanlar, turSirasi, TUR_ARALIGI_MS, PIDSIZ_MS };
