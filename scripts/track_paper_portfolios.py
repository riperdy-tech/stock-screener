"""track_paper_portfolios.py — live paper-trading ledgers (Track Record tab).

The honest, forward meter the ecosystem review (§H) prescribes: from
inception onward, simulate ACTUALLY FOLLOWING the system day by day and
record what happens. Live books:

  equal    — equal-weight basket of every research_now name (factor_scores).
             Pure selection test, no sizing effects.
  rn_depth — equal-weight basket of research_now/watchlist names carrying an
             "undervalued" RS2 depth verdict (depth_overlay.json). The AI book.
  ai_book  — equal-weight basket of every stock the AI analyst's filings read gives BUY
  ai_book_limits — the AI book under the limits set for real money (operator 2026-12-25); paper only
  ai_book_conviction — portfolioized AI book: tiered 2.5-6% conviction sizing, WATCH hold band,
             swap hysteresis, split-safe value-cut guard and upside-ordered trimming (2026-12-31); paper only
             (gemini_c_overlay.json), whether or not it is on the screener list today.
             It changes when a verdict changes. Started 2026-11-27 (operator). Paper only.
  mine     — the user's actual holdings (public/data/my_portfolio.json, written
             by the My Portfolio UI). Unitized like a fund: edits are treated
             as deposits/withdrawals that buy/sell units, so adding money never
             fakes performance. "Did I beat my own system?"

  RETIRED (frozen in paper_ledgers.json, no longer computed): code_book / qwen_book
  (the monthly formation books, stopped 2026-11-27 by the operator), rn_gemini (October's interim
  Gemini book; its verdict file was removed 2026-11-16 by the operator), plan / plan2 (the
  Kelly plan books, retired 2026-08-27), plan3 (momentum sleeve,
  retired 2026-08-27), and the *_llm overlay lane (plan_llm / plan2_llm /
  equal_llm, retired 2026-08-26 in the depth migration).

Mechanics: trade-on-change only (buy on entry to the target set, sell on
exit; held positions drift). 10 bps transaction cost per side. Marks come
from stocks.json prices (fresh from the daily fetch); missing marks carry
the last price and are flagged stale. Benchmarks are the closes of the SAME session.

A row is keyed by the SESSION DATE of the prices it marks (stocks.json
`_meta.price_asof`, stamped by refresh_prices.py), not by the run date. A run writes
a row only for a completed session newer than the ledger's last row, with the
benchmark's close for that session; a run on intraday prices (no valid stamp), on
a session already recorded, or without the benchmark's close writes none. New rows
carry `price_session`; rows written before 2026-11-12 do not (they are keyed by UTC
run date, and weekend rows repeat Friday). Per-user `mine` ledgers may re-run their
own session (idempotent: same-date rerun rewinds to the day's opening state).

Usage:
    python scripts/track_paper_portfolios.py                 # as of today
    python scripts/track_paper_portfolios.py --as-of 2026-06-15   # testing
State: public/data/paper_ledgers.json (append-only history inside).
"""

import argparse
import collections
import copy
import json
import math
import os
import re
import sys
import time
from datetime import date, datetime, timezone
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "public" / "data"
STOCKS_JSON = DATA / "stocks.json"
FACTOR_SCORES_JSON = DATA / "factor_scores.json"
DEPTH_OVERLAY_JSON = DATA / "depth_overlay.json"             # RS2 depth verdicts — rn_depth ledger targets
CIK_MAP_JSON = DATA / "cik_map.json"                         # {ticker: the SEC's company number}: two share classes, one company
GEMINI_C_OVERLAY_JSON = DATA / "gemini_c_overlay.json"       # the filings read by Gemini and Claude Opus (rs2-local gemini_ondemand): the Claude books follow it once it covers the list
OPUS_OVERLAY_JSON = DATA / "opus_overlay.json"               # Opus valuation verdicts (SPEC opus_v1) — rn_opus ledger targets (paper only)
V4_PAPER_OVERLAY_JSON = DATA / "v4_paper_overlay.json"       # engine v2.1 shadow verdicts, EXPERIMENTAL and unpromoted — rn_v4 targets (paper only)
# The old llm_overlay.json / portfolio_plan_llm.json lane (plan_llm/plan2_llm/equal_llm)
# was RETIRED in the depth migration (2026-08-26); rn_depth is the depth paper book.
PORTFOLIO_PLAN_MOMO_JSON = DATA / "portfolio_plan_momo.json"  # plan3 momentum sleeve
MY_PORTFOLIO_JSON = DATA / "my_portfolio.json"
LEDGERS_JSON = DATA / "paper_ledgers.json"
DIVIDENDS_JSON = DATA / "dividends.json"
MARKET_STATE_JSON = DATA / "mri" / "market_state.json"        # the MRI's market state; each ledger row records the day's step (annotation only)
RISK_STATE_JSON = DATA / "mri" / "risk_state.json"            # the MRI's risk dial; its month_decision block drives equal_dial (paper only)

# Ex-dividend calendar for the run, {ticker: [[ex_date, per_share_amount], ...]}.
# Stashed module-side so the credit step can reach it without threading the arg
# through run_target_ledger / run_mine_ledger.
dividends_holder = {}

# Per-ticker price freshness for the run: {"asof": {ticker: "YYYY-MM-DD"},
# "snapshot_date": "YYYY-MM-DD"} read off stocks.json Last_Updated. Stashed
# module-side for the same reason as dividends_holder — mark_price is called from
# a dozen places and threading the map through all of them buys nothing. Empty
# means "no freshness metadata", which price_is_stale reads as fresh.
price_asof_holder = {}

COST_BPS = 25  # real KIS overseas commission per side (user 2026-07-20); was 10 (idealized)
BENCHMARKS = ["IWM", "SPY", "QQQ", "SOXX", "DRAM", "SOXL", "AGG"]  # small-cap, S&P500, Nasdaq-100, semis, memory; SOXL (3x semis) and AGG
# (US bonds, the 40 of the 60/40 the Track page draws from SPY and AGG) added 2026-11-27, operator: the AI book is read against these
PRIMARY_BENCHMARK = "IWM"
START_NAV = 100.0
POST_EXIT_DAYS = 30

# ── plan3 · bold (momentum sleeve) risk machinery ────────────────────────────
# Offense lives in build_momo_plan.py (weekly momentum rank + daily regime
# throttle). Defense lives HERE because only the tracker marks daily:
#   trailing stop — per-position, off the high-water mark since entry;
#   cooldown     — a stopped-out name may not re-enter for N calendar days,
#                  so a crash can't re-buy itself the next run (the JLHL loop);
#   kill switch  — tiers on the LEDGER's own drawdown from peak NAV. Gross is
#                  cut at -15%/-20%, and at -25% the book liquidates and HALTS
#                  (state.halted) until manually reset. (User 2026-07-13: "let
#                  it run hotter" — original tiers were -10/-15/-20.)
# Tier recovery uses ~2pt hysteresis so a NAV oscillating on a boundary does
# not churn gross up and down every day. All of this state lives inside
# ledger["state"] so the same-day rewind restores it (idempotent reruns).
PLAN3_TRAIL_STOP = 0.15        # exit at 15% off the position's high-water mark
PLAN3_COOLDOWN_DAYS = 14       # calendar days (~10 trading days) re-entry ban
PLAN3_REBAL_BAND = 0.25        # rebalance only outside +/-25% of target value
PLAN3_MIN_TRADE = 0.05         # NAV pts; skip dust trades the band lets through
PLAN3_DD_HALF = -0.15          # ledger DD tiers: half gross
PLAN3_DD_QUARTER = -0.20       # quarter gross
PLAN3_DD_KILL = -0.25          # liquidate + halt
PLAN3_TIER_HYSTERESIS = 0.02   # recover a tier only this far above its trigger

# Operator 2026-12-22, "Pause the book ... I want to restart" it: a new AI book from this session on, from cash at START_NAV, buying every BUY
# name at that session's close. The book before it keeps its whole record under AI_BOOK_OLD, never advanced again.
AI_BOOK_START, AI_BOOK_OLD = "2026-12-22", "ai_book_to_2026-12-21"

# ── source-health gates ──────────────────────────────────────────────────────
# A name absent from a target set means one of two things, and they demand
# opposite responses: it was EVALUATED and demoted (sell), or it was NOT
# EVALUATED (hold — we know nothing). The old collapse breaker could not tell
# them apart, so it inferred "upstream failure" from the *portfolio's* reaction
# (>25% of holdings exiting at once) — a proxy that is perfectly correlated with
# a genuine market crash, i.e. it fired hardest exactly when it should not.
# These gates check the INPUT instead, and unknown-vs-demoted is decided per
# name, so no time-delay counter is needed.
FACTOR_MAX_AGE_H = 36        # factor_scores.json content age (generated_at)
SCORED_COUNT_MIN_RATIO = 0.9  # vs the last healthy run
ALERT_RETENTION_DAYS = 7      # how long a held/underfunded alert stays on the site banner
# Fund an entrant only when the cash covers at least this much of its target weight.
# Nothing ever tops a position back up (this function only trims overweights), so a
# badly-underfunded entrant would stay underweight indefinitely — defer it instead and
# let it re-enter at full size once an exit frees cash. The 10% slack absorbs the
# transaction cost of the trims that raised the cash (trimming $100 to a $50 target
# returns $49.95 at 10bps) and tolerates a mild underweight in preference to holding
# no position at all.
ENTRY_FUND_TOL = 0.90

# Bands that mean "this name was not evaluated today", as opposed to "evaluated
# and did not make the cut". `insufficient_factors` is emitted by score_factors
# when a name cannot be scored; a missing entry means the same thing.
UNEVALUATED_BANDS = (None, "insufficient_factors")


def evaluated_quant(entry):
    """True if the quant engine actually banded this name today."""
    return bool(entry) and entry.get("fct_band") not in UNEVALUATED_BANDS


def evaluated_llm(entry):
    """True if the LLM overlay actually graded this name today.

    A missing fct_band_llm means the overlay did not speak. It must NEVER fall
    back to fct_band: that reads silence as a verdict and manufactures phantom
    departures (2026-06-30: 19 of them; 2026-07-05: 57).
    """
    return bool(entry) and entry.get("fct_band_llm") is not None
MIN_EQUAL_NAMES = 8      # #8 concentration floor: equal-weight over max(count, this) -> cash residual when few

# ── rn_depth ledger (added 2026-08-26) ───────────────────────────────────────
# Mirrors the site's RESEARCH NOW panel, which no other ledger reads: the quant
# `equal` sleeve gates on the quant band (fct_band) and never looks at a depth
# verdict, so the RS2 depth run drove the UI and, now, this ledger.
#
# The gate MUST stay identical to lib/desk/rankings.ts:139-143 (aiSections) or the
# ledger silently trades a different book than the panel shows: a row is in when it
# is not vetoed, carries a depth verdict, and that verdict reads "undervalued".
# No fct_band filter — a watchlist-band name with an undervalued depth verdict is
# on the panel and belongs here too.
#
# EQUAL weight, one slot per name (operator decision 2026-08-26). The depth
# engine's size_hint (full/half/quarter) is deliberately NOT used for sizing —
# it stays display-only, as it is everywhere else in the repo.
#
# Same MIN_EQUAL_NAMES concentration floor as the quant equal sleeve: a panel that
# shrinks to a handful of names leaves the remainder in cash instead of
# concentrating the whole book into them.


AI_DIRECTION = {"BUY": "undervalued", "WATCH": "hold", "AVOID": "overvalued"}


def ai_verdicts(opus_tk: dict, read: dict) -> dict:
    """The verdict rows the Claude books (rn_opus, rn_opus_watch) follow.

    Per name: the read's verdict when the read ran and gives BUY, WATCH or AVOID, else Claude's row (operator
    2026-11-16: "have the claude paper book track gemini's after the full run completes"; the full run completed
    2026-11-18 08:15 KST). The file's `fill_complete` is not consulted: it turns false each time a new name enters
    the list until that name is read, and the books would then swing back to Claude's rows for a day.
    It is the site's rule for the AI filter (lib/desk/aiVerdict.ts): a read that did not run or ended in no call
    never replaces a verdict Claude's valuation has. Paper only.
    """
    if not isinstance(read, dict):
        return opus_tk
    out = dict(opus_tk)
    for t, r in (read.get("tickers") or {}).items():
        if isinstance(r, dict) and r.get("analysis") != "not run" and r.get("verdict") in AI_DIRECTION:
            out[t] = {"verdict": r["verdict"], "direction": AI_DIRECTION[r["verdict"]], "run_source": "filings_read",
                      "model": r.get("model"), "not_for_real_money": True}
    return out


def one_per_company(names, rows, cik, held):
    """`names` with one share class for each company (operator 2026-12-23: two classes gave one company twice the weight). `cik`: {ticker: the SEC's
    number of the company}; a ticker without one stands alone. Of two, a class already held alone stays, so the book does not swap back and forth; else
    the one with the higher expected return in its report (the same company, cheaper)."""
    best = {}
    for t in names:
        c = cik.get(t) or t
        alpha = rows[t].get("alpha_pts")
        key = (t in held, float("-inf") if alpha is None else alpha, t)
        if c not in best or key > best[c][0]:
            best[c] = (key, t)
    keep = {t for _, t in best.values()}
    return [t for t in names if t in keep]


def ai_book_targets(read: dict, held=frozenset(), cik=None) -> dict:
    """{ticker: weight_pct} for the AI book (operator 2026-11-27): every stock the filings read ran on and gives BUY, equally
    weighted. No screener gate: a stock read on request counts as one on the list. Names the operator excluded are never in
    the file (rs2-local leaves them out when it publishes).
    Under review (operator 2026-11-27, the held-names plan, H3): a BUY stock whose report carries `under_review` (a serious
    warning raised after the report was made; rs2-local news_watch) is not ENTERED until it has been read again. A stock the
    book already holds (`held`) stays: monitoring never sells, only a changed verdict does. One share class for each company (one_per_company)."""
    tk = (read or {}).get("tickers") if isinstance(read, dict) else None
    names = [t for t, r in (tk or {}).items() if isinstance(r, dict) and r.get("analysis") != "not run" and r.get("verdict") == "BUY"
             and (not r.get("under_review") or t in held)]
    names = one_per_company(names, tk or {}, cik or {}, held)
    if not names:
        return {}
    weight = 100.0 / max(len(names), MIN_EQUAL_NAMES)
    return {t: weight for t in names}


