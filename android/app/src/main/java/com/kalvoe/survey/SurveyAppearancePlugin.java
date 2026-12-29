package com.kalvoe.survey;

import android.content.Context;
import android.content.res.Configuration;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The phone's clock and bars take Survey's Light, Dark or Match system. The
 * page says which (src/mobile/phoneAppearance.js); it is kept, so the next
 * start is right before the page draws. The app's own night mode stays the
 * phone's: the page asks it for Match system, and a night mode set here told
 * the page the phone was dark when it was not.
 */
@CapacitorPlugin(name = "SurveyAppearance")
public class SurveyAppearancePlugin extends Plugin {

    private static final String STORE = "survey";
    private static final String KEY = "appearance";

    /** Survey opens dark until the person picks. */
    private static String saved(Context context) {
        return context.getSharedPreferences(STORE, Context.MODE_PRIVATE).getString(KEY, "dark");
    }

    @PluginMethod
    public void set(PluginCall call) {
        String appearance = call.getString("appearance", "dark");
        getContext().getSharedPreferences(STORE, Context.MODE_PRIVATE).edit().putString(KEY, appearance).apply();
        getActivity().runOnUiThread(() -> {
            paintBars();
            call.resolve();
        });
    }

    @Override
    public void load() {
        super.load();
        paintBars();
        // And once more after Capacitor's own SystemBars, which starts from the phone's mode.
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
        String appearance = saved(getContext());
        Configuration mode = new Configuration(getActivity().getResources().getConfiguration());
        int phone = mode.uiMode & Configuration.UI_MODE_NIGHT_MASK;
        boolean light = "light".equals(appearance) || ("system".equals(appearance) && phone != Configuration.UI_MODE_NIGHT_YES);
        mode.uiMode = (mode.uiMode & ~Configuration.UI_MODE_NIGHT_MASK) |
            (light ? Configuration.UI_MODE_NIGHT_NO : Configuration.UI_MODE_NIGHT_YES);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(light);
        bars.setAppearanceLightNavigationBars(light);
        window.getDecorView().setBackgroundColor(getActivity().createConfigurationContext(mode).getColor(R.color.app_ground));
    }
}
