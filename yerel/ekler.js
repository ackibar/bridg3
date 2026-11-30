// Telefondan gelen ekleri (referans görsel, PDF) Mac'e indirir ve Claude'a verilecek
// metne dönüştürür. kanca.js (mesaj teslimi) ve servis.js (yeni/sürdürülen oturum) kullanır.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { erisimBasliklari } = require('../mcp/istemci');
// Köprü klasör adları ortak/kimlik.cjs'ten (bizim kurulumda bugünküyle aynı; kendi kurulumu paketinde ayrı kök).
const KIMLIK = require('../ortak/kimlik.cjs');

// Telefonun yükleyebildiği türler (bkz. sunucu EK_TURLERI): uzantı içerikten belirlenir.
function uzanti(b) {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return '.jpg';
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return '.webp';
  if (b.subarray(0, 4).toString('latin1') === 'GIF8') return '.gif';
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return '.pdf';
  return '.bin';
}

async function ekleriIndir(ayar, ekler) {
  if (!ekler?.length) return [];
  if (!ayar?.sunucu) throw new Error('ayar.sunucu yok: ekler indirilemez');
  const klasor = path.join(ayar.gelen || KIMLIK.gelenKlasoru(), 'telefon');
  fs.mkdirSync(klasor, { recursive: true, mode: 0o700 });
  const yollar = [];
  for (const e of ekler) {
    // Kimlik sunucudan gelir: klasör dışına çıkan yol üretemesin. Ad imzalı olmadığı için hiç
    // kullanılmaz (Claude'a giden metne talimat sokulamasın); dosya adı kimlik + içerikten uzantı.
    if (!/^[\w-]{1,64}$/.test(String(e?.id || ''))) continue;
    const y = await fetch(`${ayar.sunucu.replace(/\/+$/, '')}/ek/${encodeURIComponent(e.id)}`, {
      headers: { authorization: `Bearer ${ayar.anahtar}`, ...erisimBasliklari(ayar) }, signal: AbortSignal.timeout(60000),
    }).catch(() => null);
    if (!y?.ok) continue;
    const veri = Buffer.from(await y.arrayBuffer());
    // İmzalı niyetteki özet tutmazsa (sunucu içeriği değiştirdiyse) ek kullanılmaz.
    if (e.ozet && crypto.createHash('sha256').update(veri).digest('hex') !== e.ozet) continue;
    const hedef = path.join(klasor, `${e.id}${uzanti(veri)}`);
    if (!fs.existsSync(hedef)) fs.writeFileSync(hedef, veri, { mode: 0o600, flag: 'wx' });
    yollar.push(hedef);
  }
  return yollar;
}

function ekMetni(yollar) {
  if (!yollar?.length) return '';
  return `\n\nKullanıcı telefondan referans ekledi; Read aracıyla aç ve dikkate al:\n${yollar.map(y => `- ${y}`).join('\n')}`;
}

module.exports = { ekleriIndir, ekMetni };
