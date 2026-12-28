'use client';

// Small shared pieces of the stock page: a section with its rule and subline, a label/value grid,
// the collapsed-by-default disclosure, a card, and a "why" toggle with its quotes.

import React, { useState } from 'react';
import clsx from 'clsx';
import { useLanguage } from '@/components/LanguageContext';
import type { DecidedQuote } from '@/lib/data-service';

export const DASH = '—';

/** Section header on a thin rule, optional subline, optional right-aligned count.
 *  `collapsible` makes the header a `Title ▸` button and keeps the section closed until it is pressed. */
export function Sec({ title, sub, count, className, children, collapsible = false }: {
    title: React.ReactNode;
    sub?: React.ReactNode;
    count?: React.ReactNode;
    className?: string;
    children?: React.ReactNode;
    collapsible?: boolean;
}) {
    const [open, setOpen] = useState(false);
    if (collapsible) {
        return (
            <section className={clsx('min-w-0', className)}>
                <div className="border-t border-rule-14 pt-3">
                    <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpen(!open)}
                        className="flex w-full flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-left hover:bg-hover"
                    >
                        <span className="text-[15px] font-semibold text-ink">{title} <span aria-hidden className="text-off">{open ? '▾' : '▸'}</span></span>
                        {sub && <span className="text-[13px] text-ink-2">{sub}</span>}
                        {count != null && <span className="ml-auto font-mono text-[13px] text-ink">{count}</span>}
                    </button>
                </div>
                {open && children}
            </section>
        );
    }
    return (
        <section className={clsx('min-w-0', className)}>
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 border-t border-rule-14 pt-3">
                <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
                {sub && <span className="text-[13px] text-ink-2">{sub}</span>}
                {count != null && <span className="ml-auto font-mono text-[13px] text-ink">{count}</span>}
            </div>
            {children}
        </section>
    );
}

/** Label / value grid; values are mono and wrap anywhere so nothing scrolls sideways. */
export function Grid({ children, className }: { children: React.ReactNode; className?: string }) {
    return (
        <dl className={clsx('grid grid-cols-[104px_minmax(0,1fr)] gap-x-3 gap-y-2 sm:grid-cols-[150px_minmax(0,1fr)]', className)}>
            {children}
        </dl>
    );
}

export function Row({ label, children, mono = true }: { label: React.ReactNode; children: React.ReactNode; mono?: boolean }) {
    return (
        <>
            <dt className="text-[13px] text-ink-2">{label}</dt>
            <dd className={clsx('min-w-0 break-words text-[13px] text-ink', mono && 'font-mono')}>{children}</dd>
        </>
    );
}

/** `Title ▸` that opens in place; collapsed unless `start`. */
export function Disclosure({ title, sub, children, start = false }: { title: React.ReactNode; sub?: React.ReactNode; children: React.ReactNode; start?: boolean }) {
    const [open, setOpen] = useState(start);
    return (
        <section className="min-w-0">
            <div className="border-t border-rule-14 pt-3">
                <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpen(!open)}
                    className="flex w-full flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-left hover:bg-hover"
                >
                    <span className="text-[15px] font-semibold text-ink">{title} <span aria-hidden className="text-off">{open ? '▾' : '▸'}</span></span>
                    {sub && <span className="text-[13px] text-ink-2">{sub}</span>}
                </button>
            </div>
            {open && <div className="mt-3">{children}</div>}
        </section>
    );
}

/** A quiet box for an honest empty state. */
export function Empty({ children }: { children: React.ReactNode }) {
    return <p className="mt-3 border border-dashed border-rule-18 px-3.5 py-3 text-[14px] text-ink-2">{children}</p>;
}

/** A titled card of the stock page. */
export function Card({ title, more, children, className }: { title?: React.ReactNode; more?: React.ReactNode; children: React.ReactNode; className?: string }) {
    return (
        <section className={clsx('min-w-0 rounded-card border border-rule-14 p-4 sm:p-5', className)}>
            {title && (
                <div className="mb-2 flex items-baseline justify-between gap-3">
                    <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
                    {more}
                </div>
            )}
            {children}
        </section>
    );
}

export function Quotes({ quotes }: { quotes: DecidedQuote[] }) {
    return (
        <>
            {quotes.map((x, j) => (
                <blockquote key={j} className="mt-1.5 break-words border-l-2 border-rule-18 pl-3 text-[13px] leading-relaxed text-ink-3">
                    {x.quote}{x.id && <span className="text-off"> [{x.id}]</span>}
                </blockquote>
            ))}
        </>
    );
}

/** The small text button that opens what stands behind a line. `quiet` is for one on every line of a list. */
export function WhyButton({ open, onClick, label, quiet = false }: { open: boolean; onClick: () => void; label?: string; quiet?: boolean }) {
    const { t } = useLanguage();
    return (
        <>
            {' '}
            <button type="button" onClick={onClick} aria-expanded={open} className={clsx('whitespace-nowrap text-[13px]', quiet ? 'text-off hover:text-accent' : 'text-accent hover:text-ink')}>
                {label ?? t('uiWhy')} <span aria-hidden>{open ? '▴' : '▾'}</span>
            </button>
        </>
    );
}

/** A WhyButton with the reason, the quotes or the source it opens. */
export function Why({ label, quiet, children }: { label?: string; quiet?: boolean; children: React.ReactNode }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <WhyButton open={open} onClick={() => setOpen(!open)} label={label} quiet={quiet} />
            {open && <div className="mb-1 mt-1 text-[13px] leading-relaxed text-ink-2">{children}</div>}
        </>
    );
}
