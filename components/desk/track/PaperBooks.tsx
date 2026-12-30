'use client';

// The paper books in one table: the AI book (ai_book, when present), the AI book under the real-money limits, the code
// baseline (rn_v4, when present), Control (equal) and My book.
// Operator 2026-11-30: the old AI book (rn_depth), the Claude watch list (rn_opus_watch) and Equal + risk dial (equal_dial)
// are not shown. CAGR and Sharpe stay hidden until a book has MIN_OBS_FOR_RATIOS observations.

import React, { useState } from 'react';
import clsx from 'clsx';
import { WhyButton } from '../detail/stockParts';
import { useLanguage } from '@/components/LanguageContext';
import { recentErrorAlerts } from '@/lib/desk/health';
import { fill } from '@/lib/desk/text';
import {
    bookStart, bookStats, fmtPlainPct, fmtPt, fmtRet, ratiosMeaningful, toneClass,
    type BookStats, type LedgerBook,
} from '@/lib/desk/trackBooks';

const NUM = 'whitespace-nowrap px-2 py-3 text-right align-top tabular-nums';

function BookRow({ title, note, rules, since, s, empty }: {
    title: string;
    note?: string;
    /** The book's full rules, opened on request. */
    rules?: string;
    since?: string | null;
    s: BookStats | null;
    /** What to say in place of the figures when there are none. */
    empty?: string;
}) {
    const { t } = useLanguage();
    const [open, setOpen] = useState(false);
    const ratios = s && ratiosMeaningful(s.observations)
        ? `${t('trkCagr')} ${fmtRet(s.cagr)} · ${t('trkSharpe')} ${s.sharpe != null ? s.sharpe.toFixed(2) : '—'} · ${fill(t('trkObs'), { n: s.observations ?? '—' })}`
        : null;
    return (
        <tr className="border-t border-rule-10 text-[14px] text-ink">
            <th scope="row" className="min-w-[200px] py-3 pr-3 text-left align-top font-normal">
                <span className="font-semibold">{title}</span>
                {since && <span className="ml-2 text-[12px] text-off">{fill(t('trkSince'), { date: since })}</span>}
                <span className="block max-w-[46ch] text-[13px] leading-snug text-ink-2">
                    {note}
                    {(rules || ratios) && <WhyButton open={open} onClick={() => setOpen(!open)} label={t('uiRules')} quiet />}
                </span>
                {open && (
                    <span className="mt-1 block max-w-[60ch] text-[13px] leading-relaxed text-ink-3">
                        {rules}
                        {ratios && <span className="block">{ratios}</span>}
                    </span>
                )}
            </th>
            {s ? (
                <>
                    <td className={clsx(NUM, 'font-semibold', toneClass(s.returnPct))}>{fmtRet(s.returnPct)}</td>
                    <td className={clsx(NUM, toneClass(s.excessQqq))}>{fmtPt(s.excessQqq)}</td>
                    <td className={clsx(NUM, toneClass(s.maxDrawdown))}>{fmtRet(s.maxDrawdown, 1)}</td>
                    <td className={NUM}>
                        {fmtPlainPct(s.winRate)}
                        {s.closedTrades != null && <span className="block text-[12px] text-off">{fill(t('trkOfClosed'), { n: s.closedTrades })}</span>}
                    </td>
                    <td className={NUM}>{s.openPositions ?? '—'}</td>
                    <td className={NUM}>{s.observations ?? '—'}</td>
                </>
            ) : <td colSpan={6} className="px-2 py-3 text-right align-top text-[13px] text-ink-2">{empty ?? '—'}</td>}
        </tr>
    );
}

export function PaperBooks({ ledgers, loggedIn }: {
    ledgers: { alerts?: { date?: string | null; detail?: string | null; severity?: string | null }[] | null; ledgers?: Record<string, LedgerBook | undefined> };
    loggedIn: boolean;
}) {
    const { t } = useLanguage();
    const books = ledgers.ledgers ?? {};
    const aiBook = bookStats(books.ai_book);     // operator 2026-11-27: every BUY stock, equal weight; absent until its first run
    const limits = bookStats(books.ai_book_limits);   // operator 2026-12-25: the AI book under the limits set for real money, paper only; absent until its first run
    const conviction = bookStats(books.ai_book_conviction);   // operator 2026-12-31: portfolioized AI book (tiered 2.5-6% weights, hold band, hysteresis), paper only; absent until its first run
    const v4 = bookStats(books.rn_v4);           // engine v2.1, paper-only, experimental and unpromoted (failed gate 2b); absent until its first run
    // Newest first; error-severity alerts from the last 7 days only (older ones are history).
    const alerts = recentErrorAlerts(ledgers.alerts, Date.now()).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));

    return (
        <section className="mt-6 min-w-0">
            <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] border-collapse">
                    <thead>
                        <tr className="text-[13px] text-ink-2">
                            <th scope="col" className="pb-2 text-left font-normal">{t('trkBooksTitle')}</th>
                            {[t('trkReturn'), fill(t('trkVsBench'), { bench: 'QQQ' }), t('trkMaxDd'), t('trkWinRate'), t('trkOpen'), t('uiTradingDays')].map((h) => (
                                <th key={h} scope="col" className="whitespace-nowrap px-2 pb-2 text-right font-normal">{h}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {aiBook && <BookRow title={t('trkAiBookTitle')} note={t('trkAiBookNote')} since={bookStart(books.ai_book)} s={aiBook} />}
                        {limits && <BookRow title={t('trkAiLimitsTitle')} note={t('uiLimitsNote')} rules={t('trkAiLimitsNote')} since={bookStart(books.ai_book_limits)} s={limits} />}
                        {conviction && <BookRow title={t('trkAiConvictionTitle')} note={t('uiConvictionNote')} rules={t('trkAiConvictionNote')} since={bookStart(books.ai_book_conviction)} s={conviction} />}
                        {v4 && <BookRow title={t('uiBaseline')} note={t('uiBaselineNote')} rules={t('trkV4Note')} since={bookStart(books.rn_v4)} s={v4} />}
                        <BookRow title={t('trkControl')} note={t('trkControlNote')} since={bookStart(books.equal)} s={bookStats(books.equal)} />
                        <BookRow title={t('trkMyBook')} note={t('trkMyBookNote')} s={loggedIn ? bookStats(books.mine) : null} empty={t(loggedIn ? 'trkMyBookEmpty' : 'uiMyBookOut')} />
                    </tbody>
                </table>
            </div>
            {alerts.length > 0 && (
                <p className="mt-3 text-[12px] text-warn">
                    {fill(t('trkAlertLine'), { date: alerts[0].date ?? '—', detail: alerts[0].detail ?? '' })}
                </p>
            )}
        </section>
    );
}
