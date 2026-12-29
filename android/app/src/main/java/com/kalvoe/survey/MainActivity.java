package com.kalvoe.survey;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SurveyAppearancePlugin.class);
        SurveyAppearancePlugin.applySaved(this);
        super.onCreate(savedInstanceState);
    }
}
