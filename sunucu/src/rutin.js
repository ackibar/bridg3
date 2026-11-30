// Rutinler: zamanı gelince kendiliğinden görev olan tekrarlayan işler. Telefon ve makineler yazar;
// 5 dakikalık cron (index.js scheduled) zamanı gelen açık rutinleri görev yapar.
// Sunucu imzayı yalnız saklar: makine kaydı ekip anahtarıyla (HMAC), telefon kaydı güvenilen telefonun
// imzalı niyetiyle imzalıdır. İşçi rutin görevini onaysız başlatmadan önce imzayı, görevin kayda birebir
// uyduğunu, tetiğin takvimde ve taze olduğunu kendisi doğrular (mcp/ekip.js rutinGorevDenetle).
// Zaman hesabı, kayıt biçimi ve işçi seçimi eklentiyle ortaktır (mcp/rutin-ortak.js, isci-sec.js).

import { rutinTemizle, rutinAlanlari, sonrakiZaman, oncekiZaman } from '../../mcp/rutin-ortak.js';
import { sec } from '../../mcp/isci-sec.js';
import { secimOrtami, gorevYeri } from './hesap.js';
import { json, hata, yeniId, sha256, kaydet, ayarAl } from './ortak.js';
import { kanonik, imzaDenetle, niyetTuket } from './imza.js';
import { kutuphaneListesi, kutuphaneGorunmeyenler, kutuphaneEkReddi } from './kutuphane.js';
import { herkeseBildir } from './push.js';
import { kullaniciAl, VARSAYILAN_KULLANICI } from './ortak.js';
import { yayinla } from './yayin.js';

const hex64 = s => /^[0-9a-f]{64}$/.test(String(s || ''));
const jsonOku = (s, v) => { try { return s == null ? v : JSON.parse(s); } catch { return v; } };
const ilkSatir = m => String(m || '').split('\n').map(s => s.trim()).find(Boolean)?.slice(0, 200) || '';

// Veritabanı satırı → API kaydı (JSON alanlar açılmış, bayraklar boolean).
function satirdan(s) {
  return {
    ...s, zaman: jsonOku(s.zaman, null), kutuphane: jsonOku(s.kutuphane, []), imza: jsonOku(s.imza, null),
    bildir: !!s.bildir, onay_iste: !!s.onay_iste, acik: !!s.acik, son_ozet: s.son_rapor === undefined ? undefined : ilkSatir(s.son_rapor) || null, son_rapor: undefined,
  };
}

// Doğrulama hatası (mcp/rutin-ortak.js): kodu varsa { hata, kod, d } (telefon kendi dilinde), yoksa düz metin.
const rutinHatasi = e => (/^hata\.rutin_[a-z_]+$/.test(String(e.kod)) ? hata(e.kod, 400, e.d) : hata(e.message));

const LISTE_SQL = 'SELECT r.*, g.rapor AS son_rapor FROM rutinler r LEFT JOIN gorevler g ON g.id = r.son_gorev';
async function rutinGetir(env, id) {
  const s = await env.DB.prepare(`${LISTE_SQL} WHERE r.id = ?`).bind(id).first();
  return s ? satirdan(s) : null;
}

// "otomatik" rutinde görevi alacak yuva: göndericideki seçimle aynı işlev (mcp/isci-sec.js sec), gönderen yok.
// En boş Claude hesabı; Claude hesapları doluysa (ya da uygun yuvası yoksa) Gemini. Makineyi iş sayısı ve boşluk seçer.
// Döner: { kime, ad, hesap, hesapAd, makine, neden } ya da null.
export async function otomatikIsci(env, simdi = Date.now()) {
  const s = sec({ hesap: 'otomatik' }, await secimOrtami(env, { simdi }));
  return s.hata ? null : s;
}