# The limits any real money that follows the AI book would be held to (operator 2026-12-25), tracked on paper first. Nothing here trades: the ledger is on no
# real-money list (kis/ledger_policy.py).
LIMITS_LEDGER = "ai_book_limits"
LIMIT_NAMES, LIMIT_SECTOR, LIMIT_CLUSTER = 25, 6, 2       # positions of 4% each (24% a sector, 8% a cluster); what the rules leave empty stays in cash
LIMIT_PAYMENTS = 3                                        # operator 2026-12-26: payment companies are a sector of their own, 12% at most
LIMIT_MARKET_CAP, LIMIT_DAILY_VALUE = 300e6, 2e6          # USD: market value, and the 20-session average value traded in a day
LIMIT_MARKET_CAP_HELD, LIMIT_DAILY_VALUE_HELD = 250e6, 1.5e6      # operator 2026-12-26: a name held stays while it is worth and trades this much; below either on two sessions in a row it is sold
FIRST_READER = "helium"                                   # reads new names as a first screen; its values run about 5% above the standard reader's
LEASE_TO_OWN = re.compile(r"\b(lease|rent)[- ]to[- ]own\b", re.I)
PAYMENTS = re.compile(r"\bpayments?\b", re.I)
PAYMENT_INDUSTRIES = ("Credit Services", "Software - Infrastructure", "Information Technology Services", "Specialty Business Services")


def limit_sector(rec: dict, read_row: dict):
    """(the sector a name counts in, the most names of it). A company that moves payments or makes the cards, by the opening of its own description, holds no
    loans or insurance reserves: it shares neither the risk of the banks, insurers and lenders it may be filed beside nor, whole, that of the software
    companies, so payment companies count together. One valued as a balance-sheet business (it lends) stays in its sector, and so does one its description
    does not show."""
    if ((read_row or {}).get("family") != "financial" and rec.get("industry") in PAYMENT_INDUSTRIES
            and PAYMENTS.search((rec.get("description") or "")[:200])):
        return "payments", LIMIT_PAYMENTS
    return rec.get("sector") or "unknown", LIMIT_SECTOR


def limit_cluster(rec: dict, read_row: dict):
    """The group one bad event hits together, or None: property, casualty and catastrophe insurers, shipping, and lenders to consumers (credit services
    valued as a balance-sheet business; payment networks and card makers are not). A lease-to-own company, by its own description, is a lender to the same
    customers whatever industry it is filed under (operator 2026-12-26)."""
    industry = rec.get("industry") or ""
    if industry in ("Insurance - Property & Casualty", "Insurance - Reinsurance"):
        return "property insurers"
    if industry == "Marine Shipping":
        return "shipping"
    if LEASE_TO_OWN.search(rec.get("description") or ""):
        return "consumer lenders"
    return "consumer lenders" if industry == "Credit Services" and (read_row or {}).get("family") == "financial" else None


def limits_targets(targets: dict, read_tk: dict, stocks: dict, held=frozenset()) -> tuple:
    """({ticker: weight_pct}, {ticker left out: why}) of the AI book's own targets under the limits: ranked by the chance that the value is above the price, then
    by the expected return; a name is taken while its sector and its cluster have room. A size or a trading value that is not known does not pass. A name in `held`
    passes on the lower market value and trading value, so that one near a line is not bought and sold in turn. A BUY that only the screening reader gave
    (FIRST_READER) does not enter until the standard reader has read it too (operator 2026-12-26)."""
    rank = lambda t: (-(read_tk[t].get("chance_above_price") or 0.0), -(read_tk[t].get("alpha_pts") or 0.0), t)      # noqa: E731
    taken, left, count = [], {}, collections.Counter()
    for t in sorted(targets, key=rank):
        rec = stocks.get(t) or {}
        groups = [limit_sector(rec, read_tk[t]), (limit_cluster(rec, read_tk[t]), LIMIT_CLUSTER)]
        full = next((g for g, most in groups if g and count[g] >= most), None)
        if t not in held and FIRST_READER in (read_tk[t].get("model") or ""):
            left[t] = "second read"
        elif (rec.get("marketCap") or 0) < (LIMIT_MARKET_CAP_HELD if t in held else LIMIT_MARKET_CAP):
            left[t] = "market value"
        elif ((rec.get("metrics") or {}).get("adv_20d_usd") or 0) < (LIMIT_DAILY_VALUE_HELD if t in held else LIMIT_DAILY_VALUE):
            left[t] = "trading value"
        elif full or len(taken) >= LIMIT_NAMES:
            left[t] = full or "rank"
        else:
            taken.append(t)
            count.update(g for g, _ in groups if g)
    return {t: 100.0 / LIMIT_NAMES for t in taken}, left


# ── ai_book_conviction: portfolioized AI book, PAPER ONLY (operator 2026-12-31) ─────────────────────────────
# Reads ONLY gemini_c_overlay.json + stocks.json + cik_map.json (zero rs2-local changes). Never on any KIS
# real-money allow-list. See stocks-workspace/docs/SPEC_portfolioized_ai_book_2026-12-31.md.
CONVICTION_LEDGER = "ai_book_conviction"
CONV_TIER1_W, CONV_TIER2_W, CONV_TIER3_W = 5.5, 4.0, 2.5
CONV_MIN_W, CONV_MAX_W = 2.5, 6.0
CONV_TIER1_CHANCE, CONV_TIER2_CHANCE = 0.80, 0.70
CONV_RUN_GAP_MAX = 0.10
CONV_WATCH_MIN_UPSIDE = 0.15
CONV_SWAP_BUY_MARGIN = 0.05
CONV_SWAP_WATCH_CHANCE = 0.75
CONV_VALUE_CUT_RATIO = 0.80
CONV_DRIFT_RATIO, CONV_DRIFT_ADD_PCT, CONV_HARD_MAX_W = 1.35, 1.5, 7.5
CONV_TOPUP_RATIO, CONV_IDLE_CASH_PCT, CONV_MIN_TRADE_PCT = 0.70, 3.0, 0.5
CONV_SECTOR_CAP_PCT, CONV_PAYMENTS_CAP_PCT, CONV_CLUSTER_CAP_PCT = 24.0, 12.0, 8.0


def _fin_num(val):
    """Finite float value or None (0.0 is valid; bools rejected)."""
    return float(val) if isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val) else None


def _seed_run_gap(read_row: dict):
    """Relative gap |a - b| / mean(|a|, |b|) between the two seed base values, or None if unavailable."""
    sb = (read_row or {}).get("seed_base")
    raw = list(sb.values()) if isinstance(sb, dict) else (sb if isinstance(sb, list) else [])
    vals = [x for x in (_fin_num(v) for v in raw) if x is not None]
    if len(vals) < 2:
        return None
    denom = (abs(vals[0]) + abs(vals[1])) / 2.0
    return 0.0 if denom == 0.0 else abs(vals[0] - vals[1]) / denom


def _conv_group_caps(rec: dict, read_row: dict):
    """Return [(group_name, max_slots, max_weight_pct)] for sector/payments and optional risk cluster."""
    sec, sec_slots = limit_sector(rec, read_row)
    sec_cap = CONV_PAYMENTS_CAP_PCT if sec == "payments" else CONV_SECTOR_CAP_PCT
    out = [(sec, sec_slots, sec_cap)]
    clu = limit_cluster(rec, read_row)
    if clu:
        out.append((clu, LIMIT_CLUSTER, CONV_CLUSTER_CAP_PCT))
    return out


def _update_high_water(state: dict, read_tk: dict) -> frozenset:
    """Update per-holding high-water value_base and equity_value inside ledger['state'] (rewound cleanly
    on same-day reruns by rewind_or_advance). Returns the set of held tickers with a >=20% valuation cut
    in BOTH value_base and equity_value (immune to stock splits and share buybacks)."""
    hw_v = state.setdefault("hw_value", {})
    hw_e = state.setdefault("hw_equity", {})
    held = set(state.get("holdings") or ())
    for t in list(hw_v):
        if t not in held:
            hw_v.pop(t, None)
    for t in list(hw_e):
        if t not in held:
            hw_e.pop(t, None)
    cuts = set()
    for t in held:
        row = read_tk.get(t)
        if not isinstance(row, dict) or row.get("analysis") == "not run":
            continue
        vb = _fin_num(row.get("value_base"))
        ev = _fin_num(row.get("equity_value"))
        if vb is not None and vb > 0 and (t not in hw_v or vb > hw_v[t]):
            hw_v[t] = vb
        if ev is not None and ev > 0 and (t not in hw_e or ev > hw_e[t]):
            hw_e[t] = ev
        if (vb is not None and ev is not None and t in hw_v and t in hw_e
                and hw_v[t] > 0 and hw_e[t] > 0
                and vb <= CONV_VALUE_CUT_RATIO * hw_v[t]
                and ev <= CONV_VALUE_CUT_RATIO * hw_e[t]):
            cuts.add(t)
    return frozenset(cuts)


def _normalize_conviction_weights(selected: list, raw_w: dict, group_caps: dict) -> dict:
    """Project raw tier weights onto [CONV_MIN_W, CONV_MAX_W], group % caps, and sum <= 100.0."""
    if not selected:
        return {}
    w = {t: min(CONV_MAX_W, max(CONV_MIN_W, float(raw_w[t]))) for t in selected}
    # Collect unique (group_name, cap_pct) -> member tickers
    grp_members = {}
    grp_cap = {}
    for t in selected:
        for g, _slots, cap in group_caps[t]:
            grp_members.setdefault(g, []).append(t)
            grp_cap[g] = cap

    for _ in range(40):
        prev = dict(w)
        # 1. Enforce group % caps (respecting CONV_MIN_W floor; feasible by slot caps)
        for g, members in grp_members.items():
            cap = grp_cap[g]
            s = sum(w[t] for t in members)
            if s > cap + 1e-9:
                avail = s - len(members) * CONV_MIN_W
                if avail > 1e-12:
                    keep = max(0.0, 1.0 - (s - cap) / avail)
                    for t in members:
                        w[t] = CONV_MIN_W + (w[t] - CONV_MIN_W) * keep
        # 2. Clamp single-stock bounds
        for t in selected:
            w[t] = min(CONV_MAX_W, max(CONV_MIN_W, w[t]))
        # 3. Scale total toward 100.0%
        total = sum(w.values())
        if total > 100.0 + 1e-7:
            avail = total - len(selected) * CONV_MIN_W
            if avail > 1e-12:
                keep = max(0.0, 1.0 - (total - 100.0) / avail)
                for t in selected:
                    w[t] = CONV_MIN_W + (w[t] - CONV_MIN_W) * keep
        elif total < 100.0 - 1e-7:
            g_sum = {g: sum(w[t] for t in members) for g, members in grp_members.items()}
            free = [t for t in selected if w[t] < CONV_MAX_W - 1e-9
                    and all(g_sum[g] < grp_cap[g] - 1e-9 for g, _, _ in group_caps[t])]
            if not free:
                break
            deficit = 100.0 - total
            rsum = sum(raw_w[t] for t in free)
            adds = {}
            for t in free:
                room = min([CONV_MAX_W - w[t]] + [grp_cap[g] - g_sum[g] for g, _, _ in group_caps[t]])
                want = deficit * (raw_w[t] / rsum if rsum > 0 else 1.0 / len(free))
                adds[t] = min(room, want)
            # Prevent simultaneous overshoot within any shared group
            for g, members in grp_members.items():
                add_g = sum(adds.get(t, 0.0) for t in members)
                rem_g = max(0.0, grp_cap[g] - g_sum[g])
                if add_g > rem_g + 1e-12 and add_g > 0:
                    scale = rem_g / add_g
                    for t in members:
                        if t in adds:
                            adds[t] *= scale
            for t, a in adds.items():
                w[t] = min(CONV_MAX_W, w[t] + a)
        if max(abs(w[t] - prev[t]) for t in selected) < 1e-8:
            break
    return {t: round(w[t], 6) for t in selected}


