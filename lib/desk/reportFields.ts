// Every field of a published AI report (public/data/gemini_c_reports/<T>.json, written by rs2-local tools/site/gemini_ondemand.py) and
// whether the stock page shows it in its own words ('shown') or only in the whole raw report ('raw'). Operator 2026-12-07: "make sure it
// doesn't leave anything out" and "have a section where if i press, i can see the whole raw report". The raw view shows every field;
// reportFields.test.ts fails when a published report carries a field this map does not name, so a new field is placed on purpose.
// Pure helpers for the lines the panel adds are here too, so they can be tested. `null` is "no figure" and `0` is a value.

import type { DecidedValuation, QwenReport } from '../data-service';
import { pct1, pctList, runSeeds } from './decidedText';

type Where = 'shown' | 'raw';

export const REPORT_FIELDS: Record<string, Record<string, Where>> = {
    report: {
        ticker: 'shown', date: 'shown', source: 'shown', model: 'shown', analysis: 'shown', verdict: 'shown',
        verdict_reason: 'raw', alpha_pts: 'raw',   // the page says the label and why in its own words (lib/desk/labelText.ts, operator 2026-12-28)
        ke: 'shown', based_on: 'shown', pending_offer: 'shown', release_truncated: 'shown', interest_from_filing: 'shown',
        valued: 'shown', no_value_reason: 'shown', value_bear: 'shown', value_base: 'shown', value_bull: 'shown', price_at_publish: 'shown',
        upside: 'shown', far_from_price: 'shown', seeds_agree: 'raw', share_unit_note: 'shown', flags: 'shown', claims: 'shown',
        claims_supported: 'shown', tasks: 'shown', valuation: 'shown', decided: 'shown', news: 'shown', news_read: 'shown',
        under_review: 'shown', loss_record: 'shown', tax_range: 'shown', verdict_differs_at_alt_tax_rate: 'shown',
        // bookkeeping and the arithmetic's raw amounts: in the raw report
        authority: 'raw', screener_commit: 'raw', in_code_book: 'raw', qwen_book: 'raw', family: 'raw', equity_value: 'raw',
        filed_shares: 'raw', market_cap_at_publish: 'raw', seed_base: 'shown', value_per_filed_share: 'raw',
        chance_above_price: 'raw', share_worth_nothing: 'raw', price_at_buy_chance: 'raw', share_jump: 'raw', stress_value: 'shown', stress_missing: 'shown', wider_search: 'raw',
        verdict_depends_on_rate: 'shown', rate_band_verdicts: 'raw', reading: 'raw', retry: 'raw',
    },
    claim: { claim: 'shown', support: 'shown', quotes: 'shown', basis: 'shown', facts: 'shown' },
    decided: {
        runs: 'shown', run_gap: 'shown', situation_unclear: 'shown', flags: 'shown', value_at_old_defaults: 'shown',
        version: 'raw', method: 'raw', route: 'raw', old_defaults_inputs: 'raw', value_at_old_defaults_quoted: 'raw',
        rate: 'raw', rate_band: 'raw', distributions: 'raw',
    },
    run: {
        situation: 'shown', inputs: 'shown', ranges: 'shown', reasons: 'shown', risks: 'shown', confidence: 'shown', flags: 'shown',
        adjustments: 'shown', real_estate: 'shown', values: 'shown', scenarios: 'shown', diagnostics: 'shown', prior_read_claims: 'shown',
        news: 'shown', value_at_old_defaults: 'shown',
        route: 'raw', old_defaults_inputs: 'raw', rate: 'raw', rate_band: 'raw', debt: 'raw', stress: 'raw', tax_path: 'raw', new_shares: 'raw',
    },
    diagnostics: { tv_share: 'shown', equity_value: 'raw', seam_ratio: 'raw', da_rule: 'raw', depreciation_kept_rate: 'raw', wedge_rate_5: 'raw', implied_pb: 'raw' },
    news_read: { in_value: 'shown', rows: 'shown', rows_left_out: 'shown', evidence_file: 'raw', text_from: 'raw', warnings: 'raw' },
    valuation: { unknowns: 'shown', annotations: 'raw', departures: 'raw', evidence: 'raw' },
};

