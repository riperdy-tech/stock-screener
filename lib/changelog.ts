// Single source of truth for the app version + changelog shown in the header
// version button (left of the "?" help button in the Cockpit). Newest first.
// Keep this in sync with the root CHANGELOG.md.

export const APP_VERSION = '0.6.2';

export interface ChangelogEntry {
    version: string;
    date: string;        // ISO (YYYY-MM-DD)
    title: string;
    changes: string[];
}

export const CHANGELOG: ChangelogEntry[] = [
    {
        version: '0.6.2',
        date: '2027-01-02',
        title: 'A stricter top label',
        changes: [
            'Significantly undervalued now also needs a cautious test: the value of a share must stay above the price even if profits only come in as they usually did at companies with a similar record and price.',
            'Why: from 2010 to 2025, the companies that looked cheapest went on to earn clearly less than their own past suggested, and our forecasts did not allow for that.',
            'The result of the test is on the Valuation tab of each stock.',
        ],
    },
    {
        version: '0.6.1',
        date: '2026-12-30',
        title: 'The AI analyst looks beyond the list',
        changes: [
            'Each week about 40 stocks from the rest of the market get a look as well. The AI analyst reads them in full, unless a short check shows the price is above our value, and they appear on the Stocks page with a label.',
            'Why: the Significantly undervalued stocks were mostly consumer, financial and technology companies, and none was in energy, materials, real estate or utilities.',
        ],
    },
    {
        version: '0.6.0',
        date: '2026-12-29',
        title: 'A simpler site',
        changes: [
            'The list is now one table: price, our value, the gap between them, the label and the analysts\' target. Click a column to sort it; the boxes above it show one label at a time.',
            'Each stock page has five tabs. The first shows the label, the three prices, the price chart with our value on it, the main points and risks, and a table of key numbers.',
            'The reasons behind our numbers are still there, one click away: "Why" next to a forecast, "Source" next to a finding.',
            'Search is in the header on every page and finds a stock by ticker or company name.',
            'Track record, Portfolio, Macro, the request page and the Help text are shorter and use the same layout. Portfolio shows our value and label beside each holding.',
            'Fixed: Portfolio said the AI book was in cash; the Chinese text mixed Simplified and Traditional characters.',
        ],
    },
    {
        version: '0.5.2',
        date: '2026-12-28',
        title: 'Stocks are labelled by value, not as a buy',
        changes: [
            'BUY, WATCH and AVOID are gone. Each stock is now Significantly undervalued, Undervalued, Fairly valued, Overvalued or Not valued.',
            'The label compares our value with the price: fairly valued is within 15% of it. Significantly undervalued also passes a stricter test, and the AI book holds those stocks as before.',
            'The expected yearly return and the chance that the value is above the price are no longer shown.',
            'Why: tested on past years, a bigger gap between our kind of value and the price did not lead to better returns. The site shows what we think a stock is worth and makes no buy call.',
        ],
    },
    {
        version: '0.5.1',
        date: '2026-12-28',
        title: 'The AI no longer reads Trend leader stocks again',
        changes: [
            'Stocks that only the Trend leader door lists stay on the list with their last rating and its date. Their pages say the AI no longer reads them again.',
            'Why: of the 15 with a rating, none was a BUY. The reads go to the new door and to BUY-rated stocks that are not on the list.',
        ],
    },
    {
        version: '0.5.0',
        date: '2026-12-28',
        title: 'A fourth door: Steady value',
        changes: [
            'A fourth door, Steady value, lists stocks that are cheap for their sector without strong price momentum, with margins not at a peak and sales not in decline.',
            'It adds up to 50 names to the watchlist, on top of the other three doors. Research now and the other doors do not change.',
            'Why: the screen leaned towards stocks already rising, so many cheap, steady companies had no way onto the list.',
        ],
    },
    {
        version: '0.4.0',
        date: '2026-10-05',
        title: 'A new light Desk, a Track record page and a Macro page',
        changes: [
            'The site has a new light look.',
            'The Desk is one table under a funnel that shows how the universe narrows to the names the AI analyst has valued. The separate lenses are gone.',
            'Each stock page is built around the crux: what the price assumes that the analyst does not.',
            'A new Track record page leads with a scoreboard of graded verdicts, then the paper books.',
            'A new Macro page shows the macro backdrop the analyst reads, with its cost of capital. It is background, not a call on the market.',
            "My portfolio now shows the machine's stance on each holding.",
            'Verdicts from the old analyst are no longer shown on the Desk or in My portfolio. They stay on each stock page as earlier verdicts.',
            'The Handbook was rewritten for the new Desk, the crux, the follow-up system, the Track record and Macro pages, with new glossary terms in English, Korean and Chinese.',
        ],
    },
    {
        version: '0.3.0',
        date: '2026-10-01',
        title: 'The site now describes the current system',
        changes: [
            'The scoring engine is the dual-door screen, now with a third door for trend leaders. The older equal-weight factor model was deleted on 2026-09-22.',
            'Sector tilt is off. Every sector gets the same share of shortlist places until the macro engine proves it can pick sectors.',
            'The AI analyst is being rebuilt. Verdicts still on record come from the old analyst, so they are shown as blocked, not as picks.',
            'The AI paper record restarts from zero when the new analyst goes live; the old history will be archived.',
            'The Kelly-sized plans and the old LLM overlay are retired.',
            'The Handbook was rewritten to match: the desk, the three doors, bands and warnings, the AI analyst and its gate, the macro engine, and the track record.',
        ],
    },
    {
        version: '0.2.1',
        date: '2026-08-13',
        title: 'Non-tradable names removed from the quant and RS2 lanes',
        changes: [
            'Names that have left the NASDAQ/NYSE/AMEX listing — acquired, taken private, ticker renamed, or suspended pending a merger — are now vetoed as not_tradable. They lose their quant band and their RS2 verdict, so they can no longer be ranked, planned, or bought.',
            'Why: the stock database is carry-forward and was never pruned, so a name that left the listing kept its last good record and kept being scored on frozen fundamentals. CPRX left the listing after the 2026-07-16 scan, was never fetched again, and 25 days later was still ranked #6 in the universe with research_now in BOTH lanes — until the broker refused the order as suspended. 231 such records were in the file.',
            'Detection is preemptive: every scan records whether each name is still in the live exchange listing, and a name absent for more than 5 days is vetoed. No broker rejection, no price guesswork.',
            'Guarded both ways: a 5-day grace period absorbs listing-feed hiccups, and if more than 10% of the universe ever reads as unlisted the check disables itself rather than emptying the portfolio. A name that returns to the listing is un-vetoed automatically.',
            'Names that are still listed but cannot be traded anyway (a halt, or a gap on the broker side) can be declared by hand in scripts/not_tradable.json.',
        ],
    },
    {
        version: '0.2.0',
        date: '2026-08-04',
        title: 'equal_llm churn fix — exit hysteresis (F-04)',
        changes: [
            'equal_llm now RETAINS a held name that has slipped out of the strict research_now gate until it drops below a looser exit band (live margin-of-safety < 10% or conviction < 9.0; deep-value MoS ≥ 25% always holds). The entry gate is unchanged.',
            'This stops the F-04 boundary churn: names parked near the MoS/conviction cliff no longer round-trip in and out of the book on ordinary daily price noise. A genuine bearish or hard-sell verdict still exits immediately.',
            'Benchmarked over a git-history replay at 0.25%/side: nets more than the old hard cliff (about +0.5pt after the verdict-stability fix) while cutting equal_llm trades roughly 30%.',
            'Added this version button and changelog.',
        ],
    },
];