def conviction_targets(read_raw: dict, stocks: dict, cik=None, held=frozenset(), value_cut=frozenset()) -> tuple:
    """({ticker: weight_pct}, {ticker left out: why}, {ticker: meta}) for ai_book_conviction.
    Uses only gemini_c_overlay.json + stocks.json + cik_map.json:
      - BUY to enter; held stocks stay through WATCH while upside >= +15% and not value_cut;
      - swap hysteresis (+5pp chance vs held BUY, >=75% BUY vs held WATCH) prevents slot-#25 churn;
      - 3-tier conviction weights (5.5 / 4.0 / 2.5) projected onto [2.5%, 6.0%] and 24/12/8% group caps."""
    read_tk = (read_raw or {}).get("tickers") if isinstance(read_raw, dict) else None
    if not isinstance(read_tk, dict) or not read_tk:
        return {}, {}, {}

    # Deduplicate share classes across all potentially eligible names (held classes take priority)
    cand_pool = [t for t, r in read_tk.items() if isinstance(r, dict) and r.get("analysis") != "not run"
                 and (r.get("verdict") == "BUY" or (t in held and r.get("verdict") == "WATCH"))]
    cand_pool = one_per_company(cand_pool, read_tk, cik or {}, held)

    def _chance(t):
        c = _fin_num(read_tk[t].get("chance_above_price"))
        return -1.0 if c is None else c

    def _alpha(t):
        a = _fin_num(read_tk[t].get("alpha_pts"))
        return -1e9 if a is None else a

    def _upside(t):
        return _fin_num(read_tk[t].get("upside"))

    incumbents, challengers, left = [], [], {}
    groups_of = {}
    for t in cand_pool:
        r = read_tk[t]
        rec = stocks.get(t) or {}
        groups_of[t] = _conv_group_caps(rec, r)
        mcap = _fin_num(rec.get("marketCap"))
        adv = _fin_num((rec.get("metrics") or {}).get("adv_20d_usd"))
        is_held = t in held
        if is_held:
            if r.get("pending_offer"):
                left[t] = "pending offer"
                continue
            if mcap is None or mcap < LIMIT_MARKET_CAP_HELD:
                left[t] = "market value"
                continue
            if adv is None or adv < LIMIT_DAILY_VALUE_HELD:
                left[t] = "trading value"
                continue
            if r.get("verdict") == "WATCH":
                up = _upside(t)
                if t in value_cut:
                    left[t] = "watch value cut"
                    continue
                if up is None or up < CONV_WATCH_MIN_UPSIDE:
                    left[t] = "watch upside"
                    continue
            incumbents.append(t)
        else:
            if r.get("under_review"):
                left[t] = "under review"
                continue
            if r.get("pending_offer"):
                left[t] = "pending offer"
                continue
            if FIRST_READER in (r.get("model") or ""):
                left[t] = "second read"
                continue
            if mcap is None or mcap < LIMIT_MARKET_CAP:
                left[t] = "market value"
                continue
            if adv is None or adv < LIMIT_DAILY_VALUE:
                left[t] = "trading value"
                continue
            challengers.append(t)

    inc_rank = lambda t: (0 if read_tk[t].get("verdict") == "BUY" else 1, -_chance(t), -_alpha(t), t)      # noqa: E731
    ch_rank = lambda t: (-_chance(t), -_alpha(t), t)                                                       # noqa: E731

    selected, count = [], collections.Counter()
    slot_max = {}
    for t in cand_pool:
        for g, slots, _cap in groups_of[t]:
            slot_max[g] = slots

    def _can_add(t, cnt):
        return all(cnt[g] + 1 <= slots for g, slots, _cap in groups_of[t])

    # 1. Keep eligible incumbents first
    for t in sorted(incumbents, key=inc_rank):
        if len(selected) >= LIMIT_NAMES:
            left[t] = "rank"
        elif not _can_add(t, count):
            full = next(g for g, slots, _ in groups_of[t] if count[g] >= slots)
            left[t] = full
        else:
            selected.append(t)
            count.update(g for g, _, _ in groups_of[t])

    # 2. Fill open slots up to LIMIT_NAMES with top challengers
    remaining_ch = []
    for t in sorted(challengers, key=ch_rank):
        if len(selected) < LIMIT_NAMES and _can_add(t, count):
            selected.append(t)
            count.update(g for g, _, _ in groups_of[t])
        else:
            remaining_ch.append(t)

    # 3. Swap hysteresis when book is full: only displace an incumbent on a clear margin
    for c in remaining_ch:
        if len(selected) < LIMIT_NAMES:
            if _can_add(c, count):
                selected.append(c)
                count.update(g for g, _, _ in groups_of[c])
            else:
                left[c] = next(g for g, slots, _ in groups_of[c] if count[g] >= slots)
            continue
        c_ch = _chance(c)
        replaceable = []
        for inc in selected:
            if inc not in held:
                continue  # newly filled challengers already ranked above c
            v_inc = read_tk[inc].get("verdict")
            inc_ch = _chance(inc)
            ok_margin = (v_inc == "WATCH" and c_ch >= CONV_SWAP_WATCH_CHANCE) or (
                v_inc == "BUY" and c_ch >= inc_ch + CONV_SWAP_BUY_MARGIN
            )
            if not ok_margin:
                continue
            trial = count.copy()
            for g, _, _ in groups_of[inc]:
                trial[g] -= 1
            if _can_add(c, trial):
                replaceable.append(inc)
        if replaceable:
            weakest = min(replaceable, key=lambda x: (0 if read_tk[x].get("verdict") == "WATCH" else 1, _chance(x), _alpha(x), x))
            selected.remove(weakest)
            for g, _, _ in groups_of[weakest]:
                count[g] -= 1
            left[weakest] = f"swapped:{c}"
            selected.append(c)
            count.update(g for g, _, _ in groups_of[c])
        else:
            full = next((g for g, slots, _ in groups_of[c] if count[g] >= slots), None)
            left[c] = full or "hysteresis"

    # 4. Assign 3-tier conviction weights and project onto [2.5%, 6.0%] + group % caps
    raw_w, meta = {}, {}
    for t in selected:
        r = read_tk[t]
        rg = _seed_run_gap(r)
        ch = _chance(t)
        is_watch = r.get("verdict") == "WATCH"
        caution = bool(r.get("verdict_depends_on_rate")) or (rg is not None and rg > CONV_RUN_GAP_MAX) or (t in value_cut)
        if is_watch or caution or ch < CONV_TIER2_CHANCE:
            tier, rw = 3, CONV_TIER3_W
        elif ch >= CONV_TIER1_CHANCE:
            tier, rw = 1, CONV_TIER1_W
        else:
            tier, rw = 2, CONV_TIER2_W
        raw_w[t] = rw
        meta[t] = {"tier": tier, "caution": caution, "watch_hold": is_watch, "chance": ch, "upside": _upside(t), "run_gap": rg}

    targets = _normalize_conviction_weights(selected, raw_w, {t: groups_of[t] for t in selected})
    return targets, left, meta


def run_conviction_ledger(ledger, read_raw, stocks, cik, prices, as_of):
    """Run one session for ai_book_conviction:
      1. Rewind/advance & credit dividends (idempotent same-day reruns, including hw_value/hw_equity);
      2. Update high-water value_base & equity_value -> compute conviction_targets;
      3. Execute 2-run exit grace (cleaning high-water state on exit);
      4. Trim runaway overweights (> max(1.35*target, target+1.5) or > 7.5% NAV);
      5. Enter new targets up to open slots (no 26-stock overshoot during Day-1 exit grace), raising
         any shortfall by trimming overweight incumbents in LOWEST remaining upside order (never alphabetical);
      6. Top up deeply underweight BUY incumbents (< 0.70*target) when idle cash > 3% of NAV."""
    rewind_or_advance(ledger, as_of)
    credit_dividends(ledger, as_of)
    read_tk = (read_raw or {}).get("tickers") if isinstance(read_raw, dict) else {}
    held = set(ledger["state"]["holdings"])
    unknown = {t for t in held if t not in read_tk}
    value_cut = _update_high_water(ledger["state"], read_tk)
    targets, left, meta = conviction_targets(read_raw, stocks, cik=cik, held=frozenset(held), value_cut=value_cut)

    ok_t, reason_t = targets_healthy(CONVICTION_LEDGER, targets, ledger)
    if not ok_t:
        nav, stale = portfolio_value(ledger, prices)
        return nav, stale, targets, left, reason_t, unknown

    target_set = set(targets)
    leavers = held - target_set - unknown

    # 1. Exit grace: 2 consecutive evaluated misses
    pending = ledger.setdefault("exit_pending", {})
    for t in sorted(leavers):
        first = pending.get(t)
        if first is None or first == as_of:
            pending.setdefault(t, as_of)
            continue
        p, _ = mark_price(t, prices, ledger)
        sell(ledger, t, p, as_of, "left_conviction")
        ledger["state"].get("hw_value", {}).pop(t, None)
        ledger["state"].get("hw_equity", {}).pop(t, None)
    for t in list(pending):
        if t in target_set or t in unknown:
            pending.pop(t, None)

    # 2. Overweight drift trims & Tier step-downs (e.g. Core BUY -> 2.5% WATCH)
    nav, _ = portfolio_value(ledger, prices)
    min_trade = nav * (CONV_MIN_TRADE_PCT / 100.0)
    for t in sorted(set(ledger["state"]["holdings"]) & target_set):
        p, stale = mark_price(t, prices, ledger)
        if p is None or stale:
            continue
        h = ledger["state"]["holdings"][t]
        val = h["shares"] * p
        actual_pct = (val / nav * 100.0) if nav > 0 else 0.0
        tgt_w = targets[t]
        tgt_val = tgt_w / 100.0 * nav
        if actual_pct > max(tgt_w * CONV_DRIFT_RATIO, tgt_w + CONV_DRIFT_ADD_PCT) or actual_pct > CONV_HARD_MAX_W:
            excess = val - tgt_val
            if excess >= min_trade:
                trim(ledger, t, p, excess, as_of, "rebalance_conviction")

    # 3. Entrants — capped by currently open slots so Day-1 exit_pending never causes a 26-stock overshoot
    nav, _ = portfolio_value(ledger, prices)
    cur_held = set(ledger["state"]["holdings"])
    open_slots = max(0, LIMIT_NAMES - len(cur_held))
    cand_entrants = sorted(target_set - cur_held, key=lambda t: (-(meta[t]["chance"]), t))
    entrants = []
    for t in cand_entrants:
        if len(entrants) >= open_slots:
            break
        p, stale = mark_price(t, prices, ledger)
        if p is None or stale:
            continue
        entrants.append(t)

    # Raise shortfall by trimming overweight incumbents sorted by LOWEST remaining upside first (never alphabetical)
    need = sum(targets[t] / 100.0 * nav for t in entrants)
    shortfall = need - ledger["state"]["cash"]
    if entrants and shortfall > 0:
        overweights = []
        for t in (cur_held & target_set):
            p, stale = mark_price(t, prices, ledger)
            if p is None or stale:
                continue
            h = ledger["state"]["holdings"].get(t)
            if not h:
                continue
            excess = h["shares"] * p - targets[t] / 100.0 * nav
            if excess > 0:
                up = meta[t]["upside"]
                up_key = 1e9 if up is None else up
                overweights.append((up_key, -excess, t, p, excess))
        overweights.sort()
        for _up, _neg_ex, t, p, excess in overweights:
            if shortfall <= 0:
                break
            take = min(excess, shortfall / cost_factor())
            if take > 0:
                trim(ledger, t, p, take, as_of, "rebalance_conviction")
                shortfall -= take * cost_factor()

    deferred = []
    hw_v = ledger["state"].setdefault("hw_value", {})
    hw_e = ledger["state"].setdefault("hw_equity", {})
    for t in entrants:
        p, _ = mark_price(t, prices, ledger)
        target_spend = targets[t] / 100.0 * nav
        if p is None or ledger["state"]["cash"] < target_spend * ENTRY_FUND_TOL:
            deferred.append(t)
            continue
        buy(ledger, t, p, target_spend, as_of, "entered_conviction")
        row = read_tk.get(t) or {}
        vb, ev = _fin_num(row.get("value_base")), _fin_num(row.get("equity_value"))
        if vb is not None and vb > 0:
            hw_v[t] = vb
        if ev is not None and ev > 0:
            hw_e[t] = ev
    if deferred:
        ledger["underfunded_entrants"] = {"date": as_of, "tickers": sorted(deferred)}
    else:
        ledger.pop("underfunded_entrants", None)

    # 4. Idle-cash top-up on deeply underweight BUY holdings (< 70% of target) when cash > 3% of NAV
    nav, _ = portfolio_value(ledger, prices)
    min_trade = nav * (CONV_MIN_TRADE_PCT / 100.0)
    if nav > 0 and ledger["state"]["cash"] > nav * (CONV_IDLE_CASH_PCT / 100.0):
        underweights = []
        for t in (set(ledger["state"]["holdings"]) & target_set):
            row = read_tk.get(t) or {}
            if row.get("verdict") != "BUY" or row.get("under_review") or t in value_cut:
                continue
            p, stale = mark_price(t, prices, ledger)
            if p is None or stale:
                continue
            val = ledger["state"]["holdings"][t]["shares"] * p
            tgt_val = targets[t] / 100.0 * nav
            if val < tgt_val * CONV_TOPUP_RATIO:
                short = tgt_val - val
                if short >= min_trade:
                    underweights.append((-meta[t]["chance"], t, p, short))
        underweights.sort()
        for _neg_ch, t, p, short in underweights:
            avail_cash = ledger["state"]["cash"]
            spend = min(short, avail_cash)
            if spend < min_trade:
                continue
            top_up(ledger, t, p, spend, as_of, "topup_conviction")

    nav, stale = portfolio_value(ledger, prices)
    return nav, stale, targets, left, "", unknown


def depth_targets(factor: dict, depth: dict) -> dict:
    """{ticker: weight_pct} for the RESEARCH NOW panel, equally weighted.

    factor: factor_scores["tickers"], depth: depth_overlay["tickers"].
    Mirrors aiSections() — see the note above.
    """
    names = []
    for ticker, entry in factor.items():
        if not isinstance(entry, dict) or entry.get("fct_rank") is None:
            continue
        verdict = depth.get(ticker)
        if not verdict:
            continue
        # A vetoed name is disqualified before the depth run is consulted.
        if entry.get("fct_veto") or entry.get("fct_llm_veto"):
            continue
        if verdict.get("direction") != "undervalued":
            continue
        if verdict.get("actionable") is False:
            continue
        names.append(ticker)
    if not names:
        return {}
    weight = 100.0 / max(len(names), MIN_EQUAL_NAMES)
    return {t: weight for t in names}


V4_ENTER, V4_KEEP = 0.90, 0.85      # rs2 AK.91: enter the top decile of the peer group; hold until the rank falls below 0.85 (a turnover buffer)


def v4_sleeve_targets(factor: dict, v4: dict, sleeve: str, held=frozenset()) -> dict:
    """{ticker: weight_pct} for an engine-v2.1 paper sleeve (rs2 SPEC_rebuild AK.91, cross-check 17 option D), equally weighted.

    sleeve "top": peer rank_pct >= 0.90 to enter, a held name kept while >= 0.85.  sleeve "bottom": <= 0.10 to enter, kept while <= 0.15.
    The producer ranks within family x industry; only paper-actionable rows carry a rank.  The screener's own filters still apply (fct_rank, vetoes).
    """
    names = []
    for ticker, entry in factor.items():
        if not isinstance(entry, dict) or entry.get("fct_rank") is None or entry.get("fct_veto") or entry.get("fct_llm_veto"):
            continue
        v = v4.get(ticker)
        if not v or v.get("actionable") is not True or not isinstance(v.get("rank_pct"), (int, float)):
            continue
        pct = v["rank_pct"]
        if sleeve == "top":
            ok = pct >= V4_ENTER or (ticker in held and pct >= V4_KEEP)
        else:
            ok = pct <= 1 - V4_ENTER or (ticker in held and pct <= 1 - V4_KEEP)
        if ok:
            names.append(ticker)
    if not names:
        return {}
    weight = 100.0 / max(len(names), MIN_EQUAL_NAMES)
    return {t: weight for t in names}


def v4_rule_b_targets(factor: dict, v4: dict) -> dict:
    """The ORIGINAL paper rule (rule_b_pick: undervalued and paper-actionable) through the rn_depth gate: an audit ledger only (AK.91)."""
    return depth_targets(factor, {t: dict(v, direction="undervalued" if v.get("rule_b_pick") else None) for t, v in v4.items()})


def overlay_gated_empty(depth_raw: dict) -> bool:
    """True when depth_raw is a gate-on-read overlay (carries a top-level
    `gate_version`) that gated every name out (`actionable_count == 0`).

    That is the ruled outcome for rn_depth: the whole panel WAS evaluated and none
    qualify, so an empty target set means cash, not a producer failure, and a held
    name absent from the overlay is an exit, not unknown. An OLD overlay (no
    `gate_version`) cannot make that claim, so it is excluded and keeps the
    pre-gate failure behaviour (operator ruling, 2026-09-23).
    """
    return "gate_version" in depth_raw and depth_raw.get("actionable_count") == 0


