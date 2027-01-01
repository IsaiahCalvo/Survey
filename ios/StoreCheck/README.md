# StoreCheck

Checks `ios/App/App/KalvoeStore.swift` against Apple's own App Store testing kit,
with no Apple developer account: prices, a purchase, a renewal, a refund, another
country (KAL-1087). A small app of its own, so it builds in a minute; it is never
shipped. GitHub runs it (`.github/workflows/ios-native.yml`, job `store`):

    bash ios/StoreCheck/check.sh

`Plans.storekit` holds the four products as they will stand in App Store Connect.
What Apple's kit signs is then read by the server's own rules (`readPurchases.mjs`).
