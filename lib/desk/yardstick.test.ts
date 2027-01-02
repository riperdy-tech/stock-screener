// Run: node node_modules/sucrase/bin/sucrase-node lib/desk/yardstick.test.ts   (node:test; no other runner is installed)

import test from 'node:test';
import assert from 'node:assert/strict';
import type { DeskRow } from './rankings';
import { labelWhy } from './labelText';
import { plainNoValueReason } from './qwenText';
import { aiCounts, analystTarget, ourValue, runsApart, stripPos, stripScale, upside, valueLabel } from './yardstick';

type Opus = NonNullable<DeskRow['opus']>;
type Gem = NonNullable<DeskRow['geminiC']>;

const analyst = (mean: number | null, currency: string | null = null) =>
    ({ target_mean: mean, target_median: null, target_low: 9, target_high: 15, analysts: 7, rating: null, currency }) as Opus['analyst'];
const opus = (patch: Partial<Opus>) => ({ verdict: 'WATCH', currency: 'USD', value: { median: null, low: null, high: null }, ...patch }) as Opus;
const gem = (patch: Partial<Gem>) => ({ verdict: 'BUY', analysis: 'complete', date: '2026-11-17T13:44:38Z', valued: true, ...patch }) as Gem;
const row = (ticker: string, band: string, patch: Partial<DeskRow> = {}) =>
    ({ ticker, fct: { fct_band: band }, ...patch }) as unknown as DeskRow;

test('analystTarget: the file wins when its mean is a number', () => {
    const t = analystTarget(
        { row: { mean: 12.3, median: 12, high: 15, low: 9, fetched_at: '2026-11-18T01:02:03Z' }, generatedAt: '2026-11-18T02:00:00Z', source: 'Yahoo consensus via yfinance' },
        { opus: opus({ analyst: analyst(20) }), asOf: '2026-11-15' },
    );
    assert.deepEqual(t, { mean: 12.3, low: 9, high: 15, asOf: '2026-11-18', source: 'Yahoo consensus via yfinance', currency: null, comparable: true });
});

test('analystTarget: a file row without a fetch date takes the file date; a mean of 0 is a value', () => {
    const t = analystTarget({ row: { mean: 0 }, generatedAt: '2026-11-18T02:00:00Z' }, { opus: undefined });
    assert.equal(t?.mean, 0);
    assert.equal(t?.asOf, '2026-11-18');
    assert.equal(t?.low, null);
});

test('analystTarget: falls back to the overlay, with its date and currency', () => {
    const o = opus({ analyst: analyst(20) });
    for (const fileRow of [undefined, {}, { mean: null }, { mean: 'x' as unknown as number }]) {
        const t = analystTarget({ row: fileRow, generatedAt: '2026-11-18T02:00:00Z' }, { opus: o, asOf: '2026-11-15', source: 'Yahoo consensus via yfinance' });
        assert.deepEqual(t, { mean: 20, low: 9, high: 15, asOf: '2026-11-15', source: 'Yahoo consensus via yfinance', currency: 'USD', comparable: true });
    }
    const eur = analystTarget({ row: undefined }, { opus: opus({ analyst: analyst(20, 'EUR') }) });
    assert.equal(eur?.comparable, false);
    assert.equal(eur?.asOf, null);
});

test('analystTarget: none when neither carries a target', () => {
    assert.equal(analystTarget({ row: undefined }, { opus: undefined }), null);
    assert.equal(analystTarget({ row: { mean: null } }, { opus: opus({ analyst: null }) }), null);
    assert.equal(analystTarget({ row: undefined }, { opus: opus({ analyst: analyst(null) }) }), null);
});

test('ourValue: the read gives bear, base and bull', () => {
    const v = ourValue({ geminiC: gem({ value_base: 10, value_bear: 6, value_bull: 14, far_from_price: true, model: 'claude-sonnet-5-5' }), opus: opus({ verdict: 'AVOID' }) });
    assert.deepEqual(v, { base: 10, low: 6, high: 14, kind: 'scenarios', source: 'sonnet', date: '2026-11-17', far: true, currency: 'USD' });
    // a report with a chance holds percentiles; a chance of 0 is a value
    assert.equal(ourValue({ geminiC: gem({ value_base: 10, value_bear: 6, value_bull: 14, chance_above_price: 0 }) })?.kind, 'percentiles');
});

