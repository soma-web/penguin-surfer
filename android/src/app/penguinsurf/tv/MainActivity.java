package app.penguinsurf.tv;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Thin Android TV shell: shows the Surfer game from the PC server full screen in the system WebView
 * (Chromium, WebGL2). The game itself keeps running on the PC (npm run dev), the app only loads it.
 *
 * Change the server address:  adb shell am start -n app.penguinsurf.tv/.MainActivity --es url http://IP:8080/
 */
public class MainActivity extends Activity {
    static final String DEFAULT_URL = BuildConfig.DEFAULT_URL;
    private WebView web;
    private String url;
    private boolean showingError = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        SharedPreferences prefs = getSharedPreferences("surfer", MODE_PRIVATE);
        url = prefs.getString("url", DEFAULT_URL);
        String fromIntent = getIntent().getStringExtra("url");
        if (fromIntent != null && !fromIntent.isEmpty()) {
            url = fromIntent;
            prefs.edit().putString("url", url).apply();
        }

        // Debugging via chrome://inspect (adb): console, errors, WebGL status
        WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(143, 211, 255));
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // sound right from the start, without pressing OK
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setUserAgentString(s.getUserAgentString() + " PenguinSurfTV/0.1");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                if (req.isForMainFrame()) showError(String.valueOf(err.getDescription()));
            }
        });
        setContentView(web);
        web.requestFocus();
        load();
    }

    private void load() {
        showingError = false;
        web.loadUrl(url);
    }

    private void showError(String reason) {
        showingError = true;
        String html = "<html><body style='margin:0;background:#0b3d5c;color:#f3fbff;font-family:sans-serif;"
            + "display:flex;align-items:center;justify-content:center;height:100vh;text-align:center'>"
            + "<div><div style='font-size:64px'>🐧</div>"
            + "<h1 style='font-size:44px;margin:16px 0'>Spiel-Server nicht erreichbar</h1>"
            + "<p style='font-size:26px;opacity:.85'>Starte das Spiel auf dem Server: <b>npm run dev</b> oder den Docker-Container</p>"
            + "<p style='font-size:22px;opacity:.7'>" + escape(url) + "<br/>" + escape(reason) + "</p>"
            + "<p style='font-size:26px;color:#ffb020'>Drück OK, um es nochmal zu versuchen</p></div></body></html>";
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null);
    }

    private static String escape(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        if (showingError && e.getAction() == KeyEvent.ACTION_UP
            && (e.getKeyCode() == KeyEvent.KEYCODE_DPAD_CENTER || e.getKeyCode() == KeyEvent.KEYCODE_ENTER)) {
            load();
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String u = intent.getStringExtra("url");
        if (u != null && !u.isEmpty()) {
            url = u;
            getSharedPreferences("surfer", MODE_PRIVATE).edit().putString("url", url).apply();
            load();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
