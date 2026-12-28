'use client';

// The AI's report on a company (gemini_c_reports) as the stock page's tabs show it: the hook that loads it once, the
// analysis by topic, the news since, and the whole raw report. The valuation is DecidedSection.tsx. Shown as it is: a
// claim the filings do not confirm is marked, never hidden (annotate, never silently gate). Paper only.

import React, { useEffect, useState } from 'react';
import clsx from 'clsx';
import { useLanguage } from '@/components/LanguageContext';
import { fetchGeminiCReport, type NewsWarning, type QwenClaim, type QwenReport } from '@/lib/data-service';
import { fill } from '@/lib/desk/text';
import { Disclosure, Why } from './stockParts';

const TASKS = [
    ['business_model', 'pgQwTaskBusiness'], ['growth_thesis', 'pgQwTaskGrowth'], ['competitive_position', 'pgQwTaskCompetition'], ['financial_health', 'pgQwTaskHealth'],
    ['risks', 'pgQwTaskRisks'], ['material_events', 'pgQwTaskEvents'], ['thesis_change', 'pgQwTaskChange'], ['unresolved_questions', 'pgQwTaskOpen'],
] as const;

/** Report fields the page reads that the shared QwenReport type does not name (lib/desk/reportFields.ts places every field). */
export type AiReport = QwenReport & {
    verdict?: string; verdict_reason?: string; model?: string; ke?: number | null;
    based_on?: { form?: string | null; period?: string | null; accepted_utc?: string | null } | null;
    pending_offer?: { claim?: string | null; date?: string | null } | null;
    release_truncated?: unknown[] | null;
    interest_from_filing?: { status?: string | null; why?: string | null } | null;
    verdict_differs_at_alt_tax_rate?: boolean | null;
};

/** The gemini_c files hold more than one model's reads; the report says which. */
export const modelName = (q: AiReport): string => ((q.model ?? '').includes('sonnet') ? 'Claude Sonnet' : (q.model ?? '').includes('claude') ? 'Claude Opus' : 'Gemini');

/** The ticker's report; undefined while loading, null when there is none. */
export function useAiReport(ticker: string, has: boolean): AiReport | null | undefined {
    const [q, setQ] = useState<AiReport | null | undefined>(undefined);
    useEffect(() => {
        let alive = true;
        setQ(has ? undefined : null);
        if (has) fetchGeminiCReport(ticker).then((r) => { if (alive) setQ(r); });
        return () => { alive = false; };
    }, [ticker, has]);
    return q;
}

const FIRST_CLAIMS = 6;

/** The analysis, one topic at a time: the topics on the left (a row on a phone), the picked one's statements beside them. */
export function AiAnalysis({ q }: { q: AiReport }) {
    const { t } = useLanguage();
    const m = modelName(q);
    const unknowns = q.valuation?.unknowns ?? [];
    const topics = [
        ...TASKS.filter(([k]) => (q.tasks[k] ?? []).length > 0).map(([k, label]) => ({ k: k as string, name: t(label), claims: q.tasks[k] })),
        ...(unknowns.length > 0 ? [{ k: 'unknowns', name: fill(t('pgGcUnknowns'), { m }), claims: unknowns.map((u) => ({ claim: u, support: 'supported' } as QwenClaim)) }] : []),
    ];
    const [pick, setPick] = useState(0);
    const [all, setAll] = useState(false);
    const topic = topics[Math.min(pick, topics.length - 1)];
    if (!topic) return <p className="text-[14px] text-ink-2">{t('stNoTabs')}</p>;
    const claims = all ? topic.claims : topic.claims.slice(0, FIRST_CLAIMS);
    return (
        <>
            <div className="grid min-w-0 gap-x-8 gap-y-4 lg:grid-cols-[220px_minmax(0,1fr)]">
                <div role="group" aria-label={t('uiTabAnalysis')} className="no-scrollbar flex gap-1 overflow-x-auto lg:flex-col">
                    {topics.map((x, i) => (
                        <button key={x.k} type="button" aria-pressed={x === topic} onClick={() => { setPick(i); setAll(false); }}
                            className={clsx('flex shrink-0 items-baseline justify-between gap-3 rounded-ctl px-3 py-2 text-left text-[14px]', x === topic ? 'bg-page font-semibold text-ink' : 'text-ink-2 hover:bg-hover')}>
                            {x.name} <span className="text-[12px] font-normal text-off">{x.claims.length}</span>
                        </button>
                    ))}
                </div>
                <div className="min-w-0 max-w-[820px]">
                    <h2 className="text-[16px] font-semibold text-ink">{topic.name}</h2>
                    <ul className="mt-1 divide-y divide-rule-10 text-[14px] leading-relaxed text-ink">
                        {claims.map((c, j) => (
                            <li key={`${topic.k}${j}`} className="break-words py-2.5">
                                {c.claim}
                                {c.support !== 'supported' && <span className="text-[13px] text-warn"> ({t('pgQwUnsupported')})</span>}
                                {((c.quotes ?? []).length > 0 || c.basis || (c.facts ?? []).length > 0) && (
                                    <Why label={t('uiSource')} quiet>
                                        {(c.quotes ?? []).map((x, n) => <blockquote key={n} className="mt-1 border-l-2 border-rule-18 pl-3 text-ink-3">{x}</blockquote>)}
                                        {(c.basis || (c.facts ?? []).length > 0) && <p className="mt-1 text-[12px] text-ink-3">{fill(t('pgQwBasis'), { basis: c.basis ?? (c.facts ?? []).join(', ') })}</p>}
                                    </Why>
                                )}
                            </li>
                        ))}
                    </ul>
                    {!all && topic.claims.length > FIRST_CLAIMS && (
                        <button type="button" onClick={() => setAll(true)} className="mt-1 text-[14px] font-semibold text-accent hover:text-ink">{fill(t('uiShowAll'), { n: topic.claims.length })}</button>
                    )}
                </div>
            </div>
            <p className="mt-6 text-[12px] text-ink-3">{fill(t('uiAnalysisSub'), { m, d: q.date.slice(0, 10), n: q.claims ?? 0, ok: q.claims_supported ?? 0 })}</p>
        </>
    );
}

