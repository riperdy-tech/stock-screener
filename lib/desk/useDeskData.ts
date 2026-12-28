'use client';

// One data bag for every desk surface (rankings, detail, track record, portfolio).
//
// The payloads are large — factor_scores.json ~4 MB and stocks.csv ~12 MB, the
// latter hand-parsed character by character — so results are memoised at module
// level. Navigating rankings → /t/TICKER → back must not refetch or reparse
// anything; only an explicit reload() drops the cache.

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/useAuth';
import {
    fetchAnalystTargets, fetchChainManifest, fetchDepthOutcomes, fetchEnginePrices, fetchDepthOverlay, fetchFactorScores, fetchGeminiCOverlay, fetchMacroEvents, fetchMriCostOfCapital,
    fetchMriRegime, fetchOverlaySignals, fetchMriMarketState, fetchMriEconomyState, fetchMriDriverExposures, fetchMriDailyRead, fetchStockDriverFlags,
    fetchMriDailySummary, fetchMriMacroFeatures, fetchMriRegimeTimeline, fetchMriRiskState, fetchMriSectorRanking, fetchMriSectorValidation,
    fetchMriCloudDaily, fetchMriCloudExport, fetchMriCombined, fetchMriDataHealth, fetchMriHistoryIndex, fetchMriNber, fetchMriNewsAccumulation,
    fetchMriNewsMonitoring, fetchMriNewsScores, fetchMriNewsSources, fetchMriSnapshotManifest,
    fetchOpusOverlay, fetchPaperLedgers, fetchStocks,
    fetchValuationModels,
    type AnalystTargetsPayload, type ChainManifest, type DepthOverlayPayload, type EnginePrices, type DepthVerdict, type FactorScoresPayload,
    type GeminiCOverlayPayload, type GeminiCRow, type MacroEventsPayload, type MriCostOfCapital, type MriRegime, type ValuationModel,
    type MriCloudDaily, type MriCloudExport, type MriCombinedDiagnostic, type MriDataHealth, type MriHistoryIndex, type MriNberBenchmark,
    type MriNewsAccumulation, type MriNewsMonitoring, type MriNewsScoreReport, type MriNewsSources, type MriSnapshotManifest,
    type MriDailySummary, type MriMacroFeatures, type MriRegimeTimeline, type MriRiskState, type MriMarketState, type MriEconomyState, type MriDriverExposures, type MriDailyRead, type StockDriverFlags, type MriSectorRanking, type MriSectorValidation, type OpusOverlayPayload, type OpusVerdict,
} from '@/lib/data-service';

export interface StockInfo {
    name: string;
    sector: string;
    industry: string;
    /** What the company does, from the screener file; empty when it has none. */
    description: string;
    price: number;
    marketCap: number;
    /** Screener metrics for the Key financials panel. Sparse — roughly 49–99%
     *  populated depending on the field, so every cell there null-guards. */
    metrics: StockMetrics;
    /** The row's own last price date when it is older than the priced session (stocks.json `price_older_than_asof`), else null. */
    priceOlderThan: string | null;
}

/**
 * Only the fields the desk renders. `fetchStocks` already scales the four ratio
 * fields to percentage points, so they arrive as 24.2 rather than 0.242 — the
 * panel formats them as-is.
 */
export interface StockMetrics {
    priceToSales: number | null;
    pegRatio: number | null;
    priceToBook: number | null;
    epsTtm: number | null;
    forwardEpsEstimate: number | null;
    fiveYearAveragePe: number | null;
    /** percentage points */
    revenueGrowth: number | null;
    /** percentage points */
    grossMargin: number | null;
    /** percentage points */
    roic: number | null;
    zScore: number | null;
    /** percentage points */
    insiderOwnership: number | null;
    ocf: number | null;
    capex: number | null;
}

