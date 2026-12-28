'use client';

// The desk's home surface: it owns the tab state and hands the cached
// data bag to whichever view is showing. Every panel lives under components/desk.
// The four legacy lenses live unchanged at /lenses.

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AuthModal } from './AuthModal';
import { buildRows } from '@/lib/desk/rankings';
import { useDeskData } from '@/lib/desk/useDeskData';
import { Shell } from './desk/Shell';
import { RankingsView } from './desk/rankings/RankingsView';
import { MyPortfolio } from './desk/portfolio/MyPortfolio';

type TabId = 'rankings' | 'portfolio';

export default function CockpitDashboard() {
    const [tab, setTab] = useState<TabId>('rankings');
    // The shell's nav links carry ?tab=…, so the header works identically from
    // every desk surface (including the ticker pages) without prop drilling.
    const searchParams = useSearchParams();
    const urlTab = searchParams.get('tab');
    useEffect(() => {
        if (urlTab === 'rankings' || urlTab === 'portfolio') setTab(urlTab);
    }, [urlTab]);
    // Every payload (and the private `mine` ledger merge) comes from one cached hook so
    // navigating to a ticker page and back never refetches the 16 MB of static JSON/CSV.
    const {
        factor, valuations, overlay, depth, opus, opusMeta, geminiC, analystTargets,
        ledgers, stockInfo, loading, reload, auth,
    } = useDeskData();
    const rows = useMemo(
        () => buildRows({ factor, depth, valuations, overlay, stockInfo })
            .map((r) => (opus[r.ticker] ? { ...r, opus: opus[r.ticker] } : r))
            .map((r) => (geminiC[r.ticker] ? { ...r, geminiC: geminiC[r.ticker] } : r)),
        [factor, depth, valuations, overlay, stockInfo, opus, geminiC],
    );
    const sources = useMemo(
        () => ({ targets: analystTargets, overlayAsOf: opusMeta?.analyst_as_of, overlaySource: opusMeta?.analyst_source }),
        [analystTargets, opusMeta],
    );
    const [showAuth, setShowAuth] = useState(false);

    return (
        <Shell tab={tab} loading={loading} onReload={reload}>
            <div className="pt-6">
                {tab === 'rankings' && (
                    <RankingsView rows={rows} factor={factor} stockInfo={stockInfo} sources={sources} />
                )}

                {tab === 'portfolio' && (
                    <div className="pb-4">
                        <MyPortfolio
                            rows={rows} sources={sources} ledgers={ledgers}
                            user={auth.user} onRequireLogin={() => setShowAuth(true)}
                        />
                    </div>
                )}

            </div>

            {showAuth && <AuthModal onClose={() => setShowAuth(false)} signIn={auth.signIn} signUp={auth.signUp} />}

        </Shell>
    );
}
