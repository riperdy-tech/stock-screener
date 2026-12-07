// Run: node node_modules/sucrase/bin/sucrase-node lib/desk/reportFields.test.ts   (node:test; no other runner is installed)
// The completeness check reads every published report in public/data/gemini_c_reports; the rest uses invented data only.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { DecidedValuation, QwenReport } from '../data-service';
import { basedOn, newsCauses, REPORT_FIELDS, runFacts, scenarioRows, unlisted } from './reportFields';

test('every field of every published report is placed: shown on the page or left to the raw report', () => {
    const dir = path.join(process.cwd(), 'public', 'data', 'gemini_c_reports');
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
    assert.ok(files.length > 0, 'no published reports to check');
    const missing = new Set<string>();
    for (const f of files) unlisted(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'))).forEach((k) => missing.add(k));
    assert.deepEqual(Array.from(missing), []);
});

test('unlisted names a field at any level that the map does not', () => {
    const rep = { ticker: 'X', new_top: 1, tasks: { risks: [{ claim: 'c', support: 's', quotes: [], basis: null, facts: [], extra: 1 }] },
                  decided: { runs: { '1000': { inputs: {}, novel: 2, diagnostics: { tv_share: 0.5, odd: 3 } } }, fresh: 1 } };
    assert.deepEqual(unlisted(rep), ['claim.extra', 'decided.fresh', 'diagnostics.odd', 'report.new_top', 'run.novel']);
    assert.equal(REPORT_FIELDS.report.authority, 'raw');
});

const d = { runs: {
    '3000': { scenarios: { bear: { rev_growth: [0.1, 0.05], long_run_op_margin: 0.2, terminal_growth: 0.02 } }, values: { bear: 5, base: 10, bull: 0 },
              diagnostics: { tv_share: 0.6 }, prior_read_claims: { kept: 3, dropped_unsupported: 0 }, news: { cause: ['a', 'b'] } },
    '1000': { scenarios: { bull: { rev_growth: 0.3, long_run_op_margin: 0, terminal_growth: 0.04, roe: 0.12 } }, values: {}, news: { cause: ['a'] } },
} } as unknown as DecidedValuation;

test('scenario rows: one a case and run, in run order; zero is a value and other inputs are kept', () => {
    assert.deepEqual(scenarioRows(d), [
        { run: 0, scenario: 'bull', growth: '30.0%', margin: '0.0%', terminal: '4.0%', other: 'roe 12.0%' },
        { run: 1, scenario: 'bear', growth: '10.0%, 5.0%', margin: '20.0%', terminal: '2.0%', other: '' },
    ]);
});

test('run facts keep zero and say null for a missing figure; news causes are listed once', () => {
    assert.deepEqual(runFacts(d), [
        { run: 0, bear: null, base: null, bull: null, tvShare: null, kept: null, dropped: null },
        { run: 1, bear: 5, base: 10, bull: 0, tvShare: 0.6, kept: 3, dropped: 0 },
    ]);
    assert.deepEqual(newsCauses(d), ['a', 'b']);
});

test('based on: the form, period and filing day, or null without a form', () => {
    const q = { based_on: { form: '10-Q', period: '2026-09-30', accepted_utc: '2026-10-29T00:07:39Z' } } as unknown as QwenReport;
    assert.deepEqual(basedOn(q), { form: '10-Q', period: '2026-09-30', filed: '2026-10-29' });
    assert.equal(basedOn({ based_on: { form: null } } as unknown as QwenReport), null);
});
