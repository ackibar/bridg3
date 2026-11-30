// Codex (OpenAI Codex CLI, ChatGPT hesabı) işçisi: Mac-CX / Win-CX yuvasına gelen görev arka planda
// `codex exec --json -C <proje>` ile çalışır (görev akışı ajan.js'tedir).
// Codex işi bitirince cihaz-koprusu MCP aracıyla gorev_guncelle çağırır (MCP kaydı: codex-ayar.js); çağırmadan
// biterse son yanıtı rapor olur (servis.js gorevBildirici). Çalışırken ilerleme nabzı gider, görev takılı görünmez.
// Kum havuzu varsayılanı workspace-write; --dangerously-bypass-approvals-and-sandbox ve danger-full-access KULLANILMAZ.
// --json olayları (codex-cli 0.163 ile doğrulandı): thread.started { thread_id }, turn.started,
// item.started / item.completed { item: { type: agent_message | command_execution | file_change | mcp_tool_call | error … } },
// turn.completed { usage }, turn.failed { error: { message } }, error { message }.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Istemci } = require('../mcp/istemci');
const { adimNabzi, NABIZ_MS } = require('../mcp/gorev-nabiz');
const { codexBul } = require('./codex-ayar');
const agac = require('./surec-agaci');
const bekci = require('./arac-bekcisi');

const KLASOR = 'codex'; // köprü dizininde çalışan görev kayıtları (servis yeniden başlarsa yarıda kalanı bulmak için)
const KUM_HAVUZLARI = ['workspace-write', 'read-only'];
const AZAMI_ESZAMANLI = 2;
const SURE_DK = 120;
const calisanlar = new Map(); // görev kimliği → { dizin, surec, durduruldu }

// Görev metninin başına eklenen köprü kuralları (kullanıcı kararı): Codex'in kendi onay sorusu yok, sınır istemdedir.
const KURALLAR = [
  'Bridg3 / Cihaz Köprüsü görevi. Kimse ekranı izlemiyor; işi kendi başına bitir. Kurallar (KESİN):',
  '- Deploy yok (wrangler deploy, yayın, mağaza yüklemesi vb. yapma).',
  '- Canlı D1 veritabanına dokunma (wrangler d1 execute --remote dahil hiçbir D1 komutu yok).',
  '- Kanca dosyalarına dokunma: yerel/kanca.js, yerel/rapor-kanca.js ve Claude/Codex hook ayarları.',
  '- Commit yalnız kendi dalına; main\'e merge, push --force ya da başka dala commit yok.',
  '- Korumalı alan .git klasörüne yazmayı engelleyebilir (index.lock EPERM). O durumda commit için ısrar etme: değişiklikleri çalışma klasöründe bırak, testler geçiyorsa durumu "bitti" ver ve raporda "commit yöneticide" yaz; yönetici commit eder.',
  '- Korumalı alandan kaynaklanan test hataları (EPERM, 127.0.0.1 dinleyememe, uv_uptime, yerel sunucuya erişememe) işi durdurmaz: kendi değişikliğinle ilgili testler geçiyorsa commit et, bu hataları raporda ayrıca yaz. npm run duman çalıştırma, Electron/Bridg3 açma.',
  '- rm -rf kullanma; silinecekleri ~/.Trash\'e taşı. Sır ve token yazdırma.',
  `- Bitince ${require('../ortak/kimlik.cjs').mcpAdi()} MCP aracıyla gorev_guncelle çağır (durum "bitti", rapor: yapılanlar, değişen dosyalar, açık kalanlar);`,
  '  yapamıyorsan durum "reddedildi" ve nedenini yaz.',
].join('\n');

const kumHavuzu = ayar => (KUM_HAVUZLARI.includes(ayar.codex_sandbox) ? ayar.codex_sandbox : 'workspace-write');
// Görevin modeli ve eforu (masaüstü seçicisi, ortak/modeller.json listesi) önce; yoksa ayar.codex_model.
const sohbetDevam = require('./sohbet-devam');
const CODEX_LISTE = require('../ortak/modeller.json').codex;
const gecerliAd = m => typeof m === 'string' && /^[\w.-]{1,60}$/.test(m);
const modelAdi = (ayar, g = null) => (gecerliAd(g?.model) && /^(gpt|o\d|codex)/i.test(g.model) ? g.model : gecerliAd(ayar.codex_model) ? ayar.codex_model : null);
const eforAdi = g => (CODEX_LISTE.eforlar.includes(g?.efor) ? g.efor : null);

