// Paper-ledger maths. Pure functions only — the chart components wrap these in
// useMemo.
//
// Every book's NAV is stored indexed to 100 at its own inception; benchmarks are
// stored as raw closes. Both are re-based here to the start of the visible
// window, which is what makes "growth of $10,000" and the window returns agree.

export interface NavPoint {
    date: string;
    nav: number | null;
    bench?: number | null;
    benches?: Record<string, number | null>;
    stale_marks?: string[];
}

export interface Trade {
    date: string;
    side: 'buy' | 'sell';
    ticker: string;
    price: number;
    value: number;
    reason?: string;
}

// QQQ first: it is the benchmark the paper books are judged against (operator ruling 2026-10-06).
// Operator 2026-11-27: the AI book is read against a 60/40 portfolio, QQQ, SPY, IWM, DRAM and SOXL. SOXX stays behind "+ more".
export const SIXTY_FORTY = '60/40';
export const BENCHMARKS = ['QQQ', 'SPY', 'IWM', SIXTY_FORTY, 'DRAM', 'SOXL', 'SOXX'] as const;

/** Strategy books, in the order they appear in the chart legend. */
export const BOOKS: { key: string; color: string; width: number; dash?: string }[] = [
    // Strong solid lines for the two books; labels come from i18n (see NavChart).
    // ai_book (operator 2026-11-27): every stock the AI analyst rates BUY, equal weight.
    { key: 'ai_book', color: 'var(--pos)', width: 2.4 },
    // ai_book_limits (operator 2026-12-25): the same BUY list under the limits set for real money; paper only.
    { key: 'ai_book_limits', color: 'var(--pos)', width: 1.8, dash: '6 3' },
    // ai_book_conviction (operator 2026-12-31): portfolioized AI book (tiered 2.5-6% weights, WATCH hold band, swap hysteresis); paper only.
    { key: 'ai_book_conviction', color: 'var(--warn)', width: 2.0 },
    { key: 'equal', color: 'var(--accent)', width: 2 },
    // Operator 2026-11-30: the old AI book (rn_depth) and Equal + risk dial (equal_dial) are no longer drawn.
    { key: 'mine', color: 'var(--ink-3)', width: 1.6, dash: '12 3' },
];

/**
 * Benchmarks are references, not players. Each gets its own hue AND its own dash pattern, so they
 * stay apart in greyscale too. The hues never reuse pos / neg / warn (green, coral, amber).
 */
export const BENCH_DASH: Record<string, string> = { IWM: '6 4', SPY: '2 3', QQQ: '8 3 2 3', SOXX: '1 4', DRAM: '10 6', SOXL: '4 2 1 2', [SIXTY_FORTY]: '12 4' };

export const BENCH_STYLE: Record<string, string> = {
    IWM: 'var(--bench-iwm)', SPY: 'var(--bench-spy)', QQQ: 'var(--bench-qqq)', DRAM: 'var(--bench-dram)', SOXX: 'var(--bench-soxx)',
    SOXL: 'var(--bench-soxl)', [SIXTY_FORTY]: 'var(--bench-6040)',
};

export interface Curve {
    dates: string[];
    /** Index-100 space, aligned to `dates`; null where a book had not started. */
    series: Record<string, (number | null)[]>;
    /** Cost in NAV-100 points already subtracted from each book, per date. */
    tradeCounts: Record<string, number>;
    tradedValue: Record<string, number>;
}

/** Cumulative extra cost, in NAV-100 points, of re-costing trades at `pct` per side. */
function dragSeries(trades: Trade[], deltaPct: number): { date: string; drag: number }[] {
    const sorted = [...trades].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    let cum = 0;
    return sorted.map((t) => {
        const v = t.value;
        if (typeof v === 'number' && Number.isFinite(v)) cum += Math.abs(v) * deltaPct / 100;
        return { date: (t.date ?? '').slice(0, 10), drag: cum };
    });
}

function dragAt(drags: { date: string; drag: number }[] | undefined, date: string): number {
    if (!drags?.length) return 0;
    let lo = 0, hi = drags.length - 1, out = 0;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (drags[mid].date <= date) { out = drags[mid].drag; lo = mid + 1; } else hi = mid - 1;
    }
    return out;
}

