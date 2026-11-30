# Köprü Render (Premiere CEP uzantısı)

`~/.cihaz-koprusu/premiere-is/` klasörüne düşen `.jsx` dosyalarını Premiere'de çalıştırır.
`kopru render-dagit`, `kopru render-parca` ve `kopru proxy` buraya iş bırakır.

Neden kendi panelimiz: Premiere'in komut satırından betik çalıştırma yolu yok; ExtendScript Toolkit
Apple Silicon'da çalışmıyor; Premiere AppleScript `do script` desteklemiyor; Ornekapp paneli imzalı ve
dışarıdan komut almıyor (değiştirmek imzasını bozar).

## Kurulum (her makinede bir kez)

İmzasız olduğu için hata ayıklama kipi açılır:

- Mac: `defaults write com.adobe.CSXS.12 PlayerDebugMode 1`, sonra
  `ln -s "$PWD/premiere-panel" ~/Library/Application\ Support/Adobe/CEP/extensions/com.bridg3.kopru.render`
- Windows: `reg add HKCU\Software\Adobe\CSXS.12 /v PlayerDebugMode /t REG_SZ /d 1 /f`, sonra klasörü
  `%APPDATA%\Adobe\CEP\extensions\com.bridg3.kopru.render` olarak kopyalayın.

Premiere yeniden açılınca görünmez uzantı kendiliğinden başlar; olmazsa Pencere > Uzantılar > Köprü Render.
Günlük: `~/.cihaz-koprusu/premiere-is/panel.log`.

Güvenlik: klasöre `.jsx` yazabilen her süreç Premiere'de betik çalıştırabilir; klasör kullanıcının ev dizininde,
aynı kullanıcının zaten yapabildiğinden fazlasını vermez.
