# Pass 11 — retest on origin HEAD

Local e2e, pulled and restarted. Olive Owner except Vera for #2201/#2111, then Olive restored. Throwaway **P12 Survey 292665**. Protected seed opened read-only. No Microsoft Connect, no Entra, no consent. No accounts created.

Running SHAs (in-app Survey build stamp **3a12c7321 · 17:51**):

| App | SHA |
| --- | --- |
| Survey | `3a12c732166120e88d18ceff59e1ba6968154c8d` |
| Plot | `8092e87089c7aca938790f8b231e9081a8d9483e` |
| Walkthu | `51516af5c70443381867df4cdd8d51a665ce3e6a` |

JSON: `pass11.json` `pass11-fill.json`. 17:52–17:57 UTC.

## Fixed (with proof)

**#2217** Walkthru `?project=<P12 id>` now opens **P12 Survey 292665** (2772 ms). Survey PDF and Plot drawing listed. Walkthroughs still “None linked yet.” Screenshot `p11-2217-query.png`.

## Still open

| Issue | Result |
| --- | --- |
| #2107 | Menu: Settings, Open Walkthru, Keyboard shortcuts, Sign out. No Open Plot. |
| #2110 | Rail accepts 400% and **2063%**. Sheet is a white void at 2063%. |
| #2111 | Vera sees seed **E2E Sample Project** on Plot (0 documents). Does not see P12. Invites still not accepted. |
| #2166 | Survey top **15/17** unlabeled. |
| #2174 | Plot P12 lists **P14LiveWrite** only. No `P15-once-292665.pdf`. Red “Plot couldn't reach its online file store.” |
| #2180 | Closed on GitHub; **not fixed**. Survey sign-out 2318 ms: live Plot still shows the email and Sign out; live Walkthru still on Walkthroughs. Reload: both Sign in. |
| #2186 | Send to Plot 3527 ms, no toast, Plot still no PDF. |
| #2197 | Plot header is still the email, no Olive Owner. Walkthru Display name is now **Olive Owner** (was empty Pass 8). No write-test this pass. |
| #2199 | Blocked by Walkthu #890. Marker `P11-rt-292665` never written. |
| #2201 | Vera on Plot still has **+ New Project**. |
| #2202 | Open Walkthru href `https://walkthru-nightly.kalvoe.com` (no `?project=`). 1851 ms to hosted Nightly Sign in. Drops project and local session. |
| #2239 | No Walkthru note/photo. Survey Issues still ISS-1 only. Photos still the old red PNG. |
| #2269 | Plot bottom **23** unlabeled. |
| #2270 | Walkthru top **22/26** unlabeled. |
| Walkthu #890 | New Walkthrough in Project **5038 ms**, “Could not save to the project. Try again.” None linked yet. |

## Round-trip

Skipped. Create still fails, so no note or photo was added on P12.

## M365 / Office / Teams (no Connect)

Did not click Connect, Link Microsoft, Link Google, Import from OneDrive, Save to OneDrive, or From OneDrive / SharePoint.

- Survey Settings → Connected services: **Microsoft — Not connected. Connect to sync exports to OneDrive.** Sign-in methods: Google and Microsoft **Available to link**. Stayed on `survey.kalvoe.com`.
- Survey hub and P12 show OneDrive / SharePoint buttons. No Teams tab in Settings.
- Plot landing: **Import from OneDrive / SharePoint**. Signed-out chrome also shows **Connected Accounts**. No Teams copy on the landing.
- Walkthru home: **OneDrive**. Share menu: Save PowerPoint/Excel to OneDrive / SharePoint, live Excel. Settings General has no Microsoft row.
- Kal Voe session is still the shared cookie. Microsoft is a separate connect in each app. All three show disconnected / not linked. No Entra prompt.

Olive restored after the #2180 probe.
