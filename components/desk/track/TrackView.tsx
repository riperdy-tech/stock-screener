'use client';

// Track record: the public paper-trade record. The paper books, their growth from one common day, what the AI book
// holds and has traded (the old AI book when there is no new one), and the earlier analyst's scoreboard in a fold.

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { NavChart } from './NavChart';
import { PaperBooks } from './PaperBooks';
import { ScoreboardView } from './ScoreboardView';
import { Card, Disclosure } from '../detail/stockParts';
import { useLanguage } from '@/components/LanguageContext';
import { buildCurve, soldTooEarly } from '@/lib/desk/nav';
import { fmtDateShort, fmtMoney, fmtSignedPct } from '@/lib/desk/format';
import { stockHref } from '@/lib/desk/stockPage';
import { fill } from '@/lib/desk/text';
import {
    bookStart, ledgerRows, reasonFallback, reasonKey, toneClass, fmtPlainPct,
} from '@/lib/desk/trackBooks';
import { buildScoreboard } from '@/lib/desk/trackScoreboard';

const COMM_KEY = 'desk.commission';   // stored as percent per side ("0.25"), as before
// 25 bps per side is the rate the tracker itself now assumes.
const DEFAULT_BPS = '25';
const BACK = '/track';

type View = 'holdings' | 'trades' | 'closed';

