// Run: node node_modules/sucrase/bin/sucrase-node lib/desk/sections.test.ts   (node:test; no other runner is installed)

import test from 'node:test';
import assert from 'node:assert/strict';
import { deskSections } from './sections';
import type { DeskRow } from './rankings';

const row = (ticker: string, band: string, rank: number | null, analysed: boolean, vetoed = false) =>
    ({ ticker, vetoed, fct: { fct_band: band, fct_rank: rank }, geminiC: analysed ? { analysis: 'complete' } : undefined }) as unknown as DeskRow;

test('an AI-analysed name off the list gets the Analysed section, ranked by screen', () => {
    const s = deskSections([
        row('MSFT', 'pass', 1359, true),
        row('TTWO', 'pass', 200, true),
        row('ZZZ', 'vetoed', null, true, true),
        row('AAA', 'research_now', 1, true),
        row('BBB', 'watchlist', 70, false),
        row('CCC', 'pass', 500, false),
    ]);
    assert.deepEqual(s.analysed.map((r) => r.ticker), ['TTWO', 'MSFT', 'ZZZ']);
    assert.deepEqual(s.researchNow.map((r) => r.ticker), ['AAA']);
    assert.deepEqual(s.awaiting.map((r) => r.ticker), ['BBB']);
    assert.equal(s.disqualified.length, 0);
});

test('a vetoed ranked name stays Disqualified even when analysed', () => {
    const s = deskSections([row('VVV', 'vetoed', 40, true, true)]);
    assert.deepEqual(s.disqualified.map((r) => r.ticker), ['VVV']);
    assert.equal(s.analysed.length, 0);
});
