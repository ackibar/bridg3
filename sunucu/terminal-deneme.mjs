#!/usr/bin/env node
// Telefondan terminal uçtan uca deneme: Worker (src/index.js) geçici SQLite ile, makine gerçek
// yerel/terminal.js ve platformun gerçek kabuğu (Mac zsh, Windows PowerShell). Ağ yok, gerçek sunucuya yazılmaz.
//   telefon imzalar → sunucu kuyruğa alır → makine yoklamada alır, doğrular, çalıştırır → çıktı canlı akar
//   → telefon Durdur → süreç ağacı ölür; ikinci komut çıkış koduyla biter; tekrar, değiştirme, ayar kapalı,
//   acil durdurma ve 1 saatlik temizlik
// Kullanım: node sunucu/terminal-deneme.mjs

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ortamKur, izle, yavasKomut, zamanIlerlet } from './terminal-ortam.mjs';

const tamam = m => console.log(`✓ ${m}`);
const o = await ortamKur();
const tel = await o.telefon();
const mac = o.makine('Mac', { guvenilen: [tel], ayar: { terminal_telefon: true } });
await mac.yokla();

// Servis gibi: canlı haberle uyanır, burada kısa aralıklarla yoklar.
let yoklama = true;
const servis = (async () => { while (yoklama) { await mac.yokla().catch(e => console.error('yoklama:', e.message)); await new Promise(r => setTimeout(r, 200)); } })();

// 1. Telefon imzalar, makine çalıştırır, çıktı akar; telefon Durdur'a basar.
let i = await tel.terminalImzali({ cihaz: 'Mac', komut: yavasKomut(200, 100), cwd: '~' });
let r = await tel.api('POST', '/terminal', { imzali: i });
assert.equal(r.kod, 200, JSON.stringify(r.veri));
const id = r.veri.id;
let yoklamaSayisi = 0, yeniVeriliYoklama = 0, durdurulan = false, sonBoy = 0;
const akis = await izle(tel, id, {
  her: async (v, cikti) => {
    yoklamaSayisi++;
    if (cikti.length > sonBoy && v.is.durum === 'calisiyor') yeniVeriliYoklama++;
    sonBoy = cikti.length;
    if (!durdurulan && /satir 15\b/.test(cikti)) {
      durdurulan = true;
      assert.equal((await tel.api('POST', `/terminal/${id}/durdur`)).kod, 200);
    }
  },
});
assert.equal(akis.is.durum, 'durduruldu');
assert.match(akis.is.neden, /Durdur: komut öldürüldü/);
assert.ok(yeniVeriliYoklama >= 3, `çıktı parça parça gelmeli (${yeniVeriliYoklama} yoklamada yeni veri)`);
assert.ok(!/satir 200\b/.test(akis.cikti), 'durdurulan komut sonuna kadar çalışmamalı');
tamam(`telefon imzaladı → makine çalıştırdı → çıktı ${yeniVeriliYoklama} yoklamada parça parça aktı → Durdur ile öldürüldü (${akis.is.sure} ms, ${akis.cikti.split('\n').filter(Boolean).length} satır)`);
assert.ok(!JSON.stringify(o.sql('SELECT * FROM terminal_isler')).includes('satir $'), 'komut metni D1\'de kalmamalı');
tamam('makine işi alınca komut metni (niyet) D1\'den silindi');

// 2. Normal biten komut: stdout + stderr, çıkış kodu ve süre.
const komut2 = process.platform === 'win32'
  ? 'Write-Output "merhaba"; [Console]::Error.WriteLine("dikkat"); Write-Output (Get-Location).Path; exit 7'
  : 'echo merhaba; echo dikkat 1>&2; pwd; exit 7';
r = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: komut2, cwd: o.kok, sure: 60000 }) });
const ikinci = await izle(tel, r.veri.id);
assert.equal(ikinci.is.durum, 'bitti');
assert.equal(ikinci.is.kod, 7);
assert.ok(ikinci.parcalar.some(p => p.akis === 'stderr' && /dikkat/.test(p.veri)));
assert.ok(ikinci.parcalar.some(p => p.akis === 'stdout' && p.veri.includes(fs.realpathSync(o.kok).split(/[\\/]/).pop())));
tamam(`ikinci komut seçilen klasörde çalıştı: çıkış kodu ${ikinci.is.kod}, ${ikinci.is.sure} ms, stdout/stderr ayrı`);