// `ledgers` and `outcomes` are the raw JSON payloads (loosely typed upstream); every read below is
// through the typed helpers in lib/desk/track*.ts or a null-guarded field access.
export function TrackView({ ledgers, outcomes, outcomesLoaded, loggedIn, loading }: {
    ledgers: any;   // eslint-disable-line @typescript-eslint/no-explicit-any -- raw paper_ledgers.json
    outcomes: any;  // eslint-disable-line @typescript-eslint/no-explicit-any -- raw depth_outcomes.json
    outcomesLoaded: boolean;
    loggedIn: boolean;
    loading: boolean;
}) {
    const { t } = useLanguage();
    const [costBps, setCostBps] = useState(DEFAULT_BPS);
    const [view, setView] = useState<View>('holdings');
    const [tradeQuery, setTradeQuery] = useState('');
    // Opens on the AI book against the yardsticks the operator reads it by (2026-11-27): 60/40, QQQ, SPY, IWM, DRAM, SOXL. SOXX sits behind "+ more".
    const [visible, setVisible] = useState<Record<string, boolean>>({
        ai_book: true, ai_book_limits: true, ai_book_conviction: true, equal: false, QQQ: true, SPY: true, IWM: true, '60/40': true, DRAM: true, SOXL: true,
    });

    useEffect(() => {
        try {
            const saved = localStorage.getItem(COMM_KEY);
            const pct = saved === null ? NaN : Number.parseFloat(saved);
            if (Number.isFinite(pct) && pct >= 0) setCostBps(String(Math.round(pct * 100 * 1e4) / 1e4));
        } catch { /* storage unavailable: keep the default */ }
    }, []);

    const onCostBps = (v: string) => {
        setCostBps(v);
        const n = Number.parseFloat(v);
        if (Number.isFinite(n) && n >= 0) {
            try { localStorage.setItem(COMM_KEY, String(n / 100)); } catch { /* ignore */ }
        }
    };

    const bps = Number.parseFloat(costBps);
    const commissionPct = Number.isFinite(bps) && bps >= 0 ? bps / 100 : 0;

    const books = ledgers?.ledgers ?? {};
    const ai = books.ai_book ?? books.rn_depth;   // the holdings, trades and history below follow the AI book once it exists
    const curve = useMemo(() => buildCurve(ledgers, commissionPct), [ledgers, commissionPct]);
    const early = useMemo(() => soldTooEarly(ledgers), [ledgers]);
    const board = useMemo(() => buildScoreboard(outcomes), [outcomes]);
    const aiBookStart = bookStart(books.ai_book);   // the AI book's first day
    const aiFrom = curve.series.ai_book?.findIndex((v) => v != null) ?? -1;

    const holdings = useMemo(() => {
        const h = ai?.state?.holdings ?? {};
        const marks = ai?.last_marks ?? {};
        return Object.entries(h).map(([ticker, v]) => {
            const x = v as { entry_date?: string; entry_price?: number };
            const now: number | null = marks[ticker] ?? null;
            const pl = now != null && x.entry_price ? (now / x.entry_price - 1) * 100 : null;
            return { ticker, entry_date: x.entry_date, entry_price: x.entry_price, now, pl };
        }).sort((a, b) => (b.pl ?? -1e9) - (a.pl ?? -1e9));
    }, [ai]);

    const closed = useMemo(
        () => [...(ai?.closed ?? [])].sort((a: { exit_date?: string }, b: { exit_date?: string }) => (b.exit_date ?? '').localeCompare(a.exit_date ?? '')),
        [ai],
    );

    // Every trade, newest first, with the days on which nothing changed; a search shows the trades alone.
    const rows = useMemo(() => {
        const q = tradeQuery.trim().toUpperCase();
        const all = ledgerRows(ai, q ? Infinity : 500);
        return q ? all.filter((x) => x.trade && (x.trade.ticker?.includes(q) || x.date.includes(q))) : all;
    }, [ai, tradeQuery]);

    if (!ledgers?.ledgers) {
        return <p className="py-16 text-[14px] text-ink-2">{loading ? t('pgLoading') : t('trkNoLedger')}</p>;
    }

    const tickerLink = (tk: string) => (
        <Link href={stockHref(tk, BACK)} className="font-semibold text-accent hover:text-ink">{tk}</Link>
    );
    const reasonText = (code: string | undefined) => {
        const k = reasonKey(code);
        return k ? t(k) : reasonFallback(code);
    };
    const sideText = (s: string) => (s === 'buy' ? t('trkSideBuy') : s === 'sell' ? t('trkSideSell') : s);
    const cell = 'border-t border-rule-10 px-2 py-2 first:pl-0 last:pr-0';
    const num = clsx(cell, 'text-right tabular-nums');
    const head = (labels: [string, boolean?][]) => (
        <thead className="sticky top-0 bg-surface">
            <tr className="text-[13px] text-ink-2">
                {labels.map(([l, right]) => <th key={l} scope="col" className={clsx('whitespace-nowrap px-2 pb-2 font-normal first:pl-0 last:pr-0', right ? 'text-right' : 'text-left')}>{l}</th>)}
            </tr>
        </thead>
    );
    const table = 'w-full border-collapse text-[14px] text-ink';
    const views: [View, string, number][] = [
        ['holdings', t('trkLinkHoldings'), holdings.length],
        ['trades', t('uiTrades'), (ai?.trades ?? []).length],
        ['closed', t('trackClosed'), closed.length],
    ];

    return (
        <div>
            <h1 className="text-[26px] font-bold tracking-head text-ink">{t('trackHeadline')}</h1>
            <p className="mt-0.5 max-w-[110ch] text-[14px] leading-relaxed text-ink-2">
                {aiBookStart ? fill(t('uiTrackSub'), { date: aiBookStart }) : t('uiTrackSubNone')}
            </p>

            <PaperBooks ledgers={ledgers} loggedIn={loggedIn} />

            <Card title={t('trkGrowthTitle')} className="mt-6">
                <NavChart
                    curve={curve}
                    start={aiFrom >= 0 ? aiFrom : null}
                    visible={visible}
                    onToggle={(k) => setVisible((v) => ({ ...v, [k]: !v[k] }))}
                    commission={commissionPct}
                    costBps={costBps}
                    onCostBps={onCostBps}
                    // TODO(data request): record_epoch. Pass the go-live date as resetDate once the data carries it.
                />
            </Card>

            {ai && (
                <Card title={books.ai_book ? t('trkAiBookTitle') : t('trkAiBook')} className="mt-4">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                        {views.map(([k, label, n]) => (
                            <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)}
                                className={clsx('rounded-ctl px-3 py-1.5 text-[14px]', view === k ? 'bg-page font-semibold text-ink' : 'text-ink-2 hover:bg-hover')}>
                                {label} <span className="text-[12px] font-normal text-off">{n}</span>
                            </button>
                        ))}
                        {view === 'trades' && (
                            <input
                                value={tradeQuery}
                                onChange={(e) => setTradeQuery(e.target.value)}
                                placeholder={t('trkFilter')}
                                aria-label={t('trkFilterAria')}
                                className="ml-auto w-full rounded-ctl border border-rule-24 bg-transparent px-3 py-1.5 text-[13px] text-ink placeholder:text-off sm:w-[210px]"
                            />
                        )}
                    </div>

                    {view === 'holdings' && (holdings.length === 0 ? <p className="text-[14px] text-ink-2">{t('trkNoHoldings')}</p> : (
                        <div className="scroll-dark max-h-[480px] overflow-auto">
                            <table className={table}>
                                {head([[t('trkColTicker')], [t('trkColEntered')], [t('trkColEntry'), true], [t('trkColNow'), true], [t('trkColPL'), true]])}
                                <tbody>
                                    {holdings.map((h) => (
                                        <tr key={h.ticker}>
                                            <td className={cell}>{tickerLink(h.ticker)}</td>
                                            <td className={clsx(cell, 'whitespace-nowrap text-ink-2')}>{fmtDateShort(h.entry_date)}</td>
                                            <td className={num}>{fmtMoney(h.entry_price)}</td>
                                            <td className={num}>{fmtMoney(h.now)}</td>
                                            <td className={clsx(num, toneClass(h.pl))}>{h.pl == null ? '—' : fmtSignedPct(h.pl)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ))}

                    {view === 'trades' && (
                        <div className="scroll-dark max-h-[480px] overflow-auto">
                            <table className={table}>
                                {head([[t('trkColDate')], [t('trkColSide')], [t('trkColTicker')], [t('trkColPrice'), true], [t('trkColReason')]])}
                                <tbody>
                                    {rows.map((r, i) => (
                                        <tr key={`${r.date}-${r.trade?.ticker ?? 'none'}-${i}`}>
                                            <td className={clsx(cell, 'whitespace-nowrap text-ink-2')}>{r.date}</td>
                                            {r.trade ? (
                                                <>
                                                    <td className={cell}>{sideText(r.trade.side)}</td>
                                                    <td className={cell}>{tickerLink(r.trade.ticker)}</td>
                                                    <td className={num}>{fmtMoney(r.trade.price)}</td>
                                                    <td className={clsx(cell, 'text-[13px] text-ink-2')}>{reasonText(r.trade.reason)}</td>
                                                </>
                                            ) : <td colSpan={4} className={clsx(cell, 'text-ink-3')}>{t('trackNoChanges')} · {r.held} {t('trkHeld')}</td>}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {view === 'closed' && (closed.length === 0 ? <p className="text-[14px] text-ink-2">{t('trkNoClosed')}</p> : (
                        <>
                            <div className="scroll-dark max-h-[480px] overflow-auto">
                                <table className={table}>
                                    {head([[t('trkColTicker')], [t('trkColEntered')], [t('trkColExited')], [t('trkColDays'), true], [t('trkReturn'), true], [t('trkColPostExit'), true]])}
                                    <tbody>
                                        {closed.map((c: { ticker: string; entry_date: string; exit_date: string; hold_days: number; return_pct: number; post_exit_return_pct: number | null }, i: number) => (
                                            <tr key={`${c.ticker}-${c.exit_date}-${i}`}>
                                                <td className={cell}>{tickerLink(c.ticker)}</td>
                                                <td className={clsx(cell, 'whitespace-nowrap text-ink-2')}>{fmtDateShort(c.entry_date)}</td>
                                                <td className={clsx(cell, 'whitespace-nowrap text-ink-2')}>{fmtDateShort(c.exit_date)}</td>
                                                <td className={num}>{c.hold_days}</td>
                                                <td className={clsx(num, toneClass(c.return_pct))}>{fmtSignedPct(c.return_pct)}</td>
                                                <td className={clsx(num, toneClass(c.post_exit_return_pct))}>{c.post_exit_return_pct == null ? '—' : fmtSignedPct(c.post_exit_return_pct)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            {early.length > 0 && (
                                <p className="mt-3 text-[13px] leading-relaxed text-ink-2">
                                    <span className="font-semibold text-warn">{t('trackSoldEarly')} · {early.length}</span>{' '}
                                    {early.slice(0, 4).map((c) => fill(t('trkEarlyLine'), {
                                        ticker: c.ticker, ret: fmtSignedPct(c.return_pct),
                                        post: fmtSignedPct(c.post_exit_return_pct), days: c.post_exit_days,
                                    })).join(' · ')}
                                </p>
                            )}
                        </>
                    ))}
                    <p className="mt-3 text-[12px] text-ink-3">
                        {fill(t('trkAppendOnly'), { n: (ai.nav_series ?? []).length })} · {fill(t('uiCostNote'), { bps: ledgers.config?.cost_bps ?? '—' })}
                    </p>
                </Card>
            )}

            <div className="mt-8">
                <Disclosure title={t('trkScoreTitle')} sub={t('uiOldAnalyst')}>
                    <ScoreboardView board={board} loaded={outcomesLoaded} />
                </Disclosure>
            </div>
        </div>
    );
}
