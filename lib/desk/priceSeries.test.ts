// Run: node node_modules/sucrase/bin/sucrase-node lib/desk/priceSeries.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chartView, dayChange, niceTicks, seriesFor } from './priceSeries';

const payload = { tickers: { AAA: { '2026-12-23': [10, 1], '2026-12-24': [11, 1], '2025-01-02': [5, 1] }, ONE: { '2026-12-24': [3, 1] } } } as unknown as Parameters<typeof seriesFor>[0];

test('seriesFor keeps the asked days, oldest first; a ticker with one close or none has no series', () => {
    assert.deepEqual(seriesFor(payload, 'AAA', 30), { dates: ['2026-12-23', '2026-12-24'], closes: [10, 11] });
    assert.equal(seriesFor(payload, 'AAA', 900)?.closes[0], 5);
    assert.equal(seriesFor(payload, 'ONE'), null);
    assert.equal(seriesFor(payload, 'NONE'), null);
});

test('dayChange: the newest close against the one before', () => {
    const c = dayChange(seriesFor(payload, 'AAA', 30))!;
    assert.equal(c.date, '2026-12-24');
    assert.ok(Math.abs(c.pct - 0.1) < 1e-12);
    assert.equal(dayChange(null), null);
});

test('niceTicks: round numbers inside the range', () => {
    assert.deepEqual(niceTicks(9.7, 21, 4), [10, 15, 20]);
    assert.deepEqual(niceTicks(0.11, 0.42, 4), [0.2, 0.3, 0.4]);
});

test('chartView: our value near the closes is drawn with its band cut to the plot; far away it is left out', () => {
    const s = { dates: ['a', 'b', 'c'], closes: [10, 12, 11] };
    const near = chartView(s, { base: 14, low: 9, high: 40 });
    assert.ok(near.value !== null && near.value > 0 && near.value < near.pts[1].y);   // above the highest close
    assert.equal(near.band?.top, 0);
    const far = chartView(s, { base: 40, low: 30, high: 50 });
    assert.equal(far.value, null);
    assert.equal(far.band, null);
    assert.ok(chartView(s, null).pts.every((q) => q.y >= 0 && q.y <= 1));
});