/**
 * Align every book and benchmark onto one date axis.
 * `commissionPct` re-costs each trade at that rate per side instead of the rate
 * baked into the ledger (`config.cost_bps`); pass null to use the stored one.
 */
export function buildCurve(ledgers: any, commissionPct: number | null): Curve {
    const books = ledgers?.ledgers ?? {};
    const basePct = ((ledgers?.config?.cost_bps as number | undefined) ?? 10) / 100;
    const deltaPct = commissionPct == null ? 0 : commissionPct - basePct;

    const curveKeys = BOOKS.map((b) => b.key);

    const dateSet = new Set<string>();
    for (const key of curveKeys) {
        for (const p of (books[key]?.nav_series ?? []) as NavPoint[]) if (p.date) dateSet.add(p.date.slice(0, 10));
    }
    const dates = Array.from(dateSet).sort();
    const idx = new Map(dates.map((d, i) => [d, i]));

    const series: Record<string, (number | null)[]> = {};
    const tradeCounts: Record<string, number> = {};
    const tradedValue: Record<string, number> = {};
    const blank = () => new Array<number | null>(dates.length).fill(null);

    for (const key of curveKeys) {
        const book = books[key];
        if (!book?.nav_series?.length) continue;
        const trades: Trade[] = book.trades ?? [];
        tradeCounts[key] = trades.length;
        tradedValue[key] = trades.reduce((s, t) => s + Math.abs(t.value ?? 0), 0);
        const drags = deltaPct !== 0 ? dragSeries(trades, deltaPct) : undefined;

        const arr = blank();
        for (const p of book.nav_series as NavPoint[]) {
            const i = idx.get((p.date ?? '').slice(0, 10));
            if (i === undefined || p.nav == null) continue;
            arr[i] = p.nav - dragAt(drags, p.date.slice(0, 10));
        }
        series[key] = arr;
    }

    // Benchmarks: raw closes re-based to 100 at their first observation.
    const benchSource = (books.equal?.nav_series ?? []) as NavPoint[];
    for (const b of BENCHMARKS) {
        if (b === SIXTY_FORTY) continue;
        const arr = blank();
        let base: number | null = null;
        for (const p of benchSource) {
            const i = idx.get((p.date ?? '').slice(0, 10));
            const v = p.benches?.[b];
            if (i === undefined || v == null) continue;
            if (base === null) base = v;
            arr[i] = (v / base) * 100;
        }
        if (base !== null) series[b] = arr;
    }
    const mix = sixtyForty(benchSource.map((p) => ({ date: (p.date ?? '').slice(0, 10), spy: p.benches?.SPY ?? null, agg: p.benches?.AGG ?? null })));
    if (mix.length) {
        const arr = blank();
        for (const m of mix) {
            const i = idx.get(m.date);
            if (i !== undefined) arr[i] = m.value;
        }
        series[SIXTY_FORTY] = arr;
    }

    return { dates, series, tradeCounts, tradedValue };
}

/**
 * A 60/40 portfolio: 60% SPY and 40% AGG (US aggregate bonds), set back to 60/40 at every close, 100 at the first day both have a close.
 * A day missing either close is skipped: the next day's return runs from the last day that had both.
 */
export function sixtyForty(rows: { date: string; spy: number | null; agg: number | null }[]): { date: string; value: number }[] {
    const out: { date: string; value: number }[] = [];
    let prev: { spy: number; agg: number } | null = null;
    let value = 100;
    for (const r of rows) {
        if (r.spy == null || r.agg == null) continue;
        if (prev) value *= 1 + 0.6 * (r.spy / prev.spy - 1) + 0.4 * (r.agg / prev.agg - 1);
        prev = { spy: r.spy, agg: r.agg };
        out.push({ date: r.date, value });
    }
    return out;
}

/** First index at or after `from` where the series has a value. */
export function firstValue(arr: (number | null)[], from: number): number | null {
    for (let i = from; i < arr.length; i++) if (arr[i] != null) return arr[i];
    return null;
}

export function lastValue(arr: (number | null)[], to: number): number | null {
    for (let i = Math.min(to, arr.length - 1); i >= 0; i--) if (arr[i] != null) return arr[i];
    return null;
}

