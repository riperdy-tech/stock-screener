// The Desk's one table: which rows it holds, in what order, and how a column sorts them. Pure functions, no React.

import type { DeskRow } from './rankings';
import { livePrice } from './rowText';
import { deskSections } from './sections';
import { ourValue, upside, type AnalystTarget } from './yardstick';

/** Today's list first (research now, then the watchlist), then the other stocks the AI has read, then the ones the screen's safety checks removed. */
export function tableRows(rows: DeskRow[]): DeskRow[] {
    const s = deskSections(rows);
    return [...s.researchNow, ...s.awaiting, ...s.analysed, ...s.disqualified];
}

export const SORT_KEYS = ['company', 'price', 'value', 'upside', 'target', 'targetUpside', 'mcap', 'sector'] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export interface DeskSort { key: SortKey; dir: 'asc' | 'desc' }

/** A column's first direction: names from A, numbers from the largest. */
export const firstDir = (k: SortKey): DeskSort['dir'] => (k === 'company' || k === 'sector' ? 'asc' : 'desc');

/** `upside` or `-upside` (from the largest) in the URL; null for anything else. */
export function parseSort(raw: string | null): DeskSort | null {
    const key = (raw ?? '').replace(/^-/, '') as SortKey;
    return SORT_KEYS.includes(key) ? { key, dir: raw!.startsWith('-') ? 'desc' : 'asc' } : null;
}
export const sortParam = (s: DeskSort | null): string | null => (s ? `${s.dir === 'desc' ? '-' : ''}${s.key}` : null);

/** What a row shows in its number columns; the sort reads the same figures. */
export function rowFigures(r: DeskRow, target: AnalystTarget | null) {
    const price = livePrice(r);
    const ours = ourValue(r);
    const same = target != null && target.comparable;
    return { price, ours, up: ours ? upside(ours.base, price) : null, target, targetUp: same ? upside(target.mean, price) : null, mcap: r.info?.marketCap || null };
}

/** The rows by a column; a row without the figure is last either way, and equal rows keep the list's order. Without a sort, the list's own order. */
export function sortRows(rows: DeskRow[], sort: DeskSort | null, targetOf: (r: DeskRow) => AnalystTarget | null): DeskRow[] {
    if (!sort) return rows;
    const at = (r: DeskRow): string | number | null => {
        if (sort.key === 'company') return r.ticker;
        if (sort.key === 'sector') return r.info?.sector || null;
        const f = rowFigures(r, targetOf(r));
        switch (sort.key) {
            case 'price': return f.price;
            case 'value': return f.ours?.base ?? null;
            case 'upside': return f.up;
            case 'target': return f.target?.mean ?? null;
            case 'targetUpside': return f.targetUp;
            default: return f.mcap;
        }
    };
    const m = sort.dir === 'asc' ? 1 : -1;
    return rows.map((r) => ({ r, v: at(r) })).sort((a, b) => {
        if (a.v === null || b.v === null) return a.v === b.v ? 0 : a.v === null ? 1 : -1;
        return m * (typeof a.v === 'string' ? a.v.localeCompare(b.v as string) : a.v - (b.v as number));
    }).map((x) => x.r);
}
