'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function dosya(dizin) { return path.join(dizin, 'havuz.json'); }
function oku(dizin) {
  try { const v = JSON.parse(fs.readFileSync(dosya(dizin), 'utf8')); return Array.isArray(v) ? v : []; }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}
function yaz(dizin, kayitlar) {
  fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
  const hedef = dosya(dizin), gecici = `${hedef}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try { fs.writeFileSync(gecici, JSON.stringify(kayitlar, null, 2) + '\n', { mode: 0o600 }); fs.renameSync(gecici, hedef); }
  catch (e) { try { fs.unlinkSync(gecici); } catch {} throw e; }
}
// Servis ve Bridg3 aynı havuz.json'u okuyup yazar: oku-değiştir-yaz kilit dizinine alınır (bayat kilit 10 sn'de düşer).
function kilitli(dizin, fn) {
  fs.mkdirSync(dizin, { recursive: true, mode: 0o700 });
  const kilit = path.join(dizin, 'havuz.json.kilit'), bitis = Date.now() + 15000;
  for (;;) {
    try { fs.mkdirSync(kilit); break; }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { if (Date.now() - fs.statSync(kilit).mtimeMs > 10000) { fs.rmdirSync(kilit); continue; } } catch {}
      if (Date.now() > bitis) throw new Error('Havuz kilidi alınamadı.');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try { return fn(); } finally { try { fs.rmdirSync(kilit); } catch {} }
}
function ekle(dizin, g, simdi = new Date().toISOString()) {
  if (!g || !String(g.baslik || '').trim() || !String(g.metin || '').trim()) throw new Error('Başlık ve metin gerekli.');
  const isciler = require('./dagitici').IS;
  if (g.kime && !isciler.includes(g.kime)) throw new Error(`İşçi şunlardan biri olmalı: ${isciler.join(', ')}.`);
  const kayit = { id: crypto.randomUUID(), baslik: String(g.baslik).trim(), metin: String(g.metin),
    ...(g.proje ? { proje: g.proje } : {}), oncelik: Math.trunc(Math.min(3, Math.max(1, Number(g.oncelik) || 1))),
    kademe: ['ucuz', 'normal', 'guclu'].includes(g.kademe) ? g.kademe : 'normal', ...(g.model ? { model: g.model } : {}),
    kime: g.kime || null, ...(g.gerekenler ? { gerekenler: g.gerekenler } : {}), durum: 'bekliyor', eklenme: simdi };
  return kilitli(dizin, () => { const l = oku(dizin); l.push(kayit); yaz(dizin, l); return kayit; });
}
function listele(dizin) { return oku(dizin); }
function sonraki(dizin) { return oku(dizin).filter(x => x.durum === 'bekliyor').sort((a, b) => b.oncelik - a.oncelik || String(a.eklenme).localeCompare(String(b.eklenme))); }
function uygula(dizin, id, durum, ek = {}) {
  if (!['bekliyor', 'gonderiliyor', 'gonderildi', 'bitti', 'hata', 'iptal'].includes(durum)) throw new Error('Havuz durumu geçersiz.');
  const l = oku(dizin), i = l.findIndex(x => x.id === id); if (i < 0) return null;
  l[i] = { ...l[i], ...ek, durum, ...(durum === 'gonderildi' ? { gonderilme: ek.gonderilme || new Date().toISOString() } : {}) };
  // Takılıp başka işçiye taşınan iş yeniden gönderilince görünürlük kaydı yeni işçiyle güncellenir ("takıldı" -> "taşındı").
  if (durum === 'gonderildi' && l[i].takilma?.durum === 'takildi' && ek.isci) l[i].takilma = { ...l[i].takilma, durum: 'tasindi', yeni: ek.isci };
  yaz(dizin, l); return l[i];
}
function isaretle(dizin, id, durum, ek = {}) { return kilitli(dizin, () => uygula(dizin, id, durum, ek)); }
// Gönderimden önce kaydı kilit içinde alır (yalnız bekliyor ise): iki tur aynı kaydı alamaz.
function gonderimeAl(dizin, id, simdi = Date.now()) {
  return kilitli(dizin, () => {
    const k = oku(dizin).find(x => x.id === id);
    if (!k || k.durum !== 'bekliyor') return null;
    return uygula(dizin, id, 'gonderiliyor', { gonderimBasladi: simdi });
  });
}
// Gönderim bitince: kayıt hâlâ gonderiliyor ise gonderildi olur ({ tamam: true }); aksi halde (iptal edildi) dokunmaz.
function gonderimiBitir(dizin, id, ek) {
  return kilitli(dizin, () => {
    const k = oku(dizin).find(x => x.id === id);
    if (k && k.durum === 'gonderiliyor') return { tamam: true, kayit: uygula(dizin, id, 'gonderildi', ek) };
    return { tamam: false, kayit: k || null };
  });
}
// Gönderim sürmediyse (geçici ret / hata) kaydı bekliyor'a döndürür; yalnız hâlâ gonderiliyor ise.
function gonderimiGeriAl(dizin, id, ek = {}) {
  return kilitli(dizin, () => {
    const k = oku(dizin).find(x => x.id === id);
    return k && k.durum === 'gonderiliyor' ? uygula(dizin, id, 'bekliyor', ek) : null;
  });
}
// Bekçi yazımı: kayıt hâlâ gonderildi ve aynı göreve bağlıysa yazar; arada bitti/taşındıysa dokunmaz (geri dönüş olmaz).
function gonderildiyseIsaretle(dizin, id, gorevId, durum, ek = {}) {
  return kilitli(dizin, () => {
    const k = oku(dizin).find(x => x.id === id);
    return k && k.durum === 'gonderildi' && k.gorevId === gorevId ? uygula(dizin, id, durum, ek) : null;
  });
}
// Süreç gönderim ortasında ölürse kayıt takılı kalmasın: bayat gonderiliyor kayıtları bekliyor'a döner.
function bayatGonderimleriAc(dizin, sureMs = 5 * 60 * 1000, simdi = Date.now()) {
  const bayat = k => k.durum === 'gonderiliyor' && simdi - (Number(k.gonderimBasladi) || 0) > sureMs;
  if (!oku(dizin).some(bayat)) return;
  kilitli(dizin, () => { for (const k of oku(dizin)) if (bayat(k)) uygula(dizin, k.id, 'bekliyor'); });
}
function geciciRetMi(hata) {
  const m = String(hata?.message || hata || '');
  return /aynı anda en çok|eşzamanlı.{0,30}(sınır|limit)|oturum sınır|session limit|tüm modeller.{0,30}sınır|Mac-Yerel bekliyor/i.test(m);
}
// Süre sınırı, kota ya da 429: işçiye özgü geçici sebep; iş bir kez başka işçiye yeniden dağıtılır. Kalıcı ret (görev ya da
// istem sorunu) yeniden dağıtılmaz.
function iscidenKaynaklananMi(rapor) {
  return /süre sınır|sure sinir|zaman aşım|time-?out|timed out|\b429\b|rate.?limit|quota|kota.{0,20}(dol|aş|bit|tüken)|too many requests/i.test(String(rapor || ''));
}
const AZAMI_TASIMA = 1;
function commitBekliyorMi(rapor) { return /EPERM|commit\s+y[oö]neticide|commit\s+edilemedi/i.test(String(rapor || '')); }
function projeDegisikligiVarMi(proje) {
  if (!proje || !fs.existsSync(proje)) return false;
  try { return !!require('child_process').execFileSync('git', ['-C', proje, 'status', '--porcelain'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return false; }
}
// onayBekliyor: görev başlatma onayında (Bridg3 kartı / telefon, bkz. gorev-onay.js) bekliyor; "bekliyor" sonucu o zaman kayda
// dokunmaz: deneme sayacı artmaz, görev yeniden kuyruğa düşmez (onay listede durur, cevap gelince görev başlar).
function gorevSonucu(dizin, gorevId, durum, rapor = '', { onayBekliyor = false, token = null, git } = {}) {
  return kilitli(dizin, () => gorevSonucuKilitsiz(dizin, gorevId, durum, rapor, { onayBekliyor, token, git }));
}
function gitCalistir(args, cwd) {
  return require('child_process').execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}
// "bitti" denetimi: dalda havuz-duzelt'e göre yeni commit yoksa ya da çalışma kopyası kirliyse sorun metni döner.
// Depo/dal okunamazsa (proje yok, havuz-duzelt yok) denetim atlanır.
function dalSorunu(proje, git = gitCalistir) {
  if (!proje || (git === gitCalistir && !fs.existsSync(proje))) return null;
  try {
    if (String(git(['status', '--porcelain'], proje) || '').trim()) return 'commit edilmemiş değişiklik var';
    if (!String(git(['log', '--oneline', 'havuz-duzelt..HEAD'], proje) || '').trim()) return 'dalda değişiklik yok';
  } catch { return null; }
  return null;
}
function gorevSonucuKilitsiz(dizin, gorevId, durum, rapor, { onayBekliyor, token, ucretli, git }) {
  const isaretle = uygula;
  const kayit = oku(dizin).find(x => x.gorevId === gorevId);
  if (!kayit) return null;
  const ucretliMi = Boolean(ucretli || /\[ücretli\]/i.test(String(rapor || '')));
  if (durum === 'bekliyor' && onayBekliyor) return kayit;
  if (durum === 'bekliyor' || (durum === 'reddedildi' && geciciRetMi(rapor))) {
    return isaretle(dizin, kayit.id, 'bekliyor', {
      gorevId: null, isci: null, deneme: Math.min(5, (Number(kayit.deneme) || 0) + 1), sonHata: String(rapor),
      ...(ucretliMi ? { ucretli: true } : {}),
    });
  }
  const neden = String(rapor || '').slice(0, 300), simdiMs = Date.now();
  // Mac-Yerel işi hiçbir koşulda başka işçiye taşınmaz (gizli/yerel iş buluta gitmemeli): süre sınırı gibi işçiden
  // kaynaklanan ret de dahil. İş "hata" olarak kalır; yönetici bölerek ya da küçülterek yeniden verir.
  if (durum === 'reddedildi' && kayit.kime === 'Mac-Yerel') {
    return isaretle(dizin, kayit.id, 'hata', { sonHata: String(rapor), takilma: { tur: 'yerel', durum: 'bitti', neden, zaman: simdiMs } });
  }
  if (durum === 'reddedildi' && iscidenKaynaklananMi(rapor) && (Number(kayit.tasinma) || 0) < AZAMI_TASIMA) {
    const { yuvaninHesabi } = require('./dagitici');
    const eski = kayit.isci || (kayit.kime && yuvaninHesabi(kayit.kime)) || null;
    const haric = [...new Set([...(kayit.haric || []), eski].filter(Boolean))];
    const sabit = kayit.kime && haric.includes(yuvaninHesabi(kayit.kime));
    return isaretle(dizin, kayit.id, 'bekliyor', {
      gorevId: null, isci: null, haric, ...(sabit ? { kime: null } : {}), tasinma: (Number(kayit.tasinma) || 0) + 1,
      sonHata: String(rapor), takilma: { tur: 'gecici', durum: 'takildi', neden, zaman: simdiMs, eski },
      ...(ucretliMi ? { ucretli: true } : {}),
    });
  }
  if (durum === 'iptal') {
    return isaretle(dizin, kayit.id, 'iptal', { takilma: { tur: 'iptal', durum: 'bitti', neden, zaman: simdiMs } });
  }
  if (durum === 'reddedildi' && commitBekliyorMi(rapor) && projeDegisikligiVarMi(kayit.proje)) {
    return isaretle(dizin, kayit.id, 'bitti', { commit: 'yonetici', rapor: String(rapor), ...(token ? { token } : {}), ...(ucretliMi ? { ucretli: true } : {}), tamamlanma: new Date().toISOString() });
  }
  if (durum === 'bitti') {
    const sorun = dalSorunu(kayit.proje, git);
    if (sorun) return isaretle(dizin, kayit.id, 'hata', { rapor: `${sorun}${rapor ? `\n${String(rapor)}` : ''}`, ...(ucretliMi ? { ucretli: true } : {}) });
  }
  if (durum === 'bitti') return isaretle(dizin, kayit.id, 'bitti', { rapor: String(rapor), ...(token ? { token } : {}), ...(ucretliMi ? { ucretli: true } : {}), tamamlanma: new Date().toISOString() });
  return isaretle(dizin, kayit.id, 'hata', { ...(rapor ? { rapor: String(rapor), sonHata: neden } : {}), takilma: { tur: 'kalici', durum: 'bitti', neden, zaman: simdiMs }, ...(ucretliMi ? { ucretli: true } : {}) });
}
async function iptal(dizin, onek, { neden = '', istemci = null } = {}) {
  if (!onek || typeof onek !== 'string') throw new Error('Havuz ID öneki gerekli.');
  const l = oku(dizin);
  const eslesenler = l.filter(x => x.id && x.id.startsWith(onek));
  if (eslesenler.length === 0) throw new Error(`Eşleşen havuz kaydı bulunamadı: ${onek}`);
  if (eslesenler.length > 1) {
    const liste = eslesenler.map(x => `${x.id.slice(0, 8)}  ${(x.durum || '').padEnd(10)}  ${x.baslik}`).join('\n');
    throw new Error(`Birden çok havuz kaydı eşleşti:\n${liste}`);
  }
  const kayit = eslesenler[0];
  const sunucuda = kayit.durum === 'gonderildi' && kayit.gorevId;
  if (sunucuda && istemci) {
    await istemci.gorevGuncelle(kayit.gorevId, 'iptal', neden || 'Havuzdan iptal edildi');
  }
  const sonuc = isaretle(dizin, kayit.id, 'iptal', neden ? { iptalNedeni: neden } : {});
  // Sunucuya ulaşılamadı: yalnız yerel işaretlendi, işçi sürüyor olabilir (çağıran kullanıcıya bildirir).
  return sunucuda && !istemci && sonuc ? { ...sonuc, sunucuYok: true } : sonuc;
}
// Havuzdan gönderilen görevin kademesi: görev kaydında kademe alanı yok (sunucu taşımıyor); aynı makinedeki
// yerel işçi (Mac-Yerel) gece penceresi kararını bu kayıttan okur. Bulunamazsa null.
function kademeBul(dizin, gorevId) {
  try { const k = oku(dizin).find(x => x.gorevId === gorevId); return k && ['ucuz', 'normal', 'guclu'].includes(k.kademe) ? k.kademe : null; } catch { return null; }
}
module.exports = { kademeBul, kilitli, dosya, oku, yaz, ekle, listele, sonraki, isaretle, gonderimeAl, gonderimiBitir, gonderimiGeriAl, gonderildiyseIsaretle, bayatGonderimleriAc, geciciRetMi, iscidenKaynaklananMi, AZAMI_TASIMA, commitBekliyorMi, projeDegisikligiVarMi, gorevSonucu, iptal };
