#!/usr/bin/env node
// Duman testi: `npm run duman` (masaustu). Bozuk bir değişiklik kullanıcının penceresini siyah bırakmadan yakalanır: Bridg3,
// bir deneme kopyası olarak (ayrı userData, kancasız, sessiz, --mute-audio, gizli pencere; gerçek ayar, sır ve görevlere dokunulmaz,
// çalışan Bridg3 ile tek kopya kilidi çakışmaz) iki turda açılır ve ana/duman.js denetimlerini yapar (ana süreç hazır, arayüz hazır
// sinyali, konsolda error yok, nabız, pencere siyah/boş değil). Turlar: açık (kilitsiz) ve kilitli (kilit ekranı).
// Her tur en çok 30 sn; çıkış kodu 0 (hepsi geçti) / 1; kısa rapor. Geçerse masaustu arayuz ve ana kodunun kopyası
// ~/.cihaz-koprusu-masaustu/saglam/<commit>/ altına alınır (ana/saglam.js; son 3). Yönetici her masaüstü birleştirmesinden sonra çalıştırır.
//   node duman/calistir.js [--tur tek|kilitli] [--saglam-alma]    BRIDG3_SAGLAM_DIZIN=<dizin> kopya kökünü değiştirir (deneme)

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const MASAUSTU = path.resolve(__dirname, '..');
const DEPO = path.resolve(MASAUSTU, '..');
const TUR_SINIRI_MS = 30000;

// Tur: ad, açıklama, userData'ya yazılacak kilit durumu (kilit.json), arayüzden beklenen hazır değeri.
const TURLAR = [
  { ad: 'tek', aciklama: 'kilitsiz', kilitli: false, beklenen: 'ana' },
  { ad: 'kilitli', aciklama: 'kilitli (kilit ekrani)', kilitli: true, beklenen: 'kilit' },
];

// Deneme kopyasının ortamı: kullanıcının BRIDG3_* / KOPRU_* / CLAUDE_* değişkenleri sızmaz; hiçbir yol gerçek dizinlere işaret etmez.
function ortamKur({ taban = process.env, tur, dizin }) {
  const env = {};
  for (const [k, v] of Object.entries(taban)) if (!/^(BRIDG3_|KOPRU_|CLAUDE_|ELECTRON_RUN_AS_NODE$)/.test(k)) env[k] = v;
  return { ...env,
    BRIDG3_KANCASIZ: '1',
    BRIDG3_USERDATA: path.join(dizin, 'userdata'),
    BRIDG3_DRIVE_KOK: path.join(dizin, 'sahte-drive'),
    BRIDG3_DENEME: path.join(dizin, 'adimlar.json'), // boş adım listesi: yalnız deneme kipi (ses kapalı, sessiz bildirim, arka plan kısıtı yok)
    BRIDG3_DUMAN: path.join(dizin, 'rapor.json'),
    BRIDG3_DUMAN_BEKLENEN: tur.beklenen,
    BRIDG3_SAHTE_SUNUCU: '1', // sunucu eşitlemesi yok
    KOPRU_DIZIN: path.join(dizin, 'kopru'),
    // Görsel denetim (isteğe bağlı): kare klasörü, arayüz adımları ve sahte özet aynen geçer.
    ...Object.fromEntries(['BRIDG3_DUMAN_KARE', 'BRIDG3_DUMAN_ADIM', 'BRIDG3_SAHTE_OZET'].filter(k => taban[k]).map(k => [k, taban[k]])),
    CLAUDE_CONFIG_DIR: path.join(dizin, 'claude') };
}

function turHazirla(tur, kok, fsMod = fs) {
  const dizin = fsMod.mkdtempSync(path.join(kok, `${tur.ad}-`));
  for (const a of ['userdata', 'kopru', 'claude', 'sahte-drive']) fsMod.mkdirSync(path.join(dizin, a), { recursive: true });
  fsMod.writeFileSync(path.join(dizin, 'adimlar.json'), '[]');
  // Görsel denetim tohumu: verilen klasör köprü dizinine kopyalanır (ör. cli-sohbetler/ kayıtları).
  if (process.env.BRIDG3_DUMAN_TOHUM) fsMod.cpSync?.(process.env.BRIDG3_DUMAN_TOHUM, path.join(dizin, 'kopru'), { recursive: true });
  // Bilerek konmuş kilit (ana/kilit.js PinDeposu): açılışta kilit ekranı çıkar (PIN yok: ekranda PIN oluşturulur).
  if (tur.kilitli) fsMod.writeFileSync(path.join(dizin, 'userdata', 'kilit.json'), JSON.stringify({ pinler: {}, kilitli: true }), { mode: 0o600 });
  return dizin;
}

