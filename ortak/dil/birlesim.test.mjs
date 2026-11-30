import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tekrarliAnahtarlar } from './kullanim-denetim.mjs';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const DEPO = path.join(BURASI, '..', '..');
const DOSYALAR = [
  { yol: 'ortak/dil/tr.js', dil: 'tr' },
  { yol: 'ortak/dil/en.js', dil: 'en' },
  { yol: 'sunucu/public/dil/tr.js', dil: 'tr' },
  { yol: 'sunucu/public/dil/en.js', dil: 'en' },
];
const BIRLESTIRME = ['ortak/dil/tr.js', 'ortak/dil/en.js', 'sunucu/public/dil/tr.js', 'sunucu/public/dil/en.js'];

async function sozlukOku(dosya) {
  const mod = await import(`${pathToFileURL(dosya).href}?denetim=${Date.now()}-${Math.random()}`);
  return mod.default;
}

function git(kok, ...argumanlar) {
  return execFileSync('git', ['-c', 'user.name=Denetim', '-c', 'user.email=denetim@example.com', ...argumanlar], {
    cwd: kok,
    encoding: 'utf8',
    stdio: 'pipe',
  });
}

function anahtarEkle(dosya, anahtar, deger) {
  const icerik = fs.readFileSync(dosya, 'utf8');
  fs.writeFileSync(dosya, icerik.replace(/\n\};\s*$/, `\n  "${anahtar}": "${deger}",\n};\n`));
}

test('dört sözlük dosyasının sözdizimi geçerli', async () => {
  for (const { yol } of DOSYALAR) {
    const sozluk = await sozlukOku(path.join(DEPO, yol));
    assert.equal(typeof sozluk, 'object', `${yol}: export default nesne değil`);
    assert.ok(sozluk && Object.keys(sozluk).length > 0, `${yol}: sözlük boş`);
  }
});

test('dört sözlük dosyasında yinelenen anahtar yok', () => {
  for (const { yol } of DOSYALAR) {
    const tekrar = tekrarliAnahtarlar(path.join(DEPO, yol));
    assert.deepEqual(tekrar, [], `${yol} yinelenen anahtar: ${tekrar.join(', ')}`);
  }
});

test('tr ve en anahtar kümeleri kaynakta ve telefon kopyasında aynı', async () => {
  for (const [trYolu, enYolu] of [['ortak/dil/tr.js', 'ortak/dil/en.js'], ['sunucu/public/dil/tr.js', 'sunucu/public/dil/en.js']]) {
    const tr = await sozlukOku(path.join(DEPO, trYolu));
    const en = await sozlukOku(path.join(DEPO, enYolu));
    const trAnahtarlar = Object.keys(tr);
    const enAnahtarlar = Object.keys(en);
    assert.deepEqual(trAnahtarlar.filter(k => !(k in en)), [], `${enYolu} eksik anahtar`);
    assert.deepEqual(enAnahtarlar.filter(k => !(k in tr)), [], `${trYolu} eksik anahtar`);
    assert.deepEqual([...trAnahtarlar].sort(), [...enAnahtarlar].sort(), `${trYolu} ve ${enYolu} anahtar kümeleri farklı`);
  }
});

test('sona anahtar ekleyen iki dal .gitattributes union ile çakışmasız birleşir', async () => {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'dil-birlesim-'));
  try {
    git(kok, 'init', '-q', '-b', 'main');
    fs.copyFileSync(path.join(DEPO, '.gitattributes'), path.join(kok, '.gitattributes'));
    for (const yol of BIRLESTIRME) {
      fs.mkdirSync(path.dirname(path.join(kok, yol)), { recursive: true });
      fs.writeFileSync(path.join(kok, yol), 'export default {\n  "ortak.ilk": "İlk",\n};\n');
    }
    git(kok, 'add', '-A');
    git(kok, 'commit', '-qm', 'ilk');

    git(kok, 'checkout', '-qb', 'dal-a');
    for (const yol of BIRLESTIRME) anahtarEkle(path.join(kok, yol), 'dal.a', 'A');
    git(kok, 'add', '-A');
    git(kok, 'commit', '-qm', 'dal a');

    git(kok, 'checkout', '-q', 'main');
    git(kok, 'checkout', '-qb', 'dal-b');
    for (const yol of BIRLESTIRME) anahtarEkle(path.join(kok, yol), 'dal.b', 'B');
    git(kok, 'add', '-A');
    git(kok, 'commit', '-qm', 'dal b');

    const birlesme = spawnSync('git', ['merge', '--no-edit', 'dal-a'], { cwd: kok, encoding: 'utf8' });
    assert.equal(birlesme.status, 0, `birleşme çakıştı:\n${birlesme.stdout}${birlesme.stderr}`);

    for (const yol of BIRLESTIRME) {
      const icerik = fs.readFileSync(path.join(kok, yol), 'utf8');
      assert.doesNotMatch(icerik, /^<{7}|^={7}|^>{7}/m, `${yol}: çakışma işareti kaldı`);
      assert.match(icerik, /"dal\.a"\s*:/, `${yol}: dal-a anahtarı kayboldu`);
      assert.match(icerik, /"dal\.b"\s*:/, `${yol}: dal-b anahtarı kayboldu`);
      const sozluk = await sozlukOku(path.join(kok, yol));
      assert.ok('dal.a' in sozluk && 'dal.b' in sozluk, `${yol}: birleşen sözlükte anahtar eksik`);
    }
  } finally {
    fs.rmSync(kok, { recursive: true, force: true });
  }
});
