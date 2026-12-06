package com.connectplus.app;

import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Native Google Sign-In (WebView cannot open Google's OAuth window).
        registerPlugin(GoogleSignInPlugin.class);
        super.onCreate(savedInstanceState);
        installNavigationGuard();
    }

    /**
     * Keeps every page load inside the app.
     *
     * Capacitor hands *any* main-frame navigation to a host other than the app's own
     * (https://localhost) to Android as an ACTION_VIEW intent, and Android answers that
     * with the «فتح باستخدام» browser chooser. The WebView has no second window, so a
     * target="_blank" link, a window.open() call, an OAuth popup, a redirect and a URL the
     * WebView restores all arrive here — even when nobody tapped a link. That is why the
     * chooser could appear on its own when the member came back to the app or signed in
     * again.
     *
     * This guard narrows only the external case: an address outside the app is handed to
     * another application solely when the load came from a real user gesture. Anything the
     * page, a script or a redirect starts by itself is dropped, so the chooser can never
     * appear on its own. Pages served by the app itself keep loading inside the WebView,
     * and the hosts listed in `server.allowNavigation` (the API/uploads origin) still open
     * in-app because the bridge allows them.
     */
    private void installNavigationGuard() {
        final Bridge current = bridge;
        if (current == null) return;
        current.setWebViewClient(new BridgeWebViewClient(current) {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (isAutomaticExternalLoad(current, request)) return true;
                return super.shouldOverrideUrlLoading(view, request);
            }
        });
    }

    /** True when a web address outside the app tries to open without the member asking for it. */
    private static boolean isAutomaticExternalLoad(Bridge bridge, WebResourceRequest request) {
        Uri url = request.getUrl();
        String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase();
        // tel:, mailto: and intent: stay with Capacitor (a tap on them is always deliberate).
        if (!scheme.equals("http") && !scheme.equals("https")) return false;
        if (request.hasGesture()) return false;
        return !isAppHost(bridge, url);
    }

    private static boolean isAppHost(Bridge bridge, Uri url) {
        Uri app = Uri.parse(bridge.getLocalUrl());
        return app.getScheme() != null
                && app.getScheme().equalsIgnoreCase(url.getScheme())
                && app.getHost() != null
                && app.getHost().equalsIgnoreCase(url.getHost());
    }
}
