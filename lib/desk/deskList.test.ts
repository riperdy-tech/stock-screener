// Run: node node_modules/sucrase/bin/sucrase-node lib/desk/deskList.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DeskRow } from './rankings';
import { parseSort, sortParam, sortRows, tableRows } from './deskList';

const row = (ticker: string, band: string, rank: number | null, price: number, value: number | null, extra: Record<string, unknown> = {}) => ({
    ticker, fct: { fct_band: band, fct_rank: rank }, info: { price, marketCap: price * 10, sector: 'X' },
    geminiC: value === null ? undefined : { verdict: 'WATCH', analysis: 'complete', date: '2026-12-01', valued: true, value_base: value }, ...extra,
}) as unknown as DeskRow;

const rows = [
    row('OFF', 'pass', 900, 10, 20), row('WL', 'watchlist', 1, 10, 9), row('RN2', 'research_now', 3, 10, null),
    row('RN1', 'research_now', 2, 10, 15), row('GONE', 'watchlist', 4, 10, 30, { vetoed: true }), row('NONE', 'pass', 5, 10, null),
];
const names = (r: DeskRow[]) => r.map((x) => x.ticker).join(' ');

test('tableRows: the list first, then other read stocks, then the removed; a stock nobody read off the list is not in it', () => {
    assert.equal(names(tableRows(rows)), 'RN1 RN2 WL OFF GONE');
});

test('sortRows: a missing figure is last in both directions; no sort keeps the order', () => {
    const t = tableRows(rows);
    assert.equal(names(sortRows(t, { key: 'upside', dir: 'desc' }, () => null)), 'GONE OFF RN1 WL RN2');
    assert.equal(names(sortRows(t, { key: 'upside', dir: 'asc' }, () => null)), 'WL RN1 OFF GONE RN2');
    assert.equal(names(sortRows(t, { key: 'company', dir: 'asc' }, () => null)), 'GONE OFF RN1 RN2 WL');
    assert.equal(names(sortRows(t, null, () => null)), names(t));
});

test('the sort in the URL reads back; anything else is no sort', () => {
    for (const s of ['-upside', 'company']) assert.equal(sortParam(parseSort(s)), s);
    assert.equal(parseSort('nonsense'), null);
    assert.equal(parseSort(null), null);
});