export interface DeskData {
    factor: FactorScoresPayload | null;
    valuations: Record<string, ValuationModel>;
    overlay: Record<string, any>;
    depth: Record<string, DepthVerdict>;
    depthMeta: { generated_at: string | null; count: number; actionable_count: number | null };
    /** Opus valuation verdicts by ticker (opus_overlay.json, SPEC opus_v1): paper-only, never part of `depth`. Empty when the file is absent. */
    opus: Record<string, OpusVerdict>;
    /** The Opus file's own totals, for the Desk's summary line. Null when the file is absent. */
    opusMeta: Pick<OpusOverlayPayload, 'generated_at' | 'count' | 'verdict_counts' | 'analyst_as_of' | 'analyst_source'> | null;
    /** The AI analysis by ticker (gemini_c_overlay.json): the Desk's AI column, with a verdict. Empty when the file is absent. */
    geminiC: Record<string, GeminiCRow>;
    /** The Gemini file's own totals, for the Desk's summary line. Null when the file is absent. */
    geminiCMeta: Pick<GeminiCOverlayPayload, 'generated_at' | 'count' | 'valued_count' | 'verdict_counts'> | null;
    /** The analysts' targets by ticker (analyst_targets.json). An empty map when the file is absent. */
    analystTargets: AnalystTargetsPayload;
    /** MRI news candidates index (display only). Null when the file is absent. */
    macroEvents: MacroEventsPayload | null;
    /** Measured sensitivities by ticker (display only). Null when the file is absent. */
    driverFlags: StockDriverFlags | null;
    ledgers: any | null;
    stockInfo: Record<string, StockInfo>;
    /** Pipeline status files. Each is null when its file did not load; none blocks the page. */
    manifest: ChainManifest | null;
    regime: MriRegime | null;
    anchor: MriCostOfCapital | null;
    /** The session the prices are for: the engine's price file when it says (`YYYY-MM-DD`), else the newest per-row quote stamp in stocks.csv ("YYYY-MM-DD HH:mm"). Null when none. */
    pricesAsOf: string | null;
    /** The priced session from the engine's price file only; null when that file did not say. */
    priceSession: string | null;
}

const EMPTY: DeskData = {
    factor: null, valuations: {}, overlay: {},
    depth: {}, depthMeta: { generated_at: null, count: 0, actionable_count: null }, opus: {}, opusMeta: null, geminiC: {}, geminiCMeta: null, analystTargets: { tickers: {} }, macroEvents: null, driverFlags: null,
    ledgers: null, stockInfo: {},
    manifest: null, regime: null, anchor: null, pricesAsOf: null, priceSession: null,
};

// ── module-level promise cache ────────────────────────────────────────────
const cache = new Map<string, Promise<any>>();

function cached<T>(key: string, loader: () => Promise<T>): Promise<T> {
    const hit = cache.get(key);
    if (hit) return hit as Promise<T>;
    const p = loader().catch((e) => { cache.delete(key); throw e; });
    cache.set(key, p);
    return p;
}

// Hooks that show derived status (the shell) re-read after an invalidation.
const invalidationListeners = new Set<() => void>();

/** Drop every cached payload so the next load hits the network. */
export function invalidateDeskCache() {
    cache.clear();
    invalidationListeners.forEach((fn) => fn());
}

/** 0 / NaN / undefined all mean "not stored" in the screener CSV. */
const nz = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v !== 0 ? v : null;

/** Newest `Last_Updated` stamp among the screener rows; the stamps share one sortable format. */
function latestQuoteStamp(rows: { lastUpdated?: string }[] | undefined): string | null {
    let latest: string | null = null;
    for (const r of rows ?? []) {
        if (r.lastUpdated && (latest === null || r.lastUpdated > latest)) latest = r.lastUpdated;
    }
    return latest;
}

/** What the shell shows as "prices as of": the engine's priced session when the file says it, else the newest CSV quote stamp. */
function priceStamps(csv: { lastUpdated?: string }[] | undefined, ep: EnginePrices | null) {
    return { pricesAsOf: ep?.asof ?? latestQuoteStamp(csv), pricesRefreshedAt: ep?.refreshedAt ?? null };
}

