'use client';

// The stock page's price chart: daily closes from daily_closes.json for the picked range, with our value as a dashed
// line and its range as a light band. The 4.7 MB file is fetched after first paint and shared by every ticker page
// through one module-level promise. Inline SVG, no dependency; labels are HTML so they never stretch.

import React, { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { useLanguage } from '@/components/LanguageContext';
import { fmtDateShort, fmtMoney } from '@/lib/desk/format';
import { fill } from '@/lib/desk/text';
import { chartView, seriesFor, type DailyClosesPayload, type Series } from '@/lib/desk/priceSeries';

let pending: Promise<DailyClosesPayload | null> | null = null;

function loadCloses(): Promise<DailyClosesPayload | null> {
    if (!pending) {
        pending = fetch('/data/daily_closes.json')
            .then((r) => (r.ok ? (r.json() as Promise<DailyClosesPayload>) : null))
            .catch(() => null);
        // A failure must not stick: the next stock page may retry.
        pending.then((p) => { if (p === null) pending = null; });
    }
    return pending;
}

/** Every close stored for the ticker; undefined while loading, null when there are none. */
export function useCloses(ticker: string): Series | null | undefined {
    const [payload, setPayload] = useState<DailyClosesPayload | null | undefined>(undefined);
    useEffect(() => {
        let alive = true;
        // After first paint, so the 4.7 MB file never competes with the page's own content.
        const id = window.setTimeout(() => { loadCloses().then((p) => { if (alive) setPayload(p); }); }, 0);
        return () => { alive = false; window.clearTimeout(id); };
    }, []);
    return useMemo(() => (payload === undefined ? undefined : seriesFor(payload, ticker, 5000)), [payload, ticker]);
}

const RANGES = [['uiR1M', 31], ['uiR6M', 183], ['uiR1Y', 366], ['uiRAll', 5000]] as const;

/** The last `days` calendar days of a series. */
function lastDays(s: Series, days: number): Series {
    const from = new Date(Date.parse(s.dates[s.dates.length - 1]) - days * 86_400_000).toISOString().slice(0, 10);
    const i = Math.min(s.dates.findIndex((d) => d >= from), s.dates.length - 2);
    return { dates: s.dates.slice(i), closes: s.closes.slice(i) };
}

const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

export function PriceChart({ ticker, all, ours }: {
    ticker: string;
    all: Series | null | undefined;
    /** Our value in dollars a share; null when there is none, or it is in another currency than the price. */
    ours: { base: number; low: number | null; high: number | null } | null;
}) {
    const { t } = useLanguage();
    const [days, setDays] = useState<number>(366);
    const [hover, setHover] = useState<number | null>(null);
    const s = useMemo(() => (all ? lastDays(all, days) : null), [all, days]);
    const view = useMemo(() => (s ? chartView(s, ours) : null), [s, ours]);

    if (all === null) return <p className="mt-3 text-[14px] text-ink-2">{t('pgNoSeries')}</p>;

    const n = s?.closes.length ?? 0;
    const change = s ? s.closes[n - 1] / s.closes[0] - 1 : null;
    const h = hover != null && view && s ? { ...view.pts[hover], date: s.dates[hover], close: s.closes[hover] } : null;
    const line = view?.pts.map((p, i) => `${i ? 'L' : 'M'}${(p.x * 100).toFixed(2)},${(p.y * 100).toFixed(2)}`).join('') ?? '';

    return (
        <div className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-[16px] font-semibold text-ink">{t('uiChart')}</h2>
                <div className="flex items-center gap-1" role="group" aria-label={t('uiChart')}>
                    {change != null && (
                        <span className="mr-2 text-[13px] font-semibold tabular-nums" style={{ color: change >= 0 ? 'var(--pos)' : 'var(--neg)' }}>
                            {change >= 0 ? '+' : '−'}{Math.abs(change * 100).toFixed(1)}%
                        </span>
                    )}
                    {RANGES.map(([k, d]) => (
                        <button key={k} type="button" aria-pressed={days === d} onClick={() => { setDays(d); setHover(null); }}
                            className={clsx('rounded-ctl px-2 py-1 text-[13px]', days === d ? 'bg-page font-semibold text-ink' : 'text-ink-2 hover:bg-hover')}>
                            {t(k)}
                        </button>
                    ))}
                </div>
            </div>

            <div
                className="relative mt-3 h-[220px] touch-pan-y sm:h-[280px]"
                role="img"
                aria-label={s ? fill(t('pgChartLabel'), { n, from: s.dates[0], to: s.dates[n - 1], last: s.closes[n - 1].toFixed(2) }) : t('pgLoading')}
            >
                {view && (
                    <>
                        <div
                            className="absolute bottom-6 left-0 right-14 top-0 cursor-crosshair overflow-hidden"
                            onPointerMove={(e) => {
                                const r = e.currentTarget.getBoundingClientRect();
                                setHover(Math.min(n - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
                            }}
                            onPointerLeave={() => setHover(null)}
                        >
                            {view.yTicks.map((y) => <span key={y.v} aria-hidden className="absolute inset-x-0 border-t border-rule-10" style={{ top: pct(y.y) }} />)}
                            {view.band && <span aria-hidden className="absolute inset-x-0 bg-track-12" style={{ top: pct(view.band.top), height: pct(view.band.bottom - view.band.top) }} />}
                            <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
                                <path d={line} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                            </svg>
                            {view.value != null && ours && (
                                <span aria-hidden className="absolute inset-x-0 border-t border-dashed border-ink" style={{ top: pct(view.value) }}>
                                    <span className={clsx('absolute left-1 rounded-ctl bg-surface px-1 text-[12px] font-semibold text-ink', view.value < 0.15 ? 'top-1' : 'bottom-1')}>
                                        {t('stOurs')} {fmtMoney(ours.base)}
                                    </span>
                                </span>
                            )}
                            {h && (
                                <>
                                    <span aria-hidden className="absolute inset-y-0 border-l border-ink-3" style={{ left: pct(h.x) }} />
                                    <span aria-hidden className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-pill border-2 border-surface bg-accent" style={{ left: pct(h.x), top: pct(h.y) }} />
                                    <span className="pointer-events-none absolute top-1 whitespace-nowrap rounded-ctl border border-rule-14 bg-surface px-2 py-1 text-[12px] text-ink-2"
                                        style={h.x > 0.5 ? { right: pct(1 - h.x), marginRight: 8 } : { left: pct(h.x), marginLeft: 8 }}>
                                        <b className="font-semibold tabular-nums text-ink">{fmtMoney(h.close)}</b> {h.date}
                                    </span>
                                </>
                            )}
                        </div>
                        {view.yTicks.map((y) => (
                            <span key={y.v} aria-hidden className="absolute right-0 w-12 -translate-y-1/2 text-[12px] tabular-nums text-ink-3" style={{ top: `calc(${y.y} * (100% - 24px))` }}>
                                {y.v >= 1000 ? y.v.toLocaleString('en-US') : String(y.v)}
                            </span>
                        ))}
                        <div aria-hidden className="absolute bottom-0 left-0 right-14 h-5">
                            {view.xTicks.map((x) => <span key={x.date} className="absolute -translate-x-1/2 whitespace-nowrap text-[12px] text-ink-3" style={{ left: pct(x.x) }}>{fmtDateShort(x.date)}</span>)}
                        </div>
                    </>
                )}
            </div>
            {view?.band && <p className="mt-1 text-[12px] text-ink-3">{t('uiChartBand')}</p>}
        </div>
    );
}