# F-04 hysteresis (equal_llm) was REMOVED in the depth migration (2026-08-26). It
# existed only because apply_llm_overlay recomputed live MoS against daily-moving
# prices, so a held name near the research_now cliff round-tripped on price noise. The
# depth gate reads the FROZEN `direction` verdict (rn_depth / aiSections) — constant
# until the producer re-runs — so there is no daily cliff to churn across, and nothing
# for a hysteresis to protect. See depth-migration-decisions in memory / handoff §6.4.


def load_json(path, default=None):
    if not path.exists():
        return default
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def supabase_env():
    return os.environ.get("NEXT_PUBLIC_SUPABASE_URL"), os.environ.get("SUPABASE_SERVICE_KEY")


def sb_get(path):
    """GET PostgREST rows (service key). Returns parsed list or None."""
    url, key = supabase_env()
    if not (url and key):
        return None
    try:
        import requests
        r = requests.get(f"{url}/rest/v1/{path}",
                         headers={"apikey": key, "Authorization": f"Bearer {key}"}, timeout=30)
        if r.status_code == 200:
            return r.json()
        print(f"  supabase GET {path} -> {r.status_code}: {r.text[:200]}", file=sys.stderr)
    except Exception as e:
        print(f"  supabase GET {path} failed: {e}", file=sys.stderr)
    return None


def sb_upsert(table, row, on_conflict):
    """Upsert one row via PostgREST (service key, merge-duplicates). Returns bool."""
    url, key = supabase_env()
    if not (url and key):
        return False
    try:
        import requests
        r = requests.post(f"{url}/rest/v1/{table}?on_conflict={on_conflict}",
                          headers={"apikey": key, "Authorization": f"Bearer {key}",
                                   "Content-Type": "application/json",
                                   "Prefer": "resolution=merge-duplicates,return=minimal"},
                          data=json.dumps(row), timeout=30)
        if r.status_code in (200, 201, 204):
            return True
        print(f"  supabase upsert {table} -> {r.status_code}: {r.text[:200]}", file=sys.stderr)
    except Exception as e:
        print(f"  supabase upsert {table} failed: {e}", file=sys.stderr)
    return False


def save_ledgers_to_supabase(book):
    """Mirror the GLOBAL ledger book (plan/plan2/equal) to Supabase (paper_ledgers
    row id=1). The site reads it at runtime via /api/paper-ledgers — no commit /
    redeploy. No-op without Supabase env (dev); the committed JSON stays a backup.
    Per-user `mine` ledgers live in user_mine_ledgers, not here.
    """
    if sb_upsert("paper_ledgers",
                 {"id": 1, "data": book, "updated_at": datetime.now(timezone.utc).isoformat()},
                 "id"):
        print("  global ledgers mirrored to Supabase.")


def num(v):
    return v if isinstance(v, (int, float)) and math.isfinite(v) and v > 0 else None


def empty_ledger():
    return {
        "current_date": None,
        "state": {"holdings": {}, "cash": START_NAV, "units": None},
        "prev_day_state": None,
        "last_marks": {},
        "nav_series": [],
        "trades": [],
        "closed": [],
    }


def cost_factor():
    return 1.0 - COST_BPS / 10000.0


def price_is_stale(ticker):
    """True when this ticker's stocks.json row was refreshed BEFORE the run's own
    snapshot date, i.e. the price is a leftover from an earlier scan.

    Absence from stocks.json was the only staleness the tracker used to recognise;
    an OLD price sitting in the file counted as fresh. That let the book trade at a
    price the rest of the world had already moved past (19 equal_llm trades over
    2026-07/08 filled off a prior session's close, one by 9.3%), and it let a
    delisted name keep a month-old mark inside NAV (CPRX, last_listed 2026-07-19,
    still marked at its 07-19 price on 08-18).

    The reference is the snapshot date the run's own file was built on — the modal
    Last_Updated date, not `as_of`. A calendar comparison against as_of would flag
    every ticker on a Monday run (Friday's close is the correct mark) and would have
    to carry a weekend/holiday tolerance wide enough to let the real staleness back
    through. The scan writes every row inside one short window (28 minutes on the
    2026-08-18 file), so same-date == same scan, and older == genuinely left behind.

    Degrades to "fresh" when the metadata is absent (test fixtures, older files).
    """
    if ticker in price_asof_holder.get("older", ()):
        return True   # refresh_prices.py: its newest bar is older than the file's session
    snap = price_asof_holder.get("snapshot_date")
    if not snap:
        return False
    d = (price_asof_holder.get("asof") or {}).get(ticker)
    return bool(d) and d < snap


def mark_price(ticker, prices, ledger):
    """Today's price; falls back to last known mark (flagged stale by caller).

    Stale means "do not trade on this": entrants are skipped and incumbents are not
    trimmed to fund them. NAV is still marked at the price — a stale mark beats no
    mark — and the ticker is surfaced in the day's `stale_marks`.
    """
    p = num(prices.get(ticker))
    if p is not None:
        ledger["last_marks"][ticker] = p
        return p, price_is_stale(ticker)
    last = num(ledger["last_marks"].get(ticker))
    return last, True


def portfolio_value(ledger, prices):
    total = ledger["state"]["cash"]
    stale = []
    for t, h in ledger["state"]["holdings"].items():
        p, is_stale = mark_price(t, prices, ledger)
        if p is None:
            continue  # never had a price (shouldn't happen post-buy)
        total += h["shares"] * p
        if is_stale:
            stale.append(t)
    return total, stale


def buy(ledger, ticker, price, spend, as_of, reason):
    spend = min(spend, ledger["state"]["cash"])
    if spend <= 0 or price is None:
        return
    shares = spend * cost_factor() / price
    ledger["state"]["cash"] -= spend
    ledger["state"]["holdings"][ticker] = {
        "entry_date": as_of, "entry_price": round(price, 4), "shares": shares,
    }
    ledger["trades"].append({"date": as_of, "side": "buy", "ticker": ticker,
                             "price": round(price, 4), "value": round(spend, 4), "reason": reason})


def sell(ledger, ticker, price, as_of, reason):
    h = ledger["state"]["holdings"].pop(ticker, None)
    if h is None:
        return
    if price is None:
        price = h["entry_price"]  # worst case: flat exit at entry (flagged via stale)
    proceeds = h["shares"] * price * cost_factor()
    ledger["state"]["cash"] += proceeds
    ret = (price * cost_factor()) / h["entry_price"] - 1 if h["entry_price"] else None
    hold_days = (date.fromisoformat(as_of) - date.fromisoformat(h["entry_date"])).days
    ledger["trades"].append({"date": as_of, "side": "sell", "ticker": ticker,
                             "price": round(price, 4), "value": round(proceeds, 4), "reason": reason})
    ledger["closed"].append({
        "ticker": ticker, "entry_date": h["entry_date"], "exit_date": as_of,
        "entry_price": h["entry_price"], "exit_price": round(price, 4),
        "return_pct": round(ret * 100, 2) if ret is not None else None,
        "hold_days": hold_days, "post_exit_return_pct": None, "post_exit_days": None,
    })


def trim(ledger, ticker, price, sell_value, as_of, reason):
    """Partial sell to fund a rebalance — reduces shares, keeps the position + entry basis
    (no closed round-trip logged; the position is still open)."""
    h = ledger["state"]["holdings"].get(ticker)
    if not h or price is None or sell_value <= 0:
        return
    sell_value = min(sell_value, h["shares"] * price)
    h["shares"] -= sell_value / price
    ledger["state"]["cash"] += sell_value * cost_factor()
    ledger["trades"].append({"date": as_of, "side": "sell", "ticker": ticker,
                             "price": round(price, 4), "value": round(sell_value * cost_factor(), 4),
                             "reason": reason})
    if h["shares"] * price < 0.01:                    # dust guard
        ledger["state"]["holdings"].pop(ticker, None)


def credit_dividends(ledger, as_of):
    """Cash-credit current holders for ex-dates in (last_nav_date, as_of].

    Approach-B total return: only positions held on the ex-date receive the
    dividend, so a churning ledger captures exactly the dividends it earned. Runs
    after rewind_or_advance on the carried-over (pre-rebalance) holdings, so a
    same-date replay re-credits cleanly against the restored opening state.
    """
    divs = dividends_holder.get("divs") or {}
    if not divs:
        return
    series = ledger.get("nav_series") or []
    last_date = series[-1]["date"] if series else None
    if last_date is None:
        return  # fresh ledger: nothing was held before today
    total = 0.0
    for t, h in ledger["state"]["holdings"].items():
        for ex_date, amt in divs.get(t, ()):  # [[ex_date, per_share_amount], ...]
            if last_date < ex_date <= as_of:
                total += h["shares"] * amt
    if total:
        ledger["state"]["cash"] += total
        ledger.setdefault("dividends", []).append({"date": as_of, "amount": round(total, 4)})


def rewind_or_advance(ledger, as_of):
    """Idempotency: same-date rerun rewinds to the day's opening state."""
    if ledger["current_date"] == as_of and ledger["prev_day_state"] is not None:
        ledger["state"] = copy.deepcopy(ledger["prev_day_state"])
        ledger["nav_series"] = [r for r in ledger["nav_series"] if r["date"] != as_of]
        ledger["trades"] = [t for t in ledger["trades"] if t["date"] != as_of]
        ledger["closed"] = [c for c in ledger["closed"] if c["exit_date"] != as_of]
        ledger["dividends"] = [d for d in ledger.get("dividends", []) if d["date"] != as_of]
    else:
        ledger["prev_day_state"] = copy.deepcopy(ledger["state"])
        ledger["current_date"] = as_of


def restart_ai_book(ledgers, as_of):
    """From AI_BOOK_START's session on, the AI book that began before it is kept whole under AI_BOOK_OLD and a new, empty one takes its place. Once."""
    rows = ledgers["ai_book"].get("nav_series") or []
    if as_of >= AI_BOOK_START and rows and rows[0]["date"] < AI_BOOK_START and AI_BOOK_OLD not in ledgers:
        ledgers[AI_BOOK_OLD] = ledgers["ai_book"]
        ledgers["ai_book"] = empty_ledger()
        print(f"  · ai_book: restarted at {as_of}; the old record is kept as {AI_BOOK_OLD}", file=sys.stderr)


def run_target_ledger(ledger, targets, prices, as_of, reason_prefix, unknown=frozenset(), before_trades=None):
    """plan/equal ledgers: trade-on-change toward a {ticker: weight_pct} target set.

    `unknown` = held names the upstream engine did not evaluate this run. They are
    NOT leavers: absence of a verdict is not a verdict. They are carried unchanged.
    Callers derive it from the source (see evaluated_quant / evaluated_llm); when the
    source itself is unhealthy the caller holds the whole ledger instead (see
    factor_healthy / targets_healthy), so no portfolio-shaped "collapse" heuristic is
    needed here.

    Remaining guard — exit grace: a held name must be missing from the target set on 2
    consecutive runs before it is sold, so a one-day flap around the band cliff causes
    zero churn. (A buffer/hysteresis band at the signal would make this redundant.)
    Missed ENTRIES need no guard: the target is recomputed every run, so a name skipped on an
    absent/stale mark is simply retried at the next run with a fresh price.
    """
    rewind_or_advance(ledger, as_of)
    credit_dividends(ledger, as_of)  # pay holders before today's rebalance
    if before_trades is not None:    # equal_dial only: its resize runs on the rewound, dividend-credited state
        targets = before_trades(ledger, targets)
    held = set(ledger["state"]["holdings"])
    target_set = set(targets)
    leavers = held - target_set - set(unknown)

    carried = held & set(unknown)
    if carried:
        print(f"  ! {reason_prefix}: {len(carried)} held name(s) not evaluated this run "
              f"— carried unchanged: {sorted(carried)}", file=sys.stderr)

    # exit grace: first miss arms the exit, the second consecutive miss executes it.
    # (exit_pending survives same-day reruns: entries are only cleared when the name returns
    # to the target set, so a rewound rerun still sells deterministically.)
    pending = ledger.setdefault("exit_pending", {})
    for t in sorted(leavers):
        first = pending.get(t)
        if first is None or first == as_of:
            pending.setdefault(t, as_of)
            continue                       # first miss: hold one more run (flap guard)
        p, _ = mark_price(t, prices, ledger)
        sell(ledger, t, p, as_of, f"left_{reason_prefix}")
    for t in list(pending):                # back in the target set -> disarm
        if t in target_set:
            pending.pop(t, None)
    for t in carried:
        # An unevaluated run is not a miss. Clearing the arm means the grace period
        # counts 2 consecutive *evaluated* misses; otherwise a name armed yesterday
        # and unknown today would sell the instant it is graded again, skipping it.
        pending.pop(t, None)

    nav, _ = portfolio_value(ledger, prices)
    entrants = []
    for t in sorted(target_set - held):
        p, stale = mark_price(t, prices, ledger)
        if p is None or stale:
            continue  # never open a position on a stale/absent mark
        entrants.append(t)

    # Fund entrants when cash is short: trim overweight incumbents toward their target weight.
    need = sum(targets[t] / 100.0 * nav for t in entrants)
    shortfall = need - ledger["state"]["cash"]
    if entrants and shortfall > 0:
        for t in sorted(held & target_set):
            if shortfall <= 0:
                break
            p, stale = mark_price(t, prices, ledger)
            if p is None or stale:
                continue
            h = ledger["state"]["holdings"].get(t)
            if not h:
                continue
            excess = h["shares"] * p - targets[t] / 100.0 * nav
            if excess <= 0:
                continue
            take = min(excess, shortfall)
            trim(ledger, t, p, take, as_of, f"rebalance_{reason_prefix}")
            shortfall -= take

    # If trimming could not raise the full amount (incumbents stale, so unpriceable
    # and untrimmable), buy() clamps each spend to whatever cash is left and returns
    # silently — starving whoever sorts last. UFPT sat outside a 22-name target set
    # for a full day this way, with no warning anywhere.
    #
    # Fund at FULL target weight or not at all. A partially-funded entrant would stay
    # underweight forever: this function only ever trims overweights, so nothing tops
    # a position back up. A deferred name is simply an entrant again next run, when an
    # exit or a fresh price has freed the cash — that self-heals; a token position does
    # not. Either way the shortfall is now loud.
    deferred = []
    for t in entrants:
        p, _ = mark_price(t, prices, ledger)
        target_spend = targets[t] / 100.0 * nav
        # buy() clamps spend to cash, so this must gate on (near) the FULL amount:
        # gating on a fraction and then asking for the full spend just re-creates the
        # partial position by another route.
        if p is None or ledger["state"]["cash"] < target_spend * ENTRY_FUND_TOL:
            deferred.append(t)
            continue
        buy(ledger, t, p, target_spend, as_of, f"entered_{reason_prefix}")
    if deferred:
        ledger["underfunded_entrants"] = {"date": as_of, "tickers": sorted(deferred)}
        print(f"  ! {reason_prefix}: cash short — {len(deferred)} entrant(s) DEFERRED to the "
              f"next run: {sorted(deferred)}. The ledger is underweight its own target set.",
              file=sys.stderr)
    else:
        ledger.pop("underfunded_entrants", None)

    nav, stale = portfolio_value(ledger, prices)
    return nav, stale


