// Günlük özet bildirimi (her akşam 20:00 TSİ, cron): son 24 saatte çalışılan oturumlar ve
// yarım kalanlar (yanıt/izin bekleyen, hâlâ çalışan).
// Metin parçalardan (sözlük anahtarları ozet.*) kurulur; push.js her telefonda o telefonun dilinde birleştirir.

import { herkeseBildir } from './push.js';

const projeAdi = cwd => (cwd ? cwd.split(/[\\/]/).filter(Boolean).pop() : '?');

export async function gunlukOzet(env) {
  const gun = Date.now() - 24 * 3600 * 1000;
  const { results: oturumlar } = await env.DB.prepare(
    `SELECT o.id, o.cwd, o.baslik, o.durum, o.cihaz,
       (SELECT count(*) FROM olaylar e WHERE e.oturum = o.id AND e.tur IN ('istem', 'telefon') AND e.zaman > ?) AS istem,
       (SELECT count(*) FROM olaylar e WHERE e.oturum = o.id AND e.tur = 'degisim' AND e.zaman > ?) AS degisim
     FROM oturumlar o WHERE o.guncel > ? AND o.kaynak IS NOT 'gecmis' ORDER BY o.guncel DESC`
  ).bind(gun, gun, gun).all();
  const calisilan = oturumlar.filter(o => o.istem > 0);
  if (!calisilan.length) return;
  const yarim = oturumlar.filter(o => ['yanit', 'onay', 'calisiyor'].includes(o.durum));
  const istem = calisilan.reduce((t, o) => t + o.istem, 0);
  const degisim = calisilan.reduce((t, o) => t + o.degisim, 0);
  const satir = o => `• ${projeAdi(o.cwd)} · ${(o.baslik || o.cihaz).slice(0, 40)}`;
  const sayilar = { oturum: { k: 'ozet.oturum', d: { n: calisilan.length } }, mesaj: { k: 'ozet.mesaj', d: { n: istem } }, degisim: { k: 'ozet.degisim', d: { n: degisim } } };
  const satirlar = [
    { k: degisim ? 'ozet.calisma_degisim' : 'ozet.calisma', d: sayilar },
    ...(yarim.length ? [{ k: 'ozet.yarim', d: { n: yarim.length } }, ...yarim.slice(0, 4).map(satir)] : [{ k: 'ozet.yarim_yok' }]),
    ...calisilan.filter(o => !yarim.includes(o)).slice(0, 4).map(satir),
  ];
  const govde = satirlar.flatMap((s, i) => (i ? ['\n', s] : [s]));
  await herkeseBildir(env, { tur: 'ozet', etiket: 'gunluk-ozet', baslik: { k: 'ozet.baslik' }, govde });
}
