// Roller okuma katmanı, ES modülü yüzü (ortak/ "type": "module"). Asıl kod ortak/roller.cjs: CommonJS modülleri
// (yerel/, masaustu/ana/) onu doğrudan require eder; sunucu ve arayüz bu dosyayı import eder. İşlevler ve değerler aynı.
import { createRequire } from 'node:module';

const roller = createRequire(import.meta.url)('./roller.cjs');

export const {
  SURUM, KADEMELER, TURLER, SAGLAYICILAR, EFORLAR, BILDIRIM_SEVIYELERI, YASAK_PAKET_ADLARI, UCRETLI_SAGLAYICILAR,
  SILME_YASAK, GUVENLIK_YASAK, TABAN_YASAK, SABLON_DIZINI,
  sablonOku, sablonlar, normallestir, dogrula, gomulu, rollerYolu, yukle, etkin, sifirla,
  havuzIscileri, ucretliIsciler, havuzYuvalari, gorunumYuvalari, kademeModelleri, izinliKademeler, ucuzOnce,
  paketListesi, isciYasaklari, ucretsizZincir, veriDizinleri,
  OPENCODE_AILESI, ESKI_ADLAR, saglayicisi, yuvaSaglayicisi, opencodeAilesiMi, saglayiciBaglantilari, ikinciHesapAdiMi,
  ikinciHesapAcikMi, claudeDizinleri, YUVA_DIZIN_EKLERI, yuvaIscileri, isciListesi, sinirTablosu,
} = roller;
export default roller;