async function loadBag(): Promise<Omit<DeskData, 'ledgers'> & { ledgers: any }> {
    // The status files are optional context: a failure in one resolves to null and never rejects
    // the bag, so the verdict list still renders.
    const optional = <T,>(key: string, loader: () => Promise<T | null>) =>
        cached(key, loader).catch(() => null as T | null);
    const [f, v, ov, pl, s, dp, manifest, regime, anchor, op, me, gc, ep, at, dfl] = await Promise.all([
        cached('factor', fetchFactorScores),
        cached('valuations', fetchValuationModels),
        cached('overlay', fetchOverlaySignals),
        cached('ledgers', fetchPaperLedgers),
        cached('stocks', () => fetchStocks('US')),
        cached('depth', fetchDepthOverlay),
        optional('manifest', fetchChainManifest),
        optional('regime', fetchMriRegime),
        optional('anchor', fetchMriCostOfCapital),
        optional('opus', fetchOpusOverlay),
        optional('macroEvents', fetchMacroEvents),
        optional('geminiC', fetchGeminiCOverlay),
        optional('enginePrices', fetchEnginePrices),
        optional('analystTargets', fetchAnalystTargets),
        optional('driverFlags', fetchStockDriverFlags),
    ]);

    const stockInfo: Record<string, StockInfo> = {};
    for (const row of ((s?.data ?? []) as any[])) {
        if (row.symbol) {
            stockInfo[row.symbol] = {
                name: row.name, sector: row.sector, industry: row.industry, description: row.description ?? '',
                // The engine's price file wins; the CSV price is kept only for a name it does not carry (or when it did not load).
                price: ep?.rows[row.symbol]?.price ?? row.price, marketCap: row.marketCap,
                priceOlderThan: ep?.rows[row.symbol]?.olderThan ?? null,
                // fetchStocks zero-fills missing numbers; 0 is not a real ratio for
                // any of these, so it is normalised back to null for the panel.
                metrics: {
                    priceToSales: nz(row.priceToSales),
                    pegRatio: nz(row.pegRatio),
                    priceToBook: nz(row.priceToBook),
                    epsTtm: nz(row.epsTtm),
                    forwardEpsEstimate: nz(row.forwardEpsEstimate),
                    fiveYearAveragePe: nz(row.fiveYearAveragePe),
                    revenueGrowth: nz(row.revenueGrowth),
                    grossMargin: nz(row.grossMargin),
                    roic: nz(row.roic),
                    zScore: nz(row.zScore),
                    insiderOwnership: nz(row.insiderOwnership),
                    ocf: nz(row.ocf),
                    capex: nz(row.capex),
                },
            };
        }
    }

    const depthPayload = dp as DepthOverlayPayload | null;
    const opusPayload = op as OpusOverlayPayload | null;
    const geminiCPayload = gc as GeminiCOverlayPayload | null;
    return {
        factor: f,
        valuations: v?.tickers ?? {},
        overlay: ov?.tickers ?? {},
        depth: depthPayload?.tickers ?? {},
        depthMeta: {
            generated_at: depthPayload?.generated_at ?? null,
            count: depthPayload?.count ?? 0,
            // Legacy overlays carry no top-level count: count the passing rows instead.
            actionable_count: depthPayload == null ? null
                : depthPayload.actionable_count
                    ?? Object.values(depthPayload.tickers ?? {}).filter((d) => d.actionable === true).length,
        },
        opus: (op as OpusOverlayPayload | null)?.tickers ?? {},
        opusMeta: opusPayload ? { generated_at: opusPayload.generated_at, count: opusPayload.count, verdict_counts: opusPayload.verdict_counts, analyst_as_of: opusPayload.analyst_as_of, analyst_source: opusPayload.analyst_source } : null,
        geminiC: geminiCPayload?.tickers ?? {},
        geminiCMeta: geminiCPayload ? { generated_at: geminiCPayload.generated_at, count: geminiCPayload.count, valued_count: geminiCPayload.valued_count, verdict_counts: geminiCPayload.verdict_counts } : null,
        analystTargets: at ?? { tickers: {} },
        macroEvents: (me as MacroEventsPayload | null) ?? null,
        driverFlags: (dfl as StockDriverFlags | null) ?? null,
        ledgers: pl,
        stockInfo,
        manifest, regime, anchor,
        pricesAsOf: priceStamps(s?.data as { lastUpdated?: string }[] | undefined, ep).pricesAsOf,
        priceSession: ep?.asof ?? null,
    };
}