// codex exec argümanları; istem stdin'den ("-") verilir: tırnak ve "-" ile başlayan metin sorun çıkarmaz.
// Çalışma klasörü bir git worktree'siyse ortak .git dizini klasörün dışındadır; workspace-write orada index.lock
// yazamaz ve commit EPERM verir. O dizin ek yazılabilir dizin olarak verilir (yalnız workspace-write'ta anlamlı).
function ortakGitDizini(cwd, oku = fs.readFileSync) {
  try {
    const m = /^gitdir:\s*(.+)$/m.exec(oku(path.join(cwd, '.git'), 'utf8'));
    if (!m) return null;
    const ortak = path.resolve(cwd, m[1].trim(), '..', '..');
    return path.basename(ortak) === '.git' ? ortak : null;
  } catch { return null; }
}

function arglar(ayar, cwd, sonDosya, ortakGit = ortakGitDizini(cwd), g = null) {
  const a = ['exec', '--json', '-C', cwd, '-s', kumHavuzu(ayar), '--skip-git-repo-check', '--color', 'never'];
  if (ortakGit && kumHavuzu(ayar) === 'workspace-write') a.push('--add-dir', ortakGit);
  const m = modelAdi(ayar, g);
  if (m) a.push('-m', m);
  const e = eforAdi(g);
  if (e) a.push('-c', `model_reasoning_effort=${e}`);
  if (sonDosya) a.push('-o', sonDosya);
  // Aynı sohbetin sonraki mesajı: önceki Codex oturumu sürer (yerel/sohbet-devam.js). Seçenekler resume'dan önce.
  if (g?.devamOturum) a.push('resume', g.devamOturum);
  a.push('-');
  return a;
}

// Çalıştırılacak program. Windows'ta npm kurulumu codex.cmd verir; .cmd kabuk olmadan başlatılamaz (Node güvenlik
// düzeltmesi), kabukla da argüman tırnaklaması güvenilmez. Yanındaki paketin bin/codex.js'i node ile çalıştırılır.
function komutu(yol, platform = process.platform, node = process.execPath, varMi = fs.existsSync) {
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(yol)) {
    const js = path.join(path.dirname(yol), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (varMi(js)) return { komut: node, on: [js] };
  }
  return { komut: yol, on: [] };
}

const kisalt = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// Kabuk sarmalayıcısı atılır: /bin/zsh -lc "printf …" → printf …
const komutMetni = k => kisalt(String(k || '').replace(/^(\S*\/)?(ba|z)?sh -l?c\s+/, '').replace(/^"(.*)"$/s, '$1'), 120);

// Olayın ilerleme metni (telefonda "basladi" iken görünür); yoksa null.
function ilerlemeMetni(o) {
  const i = o?.item;
  if (o?.type !== 'item.started' || !i) return null;
  if (i.type === 'command_execution') return `Komut: ${komutMetni(i.command)}`;
  if (i.type === 'file_change') return `Dosya değişikliği${Array.isArray(i.changes) ? `: ${i.changes.map(c => path.basename(String(c.path || ''))).filter(Boolean).slice(0, 3).join(', ')}` : ''}`;
  if (i.type === 'mcp_tool_call') return `Araç: ${[i.server, i.tool].filter(Boolean).join('.')}`;
  if (i.type === 'web_search') return 'Web araması';
  return null;
}

// item.started olayındaki araç çağrısı { ad, arg } (döngü bekçisi için); araç değilse null.
function aracCagrisi(o) {
  const i = o?.item;
  if (o?.type !== 'item.started' || !i) return null;
  if (i.type === 'command_execution') return { ad: 'command_execution', arg: komutMetni(i.command) };
  if (i.type === 'file_change') return { ad: 'file_change', arg: Array.isArray(i.changes) ? i.changes.map(c => String(c.path || '')) : null };
  if (i.type === 'mcp_tool_call') return { ad: [i.server, i.tool].filter(Boolean).join('.'), arg: i.arguments ?? null };
  return null;
}

// Olayları özetler: { oturum, son (son yanıt), hata, basarisiz (turn.failed), kullanim, bitti }. Tek başına "error"
// olayı ölümcül sayılmaz (Codex yeniden bağlanırken de yazar); çıkış kodu ve turn.failed belirler.
function olayIsle(ozet, o) {
  if (!o || typeof o !== 'object') return ozet;
  if (o.type === 'thread.started' && o.thread_id) ozet.oturum = o.thread_id;
  else if (o.type === 'item.completed' && o.item?.type === 'agent_message' && o.item.text) ozet.son = String(o.item.text);
  else if (o.type === 'turn.completed') { ozet.kullanim = o.usage || null; ozet.bitti = true; }
  else if (o.type === 'turn.failed') { ozet.hata = hataMetni(o.error?.message); ozet.basarisiz = true; }
  else if (o.type === 'error' && !ozet.hata) ozet.hata = hataMetni(o.message);
  return ozet;
}

