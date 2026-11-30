// "cloudflare:workers" modülünün yerine: Mac sunucusunda Durable Object yok (bkz. sunucu.mjs yayın).
export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
