package cn.dsh.pocket;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognizerIntent;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

/**
 * A small, dependency-free native shell around the bundled DSH Pocket web UI.
 *
 * The web layer owns pairing, session state, the live event stream and all UI.
 * This activity contributes the Android window, the {@code dshpocket://pair}
 * deep link, hardware back handling and two clipboard helpers. It deliberately
 * never loads arbitrary remote pages in the WebView; links open in the system
 * browser instead.
 */
public class MainActivity extends Activity {
    private static final String START_URL = "file:///android_asset/www/index.html";
    private static final String ASSET_PREFIX = "file:///android_asset/www/";
    private static final String BRIDGE_NAME = "DSHPocket";
    private static final int FILE_CHOOSER_REQUEST_CODE = 4301;
    private static final int QR_SCAN_REQUEST_CODE = 4302;
    private static final int VOICE_INPUT_REQUEST_CODE = 4303;

    private WebView webView;
    private boolean pageReady = false;
    private String pendingLink = null;
    private ValueCallback<Uri[]> pendingFileChooserCallback = null;
    private CountDownLatch pendingScanLatch = null;
    private final AtomicReference<String> pendingScanResult = new AtomicReference<>("");
    private CountDownLatch pendingVoiceLatch = null;
    private final AtomicReference<String> pendingVoiceResult = new AtomicReference<>("");

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureWindow();

        WebView target = new WebView(this);
        target.setBackgroundColor(getColor(R.color.brand_bg));
        target.setOverScrollMode(View.OVER_SCROLL_NEVER);
        configureWebView(target);
        webView = target;
        setContentView(target);

