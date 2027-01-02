# Changelog

User-facing changes are mirrored in the header version button (Cockpit), sourced
from `lib/changelog.ts` — keep the two in sync.

## [0.6.2] — 2027-01-02

### A stricter top label

- Significantly undervalued now also needs a cautious test: the value of a share
  must stay above the price even if profits only come in as they usually did at
  companies with a similar record and price.
- Why: from 2010 to 2025, the companies that looked cheapest went on to earn
  clearly less than their own past suggested, and our forecasts did not allow
  for that.
- The result of the test is on the Valuation tab of each stock.

## [0.6.1] — 2026-12-30

### The AI analyst looks beyond the list

- Each week about 40 stocks from the rest of the market get a look as well. The
  AI analyst reads them in full, unless a short check shows the price is above
  our value, and they appear on the Stocks page with a label.
- Why: the Significantly undervalued stocks were mostly consumer, financial and
  technology companies, and none was in energy, materials, real estate or
  utilities.

## [0.6.0] — 2026-12-29

### A simpler site

- The list is now one table: price, our value, the gap between them, the label
  and the analysts' target. Click a column to sort it; the boxes above it show
  one label at a time.
- Each stock page has five tabs. The first shows the label, the three prices,
  the price chart with our value on it, the main points and risks, and a table
  of key numbers.
- The reasons behind our numbers are still there, one click away: "Why" next to
  a forecast, "Source" next to a finding.
- Search is in the header on every page and finds a stock by ticker or company
  name.
- Track record, Portfolio, Macro, the request page and the Help text are shorter
  and use the same layout. Portfolio shows our value and label beside each
  holding.
- Fixed: Portfolio said the AI book was in cash; the Chinese text mixed
  Simplified and Traditional characters.

## [0.5.2] — 2026-12-28

### Stocks are labelled by value, not as a buy

- BUY, WATCH and AVOID are gone. Each stock is now Significantly undervalued,
  Undervalued, Fairly valued, Overvalued or Not valued.
- The label compares our value with the price: fairly valued is within 15% of it.
  Significantly undervalued also passes a stricter test, and the AI book holds
  those stocks as before.
- The expected yearly return and the chance that the value is above the price are
  no longer shown.
- **Why:** tested on past years, a bigger gap between our kind of value and the
  price did not lead to better returns. The site shows what we think a stock is
  worth and makes no buy call.

## [0.5.1] — 2026-12-28

### The AI no longer reads Trend leader stocks again

- Stocks that only the Trend leader door lists stay on the list with their last
  rating and its date. Their pages say the AI no longer reads them again.
- **Why:** of the 15 with a rating, none was a BUY. The reads go to the new door
  and to BUY-rated stocks that are not on the list.

## [0.5.0] — 2026-12-28

### A fourth door: Steady value

**What:** a fourth door onto the list.

- **Steady value** lists stocks that are cheap for their sector without strong
  price momentum, with margins not at a peak and sales not in decline.
- It adds up to 50 names to the watchlist, on top of the other three doors.
  Research now and the other doors do not change.
- **Why:** the screen leaned towards stocks already rising, so many cheap, steady
  companies had no way onto the list.

## [0.4.0] — 2026-10-05

### A new light Desk, a Track record page and a Macro page

**What:** the site was redesigned (Stockpeak v3, "Institutional Light").

- **New light look.**
- **The Desk** is one table under a funnel that shows how the universe narrows to
  the names the AI analyst has valued. The separate lenses are gone.
- **Stock pages** are built around the crux: what the price assumes that the
  analyst does not.
- **Track record** is its own page and leads with a scoreboard of graded verdicts,
  then the paper books.
- **Macro** is a new page: the macro backdrop the analyst reads, with its cost of
  capital. It is background, not a call on the market.
- **My portfolio** shows the machine's stance on each holding.
- **Old-analyst verdicts** are no longer shown on the Desk or in My portfolio; they
  stay on each stock page as earlier verdicts.
- **Handbook:** rewritten for the new Desk, the crux, the follow-up system, the Track record and Macro pages, with new glossary terms in English, Korean and Chinese.

## [0.3.0] — 2026-10-01

### The site now describes the current system

**What:** the site's Handbook, workflow diagram and glossary were rewritten for
the system that exists now.

- **Scoring engine:** the dual-door screen, now with a third door for trend
  leaders. The older equal-weight factor model was deleted on 2026-09-22.
- **Sector tilt is off.** Every sector gets the same share of shortlist places
  until the macro engine proves it can pick sectors.
- **The AI analyst is being rebuilt.** Verdicts still on record come from the old
  analyst, so they are shown as blocked, not as picks.
- **The AI paper record restarts from zero** when the new analyst goes live; the
  old history will be archived.
- **Retired:** the Kelly-sized plans and the old LLM overlay.
- **Handbook:** rewritten — the desk, the three doors, bands and warnings, the AI
  analyst and its gate, the macro engine, and the track record.

## [0.2.1] — 2026-08-13

### Non-tradable names removed from the quant and RS2 lanes

**What:** `score_factors.py` gained a `not_tradable` veto (engine:
`scripts/tradability.py`). A vetoed name loses `fct_band`, and — through the
veto guardrail already in `apply_llm_overlay()` — its RS2/LLM band too, so it
cannot be ranked, planned, sized, or ordered by any downstream consumer.

