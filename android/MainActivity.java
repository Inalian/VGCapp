package app.vgc.companion;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Intent;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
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
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import javax.net.ssl.HttpsURLConnection;

public class MainActivity extends Activity {
    static final String HOST = "vgc-app.invalid";
    private WebMessagePort iconPort;
    private WebView web;
    private final Showdown showdown = new Showdown(this);

    private String applyLauncherPreset(String preset) {
        if (!preset.matches("[0-9]{1,2}:[a-z0-9_]{1,24}")) return "failed";
        String prefix = getPackageName() + ".Launcher";
        ComponentName target = new ComponentName(getPackageName(), prefix + "Icon" + preset.replace(':', '_'));
        PackageManager manager = getPackageManager();
        Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                .setPackage(getPackageName());
        List<ComponentName> others = new ArrayList<>();
        try {
            manager.getActivityInfo(target, PackageManager.MATCH_DISABLED_COMPONENTS);
            for (ResolveInfo entry : manager.queryIntentActivities(launcher, 0)) {
                String name = entry.activityInfo.name;
                if (name.startsWith(prefix) && !name.equals(target.getClassName())) {
                    others.add(new ComponentName(getPackageName(), name));
                }
            }
            int flags = PackageManager.DONT_KILL_APP;
            if (Build.VERSION.SDK_INT >= 33) {
                List<PackageManager.ComponentEnabledSetting> changes = new ArrayList<>();
                changes.add(new PackageManager.ComponentEnabledSetting(target, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, flags));
                for (ComponentName old : others) {
                    changes.add(new PackageManager.ComponentEnabledSetting(old, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, flags));
                }
                manager.setComponentEnabledSettings(changes);
            } else {
                manager.setComponentEnabledSetting(target, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, flags);
                for (ComponentName old : others) {
                    manager.setComponentEnabledSetting(old, PackageManager.COMPONENT_ENABLED_STATE_DISABLED, flags);
                }
            }
            return "presetApplied";
        } catch (PackageManager.NameNotFoundException | RuntimeException failure) {
            return "failed";
        }
    }