// Hata iletisi çoğu zaman iç içe JSON'dur ({"type":"error","error":{"message":"…"}}): okunur kısmı alınır.
function hataMetni(m) {
  const s = String(m || '');
  try { const j = JSON.parse(s); return String(j?.error?.message || j?.message || s); } catch { return s; }
}

const yollar = (dizin, id) => { const k = path.join(dizin, KLASOR), a = String(id).replace(/[^\w-]/g, ''); return { klasor: k, kayit: path.join(k, `${a}.json`), son: path.join(k, `${a}.son.txt`) }; };
const sil = f => { try { fs.unlinkSync(f); } catch {} };
const yasiyor = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// Görevi başlatır. bildir: servis.js gorevBildirici ('calisiyor' | 'bitti' { sonuc } | hata { sonuc }).
// o: { dizin, ayar, g, istem, cwd, bildir, gunluk, istemci?, calistir? (spawn), simdi? }
function baslat({ dizin, ayar, g, istem, cwd, bildir, gunluk = () => {}, istemci, calistir = spawn, oldurmeMs = agac.OLDURME_BEKLEME_MS, kapanisMs = agac.KAPANIS_BEKLEME_MS }) {
  if (calisanlar.size >= AZAMI_ESZAMANLI) return bildir('hata', { sonuc: `Codex işçisinde aynı anda en çok ${AZAMI_ESZAMANLI} görev çalışır; görevi sonra yeniden gönder.` });
  const yol = codexBul(ayar);
  if (!yol) return bildir('hata', { sonuc: 'codex bulunamadı (ayar.codex_yol ya da PATH). Kurulum: npm i -g @openai/codex, sonra codex login.' });
  const y = yollar(dizin, g.id);
  fs.mkdirSync(y.klasor, { recursive: true, mode: 0o700 });
  sil(y.son);
  const { komut, on } = komutu(yol);
  // KOPRU_GOREV: MCP'deki alt görev kapısı (mcp/alt-gorev.js) bu oturumu başsız görev olarak tanır (config.toml env_vars).
  const ortam = { ...process.env, KOPRU_DIZIN: dizin, NO_COLOR: '1', ...(g?.id ? { KOPRU_GOREV: String(g.id) } : {}) };
  delete ortam.CLAUDE_CONFIG_DIR;
  require('../ortak/cli-ortam.cjs').tokenlariSil(ortam); // Kural E5: giriş tokenı ortamla geçmez
  const devamOturum = sohbetDevam.oturumu(dizin, g, 'codex');
  // Codex araç/MCP alt süreçleri açar: kendi süreç grubunda başlar, durdurmada grup öldürülür (surec-agaci.js).
  const grup = agac.grupMu(calistir, spawn);
  const surec = agac.grupla(calistir(komut, [...on, ...arglar(ayar, cwd, y.son, undefined, devamOturum ? { ...g, devamOturum } : g)], { cwd, env: ortam, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, ...agac.grupSecenegi(grup) }), grup);
  const c = { dizin, surec, durduruldu: false, oldurmeMs };
  calisanlar.set(g.id, c);
  try { fs.writeFileSync(y.kayit, JSON.stringify({ gorev: g.id, pid: surec.pid || null, cwd, zaman: Date.now() }), { mode: 0o600 }); } catch {}
  surec.stdin.on('error', () => {});
  surec.stdin.end(`${KURALLAR}\n\n${istem}`);
  gunluk(dizin, 'codex başladı', g.id, cwd, 'pid', surec.pid || '-');
  bildir('calisiyor', {});

  const ist = istemci || new Istemci(ayar, dizin);
  const model = modelAdi(ayar, g); // gerçek model (arayüz satırı); yoksa codex'in kendi varsayılanı bilinmediği için yazılmaz
  if (model) ist.gorevModeli?.(g.id, model)?.catch?.(() => {});
  const nabiz = adimNabzi(ilerleme => ist.gorevNabiz(g.id, ilerleme, null), { yedek: NABIZ_MS });
  const ozet = {};
  const dongu = new bekci.DonguBekcisi();
  let tampon = '', hata = '';
  surec.stdout.on('data', parca => {
    tampon += parca;
    let i;
    while ((i = tampon.indexOf('\n')) >= 0) {
      const satir = tampon.slice(0, i); tampon = tampon.slice(i + 1);
      let o;
      try { o = JSON.parse(satir); } catch { continue; }
      olayIsle(ozet, o);
      if (o.type === 'thread.started' && o.thread_id) sohbetDevam.kaydet(dizin, g.id, 'codex', o.thread_id);
      const m = ilerlemeMetni(o);
      if (m) nabiz.adim(m);
      const a = aracCagrisi(o);
      const d = a ? dongu.kaydet(a.ad, a.arg) : null;
      if (d?.dongu && !c.dongu) { c.dongu = bekci.DONGU_MESAJI(d.arac, d.sayi); agac.surecDurdur(surec, oldurmeMs); }
    }
  });
  surec.stderr.on('data', p => { hata = (hata + p).slice(-4000); });
  const sure = setTimeout(() => { c.zamanAsimi = true; agac.surecDurdur(surec, oldurmeMs); }, (Number(ayar.codex_sure_dk) || SURE_DK) * 60000);
  sure.unref?.();
  let kapandi = false;
  const kapat = kod => {
    if (kapandi) return;
    kapandi = true;
    clearTimeout(sure);
    kapanisTemizle();
    if (grup) agac.agaciOldur(surec, 'SIGKILL'); // ana süreç bittikten sonra kalan alt süreçler
    nabiz.dur();
    calisanlar.delete(g.id);
    let son = ozet.son || '';
    try { son = fs.readFileSync(y.son, 'utf8').trim() || son; } catch {}
    sil(y.kayit); sil(y.son);
    gunluk(dizin, 'codex bitti', g.id, 'kod', kod);
    if (c.durduruldu) return bildir('hata', { sonuc: 'Codex oturumu durduruldu (acil durdurma).' });
    if (c.dongu) return bildir('hata', { sonuc: `Codex: ${c.dongu}` });
    if (c.zamanAsimi) return bildir('hata', { sonuc: `Codex ${Number(ayar.codex_sure_dk) || SURE_DK} dakikada bitmedi, durduruldu.${son ? ` Son yanıt: ${kisalt(son, 600)}` : ''}` });
    if (kod === 0 && !ozet.basarisiz) return bildir('bitti', { sonuc: son || 'Codex bitti (yanıt yok).', token: require('./havuz-token').kayit(ozet.kullanim, 'codex') });
    return bildir('hata', { sonuc: kisalt(ozet.hata || hata || `codex çıkış kodu ${kod}`, 2000) });
  };
  surec.on('error', e => { hata = e.message; kapat(-1); });
  surec.on('close', kapat);
  const kapanisTemizle = agac.kapanisBekle(surec, kapat, kapanisMs);
  return c;
}

