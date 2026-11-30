#!/bin/bash
# Codex işçisi (Mac-CX) kurulumu: köprü dizini ~/.cihaz-koprusu-cx, makine kaydı, ayar ve Codex MCP kaydı.
# Kullanıcı ya da yönetici çalıştırır (kayıt sunucuda yeni cihaz açar; telefonlara "yeni makine katıldı" bildirimi gider).
#   ./codex-kur.sh            # Mac-CX
#   ./codex-kur.sh Mac-CX gpt-6-luna
# Servisi yeniden BAŞLATMAZ. Bitince yazdığı adımları izle (kopru kur, codex-isci dalı main'e alındıktan sonra).
# Sır yazdırılmaz: davet metni (kapı anahtarı içerir) yalnız değişkende durur; ~/.codex/auth.json okunmaz.
set -euo pipefail

AD="${1:-Mac-CX}"
MODEL="${2:-${CODEX_MODEL:-gpt-6-luna}}"
DEPO="$(cd "$(dirname "$0")" && pwd)"
KOPRU="$HOME/.cihaz-koprusu-cx"
NODE="$(command -v node || echo /usr/local/bin/node)"

[[ "$AD" =~ -CX$ ]] || { echo "Ad -CX ile bitmeli (ör. Mac-CX): kopru katil Codex yuvasını adından tanır." >&2; exit 1; }
[ -x "$NODE" ] || { echo "node bulunamadı." >&2; exit 1; }

# 1. Codex CLI ve ChatGPT oturumu
CODEX="$("$NODE" -e "process.stdout.write(require('$DEPO/yerel/codex-ayar').codexBul({}) || '')")"
[ -n "$CODEX" ] || { echo "codex bulunamadı. Kur: npm i -g @openai/codex (ya da ~/.local/bin/codex), sonra: codex login" >&2; exit 1; }
echo "codex: $CODEX ($("$CODEX" --version 2>/dev/null || echo sürüm okunamadı))"
if ! "$CODEX" login status 2>&1 | grep -qi "logged in"; then
  echo "Codex oturumu yok. Önce: $CODEX login  (ChatGPT hesabıyla)" >&2; exit 1
fi
echo "Codex oturumu: açık"

# 2. Makine kaydı (davet + katıl). Kayıtlıysa atlanır.
if "$NODE" -e "process.exit(require('$KOPRU/ayar.json').anahtar ? 0 : 1)" 2>/dev/null; then
  echo "$KOPRU zaten kayıtlı, kayıt atlandı."
else
  [ -f "$HOME/.cihaz-koprusu/ayar.json" ] || { echo "Ana köprü (~/.cihaz-koprusu) kurulu değil." >&2; exit 1; }
  echo "Sunucuda $AD için davet açılıyor…"
  DAVET="$("$NODE" "$DEPO/yerel/kopru.js" davet "$AD" | sed -n 's/^kopru katil //p' | head -1)"
  [ -n "$DAVET" ] || { echo "Davet alınamadı (ad zaten kayıtlı olabilir: kopru kayit ile bak)." >&2; exit 1; }
  # Bu depodaki kopru.js: -CX adını ~/.cihaz-koprusu-cx'e yazar (eski kurulu kopru Claude yuvasına yazardı).
  "$NODE" "$DEPO/yerel/kopru.js" katil "$DAVET" | grep -v '^$' || { echo "Katılma başarısız. Telefonda onay istendiyse onaylayıp yeniden çalıştır." >&2; exit 1; }
  unset DAVET
fi

# 3. Ayar: tür, codex yolu, model (config.toml'daki varsayılan model ChatGPT hesabıyla CLI'da desteklenmeyebilir).
"$NODE" - "$KOPRU/ayar.json" "$CODEX" "$MODEL" <<'JS'
const fs = require('fs');
const [dosya, yol, model] = process.argv.slice(2);
const a = JSON.parse(fs.readFileSync(dosya, 'utf8'));
Object.assign(a, { tur: 'codex', codex_yol: yol, codex_model: model });
a.codex_sandbox ||= 'workspace-write';
fs.writeFileSync(dosya, JSON.stringify(a, null, 2), { mode: 0o600 });
console.log(`ayar: ${a.cihaz} · tür codex · model ${model} · kum havuzu ${a.codex_sandbox}`);
JS

# 4. MCP: ~/.codex/config.toml'a [mcp_servers.cihaz-koprusu] (önce yedek; varsa dokunulmaz).
"$NODE" -e "
const r = require('$DEPO/yerel/codex-ayar').mcpKaydet('$KOPRU');
console.log('MCP: ' + r.dosya + ' — ' + (r.durum === 'var' ? 'bölüm zaten var' : 'eklendi' + (r.yedek ? ' (yedek: ' + r.yedek + ')' : '')));
"

cat <<SON

Tamam. Canlıya almak için:
  1. codex-isci dalını main'e al (kod yalnız bu dalda; kurulu servis main'den çalışır).
  2. Ana depoda:  kopru kur      → LaunchAgent'a $KOPRU eklenir ve köprü servisi yeniden başlar.
  3. Telefonda Hesaplar'da "Codex" görünür (Mac-CX). Kota "bilinmiyor" gösterilir.
  4. İsteğe bağlı (hesabı yeniden adlandırmak için): sunucu/goc-033-codex.sql'i D1'e uygula.
Görev Codex'e yalnız açıkça "Codex" seçilince ya da Claude hesapları doluyken gider.
SON