/** What the shell's freshness strip and health drawer read. Raw cached payloads, filled as each arrives. */
export interface DeskStatus {
    factor: FactorScoresPayload | null;
    depth: DepthOverlayPayload | null;
    geminiC: GeminiCOverlayPayload | null;
    ledgers: any | null;  // eslint-disable-line @typescript-eslint/no-explicit-any -- raw paper_ledgers.json
    manifest: ChainManifest | null;
    regime: MriRegime | null;
    /** The daily market state (the strip's macro chip); null when its file did not load. */
    market: MriMarketState | null;
    anchor: MriCostOfCapital | null;
    pricesAsOf: string | null;
    /** When the post-close price refresh last ran, null when the file does not say. */
    pricesRefreshedAt: string | null;
    /** Company names by ticker, for the header's search; null until the file is in. */
    names: Record<string, { name: string | null }> | null;
}

const EMPTY_STATUS: DeskStatus = {
    factor: null, depth: null, geminiC: null, ledgers: null, manifest: null, regime: null, market: null, anchor: null, pricesAsOf: null, pricesRefreshedAt: null, names: null,
};

/**
 * Status for the shell, which renders on pages (like /ondemand) that do not use useDeskData. It
 * shares the module-level cache with the bag, so on the desk and ticker pages it adds no fetches.
 * Each file lands independently and a failure leaves that field null.
 */
export function useDeskStatus(): DeskStatus {
    const [status, setStatus] = useState<DeskStatus>(EMPTY_STATUS);

    useEffect(() => {
        let alive = true;
        const put = (patch: Partial<DeskStatus>) => { if (alive) setStatus((prev) => ({ ...prev, ...patch })); };
        const run = () => {
            cached('factor', fetchFactorScores).then((factor) => put({ factor })).catch(() => { });
            cached('depth', fetchDepthOverlay).then((depth) => put({ depth })).catch(() => { });
            cached('geminiC', fetchGeminiCOverlay).then((geminiC) => put({ geminiC })).catch(() => { });
            cached('ledgers', fetchPaperLedgers).then((ledgers) => put({ ledgers })).catch(() => { });
            cached('manifest', fetchChainManifest).then((manifest) => put({ manifest })).catch(() => { });
            cached('regime', fetchMriRegime).then((regime) => put({ regime })).catch(() => { });
            cached('macro_market', fetchMriMarketState).then((market) => put({ market })).catch(() => { });
            cached('anchor', fetchMriCostOfCapital).then((anchor) => put({ anchor })).catch(() => { });
            Promise.all([
                cached('stocks', () => fetchStocks('US')),
                cached('enginePrices', fetchEnginePrices).catch(() => null),
            ])
                .then(([s, ep]) => {
                    const rows = (s?.data ?? []) as { symbol?: string; name?: string; lastUpdated?: string }[];
                    put({ ...priceStamps(rows, ep), names: Object.fromEntries(rows.filter((r) => r.symbol).map((r) => [r.symbol, { name: r.name ?? null }])) });
                })
                .catch(() => { });
        };
        run();
        invalidationListeners.add(run);
        return () => { alive = false; invalidationListeners.delete(run); };
    }, []);

    return status;
}

/**
 * depth_outcomes.json for the Track record scoreboard. Shares the module cache, so only the track
 * page fetches it; a failure leaves it null and the page says so instead of showing zeros.
 */
export function useDepthOutcomes(): { outcomes: any | null; loaded: boolean } {  // eslint-disable-line @typescript-eslint/no-explicit-any -- raw depth_outcomes.json
    const [state, setState] = useState<{ outcomes: any | null; loaded: boolean }>({ outcomes: null, loaded: false });  // eslint-disable-line @typescript-eslint/no-explicit-any -- raw depth_outcomes.json
    useEffect(() => {
        let alive = true;
        const run = () => {
            cached('outcomes', fetchDepthOutcomes)
                .then((outcomes) => { if (alive) setState({ outcomes, loaded: true }); })
                .catch(() => { if (alive) setState({ outcomes: null, loaded: true }); });
        };
        run();
        invalidationListeners.add(run);
        return () => { alive = false; invalidationListeners.delete(run); };
    }, []);
    return state;
}

/**
 * The three files the Macro page reads. Each lands independently; `loaded` flips once that file's
 * request has settled, so the page can tell "still loading" from "did not load" (null + loaded).
 */
export interface MacroData {
    regime: MriRegime | null;
    anchor: MriCostOfCapital | null;
    factor: FactorScoresPayload | null;
    loaded: { regime: boolean; anchor: boolean; factor: boolean };
}

