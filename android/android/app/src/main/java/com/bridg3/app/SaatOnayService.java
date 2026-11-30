package com.bridg3.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.KeyEvent;

// Bekleyen onay varken saatin müzik tuşlarını (▶ = onayla, ⏭ = reddet) yakalayan kısa ömürlü MediaSession + ön plan servisi.
// Aolon saat (com.yc.aolon) tuşları Android'e KEYCODE_MEDIA_PLAY / KEYCODE_MEDIA_NEXT olarak verir; Android bu tuşları yalnız
// son ses çalan etkin MediaSession'a yönlendirir. Bu yüzden kısa sessiz PCM tampon çalınır + PlaybackState PLAYING yapılır.
public class SaatOnayService extends Service {
    public static final String EYLEM_AC = "com.bridg3.app.SAAT_ONAY_AC";
    public static final String EYLEM_KAPAT = "com.bridg3.app.SAAT_ONAY_KAPAT";
    public static final long VARSAYILAN_SURE_MS = 120_000L;
    private static final String KANAL_ID = "saat_onay_medya";
    private static final int BILDIRIM_ID = 4113;

    private static final Handler anaDal = new Handler(Looper.getMainLooper());
    private static MediaSession oturum;
    private static AudioTrack sessizIz;
    private static AudioFocusRequest odakIstegi;
    private static AudioManager sesYoneticisi;
    private static long sonTusZamani = 0L;
    private static Runnable zamanAsimi;
    private static SaatOnayService aktifServis;
    private static String aktifOnayId;

    public static void baslat(Context baglam, String bildirimMetni, long sureMs) {
        baslat(baglam, bildirimMetni, sureMs, null);
    }

