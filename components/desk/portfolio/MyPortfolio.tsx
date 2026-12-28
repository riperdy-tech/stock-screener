'use client';

// My Portfolio: the reader's actual holdings, stored in this browser, each beside the Desk's own figures (price, our
// value, the label). Saving a snapshot (Supabase, RLS-scoped) is what makes the private `mine` ledger on the Track
// record page possible.

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { supabase } from '@/lib/supabase';
import { Micro } from '../primitives';
import { LabelChip } from '../rankings/DeskParts';
import { Up, useRow, type TargetSources } from '../rankings/ListRow';
import {
    aiBookHoldings, loadPortfolio, parseBulkPortfolio, savePortfolio, SECTOR_LIMIT_PCT, type Holding,
} from '@/lib/desk/portfolio';
import type { DeskRow } from '@/lib/desk/rankings';
import { stockHref } from '@/lib/desk/stockPage';
import { livePrice } from '@/lib/desk/rowText';
import { fill } from '@/lib/desk/text';
import { valueLabel } from '@/lib/desk/yardstick';
import { useLanguage } from '@/components/LanguageContext';

interface Props {
    rows: DeskRow[];
    sources: TargetSources;
    ledgers: unknown;
    user: any;
    onRequireLogin: () => void;
}

const CELL = 'px-2 py-2.5';
const NUM = `${CELL} text-right tabular-nums whitespace-nowrap`;

interface Held extends Holding { wt: number; row?: DeskRow }

/** What the Desk shows for a holding it covers. */
function DeskCells({ row, sources }: { row: DeskRow; sources: TargetSources }) {
    const x = useRow(row, sources);
    return (
        <>
            <td className={clsx(NUM, 'hidden sm:table-cell')}>{x.price}</td>
            <td className={clsx(NUM, 'hidden sm:table-cell')}>{x.ours}</td>
            <td className={NUM}><Up u={x.f.up} far={x.f.ours?.far} /></td>
            <td className={clsx(CELL, 'hidden sm:table-cell')}><LabelChip label={x.label} />{x.note && <span className="block text-[12px] text-warn">{x.note}</span>}</td>
        </>
    );
}

function HoldingRow({ h, sources, onRemove }: { h: Held; sources: TargetSources; onRemove: () => void }) {
    const { t } = useLanguage();
    return (
        <tr className="border-t border-rule-10">
            <td className={clsx(CELL, 'min-w-0 pl-0')}>
                {h.row ? <Link href={stockHref(h.ticker, '/?tab=portfolio')} className="font-semibold text-accent hover:text-ink">{h.ticker}</Link> : <span className="font-semibold">{h.ticker}</span>}
                <span className="block max-w-[18ch] truncate text-[13px] text-ink-2 sm:max-w-[40ch]">{h.row?.info?.name}</span>
                {h.row && <span className="mt-1 block sm:hidden"><LabelChip label={valueLabel(h.row, livePrice(h.row))?.label ?? 'not_valued'} /></span>}
            </td>
            <td className={NUM}>${h.value.toLocaleString()}<span className="block text-[13px] text-ink-2">{h.wt.toFixed(0)}%</span></td>
            {h.row ? <DeskCells row={h.row} sources={sources} /> : (
                <>
                    <td className="hidden sm:table-cell" /><td className="hidden sm:table-cell" />
                    <td className={clsx(NUM, 'text-[13px] text-off')}>{t('stNoCoverage')}</td>
                    <td className="hidden sm:table-cell" />
                </>
            )}
            <td className="py-2.5 pl-2 text-right">
                <button type="button" onClick={onRemove} className="text-[13px] text-off hover:text-neg" aria-label={fill(t('pfRemove'), { ticker: h.ticker })}>✕</button>
            </td>
        </tr>
    );
}