export function useMacroData(): MacroData {
    const [state, setState] = useState<MacroData>({
        regime: null, anchor: null, factor: null, loaded: { regime: false, anchor: false, factor: false },
    });
    useEffect(() => {
        let alive = true;
        const settle = <K extends 'regime' | 'anchor' | 'factor'>(key: K, value: MacroData[K]) => {
            if (alive) setState((prev) => ({ ...prev, [key]: value, loaded: { ...prev.loaded, [key]: true } }));
        };
        const run = () => {
            cached('regime', fetchMriRegime).then((v) => settle('regime', v)).catch(() => settle('regime', null));
            cached('anchor', fetchMriCostOfCapital).then((v) => settle('anchor', v)).catch(() => settle('anchor', null));
            cached('factor', fetchFactorScores).then((v) => settle('factor', v)).catch(() => settle('factor', null));
        };
        run();
        invalidationListeners.add(run);
        return () => { alive = false; invalidationListeners.delete(run); };
    }, []);
    return state;
}

/** The six extra MRI files the Macro page's tabs read (WO_MP1). Same shape as `useMacroData`: a null with `loaded` true means "did not load". */
export interface MacroPanelData {
    daily: MriDailySummary | null;
    timeline: MriRegimeTimeline | null;
    features: MriMacroFeatures | null;
    ranking: MriSectorRanking | null;
    validation: MriSectorValidation | null;
    risk: MriRiskState | null;
    market: MriMarketState | null;
    economy: MriEconomyState | null;
    exposures: MriDriverExposures | null;
    dailyRead: MriDailyRead | null;
    loaded: Record<'daily' | 'timeline' | 'features' | 'ranking' | 'validation' | 'risk' | 'market' | 'economy' | 'exposures' | 'dailyRead', boolean>;
}

export function useMacroPanelData(): MacroPanelData {
    const [state, setState] = useState<MacroPanelData>({
        daily: null, timeline: null, features: null, ranking: null, validation: null, risk: null,
        market: null, economy: null, exposures: null, dailyRead: null,
        loaded: {
            daily: false, timeline: false, features: false, ranking: false, validation: false, risk: false,
            market: false, economy: false, exposures: false, dailyRead: false,
        },
    });
    useEffect(() => {
        let alive = true;
        const settle = (key: keyof MacroPanelData['loaded'], value: unknown) => {
            if (alive) setState((prev) => ({ ...prev, [key]: value, loaded: { ...prev.loaded, [key]: true } }));
        };
        const load = (key: keyof MacroPanelData['loaded'], loader: () => Promise<unknown>) =>
            cached(`macro_${key}`, loader).then((v) => settle(key, v)).catch(() => settle(key, null));
        const run = () => {
            load('daily', fetchMriDailySummary);
            load('timeline', fetchMriRegimeTimeline);
            load('features', fetchMriMacroFeatures);
            load('ranking', fetchMriSectorRanking);
            load('validation', fetchMriSectorValidation);
            load('risk', fetchMriRiskState);
            load('market', fetchMriMarketState);
            load('economy', fetchMriEconomyState);
            load('exposures', fetchMriDriverExposures);
            load('dailyRead', fetchMriDailyRead);
        };
        run();
        invalidationListeners.add(run);
        return () => { alive = false; invalidationListeners.delete(run); };
    }, []);
    return state;
}

/**
 * The files the MRI's cloud news job writes (WO_MP2), plus the snapshot manifest that carries each one's own date. Same shape as
 * `useMacroPanelData`: a null with `loaded` true means "did not load".
 */
export interface MacroCloudData {
    manifest: MriSnapshotManifest | null;
    health: MriDataHealth | null;
    newsScores: MriNewsScoreReport | null;
    combined: MriCombinedDiagnostic | null;
    monitoring: MriNewsMonitoring | null;
    accumulation: MriNewsAccumulation | null;
    history: MriHistoryIndex | null;
    nber: MriNberBenchmark | null;
    sources: MriNewsSources | null;
    cloudDaily: MriCloudDaily | null;
    cloudExport: MriCloudExport | null;
    loaded: Record<Exclude<keyof MacroCloudData, 'loaded'>, boolean>;
}

