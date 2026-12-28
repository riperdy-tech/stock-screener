// Text and geometry for one Desk row, as pure functions. `null` renders as "—"; `0` is a value.

import type { DeskRow } from './rankings';
import type { DeskVerdict } from './verdict';
import { scaleBand } from './band';

const MINUS = '−';

/** The price shown in the row: the live stocks.csv quote only (0 means "not stored"). */
export function livePrice(r: DeskRow): number | null {
    const p = r.info?.price;
    return typeof p === 'number' && Number.isFinite(p) && p > 0 ? p : null;
}

/** `top {100 − fct_percentile} %`; one decimal under 10 so a 99.8 does not read "top 0 %". Null when there is no percentile. */
export function topPct(percentile: number | null | undefined): string | null {
    if (percentile == null || !Number.isFinite(percentile)) return null;
    const top = Math.max(0, 100 - percentile);
    if (top < 0.05) return 'top <0.1 %'; // a percentile of 100 is the best in the universe, never "top 0.0 %"
    return `top ${top < 10 ? top.toFixed(1) : Math.round(top)} %`;
}

/** Signed percent with a true minus; "—" when null. */
export function signedPct(v: number | null | undefined, digits = 0): string {
    if (v == null || !Number.isFinite(v)) return '—';
    const sign = v > 0 ? '+' : v < 0 ? MINUS : '';
    return `${sign}${Math.abs(v).toFixed(digits)} %`;
}

/** Geometry for the strip (percent offsets), reusing the shared scaler. Null when there is no band. */
export function bandGeometry(d: DeskVerdict, price: number | null) {
    if (d.iv_band_low == null || d.iv_band_high == null) return null;
    const g = scaleBand({ price, low: d.iv_band_low, high: d.iv_band_high, median: d.median_iv });
    return g.ok ? g : null;
}

/** Q M R V G in the order shown, with the `fct_z` key behind each. */
export const PILLARS: { letter: string; key: string; family: 'quality' | 'momentum' | 'revisions' | 'value' | 'exp_gap'; word: string }[] = [
    { letter: 'Q', key: 'quality', family: 'quality', word: 'quality' },
    { letter: 'M', key: 'momentum', family: 'momentum', word: 'momentum' },
    { letter: 'R', key: 'revisions', family: 'revisions', word: 'revisions' },
    { letter: 'V', key: 'value', family: 'value', word: 'value' },
    { letter: 'G', key: 'exp_gap', family: 'exp_gap', word: 'expectations gap' },
];

/** Bar height as a share of the whole track: min(50 %, |z| x 22 %), from the centre. Null for a missing pillar. */
export function pillarBar(z: number | null | undefined): { up: boolean; heightPct: number } | null {
    if (z == null || !Number.isFinite(z)) return null;
    return { up: z >= 0, heightPct: Math.min(50, Math.abs(z) * 22) };
}

/** Signed number with a true minus; em dash when null. */
export function signedNum(v: number | null | undefined, digits = 1): string {
    if (v == null || !Number.isFinite(v)) return '—';
    return `${v > 0 ? '+' : v < 0 ? MINUS : ''}${Math.abs(v).toFixed(digits)}`;
}
