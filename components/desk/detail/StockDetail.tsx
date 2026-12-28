'use client';

// The stock page (/t/[ticker]; redesigned 2026-12-29 after the layout of the large stock sites): the company's name, its
// price and the day's change, then five tabs. Overview: label and values, price chart, key numbers, points, risks and
// news in short. Valuation, Analysis and News: each in full. More: how the screen found it, history, paper books, the
// earlier analyst's verdict and the raw report. Layout and state only; the logic is lib/desk/stockPage.ts,
// lib/desk/stockTabs.ts and lib/desk/yardstick.ts.

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import { useLanguage } from '@/components/LanguageContext';
import { fetchDepthReport, type DepthReportBundle } from '@/lib/data-service';
import { fmtMoney } from '@/lib/desk/format';
import { aiVerdict } from '@/lib/desk/aiVerdict';
import { macroEventsFor } from '@/lib/desk/macroEvents';
import { fill } from '@/lib/desk/text';
import { buildRows, type DeskRow } from '@/lib/desk/rankings';
import { livePrice } from '@/lib/desk/rowText';
import { gateReasonLabel } from '@/lib/desk/tone';
import { rebuiltVerdict } from '@/lib/desk/verdict';
import { mergedRisks } from '@/lib/desk/decidedText';
import { oldWords } from '@/lib/desk/opusText';
import { dayChange } from '@/lib/desk/priceSeries';
import { plainNoValueReason } from '@/lib/desk/qwenText';
import { parseStockTab, STOCK_TABS, type StockTab } from '@/lib/desk/stockTabs';
import { ourValue } from '@/lib/desk/yardstick';
import { useDeskData } from '@/lib/desk/useDeskData';
import {
    backKind, followupWarning, instabilityDelta, mmdd, safeBackPath, stockMode,
} from '@/lib/desk/stockPage';
import { Shell } from '../Shell';
import { StockLeft } from './StockLeft';
import { KeyNumbers, StockRight } from './StockRight';
import { Card, DASH, Disclosure } from './stockParts';
import { DriverFlagsPanel } from './DriverFlagsPanel';
import { MacroEventsPanel } from './MacroEventsPanel';
import { DecidedSection, ReportWarnings } from './DecidedSection';
import { OpusPanel } from './OpusPanel';
import { PriceChart, useCloses } from './PriceChart';
import { AiAnalysis, AiNews, NewsItem, RawReport, useAiReport } from './QwenPanel';
import { SourceSwitch, type SourceTab } from './SourceTabs';
import { VerdictCard } from './VerdictCard';
import { targetOf } from '../rankings/ListRow';

const TAB_KEY = { overview: 'uiTabOverview', valuation: 'uiTabValuation', analysis: 'uiTabAnalysis', news: 'uiTabNews', more: 'navMore' } as const;

