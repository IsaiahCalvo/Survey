# Pass 28 timings (ms)

Anything over 3 s is called out in the issue text.

| Step | ms |
| --- | ---: |
| create-checkout-session probe | 8005 |
| create-portal-session probe | 8004 |
| olive Survey sign-in | 3895 |
| olive Walkthu sign-in | 3079 |
| Fran Free New project click | 1514 |
| Walkthu Send to Survey dialog | 2542 |
| Walkthu Send and open Survey | 4073 |
| Survey Send to Plot | 3064 |
| Walkthu reload after Survey sign-out | 1663 |
| Survey reload after expired JWT | 1100 |
| GoTrue logout global | 53 / 40 |
| refresh after logout | 12 |
| Survey reload after corrupt JWT | 3086 |
| Olive REST Alpha project | 4 |
| Olive REST Beta project | 14 |
| Eddie REST Alpha project | 4 |
| Eddie REST Beta project | 3 |

Checkout and portal are TimeoutError. Send to Survey toast is the shared-account check, not a completed transfer.
