# Pass 4 probe 8 — account settings parity

Local e2e, 2026-12-07 08:24 UTC. Olive Owner. Sign-in via Survey so all three apps share the session. No production. No new accounts. Survey last name restored to Owner. Walkthru display name restored to empty (the seed).

## Before

| App | What it shows |
| --- | --- |
| Survey | Avatar **OO**, **Olive Owner**. Settings → first Olive, last Owner. Company tab: Start a company workspace (placeholder Acme Builders). No company yet. |
| Plot | Header **e2e-owner@example.com**. No profile name. No avatar. Settings click on the landing did not open a profile form. |
| Walkthru | Corner **E**. No name. Settings → Display name empty (placeholder Your name). Email e2e-owner@example.com. |

## Survey name → others

Saved last name **Probe8**. Survey hub and the file Team row became **OP Olive Probe8** (initials from the new name). Reload Plot: still the email. Reload Walkthru home: still **E**. Walkthru Settings Display name still empty.

## Walkthru name → others

Saved Display name **Walk Probe8** (“Saved just now”). Survey reload still **Olive Owner** / OO. Plot still the email. Walkthru corner stayed **E** (letter of the email, not the display name).

## Org / team

Did not create a company (would leave a new org on the seed). Survey is the only app with a Company tab here. Walkthru Settings has no Company row on General for this account. Plot has none. Document Team on Survey (Olive / e2e-editor / e2e-viewer) is a project share list, not an account org.

## Why

Survey writes `user_metadata.first_name` / `last_name` / `full_name`. Walkthru reads and writes `user_metadata.display_name`. Plot paints `suite.email` and `avatarLetter(email)`.

## Restored

Survey **Olive Owner**. Walkthru display name **empty**.
