'use client';

// The Desk's table: one flat list with sortable columns, 50 rows until "Show all". Which rows it holds and how a
// column sorts them is lib/desk/deskList.ts. Below 640px each row is a card.

import React, { useState } from 'react';
import clsx from 'clsx';
import { useLanguage } from '@/components/LanguageContext';
import { firstDir, type DeskSort, type SortKey } from '@/lib/desk/deskList';
import type { DeskRow } from '@/lib/desk/rankings';
import { fill } from '@/lib/desk/text';
import { Skel } from '../primitives';
import { RowCard, TableRow, type TargetSources } from './ListRow';

const FIRST = 50;

const COLUMNS = [
    { key: 'company', label: 'uiColCompany', cls: 'pl-4 pr-3 text-left' },
    { key: 'price', label: 'uiColPrice', cls: 'w-[74px] px-2.5 text-right' },
    { key: 'value', label: 'uiColValue', cls: 'w-[92px] px-2.5 text-right' },
    { key: 'upside', label: 'uiColUp', cls: 'w-[82px] px-2.5 text-right' },
    { key: null, label: 'uiColLabel', cls: 'w-[132px] xl:w-[192px] px-2.5 text-left' },
    { key: 'target', label: 'uiColTarget', cls: 'hidden w-[88px] px-2.5 text-right md:table-cell' },
    { key: 'targetUpside', label: 'uiColUp', cls: 'hidden w-[82px] px-2.5 text-right md:table-cell' },
    { key: 'mcap', label: 'uiColCap', cls: 'hidden w-[108px] px-2.5 text-right lg:table-cell' },
    { key: 'sector', label: 'flSector', cls: 'hidden w-[146px] px-2.5 text-left lg:table-cell' },
    { key: null, label: 'uiColScreen', cls: 'hidden w-[130px] px-2.5 pr-4 text-left xl:table-cell' },
] as const;

export function DeskTable({ rows, sort, onSort, loaded, sources }: {
    rows: DeskRow[];
    sort: DeskSort | null;
    onSort: (s: DeskSort | null) => void;
    /** False while the data is still loading: placeholder rows, not the empty-state line. */
    loaded: boolean;
    /** Where each row's analysts' target comes from: the targets file, else the Claude overlay. */
    sources: TargetSources;
}) {
    const { t } = useLanguage();
    const [all, setAll] = useState(false);
    const shown = all ? rows : rows.slice(0, FIRST);

    // First press sorts, second turns it round, third goes back to the list's own order.
    const press = (key: SortKey) => {
        const first = firstDir(key);
        onSort(sort?.key !== key ? { key, dir: first } : sort.dir === first ? { key, dir: first === 'asc' ? 'desc' : 'asc' } : null);
    };

    if (!loaded) return <div className="mt-3 space-y-4 rounded-card border border-rule-14 p-4" aria-busy="true">{[0, 1, 2, 3, 4, 5].map((i) => <Skel key={i} className="h-6 w-full" />)}</div>;
    if (rows.length === 0) return <p className="mt-3 rounded-card border border-rule-14 px-4 py-6 text-[14px] text-ink-2">{t('dsRnEmptyFiltered')}</p>;

    return (
        <div className="mt-3 overflow-hidden rounded-card border border-rule-14">
            <table className="hidden w-full table-fixed border-collapse text-[14px] sm:table">
                <thead className="bg-page">
                    <tr className="border-b border-rule-14">
                        {COLUMNS.map((c, i) => {
                            const on = c.key != null && sort?.key === c.key;
                            return (
                                <th key={i} scope="col" aria-sort={on ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined} className={clsx('py-2.5 align-bottom text-[13px] font-semibold leading-tight text-ink-2', c.cls)}>
                                    {c.key == null ? t(c.label) : (
                                        <button type="button" onClick={() => press(c.key)} className={clsx('font-semibold hover:text-ink', c.cls.includes('text-right') && 'text-right', on && 'text-ink')}>
                                            {t(c.label)}<span aria-hidden className={on ? 'text-accent' : 'text-off'}> {on ? (sort!.dir === 'asc' ? '▲' : '▼') : '↕'}</span>
                                        </button>
                                    )}
                                </th>
                            );
                        })}
                    </tr>
                </thead>
                <tbody>{shown.map((r) => <TableRow key={r.ticker} r={r} sources={sources} />)}</tbody>
            </table>
            <div className="sm:hidden">{shown.map((r) => <RowCard key={r.ticker} r={r} sources={sources} />)}</div>
            {shown.length < rows.length && (
                <button type="button" onClick={() => setAll(true)} className="w-full py-3 text-center text-[14px] font-semibold text-accent hover:bg-hover">
                    {fill(t('uiShowAll'), { n: rows.length })}
                </button>
            )}
        </div>
    );
}
