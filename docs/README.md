# Token Radar — a token launch radar (make.fun: token-radar-01)

A program plus the dashboard it writes. It reads a sealed snapshot of every
protocol DefiLlama tracks, works out which ones still record no token and are
not a wrapped or staked product of one that trades, ranks them by what their
launch would be worth, and hands in a web dashboard with the board, a detail
view for every protocol, and the steps to farm it.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
```

Node 22.18 or later, standard library only, no network. `main.ts` reads the
snapshot, writes `out/board.json` (the ranked board), `out/data.js` (the
dashboard's data), copies `dashboard/` and `screenshots/` to `out/`, and
writes `out/dossier.json` with `vendor/makefun-board.ts` (the kit's library,
byte for byte the scorer's own copy).

Open `out/dashboard/index.html` in a browser: it reads `out/data.js` beside
it and renders with no network.

## The model (radar-2)

One function scores every row, from the snapshot's own figures only:

```
implied = round(tvl_usd × categoryMultiple × growthMult × maturityMult × chainMult)
```

- **categoryMultiple**: the median mcap/TVL of live-token protocols in the
  same category (n ≥ 2), clamped to [0.05, 1.5]; the overall median mcap/TVL
  when a category has fewer than 2 comparables. A flat multiple would price a
  lender like a DEX; the live market says otherwise (lending ~0.13, DEXes
  ~0.34, bridges ~0.56). A token with a $0 market cap is dead, not cheap, and
  is left out of the comparables.
- **growthMult** = 1 + clamp(change_7d, -60, 120) / 100 × 0.5
- **maturityMult** = 0.6 + min(age_days, 1095) / 1095 × 0.4 (unknown age: 365d)
- **chainMult** = 1 + min(chains − 1, 5) × 0.02 (multi-chain breadth)

The board covers all 40 watchlist protocols (TVL ≥ $50M, no token recorded)
plus every pre-token protocol below the floor that passes the strict rule:
not a wrapped, staked or bridged product, not an exchange, not a versioned
pool. Above the floor the board is the watchlist: the watchlist rule also
reads `parentProtocol`, which the snapshot does not carry, so an above-floor
protocol the watchlist leaves out is not added on a guess. No protocol name
is ever special-cased. A protocol "records no token" — the snapshot is a
record, not proof it has none.

## Farm plans

Six steps per row, derived from the protocol's category, chains, TVL and age:
a fresh wallet, the category's action with capital sized to TVL and gas tiered
by chain, one qualifying action a week, a hold sized to age, a points-page
check before withdrawing (claim only from the protocol's own link, never pay
to claim), and a farm log.

## Layout

```
main.ts                 the program (Node 22, stdlib only)
lib/model.ts            the radar-2 model, the board, the farm plans
vendor/makefun-board.ts the kit's dossier library, unmodified
dashboard/              the static page: index.html, app.css, app.js
screenshots/            1-board.png, 2-detail.png, 3-filtered.png (1440x900)
tests/model.test.mjs    the model's tests: node --test tests/model.test.mjs
verify.mjs              acceptance checks: node verify.mjs
screenshot.sh           retakes the three screenshots with headless Chromium
```

## Verify

```sh
node --test tests/model.test.mjs   # 11 tests: model, board, farm plans, contract
node verify.mjs                    # board, dossier, screenshots, no-network
```

## License

MIT (see LICENSE).
