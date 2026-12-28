'use client';

// The Desk (redesigned 2026-12-29 after the layout of the large stock sites): a title line, the labels as tabs with
// their counts, one row of filters, one sortable table. How the list is made (the funnel) is behind a link. State that
// should survive reload and back/forward lives in the URL (?ai=…&door=…&sector=…&q=…&sort=…&how=1&step=3) next to the
// shell's own ?tab= param, which is left alone.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import { useLanguage } from '@/components/LanguageContext';
import type { FactorScoresPayload } from '@/lib/data-service';
import type { StockInfo } from '@/lib/desk/useDeskData';
import { sectorsOf, type DeskRow } from '@/lib/desk/rankings';
import { sortRows, tableRows, type DeskSort } from '@/lib/desk/deskList';
import { onList } from '@/lib/desk/sections';
import { funnelCounts } from '@/lib/desk/funnel';
import { DOOR_LABEL_KEY } from '@/lib/desk/doors';
import {
    applyDeskFilters, DOOR_FILTERS, filtersActive, NO_FILTERS, parseDeskUrl, writeDeskUrl,
    type DeskFilters, type DeskUrlState, type FunnelStep,
} from '@/lib/desk/filters';
import { fill } from '@/lib/desk/text';
import { LABEL_COLOR, LABEL_KEY } from '@/lib/desk/labelText';
import { aiCounts, VALUE_LABELS, type ValueLabel } from '@/lib/desk/yardstick';
import { DeskTable } from './DeskTable';
import { targetOf, type TargetSources } from './ListRow';
import { FunnelLine, FunnelPanel } from './Funnel';

const HINT = {
    significantly_undervalued: 'uiHintSig', undervalued: 'uiHintUnder', fairly_valued: 'uiHintFair', overvalued: 'uiHintOver', not_valued: 'uiHintNone',
} as const satisfies Record<ValueLabel, string>;

const CONTROL = 'h-9 rounded-ctl border bg-surface px-2.5 text-[14px] text-ink hover:bg-hover';

function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
    return (
        <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={clsx(CONTROL, 'min-w-0 cursor-pointer sm:max-w-[190px]', value === 'all' ? 'border-rule-24' : 'border-accent')}>
            {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
    );
}

/** One label as a tab: its count, its name, and in a few words what it means. */
function LabelTab({ on, n, name, hint, color, onClick }: { on: boolean; n: number | null; name: string; hint: string; color?: string; onClick: () => void }) {
    return (
        <button
            type="button" aria-pressed={on} onClick={onClick}
            className={clsx('flex min-w-[136px] flex-1 flex-col items-start rounded-card border px-3.5 py-3 text-left', on ? 'border-accent bg-page' : 'border-rule-14 hover:bg-hover')}
        >
            <span className="flex items-center gap-2 text-[22px] font-bold leading-none tabular-nums text-ink">
                {n ?? '—'}{color && <span aria-hidden className="h-2 w-2 shrink-0 rounded-pill" style={{ background: color }} />}
            </span>
            <span className="mt-1.5 text-[13px] font-semibold leading-tight text-ink">{name}</span>
            <span className="mt-0.5 text-[12px] leading-tight text-ink-3">{hint}</span>
        </button>
    );
}