    void connectAppPorts(WebView web, String address) {
        Uri origin = Uri.parse("https://" + HOST);
        if (!(origin + "/").equals(address) && !(origin + "/index.html").equals(address)) return;
        showdown.connect(web, origin);
        if (iconPort != null) iconPort.close();
        WebMessagePort[] ports = web.createWebMessageChannel();
        iconPort = ports[0];
        iconPort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort port, WebMessage message) {
                if (iconPort == port && !isFinishing()) {
                    String request = message.getData();
                    String result = request != null && request.startsWith("preset:")
                            ? applyLauncherPreset(request.substring("preset:".length())) : "failed";
                    port.postMessage(new WebMessage(result));
                }
            }
        });
        web.postWebMessage(new WebMessage("vgc-launcher-icon", new WebMessagePort[]{ports[1]}), origin);
    }

    @Override public void onBackPressed() {
        if (showdown.closeAccount()) return;
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript("(function(){try{return Boolean(window.__vgcHandleBack && window.__vgcHandleBack());}catch(e){return false;}})()", value -> {
            if (!"true".equals(value) && !isFinishing() && !isDestroyed()) {
                MainActivity.super.onBackPressed();
            }
        });
    }

    @Override protected void onDestroy() {
        showdown.destroy();
        if (iconPort != null) {
            iconPort.close();
            iconPort = null;
        }
        SyncJob.detach(this);
        web = null;
        super.onDestroy();
    }

    private static String upstreamUrl(String path) {
        if (path.matches("/upstream/vgcpastes/(index|regs/champions-[a-z0-9-]{1,60})\\.json")) {
            return "https://raw.githubusercontent.com/pizzacatz/vgcpastes-site/main/data/" + path.substring("/upstream/vgcpastes/".length());
        }
        if (path.matches("/upstream/showdown-teams/gen[0-9]+champions[a-z0-9]*\\.json")) {
            String format = path.substring(path.lastIndexOf('/') + 1, path.length() - 5);
            return "https://teams.pokemonshowdown.com/api/searchteams?format=" + format + "&count=20";
        }
        if (path.matches("/upstream/showdown-user/[a-z0-9]{1,30}\\.json")) {
            return "https://pokemonshowdown.com/users/" + path.substring(path.lastIndexOf('/') + 1);
        }
        if (path.matches("/upstream/showdown-ladder/gen[0-9]+champions[a-z0-9]*\\.json")) {
            return "https://pokemonshowdown.com/ladder/" + path.substring(path.lastIndexOf('/') + 1);
        }
        if (path.equals("/upstream/app-release-tag")) return "https://github.com/Inalian/VGCapp/releases/latest";
        if (path.equals("/upstream/app-release")) return "https://api.github.com/repos/Inalian/VGCapp/releases/latest";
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
        if (path.matches("/upstream/calc/source/[0-9a-f]{40}\\.champions\\.html")) {
            return "https://raw.githubusercontent.com/smogon/damage-calc/" + path.substring("/upstream/calc/source/".length(),path.length()-".champions.html".length()) + "/src/champions.html";
        }
        if (path.equals("/upstream/showdown-head")) {
            return "https://github.com/smogon/pokemon-showdown.git/info/refs?service=git-upload-pack";
        }
        if (path.equals("/upstream/pokeapi-head")) {
            return "https://github.com/PokeAPI/pokeapi.git/info/refs?service=git-upload-pack";
        }
        if (path.matches("/upstream/pokeapi/[0-9a-f]{40}/(pokemon_species_names|pokemon_form_names|pokemon_forms|move_names|ability_names|item_names|nature_names|version_groups|ability_flavor_text|item_flavor_text)\\.csv")) {
            String revision = path.substring("/upstream/pokeapi/".length(), path.lastIndexOf('/'));
            return "https://raw.githubusercontent.com/PokeAPI/pokeapi/" + revision + "/data/v2/csv" + path.substring(path.lastIndexOf('/'));
        }
        if (path.matches("/upstream/showdown/[0-9a-f]{40}/(config/formats|sim/(dex-formats|dex-species|team-validator|teams)|data/aliases|data/tags|data/(mods/[a-z0-9]+/|text/(zh-cn/)?)?(pokedex|formats-data|learnsets|moves|abilities|items|natures|rulesets|scripts|names))\\.ts")) {
            return "https://raw.githubusercontent.com/smogon/pokemon-showdown/" + path.substring("/upstream/showdown/".length());
        }
        if (path.equals("/upstream/stats/") || path.matches("/upstream/stats/20[0-9]{2}-(0[1-9]|1[0-2])/chaos/(gen[0-9]+champions[a-z0-9]+|gen[0-9]+nationaldex(doubles)?)-1630\\.json")) {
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
            connection.setRequestProperty("User-Agent", path.startsWith("/upstream/showdown-teams/") ? "Mozilla/5.0 VGCCompanion/0.3" : "VGCCompanion/0.3");
            if (path.equals("/upstream/showdown-head") || path.equals("/upstream/pokeapi-head")) {
                connection.setRequestProperty("Accept", "application/x-git-upload-pack-advertisement");
            }
            int status = connection.getResponseCode();
            if (path.equals("/upstream/app-release-tag")) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                String prefix = "https://github.com/Inalian/VGCapp/releases/tag/";
                String tag = location != null && location.startsWith(prefix) ? location.substring(prefix.length()) : "";
                if (status < 300 || status >= 400 || !tag.matches("v?[0-9]{1,6}\\.[0-9]{1,6}\\.[0-9]{1,6}")) {
                    return error(502, "Release Tag Unavailable");
                }
                byte[] json = ("{\"tag_name\":\"" + tag + "\"}").getBytes(StandardCharsets.UTF_8);
                return new WebResourceResponse("application/json", "UTF-8", 200, "OK",
                        Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(json));
            }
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
        web = SyncJob.attach(this);
        setContentView(web);
    }

    static WebView createWeb(Context context) {
        WebView web = new WebView(context);
        web.setVerticalScrollBarEnabled(false);
        web.setBackgroundColor(0xff101f21);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setUserAgentString(web.getSettings().getUserAgentString() + " VGCCompanion/0.3");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView view, String url) {
                if (("https://" + HOST + "/").equals(url) || ("https://" + HOST + "/index.html").equals(url)) {
                    SyncJob.connected(view);
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (HOST.equals(url.getHost())) return false;
                if (request.isForMainFrame() && request.hasGesture() && "https".equals(url.getScheme())) {
                    try {
                        context.startActivity(new Intent(Intent.ACTION_VIEW, url));
                    } catch (android.content.ActivityNotFoundException ignored) { }
                }
                return true;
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
                String mime = path.endsWith(".js") ? "application/javascript" : path.endsWith(".css") ? "text/css" : path.endsWith(".json") ? "application/json" : path.endsWith(".webp") ? "image/webp" : "text/html";
                try { return new WebResourceResponse(mime, "image/webp".equals(mime) ? null : "UTF-8", context.getAssets().open(path.substring(1))); }
                catch (IOException ignored) { return null; }
            }
        });
        web.loadUrl("https://" + HOST + "/");
        return web;
    }
}