# ── equal_dial: `equal`'s rule at the MRI's month-decision gross (operator 2026-11-13, PAPER ONLY) ──────────
# The gross is the share of the book's value its targets add up to: 1.0 when the month's dial is full, 0.5 when
# half, the rest cash. The MRI owns the decision (risk_state.json, block month_decision); this book only reads it.
DIAL_LEDGER = "equal_dial"
DIAL_GROSS = {"full": 1.0, "half": 0.5}
DIAL_STALE_DAYS = 7   # a risk_state.json whose as-of is older than this, before the session, is not read


def load_risk_state(path=None):
    """The parsed risk_state.json, or None when the file is absent, unreadable or not a JSON object
    (a bad file must not stop the other ledgers; the book then keeps its gross, code kept_no_file)."""
    try:
        doc = load_json(path or RISK_STATE_JSON, None)
    except (OSError, ValueError):
        return None
    return doc if isinstance(doc, dict) else None


def read_dial_decision(risk_state, session):
    """(decision, code): decision is {month, dial, decided_on} when this session may take the month's
    decision; otherwise None and the fixed code saying why not. Never a guess."""
    if risk_state is None:
        return None, "kept_no_file"
    md = risk_state.get("month_decision")
    if not isinstance(md, dict) or md.get("dial") not in DIAL_GROSS:
        return None, "kept_no_decision"
    try:
        age = (date.fromisoformat(session) - date.fromisoformat(str(risk_state.get("asof"))[:10])).days
    except ValueError:
        return None, "kept_stale_file"      # no readable as-of: the file's age cannot be shown
    if age > DIAL_STALE_DAYS:
        return None, "kept_stale_file"
    if md.get("month") != session[:7]:
        return None, "kept_month_mismatch"
    return {"month": md["month"], "dial": md["dial"], "decided_on": md.get("decided_on")}, "decided"


def dial_resize(ledger, prices, as_of, old_gross, new_gross):
    """Resize every held position by new/old gross at today's marks, at the book's normal cost per side.
    Sells part of each holding to cash going down; buys back with the cash the book has going up. A
    position without a fresh mark is not traded. Not an exit: no closed round trip, exit_pending untouched.
    Returns the row's dial_note_detail (or None)."""
    ratio = new_gross / old_gross
    reason = f"dial_resize_{old_gross}_to_{new_gross}"
    plans, skipped = [], []
    for t in sorted(ledger["state"]["holdings"]):
        p, stale = mark_price(t, prices, ledger)
        if p is None or stale:
            skipped.append(t)
            continue
        plans.append((t, p, ledger["state"]["holdings"][t]["shares"] * p))
    detail = {}
    if ratio < 1:
        for t, p, value in plans:
            trim(ledger, t, p, value * (1 - ratio), as_of, reason)
    else:
        wants = [(t, p, value * (ratio - 1) / cost_factor()) for t, p, value in plans]
        need = sum(w for _, _, w in wants)
        scale = min(1.0, ledger["state"]["cash"] / need) if need > 0 else 1.0
        if scale < 1.0:
            detail["buyback_cash_limited"] = True
        for t, p, want in wants:
            top_up(ledger, t, p, want * scale, as_of, reason)
    if skipped:
        detail["not_resized_stale_mark"] = skipped
    return detail or None


def dial_resize_late(ledger, prices, as_of, pending, gross):
    """Resize the holdings a resize skipped on a stale mark (`pending`: {ticker: ratio owed}) once their mark is
    fresh, by the stored ratio at today's marks and the book's normal cost, trims first and then buy-backs
    limited by cash as in dial_resize. `gross` is the book's gross now. A holding that left the book owes
    nothing. Returns (what is still pending, the row's detail for the late pass)."""
    keep, trims, buys, detail = {}, [], [], {}
    for t in sorted(pending):
        h = ledger["state"]["holdings"].get(t)
        if h is None:
            continue
        p, stale = mark_price(t, prices, ledger)
        if p is None or stale:
            keep[t] = pending[t]
            continue
        ratio = pending[t]
        item = (t, p, h["shares"] * p, ratio, f"dial_resize_late_{gross / ratio}_to_{gross}")
        (trims if ratio < 1 else buys).append(item)
    for t, p, value, ratio, reason in trims:
        trim(ledger, t, p, value * (1 - ratio), as_of, reason)
    wants = [(t, p, value * (ratio - 1) / cost_factor(), reason) for t, p, value, ratio, reason in buys]
    need = sum(w for _, _, w, _ in wants)
    scale = min(1.0, ledger["state"]["cash"] / need) if need > 0 else 1.0
    if scale < 1.0:
        detail["buyback_cash_limited"] = True
    for t, p, want, reason in wants:
        top_up(ledger, t, p, want * scale, as_of, reason)
    done = sorted(t for t, *_ in trims + buys)
    if done:
        detail["resized_late"] = done
    if keep:
        detail["still_pending"] = sorted(keep)
    return keep, detail


def run_dial_ledger(ledger, targets, prices, as_of, reason_prefix, risk_state, unknown=frozenset(), note_out=None):
    """equal_dial: take the month's decision if this session may, resize on a change of gross, then run
    `equal`'s own target pass (run_target_ledger) with every target weight times the gross."""
    out = note_out if note_out is not None else {}

    def before(led, tg):
        state = led["state"]
        prev = state.get("dial_state")
        old_gross = prev["gross"] if prev else 1.0
        pending, late_detail = {}, {}
        if prev and prev.get("pending_resize"):
            pending, late_detail = dial_resize_late(led, prices, as_of, dict(prev["pending_resize"]), old_gross)
        detail = None
        if prev and prev["month"] == as_of[:7]:
            note, gross = "kept_month_already_decided", old_gross
        else:
            dec, code = read_dial_decision(risk_state, as_of)
            if dec is None:
                note, gross = (code, old_gross) if prev else ("initial_full", 1.0)
                detail = None if prev else {"cause": code}
            else:
                gross = DIAL_GROSS[dec["dial"]]
                note = "decided"
                state["dial_state"] = {"month": dec["month"], "dial": dec["dial"], "gross": gross,
                                       "decided_on": dec["decided_on"], "read_at_session": as_of}
                if gross != old_gross:
                    detail = dial_resize(led, prices, as_of, old_gross, gross)
                    for t in (detail or {}).get("not_resized_stale_mark", ()):
                        owed = pending.get(t, 1.0) * (gross / old_gross)
                        if abs(owed - 1.0) < 1e-12:
                            pending.pop(t, None)
                        else:
                            pending[t] = owed
        if state.get("dial_state") is not None:
            if pending:
                state["dial_state"]["pending_resize"] = pending
            else:
                state["dial_state"].pop("pending_resize", None)
        if late_detail:
            detail = {**(detail or {}), **late_detail}
        out.update({"gross": gross, "dial_note": note, "dial_note_detail": detail})
        return {t: w * gross for t, w in tg.items()}

    result = run_target_ledger(ledger, targets, prices, as_of, reason_prefix, unknown=unknown, before_trades=before)
    owed = (ledger["state"].get("dial_state") or {}).get("pending_resize")
    if owed:
        for t in [t for t in owed if t not in ledger["state"]["holdings"]]:
            del owed[t]                                   # sold on this row: nothing is owed any more
        if not owed:
            del ledger["state"]["dial_state"]["pending_resize"]
    return result


def hold_ledger(ledger, prices, as_of):
    """Advance the day and mark NAV without trading. Used when the upstream source
    that defines this ledger's target set is unhealthy or absent."""
    rewind_or_advance(ledger, as_of)
    credit_dividends(ledger, as_of)
    return portfolio_value(ledger, prices)


def top_up(ledger, ticker, price, spend, as_of, reason):
    """Add to an existing position (plan3 band rebalance). Entry basis becomes the
    weighted average so the closed-trade return stays honest."""
    h = ledger["state"]["holdings"].get(ticker)
    spend = min(spend, ledger["state"]["cash"])
    if not h or price is None or spend <= 0:
        return
    new_shares = spend * cost_factor() / price
    total = h["shares"] + new_shares
    h["entry_price"] = round((h["entry_price"] * h["shares"] + price * new_shares) / total, 4)
    h["shares"] = total
    ledger["state"]["cash"] -= spend
    ledger["trades"].append({"date": as_of, "side": "buy", "ticker": ticker,
                             "price": round(price, 4), "value": round(spend, 4), "reason": reason})


def plan3_risk_tier(state, dd):
    """Kill-switch tier from ledger drawdown, with hysteresis on recovery."""
    tier = state.get("risk_tier", 1.0)
    if dd <= PLAN3_DD_QUARTER:
        tier = min(tier, 0.25)
    elif dd <= PLAN3_DD_HALF:
        tier = min(tier, 0.5)
    if tier == 0.25 and dd > PLAN3_DD_QUARTER + PLAN3_TIER_HYSTERESIS:
        tier = 0.5
    if tier == 0.5 and dd > PLAN3_DD_HALF + PLAN3_TIER_HYSTERESIS:
        tier = 1.0
    state["risk_tier"] = tier
    return tier


def run_plan3_ledger(ledger, plan, prices, as_of):
    """plan3 · bold: momentum targets from portfolio_plan_momo.json, with the
    defense layers the flat target-set ledgers don't have (see constants above).

    Unlike run_target_ledger this DOES rebalance held names toward target — cash
    here is an explicit regime decision (gross throttle x kill-switch tier), never
    a residual — but only outside a +/-25% band so drift doesn't churn."""
    rewind_or_advance(ledger, as_of)
    credit_dividends(ledger, as_of)
    st = ledger["state"]
    st.setdefault("hwm", {})
    st.setdefault("cooldown", {})
    st.setdefault("risk_tier", 1.0)
    st.setdefault("halted", False)

    if st["halted"]:
        return portfolio_value(ledger, prices)  # flat until the user resets the halt

    # 1 ── high-water marks, then trailing stops (fresh marks only; a stale mark
    # can neither raise the water line nor fire a stop)
    for t in list(st["holdings"]):
        p, stale = mark_price(t, prices, ledger)
        if p is None or stale:
            continue
        hw = max(st["hwm"].get(t, p), p)
        st["hwm"][t] = hw
        if p <= hw * (1.0 - PLAN3_TRAIL_STOP):
            sell(ledger, t, p, as_of, "stop_plan3")
            st["cooldown"][t] = as_of
            st["hwm"].pop(t, None)

    # 2 ── kill switch on the ledger's own drawdown from peak NAV. A manual halt
    # reset rebases the peak (state.peak_since) — otherwise the very next run
    # would measure dd from the pre-crash peak and re-halt instantly.
    nav, _ = portfolio_value(ledger, prices)
    since = st.get("peak_since")
    prior_navs = [r["nav"] for r in ledger["nav_series"]
                  if r.get("nav") is not None and (not since or r["date"] >= since)]
    peak = max(prior_navs + [nav] + ([] if since else [START_NAV]))
    dd = nav / peak - 1.0
    if dd <= PLAN3_DD_KILL:
        for t in sorted(st["holdings"]):
            p, _ = mark_price(t, prices, ledger)
            sell(ledger, t, p, as_of, "killswitch_plan3")
        st["halted"] = True
        st["risk_tier"] = 0.0
        st["hwm"] = {}
        print(f"  ! plan3: KILL SWITCH — drawdown {dd:.1%} breached {PLAN3_DD_KILL:.0%}; "
              f"book liquidated and HALTED (reset via --reset-plan3-halt)", file=sys.stderr)
        return portfolio_value(ledger, prices)
    tier = plan3_risk_tier(st, dd)

    # 3 ── target set: momentum plan x cooldown filter
    targets = {p["symbol"]: p["weight_pct"] for p in (plan.get("positions") or [])}
    for t, stop_date in list(st["cooldown"].items()):
        age = (date.fromisoformat(as_of) - date.fromisoformat(stop_date)).days
        if age >= PLAN3_COOLDOWN_DAYS:
            st["cooldown"].pop(t)          # served its time
        else:
            targets.pop(t, None)           # still banned from re-entry
    gross = (plan.get("regime") or {}).get("gross_exposure_pct", 100.0) / 100.0 * tier

    # 4 ── leavers (rank decay), with the same 2-consecutive-runs exit grace as
    # the other ledgers so a one-week flap around rank #13 causes zero churn
    held = set(st["holdings"])
    target_set = set(targets)
    pending = ledger.setdefault("exit_pending", {})
    for t in sorted(held - target_set):
        first = pending.get(t)
        if first is None or first == as_of:
            pending.setdefault(t, as_of)
            continue
        p, _ = mark_price(t, prices, ledger)
        sell(ledger, t, p, as_of, "left_plan3")
        st["hwm"].pop(t, None)
    for t in list(pending):
        if t in target_set:
            pending.pop(t, None)

    # 5 ── band rebalance toward target value = weight x nav x gross.
    # Trims first (they raise the cash the buys need), then entrants, then top-ups.
    nav, _ = portfolio_value(ledger, prices)
    for t in sorted(set(st["holdings"]) & target_set):
        p, stale = mark_price(t, prices, ledger)
        if p is None or stale:
            continue
        h = st["holdings"][t]
        value = h["shares"] * p
        target_value = targets[t] / 100.0 * nav * gross
        if value > target_value * (1 + PLAN3_REBAL_BAND) \
                and value - target_value > PLAN3_MIN_TRADE:
            trim(ledger, t, p, value - target_value, as_of, "rebalance_plan3")

    entrants = []
    for t in sorted(target_set - set(st["holdings"])):
        p, stale = mark_price(t, prices, ledger)
        if p is None or stale:
            continue  # never open on a stale/absent mark
        target_value = targets[t] / 100.0 * nav * gross
        if target_value <= PLAN3_MIN_TRADE:
            continue  # throttled to dust (e.g. quarter gross): defer, don't churn
        entrants.append((t, p, target_value))
    # Entrant funding beats the drift band: when cash is short, trim incumbents
    # toward their exact target (mirrors run_target_ledger's funding pass) —
    # otherwise a name whose value sits just inside the band pins the cash and
    # a returning entrant starves indefinitely.
    shortfall = sum(tv for _, _, tv in entrants) - st["cash"]
    if entrants and shortfall > 0:
        for t in sorted(set(st["holdings"]) & target_set):
            if shortfall <= 0:
                break
            p, stale = mark_price(t, prices, ledger)
            if p is None or stale:
                continue
            excess = st["holdings"][t]["shares"] * p - targets[t] / 100.0 * nav * gross
            if excess <= 0:
                continue
            take = min(excess, shortfall)
            trim(ledger, t, p, take, as_of, "rebalance_plan3")
            shortfall -= take
    for t, p, target_value in entrants:
        if st["cash"] < target_value * ENTRY_FUND_TOL:
            continue  # still underfunded: it is simply an entrant again next run
        buy(ledger, t, p, target_value, as_of, "entered_plan3")
        st["hwm"][t] = p

    for t in sorted(set(st["holdings"]) & target_set):
        p, stale = mark_price(t, prices, ledger)
        if p is None or stale:
            continue
        h = st["holdings"][t]
        value = h["shares"] * p
        target_value = targets[t] / 100.0 * nav * gross
        shortfall = target_value - value
        if value < target_value * (1 - PLAN3_REBAL_BAND) and shortfall > PLAN3_MIN_TRADE:
            top_up(ledger, t, p, min(shortfall, st["cash"]), as_of, "rebalance_plan3")

    return portfolio_value(ledger, prices)