/** One news line: the day, the headline, how it bears on the stock; the analysis point it touches is behind a toggle. */
export function NewsItem({ w, brief = false }: { w: NewsWarning; brief?: boolean }) {
    const { t } = useLanguage();
    return (
        <li className="py-3 first:pt-0">
            <p className="text-[12px] text-ink-3">
                {w.day}
                {w.serious && <span className="ml-2 font-semibold text-warn">{t('uiSerious')}</span>}
                {!brief && w.outlets > 1 && <span className="ml-2">{fill(t('pgNwOutlets'), { n: String(w.outlets) })}</span>}
            </p>
            <a href={w.url} target="_blank" rel="noopener noreferrer" className="text-[14px] font-semibold leading-snug text-ink hover:text-accent">{w.headline}</a>
            {!brief && (
                <div className="mt-0.5 text-[14px] leading-relaxed text-ink-2">
                    {w.why}
                    {w.new_matter ? <span className="text-ink-3"> ({t('pgNwNew')})</span>
                        : w.touches.length > 0 && <Why label={t('uiTouches')} quiet>{w.touches.slice(0, 2).map((p) => <p key={p.id} className="mt-1">{p.claim}</p>)}</Why>}
                </div>
            )}
        </li>
    );
}

const FIRST_NEWS = 12;

export function AiNews({ q }: { q: AiReport }) {
    const { t } = useLanguage();
    const [all, setAll] = useState(false);
    const news = q.news ?? [];
    if (news.length === 0) return <p className="text-[14px] text-ink-2">{t('uiNoNews')}</p>;
    return (
        <div className="max-w-[820px]">
            <ul className="divide-y divide-rule-10">{(all ? news : news.slice(0, FIRST_NEWS)).map((w) => <NewsItem key={w.id} w={w} />)}</ul>
            {!all && news.length > FIRST_NEWS && (
                <button type="button" onClick={() => setAll(true)} className="mt-2 text-[14px] font-semibold text-accent hover:text-ink">{fill(t('uiShowAll'), { n: news.length })}</button>
            )}
            <p className="mt-3 text-[12px] text-ink-3">{t('pgNwNote')}</p>
        </div>
    );
}

export function RawReport({ q }: { q: AiReport }) {
    const { t } = useLanguage();
    return (
        <Disclosure title={t('uiRaw')} sub={fill(t('pgQwAsOf'), { date: q.date.slice(0, 10), source: q.source })}>
            <pre className="scroll-dark wrap-anywhere max-h-[520px] min-w-0 overflow-auto whitespace-pre-wrap rounded-ctl border border-rule-14 bg-page px-4 py-3.5 text-[12px] leading-[1.6] text-ink-q">
                {JSON.stringify(q, null, 2)}
            </pre>
        </Disclosure>
    );
}
