// Run: node node_modules/sucrase/bin/sucrase-node lib/desk/filters.test.ts   (node:test; no other runner is installed)

import test from 'node:test';
import assert from 'node:assert/strict';
import { aiVerdict } from './aiVerdict';
import { applyDeskFilters, filtersActive, NO_FILTERS, parseDeskUrl, writeDeskUrl, type DeskFilters } from './filters';
import type { DeskRow } from './rankings';
import { VALUE_LABELS } from './yardstick';

const row = (ticker: string, opus?: string, gem?: string) => ({
    ticker,
    info: undefined,
    fct: { fct_nominated_doors: [] },
    depth: undefined,
    ...(opus ? { opus: { verdict: opus } } : {}),
    ...(gem ? { geminiC: { verdict: gem, analysis: gem === 'NOT_RUN' ? 'not run' : 'complete' } } : {}),
}) as unknown as DeskRow;

const rows = [
    row('AAA', 'BUY'),               // Claude only
    row('BBB', 'BUY', 'AVOID'),      // both: Gemini wins
    row('CCC', undefined, 'WATCH'),  // Gemini only
    row('DDD', 'NO_CALL'),
    row('EEE'),                      // neither
];
const f = (patch: Partial<DeskFilters>): DeskFilters => ({ ...NO_FILTERS, ...patch });

test('aiVerdict: Gemini over Claude, Claude alone, neither', () => {
    assert.deepEqual(aiVerdict(rows[1]), { verdict: 'AVOID', source: 'gemini' });
    assert.deepEqual(aiVerdict(rows[0]), { verdict: 'BUY', source: 'claude' });
    assert.deepEqual(aiVerdict(rows[2]), { verdict: 'WATCH', source: 'gemini' });
    assert.equal(aiVerdict(rows[4]), null);
    assert.equal(aiVerdict({ geminiC: { verdict: 'WATCH', analysis: 'complete', model: 'claude-opus-5-5' } } as unknown as DeskRow)?.source, 'opus');
    assert.equal(aiVerdict({ geminiC: { verdict: 'WATCH', analysis: 'complete', model: 'claude-sonnet-5-5' } } as unknown as DeskRow)?.source, 'sonnet');
    assert.deepEqual(aiVerdict(row('FFF', 'BUY', 'NOT_RUN')), { verdict: 'BUY', source: 'claude' });   // a refused Gemini run hides nothing
    assert.deepEqual(aiVerdict(row('GGG', 'WATCH', 'NO_CALL')), { verdict: 'WATCH', source: 'claude' });   // a no call from the read hides nothing
    assert.deepEqual(aiVerdict(row('HHH', 'NO_CALL', 'NO_CALL')), { verdict: 'NO_CALL', source: 'gemini' });   // both no call: the read's
    assert.deepEqual(aiVerdict(row('III', 'NO_CALL', 'AVOID')), { verdict: 'AVOID', source: 'gemini' });
});

// Every row is priced at 100, so the value is the label: 130 is 30% above the price, 100 is fair, 60 is 40% below.
const valued = (ticker: string, verdict: string, value: number) => ({
    ticker, info: { price: 100 }, fct: { fct_nominated_doors: [] }, depth: undefined,
    geminiC: { verdict, analysis: 'complete', valued: true, value_base: value, date: '2026-12-28T00:00:00Z' },
}) as unknown as DeskRow;
const labelled = [valued('SIG', 'BUY', 130), valued('UND', 'WATCH', 130), valued('FAI', 'AVOID', 100), valued('OVE', 'AVOID', 60), row('NOV', undefined, 'NO_CALL'), row('EEE')];
const shown = (fl: DeskFilters) => applyDeskFilters(labelled, fl).map((r) => r.ticker);

test('label filter: empty means all, one label, several labels together', () => {
    assert.equal(filtersActive(NO_FILTERS), false);
    assert.equal(filtersActive(f({ ai: ['undervalued'] })), true);
    assert.deepEqual(shown(f({ ai: [] })), ['SIG', 'UND', 'FAI', 'OVE', 'NOV', 'EEE']);
    assert.deepEqual(shown(f({ ai: ['significantly_undervalued'] })), ['SIG']);
    assert.deepEqual(shown(f({ ai: ['significantly_undervalued', 'undervalued'] })), ['SIG', 'UND']);
    assert.deepEqual(shown(f({ ai: ['overvalued', 'not_valued'] })), ['OVE', 'NOV', 'EEE']);
});

test('label filter: a name nobody read is "Not valued", so the labels together show every name', () => {
    assert.deepEqual(shown(f({ ai: VALUE_LABELS })), shown(NO_FILTERS));
});

test('URL: ai round trip, empty omitted, canonical order', () => {
    const p = new URLSearchParams('tab=rankings');
    writeDeskUrl(p, { step: 3, how: false, sort: null, filters: f({ ai: ['significantly_undervalued', 'fairly_valued'] }) });
    assert.equal(p.get('ai'), 'significantly_undervalued,fairly_valued');
    assert.equal(p.get('tab'), 'rankings');
    assert.deepEqual(parseDeskUrl(p).filters.ai, ['significantly_undervalued', 'fairly_valued']);
    writeDeskUrl(p, { step: 3, how: false, sort: null, filters: NO_FILTERS });
    assert.equal(p.has('ai'), false);
    assert.deepEqual(parseDeskUrl(new URLSearchParams('ai=overvalued,undervalued')).filters.ai, ['undervalued', 'overvalued']);
});

test('URL: the sort round trip, omitted when none', () => {
    const p = new URLSearchParams();
    writeDeskUrl(p, { step: 3, how: false, sort: { key: 'upside', dir: 'desc' }, filters: NO_FILTERS });
    assert.equal(p.get('sort'), '-upside');
    assert.deepEqual(parseDeskUrl(p).sort, { key: 'upside', dir: 'desc' });
    writeDeskUrl(p, { step: 3, how: false, sort: null, filters: NO_FILTERS });
    assert.equal(p.has('sort'), false);
});

test('URL: links saved with BUY, WATCH, AVOID and opus= still open; ai wins when both, junk ignored, the old words go on write', () => {
    assert.deepEqual(parseDeskUrl(new URLSearchParams('ai=WATCH,BUY')).filters.ai, ['significantly_undervalued', 'undervalued']);
    assert.deepEqual(parseDeskUrl(new URLSearchParams('opus=BUY')).filters.ai, ['significantly_undervalued']);
    assert.deepEqual(parseDeskUrl(new URLSearchParams('opus=BUY&ai=AVOID')).filters.ai, ['overvalued']);
    assert.deepEqual(parseDeskUrl(new URLSearchParams('ai=NOPE,NO_CALL')).filters.ai, ['not_valued']);
    assert.deepEqual(parseDeskUrl(new URLSearchParams('opus=bogus')).filters.ai, []);
    const p = new URLSearchParams('opus=BUY');
    writeDeskUrl(p, parseDeskUrl(p));
    assert.equal(p.get('ai'), 'significantly_undervalued');
    assert.equal(p.has('opus'), false);
});