def content_age_hours(generated_at):
    """Age of a producer's own timestamp. File mtime is useless — a git checkout
    resets it even on stale content."""
    if not generated_at:
        return None
    try:
        ts = datetime.fromisoformat(str(generated_at).replace("Z", "+00:00"))
    except ValueError:
        return None
    return (datetime.now(timezone.utc) - ts).total_seconds() / 3600.0


def factor_healthy(factor_raw, book, as_of):
    """Validate factor_scores.json directly. Returns (ok, reason).

    Checks the INPUT, never the portfolio's reaction to it: content freshness, and
    scored_count against the last run that passed. A truncated or stale file trades
    nothing; a genuine mass demotion trades immediately.
    """
    age = content_age_hours(factor_raw.get("generated_at"))
    if age is None:
        return False, "factor_scores.json has no parseable generated_at"
    if age > FACTOR_MAX_AGE_H:
        return False, f"factor_scores.json is {age:.1f}h old (max {FACTOR_MAX_AGE_H}h)"
    scored = factor_raw.get("scored_count")
    if not scored:
        return False, "factor_scores.json reports scored_count=0"
    last_good = (book.get("health") or {}).get("factor_scored_count")
    if last_good and scored < last_good * SCORED_COUNT_MIN_RATIO:
        return False, (f"scored_count collapsed: {scored} vs {last_good} last healthy run "
                       f"(< {SCORED_COUNT_MIN_RATIO:.0%})")
    return True, ""


def targets_healthy(name, targets, ledger, allow_empty=False):
    """An empty target set for a ledger that holds positions is a producer failure,
    not an instruction to liquidate. (This is the deterministic replacement for the
    'target set vanished' arm of the old collapse breaker.)

    allow_empty: the producer itself said "nothing qualifies" (a gate-on-read
    overlay, evaluated and empty by design), as opposed to not having run at all.
    """
    if not targets and ledger["state"]["holdings"] and not allow_empty:
        return False, f"{name}: target set is empty while holding " \
                      f"{len(ledger['state']['holdings'])} names"
    return True, ""


def run_mine_ledger(ledger, snapshot, prices, as_of):
    """Unitized ledger of the user's actual holdings."""
    rewind_or_advance(ledger, as_of)
    credit_dividends(ledger, as_of)  # pay holders before applying today's snapshot
    state = ledger["state"]

    # Mark existing book first (pre-flow value)
    pre_value = state["cash"]
    for t, h in state["holdings"].items():
        p, _ = mark_price(t, prices, ledger)
        pre_value += h["shares"] * (p if p is not None else h["entry_price"])

    if state["units"] is None:
        # Inception of the mine ledger: requires a snapshot
        if not snapshot:
            return None, []
        state["cash"] = float(snapshot.get("cash") or 0)
        state["holdings"] = {}
        for h in snapshot.get("holdings", []):
            t = (h.get("ticker") or "").upper()
            v = num(h.get("value"))
            p, stale = mark_price(t, prices, ledger)
            if not t or v is None:
                continue
            if p is None:
                state["cash"] += v  # can't price it: hold as cash, honest
                continue
            state["holdings"][t] = {"entry_date": as_of, "entry_price": round(p, 4),
                                    "shares": v / p}
        total = state["cash"] + sum(
            h["shares"] * ledger["last_marks"].get(t, h["entry_price"])
            for t, h in state["holdings"].items())
        state["units"] = total / START_NAV if total > 0 else None
        if state["units"] is None:
            return None, []
        nav_pu = START_NAV
    else:
        nav_pu = pre_value / state["units"] if state["units"] else None
        if snapshot and snapshot.get("saved_at_date") == as_of:
            # User updated holdings today: diff = trades; value delta = flow (units move)
            new_holdings = {}
            new_cash = float(snapshot.get("cash") or 0)
            new_value = new_cash
            for h in snapshot.get("holdings", []):
                t = (h.get("ticker") or "").upper()
                v = num(h.get("value"))
                p, _ = mark_price(t, prices, ledger)
                if not t or v is None:
                    continue
                if p is None:
                    new_cash += v
                    new_value += v
                    continue
                prev = state["holdings"].get(t)
                new_holdings[t] = {
                    "entry_date": prev["entry_date"] if prev else as_of,
                    "entry_price": prev["entry_price"] if prev else round(p, 4),
                    "shares": v / p,
                }
                new_value += v
                if prev is None:
                    ledger["trades"].append({"date": as_of, "side": "buy", "ticker": t,
                                             "price": round(p, 4), "value": round(v, 4),
                                             "reason": "user_edit"})
            for t in set(state["holdings"]) - set(new_holdings):
                p, _ = mark_price(t, prices, ledger)
                ledger["trades"].append({"date": as_of, "side": "sell", "ticker": t,
                                         "price": round(p, 4) if p else None, "value": None,
                                         "reason": "user_edit"})
            flow = new_value - pre_value
            if nav_pu and abs(flow) > 1e-9:
                state["units"] += flow / nav_pu  # deposits/withdrawals move units, not NAV
            state["holdings"] = new_holdings
            state["cash"] = new_cash

    value = state["cash"]
    stale = []
    for t, h in state["holdings"].items():
        p, is_stale = mark_price(t, prices, ledger)
        value += h["shares"] * (p if p is not None else h["entry_price"])
        if is_stale:
            stale.append(t)
    nav_pu = value / state["units"] if state["units"] else None
    return nav_pu, stale


bench_hist_holder = {}  # {sym: {date: close}} fetched once per run for backfill


BENCH_RETRY_WAITS = (20, 60, None)      # seconds to wait after a refused call; None: the last try


def fetch_benchmark_history(start_date):
    """Daily closes for every benchmark from start_date -> today: {sym: {date: close}}.
    Lets benchmarks added after inception (e.g. SOXX/DRAM) be backfilled to the
    common start date so every selected ETF is indexed from the same point."""
    out = {b: {} for b in BENCHMARKS}
    try:
        import yfinance as yf
        for b in BENCHMARKS:
            # Yahoo refuses a call now and then right after the price fetch (2026-11-28: the primary benchmark, so no
            # book got its row that day). A refused call is tried again before the benchmark is given up.
            for wait in BENCH_RETRY_WAITS:
                try:
                    hist = yf.Ticker(b).history(start=start_date, interval="1d")
                    if hist is not None and not hist.empty:
                        for idx, c in hist["Close"].dropna().items():
                            d = idx.date().isoformat() if hasattr(idx, "date") else str(idx)[:10]
                            out[b][d] = round(float(c), 4)
                    break
                except Exception as e:
                    print(f"  {b} history failed: {e}", file=sys.stderr)
                    if wait is not None:
                        time.sleep(wait)
    except Exception as e:
        print(f"  benchmark history fetch failed: {e}", file=sys.stderr)
    return out


def backfill_benches(ledger):
    """Fill any missing benchmark close in this ledger's nav_series from the
    fetched history, so a late-added benchmark spans the full record (not just
    from when it was first added)."""
    hist = bench_hist_holder.get("hist") or {}
    if not hist:
        return
    for r in ledger.get("nav_series", []):
        b = r.setdefault("benches", {})
        for sym, by_date in hist.items():
            if b.get(sym) is None and r["date"] in by_date:
                b[sym] = by_date[r["date"]]


def compute_summary(nav_series, trades, closed, inception):
    rows = [r for r in nav_series if r.get("nav") is not None]
    if len(rows) < 1:
        return {"observations": 0}
    navs = [r["nav"] for r in rows]
    n = len(navs)
    days = max(1, (date.fromisoformat(rows[-1]["date"]) - date.fromisoformat(inception)).days)
    cum = navs[-1] / START_NAV - 1
    cagr = (navs[-1] / START_NAV) ** (365.0 / days) - 1 if days >= 30 else None
    peak, maxdd = navs[0], 0.0
    for v in navs:
        peak = max(peak, v)
        maxdd = min(maxdd, v / peak - 1)
    sharpe = None
    if n >= 21:
        rets = [navs[i] / navs[i - 1] - 1 for i in range(1, n)]
        mean = sum(rets) / len(rets)
        var = sum((x - mean) ** 2 for x in rets) / (len(rets) - 1)
        if var > 0:
            sharpe = round(mean / math.sqrt(var) * math.sqrt(252), 2)
    # Excess return vs each benchmark over the same window
    excess_vs = {}
    for b in BENCHMARKS:
        b_rows = [r for r in rows if (r.get("benches") or {}).get(b) is not None]
        if b_rows:
            b0, b1 = b_rows[0]["benches"][b], b_rows[-1]["benches"][b]
            if b0:
                excess_vs[b] = round((cum - (b1 / b0 - 1)) * 100, 2)
    excess = excess_vs.get(PRIMARY_BENCHMARK)
    wins = [c for c in closed if c.get("return_pct") is not None]
    traded = sum(t.get("value") or 0 for t in trades)
    return {
        "observations": n,
        "inception": inception,
        "cumulative_return_pct": round(cum * 100, 2),
        "cagr_pct": round(cagr * 100, 2) if cagr is not None else None,
        "max_drawdown_pct": round(maxdd * 100, 2),
        "sharpe": sharpe,
        "excess_vs_bench_pct": excess,
        "excess_vs": excess_vs,
        "closed_trades": len(wins),
        "win_rate_pct": round(100 * sum(1 for c in wins if c["return_pct"] > 0) / len(wins), 1) if wins else None,
        "avg_hold_days": round(sum(c["hold_days"] for c in closed) / len(closed), 1) if closed else None,
        "total_traded_value": round(traded, 2),
        "open_positions": None,  # filled by caller
    }


def backfill_post_exit(ledger, prices, as_of):
    for c in ledger["closed"]:
        if c["post_exit_return_pct"] is not None or c.get("exit_price") in (None, 0):
            continue
        elapsed = (date.fromisoformat(as_of) - date.fromisoformat(c["exit_date"])).days
        if elapsed >= POST_EXIT_DAYS:
            p = num(prices.get(c["ticker"]))
            if p is not None:
                c["post_exit_return_pct"] = round((p / c["exit_price"] - 1) * 100, 2)
                c["post_exit_days"] = elapsed


def price_session(stocks):
    """(session, why): the completed session the prices in stocks.json are the close of, from
    the `_meta.price_asof` stamp refresh_prices.py writes only after its all-or-nothing date
    check. (None, reason) when there is no stamp, or when a fetch wrote rows after the stamp
    (its prices are intraday or of another date): such a file has no session to key a row by."""
    meta = stocks[0].get("_meta") if stocks and isinstance(stocks[0], dict) else None
    meta = meta if isinstance(meta, dict) else {}
    asof, at = meta.get("price_asof"), meta.get("price_refresh_at")
    if not asof or not at:
        return None, "stocks.json carries no price_asof stamp (prices are not a completed session's close)"
    newest_fetch = max((str(s["Last_Updated"])[:16] for s in stocks
                        if isinstance(s, dict) and s.get("Last_Updated")), default="")
    if newest_fetch > str(at).replace("T", " ")[:16]:
        return None, (f"rows were fetched ({newest_fetch}) after the price_asof stamp ({at}); "
                      f"prices are not that session's close")
    return str(asof)[:10], None


def ledger_row_due(ledger, as_of, rewrite_same_session=False):
    """A row for `as_of` may be written only when it is newer than the ledger's last row. A
    ledger may re-run its own session (mine) only when that last row was itself keyed by the
    session; a row written before session keys existed is never rewritten."""
    rows = ledger.get("nav_series") or []
    if not rows:
        return True
    last = rows[-1]
    d = str(last.get("date"))[:10]
    return as_of > d or (rewrite_same_session and as_of == d and last.get("price_session") == as_of)


def market_state_record(session, path=None):
    """The MRI's market state for a session as {step, driver, as_of}, or the same keys null with a `reason` when the file is
    missing, unreadable or its as-of is more than DIAL_STALE_DAYS before the session. For later attribution only: it changes
    no holding, weight, exposure or return."""
    none = {"step": None, "driver": None, "as_of": None}
    try:
        doc = load_json(path or MARKET_STATE_JSON, None)
    except (OSError, ValueError):
        doc = None
    if not isinstance(doc, dict):
        return {**none, "reason": "market_state.json missing or unreadable"}
    try:
        age = (date.fromisoformat(session) - date.fromisoformat(str(doc.get("asof"))[:10])).days
    except ValueError:
        return {**none, "reason": "market_state.json has no readable as-of"}
    if age > DIAL_STALE_DAYS:
        return {**none, "reason": f"market_state.json is {age} days old"}
    return {"step": doc.get("step"), "driver": doc.get("driver"), "as_of": str(doc["asof"])[:10]}


def finalize_ledger(led, nav, stale, benches, as_of, inception):
    """Append today's NAV point, backfill post-exit marks, recompute summary."""
    led["nav_series"].append({"date": as_of, "nav": round(nav, 4) if nav is not None else None,
                              "bench": benches.get(PRIMARY_BENCHMARK),  # back-compat (IWM)
                              "benches": benches, "stale_marks": stale,
                              "price_session": as_of,
                              "market_state": market_state_record(as_of)})
    backfill_post_exit(led, prices_holder.get("prices", {}), as_of)
    led["summary"] = compute_summary(led["nav_series"], led["trades"], led["closed"], inception)
    led["summary"]["open_positions"] = len(led["state"]["holdings"])


