'use client';

// The Valuation tab for the AI's read, shown for a report that carries `decided`: the AI set each valuation input for the company, with a
// reason and exact quotes from the filings; code checked every quote and did the arithmetic. The forecast stands as a table; everything
// else the AI chose is there with its reason, behind a toggle; the notes are stamps, never a gate. Paper only. Mapping and formatting live
// in lib/desk/decidedText.ts.

import React, { useState } from 'react';
import clsx from 'clsx';
import { useLanguage } from '@/components/LanguageContext';
import type { DecidedRun, DecidedValuation } from '@/lib/data-service';
import { fmtMoney } from '@/lib/desk/format';
import { countryLine, ffoViews, forecastKeys, forecastRows, groupFlags, humanise, inputName, inputRows, isFinancialRun, lossLine, mergedAdjustments, mergedRisks, oldDefaultsValue, pct1, riskValue, runSeeds, situationItems, SUBJECT_WHAT, taxLine, yearsShape, type AdjustmentView, type FfoView, type ForecastRow, type NoteView, type SitItem } from '@/lib/desk/decidedText';
import { basedOn, newsCauses, runFacts, scenarioRows } from '@/lib/desk/reportFields';
import { fill } from '@/lib/desk/text';
import { modelName, type AiReport } from './QwenPanel';
import { Card, DASH, Disclosure, Quotes, Why, WhyButton } from './stockParts';

const money = (v: number | null | undefined) => (v == null ? DASH : fmtMoney(v));
const flat = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(flat) : v == null ? [] : [String(v)]);

/** Label and value, for the facts beside the forecast. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-baseline justify-between gap-4 border-b border-rule-10 py-2 last:border-0">
            <dt className="text-[13px] text-ink-2">{label}</dt>
            <dd className="text-right text-[14px] tabular-nums text-ink">{children}</dd>
        </div>
    );
}

/** One line of the forecast table; "why" opens its reasons and quotes under it. */
function ForecastLine({ x, years }: { x: ForecastRow; years: number }) {
    const { t } = useLanguage();
    const [open, setOpen] = useState(false);
    const cell = 'px-2 py-2.5 text-right tabular-nums';
    return (
        <>
            <tr className="border-t border-rule-10 align-baseline">
                <th scope="row" className="py-2.5 pr-3 text-left font-normal text-ink">
                    {t(x.label)}
                    {x.whys.length > 0 && <WhyButton open={open} onClick={() => setOpen(!open)} />}
                </th>
                {Array.from({ length: years }, (_, i) => <td key={i} className={cell}>{x.years[i] ?? DASH}</td>)}
                <td className={`${cell} font-semibold`}>{x.longRun}</td>
            </tr>
            {open && (
                <tr>
                    <td colSpan={years + 2} className="space-y-2 pb-3 text-[13px] leading-relaxed text-ink-2">
                        {x.whys.map((w, i) => <div key={i}><p>{w.text || DASH}</p><Quotes quotes={w.quotes} /></div>)}
                        {x.note && <p>{t('uiLongRun')}: {x.note}</p>}
                    </td>
                </tr>
            )}
        </>
    );
}

/** One run's forecast: a column a year, then the long run. */
function Forecast({ run }: { run: DecidedRun }) {
    const { t } = useLanguage();
    const rows = forecastRows(run);
    const years = Math.max(0, ...rows.map((x) => x.years.length));
    if (rows.length === 0) return null;
    return (
        <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-[14px]">
                <thead>
                    <tr className="text-[13px] text-ink-2">
                        <th scope="col" className="py-2 text-left font-normal"><span className="sr-only">{t('uiForecast')}</span></th>
                        {Array.from({ length: years }, (_, i) => <th key={i} scope="col" className="px-2 py-2 text-right font-normal">{fill(t('uiYear'), { n: i + 1 })}</th>)}
                        <th scope="col" className="px-2 py-2 text-right font-semibold text-ink">{t('uiLongRun')}</th>
                    </tr>
                </thead>
                <tbody>{rows.map((x) => <ForecastLine key={x.key} x={x} years={years} />)}</tbody>
            </table>
        </div>
    );
}

