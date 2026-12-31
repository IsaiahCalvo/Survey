import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { isSurveyOrigin } from '../mobile-expo/src/nativeShellProtocol.js';
import { createSafeNavigatorLock } from '../src/utils/safeNavigatorLock.js';
import { installBlobArrayBufferPolyfill, readBlobAsArrayBuffer } from '../src/utils/blobArrayBuffer.js';
import { getMobileSyncPresentation, normalizeMobilePresence } from '../src/mobile/mobilePdfViewerModel.js';
import {
  simulatorDevServerUrl,
  withSimulatorDevServer,
} from '../scripts/ios-simulator-dev-config.mjs';

const EXPO_APP_SOURCE = readFileSync(new URL('../mobile-expo/App.tsx', import.meta.url), 'utf8');
const EXPO_CONFIG_SOURCE = readFileSync(new URL('../mobile-expo/app.json', import.meta.url), 'utf8');
const EXPO_EAS_CONFIG_SOURCE = readFileSync(new URL('../mobile-expo/eas.json', import.meta.url), 'utf8');
const EXPO_PACKAGE_SOURCE = readFileSync(new URL('../mobile-expo/package.json', import.meta.url), 'utf8');
const EXPO_DIAGNOSTIC_STORE_SOURCE = readFileSync(new URL('../mobile-expo/src/nativeDiagnosticStore.js', import.meta.url), 'utf8');
const AUTH_CONTEXT_SOURCE = readFileSync(new URL('../src/contexts/AuthContext.jsx', import.meta.url), 'utf8');
const INDEX_HTML_SOURCE = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const APP_SHELL_SOURCE = readFileSync(new URL('../src/AppShell.jsx', import.meta.url), 'utf8');
const MAIN_SOURCE = readFileSync(new URL('../src/main.jsx', import.meta.url), 'utf8');
const HUB_CSS_SOURCE = readFileSync(new URL('../src/home/hub.css', import.meta.url), 'utf8');
const HUB_SHELL_SOURCE = readFileSync(new URL('../src/home/HubShell.jsx', import.meta.url), 'utf8');
const IOS_SIMULATOR_SOURCE = readFileSync(new URL('../scripts/run-ios-simulator.mjs', import.meta.url), 'utf8');
const IOS_APP_SCHEME_SOURCE = readFileSync(new URL('../ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme', import.meta.url), 'utf8');
const PDFJS_VIEWER_SOURCE = readFileSync(new URL('../src/components/PdfjsViewerContainer.jsx', import.meta.url), 'utf8');
const PAN_MOMENTUM_SOURCE = readFileSync(new URL('../src/utils/panMomentum.js', import.meta.url), 'utf8');
const UNSUPPORTED_NOTICE_SOURCE = readFileSync(new URL('../src/components/UnsupportedAnnotationsNotice.jsx', import.meta.url), 'utf8');
// Unified renderer (FabricDrawingCanvas retired): touch-compat behavior for
// creation strokes now lives in SVGAnnotationLayer (the live creation surface).
const SVG_ANNOTATION_LAYER_SOURCE = readFileSync(new URL('../src/components/SVGAnnotationLayer.jsx', import.meta.url), 'utf8');
const PDF_VIEWER_SOURCE = readFileSync(new URL('../src/PDFViewer.jsx', import.meta.url), 'utf8');
const MOBILE_VIEWER_CHROME_SOURCE = (readFileSync(new URL('../src/mobile/MobilePdfViewerChrome.jsx', import.meta.url), 'utf8') + readFileSync(new URL('../src/mobile/ToolDrawer.jsx', import.meta.url), 'utf8'));
const MOBILE_VIEWER_CSS_SOURCE = ['mobilePdfViewer', 'phoneDrawers']
  .map((name) => readFileSync(new URL(`../src/mobile/${name}.css`, import.meta.url), 'utf8')).join('\n');
const PAGES_PANEL_SOURCE = readFileSync(new URL('../src/sidebar/PagesPanel.jsx', import.meta.url), 'utf8');
const SPACES_PANEL_SOURCE = readFileSync(new URL('../src/sidebar/SpacesPanel.jsx', import.meta.url), 'utf8');
const SURVEY_RAIL_SOURCE = readFileSync(new URL('../src/SurveySpacesRail.jsx', import.meta.url), 'utf8');
const SURVEY_ANALYTICS_SOURCE = readFileSync(new URL('../src/utils/surveyAnalytics.js', import.meta.url), 'utf8');

test('Supabase auth runs without navigator.locks on an insecure mobile host', async () => {
  let lockCalls = 0;
  const lock = createSafeNavigatorLock(async () => {
    lockCalls += 1;
    throw new Error('navigatorLock must not run without navigator.locks');
  }, {});

  const result = await lock('auth-token', 5000, async () => 'authenticated');

  assert.equal(result, 'authenticated');
  assert.equal(lockCalls, 0);
});

test('Supabase auth keeps navigator locking when the browser supports it', async () => {
  const calls = [];
  const lock = createSafeNavigatorLock(async (name, timeout, callback) => {
    calls.push({ name, timeout });
    return callback();
  }, { locks: { request() {} } });

  const result = await lock('auth-token', 5000, async () => 'locked');

  assert.equal(result, 'locked');
  assert.deepEqual(calls, [{ name: 'auth-token', timeout: 2500 }]);
});

test('reads an iOS WebView file when Blob.arrayBuffer is unavailable', async () => {
  const expected = Uint8Array.from([37, 80, 68, 70, 45]);

  class FakeFileReader {
    readAsArrayBuffer(blob) {
      this.result = blob.bytes.buffer.slice(0);
      queueMicrotask(() => this.onload?.());
    }
  }

  const result = await readBlobAsArrayBuffer(
    { bytes: expected },
    { FileReaderCtor: FakeFileReader, ResponseCtor: null },
  );

  assert.deepEqual(new Uint8Array(result), expected);
});

test('falls back to FileReader when a WebView file arrayBuffer call rejects', async () => {
  const expected = Uint8Array.from([1, 2, 3, 4]);

  class FakeFileReader {
    readAsArrayBuffer(blob) {
      this.result = blob.bytes.buffer.slice(0);
      queueMicrotask(() => this.onload?.());
    }
  }

  const result = await readBlobAsArrayBuffer(
    {
      bytes: expected,
      arrayBuffer: async () => { throw new Error('WebKit file handle unavailable'); },
    },
    { FileReaderCtor: FakeFileReader, ResponseCtor: null },
  );

  assert.deepEqual(new Uint8Array(result), expected);
});

test('installs a non-recursive Blob.arrayBuffer fallback for older WebKit', async () => {
  class FakeBlob {
    constructor(bytes) {
      this.bytes = bytes;
    }
  }
  class FakeFileReader {
    readAsArrayBuffer(blob) {
      this.result = blob.bytes.buffer.slice(0);
      queueMicrotask(() => this.onload?.());
    }
  }
  const target = { Blob: FakeBlob, FileReader: FakeFileReader };

  assert.equal(installBlobArrayBufferPolyfill(target), true);
  const result = await new FakeBlob(Uint8Array.from([5, 6, 7])).arrayBuffer();
  assert.deepEqual(new Uint8Array(result), Uint8Array.from([5, 6, 7]));
});

