package com.kalvoe.survey;

import android.view.View;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The keyboard slides over the app (docs/suite/SUITE-RULES.md, "The phone
 * keyboard"). Capacitor's SystemBars made the web view shorter for it, which
 * pushed the bars up and shrank the plan, so capacitor.config.ts turns that
 * part of it off and this does its job: room for the clock and the bottom bar
 * where the web engine can't tell the page about them, and no room for the
 * keyboard. The page hears the keyboard's height instead, by the same event
 * @capacitor/keyboard sends (src/mobile/keyboardViewport.js), and moves only
 * what holds the field.
 */
@CapacitorPlugin(name = "SurveyKeyboard")
public class SurveyKeyboardPlugin extends Plugin {

    /** From this version Android's web engine tells the page the room the bars take (env(safe-area-inset-*)). */
    private static final int FIRST_ENGINE_THAT_TELLS = 140;
    private static final int BARS = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout();

    private int told = 0;

    @Override
    public void load() {
        super.load();
        boolean pageKnowsBars = engineVersion() >= FIRST_ENGINE_THAT_TELLS;
        ViewCompat.setOnApplyWindowInsetsListener(getActivity().getWindow().getDecorView(), (view, insets) -> {
            Insets bars = insets.getInsets(BARS);
            boolean up = insets.isVisible(WindowInsetsCompat.Type.ime());
            int keyboard = up ? insets.getInsets(WindowInsetsCompat.Type.ime()).bottom : 0;
            Insets room = pageKnowsBars ? Insets.NONE : bars;
            view.setPadding(room.left, room.top, room.right, room.bottom);
            // The keyboard's height counts from the screen's foot, the page's from above that room.
            tellPage(view, Math.max(0, keyboard - room.bottom));
            return new WindowInsetsCompat.Builder(insets)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .setVisible(WindowInsetsCompat.Type.ime(), false)
                .setInsets(BARS, pageKnowsBars ? bars : Insets.NONE)
                .build();
        });
    }

    private void tellPage(View view, int pixels) {
        int height = Math.round(pixels / view.getResources().getDisplayMetrics().density);
        if (height == told) return;
        told = height;
        String event = height > 0
            ? "new CustomEvent('keyboardWillShow', { detail: { keyboardHeight: " + height + " } })"
            : "new Event('keyboardWillHide')";
        WebView web = getBridge().getWebView();
        web.post(() -> web.evaluateJavascript("window.dispatchEvent(" + event + ");", null));
    }

    private int engineVersion() {
        Matcher version = Pattern.compile("Chrome/(\\d+)").matcher(getBridge().getWebView().getSettings().getUserAgentString());
        return version.find() ? Integer.parseInt(version.group(1)) : 0;
    }
}
