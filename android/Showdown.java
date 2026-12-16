package app.vgc.companion;

import android.app.Activity;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.HashSet;
import java.util.Set;

/** Only the bundled UI gets a port. The account page has no native bridge. */
final class Showdown {
    private static final String LOGIN = "https://pokemonshowdown.com/login";
    private static final String API = "https://teams.pokemonshowdown.com/api/";
    private final Activity activity;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Set<Query> queries = new HashSet<>();
    private WebMessagePort port;
    private LinearLayout screen;
    private WebView account;

    Showdown(Activity activity) {
        this.activity = activity;
    }

    void connect(WebView app, Uri origin) {
        destroy();
        WebMessagePort[] pair = app.createWebMessageChannel();
        port = pair[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort sender, WebMessage message) {
                if (sender != port || activity.isFinishing() || activity.isDestroyed()) return;
                String data = message.getData();
                if (data == null || data.length() > 100) return;
                if ("account".equals(data)) {
                    if (screen == null) openAccount();
                    return;
                }
                String[] parts = data.split(":", 2);
                if (parts.length != 2 || !parts[0].matches("[0-9]{1,10}")) return;
                if (queries.size() >= 4) {
                    sender.postMessage(new WebMessage(parts[0] + ":null"));
                    return;
                }
                String path;
                if ("status".equals(parts[1])) path = "replays/check-login";
                else if (parts[1].matches("gen[0-9]+champions[a-z0-9]*")) {
                    path = "searchteams?format=" + parts[1] + "&count=200";
                } else return;
                new Query(parts[0], API + path).start();
            }
        });
        app.postWebMessage(new WebMessage("vgc-showdown", new WebMessagePort[]{pair[1]}), origin);
    }

    private WebView newBrowser() {
        WebView view = new WebView(activity);
        WebSettings settings = view.getSettings();
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setJavaScriptEnabled(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        return view;
    }

    private void openAccount() {
        screen = new LinearLayout(activity);
        screen.setOrientation(LinearLayout.VERTICAL);
        screen.setBackgroundColor(0xff101f21);
        LinearLayout bar = new LinearLayout(activity);
        bar.setGravity(android.view.Gravity.CENTER_VERTICAL);
        TextView label = new TextView(activity);
        label.setText("  pokemonshowdown.com");
        label.setTextColor(0xffffffff);
        bar.addView(label, new LinearLayout.LayoutParams(0, -2, 1));
        Button done = new Button(activity);
        done.setText("完成并返回");
        done.setOnClickListener(v -> closeAccount());
        bar.addView(done);
        screen.addView(bar);
        account = newBrowser();
        account.getSettings().setDomStorageEnabled(true);
        account.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                return !"https".equals(uri.getScheme()) || !"pokemonshowdown.com".equals(uri.getAuthority())
                        || !"/login".equals(uri.getPath());
            }
        });
        screen.addView(account, new LinearLayout.LayoutParams(-1, 0, 1));
        activity.addContentView(screen, new ViewGroup.LayoutParams(-1, -1));
        account.loadUrl(LOGIN);
    }

    boolean closeAccount() {
        if (screen == null) return false;
        ((ViewGroup)screen.getParent()).removeView(screen);
        screen.removeView(account);
        account.destroy();
        account = null;
        screen = null;
        CookieManager.getInstance().flush();
        if (port != null) port.postMessage(new WebMessage("closed"));
        return true;
    }

    // Navigate only to fixed read-only endpoints. WebView handles first-party sessions.
    // Only the plain text API documents are read, never the sign-in page.
    private final class Query extends WebViewClient implements Runnable {
        final WebView view = newBrowser();
        final String id, url;
        Query(String id, String url) {
            this.id = id;
            this.url = url;
        }
        void start() {
            queries.add(this);
            handler.postDelayed(this, 14000);
            view.setWebViewClient(this);
            view.loadUrl(url);
        }
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
            return true;
        }
        @Override public void onReceivedError(WebView v, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) handler.post(this);
        }
        @Override public void onPageFinished(WebView v, String address) {
            if (!queries.contains(this) || !url.equals(address) || !url.equals(v.getUrl())) return;
            v.evaluateJavascript("location.href===" + org.json.JSONObject.quote(url)
                    + " && document.contentType==='text/plain' ? document.body.textContent : null",
                    result -> finish(result));
        }
        @Override public void run() { finish("null"); }
        void finish(String result) {
            if (!queries.remove(this)) return;
            handler.removeCallbacks(this);
            view.destroy();
            if (port != null) port.postMessage(new WebMessage(id + ":" + result));
        }
    }

    void destroy() {
        if (port != null) port.close();
        port = null;
        closeAccount();
        for (Query query : new HashSet<>(queries)) query.run();
    }
}