// Rutinden görev: alanlar kayıttan birebir kopyalanır (işçi aynısını bekler). Döner: görev kimliği ya da null.
async function rutinGorevi(env, r, tetik, elle = null, simdi = Date.now()) {
  const secim = r.kime === 'otomatik' ? await otomatikIsci(env, simdi) : null;
  const kime = secim ? secim.kime : r.kime === 'otomatik' ? null : r.kime;
  if (!kime) {
    await env.DB.prepare("UPDATE rutinler SET son_calisma = ?, son_durum = 'isci_yok', guncel = ? WHERE id = ?").bind(simdi, simdi, r.id).run();
    if (r.bildir) await herkeseBildir(env, { tur: 'rutin', etiket: `rutin-${r.id}`, baslik: { k: 'push.rutin.calismadi', d: { ad: r.ad } }, govde: { k: 'push.rutin.isci_yok' } });
    return null;
  }
  const id = yeniId(), yer = await gorevYeri(env, kime, secim || { sabit: true });
  await env.DB.batch([
    env.DB.prepare('INSERT INTO gorevler (id, kimden, kime, baslik, metin, proje, durum, olusma, guncel, kutuphane, model, efor, rutin, hesap, makine, sabit, neden, kullanici, kaynak) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, `Rutin · ${r.ad}`, kime, r.ad, r.metin, 'bekliyor', simdi, simdi, kutuphaneListesi(r.kutuphane), r.model || null, r.efor || null, JSON.stringify(elle ? { id: r.id, tetik, elle } : { id: r.id, tetik }),
        yer.hesap, yer.makine, yer.sabit, yer.neden, kullaniciAl(r), 'rutin'),
    env.DB.prepare("UPDATE rutinler SET son_calisma = ?, son_gorev = ?, son_durum = 'bekliyor', guncel = ? WHERE id = ?").bind(simdi, id, simdi, r.id),
  ]);
  // İşçi servisi canlı haberle hemen yoklar (cron isteği fetch'ten geçmediği için burada).
  await yayinla(env, { tur: 'degisti', yol: '/gorev', zaman: simdi, kaynak: 'gorev', id, cihaz: kime }).catch(() => {});
  if (r.onay_iste) await herkeseBildir(env, { tur: 'rutin', onay_iste: true, etiket: `gorev-${id}`, baslik: { k: 'push.rutin.onay_baslik', d: { ad: r.ad } }, govde: { k: 'push.rutin.onay_govde', d: { kime } } });
  return { id, kime };
}

// Cron (5 dakikada bir): zamanı gelen açık rutinler. Kaçırılan tetikler biriktirilmez: yalnız son tetik
// (oncekiZaman) bir kez çalışır. sonraki koşullu güncellenir; üst üste binen iki tur aynı rutini iki kez çalıştıramaz.
// Acil durdurma açıkken hiç görev oluşmaz; kalkınca kaçırılanların yalnız sonuncusu gelir (eskiyse onay bekler).
export async function rutinleriTetikle(env, simdi = Date.now()) {
  if ((await ayarAl(env)).acil) return 0;
  const { results } = await env.DB.prepare('SELECT * FROM rutinler WHERE acik = 1 AND (sonraki IS NULL OR sonraki <= ?)').bind(simdi).all();
  let n = 0;
  for (const s of results) {
    let r;
    try { r = { ...rutinTemizle(satirdan(s)), kullanici: s.kullanici }; } catch (e) { console.log('rutin bozuk', s.id, e.message); continue; }
    const sonraki = sonrakiZaman(r.zaman, r.saat_dilimi, simdi);
    const al = await env.DB.prepare('UPDATE rutinler SET sonraki = ? WHERE id = ? AND sonraki IS ?').bind(sonraki, s.id, s.sonraki).run();
    if (!al.meta.changes || s.sonraki == null) continue; // ilk hesap ya da başka tur aldı
    try { if (await rutinGorevi(env, r, oncekiZaman(r.zaman, r.saat_dilimi, simdi), null, simdi)) n++; }
    catch (e) { console.log('rutin görevi oluşturulamadı', s.id, e.message); }
  }
  return n;
}

