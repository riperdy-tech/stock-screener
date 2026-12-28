// The stock page's price chart: pick one ticker's closes out of daily_closes.json and lay them out for the
// plot, with our value as a line and its range as a band. Pure functions, no React. A ticker with no series gets no chart.

/** `{asof, tickers: {T: {YYYY-MM-DD: [close, volume]}}}`, ~4.7 MB; fetched only on the stock page. */
export interface DailyClosesPayload {
    asof?: string;
    tickers: Record<string, Record<string, [number, number] | undefined> | undefined>;
}

export interface Series { dates: string[]; closes: number[] }

const DAY_MS = 86_400_000;
const ms = (d: string) => Date.parse(`${d.slice(0, 10)}T00:00:00Z`);

/** The last `days` calendar days of a ticker's closes, oldest first; null when it has no usable series. */
export function seriesFor(p: DailyClosesPayload | null | undefined, ticker: string, days = 400): Series | null {
    const raw = p?.tickers?.[ticker];
    if (!raw) return null;
    const dates = Object.keys(raw)
        .filter((d) => { const c = raw[d]?.[0]; return typeof c === 'number' && Number.isFinite(c); })
        .sort();
    if (dates.length < 2) return null;
    const cutoff = ms(dates[dates.length - 1]) - days * DAY_MS;
    const kept = dates.filter((d) => ms(d) >= cutoff);
    return kept.length < 2 ? null : { dates: kept, closes: kept.map((d) => raw[d]![0]) };
}

/** The newest close against the one before it, as a fraction, with its day; null without two closes. */
export function dayChange(s: Series | null | undefined): { pct: number; date: string } | null {
    const n = s?.closes.length ?? 0;
    if (!s || n < 2 || !(s.closes[n - 2] > 0)) return null;
    return { pct: s.closes[n - 1] / s.closes[n - 2] - 1, date: s.dates[n - 1] };
}

/** About `n` round numbers inside lo..hi (steps of 1, 2, 2.5 or 5 times a power of ten). */
export function niceTicks(lo: number, hi: number, n = 4): number[] {
    const raw = (hi - lo) / n;
    if (!(raw > 0)) return [lo];
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw)!;
    const out: number[] = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)));
    return out;
}

/** How far outside the drawn closes our value may lie and still be drawn: further, and the price line would be squeezed flat. */
const REACH = 1.5;

export interface ChartView {
    /** Fractions of the plot: x from the left, y from the top. */
    pts: { x: number; y: number }[];
    /** Our value's line; null when there is none or it is too far from the closes to draw. */
    value: number | null;
    /** The range around our value, cut at the plot's edges; null when the line is not drawn. */
    band: { top: number; bottom: number } | null;
    yTicks: { v: number; y: number }[];
    xTicks: { date: string; x: number }[];
}

/** The closes and our value laid out for one plot. */
export function chartView(s: Series, ours: { base: number; low: number | null; high: number | null } | null): ChartView {
    const lo = Math.min(...s.closes);
    const hi = Math.max(...s.closes);
    const span = hi - lo || Math.max(Math.abs(hi) * 0.04, 0.5);
    const drawn = ours != null && ours.base >= lo - span * REACH && ours.base <= hi + span * REACH ? ours : null;
    const a = Math.min(lo, drawn?.base ?? lo) - span * 0.06;
    const b = Math.max(hi, drawn?.base ?? hi) + span * 0.06;
    const y = (v: number) => (b - v) / (b - a);
    const cut = (v: number) => Math.min(1, Math.max(0, v));
    const last = s.closes.length - 1;
    return {
        pts: s.closes.map((c, i) => ({ x: i / last, y: y(c) })),
        value: drawn ? y(drawn.base) : null,
        band: drawn && drawn.low != null && drawn.high != null ? { top: cut(y(drawn.high)), bottom: cut(y(drawn.low)) } : null,
        yTicks: niceTicks(a, b).map((v) => ({ v, y: y(v) })),
        xTicks: [0.1, 0.37, 0.63, 0.9].map((f) => Math.round(f * last)).map((i) => ({ date: s.dates[i], x: i / last })),
    };
}
