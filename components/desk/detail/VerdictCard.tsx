'use client';

// The top card of the stock page: the label (lib/desk/yardstick.ts `valueLabel`), three figures side by side (the price,
// our value, the analysts' target), one range graphic on a shared scale, one sentence that says why the label, and the
// warnings the source already produced. Every number names where it comes from and when. Paper only.

import React from 'react';
import { useLanguage } from '@/components/LanguageContext';
import type { GeminiCRow, OpusVerdict } from '@/lib/data-service';
import { aiVerdict, type AiSource } from '@/lib/desk/aiVerdict';
import { notReadAgain } from '@/lib/desk/doors';
import { fmtMoney } from '@/lib/desk/format';
import { labelWhy } from '@/lib/desk/labelText';
import { opusMoney, opusNoCallText } from '@/lib/desk/opusText';
import { plainNoValueReason } from '@/lib/desk/qwenText';
import { fill } from '@/lib/desk/text';
import { ourValue, RUNS_APART_SHOWN, runsApart, stripPos, stripScale, upside, valueLabel, type AnalystTarget, type StripScale } from '@/lib/desk/yardstick';
import { LabelChip } from '../rankings/DeskParts';
import { Up } from '../rankings/ListRow';
import { DASH } from './stockParts';

type T = ReturnType<typeof useLanguage>['t'];

const SRC_KEY = { gemini: 'gcSrcGemini', opus: 'gcSrcOpus', sonnet: 'gcSrcSonnet' } as const;

/** The valuation's source in words: "Claude Sonnet" or "Claude quick valuation". */
const sourceName = (t: T, s: AiSource) => (s === 'claude' ? t('stTabClaude') : t(SRC_KEY[s]));

/** What the low and high of our range are, for the line under the graphic. */
const RANGE_KEY = { percentiles: 'uiRangePct', scenarios: 'uiRangeScen', range: 'uiRangeClaude', runs: 'uiRangeRuns' } as const;

function Figure({ label, value, up, far, note }: { label: string; value: string; up?: number | null; far?: boolean; note?: string }) {
    return (
        <div className="min-w-0">
            <p className="text-[13px] text-ink-2">{label}</p>
            <p className="mt-0.5 text-[20px] font-bold leading-tight tabular-nums text-ink sm:text-[26px]">{value}</p>
            {up !== undefined && <p className="text-[14px] tabular-nums"><Up u={up} far={far} /></p>}
            {note && <p className="text-[12px] text-ink-3">{note}</p>}
        </div>
    );
}

/** One bar of the range graphic, on the scale it shares with the price line. */
function RangeRow({ label, low, high, mark, scale, price, strong, text }: {
    label: string; low: number; high: number; mark: number; scale: StripScale; price: number | null; strong: boolean; text: string;
}) {
    const at = (v: number) => `${stripPos(v, scale)}%`;
    return (
        <>
            <span className="text-[13px] text-ink-2">{label}</span>
            <span aria-hidden className="relative block h-9">
                <span className={`absolute top-1/2 -translate-y-1/2 rounded-pill ${strong ? 'h-3 bg-accent opacity-30' : 'h-1.5 bg-track-18'}`} style={{ left: at(low), width: `max(4px, ${stripPos(high, scale) - stripPos(low, scale)}%)` }} />
                <span className={`absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-pill border-2 border-surface ${strong ? 'bg-accent' : 'bg-ink-3'}`} style={{ left: at(mark) }} />
                {price != null && <span className="absolute inset-y-0 border-l-2 border-ink" style={{ left: at(price) }} />}
            </span>
            <span className="text-right text-[13px] tabular-nums text-ink-2">{text}</span>
        </>
    );
}