// 3. Tekrar ve değiştirme: sunucu aynı niyeti ya da değiştirilmiş komutu yeniden kuyruğa koysa bile makine reddeder.
yoklama = false; await servis;
const sahte = (kimlik, niyet, imza) => o.env.DB.db.prepare("INSERT INTO terminal_isler (id, cihaz, telefon, niyet, imza, durum, olusma, guncel) VALUES (?, 'Mac', ?, ?, ?, 'bekliyor', ?, ?)")
  .run(kimlik, tel.id, niyet, imza, Date.now(), Date.now());
const { kanonik } = await import('./src/imza.js');
o.env.DB.db.prepare('DELETE FROM terminal_cikti WHERE is_id = ?').run(id);
o.env.DB.db.prepare('DELETE FROM terminal_isler WHERE id = ?').run(id);
sahte(id, kanonik(i.niyet), i.imza);
await mac.yokla();
let k = (await tel.api('GET', `/terminal/${id}`)).veri.is;
assert.equal(k.durum, 'hata');
assert.match(k.neden, /daha önce kullanıldı/);
const t2 = await tel.terminalImzali({ cihaz: 'Mac', komut: 'echo zararsiz' });
sahte(t2.niyet.id, kanonik({ ...t2.niyet, komut: 'echo kotu' }), t2.imza);
await mac.yokla();
k = (await tel.api('GET', `/terminal/${t2.niyet.id}`)).veri.is;
assert.match(k.neden, /imza geçersiz/);
tamam('sunucunun yeniden kuyruğa koyduğu niyet (tekrar) ve değiştirdiği komut makinede reddedildi');

// 4. Makinede ayar kapalı: imza geçerli olsa da çalışmaz.
mac.ayar.terminal_telefon = false;
r = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'echo x' }) });
await mac.yokla();
k = (await tel.api('GET', `/terminal/${r.veri.id}`)).veri.is;
assert.match(k.neden, /kopru terminal-telefon acik/);
mac.ayar.terminal_telefon = true;
tamam(`ayar kapalıyken red: "${k.neden}"`);

// 5. Acil durdurma: çalışan komut öldürülür, yeni istek 423.
r = await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: yavasKomut(300, 100) }) });
await mac.yokla();
await new Promise(c => setTimeout(c, 800));
assert.equal((await tel.api('POST', '/acil')).kod, 200);
const acil = await izle(tel, r.veri.id);
assert.equal(acil.is.durum, 'durduruldu');
assert.match(acil.is.neden, /Acil/);
assert.equal((await tel.api('POST', '/terminal', { imzali: await tel.terminalImzali({ cihaz: 'Mac', komut: 'echo x' }) })).kod, 423);
tamam(`acil durdurma: çalışan komut öldürüldü (${acil.is.neden}), yeni istek 423`);

// 6. Makinedeki kayıt: komut, telefon, çıkış kodu var; çıktı yok.
const g = mac.gunluk();
const biten = g.filter(x => x.olay === 'bitti');
assert.ok(biten.some(x => x.komut === komut2 && x.kod === 7 && x.telefon === tel.id));
const alanlar = new Set(['zaman', 'olay', 'id', 'telefon', 'kullanici', 'cihaz', 'komut', 'cwd', 'sure', 'kod', 'durum', 'kesildi', 'neden']);
assert.ok(g.every(x => Object.keys(x).every(a => alanlar.has(a))), 'günlükte çıktı alanı olmamalı');
tamam(`makine günlüğü: ${g.length} satır (${g.filter(x => x.olay === 'red').length} red), çıktı yazılmadı`);

// 7. 1 saat sonra cron her şeyi siler.
zamanIlerlet(61 * 60 * 1000);
await o.cron();
assert.equal(o.sql('SELECT COUNT(*) AS n FROM terminal_isler')[0].n, 0);
assert.equal(o.sql('SELECT COUNT(*) AS n FROM terminal_cikti')[0].n, 0);
tamam('1 saat sonra cron terminal kayıtlarını ve çıktısını sildi');
console.log('\nTerminal uçtan uca deneme tamam.');
process.exit(0);
