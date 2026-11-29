package app.vgc.companion;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import javax.net.ssl.HttpsURLConnection;

public class MainActivity extends Activity {
    private static final String HOST = "vgc-app.invalid";

    private static String upstreamUrl(String path) {
        if (path.equals("/upstream/calc/latest")) return "https://registry.npmjs.org/@smogon%2fcalc/latest";
        if (path.matches("/upstream/calc/[0-9]{1,5}\\.[0-9]{1,5}\\.[0-9]{1,5}\\.tgz")) {
            return "https://registry.npmjs.org/@smogon/calc/-/calc-" + path.substring("/upstream/calc/".length());
        }
        if (path.matches("/upstream/calc/source/[0-9a-f]{40}\\.js")) {
            return "https://raw.githubusercontent.com/smogon/damage-calc/" + path.substring("/upstream/calc/source/".length(),path.length()-3) + "/src/js/shared_controls.js";
        }
        if (path.matches("/upstream/calc/source/[0-9a-f]{40}\\.html")) {
            return "https://raw.githubusercontent.com/smogon/damage-calc/" + path.substring("/upstream/calc/source/".length(),path.length()-5) + "/src/index.html";
        }
        if (path.equals("/upstream/showdown-head")) {
            return "https://github.com/smogon/pokemon-showdown.git/info/refs?service=git-upload-pack";
        }
        if (path.equals("/upstream/names")) {
            return "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon_species_names.csv";
        }
        if (path.matches("/upstream/pokeapi/(pokemon_form_names|pokemon_forms|move_names|ability_names|item_names|nature_names|version_groups|ability_flavor_text|item_flavor_text)\\.csv")) {
            return "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/" + path.substring("/upstream/pokeapi/".length());
        }
        if (path.matches("/upstream/showdown/[0-9a-f]{40}/(config/formats|sim/(dex-formats|team-validator)|data/aliases|data/tags|data/(mods/[a-z0-9]+/|text/(zh-cn/)?)?(pokedex|formats-data|learnsets|moves|abilities|items|natures|rulesets|scripts|names))\\.ts")) {
            return "https://raw.githubusercontent.com/smogon/pokemon-showdown/" + path.substring("/upstream/showdown/".length());
        }
        if (path.equals("/upstream/stats/") || path.matches("/upstream/stats/20[0-9]{2}-(0[1-9]|1[0-2])/chaos/(gen[0-9]+champions[a-z0-9]+|gen9nationaldex(doubles)?)-1630\\.json")) {
            return "https://www.smogon.com" + path.substring("/upstream".length());
        }
        if (path.matches("/upstream/battle-data/rankings/(Singles|Doubles)")) {
            return "https://championsbattledata.com/api/rankings?format=" + path.substring(path.lastIndexOf('/') + 1);
        }
        if (path.matches("/upstream/battle-data/battle/(Singles|Doubles)/[a-z0-9]{1,60}")) {
            return "https://championsbattledata.com/api/battle/" + path.substring("/upstream/battle-data/battle/".length());
        }
        return null;
    }

    private static WebResourceResponse error(int status, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", status, reason, Collections.emptyMap(),
                new ByteArrayInputStream(reason.getBytes(StandardCharsets.UTF_8)));
    }

    private static WebResourceResponse upstream(String path) {
        String url = upstreamUrl(path);
        if (url == null) return error(404, "Not Found");
        HttpsURLConnection connection = null;
        try {
            connection = (HttpsURLConnection) new URL(url).openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(25000);
            connection.setRequestProperty("User-Agent", "VGCCompanion/0.3");
            if (path.equals("/upstream/showdown-head")) {
                connection.setRequestProperty("Accept", "application/x-git-upload-pack-advertisement");
            }
            int status = connection.getResponseCode();
            if (status != 200) {
                connection.disconnect();
                if (status == 404) return error(404, "Not Found");
                if (status == 429) return error(429, "Too Many Requests");
                return error(502, "Upstream Error");
            }
            final HttpsURLConnection active = connection;
            InputStream stream = new FilterInputStream(active.getInputStream()) {
                @Override public void close() throws IOException {
                    try { super.close(); } finally { active.disconnect(); }
                }
            };
            return new WebResourceResponse(path.endsWith(".tgz") ? "application/octet-stream" : "text/plain", path.endsWith(".tgz") ? null : "UTF-8", 200, "OK",
                    Collections.singletonMap("Cache-Control", "no-store"), stream);
        } catch (IOException failure) {
            if (connection != null) connection.disconnect();
            return error(502, "Upstream Unavailable");
        }
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        WebView web = new WebView(this);
        web.setVerticalScrollBarEnabled(false);
        web.setOnLongClickListener(view -> true);
        web.setLongClickable(false);
        web.setBackgroundColor(0xff101f21);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setUserAgentString(web.getSettings().getUserAgentString() + " VGCCompanion/0.3");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !HOST.equals(request.getUrl().getHost());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!HOST.equals(request.getUrl().getHost())) return null;
                String path = request.getUrl().getPath();
                if (path == null || path.equals("/")) path = "/index.html";
                if (path.startsWith("/upstream/")) {
                    if (!"GET".equals(request.getMethod())) return error(405, "Method Not Allowed");
                    return upstream(path);
                }
                if (!path.matches("/(index\\.html|snapshot\\.json|assets/[A-Za-z0-9_.-]+)")) return null;
                String mime = path.endsWith(".js") ? "application/javascript" : path.endsWith(".css") ? "text/css" : path.endsWith(".json") ? "application/json" : "text/html";
                try { return new WebResourceResponse(mime, "UTF-8", getAssets().open(path.substring(1))); }
                catch (IOException ignored) { return null; }
            }
        });
        setContentView(web);
        web.loadUrl("https://" + HOST + "/");
    }
}
