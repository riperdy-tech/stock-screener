// Analyst method releases, drawn as vertical rules on the track-record chart so a reader can see which
// stretch of the record each version made. Oldest first. Add one when a new valuation method goes live.

export interface Release { date: string; version: string }

export const ANALYST_RELEASES: Release[] = [
    { date: '2026-12-22', version: 'v3.9' },   // decided.v3.9 / decided.fin.v4 (rs2-local) and the AI book's restart (operator 2026-12-22): every BUY of the book's first run was valued by them; replaces the v3.8.5 mark of the old book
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
