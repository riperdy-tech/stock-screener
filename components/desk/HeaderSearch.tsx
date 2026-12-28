'use client';

// The search box of the header: a ticker or a company name, any stock the screen covers. Suggestions come from
// searchUniverse (lib/desk/funnel.ts); Enter opens the first one, the arrow keys move, Escape closes.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { useLanguage } from '@/components/LanguageContext';
import type { FactorScoresPayload } from '@/lib/data-service';
import { searchUniverse } from '@/lib/desk/funnel';
import { fill } from '@/lib/desk/text';
import { useStockHref } from '@/lib/desk/useStockHref';

export function HeaderSearch({ factor, names }: {
    factor: FactorScoresPayload | null;
    names: Record<string, { name: string | null }> | null;
}) {
    const { t } = useLanguage();
    const router = useRouter();
    const stockLink = useStockHref();
    const [q, setQ] = useState('');
    const [open, setOpen] = useState(false);
    const [at, setAt] = useState(0);
    const ref = useRef<HTMLDivElement>(null);
    const hits = useMemo(() => searchUniverse(factor, names, q, 8), [factor, names, q]);

    useEffect(() => {
        const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('mousedown', onDown);
        return () => document.removeEventListener('mousedown', onDown);
    }, []);

    const go = (symbol: string) => { setOpen(false); setQ(''); router.push(stockLink(symbol)); };
    const show = open && q.trim() !== '';

    return (
        <div ref={ref} className="relative min-w-0 flex-1 lg:max-w-[380px]">
            <svg aria-hidden viewBox="0 0 20 20" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" fill="none" stroke="var(--off)" strokeWidth="2">
                <circle cx="9" cy="9" r="6" /><path d="M13.5 13.5 18 18" />
            </svg>
            <input
                value={q}
                onChange={(e) => { setQ(e.target.value); setAt(0); setOpen(true); }}
                onFocus={() => setOpen(true)}
                onKeyDown={(e) => {
                    if (e.key === 'Escape') setOpen(false);
                    else if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(i + 1, hits.length - 1)); }
                    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
                    else if (e.key === 'Enter' && hits[at]) go(hits[at].symbol);
                }}
                placeholder={t('uiSearch')}
                aria-label={t('uiSearch')}
                role="combobox"
                aria-expanded={show}
                aria-controls="header-hits"
                aria-activedescendant={show && hits[at] ? `hit-${hits[at].symbol}` : undefined}
                autoComplete="off"
                className="h-9 w-full rounded-pill border border-rule-14 bg-page pl-9 pr-3 text-[14px] text-ink placeholder:text-off focus:border-accent focus:bg-surface focus:outline-none"
            />
            {show && (
                <ul id="header-hits" role="listbox" className="absolute inset-x-0 top-full z-50 mt-1 min-w-[260px] overflow-hidden rounded-card border border-rule-14 bg-surface py-1">
                    {hits.map((h, i) => (
                        <li key={h.symbol} id={`hit-${h.symbol}`} role="option" aria-selected={i === at}>
                            <button
                                type="button" tabIndex={-1} onMouseEnter={() => setAt(i)} onClick={() => go(h.symbol)}
                                className={clsx('flex w-full items-baseline gap-3 px-4 py-2 text-left', i === at && 'bg-hover')}
                            >
                                <span className="w-14 shrink-0 text-[14px] font-semibold text-accent">{h.symbol}</span>
                                <span className="min-w-0 truncate text-[14px] text-ink-2">{h.name}</span>
                            </button>
                        </li>
                    ))}
                    {hits.length === 0 && (
                        <li className="px-4 py-2 text-[13px] text-ink-2">{factor && names ? fill(t('srchUnknown'), { t: q.trim() }) : t('deskLoading')}</li>
                    )}
                </ul>
            )}
        </div>
    );
}
