package com.kalvoe.survey;

import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    // Android ends the page's own process when the phone runs short of memory,
    // most often while the app is behind another one. Left alone, that closes
    // the whole app. The page is opened afresh instead; it comes back to the
    // same document by itself. Three in a minute is a fault, not a full phone:
    // then the app closes, as Android does by itself.
    private static final long MINUTE_MS = 60_000;
    private static final long[] pageEnds = new long[2];
    private boolean inFront = false;
    private boolean pageEnded = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SurveyKeyboardPlugin.class);
        registerPlugin(SurveyAppearancePlugin.class);
        super.onCreate(savedInstanceState);
        if (getBridge() == null) return;
        // Android enlarges a page's words with the phone's own text size, the
        // words drawn on a drawing too. An iPhone does not.
        getBridge().getWebView().getSettings().setTextZoom(100);
        getBridge()
            .addWebViewListener(
                new WebViewListener() {
                    @Override
                    public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                        // Android can make this screen twice at a start. The
                        // first one's page is gone from view but still hears
                        // the end: counting it too made one end into two.
                        Log.i("SurveyPage", "page ended, screen gone: " + isDestroyed());
                        if (pageEnded || isDestroyed()) return true;
                        long now = SystemClock.elapsedRealtime();
                        if (pageEnds[0] != 0 && now - pageEnds[0] < MINUTE_MS) return false;
                        pageEnds[0] = pageEnds[1];
                        pageEnds[1] = now;
                        pageEnded = true;
                        // Behind another app: wait for the person to come back.
                        if (inFront) recreate();
                        return true;
                    }
                }
            );
    }

    @Override
    public void onResume() {
        super.onResume();
        inFront = true;
        if (pageEnded) recreate();
    }

    @Override
    public void onPause() {
        inFront = false;
        super.onPause();
    }
}