export function MyPortfolio({ rows: deskRows, sources, ledgers, user, onRequireLogin }: Props) {
    const { t } = useLanguage();
    const [holdings, setHoldings] = useState<Holding[]>([]);
    const [cash, setCash] = useState(0);
    const [newTicker, setNewTicker] = useState('');
    const [newValue, setNewValue] = useState('');
    const [loaded, setLoaded] = useState(false);
    const [saveStatus, setSaveStatus] = useState<string | null>(null);
    const [showBulk, setShowBulk] = useState(false);
    const [bulkText, setBulkText] = useState('');
    const [bulkStatus, setBulkStatus] = useState<string | null>(null);

    useEffect(() => {
        const p = loadPortfolio();
        setHoldings(p.holdings);
        setCash(p.cash);
        setLoaded(true);
    }, []);

    useEffect(() => { if (loaded) savePortfolio(holdings, cash); }, [holdings, cash, loaded]);

    const importBulk = (replace: boolean) => {
        const { holdings: parsed, cash: parsedCash, skipped } = parseBulkPortfolio(bulkText);
        if (parsed.length === 0 && parsedCash === null) {
            setBulkStatus('Nothing parseable found — expected lines like "AAPL 12500".');
            return;
        }
        setHoldings((prev) => {
            if (replace) return parsed;
            const merged = [...prev];
            for (const p of parsed) {
                const i = merged.findIndex((h) => h.ticker === p.ticker);
                if (i >= 0) merged[i] = p; else merged.push(p);
            }
            return merged;
        });
        if (parsedCash !== null) setCash(parsedCash);
        setBulkStatus(
            `${replace ? 'Replaced with' : 'Imported'} ${parsed.length} position${parsed.length === 1 ? '' : 's'}`
            + `${parsedCash !== null ? ` + cash $${parsedCash.toLocaleString()}` : ''}`
            + `${skipped.length ? ` · skipped ${skipped.length}: ${skipped.slice(0, 3).join(', ')}` : ''}`,
        );
    };

    const saveSnapshot = async () => {
        if (!user) { onRequireLogin(); return; }
        if (!supabase) { setSaveStatus('cloud storage unavailable'); return; }
        const clean = holdings.filter((h) => h.value > 0);
        setSaveStatus('saving…');
        // RLS scopes this upsert to the logged-in user (user_id = auth.uid()).
        const { error } = await supabase.from('my_portfolio').upsert({
            user_id: user.id,
            holdings: clean,
            cash: Number.isFinite(cash) && cash >= 0 ? cash : 0,
            saved_at: new Date().toISOString(),
        });
        if (error) {
            setSaveStatus(`failed: ${error.message}`);
            setTimeout(() => setSaveStatus(null), 6000);
            return;
        }
        // Fire the Update Mine Ledger workflow so the ledger refreshes without a
        // trip to the Actions tab. ~1 min; the daily chain is the fallback.
        const { data: sess } = await supabase.auth.getSession();
        const accessToken: string | undefined = sess?.session?.access_token;
        if (!accessToken) {
            setSaveStatus('saved ✓ — no session, ledger refresh not started; run Update Mine Ledger manually');
            setTimeout(() => setSaveStatus(null), 9000);
            return;
        }
        setSaveStatus('saved ✓ — starting ledger refresh…');
        try {
            const r = await fetch('/api/refresh-mine', {
                method: 'POST',
                headers: { Authorization: `Bearer ${accessToken}` },
            });
            const d = await r.json();
            setSaveStatus(d?.ok
                ? 'saved ✓ — ledger updating (~1 min), then refresh this page'
                : `saved ✓ — auto-refresh failed (${d?.error || r.status}); run Update Mine Ledger manually`);
        } catch {
            setSaveStatus('saved ✓ — auto-refresh unreachable; run Update Mine Ledger manually');
        }
        setTimeout(() => setSaveStatus(null), 9000);
    };

    const addHolding = () => {
        const t = newTicker.trim().toUpperCase();
        const v = parseFloat(newValue);
        if (!t || !Number.isFinite(v) || v <= 0) return;
        setHoldings((prev) => [...prev.filter((h) => h.ticker !== t), { ticker: t, value: v }]);
        setNewTicker('');
        setNewValue('');
    };

    const total = holdings.reduce((s, h) => s + h.value, 0) + cash;

    const { rows, sectorBreaches } = useMemo(() => {
        const desk = new Map(deskRows.map((r) => [r.ticker, r]));
        const sectorWeights: Record<string, number> = {};
        const out: Held[] = holdings.map((h) => {
            const wt = total > 0 ? (h.value / total) * 100 : 0;
            const row = desk.get(h.ticker);
            const sector = row?.info?.sector || 'Unknown';
            sectorWeights[sector] = (sectorWeights[sector] || 0) + wt;
            return { ...h, wt, row };
        });
        return { rows: out, sectorBreaches: Object.entries(sectorWeights).filter(([, w]) => w > SECTOR_LIMIT_PCT) };
    }, [holdings, total, deskRows]);

    const aiHolds = aiBookHoldings(ledgers);
    const aiHoldsText = aiHolds === null ? '—'
        : aiHolds === 0 ? t('pfCashWord') : aiHolds === 1 ? t('pfNameOne') : fill(t('pfNames'), { n: aiHolds });

    const field = 'h-9 rounded-ctl border border-rule-24 bg-transparent px-3 text-[14px] text-ink outline-none focus:border-accent';
    const button = 'h-9 rounded-ctl border border-rule-24 px-3.5 text-[14px] text-ink-2 hover:bg-hover hover:text-ink disabled:opacity-40';
    const cashPct = total > 0 ? (cash / total) * 100 : 0;

    return (
        <section>
            <h1 className="text-[26px] font-bold tracking-head text-ink">{t('portMine')}</h1>
            <p className="mt-0.5 text-[14px] text-ink-2">{t('pfSub')}</p>

            <div className="mt-4 flex flex-wrap items-center gap-2">
                <input
                    value={newTicker} onChange={(e) => setNewTicker(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addHolding()}
                    placeholder={t('pfTicker')} aria-label="Ticker"
                    className={clsx(field, 'w-28 uppercase')}
                />
                <input
                    value={newValue} onChange={(e) => setNewValue(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addHolding()}
                    type="number" min="0" placeholder={t('pfValue')} aria-label="Market value"
                    className={clsx(field, 'w-28')}
                />
                <button onClick={addHolding} className="h-9 rounded-ctl border border-ink bg-ink px-4 text-[14px] font-semibold text-surface hover:opacity-85">
                    {t('pfAdd')}
                </button>
                <button onClick={() => setShowBulk((v) => !v)} className={button}>
                    {t('pfPaste')}
                </button>
                <label className="flex items-center gap-2 sm:ml-2">
                    <span className="text-[14px] text-ink-2">{t('pfCash')} $</span>
                    <input
                        value={cash ?? ''} onChange={(e) => setCash(parseFloat(e.target.value) || 0)}
                        type="number" min="0" aria-label="Cash"
                        className={clsx(field, 'w-28')}
                    />
                </label>
                <button
                    onClick={saveSnapshot}
                    disabled={holdings.length === 0}
                    title="Saves your holdings to the cloud so the daily tracker measures your real portfolio in the 'mine' ledger"
                    className={button}
                >
                    {t('portSaveSnapshot')}
                </button>
                {saveStatus && <Micro className="normal-case tracking-normal">{saveStatus}</Micro>}
            </div>

            {showBulk && (
                <div className="mt-3 border border-rule-14 p-3">
                    <p className="text-[13px] leading-relaxed text-ink-2">
                        One position per line: <span className="font-mono text-ink">TICKER value</span> — the <b>last number</b> on
                        each line is taken as market value, so broker rows with extra columns paste fine.
                        Separators: spaces, commas or tabs. <span className="font-mono text-ink">CASH 5000</span> sets cash.
                    </p>
                    <textarea
                        value={bulkText} onChange={(e) => setBulkText(e.target.value)}
                        rows={6} placeholder={'NVDA 12500\nAAPL 8000\nINCY 5,250.75\nCASH 3000'}
                        aria-label="Bulk paste holdings"
                        className="mt-2 w-full border border-rule-24 bg-transparent p-2 font-mono text-[12.5px] text-ink outline-none focus:border-accent"
                    />
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                        <button onClick={() => importBulk(false)} className="border border-ink bg-ink px-3 py-1.5 text-[13px] font-bold text-surface hover:opacity-85">
                            Import (merge)
                        </button>
                        <button onClick={() => importBulk(true)} className="border border-warn/50 px-3 py-1.5 text-[13px] font-bold text-warn hover:bg-warn/10">
                            Replace all
                        </button>
                        {bulkStatus && <Micro className="normal-case tracking-normal">{bulkStatus}</Micro>}
                    </div>
                </div>
            )}

            {rows.length > 0 ? (
                <>
                    <div className="mt-5 overflow-x-auto">
                        <table className="w-full border-collapse text-[14px] text-ink">
                            <thead>
                                <tr className="text-[13px] text-ink-2">
                                    <th scope="col" className="px-2 pb-2 pl-0 text-left font-normal">{t('uiColCompany')}</th>
                                    <th scope="col" className="px-2 pb-2 text-right font-normal">{t('pfWeight')}</th>
                                    <th scope="col" className="hidden px-2 pb-2 text-right font-normal sm:table-cell">{t('uiColPrice')}</th>
                                    <th scope="col" className="hidden px-2 pb-2 text-right font-normal sm:table-cell">{t('stOurs')}</th>
                                    <th scope="col" className="px-2 pb-2 text-right font-normal">{t('uiColUp')}</th>
                                    <th scope="col" className="hidden px-2 pb-2 text-left font-normal sm:table-cell">{t('uiColLabel')}</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((h) => (
                                    <HoldingRow key={h.ticker} h={h} sources={sources} onRemove={() => setHoldings((prev) => prev.filter((x) => x.ticker !== h.ticker))} />
                                ))}
                                {cash > 0 && (
                                    <tr className="border-t border-rule-10">
                                        <td className={clsx(CELL, 'pl-0 font-semibold')}>{t('pfCash')}</td>
                                        <td className={NUM}>${cash.toLocaleString()}<span className="block text-[13px] text-ink-2">{cashPct.toFixed(0)}%</span></td>
                                        <td colSpan={5} />
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 border-t border-rule-14 pt-3 text-[13px] text-ink-2">
                        <span>{t('pfTotal')} <b className="text-ink">${total.toLocaleString()}</b></span>
                        {sectorBreaches.map(([sector, w]) => (
                            <span key={sector} className="text-warn">{fill(t('pfConc'), { sector, w: w.toFixed(0) })}</span>
                        ))}
                    </div>
                </>
            ) : <p className="mt-6 text-[14px] text-ink-2">{t('pfEmpty')}</p>}
            <p className="mt-3 text-[13px] text-ink-3">
                {t('pfAiHolds')} {aiHoldsText}. <Link href="/track" className="text-accent hover:text-ink">{t('trackHeadline')}</Link>
            </p>
        </section>
    );
}