# prices are passed explicitly everywhere except backfill inside finalize_ledger;
# stash them so finalize_ledger can reach the current run's marks without threading
# the arg through every caller.
prices_holder = {}


def process_user_mine_ledgers(prices, benches, as_of):
    """Per-user `mine` ledgers (multi-user). Reads every saved snapshot from
    my_portfolio (service key), advances each user's mine ledger held in
    user_mine_ledgers, and writes it back. Each user's ledger inceptions on the
    first run that sees their snapshot. Returns a count for logging.
    """
    rows = sb_get("my_portfolio?select=user_id,holdings,cash,saved_at")
    if not rows:
        return 0
    done = 0
    for snap in rows:
        uid = snap.get("user_id")
        if not uid:
            continue
        if snap.get("saved_at"):
            snap["saved_at_date"] = snap["saved_at"][:10]
        existing = sb_get(f"user_mine_ledgers?user_id=eq.{uid}&select=data") or []
        stored = existing[0]["data"] if existing else None
        led = stored["ledger"] if stored and "ledger" in stored else empty_ledger()
        inception = (stored or {}).get("inception") or as_of
        if not ledger_row_due(led, as_of, rewrite_same_session=True):
            continue
        nav, stale = run_mine_ledger(led, snap, prices, as_of)
        finalize_ledger(led, nav, stale, benches, as_of, inception)
        backfill_benches(led)  # late-added benchmarks -> full record
        sb_upsert("user_mine_ledgers",
                  {"user_id": uid, "data": {"ledger": led, "inception": inception},
                   "updated_at": datetime.now(timezone.utc).isoformat()},
                  "user_id")
        done += 1
    return done


