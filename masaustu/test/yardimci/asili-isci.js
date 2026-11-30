// Test alt süreci: gerçek drive-isci.js gibi çalışır, ama TAK_OP ortam değişkenindeki işlemde (ya da 'tak' işleminde) hiç dönmez:
// Atomics.wait ile bu süreç donar (takılan Drive çağrısının eşdeğeri).
const { isle } = require('../../ana/drive-isci');
const { isler } = require('../../ana/drive-isler');

const o = { ...isler(), yanki: a => a };
process.on('message', m => {
  if (m.op === 'tak' || m.op === process.env.TAK_OP) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
  else isle(m, r => process.send(r), o);
});
process.on('disconnect', () => process.exit(0));
