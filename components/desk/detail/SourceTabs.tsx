'use client';

// The Valuation tab's switch between a name's stored valuations: the AI's read of the filings and Claude's quick
// valuation. It shows only when the name has both. The open one is in the URL (?src=ai|claude); without it the source
// that gave the label opens.

import React from 'react';
import clsx from 'clsx';
import { useLanguage } from '@/components/LanguageContext';

export type SourceTab = 'ai' | 'claude';
const LABEL = { ai: 'stTabAi', claude: 'stTabClaude' } as const;

export function SourceSwitch({ tabs, open, onPick }: { tabs: SourceTab[]; open: SourceTab; onPick: (k: SourceTab) => void }) {
    const { t } = useLanguage();
    if (tabs.length < 2) return null;
    return (
        <div role="group" aria-label={t('stTabs')} className="mb-4 inline-flex rounded-ctl border border-rule-14 p-0.5">
            {tabs.map((k) => (
                <button key={k} type="button" aria-pressed={open === k} onClick={() => onPick(k)}
                    className={clsx('rounded-ctl px-3 py-1.5 text-[13px]', open === k ? 'bg-page font-semibold text-ink' : 'text-ink-2 hover:text-ink')}>
                    {t(LABEL[k])}
                </button>
            ))}
        </div>
    );
}
