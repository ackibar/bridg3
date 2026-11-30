'use strict';
// Abonelik CLI'larının (claude -p, codex exec, gemini -p) alt süreç ortamı (Kural E5): giriş bilgisi ortam değişkeniyle
// geçirilmez. Üst ortamda (kabuk, başlatıcı) bu değişkenler varsa alt süreçten silinir; CLI kendi resmi girişini kullanır.
// İki kipte de aynı: bizim kurulum bu değişkenleri hiç set etmez, silmek davranışı değiştirmez. API işçilerinin kendi
// anahtar yolu (yerel/api-isci.js, yerel/ga-isci.js ortamKur: soket + safeStorage) bundan sonra uygulanır ve ayrıdır.
// Bağımlılıksız, dosyaya YAZMAZ.

const TOKEN_DEGISKENLERI = Object.freeze([
  'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_OAUTH_REFRESH_TOKEN', 'CLAUDE_CODE_SESSION_ACCESS_TOKEN', 'ANTHROPIC_AUTH_TOKEN',
]);

// Ortam nesnesinden token değişkenlerini siler (yerinde); aynı nesneyi döner.
function tokenlariSil(ortam) {
  if (!ortam || typeof ortam !== 'object') return ortam;
  for (const k of TOKEN_DEGISKENLERI) delete ortam[k];
  return ortam;
}

module.exports = { TOKEN_DEGISKENLERI, tokenlariSil };
