package com.bridg3.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/**
 * Paylaş menüsünden gelen dosyaları alır ve sistem kamerasını (ACTION_IMAGE_CAPTURE / ACTION_VIDEO_CAPTURE) açar.
 * Uygulamaya KAMERA İZNİ EKLENMEZ: çekimi sistemin kamera uygulaması yapar, biz yalnız çıktı dosyasını veririz.
 * Gelen içerik uygulama önbelleğine (cache/paylasilan, cache/kamera) kopyalanır; arayüz onu
 * /_capacitor_file_/ yoluyla okur. 100 MB üstü dosya kopyalanmaz (yalnız ad ve boyut döner, buyuk=true).
 * Önbellek temizle() ile, her açılışta ve yeni paylaşımda silinir.
 */
@CapacitorPlugin(name = "Paylas")
public class PaylasPlugin extends Plugin {
    static final long AZAMI = 100L * 1024 * 1024;
    static final long AZAMI_METIN = 1024 * 1024;
    private static final String PAYLASILAN = "paylasilan";
    private static final String KAMERA = "kamera";

    private final ExecutorService isci = Executors.newSingleThreadExecutor();
    private Future<JSObject> hazir = null;
    private File cekim = null;

    @Override
    public void load() {
        Intent amac = getActivity().getIntent();
        if (!paylasimAmaciMi(amac) || (amac.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
            // Paylaşım değilse (ya da geçmişten yeniden açılıyorsa) önceki oturumdan kalanlar silinir.
            isci.execute(() -> { sil(new File(getContext().getCacheDir(), PAYLASILAN)); sil(new File(getContext().getCacheDir(), KAMERA)); });
            return;
        }
        al(amac);
    }

    @Override
    protected void handleOnNewIntent(Intent amac) {
        if (!paylasimAmaciMi(amac)) return;
        al(amac);
        final Future<JSObject> f = hazir;
        isci.execute(() -> {
            try { notifyListeners("paylasim", f.get(), true); } catch (Exception ignored) { }
        });
    }

    /** Bekleyen paylaşım: { dosyalar: [{ ad, tur, boyut, yol, buyuk }] }; yoksa dosyalar boş. Temizlenene kadar durur. */
    @PluginMethod
    public void bekleyen(PluginCall call) {
        final Future<JSObject> f = hazir;
        isci.execute(() -> {
            try {
                call.resolve(f == null ? bos() : f.get());
            } catch (Exception e) {
                call.reject("paylasim_okunamadi");
            }
        });
    }

    @PluginMethod
    public void temizle(PluginCall call) {
        hazir = null;
        cekim = null;
        isci.execute(() -> {
            sil(new File(getContext().getCacheDir(), PAYLASILAN));
            sil(new File(getContext().getCacheDir(), KAMERA));
            call.resolve();
        });
    }

    /** tur: "foto" | "video". Sistem kamerası açılır; döner { ad, tur, boyut, yol, buyuk } ya da { iptal: true }. */
    @PluginMethod
    public void cek(PluginCall call) {
        boolean video = "video".equals(call.getString("tur"));
        File klasor = new File(getContext().getCacheDir(), KAMERA);
        sil(klasor);
        if (!klasor.mkdirs() && !klasor.isDirectory()) { call.reject("kamera_klasoru"); return; }
        String damga = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(new Date());
        File dosya = new File(klasor, (video ? "VID_" : "IMG_") + damga + (video ? ".mp4" : ".jpg"));
        Uri cikti;
        try {
            cikti = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", dosya);
        } catch (IllegalArgumentException e) {
            call.reject("kamera_dosyasi");
            return;
        }
        Intent amac = new Intent(video ? MediaStore.ACTION_VIDEO_CAPTURE : MediaStore.ACTION_IMAGE_CAPTURE);
        amac.putExtra(MediaStore.EXTRA_OUTPUT, cikti);
        // Kamera uygulamasına yalnız bu tek dosya için yazma izni (ClipData ile eski Android'de de geçerli olur).
        amac.setClipData(ClipData.newRawUri("", cikti));
        amac.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        cekim = dosya;
        try {
            startActivityForResult(call, amac, "cekimSonucu");
        } catch (android.content.ActivityNotFoundException e) {
            cekim = null;
            call.reject("kamera_yok");
        }
    }

    @ActivityCallback
    private void cekimSonucu(PluginCall call, ActivityResult sonuc) {
        File dosya = cekim;
        cekim = null;
        if (call == null) return;
        if (sonuc.getResultCode() != Activity.RESULT_OK || dosya == null || !dosya.isFile() || dosya.length() == 0) {
            if (dosya != null) dosya.delete();
            JSObject iptal = new JSObject();
            iptal.put("iptal", true);
            call.resolve(iptal);
            return;
        }
        String ad = dosya.getName();
        String tur = ad.endsWith(".mp4") ? "video/mp4" : "image/jpeg";
        call.resolve(ogeYaz(ad, tur, dosya.length(), dosya, dosya.length() > AZAMI));
    }

    // --- Paylaşımı alma ---

    private static boolean paylasimAmaciMi(Intent amac) {
        return amac != null && (Intent.ACTION_SEND.equals(amac.getAction()) || Intent.ACTION_SEND_MULTIPLE.equals(amac.getAction()));
    }

    private static JSObject bos() {
        JSObject o = new JSObject();
        o.put("dosyalar", new JSArray());
        return o;
    }

    private static JSObject ogeYaz(String ad, String tur, long boyut, File yol, boolean buyuk) {
        JSObject o = new JSObject();
        o.put("ad", ad);
        o.put("tur", tur == null ? "application/octet-stream" : tur);
        o.put("boyut", boyut);
        o.put("yol", buyuk || yol == null ? null : yol.getAbsolutePath());
        o.put("buyuk", buyuk);
        return o;
    }

    /** Amaçtaki içeriği arka planda önbelleğe alır; sonuç hazir'dan okunur. Amaç işlenmiş sayılır (yeniden açılışta tekrar gelmesin). */
    private void al(Intent amac) {
        final String eylem = amac.getAction();
        final ArrayList<Uri> adresler = adresler(amac);
        final String metin = amac.getStringExtra(Intent.EXTRA_TEXT);
        amac.setAction(Intent.ACTION_MAIN);
        amac.removeExtra(Intent.EXTRA_STREAM);
        amac.setClipData(null);
        hazir = isci.submit(() -> {
            File kok = new File(getContext().getCacheDir(), PAYLASILAN);
            sil(kok);
            kok.mkdirs();
            JSArray dosyalar = new JSArray();
            int sira = 0;
            for (Uri uri : adresler) {
                try {
                    JSObject o = kopyala(uri, new File(kok, String.valueOf(sira++)));
                    if (o != null) dosyalar.put(o);
                } catch (Exception ignored) { /* okunamayan içerik atlanır */ }
            }
            // Akışsız paylaşım (örn. tarayıcıdan bağlantı/metin): metin dosyası olarak alınır.
            if (dosyalar.length() == 0 && metin != null && !metin.trim().isEmpty() && Intent.ACTION_SEND.equals(eylem)) {
                byte[] bayt = metin.getBytes(StandardCharsets.UTF_8);
                if (bayt.length <= AZAMI_METIN) {
                    File klasor = new File(kok, "metin");
                    klasor.mkdirs();
                    File f = new File(klasor, "paylasilan-metin.txt");
                    try (OutputStream c = new FileOutputStream(f)) { c.write(bayt); }
                    dosyalar.put(ogeYaz(f.getName(), "text/plain", f.length(), f, false));
                }
            }
            JSObject sonuc = new JSObject();
            sonuc.put("dosyalar", dosyalar);
            return sonuc;
        });
    }

    @SuppressWarnings("deprecation")
    private ArrayList<Uri> adresler(Intent amac) {
        ArrayList<Uri> l = new ArrayList<>();
        if (Intent.ACTION_SEND_MULTIPLE.equals(amac.getAction())) {
            ArrayList<Uri> a = Build.VERSION.SDK_INT >= 33
                ? amac.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class)
                : amac.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (a != null) l.addAll(a);
        } else {
            Uri u = Build.VERSION.SDK_INT >= 33 ? amac.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class) : amac.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) l.add(u);
        }
        ClipData cd = amac.getClipData();
        if (l.isEmpty() && cd != null) for (int i = 0; i < cd.getItemCount(); i++) if (cd.getItemAt(i).getUri() != null) l.add(cd.getItemAt(i).getUri());
        return l;
    }

    /** Yalnız content:// ve başka uygulamanın sağlayıcısı kabul edilir (file:// ya da bu uygulamanın kendi dosyaları değil). */
    private boolean guvenliAdres(Uri uri) {
        if (uri == null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())) return false;
        String sahip = uri.getAuthority();
        return sahip != null && !sahip.startsWith(getContext().getPackageName() + ".");
    }

    private JSObject kopyala(Uri uri, File klasor) throws Exception {
        if (!guvenliAdres(uri)) return null;
        ContentResolver cr = getContext().getContentResolver();
        String ad = null;
        long boyut = -1;
        try (Cursor c = cr.query(uri, new String[] { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                if (!c.isNull(0)) ad = c.getString(0);
                if (!c.isNull(1)) boyut = c.getLong(1);
            }
        } catch (Exception ignored) { }
        String tur = cr.getType(uri);
        ad = adTemizle(ad, tur);
        if (boyut > AZAMI) return ogeYaz(ad, tur, boyut, null, true);
        if (!klasor.mkdirs() && !klasor.isDirectory()) return null;
        File hedef = new File(klasor, ad);
        long toplam = 0;
        try (InputStream g = cr.openInputStream(uri); OutputStream c = new FileOutputStream(hedef)) {
            if (g == null) return null;
            byte[] tampon = new byte[64 * 1024];
            int n;
            while ((n = g.read(tampon)) > 0) {
                toplam += n;
                if (toplam > AZAMI) break;
                c.write(tampon, 0, n);
            }
        }
        if (toplam > AZAMI) {
            // Boyutu bildirmeyen kaynak sınırı aştı: kopya silinir, uyarı için ad ve alt sınır döner.
            hedef.delete();
            return ogeYaz(ad, tur, boyut > 0 ? boyut : toplam, null, true);
        }
        return ogeYaz(ad, tur, hedef.length(), hedef, false);
    }

    /** Dosya adı: yol ayracı ve denetim karakterleri atılır; ad yoksa türden uzantı verilir. */
    static String adTemizle(String ad, String tur) {
        String a = ad == null ? "" : ad.replaceAll("[\\\\/\\x00-\\x1f]", "_").trim();
        if (a.equals(".") || a.equals("..")) a = "";
        if (a.length() > 200) {
            int nokta = a.lastIndexOf('.');
            String uz = nokta > 0 && a.length() - nokta <= 10 ? a.substring(nokta) : "";
            a = a.substring(0, 200 - uz.length()) + uz;
        }
        if (a.isEmpty()) {
            String uz = tur == null ? null : MimeTypeMap.getSingleton().getExtensionFromMimeType(tur);
            a = "paylasilan" + (uz == null ? "" : "." + uz);
        }
        return a;
    }

    private static void sil(File f) {
        if (f == null || !f.exists()) return;
        File[] alt = f.listFiles();
        if (alt != null) for (File a : alt) sil(a);
        f.delete();
    }
}
