// Drive alt sürecinin girişi (drive-kopru.js fork eder): { id, op, args } alır, { id, ok, sonuc | hata } döner.
// Boştayken yalnız mesaj bekler; ana süreç kapanınca ya da kanal kopunca çıkar. İşlerin kendisi drive-isler.js'te.

const { isler } = require('./drive-isler');

function isle(m, gonder, o = isler()) {
  new Promise(tamam => { const f = o[m?.op]; if (!f) throw new Error(`op: ${m?.op}`); tamam(f(m.args || {})); })
    .then(sonuc => gonder({ id: m.id, ok: true, sonuc }), e => gonder({ id: m?.id, ok: false, hata: { mesaj: e?.message || String(e), kod: e?.kod || null } }));
}

if (require.main === module) {
  const o = isler();
  process.on('message', m => isle(m, r => { try { process.send(r); } catch {} }, o));
  process.on('disconnect', () => process.exit(0));
}

module.exports = { isle };