def main():
    parser = argparse.ArgumentParser(description="Update live paper-trading ledgers.")
    parser.add_argument("--as-of", type=str, default=None, help="Override date (YYYY-MM-DD, testing)")
    parser.add_argument("--stocks-json", type=str, default=None, help="Override stocks.json path (testing)")
    parser.add_argument("--skip-benchmark", action="store_true", help="No yfinance call (testing)")
    parser.add_argument("--mine-only", action="store_true",
                        help="Advance ONLY per-user mine ledgers; never touch plan/plan2/equal "
                             "(on-demand refresh must not re-stamp the global ledgers).")
    parser.add_argument("--reset-plan3-halt", action="store_true",
                        help="Clear plan3's kill-switch halt (deliberate user action after a "
                             "-20%% drawdown liquidation; the ledger re-enters from cash).")
    args = parser.parse_args()
    as_of = args.as_of or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    # Held-book / underfunded events for the run. Written to the ledger book as an
    # `alerts` block (-> Supabase -> site banner) so the pipeline keeps committing
    # the day's data; see the note at the end of main() for why not a nonzero exit.
    alerts = []
    guard_tripped = []  # subset that caused a ledger to hold (for the stderr summary)

    stocks_path = Path(args.stocks_json) if args.stocks_json else STOCKS_JSON
    stocks = load_json(stocks_path, [])
    if not args.as_of:
        session, why = price_session(stocks)
        if session is None:
            print(f"Paper ledgers: no row written - {why}", file=sys.stderr)
            return
        as_of = session   # the row is keyed by the session its prices are the close of
    prices = {s["symbol"]: s.get("price") for s in stocks if s.get("symbol")}
    prices_holder["prices"] = prices
    # Price freshness: modal Last_Updated date == the date this scan ran; anything
    # older is a row the scan failed to refresh. See price_is_stale.
    asof_map = {s["symbol"]: str(s["Last_Updated"])[:10] for s in stocks
                if s.get("symbol") and s.get("Last_Updated")}
    snapshot_date = (collections.Counter(asof_map.values()).most_common(1)[0][0]
                     if asof_map else None)
    price_asof_holder["asof"] = asof_map
    price_asof_holder["older"] = {s["symbol"] for s in stocks
                                  if isinstance(s, dict) and s.get("symbol") and s.get("price_older_than_asof")}
    price_asof_holder["snapshot_date"] = snapshot_date
    if snapshot_date:
        behind = sum(1 for d in asof_map.values() if d < snapshot_date)
        print(f"  · price snapshot {snapshot_date}: {behind}/{len(asof_map)} ticker(s) "
              f"carry an older mark and are untradable this run", file=sys.stderr)
        # The scan's calendar day may follow the session (a market holiday, or a run on the next day): the marks are still that
        # session's closes when the price stamp says so. Only a date given by hand can be older than the marks.
        if snapshot_date > as_of and price_session(stocks)[0] != as_of:
            print(f"  ! price snapshot {snapshot_date} is AHEAD of as_of {as_of} — "
                  f"marks postdate the ledger date", file=sys.stderr)
            alerts.append({"date": as_of, "severity": "error", "scope": "prices",
                           "kind": "snapshot_ahead",
                           "detail": f"stocks.json snapshot {snapshot_date} > as_of {as_of}"})
    dividends_holder["divs"] = (load_json(DIVIDENDS_JSON, {}) or {}).get("tickers", {})
    book = load_json(LEDGERS_JSON, None) or {
        "inception": as_of,
        "config": {"cost_bps": COST_BPS, "benchmarks": BENCHMARKS,
                   "primary_benchmark": PRIMARY_BENCHMARK, "start_nav": START_NAV},
        "ledgers": {"equal": empty_ledger()},
    }
    # plan / plan2 / plan3 (retired 2026-08-27) and the *_llm lane (retired 2026-08-26)
    # are NO LONGER computed or seeded on new books. Pre-existing books keep their frozen
    # history (setdefault never removes). The live books are `equal` + `rn_depth`.
    # code_book / qwen_book (the monthly formation books) stopped 2026-11-27 (operator): history kept, no longer advanced. So did rn_gemini
    # (2026-12-29): its verdict file was removed 2026-11-16, and the missing file raised an error at every run, which kept the site's health dot red.
    for _k in ("rn_depth", "rn_opus", "rn_opus_watch", "ai_book", LIMITS_LEDGER, CONVICTION_LEDGER, "rn_v4", "rn_v4_low", "rn_v4_abs", DIAL_LEDGER):
        book["ledgers"].setdefault(_k, empty_ledger())  # add to pre-existing books
    book["ledgers"].pop("mine", None)  # mine is per-user now (user_mine_ledgers)
    book.setdefault("config", {})["benchmarks"] = BENCHMARKS
    book["config"]["primary_benchmark"] = PRIMARY_BENCHMARK
    # config.cost_bps is what the SITE reports and what the what-if commission
    # overlay treats as already-charged. It was only ever written at book creation,
    # so it still said 10 after COST_BPS moved to 25 on 2026-07-20: the site
    # understated the drag, and re-costing to 25bps in the UI added a second 15bps
    # on top of the 25 the ledger had already taken. Restamp it every run.
    book["config"]["cost_bps"] = COST_BPS
    book["config"]["start_nav"] = START_NAV
    ledgers = book["ledgers"]

    bench_hist_holder["hist"] = {} if args.skip_benchmark else fetch_benchmark_history(book["inception"])
    # Benchmarks are the closes OF THE SESSION the book is marked at, never the latest bar.
    benches = {b: (bench_hist_holder["hist"].get(b) or {}).get(as_of) for b in BENCHMARKS}
    if not args.skip_benchmark and benches.get(PRIMARY_BENCHMARK) is None:
        print(f"Paper ledgers: no row written - no {PRIMARY_BENCHMARK} close for session {as_of} yet",
              file=sys.stderr)
        return

    # ── global ledgers: plan / plan2 / equal (identical for every user) ──
    # Skipped under --mine-only so an on-demand mine refresh never re-stamps the
    # global ledgers with stale prices (that produced frozen NAV tails). The
    # global book is left exactly as loaded; only the daily/weekly chain advances it.
    global_due = ledger_row_due(ledgers["equal"], as_of)
    if not args.mine_only and not global_due:
        print(f"  · global ledgers: session {as_of} is already recorded - no row written", file=sys.stderr)
        # heartbeat only (controlTower and the takeover route read book.last_updated); no row, no trade
        book["last_updated"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        LEDGERS_JSON.write_text(json.dumps(book, indent=1, sort_keys=True) + "\n", encoding="utf-8")
        save_ledgers_to_supabase(book)
    if not args.mine_only and global_due:
        factor_raw = load_json(FACTOR_SCORES_JSON, {}) or {}
        factor = factor_raw.get("tickers", {})
        fct_ok, fct_why = factor_healthy(factor_raw, book, as_of)
        if not fct_ok:
            print(f"  ! factor_scores unhealthy: {fct_why} — equal/rn_depth hold", file=sys.stderr)
            alerts.append({"date": as_of, "severity": "error", "scope": "factor_scores",
                           "detail": fct_why})
            guard_tripped.append(f"factor_scores: {fct_why}")

        def run_or_hold(name, targets, prefix, unknown=frozenset(), source_ok=True, why="",
                        allow_empty_targets=False, runner=run_target_ledger):
            """Trade only when the source that defines this target set is healthy."""
            led = ledgers[name]
            ok, reason = (source_ok, why) if not source_ok else targets_healthy(
                name, targets, led, allow_empty=allow_empty_targets)
            if not ok:
                print(f"  ! {name}: holding book unchanged — {reason}", file=sys.stderr)
                alerts.append({"date": as_of, "severity": "error", "scope": name,
                               "kind": "held", "detail": reason})
                if reason not in guard_tripped:
                    guard_tripped.append(reason)
                return hold_ledger(led, prices, as_of)
            nav_stale = runner(led, targets, prices, as_of, prefix, unknown=unknown)
            uf = led.get("underfunded_entrants")
            if uf and uf.get("date") == as_of:
                alerts.append({"date": as_of, "severity": "warn", "scope": name,
                               "kind": "underfunded", "detail": f"deferred: {uf['tickers']}"})
            if unknown & set(led["state"]["holdings"]):
                carried = sorted(unknown & set(led["state"]["holdings"]))
                alerts.append({"date": as_of, "severity": "info", "scope": name,
                               "kind": "unevaluated_held", "detail": f"carried: {carried}"})
            return nav_stale

        # plan / plan2 RETIRED 2026-08-27 — no longer computed. The plan/plan2
        # paper ledgers are frozen in paper_ledgers.json. The live quant book is `equal`.

        # A held name the quant engine did not band today is unknown, not demoted.
        unknown_quant = {t for t in ledgers["equal"]["state"]["holdings"]
                         if not evaluated_quant(factor.get(t))}
        research = sorted(t for t, e in factor.items() if e.get("fct_band") == "research_now")
        eq_weight = 100.0 / max(len(research), MIN_EQUAL_NAMES) if research else 0   # #8 cash residual when few
        nav_eq, stale_eq = run_or_hold("equal", {t: eq_weight for t in research}, "rank",
                                       unknown=unknown_quant, source_ok=fct_ok, why=fct_why)
        finalize_ledger(ledgers["equal"], nav_eq, stale_eq, benches, as_of, book["inception"])
        backfill_benches(ledgers["equal"])  # late-added benchmarks -> full record

        # ── equal_dial: `equal`'s targets at the MRI's month-decision gross, PAPER ONLY (operator 2026-11-13) ──
        # Same targets, grace, costs and stale-mark handling as `equal` (run_target_ledger); only the gross differs.
        # Every row carries gross and dial_note. kis/targets.py refuses this id; it is on no real-money list.
        dial_out = {}
        unknown_dial = {t for t in ledgers[DIAL_LEDGER]["state"]["holdings"] if not evaluated_quant(factor.get(t))}
        nav_dl, stale_dl = run_or_hold(
            DIAL_LEDGER, {t: eq_weight for t in research}, "rank", unknown=unknown_dial, source_ok=fct_ok, why=fct_why,
            runner=lambda led, tg, px, ao, pf, unknown: run_dial_ledger(
                led, tg, px, ao, pf, load_risk_state(), unknown=unknown, note_out=dial_out))
        finalize_ledger(ledgers[DIAL_LEDGER], nav_dl, stale_dl, benches, as_of, book["inception"])
        _held_gross = (ledgers[DIAL_LEDGER]["state"].get("dial_state") or {}).get("gross", 1.0)
        ledgers[DIAL_LEDGER]["nav_series"][-1].update(
            {"gross": dial_out.get("gross", _held_gross), "dial_note": dial_out.get("dial_note", "held_source_unhealthy")})
        if dial_out.get("dial_note_detail"):
            ledgers[DIAL_LEDGER]["nav_series"][-1]["dial_note_detail"] = dial_out["dial_note_detail"]
        backfill_benches(ledgers[DIAL_LEDGER])

        # ── LLM-overlay variants (plan_llm / plan2_llm / equal_llm): RETIRED ──
        # The old conviction/MoS LLM A/B lane (fed by portfolio_plan_llm.json +
        # fct_band_llm, with the F-04 hysteresis) was retired in the depth migration
        # (2026-08-26). rn_depth (below) is the depth paper book now. The three
        # ledgers stay in paper_ledgers.json with their history frozen — no longer
        # recomputed, never liquidated, just not advanced.

        # ── rn_depth: the site's RESEARCH NOW panel, equally weighted ────────
        # Held (not liquidated) when the depth file is missing or empty, same as
        # the LLM ledgers treat an absent overlay: no depth run today is a known
        # state, not a verdict that every name left the panel.
        depth_raw = load_json(DEPTH_OVERLAY_JSON, {}) or {}
        depth_tk = depth_raw.get("tickers", {})
        rn_targets = depth_targets(factor, depth_tk)
        depth_ok = bool(depth_tk) and fct_ok
        depth_why = fct_why if not fct_ok else (
            "depth_overlay.json missing or empty" if not depth_tk else "")
        depth_gate_zero = overlay_gated_empty(depth_raw)
        unknown_depth = set() if depth_gate_zero else {
            t for t in ledgers["rn_depth"]["state"]["holdings"] if t not in depth_tk}
        nav_rn, stale_rn = run_or_hold("rn_depth", rn_targets, "rank",
                                       unknown=unknown_depth, source_ok=depth_ok,
                                       why=depth_why, allow_empty_targets=depth_gate_zero)
        if rn_targets:
            print(f"  · rn_depth: {len(rn_targets)} name(s) from depth_overlay "
                  f"(generated_at={depth_raw.get('generated_at')})", file=sys.stderr)
        finalize_ledger(ledgers["rn_depth"], nav_rn, stale_rn, benches, as_of, book["inception"])
        backfill_benches(ledgers["rn_depth"])

        # ── rn_opus: the Opus valuation run's BUY names (direction "undervalued"), PAPER ONLY (SPEC opus_v1) ──
        # Built exactly as rn_depth: same gate, same equal weighting, held when opus_overlay.json is missing or
        # empty. A separate ledger; kis/ledger_policy.py lists it as model-derived, and it is on no real-money list.
        opus_tk = ai_verdicts((load_json(OPUS_OVERLAY_JSON, {}) or {}).get("tickers", {}),
                              load_json(GEMINI_C_OVERLAY_JSON, {}) or {})
        opus_targets = depth_targets(factor, opus_tk)
        opus_ok = bool(opus_tk) and fct_ok
        opus_why = fct_why if not fct_ok else ("opus_overlay.json missing or empty" if not opus_tk else "")
        unknown_opus = {t for t in ledgers["rn_opus"]["state"]["holdings"] if t not in opus_tk}
        nav_op, stale_op = run_or_hold("rn_opus", opus_targets, "rank", unknown=unknown_opus,
                                       source_ok=opus_ok, why=opus_why)
        finalize_ledger(ledgers["rn_opus"], nav_op, stale_op, benches, as_of, book["inception"])
        backfill_benches(ledgers["rn_opus"])

        # ── rn_opus_watch: the same run's WATCH names, PAPER ONLY (operator 2026-11-16: track the watch list too) ──
        # A measurement of the WATCH verdict beside the BUY book, built through the same gate and weighting: the
        # WATCH rows are handed to depth_targets as its buy direction. Held when the file is missing or empty.
        watch_tk = {t: dict(r, direction="undervalued") for t, r in opus_tk.items()
                    if isinstance(r, dict) and r.get("verdict") == "WATCH"}
        watch_targets = depth_targets(factor, watch_tk)
        unknown_watch = {t for t in ledgers["rn_opus_watch"]["state"]["holdings"] if t not in opus_tk}
        nav_ow, stale_ow = run_or_hold("rn_opus_watch", watch_targets, "rank", unknown=unknown_watch,
                                       source_ok=opus_ok, why=opus_why)
        finalize_ledger(ledgers["rn_opus_watch"], nav_ow, stale_ow, benches, as_of, book["inception"])
        backfill_benches(ledgers["rn_opus_watch"])

        # ── rn_v4: engine v2.1's nightly shadow verdicts, PAPER ONLY, EXPERIMENTAL (operator decision 2026-10-15, rs2 SPEC_rebuild AK.84) ──
        # v2.1 FAILED gate 2b (AK.82) and is unpromoted; the operator chose to let a paper book trade it, labelled as such. Same gate and equal
        # weighting as rn_depth, from v4_paper_overlay.json, whose `actionable` is true only when the gate's sole reason is the unpromoted freeze.
        # A separate ledger on purpose: the real-money KIS mirror copies rn_depth, and kis/targets.py refuses rn_v4. Held when the file is missing.
        # AK.91 (cross-check 17, option D): rn_v4 = the top decile within family x industry; rn_v4_low = the bottom decile (the spread's other leg);
        # rn_v4_abs = the original rule, an audit ledger.  All three paper only; kis/targets.py refuses all three.
        v4_tk = (load_json(V4_PAPER_OVERLAY_JSON, {}) or {}).get("tickers", {})
        v4_ok = bool(v4_tk) and fct_ok
        v4_why = fct_why if not fct_ok else ("v4_paper_overlay.json missing or empty" if not v4_tk else "")
        for _name, _tg in (("rn_v4", lambda h: v4_sleeve_targets(factor, v4_tk, "top", h)),
                           ("rn_v4_low", lambda h: v4_sleeve_targets(factor, v4_tk, "bottom", h)),
                           ("rn_v4_abs", lambda h: v4_rule_b_targets(factor, v4_tk))):
            _held = set(ledgers[_name]["state"]["holdings"])
            _unknown = {t for t in _held if t not in v4_tk}
            _nav, _stale = run_or_hold(_name, _tg(_held), "rank", unknown=_unknown, source_ok=v4_ok, why=v4_why)
            finalize_ledger(ledgers[_name], _nav, _stale, benches, as_of, book["inception"])
            backfill_benches(ledgers[_name])

        # ── ai_book: every stock the filings read gives BUY, PAPER ONLY (operator 2026-11-27: "Just form it now") ──
        # The AI analyst's own book: no code book under it and no screener gate. A stock enters when its verdict becomes BUY
        # and leaves when it stops being BUY (the usual two-run exit grace); a held name the file no longer lists is carried.
        # Held, never liquidated, when the file is missing or empty. On no real-money list (kis/ledger_policy.py allow-list).
        restart_ai_book(ledgers, as_of)
        read_raw = load_json(GEMINI_C_OVERLAY_JSON, {}) or {}
        read_tk = (read_raw.get("tickers") or {}) if isinstance(read_raw, dict) else {}
        ai_targets = ai_book_targets(read_raw, held=frozenset(ledgers["ai_book"]["state"]["holdings"]),
                                     cik=(load_json(CIK_MAP_JSON, {}) or {}).get("map"))
        unknown_ai = {t for t in ledgers["ai_book"]["state"]["holdings"] if t not in read_tk}
        if as_of < AI_BOOK_START:
            print(f"  · ai_book: not advanced before its restart on {AI_BOOK_START}", file=sys.stderr)
        else:
            nav_ai, stale_ai = run_or_hold("ai_book", ai_targets, "verdict", unknown=unknown_ai,
                                           source_ok=bool(read_tk), why="gemini_c_overlay.json missing or empty")
            rows = ledgers["ai_book"]["nav_series"]
            finalize_ledger(ledgers["ai_book"], nav_ai, stale_ai, benches, as_of, rows[0]["date"] if rows else as_of)      # its own first day, not the other books'
            backfill_benches(ledgers["ai_book"])
        if read_tk and as_of >= AI_BOOK_START:
            waiting = sorted(t for t, r in read_tk.items() if isinstance(r, dict) and r.get("analysis") != "not run"
                             and r.get("verdict") == "BUY" and t not in ai_targets and r.get("under_review"))
            print(f"  · ai_book: {len(ai_targets)} BUY name(s) of {len(read_tk)} read"
                  + (f"; not entered while under review: {waiting}" if waiting else ""), file=sys.stderr)

        # ── ai_book_limits: the same BUY list under the limits set for real money, PAPER ONLY (operator 2026-12-25) ──
        if as_of >= AI_BOOK_START:
            led = ledgers[LIMITS_LEDGER]
            held_l = led["state"]["holdings"]
            wanted = ai_book_targets(read_raw, held=frozenset(held_l), cik=(load_json(CIK_MAP_JSON, {}) or {}).get("map"))
            targets_l, left = limits_targets(wanted, read_tk, {s["symbol"]: s for s in stocks if isinstance(s, dict) and s.get("symbol")}, frozenset(held_l))
            nav_l, stale_l = run_or_hold(LIMITS_LEDGER, targets_l, "rank", unknown={t for t in held_l if t not in read_tk},
                                         source_ok=bool(read_tk), why="gemini_c_overlay.json missing or empty")
            rows = led["nav_series"]
            finalize_ledger(led, nav_l, stale_l, benches, as_of, rows[0]["date"] if rows else as_of)
            backfill_benches(led)
            print(f"  · {LIMITS_LEDGER}: {len(targets_l)} of {len(wanted)} BUY name(s); left out: {left}", file=sys.stderr)

        # ── ai_book_conviction: portfolioized AI book, PAPER ONLY (operator 2026-12-31) ──
        if as_of >= AI_BOOK_START:
            led_c = ledgers[CONVICTION_LEDGER]
            stocks_by_sym = {s["symbol"]: s for s in stocks if isinstance(s, dict) and s.get("symbol")}
            cik_map = (load_json(CIK_MAP_JSON, {}) or {}).get("map")
            if not read_tk:
                reason_c = "gemini_c_overlay.json missing or empty"
                print(f"  ! {CONVICTION_LEDGER}: holding book unchanged — {reason_c}", file=sys.stderr)
                alerts.append({"date": as_of, "severity": "error", "scope": CONVICTION_LEDGER,
                               "kind": "held", "detail": reason_c})
                if reason_c not in guard_tripped:
                    guard_tripped.append(reason_c)
                nav_c, stale_c = hold_ledger(led_c, prices, as_of)
                targets_c, left_c = {}, {}
            else:
                nav_c, stale_c, targets_c, left_c, held_reason_c, unknown_c = run_conviction_ledger(
                    led_c, read_raw, stocks_by_sym, cik_map, prices, as_of)
                if held_reason_c:
                    print(f"  ! {CONVICTION_LEDGER}: holding book unchanged — {held_reason_c}", file=sys.stderr)
                    alerts.append({"date": as_of, "severity": "error", "scope": CONVICTION_LEDGER,
                                   "kind": "held", "detail": held_reason_c})
                    if held_reason_c not in guard_tripped:
                        guard_tripped.append(held_reason_c)
                else:
                    uf_c = led_c.get("underfunded_entrants")
                    if uf_c and uf_c.get("date") == as_of:
                        alerts.append({"date": as_of, "severity": "warn", "scope": CONVICTION_LEDGER,
                                       "kind": "underfunded", "detail": f"deferred: {uf_c['tickers']}"})
                    if unknown_c & set(led_c["state"]["holdings"]):
                        carried_c = sorted(unknown_c & set(led_c["state"]["holdings"]))
                        alerts.append({"date": as_of, "severity": "info", "scope": CONVICTION_LEDGER,
                                       "kind": "unevaluated_held", "detail": f"carried: {carried_c}"})
            rows = led_c["nav_series"]
            finalize_ledger(led_c, nav_c, stale_c, benches, as_of, rows[0]["date"] if rows else as_of)
            backfill_benches(led_c)
            print(f"  · {CONVICTION_LEDGER}: {len(targets_c)} target(s), sum={sum(targets_c.values()):.1f}%; left out: {len(left_c)}", file=sys.stderr)

        # ── plan3 · bold (momentum sleeve): RETIRED 2026-08-27 ──────────────────
        # No longer computed. run_plan3_ledger + the kill-switch machinery stay defined
        # (still exercised by test_plan3_guards.py); main() simply no longer advances the
        # plan3 ledger. Its history is frozen in paper_ledgers.json. build_momo_plan.py may
        # still write portfolio_plan_momo.json; it is now unused. --reset-plan3-halt is a no-op.

        # Watermark only advances on a healthy run, so a collapse cannot ratchet the
        # baseline down one bad day at a time until the gate stops catching anything.
        if fct_ok:
            book.setdefault("health", {})["factor_scored_count"] = factor_raw.get("scored_count")
            book["health"]["factor_checked_at"] = as_of

        # Alerts block: this run's held/underfunded/carried events, plus any recent
        # ones kept for the site banner. Cleared entries older than the window so a
        # one-off stale day stops showing once it recovers.
        # snapshot_ahead alerts dated before 2026-11-07 were false: fetch_data.py stamped Last_Updated in the
        # self-hosted runner's local time (KST), a day ahead of the UTC as_of. The stamp is UTC from then on. Those up to
        # 2026-12-24 were false too: the scan ran on the day after the session its prices are the closes of.
        prior = [a for a in (book.get("alerts") or [])
                 if a.get("date") != as_of
                 and not (a.get("kind") == "snapshot_ahead" and a["date"] <= "2026-12-24")
                 and a.get("scope") != "rn_gemini"          # a stopped book has no alarm
                 and (date.fromisoformat(as_of) - date.fromisoformat(a["date"])).days <= ALERT_RETENTION_DAYS]
        book["alerts"] = prior + alerts

        book["last_updated"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        LEDGERS_JSON.write_text(json.dumps(book, indent=1, sort_keys=True) + "\n", encoding="utf-8")
        save_ledgers_to_supabase(book)  # runtime source for /api/paper-ledgers (no redeploy)

    # ── mine ledgers (per-user in Supabase; single local user in dev) ────
    if all(supabase_env()):
        n_users = process_user_mine_ledgers(prices, benches, as_of)
        mine_note = f"{n_users} user mine-ledger(s) -> Supabase"
    else:
        my_snapshot = load_json(MY_PORTFOLIO_JSON, None)
        if my_snapshot and my_snapshot.get("saved_at"):
            my_snapshot["saved_at_date"] = my_snapshot["saved_at"][:10]
        mine = book["ledgers"].setdefault("mine", empty_ledger())
        if ledger_row_due(mine, as_of, rewrite_same_session=True):
            nav_mine, stale_mine = run_mine_ledger(mine, my_snapshot, prices, as_of)
            finalize_ledger(mine, nav_mine, stale_mine, benches, as_of, book["inception"])
        LEDGERS_JSON.write_text(json.dumps(book, indent=1, sort_keys=True) + "\n", encoding="utf-8")
        mine_note = "local mine ledger (dev, no Supabase env)"

    print(f"Paper ledgers @ {as_of}{' (--mine-only)' if args.mine_only else ''}:")
    if not args.mine_only:
        for name in ("equal", DIAL_LEDGER, "rn_depth", "rn_opus", "rn_opus_watch", "ai_book", LIMITS_LEDGER, CONVICTION_LEDGER, "rn_v4", "rn_v4_low", "rn_v4_abs"):
            if not ledgers.get(name, {}).get("nav_series"):
                continue
            s = ledgers[name]["summary"]
            nav_now = ledgers[name]["nav_series"][-1]["nav"]
            print(f"  {name:10s} nav={nav_now} open={s.get('open_positions')} "
                  f"cum={s.get('cumulative_return_pct')}% trades={len(ledgers[name]['trades'])}")
    print(f"  mine: {mine_note}")
    print(f"Written: {LEDGERS_JSON.name}")
    if guard_tripped:
        # Surfaced to the user via the ledger's `alerts` block (Supabase -> site
        # banner), NOT by failing the process: this script is the last step of
        # run_chain, whose nonzero exit would skip the daily Commit-and-Push and
        # discard the whole day's scoring outputs (price_history, factor_scores,
        # ...). The ledgers are already written and mirrored; alerting belongs in
        # the data, where the user actually looks.
        print("  ! held-book alerts recorded (see paper_ledgers.alerts): "
              + "; ".join(guard_tripped), file=sys.stderr)


if __name__ == "__main__":
    main()
