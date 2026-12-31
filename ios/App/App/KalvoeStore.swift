import Foundation
import StoreKit
import UIKit

/// The App Store in the Kal Voe iPhone apps (KAL-1087): what is for sale, a
/// purchase, and what this Apple account already holds. The page draws the plans
/// and decides (src/phonePlans); this only asks Apple and hands back what Apple
/// signed. Our server checks that signature itself, so nothing here is trusted.
///
/// One file for both apps. Survey holds the source (ios/App/App); Walkthru
/// carries it byte for byte (apps/mobile/modules/kalvoe-store/ios).
@MainActor
final class KalvoeStore {
    static let shared = KalvoeStore()

    enum Problem: LocalizedError {
        case unknownMethod, notForSale, badAccount, badAddress, noScreen

        var errorDescription: String? {
            switch self {
            case .notForSale: return "This plan isn’t for sale in the App Store right now."
            default: return "The App Store couldn’t do that."
            }
        }
    }

    /// Called when Apple reports a purchase made elsewhere: a renewal, a parent's
    /// yes, another phone.
    var onChange: (() -> Void)?
    private var listening: Task<Void, Never>?

    /// Apple asks an app to listen from its start, or it can miss a purchase.
    func start() {
        guard listening == nil else { return }
        listening = Task { [weak self] in
            for await _ in Transaction.updates { self?.onChange?() }
        }
    }

    /// The page's one way in. Answers with plain JSON values.
    func call(_ method: String, _ args: [String: Any]) async throws -> [String: Any] {
        switch method {
        case "info": return try await info(args["ids"] as? [String] ?? [])
        case "buy": return try await buy(args["id"] as? String ?? "", account: args["account"] as? String ?? "")
        case "current": return ["purchases": await purchases()]
        case "restore": return try await restore()
        case "finish": return await finish(args["ids"] as? [String] ?? [])
        case "manage": return try await manage()
        case "open": return try await open(args["url"] as? String ?? "")
        default: throw Problem.unknownMethod
        }
    }

    private func info(_ ids: [String]) async throws -> [String: Any] {
        var products: [[String: Any]] = []
        for product in try await Product.products(for: ids) {
            var trialDays = 0
            if let subscription = product.subscription, let offer = subscription.introductoryOffer,
               offer.paymentMode == .freeTrial, await subscription.isEligibleForIntroOffer {
                trialDays = Self.days(offer.period) * offer.periodCount
            }
            products.append([
                "id": product.id,
                "displayPrice": product.displayPrice,
                "amount": NSDecimalNumber(decimal: product.price).doubleValue,
                "currency": product.priceFormatStyle.currencyCode,
                "trialDays": trialDays,
            ])
        }
        return ["country": await Storefront.current?.countryCode ?? "", "products": products]
    }

    private static func days(_ period: Product.SubscriptionPeriod) -> Int {
        switch period.unit {
        case .day: return period.value
        case .week: return period.value * 7
        case .month: return period.value * 30
        case .year: return period.value * 365
        @unknown default: return 0
        }
    }

    /// `account` is the Kal Voe account's id. Apple signs it into the purchase, so
    /// the plan can only ever turn on for the person who bought it.
    private func buy(_ id: String, account: String) async throws -> [String: Any] {
        guard let token = UUID(uuidString: account) else { throw Problem.badAccount }
        guard let product = try await Product.products(for: [id]).first else { throw Problem.notForSale }
        let result: Product.PurchaseResult
        do {
            result = try await product.purchase(options: [.appAccountToken(token)])
        } catch StoreKitError.userCancelled {
            return ["state": "cancelled"]
        }
        switch result {
        case .success(let signed): return ["state": "bought", "purchase": await describe(signed)]
        case .pending: return ["state": "pending"]
        case .userCancelled: return ["state": "cancelled"]
        @unknown default: return ["state": "cancelled"]
        }
    }

    /// The newest of each subscription this Apple account holds, and any our
    /// server hasn't dealt with yet.
    private func purchases() async -> [[String: Any]] {
        var newest: [UInt64: VerificationResult<Transaction>] = [:]
        func keep(_ signed: VerificationResult<Transaction>) {
            let transaction = signed.unsafePayloadValue
            // By the period it paid for: Apple can sign an old renewal last.
            if let held = newest[transaction.originalID]?.unsafePayloadValue,
               (held.purchaseDate, held.signedDate) >= (transaction.purchaseDate, transaction.signedDate) { return }
            newest[transaction.originalID] = signed
        }
        for await signed in Transaction.unfinished { keep(signed) }
        for await signed in Transaction.currentEntitlements { keep(signed) }
        var list: [[String: Any]] = []
        for signed in newest.values { list.append(await describe(signed)) }
        return list
    }

    /// Both facts Apple signs: the purchase, and whether it will renew.
    private func describe(_ signed: VerificationResult<Transaction>) async -> [String: Any] {
        let transaction = signed.unsafePayloadValue
        var described: [String: Any] = ["id": String(transaction.originalID), "transaction": signed.jwsRepresentation]
        if let group = transaction.subscriptionGroupID,
           let statuses = try? await Product.SubscriptionInfo.status(for: group),
           let status = statuses.first(where: { $0.transaction.unsafePayloadValue.originalID == transaction.originalID }) {
            described["renewal"] = status.renewalInfo.jwsRepresentation
        }
        return described
    }

    private func restore() async throws -> [String: Any] {
        do {
            try await AppStore.sync()
        } catch StoreKitError.userCancelled {
            return ["state": "cancelled"]
        }
        return ["purchases": await purchases()]
    }

    /// `ids` are subscriptions, as `describe` names them: every renewal of one is
    /// told to Apple as dealt with.
    private func finish(_ ids: [String]) async -> [String: Any] {
        let done = Set(ids)
        for await signed in Transaction.unfinished {
            let transaction = signed.unsafePayloadValue
            if done.contains(String(transaction.originalID)) { await transaction.finish() }
        }
        return [:]
    }

    private var scene: UIWindowScene? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
    }

    private func manage() async throws -> [String: Any] {
        guard let scene else { throw Problem.noScreen }
        try await AppStore.showManageSubscriptions(in: scene)
        onChange?()
        return [:]
    }

    /// Opens a page in the phone's own browser, outside the app.
    private func open(_ address: String) async throws -> [String: Any] {
        guard let url = URL(string: address), url.scheme == "https", url.host != nil else { throw Problem.badAddress }
        guard await UIApplication.shared.open(url) else { throw Problem.badAddress }
        return [:]
    }
}