/** The Valuation tab for a value the AI's read gave: its forecast, what else it assumed, the risks, and how sure it is. */
export function DecidedSection({ q, d }: { q: AiReport; d: DecidedValuation }) {
    const { t } = useLanguage();
    const seeds = runSeeds(d);
    const runs = seeds.map((s) => d.runs[s]);
    const [pick, setPick] = useState(0);
    const at = Math.min(pick, runs.length - 1);
    const runNo = (i: number) => fill(t('dcRun'), { n: i + 1 });
    const word = (v: string | null | undefined) => (v === 'yes' ? t('dcYes') : v === 'no' ? t('dcNo') : v === 'unclear' ? t('dcMaybe') : v == null ? DASH : humanise(v));
    const conf = (v: string | null | undefined) => (v === 'low' ? t('dcConfLow') : v === 'medium' ? t('dcConfMedium') : v === 'high' ? t('dcConfHigh') : v ?? DASH);
    const old = oldDefaultsValue(d);
    const tax = taxLine(q);
    const loss = lossLine(q);
    const risks = mergedRisks(d).filter((x) => x.runs.some((y) => y.run === at));
    const g = groupFlags(d.flags ?? [], seeds);
    const adjustments = mergedAdjustments(d);
    const ffo = ffoViews(d);
    const unclearKey = isFinancialRun(runs[0]) ? 'dcUnclearFin' : 'dcUnclear';
    const scen = scenarioRows(d);
    const shown = forecastKeys(runs[at]);
    const others = inputRows(d).filter((x) => !shown.includes(x.key));
    const based = basedOn(q);
    const country = countryLine(q);
    const m = modelName(q);
    const pct = q.chance_above_price != null;   // the low and high are percentiles (v4.0), not the read's bear and bull
    const facts = runFacts(d);
    const causes = newsCauses(d);

    // "run 1", "run 2" or "both runs" for the runs that raised a note
    const runsText = (n: NoteView) => {
        const idx = n.occ.map((o) => o.run).filter((r): r is number => r != null);
        if (idx.length === 0) return '';
        return idx.length > 1 && idx.length === seeds.length ? t('dcRunsBoth') : idx.map((r) => fill(t('dcRunOne'), { n: r + 1 })).join(', ');
    };
    const yearsText = (years: number[]) => {
        const y = yearsShape(years);
        return y == null ? '' : y.kind === 'one' ? fill(t('dcYearOne'), { n: y.n }) : y.kind === 'span' ? fill(t('dcYearsSpan'), { a: y.a, b: y.b }) : fill(t('dcYearsList'), { list: y.list });
    };
    /** "years 1 to 5 (run 1) and years 1, 4 (run 2)", or "years 1 to 5 (both runs)" when the runs flagged the same years. */
    const whereText = (n: NoteView) => {
        const same = n.occ.length > 1 && n.occ.length === seeds.length && n.occ.every((o) => yearsText(o.years) === yearsText(n.occ[0].years));
        if (same) return `${yearsText(n.occ[0].years)} (${t('dcRunsBoth')})`;
        return n.occ.map((o) => `${yearsText(o.years)}${o.run == null ? '' : ` (${fill(t('dcRunOne'), { n: o.run + 1 })})`}`).join(` ${t('dcAnd')} `);
    };
    const noteText = (n: NoteView): React.ReactNode => {
        const dir = n.dir === 'below' ? t('dcBelow') : t('dcAbove');
        const mark = runsText(n) ? ` (${runsText(n)})` : '';
        switch (n.key) {
            case 'dcNoteYears': return fill(t('dcNoteYears'), { what: n.subject ? t(SUBJECT_WHAT[n.subject]) : DASH, where: whereText(n), dir, lo: n.lo ?? DASH, hi: n.hi ?? DASH });
            case 'dcNoteLong': return fill(t('dcNoteLong'), { what: n.subject ? t(SUBJECT_WHAT[n.subject]) : DASH, where: runsText(n), dir, lo: n.lo ?? DASH, hi: n.hi ?? DASH });
            case 'dcNoteFfoGap': return fill(t('dcNoteFfoGap'), { gap: n.vals?.[0] ?? DASH }) + mark;
            case 'dcNoteReturn': return fill(t('dcNoteReturn'), { a: n.vals?.[0] ?? DASH, b: n.vals?.[1] ?? DASH }) + mark;
            case 'dcNoteOrder': return fill(t('dcNoteOrder'), { a: n.vals?.[0] ?? DASH, b: n.vals?.[1] ?? DASH, c: n.vals?.[2] ?? DASH }) + mark;
            case null: return <>{n.detail}{mark}</>;
            default: return <>{t(n.key)}{mark}{n.detail && <span className="text-ink-3"> {n.detail}</span>}</>;
        }
    };

    const onRuns = (idx: number[]) => (idx.length > 1 && idx.length === seeds.length ? t('dcRunsBoth') : idx.map((r) => fill(t('dcRunOne'), { n: r + 1 })).join(', '));
    const adjText = (a: AdjustmentView) => {
        const key = a.kind === 'cash' ? 'dcAdjCash' : a.kind === 'charge' ? 'dcAdjCharge' : a.kind === 'gain' ? 'dcAdjGain' : 'dcAdjOther';
        return `${fill(t(key), { what: a.what || DASH, amount: a.amount })}${seeds.length > 1 && a.runs.length < seeds.length ? ` (${onRuns(a.runs)})` : ''}`;
    };
    const perShare = (v: string | null, per: boolean) => (v == null ? DASH : per ? fill(t('dcPerShare'), { v }) : v);
    const ffoText = (f: FfoView) => {
        const mark = seeds.length > 1 && f.runs.length < seeds.length ? ` (${onRuns(f.runs)})` : '';
        const rep = perShare(f.reported, f.perShare);
        if (f.status === 'compared') return fill(t('dcFfoCompared'), { rep, der: perShare(f.derived, f.perShare), gap: f.gap ?? DASH }) + mark;
        if (f.status === 'missing') return t('dcFfoMissing') + mark;
        if (f.status === 'not_derivable') return fill(t('dcFfoNotDerivable'), { rep }) + mark;
        return fill(t('dcFfoOther'), { status: humanise(f.raw) }) + mark;
    };
    const sitLine = (it: SitItem, i: number) => it.kind === 'word' ? (
        <p key={i} className="break-words">
            {it.label ? fill(t(it.label as Parameters<typeof t>[0]), { v: word(it.value) }) : `${it.name}: ${word(it.value)}`}
            {it.why && <span className="text-ink-2">. {it.why}</span>}
        </p>
    ) : (
        <p key={i} className="break-words">
            {(it.head || it.name) && <span className="text-ink-2">{it.head ? t(it.head as Parameters<typeof t>[0]) : it.name}: </span>}{it.text}
        </p>
    );
    const situation = situationItems(runs[at]);
    const ofRun = runs.length > 1 && <span className="text-[13px] text-ink-3">{runNo(at)}</span>;
    const inputLabel = (raw: string | undefined) => {
        const nm = inputName(raw);
        return nm ? fill(t(nm.key), { n: nm.n ?? '' }) : raw ? humanise(raw) : DASH;
    };

    return (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0 space-y-4">
                <ReportWarnings q={q} />
                <Card
                    title={t('uiForecast')}
                    more={runs.length > 1 && (
                        <span role="group" aria-label={t('uiForecast')} className="inline-flex rounded-ctl border border-rule-14 p-0.5">
                            {runs.map((_, i) => (
                                <button key={seeds[i]} type="button" aria-pressed={at === i} onClick={() => setPick(i)}
                                    className={clsx('rounded-ctl px-2.5 py-1 text-[13px]', at === i ? 'bg-page font-semibold text-ink' : 'text-ink-2 hover:text-ink')}>{runNo(i)}</button>
                            ))}
                        </span>
                    )}
                >
                    <p className="mb-2 text-[13px] text-ink-2">{fill(t('uiForecastSub'), { m })}</p>
                    <Forecast key={at} run={runs[at]} />
                    {others.length > 0 && (
                        <ul className="border-t border-rule-14">
                            {others.map((x) => (
                                <li key={`${x.key}${at}`} className="border-b border-rule-10 py-2.5 text-[14px] text-ink last:border-0 last:pb-0">
                                    <span className="float-right ml-4 px-2 font-semibold tabular-nums">{x.cells[at]}</span>
                                    {x.label ? t(x.label) : x.name}
                                    {(x.whys[at].text || x.whys[at].quotes.length > 0) && <Why><p>{x.whys[at].text || DASH}</p><Quotes quotes={x.whys[at].quotes} /></Why>}
                                </li>
                            ))}
                        </ul>
                    )}
                </Card>

                {risks.length > 0 && (
                    <Card title={t('dcRisks')} more={ofRun}>
                        <ul className="divide-y divide-rule-10 text-[14px] leading-relaxed text-ink">
                            {risks.map((x, i) => {
                                const y = x.runs.find((z) => z.run === at)!;
                                return (
                                    <li key={i} className="break-words py-2.5 first:pt-0 last:pb-0">
                                        {x.risk}
                                        <span className="block text-[13px] text-ink-3">{fill(t('uiRiskRun'), { input: inputLabel(y.input), v: riskValue(y.input, y.value) })}</span>
                                    </li>
                                );
                            })}
                        </ul>
                    </Card>
                )}

                {situation.length > 0 && (
                    <Card title={t('dcSituation')} more={ofRun}>
                        {(d.situation_unclear || g.situation) && <p className="mb-2 text-[13px] text-warn">{t(unclearKey)}</p>}
                        <div className="space-y-2 text-[14px] leading-relaxed text-ink">{situation.map(sitLine)}</div>
                    </Card>
                )}

                <Disclosure title={t('uiDetails')} sub={t('uiDetailsSub')}>
                    <div className="space-y-4 text-[13px] leading-relaxed text-ink-2">
                        {adjustments.length > 0 && (
                            <div>
                                <b className="font-semibold text-ink">{t('dcAdjTitle')}</b>
                                <ul className="mt-1 list-disc space-y-1 pl-5">
                                    {adjustments.map((x, i) => <li key={i} className="break-words">{adjText(x)}{x.quotes.length > 0 && <Why><Quotes quotes={x.quotes} /></Why>}</li>)}
                                </ul>
                            </div>
                        )}
                        {ffo.map((f, i) => <p key={i}>{ffoText(f)}</p>)}
                        <div>
                            <b className="font-semibold text-ink">{t('dcGap')}</b>
                            <p>{runs.map((x, i) => fill(t('dcConfLine'), { run: runNo(i), c: conf(x?.confidence) })).join(' · ')}</p>
                            {facts.map((f) => (
                                <React.Fragment key={f.run}>
                                    {(f.bear != null || f.base != null || f.bull != null) && <p>{fill(t(pct ? 'dcPctRunValues' : 'dcRunValues'), { run: runNo(f.run), bear: money(f.bear), base: money(f.base), bull: money(f.bull) })}</p>}
                                    {f.tvShare != null && <p>{fill(t('dcTvShare'), { run: runNo(f.run), share: pct1(f.tvShare) })}</p>}
                                    {f.kept != null && <p>{fill(t('dcPrior'), { run: runNo(f.run), kept: f.kept, dropped: f.dropped ?? 0 })}</p>}
                                </React.Fragment>
                            ))}
                            {g.quotes && <p>{fill(t('dcFlagQuotes'), { n: g.quotes.n, m: g.quotes.m })}</p>}
                            {pct && <p>{t('stPctNote')}</p>}
                        </div>
                        {scen.length > 0 && (
                            <div>
                                <b className="font-semibold text-ink">{t(pct ? 'dcOwnTitle' : 'dcScenTitle')}</b>
                                {scen.map((x, i) => (
                                    <p key={i} className="break-words">
                                        {fill(t('dcScenLine'), { scenario: x.scenario === 'bear' ? t(pct ? 'dcOwnLow' : 'dcCaseBear') : x.scenario === 'bull' ? t(pct ? 'dcOwnHigh' : 'dcCaseBull') : humanise(x.scenario),
                                                                 run: runNo(x.run), growth: x.growth, margin: x.margin, terminal: x.terminal })}
                                        {x.other && `; ${x.other}`}
                                    </p>
                                ))}
                            </div>
                        )}
                        {g.notes.length > 0 && (
                            <div>
                                <b className="font-semibold text-ink">{fill(t('dcNotes'), { n: g.notes.length })}</b>
                                <ul className="mt-1 list-disc space-y-1 pl-5">{g.notes.map((n, i) => <li key={i} className="break-words">{noteText(n)}</li>)}</ul>
                            </div>
                        )}
                        {causes.length > 0 && (
                            <div>
                                <b className="font-semibold text-ink">{t('dcNewsTitle')}</b>
                                <ul className="mt-1 list-disc space-y-1 pl-5">{causes.map((c, i) => <li key={i} className="break-words">{c}</li>)}</ul>
                            </div>
                        )}
                        {tax && <p>{fill(t('dcTax'), tax)}{q.verdict_differs_at_alt_tax_rate != null && ` ${t(q.verdict_differs_at_alt_tax_rate ? 'dcTaxVerdictDiff' : 'dcTaxVerdictSame')}`}</p>}
                        {loss && <p>{fill(t('dcLoss'), { label: loss.label })}{loss.explanation && ` — ${loss.explanation}`}</p>}
                        {country && (
                            <p>{country.points === null ? t('pgGcCountryNone') : fill(t(country.basis === 'assets' ? 'pgGcCountryAssets' : country.basis === 'work_done' ? 'pgGcCountryWork' : 'pgGcCountry'), { p: country.points, places: country.places })}</p>
                        )}
                        {old != null && <p>{fill(t('dcOldDefaults'), { v: money(old) })}</p>}
                        {q.interest_from_filing && <p>{fill(t('pgGcInterest'), { status: (q.interest_from_filing.status ?? DASH).replace(/_/g, ' '), why: q.interest_from_filing.why ?? '' })}</p>}
                        {flat(q.release_truncated).length > 0 && <p>{fill(t('pgGcTrunc'), { list: flat(q.release_truncated).join(', ') })}</p>}
                        {q.news_read && 'rows' in q.news_read && (
                            <p>{fill(t('pgNwRead'), { n: String((q.news_read as { rows?: number }).rows ?? 0), left: String((q.news_read as { rows_left_out?: number }).rows_left_out ?? 0) })}</p>
                        )}
                        {q.share_unit_note && <p>{q.share_unit_note}</p>}
                    </div>
                </Disclosure>
            </div>

            <div className="min-w-0 space-y-4">
                <Card title={t('uiHowValued')}>
                    <dl>
                        <Fact label={t('stOurs')}><b className="font-semibold">{money(q.value_base)}</b></Fact>
                        {q.value_bear != null && q.value_bull != null && <Fact label={t(pct ? 'uiMiddleHalf' : 'uiBearBull')}>{money(q.value_bear)} – {money(q.value_bull)}</Fact>}
                        {(q.stress_value != null || q.stress_missing) && q.stress_missing !== 'old' && (
                            <Fact label={t('uiStress')}>
                                {q.stress_value != null ? money(q.stress_value) : t(q.stress_missing === 'kind' ? 'uiStressKind' : 'uiStressThin')}
                                <Why label={t('uiStressWhat')}><p className="text-left">{t('uiStressNote')}</p></Why>
                            </Fact>
                        )}
                        {q.ke != null && <Fact label={t('uiKe')}>{pct1(q.ke)}</Fact>}
                        <Fact label={t('uiRunGap')}>{pct1(d.run_gap)}</Fact>
                        <Fact label={t('uiReadBy')}>{m}, {q.date.slice(0, 10)}</Fact>
                        {based && <Fact label={t('uiBasedOn')}>{fill(t('uiForm'), based)}</Fact>}
                    </dl>
                    <p className="mt-3 text-[12px] leading-relaxed text-ink-3">{fill(t('pgGcNote'), { m })}</p>
                </Card>
            </div>
        </div>
    );
}

/** What stands against taking the value at its word: an offer, a review, unconfirmed press reports in it. */
export function ReportWarnings({ q }: { q: AiReport }) {
    const { t } = useLanguage();
    const inputs = q.news_read?.in_value?.inputs ?? [];
    const lines = [
        q.pending_offer?.claim && fill(t('pgGcOffer'), { date: q.pending_offer.date ?? DASH, claim: q.pending_offer.claim }),
        q.under_review && fill(t(q.under_review.id.startsWith('event:') ? 'pgNwExpected' : 'pgNwReview'), { date: q.under_review.since, why: q.under_review.why }),
        inputs.length > 0 && fill(t('pgNwInValue'), { inputs: inputs.map(humanise).join(', ') }),
    ].filter((x): x is string => typeof x === 'string');
    if (lines.length === 0) return null;
    return <>{lines.map((x) => <p key={x} className="rounded-card border border-warn px-4 py-3 text-[14px] leading-relaxed text-ink">{x}</p>)}</>;
}
