'use client';

// Small shared pieces of the stock list: the door marker and the valuation label.
// Colour is never the only signal: every state also carries a word or a glyph.

import React from 'react';
import clsx from 'clsx';
import { DOOR_COLOR, DOOR_LABEL_KEY, type DoorKind } from '@/lib/desk/doors';
import { LABEL_COLOR, LABEL_KEY } from '@/lib/desk/labelText';
import { useLanguage } from '@/components/LanguageContext';
import type { ValueLabel } from '@/lib/desk/yardstick';

/** 7px colour square + door name (mono 11px, ink-2). No bordered chip. `held over` has no colour. */
export function DoorMark({ door }: { door: DoorKind | null }) {
    const { t } = useLanguage();
    if (!door) return <span className="font-mono text-[12px] text-off">{'—'}</span>;
    return (
        <span className="inline-flex min-w-0 items-baseline gap-1.5 font-mono text-[12px] text-ink-2">
            {door !== 'held_over' && (
                <span aria-hidden className="inline-block shrink-0" style={{ width: 7, height: 7, background: DOOR_COLOR[door] }} />
            )}
            <span className="min-w-0">{t(DOOR_LABEL_KEY[door])}</span>
        </span>
    );
}

/** The label (lib/desk/yardstick.ts `valueLabel`) as a tinted chip in its colour; "Significantly undervalued" is filled. It wraps onto two lines in a narrow column. */
export function LabelChip({ label, large = false, title }: { label: ValueLabel; large?: boolean; title?: string }) {
    const { t } = useLanguage();
    const color = LABEL_COLOR[label];
    return (
        <span
            title={title}
            className={clsx('inline-block rounded-ctl font-semibold', large ? 'px-3 py-1.5 text-[15px] leading-none' : 'px-2 py-0.5 text-[12px] leading-tight')}
            style={label === 'significantly_undervalued' ? { color: 'var(--surface)', background: color } : { color, background: `color-mix(in oklch, ${color} 12%, var(--surface))` }}
        >
            {t(LABEL_KEY[label])}
        </span>
    );
}
