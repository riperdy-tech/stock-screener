// The words and colours of a stock's label (lib/desk/yardstick.ts `valueLabel`) and the sentence that says why it has it. Pure, no React.

import type { TRANSLATIONS } from '@/lib/i18n';
import type { DeskRow } from './rankings';
import { aiVerdict } from './aiVerdict';
import { fill } from './text';
import { TONE_COLORS } from './tone';
import type { ValueLabel, valueLabel } from './yardstick';

type Key = keyof typeof TRANSLATIONS['en'];

export const LABEL_KEY = {
    significantly_undervalued: 'lbSigUnder', undervalued: 'lbUnder', fairly_valued: 'lbFair', overvalued: 'lbOver', not_valued: 'lbNone',
} as const satisfies Record<ValueLabel, Key>;

export const LABEL_COLOR: Record<ValueLabel, string> = {
    significantly_undervalued: TONE_COLORS.POS, undervalued: TONE_COLORS.POS, fairly_valued: TONE_COLORS.FAIR,
    overvalued: TONE_COLORS.NEG, not_valued: TONE_COLORS.MUTED,
};

/** Why the stock has its label, from the gap and the read's own tests; null when it was not valued (its reason is said beside the value). */
export function labelWhy(t: (k: Key) => string, r: Pick<DeskRow, 'geminiC' | 'opus'>, v: NonNullable<ReturnType<typeof valueLabel>>): string | null {
    if (v.gap === null) return null;
    const x = `${Math.abs(v.gap * 100).toFixed(0)}%`;
    switch (v.label) {
        case 'significantly_undervalued': return fill(t('lbWhySig'), { x });
        case 'fairly_valued': return t('lbWhyFair');
        case 'overvalued': return fill(t('lbWhyOver'), { x });
        case 'undervalued': {
            if (aiVerdict(r)?.source === 'claude') return fill(t('lbWhyUnder'), { x });
            const g = r.geminiC;
            // The read's test is 4 points a year and 65% of the cases (rs2-local tools/site/gemini_ondemand.py); past both, only its two runs can have held it back.
            const passed = (g?.alpha_pts ?? 0) >= 4 && (g?.chance_above_price ?? 0) >= 0.65;
            return fill(t(passed ? 'lbWhyRuns' : 'lbWhySpread'), { x });
        }
        default: return null;
    }
}
