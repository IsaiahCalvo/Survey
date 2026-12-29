package com.kalvoe.survey;

import android.content.Context;
import android.content.res.Configuration;
import android.content.res.Resources;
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
        apply(saved(context));
    }

    private static String saved(Context context) {
        return context.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString(KEY, "dark");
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
    public void load() {
        super.load();
        // After Capacitor's own SystemBars, which starts from the phone's mode.
        getActivity().getWindow().getDecorView().post(this::paintBars);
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
        // From the choice itself, not the activity's settings, which a web view can put back.
        String appearance = saved(getContext());
        int phone = Resources.getSystem().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean light = "light".equals(appearance) || ("system".equals(appearance) && phone != Configuration.UI_MODE_NIGHT_YES);
        Configuration mode = new Configuration(getActivity().getResources().getConfiguration());
        mode.uiMode = (mode.uiMode & ~Configuration.UI_MODE_NIGHT_MASK) |
            (light ? Configuration.UI_MODE_NIGHT_NO : Configuration.UI_MODE_NIGHT_YES);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(light);
        bars.setAppearanceLightNavigationBars(light);
        window.getDecorView().setBackgroundColor(getActivity().createConfigurationContext(mode).getColor(R.color.app_ground));
    }
}
