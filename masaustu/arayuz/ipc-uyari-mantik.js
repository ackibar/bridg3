// Arayüzde eksik IPC handler tespiti ve window.kopru sarmalayıcısı (sandbox'lı preload yerel modül yükleyemez).
export function eksikHandler(hata) {
  return /No handler registered for ['"]/.test(String(hata?.message || hata));
}

export function kopruSarmala(hedef, onEksik) {
  const sar = fn => (...a) => {
    const r = fn(...a);
    return typeof r?.catch === 'function'
      ? r.catch(e => { if (eksikHandler(e)) onEksik?.(e); throw e; })
      : r;
  };
  return Object.fromEntries(Object.entries(hedef || {}).map(([k, v]) => [k, typeof v === 'function' ? sar(v) : v]));
}