test('ourValue: Claude quick valuation gives its range midpoint, else the code median', () => {
    const review = { checked_on: '2026-11-15', fair_value_range: [40, 60] } as Opus['review'];
    const noCallRead = gem({ verdict: 'NO_CALL', valued: false });
    assert.deepEqual(
        ourValue({ geminiC: noCallRead, opus: opus({ review, value: { median: 45, low: 41, high: 52 } }) }),
        { base: 50, low: 40, high: 60, kind: 'range', source: 'claude', date: '2026-11-15', far: false, currency: 'USD' },
    );
    assert.deepEqual(
        ourValue({ geminiC: undefined, opus: opus({ value: { median: 45, low: 41, high: 52 }, captured_at: '2026-11-15T14:34:42+09:00' }) }),
        { base: 45, low: 41, high: 52, kind: 'runs', source: 'claude', date: '2026-11-15', far: false, currency: 'USD' },
    );
});

test('ourValue: none for no verdict, a no call, or a verdict without a number', () => {
    assert.equal(ourValue({ geminiC: undefined, opus: undefined }), null);
    assert.equal(ourValue({ geminiC: gem({ verdict: 'NO_CALL', valued: false }), opus: opus({ verdict: 'NO_CALL' }) }), null);
    assert.equal(ourValue({ geminiC: undefined, opus: opus({}) }), null);
    assert.equal(ourValue({ geminiC: gem({ valued: true }), opus: undefined }), null);
});

test('upside: a fraction against the price; null without a positive price', () => {
    assert.equal(upside(12, 10), 0.19999999999999996);
    assert.equal(upside(0, 10), -1);
    assert.equal(upside(12, 0), null);
    assert.equal(upside(null, 10), null);
    assert.equal(upside(12, undefined), null);
});

test('stripScale: one scale over every number, padded; positions stay inside it', () => {
    const s = stripScale([10, null, 20, undefined, 15]);
    assert.deepEqual(s, { lo: 9.2, hi: 20.8 });
    assert.ok(Math.abs(stripPos(10, s!) - 6.8966) < 1e-3);
    assert.ok(Math.abs(stripPos(15, s!) - 50) < 1e-9);
    assert.equal(stripPos(100, s!), 100);
    assert.equal(stripPos(-5, s!), 0);
});

test('stripScale: one number sits in the middle; no number gives no scale; 0 is a number', () => {
    const one = stripScale([50]);
    assert.deepEqual(one, { lo: 45, hi: 55 });
    assert.equal(stripPos(50, one!), 50);
    assert.deepEqual(stripScale([0]), { lo: -1, hi: 1 });
    assert.equal(stripScale([null, undefined, NaN]), null);
});

test('valueLabel: 15% either side is fair; the strict label needs the read\'s own BUY as well as the gap', () => {
    const label = (verdict: Gem['verdict'], value: number, price: number | null = 100) =>
        valueLabel({ geminiC: gem({ verdict, value_base: value, price_at_publish: 100 }), opus: undefined }, price)?.label;
    assert.equal(label('BUY', 130), 'significantly_undervalued');
    assert.equal(label('WATCH', 130), 'undervalued');
    assert.equal(label('AVOID', 116), 'undervalued');         // the gap decides, not the old verdict
    assert.equal(label('WATCH', 115), 'fairly_valued');
    assert.equal(label('AVOID', 85), 'fairly_valued');
    assert.equal(label('AVOID', 84), 'overvalued');
    assert.equal(label('AVOID', 0), 'overvalued');            // a value of 0 is a value
    assert.equal(label('BUY', 130, 125), 'fairly_valued');    // the price moved up to the value since the read
    assert.equal(label('BUY', 130, null), 'significantly_undervalued');   // no live price: the price of the valuation
});

test('valueLabel: no value, no reading, and Claude\'s quick valuation', () => {
    assert.deepEqual(valueLabel({ geminiC: gem({ verdict: 'NO_CALL', value_base: 200 }), opus: undefined }, 100), { label: 'not_valued', gap: null });
    assert.equal(valueLabel({ geminiC: undefined, opus: undefined }, 100), null);
    assert.equal(valueLabel({ geminiC: undefined, opus: opus({ verdict: 'BUY', value: { median: 200, low: null, high: null } as Opus['value'] }) }, 100)?.label, 'undervalued');   // never the strict label
});

