package com.bridg3.app;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// Saatin müzik tuşlarıyla (▶ = onayla, ⏭ = reddet) bekleyen onayları yanıtlama eklentisi (android/yerel/saat-onay.js).
@CapacitorPlugin(name = "SaatOnay")
public class SaatOnayPlugin extends Plugin {
    private static final String TERCIH_ADI = "bridg3_saat_onay";
    private static final String ANAHTAR_ACIK = "acik";
    private static final String ANAHTAR_BILDIRIM = "bildirim";

    private static SaatOnayPlugin ornek;
    private static String bekleyenKarar;
    private static String bekleyenOnayId;

    @Override
    public void load() {
        ornek = this;
    }

    public static boolean acikMi(Context baglam) {
        SharedPreferences p = baglam.getSharedPreferences(TERCIH_ADI, Context.MODE_PRIVATE);
        return p.getBoolean(ANAHTAR_ACIK, true);
    }

    public static String bildirimMetni(Context baglam) {
        SharedPreferences p = baglam.getSharedPreferences(TERCIH_ADI, Context.MODE_PRIVATE);
        return p.getString(ANAHTAR_BILDIRIM, "Saatten yanıt: ▶ onayla · ⏭ reddet");
    }

    public static void tusGeldi(String karar) {
        tusGeldi(karar, null);
    }

    public static void tusGeldi(String karar, String onayId) {
        SaatOnayPlugin p = ornek;
        if (p != null && p.hasListeners("tus")) {
            JSObject veri = new JSObject();
            veri.put("karar", karar);
            if (onayId != null) veri.put("id", onayId);
            p.notifyListeners("tus", veri, true);
        } else {
            bekleyenKarar = karar;
            bekleyenOnayId = onayId;
        }
    }

    public static void bildirimGeldi() {
        bildirimGeldi(null);
    }

    public static void bildirimGeldi(String onayId) {
        SaatOnayPlugin p = ornek;
        if (p != null) {
            JSObject veri = new JSObject();
            veri.put("onay", true);
            if (onayId != null) veri.put("id", onayId);
            p.notifyListeners("bildirim", veri, true);
        }
    }

    @PluginMethod
    public void ac(PluginCall cagri) {
        Context baglam = getContext();
        if (!acikMi(baglam)) {
            cagri.resolve();
            return;
        }
        String bildirim = cagri.getString("bildirim", bildirimMetni(baglam));
        Long sure = cagri.getLong("sureMs", SaatOnayService.VARSAYILAN_SURE_MS);
        long sureMs = sure != null ? sure : SaatOnayService.VARSAYILAN_SURE_MS;
        String onayId = cagri.getString("id", null);
        SaatOnayService.baslat(baglam, bildirim, sureMs, onayId);
        cagri.resolve();
    }

    @PluginMethod
    public void kapat(PluginCall cagri) {
        SaatOnayService.durdur(getContext());
        cagri.resolve();
    }

    @PluginMethod
    public void ayar(PluginCall cagri) {
        Context baglam = getContext();
        Boolean acik = cagri.getBoolean("acik", true);
        boolean deger = acik == null || acik;
        String bildirim = cagri.getString("bildirim", null);
        SharedPreferences.Editor duzen = baglam.getSharedPreferences(TERCIH_ADI, Context.MODE_PRIVATE).edit();
        duzen.putBoolean(ANAHTAR_ACIK, deger);
        if (bildirim != null && !bildirim.isEmpty()) {
            duzen.putString(ANAHTAR_BILDIRIM, bildirim);
        }
        duzen.apply();
        if (!deger) {
            SaatOnayService.durdur(baglam);
        }
        cagri.resolve();
    }

    @PluginMethod
    public void bekleyen(PluginCall cagri) {
        JSObject sonuc = new JSObject();
        sonuc.put("karar", bekleyenKarar);
        if (bekleyenOnayId != null) sonuc.put("id", bekleyenOnayId);
        bekleyenKarar = null;
        bekleyenOnayId = null;
        cagri.resolve(sonuc);
    }
}
