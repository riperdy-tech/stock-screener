'use client';

// On-demand analyses: a ticker requested here or with Telegram /analyze is analysed by the Gemini worker (gemini_c_overlay.json
// rows whose source starts with "on request"). Each result is the stock page's AI panel; this page lists
// the newest ones. Paper only: on-demand names never join a paper book.

import React, { useEffect, useState } from 'react';
import clsx from 'clsx';
import Link from 'next/link';
import { Shell } from '@/components/desk/Shell';
import { useLanguage } from '@/components/LanguageContext';
import { fill } from '@/lib/desk/text';
import { fetchGeminiCOverlay, type GeminiCOverlayPayload, type OndemandQueueRow } from '@/lib/data-service';

const FIRST = 50;

const money = (v: number | null | undefined) =>
    v == null ? '—' : Math.abs(v) >= 100 ? `$${Math.round(v)}` : `$${v.toFixed(2)}`;

const FIELD = 'h-9 rounded-ctl border border-rule-24 bg-transparent px-3 text-[14px] text-ink outline-none focus:border-accent';
const HEAD = 'px-2 pb-2 text-[13px] font-normal text-ink-3';
const CELL = 'px-2 py-2.5 text-[14px]';

function RequestForm({ onSubmitted }: { onSubmitted: () => void }) {
    const { t } = useLanguage();
    const [ticker, setTicker] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

    const submit = async () => {
        if (!ticker.trim() || !password) {
            setNote({ ok: false, text: t('odNeed') });
            return;
        }
        setBusy(true); setNote(null);
        try {
            const res = await fetch('/api/ondemand', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ password, ticker: ticker.trim() }),
            });
            const data = await res.json();
            const ok = res.ok;
            setNote({ ok, text: data.message ?? data.error ?? 'Unknown response' });
            if (ok) { setTicker(''); setPassword(''); onSubmitted(); }
        } catch (e: any) {
            setNote({ ok: false, text: fill(t('odFail'), { e: String(e.message ?? e) }) });
        } finally {
            setBusy(false);
        }
    };

    const onKey = (e: React.KeyboardEvent) => { if (e.key === 'Enter') submit(); };

    return (
        <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
                <input
                    value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())}
                    onKeyDown={onKey} placeholder={t('pfTicker')} aria-label={t('pfTicker')} maxLength={10}
                    className={clsx(FIELD, 'w-28')}
                />
                <input
                    value={password} onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={onKey} placeholder={t('odPassword')} aria-label={t('odPassword')} type="password"
                    className={clsx(FIELD, 'w-36')}
                />
                <button
                    onClick={submit} disabled={busy}
                    className="h-9 rounded-ctl border border-ink bg-ink px-4 text-[14px] font-semibold text-surface hover:opacity-85 disabled:opacity-40"
                >
                    {t(busy ? 'odBusy' : 'odGo')}
                </button>
            </div>
            {note && <p className={clsx('mt-2 text-[14px]', note.ok ? 'text-pos' : 'text-neg')}>{note.text}</p>}
        </>
    );
}

function QueueStrip({ queue }: { queue: OndemandQueueRow[] }) {
    if (queue.length === 0) return null;
    return (
        <ul className="mt-4 divide-y divide-rule-10 text-[14px]">
            {queue.map((q) => (
                <li key={q.id} className="flex flex-wrap items-baseline gap-x-4 py-2">
                    <span className="w-16 font-semibold text-ink">{q.ticker}</span>
                    <span className={q.status === 'handled' ? 'text-pos' : q.status === 'failed' ? 'text-neg' : 'text-warn'}>{q.status}</span>
                    <span className="text-[13px] text-ink-3">{q.requested_at?.slice(0, 16).replace('T', ' ')}</span>
                    {q.message && <span className="text-[13px] text-ink-3">{q.message}</span>}
                </li>
            ))}
        </ul>
    );
}

function Row({ ticker, r }: { ticker: string; r: GeminiCOverlayPayload['tickers'][string] }) {
    const { t } = useLanguage();
    return (
        <tr className="relative border-t border-rule-10 hover:bg-hover">
            <td className={CELL}>
                <Link href={`/t/${encodeURIComponent(ticker)}`} className="font-semibold text-accent after:absolute after:inset-0">{ticker}</Link>
            </td>
            <td className={clsx(CELL, 'text-ink-2')}>{r.date.slice(0, 10)}</td>
            <td className={clsx(CELL, 'text-right tabular-nums', r.valued ? 'text-ink' : 'text-off')}>{r.valued ? money(r.value_base) : t('lbNone')}</td>
            <td className={clsx(CELL, 'hidden text-right tabular-nums text-ink-2 sm:table-cell')}>{r.valued ? `${money(r.value_bear)} – ${money(r.value_bull)}` : ''}</td>
        </tr>
    );
}

export function OndemandReports() {
    const { t } = useLanguage();
    const [overlay, setOverlay] = useState<GeminiCOverlayPayload | null>(null);
    const [loaded, setLoaded] = useState(false);
    const [all, setAll] = useState(false);
    const [queue, setQueue] = useState<OndemandQueueRow[]>([]);

    const loadQueue = () => {
        fetch('/api/ondemand', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : []))
            .then((rows) => setQueue(Array.isArray(rows) ? rows : []))
            .catch(() => { });
    };

    useEffect(() => {
        fetchGeminiCOverlay().then((x) => { setOverlay(x); setLoaded(true); });
        loadQueue();
        const iv = setInterval(loadQueue, 20000);
        return () => clearInterval(iv);
    }, []);

    // Worker results (requests and the list refresh), newest first.
    const rows = Object.entries(overlay?.tickers ?? {})
        .filter(([, r]) => r.source.startsWith('on request'))
        .sort(([, a], [, b]) => b.date.localeCompare(a.date));

    return (
        <Shell tab={null}>
            <div className="pt-6">
            <h1 className="text-[26px] font-bold tracking-head text-ink">{t('odTitle')}</h1>
            <p className="mt-0.5 text-[14px] text-ink-2">{t('odSub')}</p>

            <RequestForm onSubmitted={loadQueue} />
            <QueueStrip queue={queue} />

            {loaded && rows.length === 0 && <p className="mt-8 text-[14px] text-ink-2">{t('odEmpty')}</p>}

            {rows.length > 0 && (
                <>
                    <h2 className="mt-8 text-[17px] font-semibold text-ink">{t('odLatest')}</h2>
                    <table className="mt-3 w-full max-w-[720px]">
                        <thead>
                            <tr>
                                <th scope="col" className={clsx(HEAD, 'text-left')}>{t('pfTicker')}</th>
                                <th scope="col" className={clsx(HEAD, 'text-left')}>{t('odReadOn')}</th>
                                <th scope="col" className={clsx(HEAD, 'text-right')}>{t('uiColValue')}</th>
                                <th scope="col" className={clsx(HEAD, 'hidden text-right sm:table-cell')}>{t('uiMiddleHalf')}</th>
                            </tr>
                        </thead>
                        <tbody>{(all ? rows : rows.slice(0, FIRST)).map(([ticker, r]) => <Row key={ticker} ticker={ticker} r={r} />)}</tbody>
                    </table>
                    {!all && rows.length > FIRST && (
                        <button type="button" onClick={() => setAll(true)} className="mt-3 text-[14px] text-accent hover:underline">
                            {fill(t('uiShowAll'), { n: rows.length })}
                        </button>
                    )}
                </>
            )}
            </div>
        </Shell>
    );
}
