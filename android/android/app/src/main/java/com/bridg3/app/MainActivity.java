package com.bridg3.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Paylaş menüsü ve sistem kamerası eklentisi (android/yerel/paylas.js köprüsü); eklentiler super'den önce kaydedilir.
        registerPlugin(PaylasPlugin.class);
        registerPlugin(SaatOnayPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
