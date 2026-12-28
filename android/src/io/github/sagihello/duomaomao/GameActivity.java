package io.github.sagihello.duomaomao;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;

/** Bundled game client. No file:// access or JavaScript-to-Java bridge. */
public final class GameActivity extends Activity {
    private static final String ROOT = "https://sagihello.github.io/DuoMaoMao/";
    private static final String ROOMS = "https://duomaomao-3d.rosyflour256.chatgpt.site/api/room";
    private WebView game;

    // A launcher intent can only supply the room number, never a navigation URL.
    private static String invitation(Intent intent) {
        Uri uri = intent.getData();
        if (!Intent.ACTION_VIEW.equals(intent.getAction()) || uri == null || !uri.isHierarchical()) return "";
        if (!ROOT.equals(uri.buildUpon().clearQuery().fragment(null).build().toString())) return "";
        String code = uri.getQueryParameter("room");
        return code != null && code.matches("[1-9][0-9]{5}") ? "?room=" + code : "";
    }

    @Override @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::gameBack);
        }
        if (WebView.getCurrentWebViewPackage() == null) {
            showFailure("请先启用或更新 Android System WebView。");
            return;
        }
        game = new WebView(this);
        game.setBackgroundColor(0xff1472e8);
        game.setOverScrollMode(View.OVER_SCROLL_NEVER);
        game.setVerticalScrollBarEnabled(false);
        game.setHorizontalScrollBarEnabled(false);
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setUseWideViewPort(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        game.setWebChromeClient(new WebChromeClient());
        game.setWebViewClient(new LocalGameClient());
        setContentView(game);
        game.loadUrl(ROOT + invitation(getIntent()));
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String invite = invitation(intent);
        if (game == null || invite.isEmpty()) return;
        // Opening a second invitation should never silently drop a running match.
        game.evaluateJavascript("document.querySelector('#home:not([hidden])') !== null", atHome -> {
            if (game == null || isFinishing()) return;
            if ("true".equals(atHome)) game.loadUrl(ROOT + invite);
            else Toast.makeText(this, "请先退出当前房间，再打开邀请链接", Toast.LENGTH_LONG).show();
        });
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (!focused) return;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController bars = getWindow().getInsetsController();
            if (bars != null) {
                bars.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                bars.hide(WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
        }
    }

    @Override public void onBackPressed() { gameBack(); }

    private void gameBack() {
        if (game == null) { finish(); return; }
        game.evaluateJavascript("window.duoBack && window.duoBack()", handled -> {
            if (!"true".equals(handled) && !isFinishing()) finish();
        });
    }

    @Override protected void onPause() {
        if (game != null) game.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (game != null) game.onResume();
    }

    private void releaseView() {
        if (game == null) return;
        if (game.getParent() instanceof ViewGroup) ((ViewGroup)game.getParent()).removeView(game);
        game.destroy();
        game = null;
    }

    @Override protected void onDestroy() {
        releaseView();
        super.onDestroy();
    }

    private void showFailure(String message) {
        new AlertDialog.Builder(this).setTitle("游戏无法启动").setMessage(message)
                .setPositiveButton("重试", (dialog, which) -> recreate())
                .setNegativeButton("退出", (dialog, which) -> finish())
                .setOnCancelListener(dialog -> finish()).show();
    }

    private static WebResourceResponse denied() {
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private final class LocalGameClient extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            // The app never needs to navigate away from the local document.
            return true;
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            String url = request.getUrl().toString();
            if (!request.isForMainFrame() && ROOMS.equals(url)
                    && ("POST".equals(request.getMethod()) || "OPTIONS".equals(request.getMethod()))) {
                return null; // HTTPS only, with browser origin checks and CORS intact.
            }
            if (!"GET".equals(request.getMethod()) || !url.startsWith(ROOT)) return denied();
            String path = request.getUrl().getEncodedPath().substring("/DuoMaoMao/".length());
            if (path.isEmpty()) path = "index.html";
            String mime;
            switch (path) {
                case "index.html": mime = "text/html"; break;
                case "play.js": mime = "application/javascript"; break;
                case "style.css": mime = "text/css"; break;
                case "assets/avatar.svg": mime = "image/svg+xml"; break;
                case "assets/cover.webp":
                case "assets/title.webp": mime = "image/webp"; break;
                case "assets/home.jpg":
                case "assets/garage.jpg":
                case "assets/gallery.jpg":
                case "assets/studio.jpg": mime = "image/jpeg"; break;
                default: return denied();
            }
            try {
                InputStream data = getAssets().open("game/" + path);
                String encoding = mime.startsWith("image/") ? null : "UTF-8";
                return new WebResourceResponse(mime, encoding, 200, "OK",
                        Collections.singletonMap("Cache-Control", "no-store"), data);
            } catch (IOException e) {
                return denied();
            }
        }

        @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            releaseView();
            if (!isFinishing()) showFailure("游戏画面已中断，请重新启动游戏。");
            return true;
        }
    }
}