const signedOne = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)} %`;

export function StockDetail({ ticker, from }: { ticker: string; from?: string }) {
    const { t } = useLanguage();
    const data = useDeskData();
    const [bundle, setBundle] = useState<DepthReportBundle | null | undefined>(undefined);
    const params = useSearchParams();
    const tab = parseStockTab(params);
    const closes = useCloses(ticker);
    const report = useAiReport(ticker, data.geminiC[ticker] != null);

    useEffect(() => {
        let alive = true;
        setBundle(undefined);
        fetchDepthReport(ticker).then((b) => { if (alive) setBundle(b); });
        return () => { alive = false; };
    }, [ticker]);

    const rows = useMemo(
        () => buildRows({
            factor: data.factor, depth: data.depth, valuations: data.valuations,
            overlay: data.overlay, stockInfo: data.stockInfo,
        }),
        [data.factor, data.depth, data.valuations, data.overlay, data.stockInfo],
    );
    const row = useMemo(() => {
        const found = rows.find((r) => r.ticker === ticker);
        if (found) return found;
        if (data.depth && data.depth[ticker]) {
            const d = data.depth[ticker];
            const sc = d.scorecard;
            return {
                ticker,
                info: data.stockInfo[ticker],
                fct: {
                    fct_composite: null, fct_percentile: null, fct_band: 'watchlist', fct_rank: null, fct_veto: null,
                    fct_z: null, fct_contributions: null, fct_haircuts: null,
                },
                depth: d,
                storedMos: d.mos_vs_median_pct ?? null,
                val: data.valuations[ticker],
                overlay: data.overlay[ticker],
                delta: null, promo: 'promoted', vetoed: false, vetoReason: null, moved: null,
                conviction: d.conviction_score ?? sc?.median_conviction_score ?? null,
                moat: d.business_quality_moat ?? sc?.median_quality_moat ?? null,
                kelly: d.kelly_fraction_pct ?? sc?.median_kelly_fraction_pct ?? null,
                skew: d.asymmetric_payoff_skew ?? sc?.asymmetric_payoff_skew ?? null,
                bearIv: d.bear_iv ?? sc?.median_bear_iv ?? null,
                bullIv: d.bull_iv ?? sc?.median_bull_iv ?? null,
            } as DeskRow;
        }
        return undefined;
    }, [rows, data.depth, data.stockInfo, data.valuations, data.overlay, ticker]);

    const backPath = safeBackPath(from);
    const kind = backKind(backPath);
    const backLabel = kind === 'track' ? t('navTrackRecord') : kind === 'portfolio' ? t('navPortfolio')
        : t('navDesk');
    const back = (
        <Link href={backPath} className="text-[14px] text-accent hover:text-ink">{'← '}{backLabel}</Link>
    );

    const shell = (children: React.ReactNode) => <Shell tab={null} loading={data.loading}>{children}</Shell>;

    if (!row) {
        return shell(
            <div className="py-10">
                {back}
                <p className="mt-6 text-[14px] text-ink-2">
                    {data.loading ? t('pgLoading') : fill(t('pgNotInUniverse'), { ticker })}
                </p>
            </div>,
        );
    }

    const mode = stockMode(row);
    const d = rebuiltVerdict(row.depth);
    const blocked = !!d && d.actionable !== true;
    const live = livePrice(row);
    const atVerdict = d ? (row.depth?.verdict_price ?? d.price ?? null) : null;
    const reasons = d ? (d.actionable_reasons ?? []) : [];
    const delta = d ? instabilityDelta(d) : null;
    const deltaText = delta
        ? fill(t('pgInstab'), { delta: signedOne(delta.delta), prior: delta.prior.toFixed(2), current: delta.current.toFixed(2) })
        : null;
    // The gloss of each gate reason; the unstable-value reason carries its own numbers.
    const glossed = reasons.map((c) => (c === 'mode_instability' && deltaText ? deltaText : gateReasonLabel(c)));
    if (deltaText && !reasons.includes('mode_instability')) glossed.push(deltaText);
    const fu = d ? followupWarning(d) : null;
    const ind = row.info?.industry;
    const op = data.opus[row.ticker];
    const gem = data.geminiC[row.ticker];
    const news = macroEventsFor(data.macroEvents, row.ticker, row.info?.sector).length;
    const ai = aiVerdict({ geminiC: gem, opus: op });
    const target = targetOf({ ticker: row.ticker, opus: op }, { targets: data.analystTargets, overlayAsOf: data.opusMeta?.analyst_as_of, overlaySource: data.opusMeta?.analyst_source });
    // The price is the engine's (stocks.json); say which session it is for, and when this name's own last price is older.
    const sessionNote = live == null || !data.priceSession ? null
        : row.info?.priceOlderThan
            ? fill(t('pgPriceOlder'), { at: row.info.priceOlderThan, asof: data.priceSession })
            : fill(t('pgPriceSession'), { at: data.priceSession });
    const priceNote = sessionNote ?? (live != null && atVerdict != null && Math.abs(live - atVerdict) >= 0.005
        ? fill(t('pgLiveAsOf'), { at: data.pricesAsOf ? data.pricesAsOf.slice(5, 16) : DASH })
        : d?.price_asof ? fill(t('pgPriceAsOf'), { at: mmdd(d.price_asof), src: d.price_source ?? DASH }) : null);

    // The earlier analyst's banners (blocked by the gate, a follow-up warning) belong to its verdict, and sit with it.
    const banners = (
        <>
            {blocked && (
                <p className="break-words border-l-2 border-off bg-page px-4 py-3 text-[14px] leading-relaxed text-ink">
                    <b className="font-semibold">{t('pgBlockedHead')}</b> {'—'} {glossed.join('; ')}. {t('pgBlockedTail')}
                </p>
            )}
            {fu && (
                <p className="mt-3 break-words border-l-2 border-warn px-4 py-3 text-[14px] leading-relaxed text-ink" style={{ background: 'color-mix(in oklch, var(--warn) 10%, var(--surface))' }}>
                    {fu.key ? t(fu.key) : fu.raw}
                </p>
            )}
        </>
    );

    const go = (k: StockTab, src?: SourceTab) => {
        const p = new URLSearchParams(window.location.search);
        p.delete('src');
        if (k === 'overview') p.delete('view'); else p.set('view', k);
        if (src) p.set('src', src);
        const qs = p.toString();
        window.history.pushState(null, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    };

    // The day's change, only when the chart's newest close is the price shown.
    const day = dayChange(closes);
    const change = day && live != null && Math.abs(closes!.closes[closes!.closes.length - 1] / live - 1) < 0.005 ? day.pct : null;
    const ours = ourValue({ geminiC: gem, opus: op });
    const chartValue = ours && (ours.currency == null || ours.currency === 'USD') ? { base: ours.base, low: ours.low, high: ours.high } : null;
    const year = closes ? closes.closes.slice(-252) : null;

    const sources: SourceTab[] = [...(gem ? ['ai' as const] : []), ...(op ? ['claude' as const] : [])];
    const askedSrc = params.get('src') as SourceTab | null;
    const src: SourceTab | null = askedSrc && sources.includes(askedSrc) ? askedSrc
        : ai ? (ai.source === 'claude' ? 'claude' : 'ai') : sources[0] ?? null;

    const points = (!ai ? [] : ai.source === 'claude' ? (op?.review?.reasons ?? []).filter((x) => !oldWords(x)) : (gem?.flags ?? [])).slice(0, 4);
    const risks = report?.decided ? mergedRisks(report.decided).slice(0, 3).map((x) => x.risk) : (report?.tasks.risks ?? []).flatMap((x) => x.claim ?? []).slice(0, 3);
    const newsCount = (report?.news ?? []).length;
    const all = (k: StockTab) => <button type="button" onClick={() => go(k)} className="shrink-0 text-[13px] text-accent hover:text-ink">{t('uiSeeAll')}</button>;
    const list = (xs: string[]) => <ul className="list-disc space-y-2 pl-5 text-[14px] leading-relaxed text-ink marker:text-off">{xs.map((x, i) => <li key={i} className="break-words">{x}</li>)}</ul>;
    const nothing = <p className="text-[14px] text-ink-2">{gem && report === undefined ? t('pgLoading') : t('stNoTabs')}</p>;

    return shell(
        <div className="pt-4">
            {back}
            <header className="mt-2 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
                <div className="min-w-0">
                    <h1 className="break-words text-[24px] font-bold leading-tight tracking-head text-ink sm:text-[28px]">
                        {row.info?.name ?? row.ticker} <span className="font-normal text-ink-3">{row.ticker}</span>
                    </h1>
                    <p className="mt-0.5 text-[14px] text-ink-2">
                        {[row.info?.sector, ind].filter((x) => x && x !== 'Unknown').join(' · ')}
                    </p>
                </div>
                <div className="sm:text-right">
                    <p className="flex items-baseline gap-x-2.5 sm:justify-end">
                        <span className="text-[28px] font-bold leading-none tabular-nums text-ink">{live != null ? fmtMoney(live) : DASH}</span>
                        {change != null && (
                            <span className="text-[16px] font-semibold tabular-nums" style={{ color: change >= 0 ? 'var(--pos)' : 'var(--neg)' }}>
                                {change >= 0 ? '+' : '−'}{Math.abs(change * 100).toFixed(2)}%
                            </span>
                        )}
                    </p>
                    <p className="mt-1 text-[12px] text-ink-3 first-letter:uppercase">
                        {priceNote}{priceNote && ' · '}
                        <a href={`https://www.tradingview.com/symbols/${encodeURIComponent(row.ticker)}/`} target="_blank" rel="noopener noreferrer" className="text-accent hover:text-ink">TradingView ↗</a>
                    </p>
                </div>
            </header>

            <div role="tablist" aria-label={row.ticker} className="no-scrollbar mt-4 flex gap-x-1 overflow-x-auto overflow-y-hidden border-b border-rule-14">
                {STOCK_TABS.map((k) => (
                    <button
                        key={k} type="button" role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls="stock-panel" onClick={() => go(k)}
                        className={clsx('-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-[15px]', tab === k ? 'border-accent font-semibold text-ink' : 'border-transparent text-ink-2 hover:text-ink')}
                    >
                        {t(TAB_KEY[k])}{k === 'news' && newsCount > 0 && <span className="ml-1 text-[13px] font-normal text-ink-3">{newsCount}</span>}
                    </button>
                ))}
            </div>

            <div role="tabpanel" id="stock-panel" aria-labelledby={`tab-${tab}`} className="pt-5">
                {tab === 'overview' && (
                    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
                        <div className="min-w-0 space-y-4">
                            {mode === 'vetoed' && <StockLeft row={row} d={d} mode={mode} bundle={bundle} live={live} atVerdict={atVerdict} blocked={blocked} />}
                            <VerdictCard doors={row.fct.fct_nominated_doors} geminiC={gem} opus={op} live={live} target={target} />
                            {report && <ReportWarnings q={report} />}
                            <Card><PriceChart ticker={row.ticker} all={closes} ours={chartValue} /></Card>
                            {(points.length > 0 || risks.length > 0) && (
                                <div className="grid gap-4 md:grid-cols-2">
                                    {points.length > 0 && <Card title={t(ai?.source === 'claude' ? 'uiPointsClaude' : 'uiPoints')} more={report && all('analysis')}>{list(points)}</Card>}
                                    {risks.length > 0 && <Card title={t('dcRisks')} more={all(report?.decided ? 'valuation' : 'analysis')}>{list(risks)}</Card>}
                                </div>
                            )}
                            {row.info?.description && <Card title={t('uiAbout')}><About text={row.info.description} /></Card>}
                        </div>
                        <div className="min-w-0 space-y-4">
                            <Card title={t('uiKeyNumbers')}><KeyNumbers row={row} range={year ? [Math.min(...year), Math.max(...year)] : null} /></Card>
                            {newsCount > 0 && (
                                <Card title={t('uiTabNews')} more={all('news')}>
                                    <ul className="divide-y divide-rule-10">{report!.news!.slice(0, 3).map((w) => <NewsItem key={w.id} w={w} brief />)}</ul>
                                </Card>
                            )}
                        </div>
                    </div>
                )}

                {tab === 'valuation' && (
                    <>
                        {src && <SourceSwitch tabs={sources} open={src} onPick={(k) => go('valuation', k)} />}
                        {src === 'claude' && op ? <OpusPanel o={op} analystAsOf={data.opusMeta?.analyst_as_of} />
                            : src === 'ai' && report ? (report.decided ? <DecidedSection q={report} d={report.decided} /> : (
                                <>
                                    <ReportWarnings q={report} />
                                    <p className="mt-2 text-[14px] text-ink">{fill(t('stNoValue'), { reason: plainNoValueReason(report.no_value_reason) ?? plainNoValueReason(report.verdict_reason) ?? t('stWhyNoReason') })}</p>
                                </>
                            )) : nothing}
                    </>
                )}

                {tab === 'analysis' && (report ? <AiAnalysis q={report} /> : nothing)}
                {tab === 'news' && (report ? <AiNews q={report} /> : nothing)}

                {tab === 'more' && (
                    <div className="max-w-[820px]">
                        <StockRight row={row} d={d} mode={mode} blocked={blocked} ledgers={data.ledgers} live={live} />
                        <DriverFlagsPanel p={data.driverFlags} ticker={row.ticker} />
                        {news > 0 && (
                            <div className="mt-5">
                                <Disclosure title={t('pgEvTitle')} sub={String(news)}>
                                    <MacroEventsPanel p={data.macroEvents} ticker={row.ticker} sector={row.info?.sector} />
                                </Disclosure>
                            </div>
                        )}
                        {mode === 'verdict' && d && (
                            <div className="mt-5">
                                <Disclosure title={t('stOldVerdict')} sub={fill(t('stOldVerdictSub'), { d: d.date ?? DASH })}>
                                    {banners}
                                    <div className="mt-4">
                                        <StockLeft row={row} d={d} mode={mode} bundle={bundle} live={live} atVerdict={atVerdict} blocked={blocked} />
                                    </div>
                                </Disclosure>
                            </div>
                        )}
                        {report && <div className="mt-5"><RawReport q={report} /></div>}
                    </div>
                )}
            </div>
        </div>,
    );
}

/** The company's description, cut to its first lines until it is opened. */
function About({ text }: { text: string }) {
    const { t } = useLanguage();
    const [open, setOpen] = useState(false);
    return (
        <>
            <p className={clsx('text-[14px] leading-relaxed text-ink-2', !open && 'line-clamp-4')}>{text}</p>
            <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-1 text-[13px] text-accent hover:text-ink">{t(open ? 'uiLess' : 'navMore')}</button>
        </>
    );
}
