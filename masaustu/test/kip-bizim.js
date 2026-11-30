'use strict';
// Bu dosyayı ilk satırda yükleyen testler "bizim" kipindeki (eski çok cihazlı kurulum) değerleri denetler.
// Ortamda kip verilmese de (düz "node --test") aynı kipte koşsunlar diye kipi kendileri ayarlar; npm test'teki değerlerle aynıdır.
// Her test dosyası ayrı süreçte koştuğundan başka dosyaları etkilemez.
process.env.BRIDG3_KIP = 'bizim';
if (!process.env.BRIDG3_KIMLIK_BIZIM) process.env.BRIDG3_KIMLIK_BIZIM = 'ortak/kimlik-bizim.example.json';
try { require('../../ortak/kimlik.cjs').sifirla(); } catch {}