// Rutin görevinin durumu değişti (index.js gorevGuncelle, telefon iptali): son_durum yazılır; bildir açıksa
// bitince "<ad> bitti" ve raporun ilk satırı gider. Döner: rutin görevi mi (genel görev bildirimi atlanır).
export async function rutinGorevDurumu(env, g, durum, rapor) {
  const v = jsonOku(g?.rutin, null);
  if (!v?.id) return false;
  const simdi = Date.now();
  await env.DB.prepare('UPDATE rutinler SET son_durum = ?, son_gorev = ?, guncel = ? WHERE id = ? AND (son_gorev IS NULL OR son_gorev = ? OR son_calisma <= ?)')
    .bind(durum, g.id, simdi, v.id, g.id, g.olusma || 0).run();
  const r = await env.DB.prepare('SELECT ad, bildir FROM rutinler WHERE id = ?').bind(v.id).first();
  if (r?.bildir && ['bitti', 'reddedildi'].includes(durum)) {
    await herkeseBildir(env, { tur: 'rutin', etiket: `gorev-${g.id}`, baslik: { k: durum === 'bitti' ? 'push.rutin.bitti' : 'push.rutin.yapilamadi', d: { ad: r.ad } }, govde: ilkSatir(rapor) || g.kime });
  }
  return true;
}

// İmza: makineden { tur: 'ekip', mac }; telefondan imzalı niyet { tur: 'rutin', islem, rutin, ozet? }.
// Telefonun niyeti burada da denetlenir (bozuk ya da başka kayda ait imza saklanmasın); asıl doğrulama işçide.
// Silme de imzalı niyet ister (telefonun imza anahtarı varsa). Niyet bir kez kullanılır (niyetTuket): aynı "şimdi
// çalıştır" ya da "sil" ikinci kez gönderilemez.
// Döner: [imza | null, hata yanıtı | null].
async function imzaAl(env, kim, g, islem, r) {
  if (!kim.telefon) {
    if (islem === 'sil') return [null, null];
    if (islem === 'calistir') return [hex64(g.imza) ? { tur: 'ekip', mac: g.imza } : null, null];
    return g.imza?.tur === 'ekip' && hex64(g.imza.mac) ? [{ tur: 'ekip', mac: g.imza.mac }, null] : [null, hata('hata.rutin_ekip_imza')];
  }
  const [imzali, h] = await imzaDenetle(env, kim.telefon, g, 'rutin');
  if (h) return [null, h];
  if (!imzali) return [null, hata('hata.rutin_imza')];
  const n = imzali.niyet;
  if (n.islem !== islem || n.rutin !== r.id) return [null, hata('hata.niyet_uyusmuyor')];
  if (islem === 'yaz' && n.ozet !== await sha256(kanonik(rutinAlanlari(r)))) return [null, hata('hata.rutin_imza_uyusmuyor')];
  const th = await niyetTuket(env, imzali);
  if (th) return [null, th];
  return [{ tur: 'telefon', niyet: n, imza: imzali.imza }, null];
}

async function yaz(env, kim, r, imza) {
  const simdi = Date.now();
  const sonraki = r.acik ? sonrakiZaman(r.zaman, r.saat_dilimi, simdi) : null;
  // Sahibi ilk yazanın kullanıcısıdır; güncelleme sahibi değiştirmez.
  await env.DB.prepare(`INSERT INTO rutinler (id, ad, metin, zaman, saat_dilimi, kime, model, efor, kutuphane, bildir, onay_iste, acik, imza, kaynak, sonraki, olusma, guncel, kullanici)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET ad = excluded.ad, metin = excluded.metin, zaman = excluded.zaman, saat_dilimi = excluded.saat_dilimi, kime = excluded.kime,
      model = excluded.model, efor = excluded.efor, kutuphane = excluded.kutuphane, bildir = excluded.bildir, onay_iste = excluded.onay_iste, acik = excluded.acik,
      imza = excluded.imza, kaynak = excluded.kaynak, sonraki = excluded.sonraki, guncel = excluded.guncel`)
    .bind(r.id, r.ad, r.metin, JSON.stringify(r.zaman), r.saat_dilimi, r.kime, r.model, r.efor, JSON.stringify(r.kutuphane), r.bildir ? 1 : 0, r.onay_iste ? 1 : 0, r.acik ? 1 : 0,
      JSON.stringify(imza), kim.kaynak, sonraki, simdi, simdi, VARSAYILAN_KULLANICI).run();
  return sonraki;
}

