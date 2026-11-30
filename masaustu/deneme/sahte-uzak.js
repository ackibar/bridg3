// Geliştirme: BRIDG3_SAHTE_UZAK=<durum> ile uzak terminal sunucuya ve Windows Hello'ya gitmez; ekran görüntüsü
// için sahte cihazlar, sahte çıktı ve geçmiş verir. Durum: acik | kilitli | kayitsiz | bekliyor | helloyok.
// Yalnız deneme sürücüsüyle (deneme/surucu.js) birlikte kullanılır.

const KOD = 'B23A-856A';
const CIKTILAR = {
  'git status': [['stdout', 'On branch telefon-arayuz\nYour branch is up to date with \'origin/telefon-arayuz\'.\n\n'], ['stdout', 'Changes not staged for commit:\n  modified:   sunucu/src/terminal.js\n  modified:   yerel/imza.js\n\n'], ['stdout', 'no changes added to commit (use "git add")\n']],
  'kopru durum': [['stdout', 'Köprü: açık · servis çalışıyor (pid 4182)\n'], ['stdout', 'Sunucu: kopru.example.com · 38 ms\n'], ['stdout', 'Telefondan terminal: AÇIK\nGüvenilen: Orhan telefon, Win masaüstü (masaüstü)\n']],
  'npm test': [['stdout', '> cihaz-koprusu@1.0.0 test\n> node --test\n\n'], ['stdout', '+ imza: geçerli niyet kabul edilir (4.2 ms)\n+ masaüstü: Hello oturumundan imzalı niyet doğrulanır (28.1 ms)\n'], ['stderr', '(node:4471) ExperimentalWarning: SQLite is an experimental feature\n'], ['stdout', '+ sınır: kaynak başına sayılır (262.8 ms)\ni tests 233\ni pass 233\n'], ['bekle', 'calisiyor']],
};

module.exports = function sahteUzak(durumAdi = 'acik') {
  let kalanBitis = durumAdi === 'acik' ? Date.now() + 9 * 60 * 1000 + 20000 : 0;
  const isler = new Map();
  let sayac = 0;
  const gecmis = [
    { id: 'a1', komut: 'kopru durum', cihaz: 'Mac', cwd: '', sure: 600000, zaman: Date.now() - 3600e3, durum: 'bitti', kod: 0 },
    { id: 'a2', komut: 'tail -n 50 ~/.cihaz-koprusu/servis.log', cihaz: 'Mac', cwd: '', sure: 600000, zaman: Date.now() - 2 * 3600e3, durum: 'bitti', kod: 0 },
    { id: 'a3', komut: 'brew upgrade --dry-run', cihaz: 'Mac', cwd: '~/', sure: 300000, zaman: Date.now() - 26 * 3600e3, durum: 'durduruldu', kod: 143 },
  ];
  const ut = {
    async durum() {
      if (durumAdi === 'helloyok') return { hello: false, helloHata: 'yok', kayitli: false, onay: 'yok', kalan: 0 };
      if (durumAdi === 'kayitsiz') return { hello: true, kayitli: false, onay: 'yok', kalan: 0 };
      return { hello: true, kayitli: true, id: 'd1e2f3a4b5c6d7e8', ad: 'Win masaüstü', kod: KOD, onay: durumAdi === 'bekliyor' ? 'bekliyor' : 'onayli', kalan: Math.max(0, kalanBitis - Date.now()) };
    },
    async kaydol() { durumAdi = 'bekliyor'; return { id: 'd1e2f3a4b5c6d7e8', ad: 'Win masaüstü', kod: KOD, onayBekliyor: true }; },
    async kilidiAc() { kalanBitis = Date.now() + 10 * 60 * 1000; return { kalan: 10 * 60 * 1000 }; },
    kilitle() { kalanBitis = 0; },
    async calistir({ cihaz, komut, cwd, sure }) {
      if (Date.now() > kalanBitis) throw new Error('Terminal kilitli: Windows Hello gerekli.');
      const id = `${(++sayac).toString(16).padStart(16, '0')}`;
      const plan = CIKTILAR[komut] || [['stdout', `${komut}\n`]];
      isler.set(id, { bas: Date.now(), plan, sira: 0, durdur: false });
      gecmis.unshift({ id, komut, cihaz, cwd, sure, zaman: Date.now() });
      return { id };
    },
    async oku(id, sonra) {
      const is = isler.get(id);
      const gecen = Math.floor((Date.now() - is.bas) / 500);
      const parcalar = [];
      let durum = 'calisiyor';
      for (let i = 0; i < Math.min(gecen, is.plan.length); i++) {
        const [akis, veri] = is.plan[i];
        if (akis === 'bekle') { durum = 'calisiyor'; break; }
        if (i + 1 > sonra) parcalar.push({ sira: i + 1, akis, veri });
      }
      const bitti = !is.plan.some(p => p[0] === 'bekle') && gecen >= is.plan.length;
      if (is.durdur) durum = 'durduruldu'; else if (bitti) durum = 'bitti';
      return { is: { id, durum, kod: bitti ? 0 : is.durdur ? 143 : null, sure: Date.now() - is.bas, neden: is.durdur ? 'Durdur: komut öldürüldü.' : null }, parcalar };
    },
    async durdur(id) { isler.get(id).durdur = true; return true; },
    gecmis: () => gecmis,
  };
  const hedefler = async () => [
    { ad: 'Mac', makine: 'Mac', hesap: 'Hesap 1', platform: 'darwin', cevrimici: true },
    { ad: 'PC1', makine: 'PC1', hesap: 'Hesap 2', platform: 'win32', cevrimici: true },
    { ad: 'Mac-2', makine: 'Mac', hesap: 'Hesap 2', platform: 'darwin', cevrimici: false },
  ];
  return { ut, hedefler };
};
