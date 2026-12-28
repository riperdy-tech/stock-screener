'use client';

// The app shell every desk surface renders inside: one sticky header (logo, search, nav), the notice banner,
// the 1280px content column, and a footer with the data dates and the disclaimer.
// The outermost element carries `.theme-light` (app/globals.css), which is how the desk gets the
// v3 light theme while /admin and the legacy pages stay dark.

import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import { APP_VERSION, CHANGELOG } from '@/lib/changelog';
import { useLanguage } from '@/components/LanguageContext';
import { AuthModal } from '@/components/AuthModal';
import { useAuth } from '@/lib/useAuth';
import { computeFreshness, computeHealth } from '@/lib/desk/health';
import { deskNotice } from '@/lib/desk/notice';
import { useDeskStatus } from '@/lib/desk/useDeskData';
import { FreshnessStrip } from './FreshnessStrip';
import { HeaderSearch } from './HeaderSearch';
import { HealthDrawer } from './HealthDrawer';
import { NoticeBanner } from './NoticeBanner';
import { Micro, Modal } from './primitives';

export type DeskTab = 'rankings' | 'track' | 'portfolio' | 'macro' | 'help';

// The tabs that sit in the mobile bar. Macro is a header link and lives under More on a phone.
const TABS: { id: DeskTab; key: 'navDesk' | 'navTrackRecord' | 'navPortfolio'; shortKey: 'navDesk' | 'navTrackShort' | 'navPortfolio'; href: string }[] = [
    { id: 'rankings', key: 'navDesk', shortKey: 'navDesk', href: '/?tab=rankings' },
    { id: 'track', key: 'navTrackRecord', shortKey: 'navTrackShort', href: '/track' },
    { id: 'portfolio', key: 'navPortfolio', shortKey: 'navPortfolio', href: '/?tab=portfolio' },
];

const LANGS = [{ code: 'en', label: 'English' }, { code: 'ko', label: '한국어' }, { code: 'zh', label: '繁體中文' }] as const;

function NavLink({ href, active, children }: { href: string; active?: boolean; children: React.ReactNode }) {
    return (
        <Link
            href={href}
            aria-current={active ? 'page' : undefined}
            className={clsx('whitespace-nowrap rounded-ctl px-2.5 py-1.5 text-[14px]', active ? 'bg-page font-semibold text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink')}
        >
            {children}
        </Link>
    );
}

const ARCHIVE = [['/lenses', 'archiveLenses'], ['/reports', 'navReports'], ['/youtube-strategy', 'archiveYoutube']] as const;

/** Closes an open menu on a press outside it and on Escape. */
function useMenu() {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent | TouchEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('touchstart', onDown);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onDown);
            document.removeEventListener('touchstart', onDown);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);
    return { open, setOpen, ref };
}

const ITEM = 'flex w-full items-baseline justify-between gap-4 px-4 py-2.5 text-left text-[14px] text-ink-2 hover:bg-hover hover:text-ink';

