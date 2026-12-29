package com.kalvoe.survey;

import android.content.Context;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void attachBaseContext(Context base) {
        // Before the activity takes its own settings. Set any later, the first
        // web view puts the phone's own light or dark back.
        SurveyAppearancePlugin.applySaved(base);
        super.attachBaseContext(base);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SurveyAppearancePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
