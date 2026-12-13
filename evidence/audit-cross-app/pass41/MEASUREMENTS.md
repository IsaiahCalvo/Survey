# Pass 41 — slow and failing backends

Local e2e only. Olive Owner. Vault testers. Survey `ea0896ff0`, Walkthu `e3d5943`, Plot `2671aee1f` (main). Plot live branch not opened. Kong `:54421`. Throwaway **P41ZIG307e**. Production not written. Live Plot Sign in not opened.

Chrome Slow 3G CDP: **2000 ms** RTT, **50 KB/s**. Injected REST/storage/functions/auth **500**, abort-all, and token 500. No product patches.

## Slow 3G cold (before JS)

| App | Wait | Spinner | What you see | html |
| --- | ---: | --- | --- | ---: |
| Survey `/` | **21 193 ms** | 0 | Blank dark. Faint rails only. No Welcome back | 14 063 |
| Walkthu `/auth` | **48 004 ms** (goto timeout 40 s) | 0 | Blank white | 6 303 |
| Plot `/` | **48 002 ms** (goto timeout 40 s) | 0 | Blank white | 353 |

Unthrottled sign-in after that: Survey **4 213 ms**, Walkthu **1 723 ms**.

## Slow 3G after the hub is up

Open **P41ZIG307e proj**: **485 ms**. Foot **Synced · Pro**. Issue title save **8 026 ms**, SQL `P41ZIG307e slow-issue`, UI matches. No spinner. No toast. Work kept.

## Injected 500 / abort (browser still “online”)

| Action | Time | Told? | Retry? | SQL / result | Foot |
| --- | ---: | --- | --- | --- | --- |
| PATCH issue 500 | **2 524 ms** | Toast **Survey could not save that change. p41 injected 500**. Title rolled back | No | stayed `slow-issue` | **Synced · Pro** |
| Storage POST photo 500 | **3 013 ms** | Toast **Survey could not add a photo. p41 injected 500** | No | photos **0** | **Synced · Pro** |
| Functions 500 Send to Walkthru | **3 551 ms** | **Preparing the project for Walkthru…** then **The project transfer could not be completed.** Survey tab stays | No | — | **Synced · Pro** |
| Abort REST+storage+auth (down) | **4 512 ms** | No toast | No | cached Issues still on screen | **Synced · Pro** |
| Auth token 500 + reload | **4 153 ms** | No toast. Olive still signed in | No | hub still loads | **Synced · Free** (was Pro) |
| Sign in 500 | **5 150 ms** | Welcome back stuck on **Signing in…**. No error toast. Sign in button gone | Cannot click Sign in again (30 s timeout) | — | — |
| Plot `/api` 500 | **2 430 ms** | Red **Internal Server Error**. **No recent jobs yet.** | Reload after unroute shows **P12Pass12Job** | local | — |

Walk pin 500 was not exercised (pin row not found on the empty plan). Console: many `500 (Internal Server Error)`, Realtime websocket fails, one `invalid_credentials` from leftover auto-login.

## Protected / cleanup

Eddie P13 **editor**. E2E Sample Project present. P13 pin **P19 Camera pin**. `P41ZIG307e` projects **0**.
