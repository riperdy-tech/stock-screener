# Brief: let visitors browse every stock, not just the list

Stockpeak (stock-screener), 2026-12-07. For Claude Design. Read alongside the rest of this folder; `07_VISUAL_LANGUAGE_AND_VOCABULARY.md` sets the look.

## The situation

Stockpeak screens about 7,000 US stocks. An AI analyst then reads the top names and gives each one a verdict (BUY, WATCH, AVOID) and a value.

Earlier we asked to make the front page about the AI's work and to cut the clutter. That went too far. The front page (the Desk) now shows only the screener's short list:

| Group | Stocks | Shown on the Desk? |
| --- | ---: | --- |
| Research now (the screener's top names) | 64 | Yes |
| Watchlist (the next names) | 98 | Yes |
| Analysed by the AI but not on the list (on-demand and extra reads) | 119 | Yes, since 2026-12-07 (a stopgap section) |
| Passed the safety filters, not on the list | about 2,500 | **No**: only a search hit, max 6 lines |
| Vetoed by the safety filters | 4,273 | **No**: only a search hit, with the veto reason |
| **All screened stocks** | **7,071** | — |

What this means for a visitor:

- You cannot browse the market. You only find a stock if you already know its name and type it.
- You cannot easily see a stock's **screen score**, the first-stage result. Before 2026-12-07 the score was not shown on the Desk at all. The only way to reach it was the funnel's "How 2,798 became 162" panel, opened and searched.
- The concrete case: the operator asked the AI to analyse Microsoft. It was analysed (AVOID, screen score 62, rank 1,359) but was nowhere on the page.

The stopgap on 2026-12-07 added the 119 analysed off-list stocks as their own section, a "screen" column (percentile) on every row, and the score on search hits. That fixes the analysed stocks. It does not let anyone browse the whole universe.

## The proposal: an "All stocks" view

One table with every screened stock, reached from the Desk with one click: a tab or a clear link. It is not a replacement for the Desk. The Desk stays focused on the list and the AI's verdicts.

**Rows.** All 7,071 stocks. Vetoed stocks stay in the table with the reason shown. Nothing is hidden, but the screen result is always visible.

**Columns (first pass):**

| Column | Source field | Notes |
| --- | --- | --- |
| Ticker, company name | price info | Links to the stock page `/t/<TICKER>` |
| Sector | `sector` | |
| Price | price file | |
| Screen result | `fct_band`, `fct_veto` | One of: Research now, Watchlist, Passed, Vetoed (with the reason) |
| Screen score | `fct_percentile` (0–100) | Empty for vetoed stocks |
| Screen rank | `fct_rank` | Empty for vetoed stocks |
| Door | `fct_nominated_doors` | Which of the screener's two doors it cleared, if any |
| AI verdict | gemini overlay | BUY / WATCH / AVOID / no call; empty if not analysed |
| Our value and upside | gemini overlay | Only where the AI gave a value |

**Controls:**

- Sort by any column. Default: screen score, high to low.
- Filters: screen result (on list / passed / vetoed), door, sector, AI verdict (incl. "not analysed"), and a search box for ticker or name. These reuse the Desk's existing filter row.
- Paging or windowed scrolling at about 100 rows. The data is already loaded on the client.
- A one-line count: "showing N of 7,071".
- The URL keeps filters and sort, so a view can be shared and Back works. The Desk already does this.

**Mobile.** Rows become cards, like the Desk: ticker, name, screen result and score, and the AI verdict if there is one.

**Languages.** English, Korean and Chinese, like every other page.

## Questions for design

1. A tab next to the Desk, or a link from the Desk's status line and funnel ("7,071 US stocks ›")?
2. How to show vetoed stocks: dimmed rows, or one short reason tag on a normal row?
3. Should the Desk's stopgap section ("Analysed, not on the list") stay once this view exists, or become a filter preset here?
4. Is a small score bar, or the five pillar bars the Desk already draws, worth adding beside the number?

## Constraints

- Everything comes from static JSON files already loaded by the site (`factor_scores.json` holds all 7,071 stocks). No new backend.
- Honesty rules apply (`05_STATES_AND_HONESTY_RULES.md`): a missing value shows a dash, never a zero, and an AI value is shown only where the AI gave one.
- This is paper analysis, not investment advice. The existing notice stays.