const CLOUD_LOADERS: Record<Exclude<keyof MacroCloudData, 'loaded'>, () => Promise<unknown>> = {
    manifest: fetchMriSnapshotManifest,
    health: fetchMriDataHealth,
    newsScores: fetchMriNewsScores,
    combined: fetchMriCombined,
    monitoring: fetchMriNewsMonitoring,
    accumulation: fetchMriNewsAccumulation,
    history: fetchMriHistoryIndex,
    nber: fetchMriNber,
    sources: fetchMriNewsSources,
    cloudDaily: fetchMriCloudDaily,
    cloudExport: fetchMriCloudExport,
};

export function useMacroCloudData(): MacroCloudData {
    const keys = Object.keys(CLOUD_LOADERS) as (keyof MacroCloudData['loaded'])[];
    const [state, setState] = useState<MacroCloudData>(() => ({
        manifest: null, health: null, newsScores: null, combined: null, monitoring: null, accumulation: null, history: null,
        nber: null, sources: null, cloudDaily: null, cloudExport: null,
        loaded: Object.fromEntries(keys.map((k) => [k, false])) as MacroCloudData['loaded'],
    }));
    useEffect(() => {
        let alive = true;
        const settle = (key: keyof MacroCloudData['loaded'], value: unknown) => {
            if (alive) setState((prev) => ({ ...prev, [key]: value, loaded: { ...prev.loaded, [key]: true } }));
        };
        const run = () => {
            for (const key of keys) {
                cached(`macro_cloud_${key}`, CLOUD_LOADERS[key]).then((v) => settle(key, v)).catch(() => settle(key, null));
            }
        };
        run();
        invalidationListeners.add(run);
        return () => { alive = false; invalidationListeners.delete(run); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `keys` is a constant list
    }, []);
    return state;
}

/**
 * Loads (or reuses) every desk payload and merges the signed-in user's private
 * `mine` ledger from Supabase, which lives outside paper_ledgers.json.
 */
export function useDeskData() {
    const auth = useAuth();
    const [data, setData] = useState<DeskData>(EMPTY);
    const [loading, setLoading] = useState(true);

    const load = useCallback(async () => {
        setLoading(true);
        const bag = await loadBag();
        setData(bag);
        setLoading(false);
    }, []);

    const reload = useCallback(async () => {
        invalidateDeskCache();
        await load();
    }, [load]);

    useEffect(() => { load(); }, [load]);

    // Background listener: polls every 25s + on window focus. It reads the small chain manifest (a few KB), not a data
    // file, and reloads the desk only when the manifest's run changes, i.e. when a chain run has published new data.
    const manifestKey = data.manifest?.run_id ?? data.manifest?.finished_at ?? null;
    useEffect(() => {
        let active = true;
        const checkSweepUpdate = async () => {
            if (loading) return;
            try {
                const res = await fetch(`/data/chain_manifest.json?t=${Date.now()}`);
                if (!res.ok) return;
                const fresh = await res.json();
                const key = fresh?.run_id ?? fresh?.finished_at ?? null;
                if (active && key && key !== manifestKey) {
                    invalidateDeskCache();
                    await load();
                }
            } catch {}
        };

        const interval = setInterval(checkSweepUpdate, 25000);
        const onFocus = () => { checkSweepUpdate(); };
        window.addEventListener('focus', onFocus);
        return () => {
            active = false;
            clearInterval(interval);
            window.removeEventListener('focus', onFocus);
        };
    }, [manifestKey, loading, load]);

    // The private `mine` book is RLS-scoped, so it re-attaches on every auth change.
    useEffect(() => {
        if (!auth.ready) return;
        let cancelled = false;
        (async () => {
            let mine: any = undefined;
            if (supabase && auth.user) {
                const { data: row } = await supabase
                    .from('user_mine_ledgers').select('data').eq('user_id', auth.user.id).maybeSingle();
                mine = row?.data?.ledger;
            }
            if (cancelled) return;
            setData((prev) => prev.ledgers
                ? { ...prev, ledgers: { ...prev.ledgers, ledgers: { ...prev.ledgers.ledgers, mine } } }
                : prev);
        })();
        return () => { cancelled = true; };
    }, [auth.user, auth.ready]);

    return { ...data, loading, reload, auth };
}