**Why:** `stocks.json` is a carry-forward database and is **never pruned**.
`fetch_data.py` scans today's NASDAQ/NYSE/AMEX listing and writes results into
the previous run's records, so a name that leaves the listing (acquired, taken
private, ticker renamed, suspended pending a merger) keeps its last good record
forever and keeps scoring on frozen fundamentals.

**Evidence:** CPRX left the listing after the 2026-07-16 scan and was never
fetched again. Twenty-five days later it was still `fct_rank` 6 with a
`research_now` band in **both** lanes, held by `equal` and `equal_llm`, and RS2
was still publishing conviction 13.0 / "Initiate Position" against a price
frozen at the deal. KIS was the first component in the stack to notice, on
2026-08-13, when it refused the buy with 거래정지종목 — four weeks late. On that
date `stocks.json` carried **231** records absent from the live listing; 6 of
them still had a live quant band (AVNS, BK, CPRX, EA, JHG, MASI).

**Detection is preemptive, not reactive.** `fetch_data.py` now stamps
`last_listed` on every record from the exchange listing it already fetches each
run; a name absent for more than `grace_days` (5) is vetoed. No broker
round-trip, no price-staleness heuristics, no extra API.

**Two safety valves**, because the failure mode of this check is catastrophic
(a truncated listing feed makes the entire universe look delisted):
- `fetch_data.py` skips the whole reconciliation when the listing returns fewer
  than 5,000 names — `last_listed` simply fails to advance and nothing is newly
  vetoed until the feed recovers.
- `tradability.scan()` drops the automatic path entirely when more than 10% of
  the universe reads as unlisted, and says so loudly in the run log.
Unknown listing state is never a verdict, and a name that returns to the listing
is un-vetoed on the next run.

**Manual list:** `scripts/not_tradable.json` covers names that are still listed
but untradable anyway (a halt, or a broker-side gap — the GRDN/JLHL/WILC class
in `docs/KIS_SYNC.md`). Seeded with CPRX. This is the audit's F-11 proposal
("maintain an explicit exclude-list for KIS-untradable names so the ledger and
account agree on the investable set"), previously declined.

**Held names are not force-sold.** A vetoed name has `fct_band = None`, which
`track_paper_portfolios.py` reads as *unevaluated* rather than *departed*, so it
is carried, not liquidated — correct for a suspended name, which cannot be sold
anyway. Exit it manually once the tape reopens.

**Implementation:** `scripts/tradability.py` (pure, stdlib-only), a listing
stamp in `fetch_data.py`, a veto branch in `score_factors.py` writing
`fct_veto='not_tradable'` + `fct_veto_detail`. Covered by 15 unit tests in
`scripts/test_tradability.py`.

## [0.2.0] — 2026-08-04

### equal_llm churn fix — exit hysteresis (F-04)

**What:** `scripts/track_paper_portfolios.py` now retains a held `equal_llm` name
that has slipped out of the strict `research_now` gate until it falls below a
looser **exit band**, instead of selling it the moment it crosses the cliff.

- **Entry unchanged** — a name still enters only on the strict gate
  (`score_factors.apply_llm_overlay`: deep MoS ≥ 30 / MoS ≥ 15 & conviction ≥ 9.5).
- **Exit band (new)** — a held name is retained while live MoS ≥ 10 **or**
  (conviction ≥ 9.0 with MoS ≥ 10 or a fresh buy), and always while deep-value
  MoS ≥ 25. Below that it sells via the normal 2-run leaver path.
- **Hard exits preserved** — a bearish/hard-sell verdict (AVOID/SELL/REDUCE/TRIM/
  EXIT/SHORT or stance `overvalued`) or a quant veto still exits immediately;
  hysteresis only buffers the *numeric* boundary.
- **Scope:** `equal_llm` only. The quant `equal` ledger (F-07) is untouched.

**Why:** F-04 was the dominant remaining churn engine after the F-01 verdict-
stability (anchor) fix. Live MoS is recomputed daily against moving prices, so a
name near MoS 15 / conviction 9.5 oscillated in and out of the book on ordinary
price noise — paying two sides of cost each round-trip, and mechanically selling
into strength.

**Evidence:** git-history replay (`scratchpad/hyst_bench.py`, `hyst_sweep.py`,
validated vs production `fct_band_llm` at 0.859 Jaccard). At 0.25%/side the
hysteresis book nets more than the hard cliff (~+0.5pt over the post-anchor
window) and cuts `equal_llm` trades ~30%; the exit-threshold sweep shows a
plateau at MoS-exit 8–12 that degrades if widened past that.

**Implementation:** new `llm_hold_qualifies()` helper + target-set retention in
`track_paper_portfolios.py`; thresholds `HYST_EXIT_MOS/DEEP/CONV = 10/25/9.0`.
Live-MoS/staleness/bearish logic mirrors `score_factors.apply_llm_overlay` — kept
in sync via comments. Covered by 7 unit tests in
`scripts/test_track_paper_guards.py`.

**UI:** added a header version button (left of the `?` help button) that opens
this changelog, sourced from `lib/changelog.ts`.
