// Run: node node_modules/sucrase/bin/sucrase-node lib/desk/releases.test.ts   (node:test; no other runner is installed)

import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseIdx } from './releases';

const D = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];

test('a release is drawn on the first trading day on or after its date', () => {
    assert.equal(releaseIdx(D, '2026-12-16', 0, 4), 2);
    assert.equal(releaseIdx(D, '2026-12-13', 0, 4), 0);
});

test('a release after the last day on record sits at the last day only while the window ends there', () => {
    assert.equal(releaseIdx(D, '2026-12-21', 0, 4), 4);
    assert.equal(releaseIdx(D, '2026-12-21', 0, 3), null);
});

test('a release outside the window, or an empty window, is not drawn', () => {
    assert.equal(releaseIdx(D, '2026-12-15', 2, 4), null);
    assert.equal(releaseIdx(D, '2026-12-15', 2, 2), null);
    assert.equal(releaseIdx([], '2026-12-15', 0, 0), null);
});