export function VerdictCard({ geminiC, opus, live, target, doors }: {
    geminiC: GeminiCRow | undefined;
    opus: OpusVerdict | undefined;
    live: number | null;
    target: AnalystTarget | null;
    /** The screen's doors that list the name; a Trend leader name is no longer read again and says so. */
    doors: string[] | null | undefined;
}) {
    const { t } = useLanguage();
    const ai = aiVerdict({ geminiC, opus });
    const read = ai != null && ai.source !== 'claude';
    const ours = ourValue({ geminiC, opus });
    const label = valueLabel({ geminiC, opus }, live);
    const date = !ai ? null : read ? geminiC?.date.slice(0, 10) : (opus?.review?.checked_on ?? opus?.captured_at?.slice(0, 10) ?? opus?.price_date);
    const noValueWhy = !ai ? t('stWhyNoAi')
        : read ? (plainNoValueReason(geminiC?.no_value_reason) ?? plainNoValueReason(geminiC?.verdict_reason))
            : opusNoCallText(t, opus?.no_call_reason);
    const reason = label && labelWhy(t, { geminiC, opus }, label);

    const m = ai && ai.source !== 'claude' ? t(SRC_KEY[ai.source]) : '';
    const warnings: string[] = [];
    const shown = read && ours != null && geminiC?.valued;      // notes on a value only beside one: a value held back after a deal had them too
    if (shown && geminiC.far_from_price) warnings.push(t('pgQwFar'));
    const apart = shown ? runsApart(geminiC.seed_base) : null;
    if (apart != null && apart > RUNS_APART_SHOWN) warnings.push(fill(t('pgGcSeeds'), { m, x: `${Math.round(apart * 100)}%` }));
    if (shown && geminiC.verdict_depends_on_rate) warnings.push(t('pgGcRate'));
    if (ai?.source === 'claude' && opus?.sensitivity && !opus.sensitivity.holds_across_band) warnings.push(t('opRateShifts'));
    if (geminiC?.family === 'commodity' && !geminiC?.decided && ours?.kind === 'scenarios') warnings.push(t('stCyclical'));
    if (notReadAgain(doors, ai?.verdict)) warnings.push(t(ai ? 'stNotReadAgain' : 'stNotRead'));

    const cur = target?.currency ?? 'USD';
    const same = target?.comparable ? target : null;
    const range = (lo: number, hi: number, c: string | null) => `${opusMoney(lo, c, lo >= 100 ? 0 : 2)} – ${opusMoney(hi, c, hi >= 100 ? 0 : 2)}`;
    const oursRange = ours && ours.low != null && ours.high != null ? { low: ours.low, high: ours.high } : null;
    const targetRange = same && same.low != null && same.high != null ? { low: same.low, high: same.high } : null;
    const scale = oursRange || targetRange ? stripScale([live, ours?.base, ours?.low, ours?.high, same?.mean, same?.low, same?.high]) : null;

    return (
        <section className="min-w-0 rounded-card border border-rule-14 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <LabelChip label={label?.label ?? 'not_valued'} large />
                {ai && <span className="text-[12px] text-ink-3">{fill(t('stSrcDate'), { src: sourceName(t, ai.source), d: date ?? t('stDateUnknown') })}</span>}
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3">
                <Figure label={t('stPrice')} value={live != null ? fmtMoney(live) : DASH} />
                <Figure label={t('stOurs')} value={ours ? opusMoney(ours.base, ours.currency) : DASH} up={ours ? upside(ours.base, live) : undefined} far={ours?.far} note={ours ? t('uiVsPrice') : undefined} />
                <Figure
                    label={t('stAnalysts')} value={target ? opusMoney(target.mean, cur) : DASH} up={same ? upside(same.mean, live) : undefined}
                    note={!target ? t('uiNoTarget') : same ? t('uiVsPrice') : t('stAnOtherCur')}
                />
            </div>

            {reason ? <p className="mt-4 text-[15px] leading-relaxed text-ink">{reason}</p>
                : !ours && <p className="mt-4 text-[15px] leading-relaxed text-ink">{fill(t('stNoValue'), { reason: noValueWhy ?? t('stWhyNoReason') })}</p>}

            {scale && (
                <div className="mt-3 border-t border-rule-10 pt-3">
                    <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3">
                        {ours && oursRange && <RangeRow label={t('stOurs')} low={oursRange.low} high={oursRange.high} mark={ours.base} scale={scale} price={live} strong text={range(oursRange.low, oursRange.high, ours.currency)} />}
                        {same && targetRange && <RangeRow label={t('uiAnalysts')} low={targetRange.low} high={targetRange.high} mark={same.mean} scale={scale} price={live} strong={false} text={range(targetRange.low, targetRange.high, cur)} />}
                    </div>
                    <p className="mt-1.5 text-[12px] text-ink-3">
                        {t('uiRangeLine')}{ours && oursRange && ` ${t(RANGE_KEY[ours.kind])}`}{targetRange && target && ` ${fill(t('uiRangeAn'), { src: target.source ?? t('stYahoo'), d: target.asOf ?? t('stDateUnknown') })}`}
                    </p>
                </div>
            )}
            {warnings.map((x) => <p key={x} className="mt-2 text-[13px] leading-relaxed text-warn">{x}</p>)}
        </section>
    );
}
