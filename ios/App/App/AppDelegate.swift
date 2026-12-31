import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        window?.overrideUserInterfaceStyle = SurveyAppearancePlugin.savedStyle
        KalvoeStore.shared.start()
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}

/// The phone's clock, keyboard and own sheets take Survey's Light, Dark or
/// Match system. The page says which (src/mobile/phoneAppearance.js); it is
/// kept, so the next start is right before the page draws.
@objc(SurveyAppearancePlugin)
class SurveyAppearancePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "SurveyAppearancePlugin"
    let jsName = "SurveyAppearance"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise)]

    private static let key = "survey.appearance"

    /// Survey opens dark until the person picks.
    static var savedStyle: UIUserInterfaceStyle {
        switch UserDefaults.standard.string(forKey: key) {
        case "light": return .light
        case "system": return .unspecified
        default: return .dark
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        UserDefaults.standard.set(call.getString("appearance") ?? "dark", forKey: Self.key)
        DispatchQueue.main.async {
            self.bridge?.viewController?.view.window?.overrideUserInterfaceStyle = Self.savedStyle
            call.resolve()
        }
    }
}

/// The App Store for the page (src/mobile/phoneStore.js). KalvoeStore.swift
/// does the work, the same file as in Walkthru.
@objc(KalvoeStorePlugin)
class KalvoeStorePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "KalvoeStorePlugin"
    let jsName = "KalvoeStore"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "run", returnType: CAPPluginReturnPromise)]

    override func load() {
        Task { @MainActor [weak self] in
            // Kept until the page listens, so a purchase that arrives first isn't lost.
            KalvoeStore.shared.onChange = { self?.notifyListeners("change", data: [:], retainUntilConsumed: true) }
        }
    }

    @objc func run(_ call: CAPPluginCall) {
        let method = call.getString("method") ?? ""
        let args = call.options["args"] as? [String: Any] ?? [:]
        Task { @MainActor in
            do {
                call.resolve(try await KalvoeStore.shared.call(method, args))
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }
}

class SurveyViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(SurveyAppearancePlugin())
        bridge?.registerPluginInstance(KalvoeStorePlugin())
    }

    /// The clock is dark on a light app and light on a dark one.
    override var preferredStatusBarStyle: UIStatusBarStyle { .default }
}
