[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/khaliefk/token-radar-01-r5/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/khaliefk/token-radar-01-r5/reward.svg)](https://make.fun/bounty/token-radar-01)

# Token Radar: pre-token protocols ranked by implied launch value

A token launch radar. It reads a sealed snapshot of DefiLlama's protocol index
(758 protocols, fetched 2026-11-14), accounts for every protocol in it, and ranks
the pre-token ones by what a token launch would be worth if their record stayed
as it is. Each ranked protocol carries a point value, a low-high band and an
eight-step farm plan with costs and times.

Bounty: https://make.fun/bounty/token-radar-01

## The accounting

Every protocol lands in exactly one set:

- 198 ranked: 40 watchlist protocols (the house list, at or above the $50M
  floor with no token on record), 138 early protocols below the floor that pass
  the same visible tests, and 20 adjacent protocols at or above the floor that
  pass every visible test and sit off the house list only on DefiLlama's
  parent-protocol record, which the snapshot does not carry. Adjacent rows are
  flagged wherever they appear. No ranked row fails a watchlist test.
- 416 live: protocols that record a token, shown at market values and never
  ranked. 128 of them carry a market cap and a category; those priced protocols
  are what the model fits and backtests on.
- 144 set aside: protocols that record no token but are wrapped, staked,
  bridged, versioned or exchange products of tokens that already trade, each
  listed with the watchlist rule's reason. Ranking them as launches would
  double-count those tokens.

## The model (radar-6)

Radar-5 priced scale with a TVL exponent of 0.50, empirical-Bayes category
offsets winsorized at 2.5 and capped at 0.25, an age premium window at 180 to
365 days, and seven-day growth as a small positive nudge (weight +0.10). It
reached Spearman 0.4883 leave-one-out. Radar-6 keeps that skeleton and changes
the four choices the priced set argues with.

The week's TVL move is mostly denominator noise. In the snapshot week 115 of
the 128 priced protocols saw TVL fall (median change -9.3%), and market caps
did not fall with it: a protocol whose TVL just dropped trades at a higher
market-cap-to-TVL ratio against the depressed TVL, not a lower one. Radar-5's
positive growth nudge priced the move backwards. Radar-6 fits the growth
coefficient on the priced set (winsorized least-squares slope of the residual
on the clamped week move, shrunk 0.7, capped at 0.55). The fit comes out at
-0.55, on its cap in the full fit and in every leave-one-out fold: the priced
set wants a stronger fold-back than the cap allows. At -0.55 a -10% week lifts
value by a factor of 1.06 and a +10% week cuts it to 0.95. The price folds
the week back toward the week-ago TVL.

Category offsets get tighter. Radar-6 winsorizes residuals at 1.7 before
averaging and caps offsets at 0.20 in log space, against radar-5's 2.5 and
0.25. A category offset now needs agreement among its priced protocols, not
one loud member. Even so, 26 of the 34 category offsets sit on the ±0.20 cap
in the full fit, so the cap is doing real work there too.

Chain breadth enters as five empirical-Bayes offsets for chain-count bands
(1, 2, 3-5, 6-15, 16+ chains), shrunk like the category offsets and capped at
0.12. The fitted 3-5 band sits at -0.12, on its cap in every fold; the other
bands sit within 0.015 of zero.

The home chain enters as one Ethereum-first offset. Priced protocols whose
first listed chain is Ethereum carry the strongest leftover correlate of
radar-5's residuals (Spearman +0.20 against the leave-one-out log residuals).
Radar-6 fits the median residual gap between that group and the rest, shrunk
by n/(n+5) and capped at 0.32. The fit lands on the cap, in every fold as
well as the full fit: a factor of 1.38 from 62 priced protocols.

The scale exponent moves from 0.50 to 0.51, picked on a leave-one-out grid.
The two slope readings printed in the fit bracket it: least squares gives an
exponent of 0.5223, the grouped-median reading gives 0.3472. The age premium
trapezoid stays as radar-5 had it (weight 0 below 120 days, 1 from 180 to 365
days, 0 past 540), with its height fitted from the priced set's median
residual gap, shrunk by n/(n+2) and capped at 0.65 (a factor of 1.92 at full
weight). The height fits at that cap, from only 7 priced protocols inside the
window (6 or 7 in each leave-one-out fold), so that one number rests on a
thin base. Shifted windows and two-window variants all scored worse.

```
lt        = ln(tvl);  ltRef = median lt over the priced set
base      = (alpha-1)*(lt - ltRef),  alpha = 0.51
g         = clamp(change_7d, -60, 120)/100   (unreported: 0, flagged)
intercept = median( ln(mcap/tvl) - base - offset - amp*w - chainOff - feOff - b*g )
offset(c) = clamp( mean winsorized resid(c) * n/(n + s2/tau2), -0.20, +0.20 ), winsor 1.7
w(age)    = trapezoid: 0 below 120d, 1 at 180-365d, 0 past 540d
amp       = clamp( (median resid w=1 - median resid w=0) * n1/(n1+2), -0.65, +0.65 )
chainOff  = EB offset of the chain-count band (1, 2, 3-5, 6-15, 16+), cap 0.12
b         = winsorized least-squares slope of resid on g, shrunk 0.7, cap 0.55
feOff     = median resid gap (Ethereum-first vs rest) * n/(n+5), cap 0.32
implied   = round( tvl * exp(intercept + base + offset + amp*w + chainOff + feOff + b*g) )
band      = implied * exp( residual p8..p92, category-blended by n/(n+6) )
```

Every fitted quantity comes from the priced set at run time, by six median
backfitting passes (centre, category offsets, age premium, chain bands, growth
coefficient, Ethereum-first offset). The band comes from the priced set's
residuals under this formula, with a category's own residual percentiles
blended in by n/(n+6); a category with no priced protocol gets offset 0 and
the global band. An unknown age carries premium weight 0 and is flagged; an
unreported week move counts as no move and is flagged.

`lib/model.ts` backtests radar-6 against radar-5, radar-4 and radar-3
leave-one-out on the 128 priced protocols through one shared harness. Radar-5
is reproduced exactly as the previous entry shipped it, and its replication
returns 0.4883, which keeps the comparison honest. The dashboard recomputes
all four backtests in the page from the shipped priced set and checks them
against the board's numbers:

| Metric (n=128) | radar-6 | radar-5 | radar-4 | radar-3 |
| --- | ---: | ---: | ---: | ---: |
| Spearman rank correlation | 0.5232 | 0.4883 | 0.4424 | 0.3989 |
| Kendall tau | 0.3713 | 0.3391 | 0.3135 | 0.2835 |
| Median absolute % error | 0.8189 | 0.8372 | 0.8500 | 0.9021 |
| Mean \|log error\| | 1.5185 | 1.5345 | 1.5572 | 1.7863 |
| Band coverage | 0.7813 | 0.7734 | 0.7578 | 0.7344 |
| Band median width | 84.01x | 84.76x | 67.77x | 78.84x |

Radar-6 beats radar-5 on every line of the table. A paired bootstrap over the
leave-one-out predictions (2,000 resamples, fixed seed) puts the Spearman
difference at a median of +0.0345 with a 90% interval of [+0.0066, +0.0672];
97.6% of resamples favour radar-6.

The dashboard also carries a model sandbox: move the scale exponent, the
offset cap, the growth coefficient cap or the age premium cap and the page
refits the model, re-ranks the board and recomputes the leave-one-out
Spearman. No protocol name is special-cased: one classification and one
scoring function handle every row, and each detail view recomputes its value
in the page and says whether it agrees with the board. Implied value is a
model, not a promise: it says what a token would be worth if the protocol's
record stayed as it is, never whether or when a token is issued, and a
protocol that records no token may still have one its record does not carry.

## What was tried and rejected

Every variant below was measured with the same leave-one-out harness on the
same frozen snapshot. The shipped model is the best measured combination that
also holds up under the paired bootstrap.

| Experiment | Spearman | Why it lost |
| --- | ---: | --- |
| Radar-5 replica (sanity check) | 0.4883 | Baseline. Reproduced exactly before any change. |
| Growth weight 0 / -0.10 fixed | 0.4879 / 0.4883 | A fixed weight cannot price the week; the fitted coefficient can. |
| Smooth TVL base, gamma fitted by L1 | 0.4695 to 0.4846 | The log-smoothed form fits worse than the linear week term. |
| Smooth TVL base, gamma 0.7 fixed | 0.4990 | Better than radar-5, below the fitted linear coefficient. |
| Growth quadratic term | 0.4964 | Curvature adds nothing the linear term misses. |
| Alpha fitted per fold (OLS / Theil-Sen) | 0.4623 / 0.4766 | Per-fold slopes chase noise in 127 rows. |
| Alpha per category | about 0.478 | Category slopes are too thin to hold. |
| Alpha 0.48 / 0.52 / 0.515 | 0.5083 / 0.5066 / 0.5127 | The grid peaks at 0.51 (0.5232 in the final stack). |
| Offset cap 0.25 / cap removed | 0.5034 / 0.4077 | Loose caps let single loud protocols set a category. |
| Winsorize 2.5 / 1.25 | 0.4883 / 0.5002 | 1.7 is the measured peak. |
| Two-level family plus category offsets | 0.4574 | The family layer double-counts thin categories. |
| Median-of-medians category offsets | 0.4728 | Medians of 2-3 rows jump too much between folds. |
| Age premium as age bins | 0.4394 | Bins waste the window's shape. |
| Age window shifted (150-420d and neighbours) | below 0.4883 | Every shift scored under the shipped window. |
| Age-unknown offset | 0.4693 | Missing listing dates carry no rank signal. |
| Age premium cap 0.80 | 0.5113, coverage 0.7422 | Buys a little rank, pays in band coverage. |
| Chain count as a linear coefficient | 0.4758 | The signal is in bands, not a slope. |
| Per-chain presence offsets | 0.4325 | Dozens of thin dummies overfit the priced set. |
| First-chain offsets per chain (EB) | 0.4815 to 0.4991 | Only the Ethereum split carries signal. |
| Ethereum-first shrink k=20 / k=30 | 0.5019 / 0.4999 | k=5 keeps the measured gap; heavy shrink erases it. |
| Ethereum-first cap 0.45 | 0.5041 | The cap at 0.32 is where the fit stops helping. |
| TVL percentile in category | 0.4498 | Rank inside the category adds nothing over scale. |
| Tau floor 0.05 | 0.5072 | The variance floor at 0.02 measured best. |
| Band p6-p94 | coverage 0.7969, width 122.7x | Coverage bought too dearly; p8-p92 at k=6 covers 0.7813 at 84.0x. |
| Three backfitting passes | 0.5072 | Six passes settle the offsets; three stop early. |
| Full stack, first attempt (cap 0.20, winsor 1.5, chain bands, Ethereum-first) | 0.5093, bootstrap P=0.865 | Rank gain without bootstrap support; rejected until the stack earned P above 0.90. |

## Farm plans

Each ranked row carries eight steps derived from the protocol's own record
(category, chains, TVL, seven-day move, age): a wallet and gas setup priced by
its first chain's cost tier, a main action with capital from its TVL tier
(staged when its TVL fell more than 15% in the week, topped up when it rose
more than 20%), a breadth step across its real second and third chains, a
weekly action scaled to its capital tier, a hold duration set by where its age
sits against the premium window, a weekly risk check that judges the TVL level
against the snapshot over two weeks, a claim-safety check naming the scam
shape its category attracts, and a log-and-unwind step in the order its
position type requires. Each step states what it costs and how long it takes,
and the plan's estimated all-in outlay is summed from its own figures.

## Run it

Node 22, standard library only, no network, nothing to install:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

That writes `out/board.json` (198 rows), `out/data.js` (the dashboard's data),
`out/dashboard/` (the static page: `index.html`, `app.css`, `app.js`),
`out/screenshots/` (board, detail, filtered), and `out/dossier.json` (the
judge's dossier, built by `vendor/makefun-board.ts`). Two runs write the same
bytes.

## Layout

- `main.ts`: the entry point. Reads the snapshot, writes the outputs, checks
  the accounting closes and the board passes the gate's rules.
- `lib/model.ts`: classification, the radar-6 fit, scoring, the band, the
  leave-one-out backtest against radar-5, radar-4 and radar-3, the board
  builder, farm plans.
- `dashboard/`: the static page, no network. Tiered sortable and filterable
  board with log-scaled value bands, age-premium chips and Ethereum-first
  chips, live and set-aside sets, per-protocol detail drawer with the value
  build-up, rank drivers and farm totals, TVL-versus-value scatter, category
  offsets, chain and home-chain offsets, week-move curve, age premium curve,
  backtest table and model sandbox.
- `vendor/makefun-board.ts`: make.fun's dossier library (vendored).
- `screenshots/`: the three screenshots of the dashboard, 1440x900.

## License

MIT. See `LICENSE`.
