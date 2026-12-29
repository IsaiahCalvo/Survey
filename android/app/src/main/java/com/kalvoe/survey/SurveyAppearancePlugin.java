package com.kalvoe.survey;

import android.content.Context;
import android.content.res.Configuration;
import android.view.Window;
import androidx.appcompat.app.AppCompatDelegate;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The phone's clock, bars and own sheets take Survey's Light, Dark or Match
 * system. The page says which (src/mobile/phoneAppearance.js); it is kept, so
 * the next start is right before the page draws.
 */
@CapacitorPlugin(name = "SurveyAppearance")
public class SurveyAppearancePlugin extends Plugin {

    private static final String STORE = "survey";
    private static final String KEY = "appearance";

    /** Survey opens dark until the person picks. */
    static void applySaved(Context context) {
        apply(context.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString(KEY, "dark"));
    }

    private static void apply(String appearance) {
        AppCompatDelegate.setDefaultNightMode(
            "light".equals(appearance)
                ? AppCompatDelegate.MODE_NIGHT_NO
                : "system".equals(appearance) ? AppCompatDelegate.MODE_NIGHT_FOLLOW_SYSTEM : AppCompatDelegate.MODE_NIGHT_YES
        );
    }

    @PluginMethod
    public void set(PluginCall call) {
        String appearance = call.getString("appearance", "dark");
        getContext().getSharedPreferences(STORE, Context.MODE_PRIVATE).edit().putString(KEY, appearance).apply();
        getActivity().runOnUiThread(() -> {
            apply(appearance);
            paintBars();
            call.resolve();
        });
    }

    @Override
    protected void handleOnConfigurationChanged(Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        // After Capacitor's own SystemBars, which keeps the mode it started in.
        getActivity().getWindow().getDecorView().post(this::paintBars);
    }

    /** Dark clock and buttons on a light app, light ones on a dark app. */
    private void paintBars() {
        Window window = getActivity().getWindow();
        int night = getActivity().getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean light = night != Configuration.UI_MODE_NIGHT_YES;
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(light);
        bars.setAppearanceLightNavigationBars(light);
        window.getDecorView().setBackgroundColor(getActivity().getColor(R.color.app_ground));
    }
}
