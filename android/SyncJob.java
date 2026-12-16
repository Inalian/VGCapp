package app.vgc.companion;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.MutableContextWrapper;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PersistableBundle;
import android.os.SystemClock;
import android.view.ViewGroup;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import org.json.JSONException;
import org.json.JSONObject;

/** One WebView owns the sync pipeline and IndexedDB, whether or not an Activity is attached.
 * All ownership changes and port callbacks run on the main thread. */
public final class SyncJob extends JobService {
    private static final int JOB = 401;
    private static final String CHANNEL = "data-sync";
    private static MainActivity activity;
    private static MutableContextWrapper context;
    private static WebView web;
    private static WebMessagePort port;
    private static SyncJob active;
    private JobParameters params;
    private static long lastNotice;
    private static int lastStep = -1;

    private static void ensureWeb(Context owner) {
        if (web == null) {
            context = new MutableContextWrapper(owner);
            web = MainActivity.createWeb(context);
        } else {
            context.setBaseContext(owner);
        }
    }

    static WebView attach(MainActivity owner) {
        activity = owner;
        ensureWeb(owner);
        if (port != null) owner.connectAppPorts(web, web.getUrl());
        return web;
    }

    static void detach(MainActivity owner) {
        if (activity != owner) return;
        activity = null;
        if (web.getParent() instanceof ViewGroup) ((ViewGroup) web.getParent()).removeView(web);
        context.setBaseContext(owner.getApplicationContext());
        releaseIfIdle();
    }

    private static void releaseIfIdle() {
        if (activity != null || active != null || web == null) return;
        clearProgress();
        if (port != null) port.close();
        port = null;
        web.destroy();
        web = null;
        context = null;
    }

    static void connected(WebView view) {
        if (view != web) return;
        if (activity != null) activity.connectAppPorts(view, view.getUrl());
        if (port != null) port.close();
        WebMessagePort[] pair = view.createWebMessageChannel();
        port = pair[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort sender, WebMessage message) {
                if (sender != port || message.getData() == null) return;
                try {
                    JSONObject data = new JSONObject(message.getData());
                    String type = data.getString("type");
                    if ("permission".equals(type)) requestNotifications();
                    if ("progress".equals(type) && (active != null || data.optBoolean("background"))) {
                        progress(data.optString("message"), data.optInt("completed"), data.optInt("total"));
                    }
                    if ("clear".equals(type)) clearProgress();
                    if ("plan".equals(type) && active == null) schedule(data.getLong("at"));
                    if ("finished".equals(type) && active != null) active.finish(data.getLong("at"));
                } catch (JSONException ignored) { }
            }
        });
        view.postWebMessage(new WebMessage("vgc-sync", new WebMessagePort[]{pair[1]}),
                Uri.parse("https://" + MainActivity.HOST));
        if (active != null) port.postMessage(new WebMessage("run"));
    }

    private static void requestNotifications() {
        if (activity != null && Build.VERSION.SDK_INT >= 33 &&
                !activity.getPreferences(MODE_PRIVATE).getBoolean("notificationAsked", false) &&
                activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            activity.getPreferences(MODE_PRIVATE).edit().putBoolean("notificationAsked", true).apply();
            activity.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, JOB);
        }
    }

    private static void schedule(long at) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        JobInfo previous = scheduler.getPendingJob(JOB);
        if (at <= 0) {
            if (previous != null) scheduler.cancel(JOB);
            return;
        }
        if (previous != null && previous.getExtras().getLong("at") == at) return;
        PersistableBundle extras = new PersistableBundle();
        extras.putLong("at", at);
        scheduler.schedule(new JobInfo.Builder(JOB, new ComponentName(context, SyncJob.class))
                .setPersisted(true).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setMinimumLatency(Math.max(0, at - System.currentTimeMillis()))
                .setExtras(extras).build());
    }

    @Override public boolean onStartJob(JobParameters job) {
        active = this;
        params = job;
        lastNotice = 0;
        if (web == null) ensureWeb(getApplicationContext());
        progress("正在检查数据…", 0, 0);
        if (port != null) port.postMessage(new WebMessage("run"));
        return true;
    }

    private static void clearProgress() {
        context.getSystemService(NotificationManager.class).cancel(JOB);
        lastStep = -1;
    }

    private static void progress(String text, int count, int total) {
        if (text.isEmpty()) return;
        long now = SystemClock.elapsedRealtime();
        if (total > 0 && count == lastStep && now - lastNotice < 750) return;
        lastStep = total == 0 ? -1 : count;
        lastNotice = now;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return;
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "数据更新", NotificationManager.IMPORTANCE_LOW));
        String title = "冠军对战助手 · 数据更新";
        if (total > 0) title += " " + Math.min(count + 1, total) + "/" + total;
        manager.notify(JOB, new Notification.Builder(context, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(title).setContentText(text).setOnlyAlertOnce(true)
                .setProgress(total, count, total == 0).setOngoing(true).setTimeoutAfter(600000).build());
    }

    private void finish(long at) {
        clearProgress();
        active = null;
        jobFinished(params, false);
        schedule(at);
        releaseIfIdle();
    }

    @Override public boolean onStopJob(JobParameters job) {
        if (active != this) return false;
        clearProgress();
        active = null;
        releaseIfIdle();
        return true;
    }
}
