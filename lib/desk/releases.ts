// Analyst method releases, drawn as vertical rules on the track-record chart so a reader can see which
// stretch of the record each version made. Oldest first. Add one when a new valuation method goes live.

export interface Release { date: string; version: string }

export const ANALYST_RELEASES: Release[] = [
    { date: '2026-12-22', version: 'v3.9' },   // decided.v3.9 / decided.fin.v4 (rs2-local) and the AI book's restart (operator 2026-12-22): every BUY of the book's first run was valued by them; replaces the v3.8.5 mark of the old book
    { date: '2026-12-31', version: 'v5.9.1' }, // decided.v5.9.1 / decided.fin.v8.7 (rs2-local, 2026-12-31): flatter beta line (v4.8), tracked debt/bought-business/insurer/one-off fixes (v5.1-v5.8), stopped side income and share units (v5.9.1)
    { date: '2027-01-02', version: 'v5.10' },  // decided.v5.10 (rs2-local): the strict label also needs the value to hold at the profit companies with a similar record and price went on to earn (operator 2027-01-02)
];

/** Index on `dates` (trading days, oldest first) where a release dated `date` is drawn inside the window [r0, r1], or null.
 *  The first trading day on or after the release. A release after the last day on record is drawn at the last day, but only
 *  while the window ends there: the book has not traded on it yet. */
export function releaseIdx(dates: string[], date: string, r0: number, r1: number): number | null {
    if (r1 <= r0 || dates.length === 0) return null;
    const i = dates.findIndex((d) => d >= date);
    const at = i === -1 ? (r1 === dates.length - 1 ? r1 : null) : i;
    return at !== null && at >= r0 && at <= r1 ? at : null;
}