// kim: { kaynak: 'makine:<ad>' | '<kullanıcı>@telefon:<id>', telefon?: telefon satırı, cihaz?: makinenin yuvası }
// Tek kullanıcı: tüm rutinler ortak liste (eski kullanici sütunu saklanır, süzgeç değildir).

export async function rutinYonlendir(env, kim, y, parca, govde) {
  if (parca[0] !== 'rutin' || parca.length > 3) return null;
  const id = parca[1];
  if (y === 'GET' && parca.length === 1) {
    const { results } = await env.DB.prepare(`${LISTE_SQL} ORDER BY r.acik DESC, r.sonraki IS NULL, r.sonraki, r.ad`).all();
    return json(results.map(satirdan));
  }
  if (y === 'GET' && parca.length === 2) {
    const r = await rutinGetir(env, id);
    if (!r) return hata('hata.rutin_yok', 404);
    return json(r);
  }
  if (y !== 'POST') return null;
  const g = await govde();

  if (parca.length === 1) {
    let r;
    try { r = rutinTemizle({ ...g, id: g.id || yeniId() }); } catch (e) { return rutinHatasi(e); }
    // Kütüphane eki var olan kayıtlardan seçilir (görev ekiyle aynı kural, kutuphane.js).
    if ((await kutuphaneGorunmeyenler(env, kutuphaneListesi(r.kutuphane))).length) return kutuphaneEkReddi();
    const [imza, h] = await imzaAl(env, kim, g, 'yaz', r);
    if (h) return h;
    const sonraki = await yaz(env, kim, r, imza);
    await kaydet(env, kim.kaynak, 'rutin_yaz', { id: r.id, ad: r.ad });
    return json({ id: r.id, sonraki });
  }
  const eski = await rutinGetir(env, id);
  if (!eski) return hata('hata.rutin_yok', 404);

  // Aç/kapat: acik imzalı alanlardan biri; istek yeni hâlin imzasını taşır.
  if (parca[2] === 'acik') {
    let r;
    try { r = rutinTemizle({ ...eski, acik: !!g.acik }); } catch (e) { return rutinHatasi(e); }
    const [imza, h] = await imzaAl(env, kim, g, 'yaz', r);
    if (h) return h;
    const sonraki = await yaz(env, kim, r, imza);
    await kaydet(env, kim.kaynak, `rutin_${r.acik ? 'ac' : 'kapat'}`, id);
    return json({ ok: true, sonraki });
  }
  if (parca[2] === 'sil') {
    const [, h] = await imzaAl(env, kim, g, 'sil', eski);
    if (h) return h;
    await env.DB.prepare('DELETE FROM rutinler WHERE id = ?').bind(id).run();
    await kaydet(env, kim.kaynak, 'rutin_sil', { id, ad: eski.ad });
    return json({ ok: true });
  }
  // Şimdi çalıştır: takvim dışı tetik. İmzalıysa (telefon niyeti / ekip HMAC { rutin, tetik }) işçi bunu da
  // doğrular ve onaysız başlatabilir; imzasız görev onay bekler.
  if (parca[2] === 'calistir') {
    let r;
    try { r = { ...rutinTemizle(eski), kullanici: eski.kullanici }; } catch (e) { return rutinHatasi(e); }
    const [imza, h] = await imzaAl(env, kim, g, 'calistir', r);
    if (h) return h;
    const tetik = imza?.tur === 'telefon' ? Number(imza.niyet.zaman) : Number(g.tetik) || Date.now();
    if (!Number.isSafeInteger(tetik) || Math.abs(Date.now() - tetik) > 10 * 60 * 1000) return hata('hata.rutin_tetik');
    const gorev = await rutinGorevi(env, r, tetik, imza);
    if (!gorev) return hata('hata.isci_yok', 409);
    await kaydet(env, kim.kaynak, 'rutin_calistir', { id, gorev: gorev.id });
    return json(gorev);
  }
  return null;
}
