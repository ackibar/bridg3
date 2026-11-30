// "Bilmen gerekenler" listesi: kendi kurulumunda (sunucu_modu 'yerel') sihirbazın son adımı ve Ayarlar > Güvenlik aynı listeyi
// gösterir. Tek kaynak burası; metinler sözlükte (ortak/dil/tr.js, en.js) masaustu.guvenlik.<madde>.{risk,biz,sen}.
// risk: ne olabilir; biz: Bridg3 ne yapıyor; sen: kullanıcıya düşen. Ton: engel değil bilgi, abartısız.
// Bağımlılıksız ES modülü (arayüz /ortak/guvenlik-maddeleri.js, testler dinamik import).

export const GUVENLIK_MADDELERI = Object.freeze([
  { id: 'komut', risk: 'masaustu.guvenlik.komut.risk', biz: 'masaustu.guvenlik.komut.biz', sen: 'masaustu.guvenlik.komut.sen' },
  { id: 'gizli_talimat', risk: 'masaustu.guvenlik.gizli_talimat.risk', biz: 'masaustu.guvenlik.gizli_talimat.biz', sen: 'masaustu.guvenlik.gizli_talimat.sen' },
  { id: 'tunel', risk: 'masaustu.guvenlik.tunel.risk', biz: 'masaustu.guvenlik.tunel.biz', sen: 'masaustu.guvenlik.tunel.sen' },
  { id: 'kayip', risk: 'masaustu.guvenlik.kayip.risk', biz: 'masaustu.guvenlik.kayip.biz', sen: 'masaustu.guvenlik.kayip.sen' },
  { id: 'uzak_terminal', risk: 'masaustu.guvenlik.uzak_terminal.risk', biz: 'masaustu.guvenlik.uzak_terminal.biz', sen: 'masaustu.guvenlik.uzak_terminal.sen' },
  { id: 'depolama', risk: 'masaustu.guvenlik.depolama.risk', biz: 'masaustu.guvenlik.depolama.biz', sen: 'masaustu.guvenlik.depolama.sen' },
  { id: 'dis_model', risk: 'masaustu.guvenlik.dis_model.risk', biz: 'masaustu.guvenlik.dis_model.biz', sen: 'masaustu.guvenlik.dis_model.sen' },
  { id: 'ucret', risk: 'masaustu.guvenlik.ucret.risk', biz: 'masaustu.guvenlik.ucret.biz', sen: 'masaustu.guvenlik.ucret.sen' },
].map(m => Object.freeze(m)));
