// Run: node node_modules/sucrase/bin/sucrase-node lib/desk/doors.test.ts   (node:test; no other runner is installed)

import test from 'node:test';
import assert from 'node:assert/strict';
import { countDoors, DOOR_COLOR, DOOR_LABEL_KEY, DOORS, doorOf, notReadAgain } from './doors';
import { listRows } from './funnel';
import { whyListed } from './tone';
import type { DeskRow } from './rankings';

const STEADY = 'DOOR_4_STEADY_VALUE';

test('only a Trend leader name that is not a BUY is no longer read again', () => {
    assert.equal(notReadAgain(['DOOR_3_TREND_LEADER', 'HYSTERESIS_RETAINED'], 'AVOID'), true);
    assert.equal(notReadAgain(['DOOR_3_TREND_LEADER'], undefined), true);
    assert.equal(notReadAgain(['DOOR_3_TREND_LEADER'], 'BUY'), false);
    assert.equal(notReadAgain(['DOOR_3_TREND_LEADER', 'DOOR_2_VALUE_GAP'], 'AVOID'), false);
    assert.equal(notReadAgain(null, 'AVOID'), false);
});

test('a name with several doors keeps the precedence, with steady value last', () => {
    assert.equal(doorOf([STEADY]), 'steady');
    assert.equal(doorOf([STEADY, 'HYSTERESIS_RETAINED']), 'steady');
    assert.equal(doorOf([STEADY, 'DOOR_3_TREND_LEADER']), 'trend');
    assert.equal(doorOf([STEADY, 'DOOR_2_VALUE_GAP']), 'value_gap');
    assert.equal(doorOf([STEADY, 'DOOR_1_COMPOUNDER']), 'compounder');
    assert.equal(doorOf([STEADY, 'DOUBLE_DOOR_CHAMPION']), 'double');
});

test('steady value is a door of its own: counted, coloured, listed and explained', () => {
    const row = (ticker: string, rank: number, ...doors: string[]) =>
        ({ ticker, fct: { fct_band: 'watchlist', fct_rank: rank, fct_nominated_doors: doors } }) as unknown as DeskRow;
    const rows = [row('AAA', 900, STEADY), row('BBB', 3, 'DOOR_1_COMPOUNDER')];
    assert.equal(countDoors(rows).steady, 1);
    assert.deepEqual(listRows(rows, 'steady').map((r) => r.ticker), ['AAA']);
    assert.equal(DOORS[DOORS.length - 1], 'steady');
    assert.equal(DOOR_LABEL_KEY.steady, 'doorSteady');
    assert.equal(new Set(Object.values(DOOR_COLOR)).size, DOORS.length);
    assert.equal(whyListed([STEADY])?.label, 'Steady value');
});
