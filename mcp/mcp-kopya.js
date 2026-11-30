// MCP sunucusunun köprü dizinine kopyası (<köprü dizini>/mcp/). Claude oturumları bu kopyayı
// çalıştırır; `kopru kur`, masaüstü kurulumu ve servis (açılışta + 30 dakikada bir) tazeler.
// Böylece depo güncellenince MCP yeni kodla çalışır.
// Bağımlılıksız; kaynak depodaki mcp/ dizinidir (VS Code eklentisi kaldırıldı).

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// mcp.js, mcp-chrome.js ve require edilen yerel modüller (kaynak: mcp/ dizini).
const MCP_DOSYALARI = ['kok.js', 'mcp.js', 'mcp-chrome.js', 'dosya-adi.js', 'istemci.js', 'ekip.js', 'isci-sec.js', 'rutin-ortak.js', 'rapor-ozet.js', 'yerel-gorev.js', 'yerel-ayna.js', 'alt-gorev.js'];
const TAZELE_MS = 30 * 60 * 1000;

const ozet = b => crypto.createHash('sha256').update(b).digest('hex');
const okuVarsa = f => { try { return fs.readFileSync(f); } catch { return null; } };

// Kaynakla içeriği farklı (ya da eksik) hedef dosyaları atomik yazar: aynı dizinde geçici dosya +
// rename, yarım dosya kalmaz. Aynı olanlara dokunulmaz. Döner: değişen dosya adları.
function mcpTazele(kopruDizini, kaynakKok = __dirname) {
  const hedef = path.join(kopruDizini, 'mcp');
  const degisen = [];
  for (const f of MCP_DOSYALARI) {
    const yeni = fs.readFileSync(path.join(kaynakKok, f));
    const hedefDosya = path.join(hedef, f);
    const eski = okuVarsa(hedefDosya);
    if (eski && ozet(eski) === ozet(yeni)) continue;
    fs.mkdirSync(hedef, { recursive: true, mode: 0o700 });
    const gecici = `${hedefDosya}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(gecici, yeni);
      fs.renameSync(gecici, hedefDosya);
    } catch (e) {
      fs.rmSync(gecici, { force: true });
      throw e;
    }
    degisen.push(f);
  }
  return degisen;
}

// Servis için: hemen bir tur, sonra her `aralik` ms'de bir; her köprü dizini ayrı denenir, hata turu
// bozmaz. `zamanlayici` denemelerde sahte saat verilebilsin diye parametre.
function mcpZamanla({ dizinler, kaynakKok = __dirname, gunluk = () => {}, aralik = TAZELE_MS, zamanlayici = setInterval }) {
  const tur = () => {
    for (const d of dizinler) {
      try {
        const degisen = mcpTazele(d, kaynakKok);
        if (degisen.length) gunluk(d, 'mcp güncellendi:', degisen.join(', '));
      } catch (e) { gunluk(d, 'mcp güncellenemedi:', e.message); }
    }
  };
  tur();
  const t = zamanlayici(tur, aralik);
  t?.unref?.();
  return t;
}

module.exports = { MCP_DOSYALARI, TAZELE_MS, mcpTazele, mcpZamanla };