    public static void baslat(Context baglam, String bildirimMetni, long sureMs, String onayId) {
        final Context uygulama = baglam.getApplicationContext();
        final long gecerliSure = sureMs > 0 ? Math.min(sureMs, VARSAYILAN_SURE_MS) : VARSAYILAN_SURE_MS;
        final String metin = (bildirimMetni != null && !bildirimMetni.isEmpty())
                ? bildirimMetni
                : "Saatten yanıt: ▶ onayla · ⏭ reddet";
        anaDal.post(() -> {
            oturumAc(uygulama, gecerliSure, onayId);
            try {
                Intent niyet = new Intent(uygulama, SaatOnayService.class);
                niyet.setAction(EYLEM_AC);
                niyet.putExtra("bildirim", metin);
                niyet.putExtra("sureMs", gecerliSure);
                if (onayId != null) niyet.putExtra("onayId", onayId);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    uygulama.startForegroundService(niyet);
                } else {
                    uygulama.startService(niyet);
                }
            } catch (Throwable ignored) {
                // Arka plan kısıtlaması ön plan servisini engellese bile MediaSession + sessiz AudioTrack açık kalır.
            }
        });
    }

    public static void durdur(Context baglam) {
        final Context uygulama = baglam.getApplicationContext();
        anaDal.post(() -> {
            oturumKapat();
            try {
                if (aktifServis != null) {
                    aktifServis.stopForeground(true);
                    aktifServis.stopSelf();
                    aktifServis = null;
                } else {
                    uygulama.stopService(new Intent(uygulama, SaatOnayService.class));
                }
            } catch (Throwable ignored) {}
        });
    }

    private static void oturumAc(Context baglam, long sureMs, String onayId) {
        if (onayId != null && !onayId.isEmpty()) {
            aktifOnayId = onayId;
        }
        if (zamanAsimi != null) {
            anaDal.removeCallbacks(zamanAsimi);
            zamanAsimi = null;
        }
        if (oturum == null) {
            oturum = new MediaSession(baglam, "Bridg3SaatOnay");
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                oturum.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
            }
            oturum.setCallback(new MediaSession.Callback() {
                @Override
                public boolean onMediaButtonEvent(Intent mediaButtonIntent) {
                    if (mediaButtonIntent == null) return false;
                    KeyEvent olay = mediaButtonIntent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                    if (olay == null) return false;
                    if (olay.getAction() != KeyEvent.ACTION_DOWN || olay.getRepeatCount() > 0) {
                        return true;
                    }
                    int kod = olay.getKeyCode();
                    if (kod == KeyEvent.KEYCODE_MEDIA_PLAY
                            || kod == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
                        kararVer(baglam, "onay");
                        return true;
                    }
                    if (kod == KeyEvent.KEYCODE_MEDIA_PAUSE
                            || kod == KeyEvent.KEYCODE_HEADSETHOOK) {
                        // PAUSE ve HEADSETHOOK (kulaklık tek tuşu) onay üretmez, yok sayılır.
                        return true;
                    }
                    if (kod == KeyEvent.KEYCODE_MEDIA_NEXT) {
                        kararVer(baglam, "red");
                        return true;
                    }
                    return super.onMediaButtonEvent(mediaButtonIntent);
                }

                @Override
                public void onPlay() {
                    kararVer(baglam, "onay");
                }

                @Override
                public void onPause() {
                    // PAUSE onay üretmez, yok sayılır.
                }

                @Override
                public void onSkipToNext() {
                    kararVer(baglam, "red");
                }
            }, anaDal);
        }

        AudioAttributes nitelik = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build();
        oturum.setPlaybackToLocal(nitelik);

        sesOdagiAl(baglam, nitelik);
        sessizSesCal(nitelik);

        MediaMetadata ustveri = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, "Bridg3")
                .putString(MediaMetadata.METADATA_KEY_ARTIST, "▶ onayla · ⏭ reddet")
                .build();
        oturum.setMetadata(ustveri);

        PlaybackState durum = new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY
                        | PlaybackState.ACTION_PAUSE
                        | PlaybackState.ACTION_PLAY_PAUSE
                        | PlaybackState.ACTION_SKIP_TO_NEXT
                        | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
                .setState(PlaybackState.STATE_PLAYING, 0L, 1.0f, SystemClock.elapsedRealtime())
                .build();
        oturum.setPlaybackState(durum);
        oturum.setActive(true);

        zamanAsimi = () -> durdur(baglam);
        anaDal.postDelayed(zamanAsimi, sureMs);
    }

    private static void kararVer(Context baglam, String karar) {
        long simdi = SystemClock.elapsedRealtime();
        if (simdi - sonTusZamani < 500L) return;
        sonTusZamani = simdi;
        String bagliId = aktifOnayId;
        uyanikTut(baglam, 10_000L);
        durdur(baglam);
        SaatOnayPlugin.tusGeldi(karar, bagliId);
    }

    private static void sesOdagiAl(Context baglam, AudioAttributes nitelik) {
        try {
            sesYoneticisi = (AudioManager) baglam.getSystemService(Context.AUDIO_SERVICE);
            if (sesYoneticisi == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if (odakIstegi == null) {
                    odakIstegi = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                            .setAudioAttributes(nitelik)
                            .setOnAudioFocusChangeListener(degisim -> {})
                            .build();
                }
                sesYoneticisi.requestAudioFocus(odakIstegi);
            } else {
                sesYoneticisi.requestAudioFocus(degisim -> {}, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
            }
        } catch (Throwable ignored) {}
    }

    private static void sessizSesCal(AudioAttributes nitelik) {
        sessizSesKapat();
        try {
            int ornekHizi = 8000;
            int ornekSayisi = ornekHizi / 2; // 0.5 sn sessiz PCM
            byte[] tampon = new byte[ornekSayisi * 2];
            AudioFormat bicim = new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(ornekHizi)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build();
            sessizIz = new AudioTrack(
                    nitelik,
                    bicim,
                    tampon.length,
                    AudioTrack.MODE_STATIC,
                    AudioManager.AUDIO_SESSION_ID_GENERATE
            );
            sessizIz.write(tampon, 0, tampon.length);
            sessizIz.play();
        } catch (Throwable ignored) {}
    }

    private static void sessizSesKapat() {
        if (sessizIz != null) {
            try { sessizIz.stop(); } catch (Throwable ignored) {}
            try { sessizIz.release(); } catch (Throwable ignored) {}
            sessizIz = null;
        }
    }

    private static void oturumKapat() {
        aktifOnayId = null;
        if (zamanAsimi != null) {
            anaDal.removeCallbacks(zamanAsimi);
            zamanAsimi = null;
        }
        sessizSesKapat();
        if (oturum != null) {
            try {
                PlaybackState durdu = new PlaybackState.Builder()
                        .setState(PlaybackState.STATE_STOPPED, 0L, 0.0f, SystemClock.elapsedRealtime())
                        .build();
                oturum.setPlaybackState(durdu);
                oturum.setActive(false);
                oturum.release();
            } catch (Throwable ignored) {}
            oturum = null;
        }
        if (sesYoneticisi != null) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && odakIstegi != null) {
                    sesYoneticisi.abandonAudioFocusRequest(odakIstegi);
                } else {
                    sesYoneticisi.abandonAudioFocus( null);
                }
            } catch (Throwable ignored) {}
        }
    }

    static void uyanikTut(Context baglam, long sureMs) {
        try {
            PowerManager pm = (PowerManager) baglam.getSystemService(Context.POWER_SERVICE);
            if (pm == null) return;
            PowerManager.WakeLock kilit = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Bridg3:SaatOnay");
            kilit.setReferenceCounted(false);
            kilit.acquire(sureMs);
        } catch (Throwable ignored) {}
    }

    @Override
    public int onStartCommand(Intent niyet, int bayraklar, int baslangicId) {
        aktifServis = this;
        if (niyet == null || !EYLEM_AC.equals(niyet.getAction())) {
            oturumKapat();
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }
        String bildirimMetni = niyet.getStringExtra("bildirim");
        if (bildirimMetni == null || bildirimMetni.isEmpty()) {
            bildirimMetni = "Saatten yanıt: ▶ onayla · ⏭ reddet";
        }
        long sureMs = niyet.getLongExtra("sureMs", VARSAYILAN_SURE_MS);
        String onayId = niyet.getStringExtra("onayId");
        onPlanBildirimiGoster(bildirimMetni);
        oturumAc(getApplicationContext(), sureMs, onayId);
        return START_NOT_STICKY;
    }

    private void onPlanBildirimiGoster(String metin) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm != null) {
                NotificationChannel kanal = new NotificationChannel(
                        KANAL_ID,
                        "Bridg3 Saat Onayı",
                        NotificationManager.IMPORTANCE_LOW
                );
                kanal.setSound(null, null);
                kanal.enableVibration(false);
                nm.createNotificationChannel(kanal);
            }
            Intent acNiyet = new Intent(this, MainActivity.class);
            PendingIntent bekleyen = PendingIntent.getActivity(
                    this,
                    0,
                    acNiyet,
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                            ? PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                            : PendingIntent.FLAG_UPDATE_CURRENT
            );
            Notification.Builder kurucu = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(this, KANAL_ID)
                    : new Notification.Builder(this);
            Notification bildirim = kurucu
                    .setContentTitle("Bridg3")
                    .setContentText(metin)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentIntent(bekleyen)
                    .setOngoing(true)
                    .build();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(BILDIRIM_ID, bildirim, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(BILDIRIM_ID, bildirim);
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onDestroy() {
        if (aktifServis == this) aktifServis = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent niyet) {
        return null;
    }
}
