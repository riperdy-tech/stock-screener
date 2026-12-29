'use client';

// One row of the Desk's table (from 640px) or one card (on a phone): company, price, our value and its upside, the
// label, the analysts' target and its upside, market cap, sector, and how the screen found the stock. Every figure
// comes from lib/desk/deskList.ts `rowFigures`, which the sort reads too. The row opens the stock page.

import React from 'react';
import Link from 'next/link';
import { useLanguage } from '@/components/LanguageContext';
import type { AnalystTargetsPayload } from '@/lib/data-service';
import { rowFigures } from '@/lib/desk/deskList';
import { doorOf } from '@/lib/desk/doors';
import { fmtMcap } from '@/lib/desk/format';
import { opusMoney } from '@/lib/desk/opusText';
import type { DeskRow } from '@/lib/desk/rankings';
import { onList } from '@/lib/desk/sections';
import { fill } from '@/lib/desk/text';
import { useStockHref } from '@/lib/desk/useStockHref';
import { vetoCodeOf, vetoFallback, vetoKey } from '@/lib/desk/veto';
import { analystTarget, valueLabel } from '@/lib/desk/yardstick';
import { DoorMark, LabelChip } from './DeskParts';

const DASH = '—';

/** Whole units from 1,000 up, cents below; a dollar sign only for US dollars. */
const money = (v: number, cur: string | null) => opusMoney(v, cur, v >= 1000 ? 0 : 2);

/** The analysts' targets file and the overlay's date and source, as the Desk hands them to every row. */
export interface TargetSources { targets: AnalystTargetsPayload; overlayAsOf?: string; overlaySource?: string }

export const targetOf = (r: Pick<DeskRow, 'ticker' | 'opus'>, s: TargetSources) => analystTarget(
    { row: s.targets.tickers[r.ticker], generatedAt: s.targets.generated_at, source: s.targets.source },
    { opus: r.opus, asOf: s.overlayAsOf, source: s.overlaySource },
);

/** A row's figures as the page prints them. */
export function useRow(r: DeskRow, sources: TargetSources) {
    const { t } = useLanguage();
    const f = rowFigures(r, targetOf(r, sources));
    const code = r.vetoed ? vetoCodeOf({ fct_veto: r.fct.fct_veto, fct_llm_veto: (r.fct as { fct_llm_veto?: string | null }).fct_llm_veto }) : null;
    const key = code ? vetoKey(code) : null;
    return {
        f,
        label: valueLabel(r, f.price)?.label ?? 'not_valued' as const,
        price: f.price != null ? money(f.price, 'USD') : DASH,
        ours: f.ours ? money(f.ours.base, f.ours.currency) : DASH,
        target: f.target ? money(f.target.mean, f.target.currency ?? 'USD') : DASH,
        sector: r.info?.sector && r.info.sector !== 'Unknown' ? r.info.sector : DASH,
        // Why a stock is on this page without a place on today's list.
        note: r.vetoed ? fill(t('uiRemoved'), { reason: code ? (key ? t(key) : vetoFallback(code)) : DASH }) : null,
        door: doorOf(r.fct.fct_nominated_doors),
        listed: onList(r) && !r.vetoed,
    };
}

/** An upside in its colour; a value far from the price is amber (the stock page says why). */
export function Up({ u, far = false }: { u: number | null; far?: boolean }) {
    if (u == null) return <span className="text-off">{DASH}</span>;
    const pct = Math.round(u * 100);
    return <span className="font-semibold" style={{ color: far ? 'var(--warn)' : pct === 0 ? 'var(--ink-2)' : pct > 0 ? 'var(--pos)' : 'var(--neg)' }}>{pct > 0 ? '+' : pct < 0 ? '−' : ''}{Math.abs(pct)}%</span>;
}

const NUM = 'whitespace-nowrap px-2.5 text-right tabular-nums';

export function TableRow({ r, sources }: { r: DeskRow; sources: TargetSources }) {
    const { t } = useLanguage();
    const stockLink = useStockHref();
    const x = useRow(r, sources);
    return (
        <tr className="relative border-b border-rule-10 hover:bg-hover">
            <td className="max-w-0 py-2.5 pl-4 pr-3">
                <Link href={stockLink(r.ticker)} className="block min-w-0 after:absolute after:inset-0">
                    <span className="block text-[14px] font-semibold text-accent">{r.ticker}</span>
                    <span className="block truncate text-[13px] text-ink-2">{r.info?.name || DASH}</span>
                    {x.note && <span className="block truncate text-[12px] text-warn">{x.note}</span>}
                </Link>
            </td>
            <td className={`${NUM} text-ink`}>{x.price}</td>
            <td className={`${NUM} text-ink`}>{x.ours}</td>
            <td className={NUM}><Up u={x.f.up} far={x.f.ours?.far} /></td>
            <td className="px-2.5"><LabelChip label={x.label} /></td>
            <td className={`${NUM} text-ink`}>{x.target}</td>
            <td className={`${NUM} hidden md:table-cell`}><Up u={x.f.targetUp} /></td>
            <td className={`${NUM} hidden text-ink lg:table-cell`}>{x.f.mcap ? fmtMcap(x.f.mcap) : DASH}</td>
            <td className="hidden px-2.5 text-[13px] text-ink-2 lg:table-cell">{x.sector}</td>
            <td className="hidden px-2.5 pr-4 xl:table-cell">
                {x.listed ? <DoorMark door={x.door} /> : <span className="text-[13px] text-off">{t('uiOffList')}</span>}
            </td>
        </tr>
    );
}

/** One figure of a card: what it is, the amount, and its upside against the price. */
function CardFigure({ label, value, up }: { label: string; value: string; up: React.ReactNode }) {
    return (
        <span className="block min-w-0">
            <span className="block text-[12px] text-ink-3">{label}</span>
            <span className="block text-[14px] text-ink">{value}{value !== DASH && <span className="ml-1.5 text-[13px]">{up}</span>}</span>
        </span>
    );
}

export function RowCard({ r, sources }: { r: DeskRow; sources: TargetSources }) {
    const { t } = useLanguage();
    const stockLink = useStockHref();
    const x = useRow(r, sources);
    return (
        <Link href={stockLink(r.ticker)} className="block border-b border-rule-10 px-3 py-3 tabular-nums hover:bg-hover">
            <span className="flex items-baseline justify-between gap-3 text-[15px] font-semibold">
                <span className="text-accent">{r.ticker}</span>
                <span className="text-ink">{x.price}</span>
            </span>
            <span className="mt-0.5 flex items-center justify-between gap-3">
                <span className="min-w-0 truncate text-[13px] text-ink-2">{r.info?.name || DASH}</span>
                <span className="shrink-0"><LabelChip label={x.label} /></span>
            </span>
            {x.note && <span className="mt-0.5 block text-[12px] text-warn">{x.note}</span>}
            {(x.f.ours || x.f.target) && (
                <span className="mt-2 grid grid-cols-2 gap-3">
                    <CardFigure label={t('stOurs')} value={x.ours} up={<Up u={x.f.up} far={x.f.ours?.far} />} />
                    <CardFigure label={t('stAnalysts')} value={x.target} up={<Up u={x.f.targetUp} />} />
                </span>
            )}
        </Link>
    );
}