export function RankingsView({ rows, factor, stockInfo, sources }: {
    /** Every stock the screen scored or the AI read, each with its AI analysis and quick valuation. */
    rows: DeskRow[];
    factor: FactorScoresPayload | null;
    stockInfo: Record<string, StockInfo>;
    sources: TargetSources;
}) {
    const { t } = useLanguage();
    const params = useSearchParams();
    const urlState = useMemo(() => parseDeskUrl(params), [params]);
    const { how, sort } = urlState;
    // Steps 4 and 5 were the old AI counters, which left the front page: a saved ?step=4 or 5 shows the list step.
    const step: FunnelStep = urlState.step > 3 ? 3 : urlState.step;

    // The search box types fast: it keeps its own text and writes the URL with replaceState.
    const [q, setQ] = useState(urlState.filters.q);
    useEffect(() => { setQ(urlState.filters.q); }, [urlState.filters.q]);
    // The verdict filter belonged to the old analyst's verdicts; a stale ?verdict= in a saved link is ignored.
    const filters: DeskFilters = { ...urlState.filters, q, verdict: 'all' };

    const write = useCallback((next: DeskUrlState, mode: 'push' | 'replace') => {
        const p = new URLSearchParams(window.location.search);
        writeDeskUrl(p, next);
        const qs = p.toString();
        const url = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
        if (mode === 'push') window.history.pushState(null, '', url); else window.history.replaceState(null, '', url);
    }, []);

    const setFilter = (patch: Partial<DeskFilters>) => write({ ...urlState, filters: { ...urlState.filters, ...patch } }, 'push');
    const clearFilters = () => { setQ(''); write({ ...urlState, filters: NO_FILTERS }, 'push'); };

    const sectors = useMemo(() => sectorsOf(rows), [rows]);
    const counts = useMemo(() => funnelCounts(rows, factor), [rows, factor]);
    const table = useMemo(() => tableRows(rows), [rows]);

    // The tabs count what they would show: every other filter applied, the label not.
    const others = useMemo(() => applyDeskFilters(table, { ...filters, ai: [] }),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `filters` is rebuilt every render; its parts are listed
        [table, filters.door, filters.sector, filters.q]);
    const ai = useMemo(() => aiCounts(others), [others]);
    const shown = useMemo(() => {
        return sortRows(applyDeskFilters(others, { ...NO_FILTERS, ai: filters.ai }), sort, (r) => targetOf(r, sources));
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `filters` and `sort` are rebuilt every render; their parts are listed
    }, [others, filters.ai.join(','), sort?.key, sort?.dir, sources]);

    const loaded = factor != null;
    const listed = useMemo(() => table.filter((r) => onList(r) && !r.vetoed), [table]);
    const listValued = useMemo(() => aiCounts(listed).valued, [listed]);
    const pick = (k: ValueLabel) => setFilter({ ai: filters.ai.length === 1 && filters.ai[0] === k ? [] : [k] });

    return (
        <div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                <h1 className="text-[26px] font-bold tracking-head text-ink">{t('navDesk')}</h1>
                <button type="button" aria-expanded={how} onClick={() => write({ ...urlState, how: !how }, 'push')} className="text-[14px] text-accent hover:text-ink">
                    {t('uiHowList')} <span aria-hidden>{how ? '▴' : '▾'}</span>
                </button>
            </div>
            {loaded && <p className="mt-0.5 text-[14px] text-ink-2">{fill(t('uiSub'), { a: listed.length, b: table.length - listed.length })}</p>}

            {how && (
                <div className="mt-3 rounded-card border border-rule-14 p-4">
                    <FunnelLine counts={counts} withVerdict={loaded ? listValued : null} step={step} onStep={(s) => write({ ...urlState, step: s }, 'push')} />
                    <FunnelPanel rows={rows} factor={factor} stockInfo={stockInfo} counts={counts} step={step} />
                </div>
            )}

            <div className="mt-4 no-scrollbar flex gap-2 overflow-x-auto" role="group" aria-label={t('flAi')}>
                <LabelTab on={filters.ai.length === 0} n={loaded ? ai.all : null} name={t('uiAll')} hint={t('uiHintAll')} onClick={() => setFilter({ ai: [] })} />
                {VALUE_LABELS.map((k) => (
                    <LabelTab key={k} on={filters.ai.includes(k)} n={loaded ? ai.labels[k] : null} name={t(LABEL_KEY[k])} hint={t(HINT[k])} color={LABEL_COLOR[k]} onClick={() => pick(k)} />
                ))}
            </div>

            <div className="mt-4 grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
                <FilterSelect
                    label={t('flSector')} value={filters.sector}
                    options={[['all', t('uiAllSectors')], ...sectors.map((s) => [s, s] as [string, string])]}
                    onChange={(v) => setFilter({ sector: v })}
                />
                <FilterSelect
                    label={t('uiColScreen')} value={filters.door}
                    options={[['all', t('uiAllDoors')], ...DOOR_FILTERS.map((d) => [d, t(DOOR_LABEL_KEY[d])] as [string, string])]}
                    onChange={(v) => setFilter({ door: v as DeskFilters['door'] })}
                />
                <input
                    value={q}
                    onChange={(e) => { setQ(e.target.value); write({ ...urlState, filters: { ...urlState.filters, q: e.target.value } }, 'replace'); }}
                    placeholder={t('uiFind')} aria-label={t('uiFind')}
                    className={clsx(CONTROL, 'col-span-2 placeholder:text-off sm:w-[170px]', q.trim() ? 'border-accent' : 'border-rule-24')}
                />
                <p role="status" className="col-span-2 text-[14px] text-ink-2 sm:ml-auto">
                    {loaded && filtersActive(filters) && <>
                        {fill(t('flShowing'), { k: shown.length, n: table.length })}{' '}
                        <button type="button" onClick={clearFilters} className="ml-1 text-accent hover:text-ink">{t('uiClear')}</button>
                    </>}
                </p>
            </div>

            <DeskTable
                rows={shown} sort={sort} onSort={(s: DeskSort | null) => write({ ...urlState, sort: s }, 'push')} loaded={loaded}
                sources={sources}
            />
        </div>
    );
}
