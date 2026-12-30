package cd.newket.app;

import android.app.NotificationManager;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;
import org.json.JSONException;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "NewKetMain";
    private final Handler callHandler = new Handler(Looper.getMainLooper());
    private int deliveryGeneration = 0;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LiveActivityPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        super.onCreate(savedInstanceState);
        configureAndroidWebViewAndStatusBar();
        if (getIntent() == null || !"incoming-call".equals(getIntent().getStringExtra("type"))) {
            requestFullScreenIntentPermissionIfNeeded();
        }
        handleCallIntent(getIntent());
    }

    /**
     * Évite le zoom automatique Android (taille de police système) et le flash blanc
     * dans la barre de statut au démarrage, pour un rendu cohérent avec iOS.
     */
    private void configureAndroidWebViewAndStatusBar() {
        try {
            if (getWindow() != null) {
                getWindow().setStatusBarColor(Color.parseColor("#1f2937"));
                WindowInsetsControllerCompat controller =
                    new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
                controller.setAppearanceLightStatusBars(false);
            }
        } catch (Exception e) {
            Log.w(TAG, "Impossible de configurer la barre de statut Android", e);
        }
        try {
            if (bridge != null && bridge.getWebView() != null) {
                WebView webView = bridge.getWebView();
                WebSettings settings = webView.getSettings();
                settings.setTextZoom(100);
            }
        } catch (Exception e) {
            Log.w(TAG, "Impossible de fixer textZoom à 100 sur la WebView", e);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleCallIntent(intent);
    }

    /**
     * Android 14+ (API 34) : USE_FULL_SCREEN_INTENT n'est plus accordée automatiquement.
     * On redirige l'utilisateur vers les paramètres système pour l'accorder manuellement.
     * Sans cette permission, l'écran d'appel entrant n'apparaît pas sur l'écran verrouillé.
     */
    private void requestFullScreenIntentPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) { // API 34
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null && !nm.canUseFullScreenIntent()) {
                if (getPreferences(MODE_PRIVATE).getBoolean("full_screen_settings_shown", false)) return;
                getPreferences(MODE_PRIVATE).edit().putBoolean("full_screen_settings_shown", true).apply();
                Log.w(TAG, "USE_FULL_SCREEN_INTENT non accordée — redirection vers paramètres.");
                try {
                    Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                    intent.setData(Uri.parse("package:" + getPackageName()));
                    startActivity(intent);
                } catch (Exception e) {
                    Log.e(TAG, "Impossible d'ouvrir les paramètres USE_FULL_SCREEN_INTENT", e);
                }
            }
        }
    }

    private void handleCallIntent(Intent intent) {
        if (intent == null) return;
        String type = intent.getStringExtra("type");
        if ("incoming-call".equals(type)) {
            final String orderId = intent.getStringExtra("order_id") != null ? intent.getStringExtra("order_id") : "";
            final String openChat = intent.getStringExtra("open_chat") != null ? intent.getStringExtra("open_chat") : "1";
            final String autoAnswer = intent.getStringExtra("auto_answer") != null ? intent.getStringExtra("auto_answer") : "1";

            int generation = ++deliveryGeneration;
            deliverCall(generation, SystemClock.elapsedRealtime() + 60000, orderId, openChat, autoAnswer);
        }
    }

    private void deliverCall(int generation, long deadline, String orderId, String openChat, String autoAnswer) {
        if (generation != deliveryGeneration || isFinishing() || isDestroyed()
                || SystemClock.elapsedRealtime() >= deadline) return;
        if (bridge == null || bridge.getWebView() == null) {
            callHandler.postDelayed(() -> deliverCall(generation, deadline, orderId, openChat, autoAnswer), 500);
            return;
        }
        try {
            JSONObject detail = new JSONObject();
            detail.put("order_id", orderId);
            detail.put("openChat", openChat);
            detail.put("autoAnswer", autoAnswer);
            String js = "(function(){ if (!window.newketNativeCallListenerReady) return false;"
                + "const detail = " + detail.toString() + ";"
                + "localStorage.setItem('nk_auto_open_order_id', detail.order_id);"
                + "localStorage.setItem('nk_auto_open_chat', detail.openChat);"
                + "localStorage.setItem('nk_auto_answer_call', detail.autoAnswer);"
                + "window.dispatchEvent(new CustomEvent('newket:native_call_answered', {detail}));"
                + "return true; })();";
            bridge.getWebView().evaluateJavascript(js, result -> {
                if (generation != deliveryGeneration) return;
                if ("true".equals(result)) {
                    if (getIntent() != null) getIntent().removeExtra("type");
                } else {
                    callHandler.postDelayed(() -> deliverCall(generation, deadline, orderId, openChat, autoAnswer), 500);
                }
            });
        } catch (JSONException e) {
            Log.w(TAG, "Impossible de préparer les données de l'appel", e);
        }
    }

    @Override
    public void onDestroy() {
        deliveryGeneration++;
        callHandler.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}

