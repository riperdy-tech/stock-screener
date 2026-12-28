// Run: node node_modules/sucrase/bin/sucrase-node lib/desk/stockTabs.test.ts

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseStockTab } from './stockTabs';

const at = (q: string) => parseStockTab(new URLSearchParams(q));

test('parseStockTab: the named tab; an old ?src= link opens the valuation; anything else the overview', () => {
    assert.equal(at('view=news'), 'news');
    assert.equal(at('view=overview&src=claude'), 'overview');
    assert.equal(at('src=claude&from=%2F'), 'valuation');
    assert.equal(at('view=nonsense'), 'overview');
    assert.equal(at(''), 'overview');
});