function turCalistir(tur, { kok, electron, sinir = TUR_SINIRI_MS, fsMod = fs, baslat = spawn } = {}) {
  const dizin = turHazirla(tur, kok, fsMod);
  const env = ortamKur({ tur, dizin });
  return new Promise(coz => {
    const bas = Date.now();
    const cocuk = baslat(electron, [MASAUSTU, '--gizli', '--mute-audio'], { cwd: MASAUSTU, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let cikti = '', bitti = false, oldu = false;
    for (const s of [cocuk.stdout, cocuk.stderr]) s?.on('data', d => { cikti = (cikti + d).slice(-6000); });
    const zaman = setTimeout(() => { oldu = true; try { cocuk.kill('SIGKILL'); } catch {} }, sinir);
    const bitir = kod => {
      if (bitti) return; bitti = true; clearTimeout(zaman);
      let rapor = null;
      try { rapor = JSON.parse(fsMod.readFileSync(env.BRIDG3_DUMAN, 'utf8')); } catch {}
      const denetimler = rapor?.denetimler || [{ ad: 'surec', tamam: false, ayrinti: oldu ? `${sinir / 1000} sn sinirinda olduruldu` : `rapor yok (cikis kodu ${kod})` }];
      const tamam = !!rapor?.tamam && kod === 0 && !oldu;
      const sonSatirlar = tamam ? [] : cikti.split('\n').filter(Boolean).slice(-12);
      if (!tamam && rapor?.sonGunluk) sonSatirlar.push(`acilis.log son: ${rapor.sonGunluk}`);
      coz({ tur, tamam, sureMs: Date.now() - bas, denetimler, bellek: rapor?.bellek || null, dizin, kod, sonSatirlar });
    };
    cocuk.on('error', h => { cikti += `\n${h.message}`; bitir(-1); });
    cocuk.on('close', bitir);
  });
}

function raporMetni(sonuclar) {
  const satir = [];
  for (const s of sonuclar) {
    const b = s.bellek ? ` [ana ${s.bellek.anaMb} MB, renderer(${s.bellek.rendererSayi}) ${s.bellek.rendererMb} MB, gpu ${s.bellek.gpuMb} MB, toplam ${s.bellek.toplamMb} MB]` : '';
    satir.push(`${s.tamam ? 'GECTI' : 'KALDI'}  ${s.tur.ad.padEnd(8)} ${s.tur.aciklama} (${(s.sureMs / 1000).toFixed(1)} sn)${b}`);
    for (const d of s.denetimler) satir.push(`   ${d.tamam ? '+' : '-'} ${d.ad.padEnd(13)} ${d.ayrinti}`);
    if (!s.tamam) for (const l of s.sonSatirlar) satir.push(`   | ${l.slice(0, 200)}`);
  }
  const hepsi = sonuclar.every(s => s.tamam);
  satir.push(hepsi ? `DUMAN TESTI GECTI (${sonuclar.length}/${sonuclar.length})` : `DUMAN TESTI KALDI (${sonuclar.filter(s => s.tamam).length}/${sonuclar.length})`);
  return satir.join('\n');
}

async function main(argv = process.argv.slice(2)) {
  const turAdi = argv.includes('--tur') ? argv[argv.indexOf('--tur') + 1] : null;
  const turlar = turAdi ? TURLAR.filter(t => t.ad === turAdi) : TURLAR;
  if (!turlar.length) { console.error(`bilinmeyen tur: ${turAdi} (${TURLAR.map(t => t.ad).join(', ')})`); return 1; }
  const electron = require('electron');
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'bridg3-duman-'));
  const sonuclar = [];
  for (const t of turlar) sonuclar.push(await turCalistir(t, { kok, electron }));
  console.log(raporMetni(sonuclar));
  const gecti = sonuclar.every(s => s.tamam);
  const gectiSayi = sonuclar.filter(s => s.tamam).length;
  if (!argv.includes('--saglam-alma') && !turAdi) {
    try {
      const saglam = require('../ana/saglam');
      const saglamKok = process.env.BRIDG3_SAGLAM_DIZIN || saglam.varsayilanKok();
      if (gecti) {
        const k = saglam.kopyaAl({ depo: DEPO, kok: saglamKok, duman: { tamam: true, gecti: gectiSayi, toplam: sonuclar.length } });
        console.log(`Son saglam surum: ${k.commit} -> ${k.hedef} (tutulan: ${k.tutulan.join(', ')}${k.atilan.length ? `; silinen: ${k.atilan.join(', ')}` : ''})`);
      } else {
        saglam.dumanKaydet({ kok: saglamKok, tamam: false, gecti: gectiSayi, toplam: sonuclar.length });
      }
    } catch (h) { console.log(`UYARI: saglam kopya alinamadi: ${h.message}`); }
  }
  // Tur dizinleri (userData önbelleği dahil) bu çalıştırmanın kendi geçici klasörüdür: geçince yalnız onlar silinir; kalınca
  // inceleme için (acilis.log) bırakılır.
  if (gecti) { try { if (path.basename(kok).startsWith('bridg3-duman-')) fs.rmSync(kok, { recursive: true, force: true }); } catch {} }
  else console.log(`Tur dizinleri (acilis.log icin): ${kok}`);
  return gecti ? 0 : 1;
}

if (require.main === module) main().then(k => process.exit(k), h => { console.error(h); process.exit(1); });

module.exports = { TURLAR, ortamKur, turHazirla, turCalistir, raporMetni, main, TUR_SINIRI_MS };
