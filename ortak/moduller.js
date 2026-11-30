// Modül bayrakları, ES modülü yüzü (asıl kod ortak/moduller.cjs).
import { createRequire } from 'node:module';

const m = createRequire(import.meta.url)('./moduller.cjs');

export const { MODULLER, ISTASYON_MODUL, varsayilan, etkin, modulAcik, temizle } = m;
export default m;