/** Percent return of a series across [from, to], re-based to the window start. */
export function windowReturn(arr: (number | null)[] | undefined, from: number, to: number): number | null {
    if (!arr) return null;
    const a = firstValue(arr, from);
    const b = lastValue(arr, to);
    if (a == null || b == null || a === 0) return null;
    return (b / a - 1) * 100;
}

/**
 * The index every shown series is re-based to: the first one at or after `from` where ALL of them
 * have a value. Without it a book that starts later than the benchmarks would be re-based on its
 * own first day and look level with lines that began weeks earlier. Ignores brand-new 1-point
 * series (which cannot draw a line yet) so a Day-1 book never pins the entire chart to 0.0%.
 * Falls back to `from`.
 */
export function commonBase(arrs: ((number | null)[] | undefined)[], from: number): number {
    const live = arrs.filter((a): a is (number | null)[] => !!a);
    if (live.length === 0) return from;
    const multi = live.filter((a) => {
        let count = 0;
        for (let i = from; i < a.length; i++) if (a[i] != null && ++count >= 2) return true;
        return false;
    });
    const used = multi.length > 0 ? multi : live;
    const len = Math.max(...used.map((a) => a.length));
    for (let i = from; i < len; i++) if (used.every((a) => a[i] != null)) return i;
    return from;
}

/** Index level at `i`, re-based to 100 at the start of the visible window. */
export function growthAt(arr: (number | null)[] | undefined, from: number, i: number, start = 100): number | null {
    if (!arr) return null;
    const base = firstValue(arr, from);
    const v = arr[i];
    if (base == null || v == null || base === 0) return null;
    return (v / base) * start;
}

/** Percent return between two indexed NAV points (used by the status strip). */
export function seriesReturnPct(series: NavPoint[] | undefined, from = 0, to?: number): number | null {
    if (!series || series.length < 2) return null;
    const end = to === undefined ? series.length - 1 : Math.min(to, series.length - 1);
    const a = series[Math.max(0, from)]?.nav;
    const b = series[end]?.nav;
    if (a == null || b == null || a === 0) return null;
    return (b / a - 1) * 100;
}

/** Percent return of one benchmark over the same index window as the book. */
export function benchReturnPct(series: NavPoint[] | undefined, sym: string, from = 0, to?: number): number | null {
    if (!series || series.length < 2) return null;
    const end = to === undefined ? series.length - 1 : Math.min(to, series.length - 1);
    const a = series[Math.max(0, from)]?.benches?.[sym];
    const b = series[end]?.benches?.[sym];
    if (a == null || b == null || a === 0) return null;
    return (b / a - 1) * 100;
}

/** Group trades by ISO date — the Daily Activity ledger column. */
export function tradesByDate(trades: Trade[] | undefined): Map<string, Trade[]> {
    const map = new Map<string, Trade[]>();
    for (const t of trades ?? []) {
        const d = (t.date ?? '').slice(0, 10);
        if (!d) continue;
        const list = map.get(d);
        if (list) list.push(t); else map.set(d, [t]);
    }
    return map;
}

export interface ClosedTrade {
    ticker: string;
    entry_date: string;
    entry_price: number;
    exit_date: string;
    exit_price: number;
    hold_days: number;
    return_pct: number;
    post_exit_days: number;
    post_exit_return_pct: number | null;
    ledger?: string;
}

/** Exits that kept running without us — the postmortem strip. */
export function soldTooEarly(ledgers: any, books = ['rn_depth', 'equal']): ClosedTrade[] {  // eslint-disable-line @typescript-eslint/no-explicit-any -- raw paper_ledgers.json
    const L = ledgers?.ledgers;
    if (!L) return [];
    const out: ClosedTrade[] = [];
    for (const name of books) {
        for (const c of (L[name]?.closed ?? []) as ClosedTrade[]) {
            if (c.post_exit_return_pct != null && c.post_exit_return_pct > 10) out.push({ ...c, ledger: name });
        }
    }
    return out.sort((a, b) => (b.post_exit_return_pct ?? 0) - (a.post_exit_return_pct ?? 0)).slice(0, 10);
}