const keys = (o: unknown): string[] => (o && typeof o === 'object' && !Array.isArray(o) ? Object.keys(o) : []);

/** "level.key" of every field of the report that REPORT_FIELDS does not name. */
export function unlisted(report: Record<string, unknown>): string[] {
    const out = new Set<string>();
    const check = (level: string, o: unknown) => keys(o).forEach((k) => { if (!(k in REPORT_FIELDS[level])) out.add(`${level}.${k}`); });
    check('report', report);
    Object.values((report.tasks ?? {}) as Record<string, unknown[]>).forEach((list) => (list ?? []).forEach((c) => check('claim', c)));
    const d = report.decided as Record<string, unknown> | null | undefined;
    check('decided', d);
    Object.values(((d?.runs ?? {}) as Record<string, Record<string, unknown>>)).forEach((r) => { check('run', r); check('diagnostics', r?.diagnostics); });
    check('news_read', report.news_read);
    check('valuation', report.valuation);
    return Array.from(out).sort();
}

/** The filing the report rests on: its form, period and filing day, or null. */
export function basedOn(q: QwenReport & { based_on?: { form?: string | null; period?: string | null; accepted_utc?: string | null } | null }) {
    const b = q.based_on;
    return b?.form ? { form: b.form, period: b.period ?? '—', filed: (b.accepted_utc ?? '').slice(0, 10) || '—' } : null;
}

type RunExtra = {
    scenarios?: Record<string, { rev_growth?: unknown; long_run_op_margin?: unknown; terminal_growth?: unknown; [k: string]: unknown }>;
    values?: { bear?: number; base?: number; bull?: number };
    diagnostics?: { tv_share?: number | null };
    prior_read_claims?: { kept?: number; dropped_unsupported?: number } | null;
    news?: { cause?: string[] } | null;
};
const runsOf = (d: DecidedValuation) => runSeeds(d).map((s) => d.runs[s] as unknown as RunExtra);

/** The bear and bull cases' own inputs, a row a case and run: growth path, long-run margin, terminal growth, then any other input. */
export function scenarioRows(d: DecidedValuation): { run: number; scenario: string; growth: string; margin: string; terminal: string; other: string }[] {
    const out: { run: number; scenario: string; growth: string; margin: string; terminal: string; other: string }[] = [];
    runsOf(d).forEach((r, i) => Object.entries(r?.scenarios ?? {}).forEach(([name, s]) => {
        const rest = Object.entries(s ?? {}).filter(([k]) => !['rev_growth', 'long_run_op_margin', 'terminal_growth'].includes(k));
        out.push({ run: i, scenario: name, growth: Array.isArray(s?.rev_growth) ? pctList(s.rev_growth) : pct1(s?.rev_growth),
                   margin: pct1(s?.long_run_op_margin), terminal: pct1(s?.terminal_growth),
                   other: rest.map(([k, v]) => `${k.replace(/_/g, ' ')} ${Array.isArray(v) ? pctList(v) : typeof v === 'number' ? pct1(v) : String(v)}`).join(', ') });
    }));
    return out;
}

/** Each run's own bear, base and bull values, its share of value after the explicit years, and the earlier read's claims it kept. */
export function runFacts(d: DecidedValuation) {
    return runsOf(d).map((r, i) => ({
        run: i, bear: r?.values?.bear ?? null, base: r?.values?.base ?? null, bull: r?.values?.bull ?? null,
        tvShare: r?.diagnostics?.tv_share ?? null,
        kept: r?.prior_read_claims?.kept ?? null, dropped: r?.prior_read_claims?.dropped_unsupported ?? null,
    }));
}

/** The press reports the valuation runs were shown (a news re-read), each once. */
export function newsCauses(d: DecidedValuation): string[] {
    return Array.from(new Set(runsOf(d).flatMap((r) => r?.news?.cause ?? [])));
}