test('Expo shell publishes native safe areas and keeps controls above the home indicator', () => {
  assert.match(EXPO_APP_SOURCE, /useSafeAreaInsets\(\)/);
  assert.match(EXPO_APP_SOURCE, /paddingTop: insets\.top/);
  assert.match(EXPO_APP_SOURCE, /Math\.max\(insets\.bottom, 10\)/);
  assert.match(EXPO_APP_SOURCE, /--native-safe-area-bottom/);
  assert.match(EXPO_APP_SOURCE, /injectedJavaScriptBeforeContentLoaded/);
  assert.match(EXPO_APP_SOURCE, /process\.env\.EXPO_PUBLIC_SURVEY_URL/);
  assert.match(EXPO_APP_SOURCE, /DEFAULT_SURVEY_URL = 'https:\/\/survey\.kalvoe\.com\/mobile'/);
  assert.match(EXPO_APP_SOURCE, /url\.searchParams\.set\('mobileNav', 'tabs'\)/);
  assert.match(EXPO_APP_SOURCE, /url\.searchParams\.set\('nativeShell', 'expo'\)/);
  assert.match(HUB_CSS_SOURCE, /\.survey-hub\.hub-native-shell-expo \.mobile-home-tabs \{/);
  assert.match(HUB_CSS_SOURCE, /--mobile-tab-corner-inset: min\(8px, max\(0px, calc\(var\(--mobile-tab-safe-bottom\) - 10px\)\)\)/);
  assert.match(HUB_CSS_SOURCE, /--mobile-tab-lower-offset: min\(3px, max\(0px, calc\(var\(--mobile-tab-safe-bottom\) - 10px\)\)\)/);
  assert.match(HUB_CSS_SOURCE, /max\(var\(--native-safe-area-right, env\(safe-area-inset-right, 0px\)\), var\(--mobile-tab-corner-inset\)\)/);
  assert.match(HUB_CSS_SOURCE, /max\(var\(--native-safe-area-left, env\(safe-area-inset-left, 0px\)\), var\(--mobile-tab-corner-inset\)\)/);
  assert.match(HUB_CSS_SOURCE, /calc\(4px \+ var\(--mobile-tab-safe-bottom\) - var\(--mobile-tab-lower-offset\)\)/);
  assert.match(HUB_CSS_SOURCE, /align-items: end/);
  assert.doesNotMatch(HUB_CSS_SOURCE, /\.mobile-home-tabs button[\s\S]{0,500}transform: translateY\(4px\)/);
  assert.match(EXPO_APP_SOURCE, /onContentProcessDidTerminate/);
  assert.match(EXPO_APP_SOURCE, /onRenderProcessGone/);
});

test('Expo cold launches bypass stale hosted HTML while preserving the signed-in WebView profile', () => {
  assert.match(EXPO_APP_SOURCE, /function withLaunchCacheBust\(surveyUrl: string, launchId: string\)/);
  assert.match(EXPO_APP_SOURCE, /url\.searchParams\.set\('shellLaunch', launchId\)/);
  assert.match(EXPO_APP_SOURCE, /surveyLaunchUrlRef = useRef\(withLaunchCacheBust\(SURVEY_URL, shellSessionIdRef\.current\)\)/);
  assert.match(EXPO_APP_SOURCE, /source=\{\{ uri: surveyLaunchUrlRef\.current \}\}/);
  assert.doesNotMatch(EXPO_APP_SOURCE, /incognito/);
});

test('Expo never leaves a failed or stalled WebView as a silent blank screen', () => {
  assert.match(EXPO_APP_SOURCE, /const SHELL_LOAD_TIMEOUT_MS = 15_000/);
  assert.match(EXPO_APP_SOURCE, /type: 'survey:shell-ready'/);
  assert.match(EXPO_APP_SOURCE, /new MutationObserver\(notifyShellReady\)/);
  assert.match(EXPO_APP_SOURCE, /message\?\.type === 'survey:shell-ready'/);
  assert.match(EXPO_APP_SOURCE, /surveyLaunchUrlRef\.current = withLaunchCacheBust\(SURVEY_URL,[\s\S]{0,120}-retry-/);
  assert.match(EXPO_APP_SOURCE, /!shellReady && !loadError/);
  assert.match(EXPO_APP_SOURCE, /onError=\{failShellLoad\}/);
  assert.match(EXPO_APP_SOURCE, /onHttpError=\{failShellLoad\}/);
});

test('hosted mobile route is canonical and preserves mobile OAuth return', () => {
  assert.match(INDEX_HTML_SOURCE, /\^\\\/mobile\(\?:\\\/\|\$\)/);
  assert.match(HUB_SHELL_SOURCE, /\^\\\/mobile\(\?:\\\/\|\$\)[\s\S]{0,80}return 'tabs'/);
  assert.match(AUTH_CONTEXT_SOURCE, /return `\$\{window\.location\.origin\}\/mobile`/);
  assert.match(AUTH_CONTEXT_SOURCE, /const redirectTo = authRedirectTarget\(\);/);
});

test('build identity avoids a floating overlay and Simulator rejects a stale bundle', () => {
  assert.doesNotMatch(APP_SHELL_SOURCE, /position:\s*'fixed'[\s\S]{0,500}\{__BUILD_STAMP__\}/);
  assert.match(APP_SHELL_SOURCE, /console\.info\(`\[build\] \$\{__BUILD_STAMP__\}`\)/);
  assert.match(MAIN_SOURCE, /console\.log\('\[Survey build\]'/);
  assert.match(MAIN_SOURCE, /new URL\('release\.json', document\.baseURI\)/);
  assert.match(IOS_SIMULATOR_SOURCE, /distRelease\.commit !== sourceCommit/);
  assert.match(IOS_SIMULATOR_SOURCE, /appRelease\.commit !== sourceCommit/);
  assert.match(IOS_APP_SCHEME_SOURCE, /BlueprintName="App"/);
  assert.match(IOS_APP_SCHEME_SOURCE, /BuildableName="App\.app"/);
});

test('iOS Simulator dev mode targets Vite without changing production Capacitor config', () => {
  const serverUrl = simulatorDevServerUrl('http://127.0.0.1:5177/?mobileNav=rail&nativeShell=expo');
  assert.equal(
    serverUrl,
    'http://127.0.0.1:5177/?mobileNav=tabs&nativeShell=capacitor',
  );
  assert.deepEqual(withSimulatorDevServer({ appId: 'com.kalvoe.survey' }, serverUrl), {
    appId: 'com.kalvoe.survey',
    server: { cleartext: true, url: serverUrl },
  });
  assert.throws(() => simulatorDevServerUrl('file:///tmp/app'), /http:\/\/ or https:\/\//);
  assert.throws(() => simulatorDevServerUrl('https://user:secret@example.com'), /credentials/);
  assert.match(IOS_SIMULATOR_SOURCE, /temporaryIosRoot = path\.join\(artifactRoot, 'SimulatorSource'\)/);
  assert.match(IOS_SIMULATOR_SOURCE, /cp\(path\.join\(ROOT, 'ios'\), temporaryIosRoot/);
  assert.match(IOS_SIMULATOR_SOURCE, /CAPACITOR_SERVER_URL: ''/);
});

test('Capacitor and Expo mobile headers each consume the top safe area once', () => {
  assert.match(HUB_CSS_SOURCE, /\.survey-hub \.header \{[\s\S]{0,520}top: env\(safe-area-inset-top, 0px\)/);
  assert.match(HUB_CSS_SOURCE, /html\[data-native-shell="expo"\] \.survey-hub \.header \{\s*top: 0;/);
  assert.match(EXPO_APP_SOURCE, /paddingTop: insets\.top/);
});

test('mobile shells lock page zoom without disabling app-controlled PDF pinch', () => {
  assert.match(
    INDEX_HTML_SOURCE,
    /name="viewport" content="[^"]*maximum-scale=1\.0[^"]*user-scalable=no[^"]*viewport-fit=cover"/,
  );
  assert.match(INDEX_HTML_SOURCE, /root\.dataset\.mobileViewport = 'locked'/);
  assert.match(INDEX_HTML_SOURCE, /nativeShell === 'expo' \|\| nativeShell === 'capacitor'/);
  assert.match(
    INDEX_HTML_SOURCE,
    /html\[data-mobile-viewport="locked"\][\s\S]{0,420}input:not\(\[type="hidden"\]\)[\s\S]{0,300}font-size: max\(16px, 1em\) !important/,
  );
  // A PDF's own form fields keep the file's size (KAL-1018): at 16 page units
  // every answer looked wrong beside the exported file.
  for (const field of ['input:not\\(\\[type="hidden"\\]\\)', 'textarea', 'select']) {
    assert.match(INDEX_HTML_SOURCE, new RegExp(`html\\[data-mobile-viewport="locked"\\] ${field}:not\\(\\.pdfjsFormLayer \\*\\)`));
  }
  assert.match(INDEX_HTML_SOURCE, /addEventListener\('gesturestart', preventPageZoom, \{ passive: false \}\)/);
  assert.match(INDEX_HTML_SOURCE, /addEventListener\('gesturechange', preventPageZoom, \{ passive: false \}\)/);
  assert.match(INDEX_HTML_SOURCE, /addEventListener\('gestureend', preventPageZoom, \{ passive: false \}\)/);
  assert.match(PDFJS_VIEWER_SOURCE, /source: 'pinch'/);
  // (2026-10-13, Drawboard audit C1) two FINGERS pinch; palm-sized contacts
  // are left out of the count (touches = acceptedTouches(event.touches)).
  assert.match(PDFJS_VIEWER_SOURCE, /const touches = acceptedTouches\(event\.touches\);/);
  assert.match(PDFJS_VIEWER_SOURCE, /if \(touches\.length >= 2\) \{/);
});

test('mobile selected text exposes the shared toolbar and its shared color picker', () => {
  assert.match(PDF_VIEWER_SOURCE, /hasLiveTextSelection:\s*!!liveTextSelection\?\.pages\?\.length/);
  /*
   * DELIBERATE ASSERTION CHANGE (2026-09-22, owner ruling: a selected mark's own
   * controls appear in the strip). The old shape required `sharedToolbarActive`
   * to return the colour picker and NOTHING ELSE, which made a selected text
   * markup the one annotation kind that showed no strip on the phone. The row
   * renders in that state now and still owns the shared picker, which is what
   * this test was protecting.
   */
  assert.doesNotMatch(MOBILE_VIEWER_CHROME_SOURCE, /if \(textMarkup\.sharedToolbarActive\) \{\s*return/);
  assert.match(
    MOBILE_VIEWER_CHROME_SOURCE,
    /data-mobile-text-markup-controls[\s\S]*?api\.showAnnotationColorPicker && \(\s*<MobileColorPickerSurface/,
  );
  // The live-range gate that keeps the Select strip from covering the markup row.
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /&& !api\.hasLiveTextSelection/);
});

test('Expo enforces the zoom lock inside its WebView even when the hosted app is older', () => {
  assert.match(EXPO_APP_SOURCE, /maximum-scale=1\.0, user-scalable=no/);
  assert.match(EXPO_APP_SOURCE, /data-survey-mobile-viewport-lock/);
  assert.match(EXPO_APP_SOURCE, /font-size: 16px !important/);
  assert.match(EXPO_APP_SOURCE, /addEventListener\('gesturestart', preventPageZoom, \{ passive: false \}\)/);
  assert.match(EXPO_APP_SOURCE, /root\.dataset\.mobileViewport = 'locked'/);
});

test('Expo gives external OAuth navigation a native dismiss button', () => {
  assert.match(EXPO_APP_SOURCE, /const \[externalNavigationActive, setExternalNavigationActive\] = useState\(false\)/);
  assert.match(EXPO_APP_SOURCE, /isExternalNavigationUrl\(state\.url\)/);
  assert.match(EXPO_APP_SOURCE, /accessibilityLabel="Close sign-in"/);
  assert.match(EXPO_APP_SOURCE, /const dismissExternalNavigation = \(\) =>/);
  assert.match(EXPO_APP_SOURCE, /setWebViewKey\(\(value\) => value \+ 1\)/);
  assert.match(EXPO_APP_SOURCE, /minWidth: 44/);
  assert.match(EXPO_APP_SOURCE, /minHeight: 44/);
  const closeStyle = EXPO_APP_SOURCE.match(/externalNavigationClose:\s*\{([\s\S]*?)\n\s*\},\n\s*externalNavigationCloseText:/)?.[1] || '';
  assert.doesNotMatch(closeStyle, /borderRadius|borderWidth|backgroundColor/);
});

test('Survey development build owns Google sign-in without exposing the Supabase callback host', () => {
  assert.match(EXPO_CONFIG_SOURCE, /"bundleIdentifier": "com\.kalvoe\.survey\.expo"/);
  assert.match(EXPO_CONFIG_SOURCE, /"appleTeamId": "T3KR4X5869"/);
  assert.match(EXPO_CONFIG_SOURCE, /com\.googleusercontent\.apps\.88293580204-481ecgudu1qgmlh2nvdhip13jtqj0iku/);
  assert.match(EXPO_PACKAGE_SOURCE, /"start:tunnel": "expo start --dev-client --tunnel"/);
  assert.match(EXPO_PACKAGE_SOURCE, /"start:remote": "EXPO_PUBLIC_SURVEY_URL='https:\/\/isaiahs-macbook-pro\.taila0b324\.ts\.net\/' expo start --dev-client --tunnel --port 8081"/);
  assert.match(EXPO_PACKAGE_SOURCE, /"start:remote:expo-go": "EXPO_PUBLIC_SURVEY_URL='https:\/\/isaiahs-macbook-pro\.taila0b324\.ts\.net\/' expo start --go --tunnel --port 8082"/);
  assert.match(EXPO_PACKAGE_SOURCE, /"start:simulator": "EXPO_PUBLIC_SURVEY_URL='http:\/\/127\.0\.0\.1:5177\/' expo start --dev-client --localhost --port 8084"/);
  assert.match(EXPO_APP_SOURCE, /new AuthSession\.AuthRequest/);
  assert.match(EXPO_APP_SOURCE, /responseType: AuthSession\.ResponseType\.Code/);
  assert.match(EXPO_APP_SOURCE, /usePKCE: true/);
  assert.match(EXPO_APP_SOURCE, /AuthSession\.exchangeCodeAsync/);
  assert.match(EXPO_APP_SOURCE, /result\.type === 'cancel' \|\| result\.type === 'dismiss'/);
  assert.match(EXPO_APP_SOURCE, /survey-native-google-auth-result/);
  assert.match(EXPO_APP_SOURCE, /ExecutionEnvironment\.StoreClient/);
  assert.match(EXPO_APP_SOURCE, /Google sign-in is not available in Expo Go\. Open the Survey app to continue\./);
  assert.match(EXPO_APP_SOURCE, /if \(!isSurveyOrigin\(new URL\(event\.nativeEvent\.url\)\.origin, SURVEY_ORIGIN\)\) return;/);
  const configuredOrigin = 'http://127.0.0.1:5177';
  assert.equal(isSurveyOrigin(configuredOrigin, configuredOrigin), true);
  assert.equal(isSurveyOrigin('https://survey.kalvoe.com', configuredOrigin), true);
  assert.equal(isSurveyOrigin('https://surveytool.app', configuredOrigin), true);
  assert.equal(isSurveyOrigin('https://external.example', configuredOrigin), false);
  assert.equal(isSurveyOrigin('https://project.supabase.co', configuredOrigin), false);
  assert.match(EXPO_APP_SOURCE, /onMessage=\{handleWebMessage\}/);
  assert.match(AUTH_CONTEXT_SOURCE, /window\.ReactNativeWebView\.postMessage/);
  assert.match(AUTH_CONTEXT_SOURCE, /supabase\.auth\.signInWithIdToken/);
  assert.match(AUTH_CONTEXT_SOURCE, /provider: 'google'/);
  assert.match(AUTH_CONTEXT_SOURCE, /token: result\.idToken/);
});

test('Expo has durable development, preview, and production build lanes', () => {
  const easConfig = JSON.parse(EXPO_EAS_CONFIG_SOURCE);
  assert.equal(easConfig.cli.appVersionSource, 'remote');
  assert.equal(easConfig.build.development.developmentClient, true);
  assert.equal(easConfig.build.development.distribution, 'internal');
  assert.equal(easConfig.build['development-simulator'].ios.simulator, true);
  assert.equal(easConfig.build.preview.channel, 'preview');
  assert.equal(easConfig.build.production.channel, 'production');
});

test('mobile PDF rendering stays inside the WKWebView memory budget', () => {
  assert.match(PDFJS_VIEWER_SOURCE, /MOBILE_MAX_SCALE = 8/);
  assert.match(PDFJS_VIEWER_SOURCE, /MOBILE_MAX_CANVAS_AREA = 3 \* 1024 \* 1024/);
  assert.match(PDFJS_VIEWER_SOURCE, /MOBILE_BASE_MAX_SCALE = 1\.25/);
  // RULED DECISION 2026-09-17 (flicker fix): this was `= 1`. A one-page overscan
  // is spent entirely BELOW the visible pages (beforeCount = floor(1/2) = 0), so
  // scrolling UP always mounted a page cold at the instant it became visible —
  // and on the owner's 22 MB drawing that page was an undrawn white slab for up
  // to seconds while its annotations floated on top. Measured on the mobile
  // surface over an identical scripted 6 s sweep across already-read pages:
  // overscan 1 without the raster cache = 2072 ms blank, overscan 1 WITH the
  // cache = 1643 ms blank, overscan 2 with the cache = 0 ms. Both changes are
  // needed; neither alone fixes it. The budget this test guards is unharmed:
  // mobile rasters stay area-clamped by MOBILE_MAX_CANVAS_AREA (~12 MiB each),
  // so the second overscan page costs one clamped raster, and the deep-zoom
  // window still holds at most three pages.
  assert.match(PDFJS_VIEWER_SOURCE, /MOBILE_MAX_OVERSCAN_PAGES = 2/);
  // The raster cache is now shared by every surface, under a surface-aware
  // ceiling that must stay well below the desktop one.
  assert.match(PDFJS_VIEWER_SOURCE, /MOBILE_PAGE_RASTER_CACHE_MAX_BYTES = 48 \* 1024 \* 1024/);
  assert.match(PDFJS_VIEWER_SOURCE, /target = document\.createElement\('canvas'\)/);
  assert.match(PDFJS_VIEWER_SOURCE, /if \(target && !targetRetained\) releaseRasterCanvas\(target\)/);
  // 2026-10-07: the detail tile's staging canvas is reused between renders on
  // desktop (GC pauses during wheel zoom); the phone still hands it back as
  // soon as the latest render is done.
  assert.match(PDFJS_VIEWER_SOURCE, /finally \{[\s\S]{0,300}?if \(isMobileSurface\) releaseRasterCanvas\(off\);/);
  assert.match(PDFJS_VIEWER_SOURCE, /const externalPdf = isPdfDocumentProxy\(activeSource\) \? activeSource : null/);
});

test('mobile PDF pinch previews translation, progressively sharpens, and commits the same anchor', () => {
  assert.match(PDFJS_VIEWER_SOURCE, /resolveGesturePreview\(g, oldScale \* lz\)/);
  // 2026-10-02: the commit also says whether it came from an elastic (phone)
  // pinch, so the anchor effect can fold any browser clamp into the release
  // spring instead of showing it as a jump. 2026-10-04: also when an older
  // zoom-limit ease was still running under the gesture (it is folded into
  // the new leftover, so the same clamp fold applies).
  assert.match(PDFJS_VIEWER_SOURCE, /pendingAnchorRef\.current = \{ left: preview\.left, top: preview\.top, elastic: Boolean\(g\.elastic \|\| easingUnder\) \}/);
  assert.match(PDFJS_VIEWER_SOURCE, /translate\(\$\{liveTranslateX\}px, \$\{liveTranslateY\}px\) scale/);
  assert.match(PDFJS_VIEWER_SOURCE, /lastSharpAtRef/);
  assert.match(PDFJS_VIEWER_SOURCE, /240/);
  // 2026-09-30: the transform pivots on the SAME clamped anchor the commit
  // holds still (a pinch in the gutter beside a narrow page used to slide the
  // page, then snap on release), and the tile's progressive re-sharpening is
  // desktop-only: on the phone the tile signal is just pinch-live / idle.
  assert.match(PDFJS_VIEWER_SOURCE, /\$\{preview\.anchorX\}px \$\{preview\.anchorY - layout\.padTop\}px/);
  assert.match(PDFJS_VIEWER_SOURCE, /const tileLiveZoomSignal = isMobileSurface \? \(liveZoom === 1 \? 1 : 0\) : liveZoom;/);
});

// Owner 2026-10-02 (Drawboard PDF iPhone parity): the phone viewer lets the
// page go past a document edge or a zoom limit with resistance and eases it
// back; nothing may jump. Desktop (wheel / trackpad) got the same feel the
// same day; see the desktop test below.
test('mobile pinch and pan rubber-band past edges and zoom limits, then ease home', () => {
  // The bottom-edge snap: the predicted scroll range must count a gap above
  // every visible page and one below the last, exactly like the layout memo.
  assert.match(PDFJS_VIEWER_SOURCE, /let height = metrics\.padTop \+ gapPx \+ metrics\.padBottom;\s*stackPtRef\.current\.forEach\(\(dim\) => \{\s*if \(dim\.hidden\) return;\s*height \+= dim\.h \* sc \+ gapPx;/);
  // Zoom past the limits shows with resistance; reduced motion clamps hard.
  assert.match(PDFJS_VIEWER_SOURCE, /\? rubberScale\(rawScale, minimumScale, maxScale\)\s*: Math\.max\(minimumScale, Math\.min\(maxScale, rawScale\)\)/);
  assert.match(PDFJS_VIEWER_SOURCE, /const elastic = !prefersReducedMotion\(\);/);
  // The preview shows the requested scale and rubber-banded scroll, the commit
  // keeps the clamped target, and the leftover eases away pivoting on the fingers.
  assert.match(PDFJS_VIEWER_SOURCE, /renderedLiveZoom = preview\.displayScale \/ scale;/);
  assert.match(PDFJS_VIEWER_SOURCE, /rubberClamp\(freeTopAt\(displayScale\), 0,/);
  assert.match(PDFJS_VIEWER_SOURCE, /z: preview\.displayScale \/ newScale,/);
  assert.match(PDFJS_VIEWER_SOURCE, /releaseElastic\(\);/);
  // One-finger pan past an edge, and a flick into an edge, use the same spring.
  assert.match(PDFJS_VIEWER_SOURCE, /if \(touchPanElasticRef\.current\) \{ applyElasticPan\(delta\.x, delta\.y\); return; \}/);
  assert.match(PDFJS_VIEWER_SOURCE, /panMomentumHooksRef\.current\.bounce\?\.\(/);
  // The wheel path never sets the touch `elastic` flag (rubber-banded scroll
  // placement); desktop pinch has its own zoom-only elasticZoom flag.
  assert.doesNotMatch(PDFJS_VIEWER_SOURCE, /regime,\s*\n[^}]*\belastic:/);
  // A retired detail tile is hidden in the same frame (no black box).
  assert.match(PDFJS_VIEWER_SOURCE, /canvasRef\.current\.style\.display = 'none';\s*releaseRasterCanvas\(canvasRef\.current\);/);
});

// Owner 2026-10-02 (desktop): "I wish the desktop version had the same
// slingshot/spring back effect when scrolling to extents." Wheel/trackpad
// scrolling inside the document stays native; only a delta that runs past an
// edge goes to the shared controller and is drawn through the same content
// transform as the phone. A trackpad pinch past a zoom limit overshoots and
// eases back; mouse notches and reduced motion keep the hard clamp. The zoom
// lifecycle (gesture-start -> zoomGeneration, one commit, settle) is unchanged.
test('desktop wheel and trackpad rubber-band at document edges and zoom limits', () => {
  assert.match(PDFJS_VIEWER_SOURCE, /from '\.\.\/utils\/elasticEdges\.js'/);
  assert.match(PDFJS_VIEWER_SOURCE, /const overscroll = createWheelOverscroll\(\{ mac: nativeBounceOn \}\);/);
  assert.match(PDFJS_VIEWER_SOURCE, /if \(!el \|\| isMobileSurface\) return undefined;\s*const overscroll/);
  // 2026-10-04 (owner: "it gets stuck sometimes"): the wheel controller is
  // the ONE owner of its offset (wheelShiftRef, added on top of any other
  // live transform) instead of sharing elasticRef with the zoom ease, and
  // every stretch has a way home: idle timer, the controller's watchdog, and
  // blur / tab hide / a press / a zoom start releasing it into the spring.
  assert.match(PDFJS_VIEWER_SOURCE, /const changed = show\(shown\.active \? -shown\.x : 0, shown\.active \? -shown\.y : 0\);/);
  assert.match(PDFJS_VIEWER_SOURCE, /liveTranslateX \+= wheelShift\.x;/);
  assert.match(PDFJS_VIEWER_SOURCE, /window\.addEventListener\('blur', release\);/);
  assert.match(PDFJS_VIEWER_SOURCE, /if \(e\.ctrlKey \|\| e\.metaKey \|\| gestureRef\.current\) \{ if \(overscroll\.active\(\)\) release\(\); return; \}/);
  // A zoom-limit ease is never cut off by the next gesture: it is composed
  // under it and folded into the next leftover.
  assert.match(PDFJS_VIEWER_SOURCE, /composeElasticTransform\(/);
  assert.match(PDFJS_VIEWER_SOURCE, /elasticRef\.current = composeReleaseLeftover\(\{/);
  // Reduced motion: hard edges, but the pan axis rules still apply.
  assert.match(PDFJS_VIEWER_SOURCE, /if \(prefersReducedMotion\(\)\) \{ if \(manual\) scrollManually\(dx, dy\); return; \}/);
  assert.match(PDFJS_VIEWER_SOURCE, /elasticZoom: regime === 'trackpad' && !isMobileSurface && !prefersReducedMotion\(\),/);
  assert.match(PDFJS_VIEWER_SOURCE, /const previewScale = g\.elasticZoom \? rubberScale\(nextScale, minimumScale, maxScale\) : nextScale;/);
  // Pushing on at a limit commits nothing, so no extra settle phase.
  assert.match(PDFJS_VIEWER_SOURCE, /if \(!overshootOnly\) cb\.current\.onZoomPhase\?\.\('settle'/);
  // The viewer's own bounce replaces Safari's native one on mouse/trackpad.
  assert.match(PDFJS_VIEWER_SOURCE, /overscrollBehavior: finePointer && !isMobileSurface \? 'none' : 'contain'/);
});

// Owner 2026-10-27 (docs/VIEWER-PAN-ZOOM-RULES.md): a page that fits sideways
// never moves sideways, and near-straight drags / touchpad scrolls run on rails.
test('pan axis rules reach every way of moving the page', () => {
  assert.match(PDFJS_VIEWER_SOURCE, /from '\.\.\/utils\/panAxisRules\.js'/);
  // Finger / mouse / pen drags: lock in the elastic step and the plain step.
  assert.match(PDFJS_VIEWER_SOURCE, /const sx = range\.fits\s*\? \{ scroll: el\.scrollLeft \+ limitHorizontalDelta\(-dx, el\.scrollLeft, range\), excess: 0, shown: 0 \}/);
  assert.equal((PDFJS_VIEWER_SOURCE.match(/el\.scrollLeft \+= limitHorizontalDelta\(-delta\.x, el\.scrollLeft, getHorizontalPanRange\(\)\);/g) || []).length, 2);
  assert.equal((PDFJS_VIEWER_SOURCE.match(/const delta = railPanDelta\(panDeltaRef\.current\);/g) || []).length, 2);
  // A glide never moves (or bounces) a locked page sideways.
  assert.match(PDFJS_VIEWER_SOURCE, /const stepX = limitHorizontalDelta\(dx, beforeLeft, panMomentumHooksRef\.current\.range\?\.\(\)\);/);
  // Wheel / touchpad: rails + lock, applied by the viewer wherever the browser could scroll sideways.
  assert.match(PDFJS_VIEWER_SOURCE, /const rails = createAxisSnap\(WHEEL_AXIS_SNAP\);/);
  assert.match(PDFJS_VIEWER_SOURCE, /ruledX = limitHorizontalDelta\(ruledX, el\.scrollLeft, range\);/);
  // A live textarea / select (or any inner scroller) keeps its own wheel.
  assert.match(PDFJS_VIEWER_SOURCE, /&& !hasOwnWheelScroller\(e\.target, el\);/);
  // Pinch: no sideways stretch while the page fits the band.
  assert.match(PDFJS_VIEWER_SOURCE, /const shownLeft = widestPagePtRef\.current \* displayScale <= band \+ 0\.5/);
});

test('mobile deep zoom-out rebases before WebKit composites an unsafe downscale', () => {
  assert.match(PDFJS_VIEWER_SOURCE, /MOBILE_LIVE_ZOOM_REBASE_MIN = 0\.67/);
  assert.match(PDFJS_VIEWER_SOURCE, /checkpointPinchGesture/);
  // 2026-09-30 (owner: phone pinch as smooth as desktop): each rebase is a
  // mid-gesture layout + raster commit — a visible hitch — so the 0.67
  // checkpoint only applies where the WKWebView crash lived (committed zoom
  // deeper than 250%). Shallower pinch-outs are one transform, bounded by a
  // 4x hard floor. Measured on a mixed-size PDF: pinch 245% -> 74% went from
  // two rebases to none. Still needs the device run (test:mobile-zoomout-native).
  assert.match(PDFJS_VIEWER_SOURCE, /MOBILE_LIVE_ZOOM_REBASE_SCALE = 2\.5/);
  assert.match(PDFJS_VIEWER_SOURCE, /MOBILE_LIVE_ZOOM_HARD_FLOOR = 0\.25/);
  assert.match(PDFJS_VIEWER_SOURCE, /const rebaseFloor = committedScale > MOBILE_LIVE_ZOOM_REBASE_SCALE\s*\? MOBILE_LIVE_ZOOM_REBASE_MIN\s*: MOBILE_LIVE_ZOOM_HARD_FLOOR;/);
  assert.match(PDFJS_VIEWER_SOURCE, /nextLiveZoom < rebaseFloor/);
  assert.match(PDFJS_VIEWER_SOURCE, /PDF live zoom floor/);
  assert.match(PDFJS_VIEWER_SOURCE, /if \(isMobileSurface && liveZoom < 1\)/);
  assert.match(PDFJS_VIEWER_SOURCE, /willChange: isMobileSurface[\s\S]{0,80}\? 'auto'/);
});

// The flick physics moved out of PdfjsViewerContainer into the shared
// src/utils/panMomentum.js so desktop pointer panning reuses the very same
// curve. These assertions are relocated, not relaxed: every invariant the
// mobile coast relied on (sample push, two-axis velocity, the release call
// site, the coast marker, the hypot rest test, the exponential decay) is
// still asserted, now against the module that owns it.
test('mobile pan keeps two-axis velocity and coasts after release', () => {
  assert.match(PDFJS_VIEWER_SOURCE, /velocityX/);
  assert.match(PDFJS_VIEWER_SOURCE, /velocityY/);
  // 2026-10-02: an axis let go while pulled past an edge springs home
  // instead of gliding; the other axis still coasts with its own velocity.
  // 2026-10-07 (side to side): the pulled axis no longer drops its speed - it
  // carries on into the glide or the edge spring (resolveEdgeRelease).
  // 2026-10-07 (flickPan): finger and mouse share ONE glide (iOS 0.998/ms
  // decay, Drawboard-matched release); the finger lift reads its velocity at
  // the touchend's own event time.
  // 2026-10-27 (pan axis rules): the glide keeps the rail the drag ended on.
  assert.match(PDFJS_VIEWER_SOURCE, /const railed = panAxisSnapRef\.current\.release\(velocityX, velocityY\);\s*const release = releaseElasticPan\(railed\.vx, railed\.vy\);\s*releaseLayoutShift\(\);\s*startPanInertia\(release\.vx, release\.vy, \{ elastic: release\.elastic, touch: true \}\);/);
  assert.match(PDFJS_VIEWER_SOURCE, /resolveEdgeRelease\(\{/);
  assert.match(PDFJS_VIEWER_SOURCE, /panVelocityRef\.current\.release\(panEventTime\(event\), TOUCH_PAN_MOMENTUM\)/);
  assert.match(PDFJS_VIEWER_SOURCE, /PDF pan coast distance/);
  assert.match(PAN_MOMENTUM_SOURCE, /samples\.push\(\{ x, y, at \}\)/);
  assert.match(PAN_MOMENTUM_SOURCE, /Math\.hypot\(x, y\)/);
  assert.match(PAN_MOMENTUM_SOURCE, /decayTauMs: IOS_DECELERATION_TAU_MS/);
  assert.match(PAN_MOMENTUM_SOURCE, /Math\.exp\(-dt \/ tau\)/);
});

test('desktop pointer panning reuses the mobile flick physics', () => {
  // One physics, two surfaces: the desktop pointer path must call the same
  // tracker and the same runner, and must stop a glide on a new grab or wheel.
  assert.match(PDFJS_VIEWER_SOURCE, /import \{ createPanMomentumRunner, createPanVelocityTracker[^}]*\} from '\.\.\/utils\/panMomentum'/);
  // Samples are timed by the event (panEventTime), not by when the handler ran.
  assert.match(PDFJS_VIEWER_SOURCE, /panVelocityRef\.current\.start\(event\.clientX, event\.clientY, panEventTime\(event\)\)/);
  assert.match(PDFJS_VIEWER_SOURCE, /panVelocityRef\.current\.move\(event\.clientX, event\.clientY, panEventTime\(event\)\)/);
  assert.match(PDFJS_VIEWER_SOURCE, /finishPan\(\{ glide: true, at: panEventTime\(event\) \}\)/);
  assert.match(PDFJS_VIEWER_SOURCE, /const onWheelStopGlide = \(\) => \{ cancelPanInertia\(\); \}/);
  // A new grab always beats an in-flight glide.
  assert.match(PDFJS_VIEWER_SOURCE, /cancelPanInertia\(\);[\s\S]{0,120}panPointerRef\.current = \{/);
  // Zoom is untouched by this path: the shared physics owns no DOM and no
  // scale state, it only writes scroll offsets through injected callbacks.
  assert.doesNotMatch(PAN_MOMENTUM_SOURCE, /document\.|\.style\.|liveZoomRef|scaleRef/);
});

test('mobile PDF load paints page one before refining remaining page sizes', () => {
  const firstPage = PDFJS_VIEWER_SOURCE.indexOf('const firstPage = await pdf.getPage(1)');
  const visibleSizes = PDFJS_VIEWER_SOURCE.indexOf('setPageSizes(sizes.slice())', firstPage);
  const remainingPages = PDFJS_VIEWER_SOURCE.indexOf('for (let start = 2; start <= pdf.numPages', visibleSizes);
  assert.ok(firstPage > 0 && visibleSizes > firstPage && remainingPages > visibleSizes);
  assert.match(PDF_VIEWER_SOURCE, /if \(pdfFile\?\.id\) \{[\s\S]{0,260}setIsLoadingPDF\(false\)/);
  assert.match(PDF_VIEWER_SOURCE, /const transferCloudBytes = Boolean\(pdfFile\?\.id\)/);
  assert.match(PDF_VIEWER_SOURCE, /const primaryPdfData = transferCloudBytes \? arrayBuffer : arrayBuffer\.slice\(0\)/);
  assert.match(PDF_VIEWER_SOURCE, /survey_pdf_bytes_ready/);
  assert.match(PDF_VIEWER_SOURCE, /survey_pdf_parse_completed/);
  assert.match(PDF_VIEWER_SOURCE, /survey_pdf_first_page_ready/);
});

test('redaction warning is compact, persistent, and expands for details', () => {
  assert.match(UNSUPPORTED_NOTICE_SOURCE, /Unsupported annotation/);
  assert.match(UNSUPPORTED_NOTICE_SOURCE, /--mobile-viewer-dock-height/);
  assert.match(UNSUPPORTED_NOTICE_SOURCE, /aria-expanded/);
  assert.match(UNSUPPORTED_NOTICE_SOURCE, /if \(!isVisible \|\| isExiting \|\| hasRedactions\) return undefined/);
  assert.match(UNSUPPORTED_NOTICE_SOURCE, /The notice stays until the user dismisses it/);
  assert.match(UNSUPPORTED_NOTICE_SOURCE, /setIsExpanded\(\(expanded\) => !expanded\)/);
  assert.match(UNSUPPORTED_NOTICE_SOURCE, /event\.stopPropagation\(\); handleDismiss\(\)/);
  assert.match(UNSUPPORTED_NOTICE_SOURCE, /aria-label="Information"/);
  assert.match(UNSUPPORTED_NOTICE_SOURCE, /<Icon name="infoCircle" size=\{20\}/);
  assert.doesNotMatch(UNSUPPORTED_NOTICE_SOURCE, /M2 10C4\.1 6\.6/);
});

test('mobile pinch settles at the latest centroid and suppresses a staggered release', () => {
  assert.match(PDFJS_VIEWER_SOURCE, /resolvePinchCommitCursor\(g\)/);
  assert.match(PDFJS_VIEWER_SOURCE, /gestureRef\.current\.currentCursorX = center\.x/);
  // (2026-10-13) palms are not counted as fingers left on the glass.
  assert.match(PDFJS_VIEWER_SOURCE, /resolvePinchEndTransition\(touchState\.mode, touches\.length\)/);
  // (2026-12-21) a finger left after a pinch keeps moving the page (iOS),
  // and letting go of a moving pinch glides on.
  assert.match(PDFJS_VIEWER_SOURCE, /rebasePinchFingers\(touchState, touches\)/);
  assert.match(PDFJS_VIEWER_SOURCE, /glideAfterPinch\(release\.vx, release\.vy\)/);
});

test('Expo forwards narrow PDF diagnostics and reports WebView process termination', () => {
  assert.match(PDFJS_VIEWER_SOURCE, /type: 'survey:diagnostic'/);
  assert.match(EXPO_APP_SOURCE, /\[Survey phone PDF\]/);
  assert.match(EXPO_APP_SOURCE, /\[Survey shell\] WebView process terminated/);
  assert.doesNotMatch(EXPO_APP_SOURCE, /console\.error\('\[Survey shell\] WebView process terminated/);
  assert.match(EXPO_APP_SOURCE, /pdfDiagnosticRef\.current = \[\.\.\.pdfDiagnosticRef\.current, diagnostic\]\.slice\(-24\)/);
  assert.match(EXPO_APP_SOURCE, /survey_webview_process_terminated/);
  assert.doesNotMatch(EXPO_APP_SOURCE, /EXPO_PUBLIC_AGENT_NATIVE_ANALYTICS_PUBLIC_KEY/);
  assert.match(EXPO_APP_SOURCE, /survey-native-analytics/);
  assert.match(EXPO_APP_SOURCE, /pendingNativeAnalyticsRef/);
  assert.match(EXPO_APP_SOURCE, /loadNativeDiagnosticState\(AsyncStorage\)/);
  assert.match(EXPO_APP_SOURCE, /nativePersistenceGateRef\.current\.persist/);
  assert.match(EXPO_APP_SOURCE, /survey:native-analytics-ack/);
  assert.match(EXPO_APP_SOURCE, /survey:native-analytics-nack/);
  assert.match(EXPO_APP_SOURCE, /scheduleNativeAnalyticsRetry/);
  assert.match(EXPO_APP_SOURCE, /createNativeDiagnosticPersistenceGate/);
  assert.match(EXPO_APP_SOURCE, /mergeNativeDiagnosticStates/);
  assert.match(EXPO_APP_SOURCE, /window\.__surveyShellReadySent/);
  assert.match(EXPO_APP_SOURCE, /shellReadyMessageHandledRef/);
  assert.match(EXPO_APP_SOURCE, /nativeAnalyticsInFlightRef/);
  assert.match(EXPO_APP_SOURCE, /claimNativeAnalyticsEvents/);
  assert.doesNotMatch(EXPO_APP_SOURCE, /deliveredIds/);
  assert.doesNotMatch(EXPO_APP_SOURCE, /pendingNativeAnalyticsRef\.current = \[\];/);
  assert.match(EXPO_PACKAGE_SOURCE, /@react-native-async-storage\/async-storage/);
  assert.match(EXPO_DIAGNOSTIC_STORE_SOURCE, /BLOCKED_KEY/);
  assert.match(EXPO_DIAGNOSTIC_STORE_SOURCE, /diagnostics\.slice\(-24\)/);
  assert.match(EXPO_DIAGNOSTIC_STORE_SOURCE, /pendingEvents\.slice\(-8\)/);
  assert.match(EXPO_APP_SOURCE, /lastPdfDiagnostics: pdfDiagnosticRef\.current/);
  assert.match(EXPO_APP_SOURCE, /window\.__surveyShellSessionId/);
});

test('hosted web and native shell analytics share a privacy-bounded session', () => {
  assert.match(MAIN_SOURCE, /installSurveyAnalytics\(\)/);
  assert.match(PDFJS_VIEWER_SOURCE, /trackSurveyAnalyticsEvent\(`survey_pdf_/);
  assert.doesNotMatch(SURVEY_ANALYTICS_SOURCE, /VITE_AGENT_NATIVE_ANALYTICS_PUBLIC_KEY/);
  assert.match(SURVEY_ANALYTICS_SOURCE, /window\.__surveyShellSessionId/);
  assert.match(SURVEY_ANALYTICS_SOURCE, /BLOCKED_PROPERTY/);
  assert.match(SURVEY_ANALYTICS_SOURCE, /keepalive: true/);
  assert.match(SURVEY_ANALYTICS_SOURCE, /getSupabaseSession\('surveyAnalytics'\)/);
  assert.match(SURVEY_ANALYTICS_SOURCE, /Authorization: `Bearer \$\{accessToken\}`/);
  assert.doesNotMatch(SURVEY_ANALYTICS_SOURCE, /userId:/);
});

test('starting a two-finger pinch cancels a partial creation stroke', () => {
  // A named region gives native XCUITest/Appium an exact real gesture target
  // inside WKWebView instead of pinching the shell-level web view.
  assert.match(PDFJS_VIEWER_SOURCE, /import\.meta\.env\.DEV[\s\S]{0,180}nativePinchE2E/);
  assert.match(PDFJS_VIEWER_SOURCE, /nativePinchE2E && \([\s\S]{0,220}aria-label="PDF gesture surface"/);
  assert.match(PDFJS_VIEWER_SOURCE, /window\.dispatchEvent\(new Event\(PINCH_START_EVENT\)\)/);
  // SVGAnnotationLayer's pinch listener must discard (never commit) the
  // in-flight gesture: synchronous ref clear + captured-point flush.
  assert.match(SVG_ANNOTATION_LAYER_SOURCE, /window\.addEventListener\('survey-pdfjs-pinch-start', cancelPinchGesture\)/);
  assert.match(SVG_ANNOTATION_LAYER_SOURCE, /shapeCreationRef\.current = null;/);
  assert.match(SVG_ANNOTATION_LAYER_SOURCE, /freehandPointsRef\.current = \[\];/);
});

test('native pinch and trackpad gestures override a stale fit-mode source', () => {
  assert.match(PDFJS_VIEWER_SOURCE, /source: 'pinch'/);
  assert.match(PDFJS_VIEWER_SOURCE, /source: 'wheel'/);
  assert.match(PDFJS_VIEWER_SOURCE, /source: 'imperative'/);
  assert.match(
    PDF_VIEWER_SOURCE,
    /payload\?\.source === 'pinch'[\s\S]{0,80}payload\?\.source === 'wheel'[\s\S]{0,300}pdfjsZoomSourceRef\.current = ZOOM_MODES\.MANUAL/,
  );
});

test('one-finger creation strokes stay touch-compatible on the SVG surface', () => {
  // The fabric upper canvas used to grant these implicitly; the SVG creation
  // surface must keep them explicitly: one-finger strokes must not scroll the
  // page (touchAction none while a creation tool is armed), and 120Hz styli
  // must not lose samples (coalesced pointer capture into page space).
  assert.match(SVG_ANNOTATION_LAYER_SOURCE, /touchAction: \(isCreationTool \|\| \(activeTool === 'select' && selectionMode === 'lasso'\)\) \? 'none' : undefined/);
  assert.match(SVG_ANNOTATION_LAYER_SOURCE, /pointerSamples\(nativeEvent\)/);
  assert.match(SVG_ANNOTATION_LAYER_SOURCE, /appendCoalescedPagePoints\(e\.nativeEvent\)/);
});

test('mobile Fit Page settles through the native viewer in one pass', () => {
  assert.match(PDF_VIEWER_SOURCE, /initialFitPageTimersRef\.current = \[setTimeout\(fire, 0\)\]/);
  assert.match(PDF_VIEWER_SOURCE, /if \(mode === ZOOM_MODES\.FIT_PAGE\) \{[\s\S]{0,500}magnification\.fitToPage\(\)/);
  assert.doesNotMatch(PDF_VIEWER_SOURCE, /setTimeout\(fire, 250\)|setTimeout\(fire, 550\)/);
});

test('mobile viewer exposes the preserved dynamic tool and page controls', () => {
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /Partial Erase/);
  // DELIBERATE ASSERTION CHANGE (2026-09-22, pass 7 integration). Was
  // /Solid Triangle/. RULING (owner, boards 15 and 16): an arrowhead is named in
  // ONE word — None, Solid, Open, Circle, Square, Bar — because the field that
  // holds the name is 96px in the phone sheet and was slicing "Solid Triangle"
  // mid-word. The point of this line is that the phone still OFFERS the
  // arrowhead picker, so it now asserts the shared list the picker is built
  // from (src/components/Callout/types.js), which the desktop bar reads too.
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /ARROWHEAD_SHORT_LABELS\[value\]/);
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /ARROWHEAD_MENU_ORDER/);
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /aria-label="Text formatting"/);
  assert.match(PAGES_PANEL_SOURCE, /aria-label="Page actions"/);
  assert.match(PAGES_PANEL_SOURCE, /onInsertBlankPage\?\.\(pageNum\)/);
  // Owner 2026-10-07 (multi-select): Select opens the sheet's Select mode,
  // whose header row ends with Done and whose bar acts on the ticked pages.
  assert.match(PAGES_PANEL_SOURCE, /<span>Select<\/span>/);
  assert.match(PAGES_PANEL_SOURCE, /onClick=\{leaveSelectMode\}>Done</);
  assert.match(PAGES_PANEL_SOURCE, /aria-label="Selected pages actions"/);
});

test('mobile live text formatting fits its band with 44px touch targets', () => {
  // RULED CHANGE 2026-09-22 (the boards' strip rule: "essentials only; it must
  // NEVER scroll and NEVER clip; if a strip does not fit at 375px, move the least
  // essential control into the sheet"). This used to assert the bar was
  // start-aligned with `touch-action: pan-x` - a bar you drag sideways to reach its
  // far end. On a phone the far end is where the alignment control lived, so it was
  // off the right edge at 375, 390 and 402pt. The row was refitted to 318px in a
  // 331px band and now takes the base rule's centring, so the assertion is the
  // opposite: it must carry no scroll path at all.
  assert.doesNotMatch(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-pdf-properties--text \{[^}]*(overflow-x|touch-action|clip-path|flex-start)/);
  // RULED CHANGE 2026-09-16 (phone sweep; owner ruling "sizing follows
  // Drawboard's ratios uniformly ... everything reads a little big"): the
  // rich-text controls no longer PAINT 44px - that is why this was the only tool
  // bar in the app 52px tall instead of 36. They paint the shared 24px strip
  // height and the 44px is a transparent ::after pad, the same way the eraser and
  // shape strips have always done it. The target is unchanged; only what is
  // drawn changed, so the assertion moved from the painted box to the pad.
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-pdf-properties--text > button,[\s\S]{0,240}min-height: var\(--mobile-strip-control-h\);[\s\S]{0,80}height: var\(--mobile-strip-control-h\);/);
  // RULED CHANGE 2026-09-22: -12px, not -8px. The -8px was the painted band's own
  // 36px and it was all the bar could offer, because a bar that has to stay
  // hit-testable to scroll must clip itself so its pads do not steal the page's
  // taps below it. The bar does not scroll and does not clip any more, so B / I /
  // U / S take the shared pad every other strip control takes and reach the 44px
  // the ruling asks for.
  // MERGE NOTE 2026-09-22: the phone hit-box pass measured that a symmetric
  // -12px pad landed at 37-40px because the header's own pads reach 8px below
  // it and win; the pad is now -5px above / -19px below, which hit-tests at
  // 44px on every strip control (tests/mobileToolPropertiesReach pins the
  // numbers). Same 44px contract, different arithmetic.
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-pdf-properties__format::after,[\s\S]{0,400}inset-block: -5px -19px;/);
  // The four sit in one 80px group with no gap, so their pads tile it exactly
  // rather than running 2px into each other: overlapping pads hand the press to
  // the later sibling, so Bold's right edge would have toggled Italic.
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-pdf-properties__format-group > \.mobile-pdf-properties__format::after \{[^}]*inset-inline: 0;/);
  // RULED CHANGE 2026-09-16 (r4 phone pass): the formatting buttons keep the
  // editor focused through keepTextEditFocus, which preventDefaults for a mouse
  // and deliberately does NOT for a finger. A prevented pointerdown stops the
  // engine starting its own pan, so on iOS a drag begun on any of these five
  // buttons could not scroll the bar and the Text-alignment dropdown at the far
  // end was unreachable. Focus is held instead by the data-rich-text-toolbar
  // opt-out (a touch on the bar no longer commits the editor) plus the
  // re-focus TextEditOverlay's applyStyle already does. The assertion moved from
  // "always preventDefault" to that contract.
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /aria-label="Font color"[\s\S]{0,120}onPointerDown=\{keepTextEditFocus\}[\s\S]{0,100}setColorPicker\('fontColorLive'\)/);
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /const keepTextEditFocus = \(event\) => \{\s*if \(event\.pointerType === 'touch' \|\| event\.pointerType === 'pen'\) return;\s*event\.preventDefault\(\);/);
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /mobile-pdf-properties--text"[^>]*data-rich-text-toolbar/);
});

test('mobile annotation settings retain the preserved app geometry and controls', () => {
  /*
   * RULED 2026-09-23 (owner: restore the per-tool panels): "We had panels for
   * every single annotation ... The only thing that we had fixed regarding this
   * lower panel regarding annotations was the color picker." The "<Tool>
   * settings" panel the 2026-09-22 row-list rebuild deleted is back, so this
   * test's original assertions are back with it: the panel's colour circles
   * (MOBILE_ANNOTATION_COLORS), its Shape / Text tabs, both alignment rows, the
   * in-panel arrowhead, and its own stylesheet's content-height rules. The
   * rebuild's replacements that pinned the row sheet are removed: "the sheet is
   * rows, not cards" and "it has no Shape / Text tabs" (both now false by the
   * owner's ruling), "<span>Font</span>" (the row label) and the five
   * .mobile-pdf-tool-sheet frame / __rows / __row rules (that sheet is gone).
   * What the rebuild added and the owner did not take away is still pinned: the
   * font picker, now a card in the panel's Text side.
   */
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /MOBILE_ANNOTATION_COLORS/);
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /Shape settings/);
  // RULED CHANGE 2026-10-02 (owner, Test 19 sheet redesign): every label in the
  // sheet comes from one row component, so the font row is <SheetRow
  // label="Font"> and its six fonts are all on show (no list leaving the sheet).
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /<SheetRow label="Font"/, 'the panel keeps the font picker the row sheet added');
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /MOBILE_FONT_FAMILY_OPTIONS/, 'on the desktop bar\'s own list');
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /Text alignment/);
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /Vertical text alignment/);
  // 2026-07-12 Phase E stage 2 (OWNER DECISION 3): the in-sheet arrowhead
  // control is now the reusable app-styled MobileStyledSelect (native OS
  // <select> retired); it emits the same runtime aria-label from its ariaLabel
  // prop. Guard the control's presence via that prop.
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /ariaLabel="Arrowhead"/);
  /*
   * RULED CHANGE 2026-09-21 (pass 7 / DESIGN-SYSTEM.md "Phone bottom panels"):
   * ONE height rule for the panel, never one per tool variant (it used to pick
   * 432 for text, 368 for a shape, 448 for a callout).
   * RULED CHANGE 2026-09-22 (owner): the panel is a SETTINGS sheet, and "a
   * settings sheet is exactly as tall as its content, never taller", so that one
   * rule is content height under the shared cap, never the Standard token.
   */
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-pdf-text-defaults \{[^}]{0,1600}\n  height: auto;/);
  assert.doesNotMatch(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-pdf-text-defaults \{[^}]{0,1600}height: var\(--mobile-panel-standard\)/);
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-pdf-text-defaults \{[^}]{0,1600}max-height: calc\(100dvh/);
  assert.doesNotMatch(MOBILE_VIEWER_CSS_SOURCE, /is-shape:not\(\.is-callout\) \{\s*height:/);
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-pdf-text-defaults__scroll \{[\s\S]{0,120}flex: 1 1 auto/);
  /* RULED CHANGE 2026-10-02 (owner, Test 19: "it doesn't look like a designer
     built this"): the panel's cards are gone - the 150px colour card and the
     85px arrowhead card this pinned. The sheet is sections split by one
     hairline, made of even rows, and the colour row is nine equal cells across
     the gutter (KAL-1064, owner 2026-12-30: slim rows). Those are pinned now. */
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-tool-sheet__row \{[\s\S]{0,80}min-height: var\(--tool-sheet-row-h\)/);
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-tool-sheet__section \+ \.mobile-tool-sheet__section \{[^}]{0,40}border-top: var\(--sheet-divider\)/);
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-tool-sheet__swatches \{[\s\S]{0,160}grid-auto-columns: minmax\(0, 1fr\)/);
  assert.doesNotMatch(MOBILE_VIEWER_CSS_SOURCE, /mobile-pdf-text-card/);
});

test('native mobile home remains viewport-contained with a solid full-width tab bar', () => {
  assert.match(HUB_CSS_SOURCE, /html\.survey-hub-native-frame,[\s\S]{0,180}overflow: hidden !important/);
  assert.match(HUB_CSS_SOURCE, /\.survey-hub \.mobile-home-tabs \{[\s\S]{0,500}left: 0;[\s\S]{0,80}right: 0/);
  // DELIBERATE ASSERTION CHANGE (2026-09-17, revision-2 palette approved by the
  // owner): the literal hex is the shared token now. Pinning the token is what
  // makes the two places this test compares unable to drift apart; a literal
  // here would pass while the rest of the app moved.
  assert.match(HUB_CSS_SOURCE, /\.survey-hub \.mobile-home-tabs \{[\s\S]{0,1000}background: var\(--surface-0\)/);
  assert.match(HUB_CSS_SOURCE, /\.survey-hub \.mobile-home-tabs::before \{\s*display: none/);
});

// 2026-10-01 (owner: "on mobile web the box moves when I scroll"): the phone
// web home is a fixed frame like the app — the page never scrolls, only the
// rows inside the list's panel do.
test('phone web home scrolls the list box, not the page, like the native shell', () => {
  assert.match(HUB_CSS_SOURCE, /html\.survey-hub-mobile-scroll-page,\s*body\.survey-hub-mobile-scroll-page \{[\s\S]{0,120}height: 100dvh !important;[\s\S]{0,80}overflow: hidden !important;\s*overscroll-behavior: none;/);
  assert.match(HUB_CSS_SOURCE, /\.survey-hub\.hub-native-shell-expo \.templates-mobile-layout,\s*\.survey-hub:not\(\.hub-native-shell-expo\) \.documents-mobile-list,\s*\.survey-hub:not\(\.hub-native-shell-expo\) \.projects-mobile-layout,\s*\.survey-hub:not\(\.hub-native-shell-expo\) \.templates-mobile-layout \{[\s\S]{0,80}overflow-y: auto;\s*overscroll-behavior-y: contain;/);
  assert.match(HUB_CSS_SOURCE, /\.survey-hub:not\(\.hub-native-shell-expo\) \.archive-mobile-list \{[\s\S]{0,80}overflow-y: auto;/);
  // The old phone-web clip on the box would stop it scrolling.
  assert.doesNotMatch(HUB_CSS_SOURCE, /\.survey-hub:not\(\.hub-native-shell-expo\) \.templates-mobile-layout:has\(> \.templates-mobile-browser\) \{\s*overflow: hidden;/);
});

// DELIBERATE ASSERTION CHANGE 2026-09-22: the phone left host went from a fixed
// 44px to var(--mobile-rail-w) (36px, board 1) after the owner saw an empty
// 8px strip beside the rail. The flex-shorthand guard itself is unchanged.
test('mobile viewer rails do not mix flex shorthand with flexShrink during rerender', () => {
  assert.match(APP_SHELL_SOURCE, /id="chrome-left-host"[\s\S]{0,220}flexGrow: 0,[\s\S]{0,100}flexBasis: isMobileViewer \? 'var\(--mobile-rail-w\)' : '48px',[\s\S]{0,100}flexShrink: 0/);
  assert.match(APP_SHELL_SOURCE, /id="chrome-right-host"[\s\S]{0,220}flexGrow: 0,[\s\S]{0,100}flexBasis: isMobileViewer \? '0px' : '48px',[\s\S]{0,100}flexShrink: 0/);
  assert.doesNotMatch(APP_SHELL_SOURCE, /flex: isMobileViewer \? '0 0 (?:0|44)px' : '0 0 48px'/);
  assert.match(
    APP_SHELL_SOURCE,
    /id="chrome-sub-toolbar-host"[\s\S]{0,320}display: isViewerVisible[\s\S]{0,180}activeTool === 'text-select'[\s\S]{0,180}contextTool === 'text-markup'/,
    'mobile text selection and existing text markup must expose the shared full-width action bar',
  );
  assert.match(
    APP_SHELL_SOURCE,
    /zIndex: isMobileViewer && \([\s\S]{0,180}activeTool === 'text-select'[\s\S]{0,120}contextTool === 'text-markup'[\s\S]{0,80}\) \? 5800 : 5400/,
    'the mobile text action bar must sit above the old mobile property strip',
  );
});

test('mobile Survey and Spaces drawers follow their content', () => {
  assert.match(MOBILE_VIEWER_CHROME_SOURCE, /else \{\s*setOpenCategory\(null\)/);
  // DELIBERATE ASSERTION CHANGE 2026-10-01 (owner: template switcher, the
  // "hybrid" design): the phone's template popover (.mobile-survey-template-menu)
  // is gone. Tapping the template title now swaps the category list for an
  // in-sheet list of templates, so the guard pins that list (and that the old
  // popover does not come back as a second way to switch).
  assert.doesNotMatch(SURVEY_RAIL_SOURCE, /mobile-survey-template-menu/);
  assert.match(SURVEY_RAIL_SOURCE, /className="mobile-survey-card mobile-survey-template-list mobile-survey-switch-list"/);
  assert.match(SURVEY_RAIL_SOURCE, /className="survey-rail__title-button"/);
  // DELIBERATE ASSERTION CHANGE 2026-10-01 (owner: the phone Survey panel works
  // like desktop, one accordion): a tap on a category OPENS it, so the old
  // "Tap category to place a Survey Marker" hint is gone. Placing is each row's
  // own "+ Place", whose label still spells out the full product term "Survey
  // Marker" (2026-07-12 Phase C vocabulary rule) — never bare "marker".
  assert.doesNotMatch(SURVEY_RAIL_SOURCE, /Tap category to place a Survey Marker/);
  assert.match(SURVEY_RAIL_SOURCE, /aria-label=\{`Place a Survey Marker in \$\{category\.name/);
  assert.match(SPACES_PANEL_SOURCE, /Array\.isArray\(space\.assignedPages\)/);
  // 2026-07-12 Phase B (defect #4): the spaces sheet now follows MEASURED
  // panel content instead of predicted row heights — the metrics callback
  // reports contentHeight alongside the legacy expandedPageRows fallback.
  assert.match(SPACES_PANEL_SOURCE, /onMobilePanelMetricsChange\(\{ expandedPageRows, contentHeight \}\)/);
  // 2026-07-12 Phase B (S3) baked home-indicator clearance into every bottom
  // sheet. DELIBERATE CHANGE 2026-10-01 (owner: the dock hid the foot of the
  // sheets): a sheet now stands on the dock, which clears the home indicator
  // itself, so the sheet ends at the dock's top edge and keeps only its 12px.
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-pdf-sheet \{[\s\S]{0,200}bottom: var\(--mobile-dock-bar-height\) !important;/);
  assert.match(MOBILE_VIEWER_CSS_SOURCE, /\.mobile-pdf-sheet \{[\s\S]{0,1600}padding-bottom: 12px;/);
});

// DELIBERATE ASSERTION CHANGE (2026-09-17, revision-2 palette approved by the
// owner): the three sync colours are the shared --warning / --danger / --success
// tokens now, not literal hexes, so the phone and the desktop chip cannot drift
// apart. The owner's amendment (b) keeps this signal green / yellow / red while
// every other green in the chrome went gold. What the assertion guards - that
// each sync STAGE maps to the right state, label, detail and colour slot - is
// unchanged.
test('mobile viewer sync presentation consumes the structured sync state', () => {
  assert.deepEqual(
    getMobileSyncPresentation({ stage: 'syncing' }, 0, true),
    {
      state: 'syncing',
      label: 'Saving...',
      detail: 'Survey is loading and backing up this document’s cloud changes.',
      retryLabel: 'Keep this document open while backup finishes.',
      compactMessage: 'Loading and backing up this document.',
      color: 'var(--warning)',
    },
  );
  assert.deepEqual(
    getMobileSyncPresentation({ stage: 'queued' }, 3, true),
    {
      state: 'offline',
      label: 'Offline · 3 saved locally',
      detail: 'Your changes are safe on this device and are waiting for cloud backup.',
      retryLabel: 'Backup is retrying automatically.',
      compactMessage: '3 changes are safe locally and waiting to back up.',
      color: 'var(--danger)',
    },
  );
});

test('Active users: the owner is named by id, and a guest who may only look is never called the owner', () => {
  const presence = [
    { user_id: 'guest', display_name: 'Guest', last_seen: '2026-07-10T11:00:00Z' },
    { user_id: 'owner', display_name: 'Owner', last_seen: '2026-07-10T12:00:00Z' },
    { user_id: 'other', display_name: 'Other', last_seen: '2026-07-10T10:00:00Z' },
  ];
  const roles = (options) => Object.fromEntries(normalizeMobilePresence({ presence, documentOwnerId: 'owner', ...options }).map(({ id, role }) => [id, role]));
  assert.deepEqual(roles({ currentUserId: 'guest', viewOnly: true }), { guest: 'View only', owner: 'Document owner', other: null });
  assert.deepEqual(roles({ currentUserId: 'owner' }), { guest: null, owner: 'Document owner', other: null });
});

test('mobile viewer presence uses Supabase row names, deduplicates, and pins the local user', () => {
  const users = normalizeMobilePresence({
    currentUserId: 'me',
    currentUserEmail: 'isaiah@example.com',
    presence: [
      { user_id: 'other', display_name: 'Other Person', last_seen: '2026-07-10T12:00:00Z' },
      { user_id: 'me', display_name: 'Isaiah Calvo', last_seen: '2026-07-10T11:00:00Z' },
      { user_id: 'other', display_name: 'Other New', last_seen: '2026-07-10T13:00:00Z' },
    ],
  });

  assert.deepEqual(users.map(({ id, label, initials, isCurrent }) => ({ id, label, initials, isCurrent })), [
    { id: 'me', label: 'Isaiah Calvo', initials: 'IC', isCurrent: true },
    { id: 'other', label: 'Other New', initials: 'ON', isCurrent: false },
  ]);
});

// iOS bottom push (Appetize, iPhone 16 Pro / iOS 26, 2026-10-06): the pure
// parts live in elasticEdges.js (tests/mobileElasticEdges.test.mjs); this pins
// the wiring. A viewer resize under a phone gesture is held then springs home;
// a one-finger drag that starts on a PDF link pans (a tap still opens it).
test('phone viewer: resize under a gesture is absorbed; drags from links pan', () => {
  assert.match(PDFJS_VIEWER_SOURCE, /const shift = resolveFitCentreShift\(fitPlacementRef\.current, next\);/);
  assert.match(PDFJS_VIEWER_SOURCE, /layoutShiftRef\.current\.absorb\(shift, performance\.now\(\), \{ held \}\);/);
  assert.match(PDFJS_VIEWER_SOURCE, /if \(layoutShiftYRef\.current\) liveTranslateY \+= layoutShiftYRef\.current;/);
  assert.equal((PDFJS_VIEWER_SOURCE.match(/releaseLayoutShift\(\);/g) || []).length, 2, 'released at pan and pinch end');
  assert.match(PDFJS_VIEWER_SOURCE, /resolveElasticPanStep\(\{/);
  assert.match(PDFJS_VIEWER_SOURCE, /isLiveFormWidgetTarget\(nativeTarget\) \|\| nativeTarget\?\.closest\?\.\(PAN_THROUGH_LINK_SELECTOR\)/);
  // never on desktop
  assert.match(PDFJS_VIEWER_SOURCE, /if \(!shift \|\| !isMobileSurface\) return;/);
});

// Review 9 / robust 10 item 2: a pan that lands during a zoom-limit bounce
// draws its edge offset on top of the bounce and never re-starts it.
test('phone viewer: a pan during a zoom bounce rides on top of it', () => {
  assert.match(PDFJS_VIEWER_SOURCE, /touchPanOverEaseRef\.current = elastic && Boolean\(caught\.easing\);/);
  assert.match(PDFJS_VIEWER_SOURCE, /if \(touchPanOverEaseRef\.current\) \{\s*\/\/ The bounce keeps easing on its own; the edge offset rides on top\.\s*panEdgeRef\.current\.set\(sx\.shown, sy\.shown\);/);
  // A bounce already animating keeps its own clock; a held pull springs home
  // carrying the release speed (2026-10-07).
  assert.match(PDFJS_VIEWER_SOURCE, /if \(elasticPan && held\) releaseElastic\(\{ kind: 'spring', vx: rx\.spring, vy: ry\.spring, lead: 1000 \/ 60 \}\);/);
  assert.match(PDFJS_VIEWER_SOURCE, /liveTranslateY \+= panEdgeShown\.y;/);
});