test('labelWhy: the gap in words, and what kept an undervalued stock from the strict label', () => {
    const t = (k: string) => (k === 'lbWhyFair' ? k : `${k} {x}`);
    const why = (patch: Partial<Gem>) => {
        const r = { geminiC: gem({ price_at_publish: 100, ...patch }), opus: undefined };
        return labelWhy(t, r, valueLabel(r, 100)!);
    };
    assert.equal(why({ verdict: 'BUY', value_base: 130 }), 'lbWhySig 30%');
    assert.equal(why({ verdict: 'WATCH', value_base: 130, alpha_pts: 9, chance_above_price: 0.59 }), 'lbWhySpread 30%');
    assert.equal(why({ verdict: 'WATCH', value_base: 130, alpha_pts: 9, chance_above_price: 0.7 }), 'lbWhyRuns 30%');
    const passed = { verdict: 'WATCH', value_base: 130, alpha_pts: 9, chance_above_price: 0.7, price_at_publish: 100 } as const;
    assert.equal(why({ ...passed, stress_value: 99 }), 'lbWhyStress 30%');
    assert.equal(why({ ...passed, stress_value: 101 }), 'lbWhyRuns 30%');
    assert.equal(why({ ...passed, stress_missing: 'years' }), 'lbWhyThin 30%');
    assert.equal(why({ ...passed, stress_missing: 'kind' }), 'lbWhyRuns 30%');
    assert.equal(why({ verdict: 'BUY', value_base: 130, stress_value: 101 }), 'lbWhySigTest 30%');
    assert.equal(why({ verdict: 'AVOID', value_base: 100 }), 'lbWhyFair');
    assert.equal(why({ verdict: 'AVOID', value_base: 60 }), 'lbWhyOver 40%');
    assert.equal(why({ verdict: 'NO_CALL' }), null);
});

test('plainNoValueReason: the internal verdict and yearly return are cut from a reason', () => {
    assert.equal(plainNoValueReason('an offer is pending (on the value alone: BUY, expected return +27.6 points a year; in 78% of similar cases (BUY needs 65% or more))'), 'an offer is pending');
    assert.equal(plainNoValueReason('its debt is left out (1.2% of the debt)'), 'its debt is left out (1.2% of the debt)');
});

test('aiCounts: every row given, by label; a name nobody read is not valued, so the labels add up', () => {
    const at = (band: string, patch: Partial<DeskRow>) => row('X', band, { info: { price: 100 } as DeskRow['info'], ...patch });
    const rows = [
        at('research_now', { geminiC: gem({ verdict: 'BUY', value_base: 130 }) }),
        at('watchlist', { geminiC: gem({ verdict: 'NO_CALL', valued: false }), opus: opus({ verdict: 'WATCH', value: { median: 130, low: null, high: null } as Opus['value'] }) }),
        at('watchlist', { opus: opus({ verdict: 'AVOID', value: { median: 60, low: null, high: null } as Opus['value'] }) }),
        at('watchlist', { geminiC: gem({ verdict: 'NO_CALL', valued: false }) }),
        at('watchlist', {}),
        at('pass', { geminiC: gem({ verdict: 'BUY', value_base: 130 }) }),
    ];
    const none = { significantly_undervalued: 0, undervalued: 0, fairly_valued: 0, overvalued: 0, not_valued: 0 };
    assert.deepEqual(aiCounts(rows), { all: 6, labels: { ...none, significantly_undervalued: 2, undervalued: 1, overvalued: 1, not_valued: 2 }, valued: 4 });
    assert.deepEqual(aiCounts([]), { all: 0, labels: none, valued: 0 });
});

test('how far apart the two runs are is a share of their mean', () => {
    assert.equal(runsApart({ 1000: 90, 3000: 110 }), 0.2);
    assert.equal(runsApart({ 1000: 0, 3000: 10 }), 2);
    const nones: (Record<string, number | null> | null | undefined)[] = [undefined, null, {}, { 1000: 90 }, { 1000: 90, 3000: null }, { 1000: 0, 3000: 0 }];
    for (const none of nones) assert.equal(runsApart(none), null);
});