        pendingLink = linkFromIntent(getIntent());
        target.loadUrl(START_URL);
    }

    private void configureWindow() {
        Window window = getWindow();
        int background = getColor(R.color.brand_bg);
        window.setStatusBarColor(background);
        window.setNavigationBarColor(background);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int flags = night ? 0 : (View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        window.getDecorView().setSystemUiVisibility(flags);
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        configureWindow();
        if (webView != null) webView.setBackgroundColor(getColor(R.color.brand_bg));
    }

    @SuppressLint("SetJavaScriptEnabled")
    @SuppressWarnings("deprecation")
    private void configureWebView(WebView target) {
        WebSettings settings = target.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        // The bundled asset page calls only the user's explicit http:// LAN bridge.
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(true);
        settings.setAllowUniversalAccessFromFileURLs(true);
        settings.setUserAgentString(settings.getUserAgentString() + " DSHPocketAndroid/1.2.11");

        target.addJavascriptInterface(new Bridge(), BRIDGE_NAME);
        target.setWebViewClient(new AppWebViewClient());
        target.setWebChromeClient(new AppWebChromeClient());
    }

    private final class AppWebChromeClient extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
            if (pendingFileChooserCallback != null) {
                pendingFileChooserCallback.onReceiveValue(null);
                pendingFileChooserCallback = null;
            }
            pendingFileChooserCallback = filePathCallback;
            Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try {
                startActivityForResult(Intent.createChooser(intent, "选择图片或文件"), FILE_CHOOSER_REQUEST_CODE);
                return true;
            } catch (ActivityNotFoundException error) {
                pendingFileChooserCallback = null;
                return false;
            }
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == VOICE_INPUT_REQUEST_CODE) {
            String spoken = "";
            if (resultCode == Activity.RESULT_OK && data != null) {
                ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (matches != null && !matches.isEmpty() && matches.get(0) != null) spoken = matches.get(0);
            }
            pendingVoiceResult.set(spoken);
            CountDownLatch voiceLatch = pendingVoiceLatch;
            pendingVoiceLatch = null;
            if (voiceLatch != null) voiceLatch.countDown();
            return;
        }
        if (requestCode == QR_SCAN_REQUEST_CODE) {
            String scanned = "";
            if (resultCode == Activity.RESULT_OK && data != null) {
                String value = data.getStringExtra(QrScanActivity.EXTRA_RESULT);
                if (value != null) scanned = value;
            }
            pendingScanResult.set(scanned);
            CountDownLatch latch = pendingScanLatch;
            pendingScanLatch = null;
            if (latch != null) latch.countDown();
            return;
        }
        if (requestCode != FILE_CHOOSER_REQUEST_CODE) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        ValueCallback<Uri[]> callback = pendingFileChooserCallback;
        pendingFileChooserCallback = null;
        if (callback == null) return;
        Uri[] results = null;
        if (resultCode == Activity.RESULT_OK && data != null) {
            results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
        }
        callback.onReceiveValue(results);
    }

    private String linkFromIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return null;
        Uri data = intent.getData();
        if (data == null || !"dshpocket".equalsIgnoreCase(data.getScheme())) return null;
        return data.toString();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String link = linkFromIntent(intent);
        if (link != null) handleDeepLink(link);
    }

    private void handleDeepLink(String link) {
        if (link == null || link.trim().isEmpty()) return;
        WebView target = webView;
        if (target == null || !pageReady) {
            pendingLink = link;
            return;
        }
        pendingLink = null;
        String script = "(function(){try{if(typeof window.__dshPocketDeliverPairLink==='function')"
                + "{window.__dshPocketDeliverPairLink(" + JSONObject.quote(link) + ");return true;}}"
                + "catch(e){}return false;})()";
        target.evaluateJavascript(script, null);
    }

    private void openExternal(Uri uri) {
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            startActivity(intent);
        } catch (ActivityNotFoundException | SecurityException error) {
            Toast.makeText(this, "没有可打开这个链接的应用", Toast.LENGTH_SHORT).show();
        }
    }

    private boolean handleNavigation(Uri uri) {
        if (uri == null) return true;
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if ("file".equals(scheme)) {
            // Only bundled assets are allowed inside this WebView.
            return !uri.toString().startsWith(ASSET_PREFIX);
        }
        if ("dshpocket".equals(scheme)) {
            handleDeepLink(uri.toString());
            return true;
        }
        if ("http".equals(scheme) || "https".equals(scheme) || "mailto".equals(scheme) || "tel".equals(scheme)) {
            openExternal(uri);
            return true;
        }
        return true;
    }

    private final class AppWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (view != webView) return true;
            return handleNavigation(request.getUrl());
        }

        @SuppressWarnings("deprecation")
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            if (view != webView) return true;
            return handleNavigation(Uri.parse(url));
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            super.onPageStarted(view, url, favicon);
            if (view != webView) return;
            if (url == null || !url.startsWith(ASSET_PREFIX)) {
                pageReady = false;
                view.stopLoading();
                return;
            }
            pageReady = false;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            super.onPageFinished(view, url);
            if (view != webView || url == null || !url.startsWith(ASSET_PREFIX)) return;
            pageReady = true;
            if (pendingLink != null) {
                String link = pendingLink;
                pendingLink = null;
                handleDeepLink(link);
            }
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            super.onReceivedError(view, request, error);
            if (view == webView && request.isForMainFrame()) {
                pageReady = false;
            }
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view != webView) return true;
            webView = null;
            // A fresh process restores local pairing from WebView storage.
            finish();
            startActivity(getIntent());
            return true;
        }
    }

    private final class Bridge {
        @JavascriptInterface
        public String getDeviceName() {
            String manufacturer = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER.trim();
            String model = Build.MODEL == null ? "Android 手机" : Build.MODEL.trim();
            if (manufacturer.length() > 0) manufacturer = Character.toUpperCase(manufacturer.charAt(0)) + manufacturer.substring(1);
            String name;
            if (model.length() == 0) name = manufacturer.length() > 0 ? manufacturer : "Android 手机";
            else if (manufacturer.length() > 0 && !model.toLowerCase(Locale.ROOT).startsWith(manufacturer.toLowerCase(Locale.ROOT))) {
                name = manufacturer + " " + model;
            } else {
                name = model;
            }
            name = name.replaceAll("[\\p{Cntrl}]", " ").trim();
            if (name.length() > 40) name = name.substring(0, 40).trim();
            return name.length() == 0 ? "Android 手机" : name;
        }

        @JavascriptInterface
        public String readClipboardText() {
            final AtomicReference<String> result = new AtomicReference<>("");
            final CountDownLatch latch = new CountDownLatch(1);
            runOnUiThread(() -> {
                try {
                    ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    if (clipboard != null && clipboard.hasPrimaryClip()) {
                        ClipData clip = clipboard.getPrimaryClip();
                        if (clip != null && clip.getItemCount() > 0) {
                            CharSequence text = clip.getItemAt(0).coerceToText(MainActivity.this);
                            if (text != null) result.set(text.toString());
                        }
                    }
                } catch (Throwable ignored) {
                    result.set("");
                } finally {
                    latch.countDown();
                }
            });
            try {
                latch.await(1800, TimeUnit.MILLISECONDS);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
            }
            return result.get();
        }

        @JavascriptInterface
        public boolean copyText(String text) {
            final AtomicBoolean ok = new AtomicBoolean(false);
            final CountDownLatch latch = new CountDownLatch(1);
            final String value = text == null ? "" : text;
            runOnUiThread(() -> {
                try {
                    ClipboardManager clipboard = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    if (clipboard != null) {
                        clipboard.setPrimaryClip(ClipData.newPlainText("DSH Pocket", value));
                        ok.set(true);
                    }
                } catch (Throwable ignored) {
                    ok.set(false);
                } finally {
                    latch.countDown();
                }
            });
            try {
                latch.await(1500, TimeUnit.MILLISECONDS);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
            }
            return ok.get();
        }

        @JavascriptInterface
        public String scanPairCode() {
            final CountDownLatch latch = new CountDownLatch(1);
            runOnUiThread(() -> {
                if (pendingScanLatch != null) {
                    latch.countDown();
                    return;
                }
                pendingScanLatch = latch;
                pendingScanResult.set("");
                try {
                    startActivityForResult(new Intent(MainActivity.this, QrScanActivity.class), QR_SCAN_REQUEST_CODE);
                } catch (Throwable error) {
                    pendingScanLatch = null;
                    latch.countDown();
                }
            });
            try {
                latch.await(180, TimeUnit.SECONDS);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
            }
            String value = pendingScanResult.get();
            return value == null ? "" : value;
        }

        @JavascriptInterface
        public String startVoiceInput() {
            final CountDownLatch latch = new CountDownLatch(1);
            runOnUiThread(() -> {
                if (pendingVoiceLatch != null) {
                    latch.countDown();
                    return;
                }
                pendingVoiceLatch = latch;
                pendingVoiceResult.set("");
                try {
                    Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                    String language = Locale.getDefault().toLanguageTag();
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language);
                    intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "说出你要发送的内容");
                    intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
                    if (Build.VERSION.SDK_INT >= 33) {
                        intent.putExtra(RecognizerIntent.EXTRA_ENABLE_FORMATTING, RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY);
                    }
                    startActivityForResult(intent, VOICE_INPUT_REQUEST_CODE);
                } catch (ActivityNotFoundException error) {
                    pendingVoiceLatch = null;
                    latch.countDown();
                    Toast.makeText(MainActivity.this, "当前手机没有可用的语音识别服务", Toast.LENGTH_LONG).show();
                } catch (Throwable error) {
                    pendingVoiceLatch = null;
                    latch.countDown();
                }
            });
            try {
                latch.await(180, TimeUnit.SECONDS);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
            }
            String value = pendingVoiceResult.get();
            return value == null ? "" : value;
        }
    }

    private void superOnBackPressed() {
        super.onBackPressed();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        final WebView target = webView;
        if (target == null) {
            super.onBackPressed();
            return;
        }
        String script = "(function(){try{return !!(window.__dshPocketHandleBack"
                + "&&window.__dshPocketHandleBack());}catch(e){return false;}})()";
        target.evaluateJavascript(script, value -> {
            if ("true".equals(value)) return;
            if (target.canGoBack()) {
                target.goBack();
            } else {
                superOnBackPressed();
            }
        });
    }

    @Override
    protected void onDestroy() {
        if (pendingFileChooserCallback != null) {
            pendingFileChooserCallback.onReceiveValue(null);
            pendingFileChooserCallback = null;
        }
        WebView target = webView;
        webView = null;
        if (target != null) {
            try {
                ViewGroup parent = (ViewGroup) target.getParent();
                if (parent != null) parent.removeView(target);
                target.removeJavascriptInterface(BRIDGE_NAME);
                target.stopLoading();
                target.destroy();
            } catch (Throwable ignored) {}
        }
        super.onDestroy();
    }
}
