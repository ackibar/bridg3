// İşçi rozetindeki model adını kısaltır (saf, testli). Gerçek model adı olduğu gibi okunur; yeni ad uydurulmaz.
// "opencode/deepseek-v4.1-flash-free" → "deepseek-v4.1-flash" · "claude-sonnet-5-5-medium" → "sonnet 5.5"
// "claude-opus-5-5-medium" → "opus 5.5". Tanınmayan biçim yalnız sağlayıcı öneki ve "-free" atılarak gösterilir.
const CLAUDE = /^claude-(opus|sonnet|haiku)-(\d+)-(\d+)(?:-(?:low|medium|high|xhigh|max))?$/i;

export function modelEtiket(ad) {
  const s = String(ad || '').trim();
  if (!s) return '';
  const c = CLAUDE.exec(s);
  if (c) return `${c[1].toLowerCase()} ${c[2]}.${c[3]}`;
  return s.slice(s.lastIndexOf('/') + 1).replace(/-free$/i, '');
}
