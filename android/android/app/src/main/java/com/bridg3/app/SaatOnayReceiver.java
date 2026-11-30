package com.bridg3.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

// Arka planda / ekran kapalıyken FCM onay bildirimi geldiğinde MediaSession'ı hemen açar ve WebView'a haber verir.
public class SaatOnayReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context baglam, Intent niyet) {
        if (baglam == null || niyet == null) return;
        Bundle ekler = niyet.getExtras();
        if (ekler == null) return;
        if (!onayBildirimiMi(ekler)) return;
        if (!SaatOnayPlugin.acikMi(baglam)) return;

        String onayId = onayIdCikar(ekler);
        SaatOnayService.uyanikTut(baglam, 15_000L);
        SaatOnayService.baslat(baglam, SaatOnayPlugin.bildirimMetni(baglam), SaatOnayService.VARSAYILAN_SURE_MS, onayId);
        SaatOnayPlugin.bildirimGeldi(onayId);
    }

    private static boolean onayBildirimiMi(Bundle ekler) {
        return "1".equals(ekler.getString("onay"));
    }

    private static String onayIdCikar(Bundle ekler) {
        String id = ekler.getString("id");
        if (id != null && !id.isEmpty()) return id;
        String etiket = ekler.getString("etiket");
        if (etiket != null && etiket.startsWith("izin-") && etiket.length() > 5) {
            return etiket.substring(5);
        }
        return null;
    }
}