function LanguageSelect({ className }: { className: string }) {
    const { t, language, setLanguage } = useLanguage();
    return (
        <select
            aria-label={t('uiLanguage')}
            value={language}
            onChange={(e) => setLanguage(e.target.value as (typeof LANGS)[number]['code'])}
            className={clsx('cursor-pointer bg-transparent text-ink-2 hover:text-ink', className)}
        >
            {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
        </select>
    );
}

/** What both menus hold: help, on-demand, what's new, reload, then the retired pages. */
function MenuItems({ close, onChangelog, onReload, loading }: { close: () => void; onChangelog: () => void; onReload?: () => void; loading?: boolean }) {
    const { t } = useLanguage();
    return (
        <>
            <Link role="menuitem" href="/help" onClick={close} className={ITEM}>{t('deskHandbook')}</Link>
            <Link role="menuitem" href="/ondemand" onClick={close} className={ITEM}>{t('navOndemand')}</Link>
            <button type="button" role="menuitem" onClick={() => { close(); onChangelog(); }} className={ITEM}>
                {t('uiWhatsNew')} <span className="text-[12px] text-off">v{APP_VERSION}</span>
            </button>
            {onReload && (
                <button type="button" role="menuitem" onClick={() => { close(); onReload(); }} className={ITEM}>{loading ? t('deskLoading') : t('deskRefresh')}</button>
            )}
            <div className="mt-1 border-t border-rule-10 px-4 pb-1 pt-2.5 text-[12px] text-off">{t('navArchive')}</div>
            {ARCHIVE.map(([href, key]) => (
                <Link key={href} role="menuitem" href={href} onClick={close} className={ITEM}>{t(key)}</Link>
            ))}
        </>
    );
}

/** The header's "More" menu. */
function MoreMenu(p: { active: boolean; onChangelog: () => void; onReload?: () => void; loading?: boolean }) {
    const { t } = useLanguage();
    const { open, setOpen, ref } = useMenu();
    return (
        <div ref={ref} className="relative">
            <button
                type="button"
                onClick={() => setOpen(!open)}
                aria-haspopup="menu"
                aria-expanded={open}
                className={clsx('whitespace-nowrap rounded-ctl px-2.5 py-1.5 text-[14px]', p.active ? 'bg-page font-semibold text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink')}
            >
                {t('navMore')} <span aria-hidden className="text-off">▾</span>
            </button>
            {open && (
                <div role="menu" className="absolute right-0 top-full z-50 mt-1 w-60 overflow-hidden rounded-card border border-rule-14 bg-surface py-1">
                    <MenuItems close={() => setOpen(false)} onChangelog={p.onChangelog} onReload={p.onReload} loading={p.loading} />
                </div>
            )}
        </div>
    );
}

/** Mobile "More": a menu that opens above the tab bar. Macro lives here, with the pages the header holds. */
function MobileMore({ active, ...p }: { active: boolean; onChangelog: () => void; onReload?: () => void; loading?: boolean }) {
    const { t } = useLanguage();
    const { open, setOpen, ref } = useMenu();
    return (
        <div ref={ref} className="relative flex-1">
            <button
                type="button"
                onClick={() => setOpen(!open)}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label={t('navMoreMenu')}
                className={clsx('w-full py-3.5 text-center text-[12px]', active ? 'font-bold text-ink' : 'text-ink-2')}
            >
                {t('navMore')}
            </button>
            {open && (
                <div role="menu" className="absolute bottom-full right-0 z-40 w-60 max-w-[calc(100vw-16px)] overflow-hidden rounded-card border border-rule-14 bg-surface py-1">
                    <Link role="menuitem" href="/macro" onClick={() => setOpen(false)} className={ITEM}>{t('navMacro')}</Link>
                    <MenuItems close={() => setOpen(false)} {...p} />
                    <div className="border-t border-rule-10 sm:hidden"><LanguageSelect className="w-full px-3 py-2.5 text-[14px]" /></div>
                </div>
            )}
        </div>
    );
}

export function ChangelogModal({ onClose }: { onClose: () => void }) {
    return (
        <Modal onClose={onClose} labelledBy="changelog-title" className="max-w-2xl">
            <div className="flex items-baseline justify-between border-b border-rule-22 px-6 py-4">
                <h2 id="changelog-title" className="text-[18px] font-semibold">
                    What&apos;s new — v{APP_VERSION}
                </h2>
                <button onClick={onClose} aria-label="Close" className="text-[16px] text-ink-2 hover:text-ink">✕</button>
            </div>
            <div className="scroll-dark max-h-[70vh] overflow-y-auto px-6 py-5">
                {CHANGELOG.map((entry: any) => (
                    <section key={entry.version} className="mb-6 last:mb-0">
                        <div className="flex items-baseline gap-3">
                            <span className="border border-rule-24 px-2 py-0.5 font-mono text-[12px] text-accent">v{entry.version}</span>
                            <Micro>{entry.date}</Micro>
                        </div>
                        <h3 className="mt-2 text-[14.5px] font-bold text-ink">{entry.title}</h3>
                        <ul className="mt-2 space-y-1.5">
                            {(entry.changes ?? []).map((item: string, i: number) => (
                                <li key={i} className="border-l border-rule-24 pl-3 text-[13.5px] leading-relaxed text-ink-q">{item}</li>
                            ))}
                        </ul>
                    </section>
                ))}
            </div>
        </Modal>
    );
}

export function Shell({ tab, loading, onReload, children }: {
    tab?: DeskTab | null;
    loading?: boolean;
    onReload?: () => void;
    children: React.ReactNode;
}) {
    const { t } = useLanguage();
    const [showChangelog, setShowChangelog] = useState(false);
    const [showAuth, setShowAuth] = useState(false);
    const [showHealth, setShowHealth] = useState(false);
    // Auth state is read by the surfaces themselves; the shell only needs the buttons.
    const auth = useAuth();
    const status = useDeskStatus();
    const { fresh, health } = useMemo(() => {
        const now = Date.now();
        const f = computeFreshness(status, now);
        return { fresh: f, health: computeHealth(status, f, now) };
    }, [status]);

    // The app surface sits one step above the body ground so inset panels, transcript
    // viewers and tooltips can drop back to the page colour and still read as recessed.
    return (
        <div className="theme-light min-h-screen bg-surface font-sans text-ink">
            <header className="sticky top-0 z-40 border-b border-rule-14 bg-surface">
                <div className="mx-auto flex h-14 max-w-desk items-center gap-x-3 px-4 sm:gap-x-5 sm:px-8">
                    <Link href="/" className="text-[18px] font-bold tracking-head text-ink">Stockpeak</Link>
                    {/* It reads the address (useSearchParams), which a prerendered page may only do inside Suspense. */}
                    <Suspense fallback={<div className="min-w-0 flex-1 lg:max-w-[380px]" />}>
                        <HeaderSearch factor={status.factor} names={status.names} />
                    </Suspense>
                    <nav className="ml-auto hidden items-center gap-x-0.5 lg:flex">
                        {TABS.map((x) => (
                            <NavLink key={x.id} href={x.href} active={tab === x.id}>{t(x.key)}</NavLink>
                        ))}
                        <NavLink href="/macro" active={tab === 'macro'}>{t('navMacro')}</NavLink>
                        <MoreMenu active={tab === 'help'} onChangelog={() => setShowChangelog(true)} onReload={onReload} loading={loading} />
                    </nav>
                    <div className="flex items-center gap-x-3 max-lg:ml-auto">
                        <LanguageSelect className="hidden text-[13px] sm:block" />
                        {auth.ready && (auth.user ? (
                            <button onClick={() => auth.signOut()} className="whitespace-nowrap text-[14px] text-ink-2 hover:text-ink" title={auth.user.email || ''}>{t('logOut')}</button>
                        ) : (
                            <button onClick={() => setShowAuth(true)} className="whitespace-nowrap rounded-ctl border border-rule-24 px-3 py-1.5 text-[13px] font-semibold text-ink hover:bg-hover">{t('logIn')}</button>
                        ))}
                    </div>
                </div>
            </header>

            <NoticeBanner notice={deskNotice(fresh.phase, fresh.actionableCount, fresh.aiLoaded)} />

            <main className="mx-auto max-w-desk px-4 pb-10 sm:px-8">{children}</main>

            <footer className="mx-auto max-w-desk px-4 pb-24 sm:px-8 lg:pb-12">
                <FreshnessStrip
                    fresh={fresh}
                    health={health}
                    regime={status.regime}
                    market={status.market}
                    anchor={status.anchor}
                    onOpenHealth={() => setShowHealth(true)}
                />
                <p className="mt-2 text-[12px] leading-relaxed text-off">
                    {t('footerDisclaimer')}{' '}
                    <Link href="/help#disclaimer" className="text-accent hover:text-ink">{t('footerFull')}</Link>
                </p>
            </footer>

            {/* Mobile tab bar — the header nav is out of reach on a phone. */}
            <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-rule-14 bg-surface lg:hidden">
                {TABS.map((x) => (
                    <Link
                        key={x.id}
                        href={x.href}
                        className={clsx('flex-1 py-3.5 text-center text-[12px]',
                            tab === x.id ? 'font-bold text-ink' : 'text-ink-2')}
                    >
                        {t(x.shortKey)}
                    </Link>
                ))}
                <MobileMore active={tab === 'macro' || tab === 'help'} onChangelog={() => setShowChangelog(true)} onReload={onReload} loading={loading} />
            </nav>

            {showChangelog && <ChangelogModal onClose={() => setShowChangelog(false)} />}
            {showAuth && <AuthModal onClose={() => setShowAuth(false)} signIn={auth.signIn} signUp={auth.signUp} />}
            {showHealth && <HealthDrawer status={status} fresh={fresh} onClose={() => setShowHealth(false)} />}
        </div>
    );
}
