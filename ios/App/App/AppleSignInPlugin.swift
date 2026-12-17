import AuthenticationServices
import Capacitor
import CryptoKit
import UIKit

final class SurveyBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(AppleSignInPlugin())
    }
}

@objc(AppleSignInPlugin)
final class AppleSignInPlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate,
    ASAuthorizationControllerPresentationContextProviding {
    let identifier = "AppleSignInPlugin"
    let jsName = "AppleSignIn"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise)]

    private var pendingCall: CAPPluginCall?
    private var controller: ASAuthorizationController?
    private var anchor: ASPresentationAnchor?
    private var nonce: String?

    @objc func signIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pendingCall == nil else {
                call.reject("Apple sign-in is already open.")
                return
            }
            guard let anchor = self.bridge?.viewController?.viewIfLoaded?.window else {
                call.reject("Apple sign-in could not open.")
                return
            }

            let nonce = UUID().uuidString
            let digest = SHA256.hash(data: Data(nonce.utf8))
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.email]
            request.nonce = digest.map { String(format: "%02x", $0) }.joined()

            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            self.pendingCall = call
            self.controller = controller
            self.anchor = anchor
            self.nonce = nonce
            controller.performRequests()
        }
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        anchor ?? ASPresentationAnchor()
    }

    func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        guard controller === self.controller, let call = pendingCall else { return }
        defer { clearRequest() }
        guard
            let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
            let identityToken = credential.identityToken,
            let token = String(data: identityToken, encoding: .utf8),
            let nonce
        else {
            call.reject("Apple sign-in did not return a credential.")
            return
        }
        call.resolve(["token": token, "nonce": nonce])
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard controller === self.controller, let call = pendingCall else { return }
        defer { clearRequest() }
        if (error as? ASAuthorizationError)?.code == .canceled {
            call.resolve(["cancelled": true])
        } else {
            call.reject("Could not sign in with Apple. Please try again.")
        }
    }

    private func clearRequest() {
        pendingCall = nil
        controller = nil
        anchor = nil
        nonce = nil
    }
}
