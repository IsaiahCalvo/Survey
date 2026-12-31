import StoreKit
import StoreKitTest
import XCTest
@testable import StoreCheck

/// KalvoeStore against Apple's own testing kit (README.md).
@MainActor
final class KalvoeStoreTests: XCTestCase {
    private let account = "0A000000-0000-4000-8000-00000000000B"
    private let pro = "com.kalvoe.survey.pro.monthly"
    private let ids = ["pro.monthly", "pro.yearly", "suite.monthly", "suite.yearly"].map { "com.kalvoe.survey.\($0)" }
    private var session: SKTestSession!
    private lazy var store = KalvoeStore()

    override func setUp() async throws {
        session = try SKTestSession(configurationFileNamed: "Plans")
        session.resetToDefaultState()
        session.clearTransactions()
        session.disableDialogs = true
        session.storefront = "USA"
        store.start()
    }

    override func tearDown() async throws {
        session.clearTransactions()
    }

    private func ask(_ method: String, _ args: [String: Any] = [:]) async throws -> [String: Any] {
        try await store.call(method, args)
    }

    private func buyPro() async throws -> [String: Any] {
        let answer = try await ask("buy", ["id": pro, "account": account])
        XCTAssertEqual(answer["state"] as? String, "bought")
        return try XCTUnwrap(answer["purchase"] as? [String: Any])
    }

    private func held() async throws -> [[String: Any]] {
        let answer = try await ask("current")
        return try XCTUnwrap(answer["purchases"] as? [[String: Any]])
    }

    /// The facts inside what Apple signed.
    private func facts(_ jws: Any?) throws -> [String: Any] {
        let parts = try XCTUnwrap(jws as? String).split(separator: ".")
        XCTAssertEqual(parts.count, 3)
        var text = parts[1].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while text.count % 4 != 0 { text += "=" }
        let data = try XCTUnwrap(Data(base64Encoded: text))
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    /// For readPurchases.mjs, which reads them by the server's own rules.
    private func show(_ name: String, _ purchase: [String: Any]) throws {
        let both = ["name": name, "transaction": try facts(purchase["transaction"]), "renewal": try facts(purchase["renewal"])] as [String: Any]
        let line = String(data: try JSONSerialization.data(withJSONObject: both, options: [.sortedKeys]), encoding: .utf8)!
        print("STORECHECK \(line)")
    }

    func testPricesAndTrial() async throws {
        let info = try await ask("info", ["ids": ids])
        XCTAssertEqual(info["country"] as? String, "USA")
        let products = try XCTUnwrap(info["products"] as? [[String: Any]])
        XCTAssertEqual(Set(products.compactMap { $0["id"] as? String }), Set(ids))
        let monthly = try XCTUnwrap(products.first { $0["id"] as? String == pro })
        XCTAssertEqual(monthly["displayPrice"] as? String, "$12.00")
        XCTAssertEqual(monthly["amount"] as? Double, 12)
        XCTAssertEqual(monthly["currency"] as? String, "USD")
        XCTAssertEqual(monthly["trialDays"] as? Int, 7)
    }

    func testAnotherCountry() async throws {
        session.storefront = "GBR"
        let info = try await ask("info", ["ids": ids])
        XCTAssertEqual(info["country"] as? String, "GBR")
    }

    func testBuyingKeepsTheAccountAndTheFacts() async throws {
        let purchase = try await buyPro()
        let transaction = try facts(purchase["transaction"])
        XCTAssertEqual((transaction["appAccountToken"] as? String)?.uppercased(), account)
        XCTAssertEqual(transaction["productId"] as? String, pro)
        XCTAssertEqual(purchase["id"] as? String, transaction["originalTransactionId"] as? String)

        // Apple can answer a purchase before it knows whether it will renew. The
        // server takes one without it, and the next look brings it.
        var before = try await held()
        for _ in 0..<20 where before.first?["renewal"] == nil {
            try await Task.sleep(nanoseconds: 250_000_000)
            before = try await held()
        }
        try show("trial", try XCTUnwrap(before.first))

        // Kept until our server has it, and still held after.
        XCTAssertEqual(before.compactMap { $0["id"] as? String }, [purchase["id"] as? String])
        _ = try await ask("finish", ["ids": [purchase["id"] as? String ?? ""]])
        for await _ in Transaction.unfinished { XCTFail("a finished purchase came back") }
        let after = try await held()
        XCTAssertEqual(after.count, 1)

        // The free week is used up.
        let info = try await ask("info", ["ids": [pro]])
        XCTAssertEqual((info["products"] as? [[String: Any]])?.first?["trialDays"] as? Int, 0)
    }

    func testRenewalIsHeard() async throws {
        let bought = try await buyPro()
        _ = try await ask("finish", ["ids": [bought["id"] as? String ?? ""]])
        let heard = expectation(description: "renewal")
        heard.assertForOverFulfill = false
        store.onChange = { heard.fulfill() }
        try session.forceRenewalOfSubscription(productIdentifier: pro)
        await fulfillment(of: [heard], timeout: 30)
        let renewed = try await held()
        XCTAssertEqual(renewed.count, 1, "one subscription, not one for each renewal")
        XCTAssertEqual(renewed.first?["id"] as? String, bought["id"] as? String)
        try show("renewed", try XCTUnwrap(renewed.first))
    }

    func testTurningRenewalOffShows() async throws {
        _ = try await buyPro()
        let transaction = try XCTUnwrap(session.allTransactions().first)
        try session.disableAutoRenewForTransaction(identifier: transaction.identifier)
        // The kit takes a moment to say so, as it does with a refund.
        var now = try await held()
        for _ in 0..<40 {
            if try facts(now.first?["renewal"])["autoRenewStatus"] as? Int == 0 { break }
            try await Task.sleep(nanoseconds: 250_000_000)
            now = try await held()
        }
        try show("cancelled", try XCTUnwrap(now.first))
        XCTAssertEqual(try facts(now.first?["renewal"])["autoRenewStatus"] as? Int, 0)
    }

    func testARefundEndsIt() async throws {
        let bought = try await buyPro()
        _ = try await ask("finish", ["ids": [bought["id"] as? String ?? ""]])
        let transaction = try XCTUnwrap(session.allTransactions().first)
        try session.refundTransaction(identifier: transaction.identifier)
        for _ in 0..<20 {
            if try await held().isEmpty { return }
            try await Task.sleep(nanoseconds: 500_000_000)
        }
        XCTFail("a refunded plan is still held")
    }

    func testRestoreFindsIt() async throws {
        let bought = try await buyPro()
        let restored = try await ask("restore")
        XCTAssertEqual((restored["purchases"] as? [[String: Any]])?.first?["id"] as? String, bought["id"] as? String)
    }

    func testRefusals() async throws {
        for (method, args) in [
            ("buy", ["id": pro, "account": "not an account"]),
            ("buy", ["id": "com.kalvoe.survey.nothing", "account": account]),
            ("open", ["url": "http://example.com"]),
            ("open", ["url": "javascript:alert(1)"]),
            ("nothing", [:]),
        ] as [(String, [String: Any])] {
            do {
                _ = try await ask(method, args)
                XCTFail("\(method) \(args) was let through")
            } catch {
                XCTAssertFalse(error.localizedDescription.isEmpty)
                XCTAssertFalse(error.localizedDescription.contains("error "), error.localizedDescription)
            }
        }
        let none = try await held()
        XCTAssertTrue(none.isEmpty)
    }
}
