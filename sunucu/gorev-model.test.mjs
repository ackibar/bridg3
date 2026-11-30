// İşçinin gerçek modeli (POST /gorev/:id/model): yalnız alıcı, yalnız başlamış görevde, model sütununa yazılır.
// node --test sunucu/gorev-model.test.mjs — Worker kodu geçici SQLite ile Node'da çalışır (kullanici-ortam.mjs); ağ yok.

import test from 'node:test';
import assert from 'node:assert/strict';
import { kullaniciOrtami } from './kullanici-ortam.mjs';

test('gerçek model: başlamış görevde alıcı yazar; önce, geçersiz ve alıcı olmayan yazım model alanını değiştirmez', async () => {
  const t = await kullaniciOrtami({ sema: false });
  try {
    const yerel = await t.telefon('Orhan telefonu', 'yerel');
    const mac = t.makine('Mac', { guvenilen: [yerel] });
    const win = t.makine('Win', { guvenilen: [yerel] });
    const g = (await yerel.api('POST', '/gorev', { kimden: 'Win', kime: 'Mac', baslik: 'Rapor', metin: 'yaz', model: 'opus' })).veri.id;
    const model = () => t.sql('SELECT model FROM gorevler WHERE id = ?', g)[0].model;

    await mac.gonder(`/gorev/${g}/model`, { model: 'claude-opus-5-5-medium' });
    assert.equal(model(), 'opus', 'bekleyen görevin modeli yazılmaz');

    await mac.gonder(`/gorev/${g}`, { durum: 'basladi' });
    await assert.rejects(mac.gonder(`/gorev/${g}/model`, { model: 'bu model değil!' }), /model geçersiz/);
    await assert.rejects(win.gonder(`/gorev/${g}/model`, { model: 'claude-sonnet-5-5-medium' }), /yalnız alıcı/);
    assert.equal(model(), 'opus');

    await mac.gonder(`/gorev/${g}/model`, { model: 'claude-opus-5-5-medium' });
    assert.equal(model(), 'claude-opus-5-5-medium', 'başlamış görevin gerçek modeli yazılır');
    await mac.gonder(`/gorev/${g}/model`, { model: 'opencode/deepseek-v4.1-flash-free' });
    assert.equal(model(), 'opencode/deepseek-v4.1-flash-free', 'sağlayıcılı ad da geçerli');
  } finally { t.kapat(); }
});
