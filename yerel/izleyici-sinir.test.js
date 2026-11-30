// İzleyici sınır testleri: satirModeli (bozuk satır/model kimliği sınırları) ve adYaz (custom-title satırı,
// ad sınırları, Türkçe/kaçış karakterleri, yol güvenliği). Dosya sistemi gerektiren yollar yalnız geçici klasörde.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const izleyici = require('./izleyici');

const { satirModeli, adYaz, gecmisOturumlar } = izleyici;

function geciciKok() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'izleyici-sinir-'));
  const claude = path.join(d, 'claude');
  fs.mkdirSync(path.join(claude, 'projects'), { recursive: true });
  return { d, claude, ayar: { claude_dizin: claude } };
}

function kayitYaz(ayar, proje, oturum, satirlar) {
  const dizin = path.join(ayar.claude_dizin, 'projects', proje);
  fs.mkdirSync(dizin, { recursive: true });
  const dosya = path.join(dizin, `${oturum}.jsonl`);
  fs.writeFileSync(dosya, satirlar.map(s => (typeof s === 'string' ? s : JSON.stringify(s))).join('\n') + '\n');
  return dosya;
}

function satirlarOku(dosya) {
  return fs.readFileSync(dosya, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
}

const istemSatiri = (metin = 'Merhaba') => ({
  type: 'user', message: { content: metin }, cwd: '/tmp/proje', timestamp: '2026-10-20T10:00:00.000Z', sessionId: 'oturum',
});

const modelSatiri = model => ({ type: 'assistant', message: { model, content: 'yanıt' }, sessionId: 'oturum' });

test('satirModeli: boş, eksik ve bozuk satır nesnelerinde null', () => {
  const bozuklar = [
    null, undefined, 0, 42, true, '', 'assistant', [], {},
    { type: 'assistant' },
    { type: 'assistant', message: null },
    { type: 'assistant', message: {} },
    { type: 'assistant', message: 'claude-opus' },
    { type: 'assistant', message: { model: null } },
  ];
  for (const o of bozuklar) assert.equal(satirModeli(o), null, JSON.stringify(o));
});

test('satirModeli: yalnız assistant ve alt ajan olmayan satırlar sayılır', () => {
  for (const type of ['user', 'system', 'custom-title', 'ai-title', 'BİLİNMEYEN']) {
    assert.equal(satirModeli({ type, message: { model: 'claude-opus-5-5' } }), null, type);
  }
  assert.equal(satirModeli(modelSatiri('claude-opus-5-5')), 'claude-opus-5-5');
  for (const isSidechain of [true, 1, 'false', {}]) {
    assert.equal(satirModeli({ ...modelSatiri('claude-opus-5-5'), isSidechain }), null, String(isSidechain));
  }
  for (const isSidechain of [false, 0, null, undefined]) {
    assert.equal(satirModeli({ ...modelSatiri('claude-opus-5-5'), isSidechain }), 'claude-opus-5-5', String(isSidechain));
  }
});

test('satirModeli: model kimliği biçimi — 1..64, yalnız harf/rakam/._-[]', () => {
  for (const m of ['claude-opus-5-5', 'sonnet', 'a', 'a.b-c_d[1]', 'X_9', 'x'.repeat(64)]) {
    assert.equal(satirModeli(modelSatiri(m)), m, m);
  }
  const gecersizler = [
    '', ' ', '  claude', 'claude opus', 'claude/opus', 'claude:opus', 'claude@x', 'claude#1',
    '<synthetic>', 'claude\nopus', 'x'.repeat(65), 'x'.repeat(10000), 'claude-öpüs-5', 'ç',
  ];
  for (const m of gecersizler) assert.equal(satirModeli(modelSatiri(m)), null, JSON.stringify(m.slice(0, 70)));
});

test('satirModeli: model yalnız message.model alanından, metin olmayan değerler yok sayılır', () => {
  assert.equal(satirModeli({ type: 'assistant', model: 'claude-opus', message: {} }), null);
  assert.equal(satirModeli({ type: 'assistant', model: 'claude-opus', message: { model: 'sonnet' } }), 'sonnet');
  for (const model of [5, 0, true, ['claude-opus'], { ad: 'claude-opus' }, new String('claude-opus')]) {
    assert.equal(satirModeli(modelSatiri(model)), null, String(model));
  }
});

test('adYaz: oturumu bulur, sona custom-title satırı ekler, başka dosyaya dokunmaz', () => {
  const { d, ayar } = geciciKok();
  try {
    const hedef = kayitYaz(ayar, 'proje-a', 'oturum', [istemSatiri(), modelSatiri('claude-opus-5-5')]);
    const digeri = kayitYaz(ayar, 'proje-a', 'baska', [istemSatiri('Dokunma')]);
    const onceki = fs.readFileSync(digeri);

    assert.equal(adYaz(ayar, 'oturum', 'Yeni Ad'), true);

    const metin = fs.readFileSync(hedef, 'utf8');
    assert.ok(metin.endsWith('\n'), 'satır sonuyla biter');
    const satirlar = satirlarOku(hedef);
    assert.equal(satirlar.length, 3);
    assert.deepEqual(satirlar[0], istemSatiri());
    assert.deepEqual(satirlar[1], modelSatiri('claude-opus-5-5'));
    assert.deepEqual(satirlar[2], { type: 'custom-title', customTitle: 'Yeni Ad', sessionId: 'oturum' });
    assert.deepEqual(fs.readFileSync(digeri), onceki);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('adYaz: bilinmeyen, boş ve bozuk oturum kimliğinde false; dosyalar değişmez', () => {
  const { d, ayar } = geciciKok();
  try {
    const dosya = kayitYaz(ayar, 'proje-a', 'oturum', [istemSatiri()]);
    const onceki = fs.readFileSync(dosya);
    for (const oturum of ['yok', '', null, undefined, 'oturum.jsonl', '../../kacis', '/etc/passwd']) {
      assert.equal(adYaz(ayar, oturum, 'Ad'), false, String(oturum));
    }
    assert.deepEqual(fs.readFileSync(dosya), onceki);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('adYaz: alt klasör fark etmez; aynı kimlik iki projede varsa yalnız birine yazar', () => {
  const { d, ayar } = geciciKok();
  try {
    kayitYaz(ayar, 'aaa', 'ortak', [istemSatiri()]);
    kayitYaz(ayar, 'bbb', 'ortak', [istemSatiri('İkinci')]);
    assert.equal(adYaz(ayar, 'ortak', 'Tek'), true);
    const eklenen = ['aaa', 'bbb'].map(p => {
      const dosya = path.join(ayar.claude_dizin, 'projects', p, 'ortak.jsonl');
      return satirlarOku(dosya).filter(s => s.type === 'custom-title').length;
    });
    assert.equal(eklenen[0] + eklenen[1], 1, 'tam olarak bir dosyaya yazılır');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('adYaz: Türkçe karakterli ad aynen yazılır ve geçmişte özel ad olarak okunur', () => {
  const { d, ayar } = geciciKok();
  try {
    const ad = 'Türkçe başlık: ğüşıöç İI — "deneme"';
    kayitYaz(ayar, 'proje-a', 'oturum', [istemSatiri()]);
    assert.equal(adYaz(ayar, 'oturum', ad), true);
    const [kayit] = gecmisOturumlar(ayar);
    assert.equal(kayit.baslik, ad);
    assert.equal(kayit.baslik_tur, 'ozel');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('adYaz: satır sonu, tırnak ve ters bölü içeren ad tek JSONL satırı olarak kalır', () => {
  const { d, ayar } = geciciKok();
  try {
    const ad = 'Birinci\nİkinci "alıntı" \\ ters\tsekme';
    const dosya = kayitYaz(ayar, 'proje-a', 'oturum', [istemSatiri()]);
    const oncekiSatir = satirlarOku(dosya).length;
    assert.equal(adYaz(ayar, 'oturum', ad), true);
    const satirlar = satirlarOku(dosya);
    assert.equal(satirlar.length, oncekiSatir + 1);
    assert.equal(satirlar.at(-1).customTitle, ad);
    const [kayit] = gecmisOturumlar(ayar);
    assert.equal(kayit.baslik, ad, 'okurken aynen döner');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('adYaz: ardışık adlarda son özel ad kazanır', () => {
  const { d, ayar } = geciciKok();
  try {
    kayitYaz(ayar, 'proje-a', 'oturum', [
      istemSatiri(),
      { type: 'ai-title', aiTitle: 'Claude adı' },
      { type: 'custom-title', customTitle: 'Eski', sessionId: 'oturum' },
    ]);
    assert.equal(adYaz(ayar, 'oturum', 'Yeni'), true);
    const [kayit] = gecmisOturumlar(ayar);
    assert.equal(kayit.baslik, 'Yeni');
    assert.equal(kayit.baslik_tur, 'ozel');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('adYaz: boş ad yazılmadığı için başlık ilk isteme düşer', () => {
  const { d, ayar } = geciciKok();
  try {
    for (const ad of ['', undefined]) {
      const dosya = kayitYaz(ayar, `proje-${String(ad)}`, 'oturum', [istemSatiri('İlk istem')]);
      assert.equal(adYaz(ayar, 'oturum', ad), false);
      assert.equal(satirlarOku(dosya).at(-1).type, 'user');
      const [kayit] = gecmisOturumlar(ayar);
      assert.equal(kayit.baslik, 'İlk istem');
      assert.equal(kayit.baslik_tur, null);
      fs.rmSync(path.join(ayar.claude_dizin, 'projects', `proje-${String(ad)}`), { recursive: true, force: true });
    }
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('adYaz: 120 karakter aynen, 121 ve çok uzun ad dosyada tam, okurken kırpılır', () => {
  const { d, ayar } = geciciKok();
  try {
    for (const [uzunluk, beklenen] of [
      [120, 'a'.repeat(120)],
      [121, 'b'.repeat(120) + '…'],
      [5000, 'c'.repeat(120) + '…'],
    ]) {
      const proje = `proje-${uzunluk}`;
      const ad = { 120: 'a', 121: 'b', 5000: 'c' }[uzunluk].repeat(uzunluk);
      const dosya = kayitYaz(ayar, proje, 'oturum', [istemSatiri()]);
      assert.equal(adYaz(ayar, 'oturum', ad), true);
      assert.equal(satirlarOku(dosya).at(-1).customTitle.length, uzunluk, 'dosyaya tam yazılır');
      const [kayit] = gecmisOturumlar(ayar);
      assert.equal(kayit.baslik, beklenen, `${uzunluk} okurken kırpılır`);
      fs.rmSync(path.join(ayar.claude_dizin, 'projects', proje), { recursive: true, force: true });
    }
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

// Düzeltildi: kayıt yoksa adYaz false döner (oturumDosyasi try/catch).
test('adYaz: projeler klasörü yokken false döner', () => {
  const { d, ayar } = geciciKok();
  try {
    fs.rmSync(path.join(ayar.claude_dizin, 'projects'), { recursive: true, force: true });
    assert.equal(adYaz(ayar, 'oturum', 'Ad'), false);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

// Düzeltildi: oturum kimliği path.basename ile doğrulanır; yol ayırıcısı içerenler reddedilir.
test('adYaz: "/" veya "\\" içeren oturum kimliği reddedilir', () => {
  const { d, ayar } = geciciKok();
  try {
    const hedef = path.join(d, 'hedef.jsonl');
    fs.writeFileSync(hedef, '');
    kayitYaz(ayar, 'p', 'oturum', [istemSatiri()]);
    for (const kimlik of ['../../../hedef', '..\\..\\hedef', 'p/oturum', '..', '.']) {
      assert.equal(adYaz(ayar, kimlik, 'Ad'), false, kimlik);
    }
    assert.equal(fs.readFileSync(hedef, 'utf8'), '');
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

// Düzeltildi: boş ad yazılmaz, false döner (servis "oturum_kaydi_yok" hatası bildirir; "bitti" değil).
test('adYaz: boş ad yazmaz (false)', () => {
  const { d, ayar } = geciciKok();
  try {
    const dosya = kayitYaz(ayar, 'p', 'oturum', [istemSatiri()]);
    for (const ad of ['', '   ', null, undefined]) assert.equal(adYaz(ayar, 'oturum', ad), false);
    assert.equal(satirlarOku(dosya).length, 1);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