// Acil durdurma: bu köprü dizininin Codex oturumları durur (rapor "durduruldu").
function durdur(dizin) {
  for (const c of calisanlar.values()) if (c.dizin === dizin) { c.durduruldu = true; agac.surecDurdur(c.surec, c.oldurmeMs); }
}

// Servis yeniden başladıysa önceki servisin Codex oturumları: süreç yaşıyorsa beklenir (Codex raporu MCP ile kendisi
// yazar); ölmüşse görev hâlâ "basladi" ise reddedilir (çıktıyı izleyen yok, sonuç bilinmiyor) ve kayıt silinir.
async function yarimKalanlar(dizin, ist, gunluk = () => {}, { yasar = yasiyor } = {}) {
  const k = path.join(dizin, KLASOR);
  let l = [];
  try { l = fs.readdirSync(k).filter(f => f.endsWith('.json')); } catch { return; }
  for (const f of l) {
    let kayit;
    try { kayit = JSON.parse(fs.readFileSync(path.join(k, f), 'utf8')); } catch { sil(path.join(k, f)); continue; }
    if (!kayit?.gorev || calisanlar.has(kayit.gorev) || (kayit.pid && yasar(kayit.pid))) continue;
    const y = yollar(dizin, kayit.gorev);
    try {
      const g = await ist.gorev(kayit.gorev).catch(e => (/görev yok/.test(e.message) ? { durum: 'yok' } : null));
      if (!g) continue; // ağ hatası: sonraki turda
      if (g.durum === 'basladi') {
        await ist.gorevGuncelle(kayit.gorev, 'reddedildi', 'Codex oturumu servis yeniden başlarken yarıda kaldı; diskte yarım değişiklik olabilir. Görevi yeniden gönder.');
        gunluk(dizin, 'yarıda kalan codex görevi kapatıldı', kayit.gorev);
      }
      sil(y.kayit); sil(y.son);
    } catch (e) { gunluk(dizin, 'codex görevi kapatılamadı', kayit.gorev, e.message); }
  }
}

module.exports = { ortakGitDizini, KURALLAR, KUM_HAVUZLARI, AZAMI_ESZAMANLI, arglar, kumHavuzu, modelAdi, eforAdi, komutu, komutMetni, ilerlemeMetni, aracCagrisi, olayIsle, hataMetni, baslat, durdur, yarimKalanlar, calisanlar };
