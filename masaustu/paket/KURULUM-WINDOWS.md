# Bridg3 Windows kurulumu

Bu paket 64 bit Windows 10 ve 11 içindir. Telefon olarak Android kullanılır.

## Önce bunlar kurulu olsun

Bridg3 bu üç programla çalışıyor. Kurulu değilse sırayla kurun:

1. **Node.js (LTS sürümü)**: https://nodejs.org adresinden "LTS" yazan sürümü indirip kurun (24 ya da üstü).
2. **Git for Windows**: https://git-scm.com/download/win adresinden indirip kurun. Claude Code Windows'ta buna ihtiyaç duyuyor. Kurulumdaki soruları varsayılan haliyle geçebilirsiniz.
3. **Claude Code**: PowerShell'i açıp şunu yapıştırın, sonra `claude` yazıp bir kez giriş yapın. Ayrıntılar: https://docs.claude.com/en/docs/claude-code/setup

```
irm https://claude.ai/install.ps1 | iex
```

## Kurulum

1. Zip'e sağ tıklayın, **Tümünü ayıkla** deyin. Kalıcı bir yere çıkarın, örneğin `Belgeler\Bridg3`. Zip'in içinden çalıştırmayın.
2. Çıkan klasörde **Bridg3.exe**'ye çift tıklayın.
3. Mavi bir "Windows bilgisayarınızı korudu" penceresi çıkabilir. Uygulama imzasız olduğu için bu normal. **Ek bilgi**'ye, sonra **Yine de çalıştır**'a basın.
4. Güvenlik duvarı izin isterse **Özel ağlar** kutusu işaretliyken **İzin ver** deyin. Telefon bilgisayara bu yoldan bağlanıyor.
5. Açılan kurulum sihirbazındaki adımları izleyin.
6. Son adımda ekranda bir QR kod çıkar. Telefonda Bridg3'ü açıp bu kodu okutun.

## Bir sorun olursa

- Sihirbaz "Claude bulunamadı" derse Claude Code kurulumundan sonra Bridg3'ü kapatıp yeniden açın.
- Günlük dosyası: `%LOCALAPPDATA%\Bridg3 Desktop\Logs\masaustu-calisma.log`. Sorun yaşarsanız bu dosyayı gönderin.
