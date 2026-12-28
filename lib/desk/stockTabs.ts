// The stock page's tabs and their place in the URL (?view=valuation). Pure functions, no React.

export const STOCK_TABS = ['overview', 'valuation', 'analysis', 'news', 'more'] as const;
export type StockTab = (typeof STOCK_TABS)[number];

/** The tab a link opens: `?view=…`; an older link with only `?src=ai|claude` opens the valuation; anything else the overview. */
export function parseStockTab(p: { get(name: string): string | null }): StockTab {
    const v = p.get('view') as StockTab | null;
    if (v && STOCK_TABS.includes(v)) return v;
    return p.get('src') ? 'valuation' : 'overview';
}
