"""Offline unit tests for ai_book_conviction (SPEC_portfolioized_ai_book_2026-12-31.md).

Pure in-memory/tmp fixtures, zero network. Run: python -m pytest scripts/test_ai_book_conviction.py -q
"""

import copy
import importlib.util
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("tp", str(HERE / "track_paper_portfolios.py"))
tp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tp)

pol_spec = importlib.util.spec_from_file_location("lp", str(HERE / "kis" / "ledger_policy.py"))
ledger_policy = importlib.util.module_from_spec(pol_spec)
pol_spec.loader.exec_module(ledger_policy)


def _row(verdict="BUY", chance=0.82, alpha=20.0, upside=0.60, vb=100.0, ev=10e9,
         seed_base=(98.0, 102.0), rate_dep=False, under_review=False, pending_offer=False,
         model="claude-sonnet-5-6", family="operating", analysis="complete"):
    return {
        "verdict": verdict,
        "analysis": analysis,
        "model": model,
        "family": family,
        "chance_above_price": chance,
        "alpha_pts": alpha,
        "upside": upside,
        "value_base": vb,
        "equity_value": ev,
        "seed_base": list(seed_base) if seed_base is not None else None,
        "verdict_depends_on_rate": rate_dep,
        "under_review": under_review,
        "pending_offer": pending_offer,
    }


def _stock(sym, sector="Industrials", industry="Industrial Products", mcap=5e9, adv=20e6, desc=""):
    return {"symbol": sym, "sector": sector, "industry": industry, "marketCap": mcap,
            "metrics": {"adv_20d_usd": adv}, "description": desc}


def test_paper_only_not_on_kis_real_allowlist():
    assert tp.CONVICTION_LEDGER not in ledger_policy.KIS_REAL_LEDGERS
    assert ledger_policy.ledger_refusals(tp.CONVICTION_LEDGER, "real", {})


def test_zero_values_and_seed_run_gap_safety():
    assert tp._fin_num(0.0) == 0.0
    assert tp._fin_num(False) is None
    assert tp._seed_run_gap({"seed_base": [0.0, 0.0]}) == 0.0
    assert tp._seed_run_gap({"seed_base": {"1000": 90.0, "3000": 110.0}}) == 0.2
    assert tp._seed_run_gap({"seed_base": [100.0]}) is None
    assert tp._seed_run_gap({}) is None


def test_three_tier_sizing_and_true_percentage_group_caps():
    # 25 names across 6 sectors + 2 consumer lenders (1 Core + 1 Standard) + 3 payments (1 Core + 2 Standard)
    sectors = ["Technology", "Healthcare", "Industrials", "Energy", "Consumer Defensive", "Consumer Cyclical"]
    read_tk, stocks = {}, {}
    # 2 consumer lenders (cluster cap = 8.0%)
    read_tk["LEND1"] = _row(chance=0.84, family="financial")
    stocks["LEND1"] = _stock("LEND1", sector="Financial Services", industry="Credit Services")
    read_tk["LEND2"] = _row(chance=0.75, family="financial")
    stocks["LEND2"] = _stock("LEND2", sector="Financial Services", industry="Credit Services")
    # 3 payments (payments cap = 12.0%)
    read_tk["PAY1"] = _row(chance=0.86)
    stocks["PAY1"] = _stock("PAY1", sector="Financial Services", industry="Credit Services", desc="Global payments network")
    read_tk["PAY2"] = _row(chance=0.76)
    stocks["PAY2"] = _stock("PAY2", sector="Technology", industry="Software - Infrastructure", desc="Digital payments platform")
    read_tk["PAY3"] = _row(chance=0.74)
    stocks["PAY3"] = _stock("PAY3", sector="Technology", industry="Information Technology Services", desc="Merchant payments processor")
    # 20 more names: 6 Core, 10 Standard, 4 Caution (2 rate_dep, 1 wide run_gap, 1 chance < 70%)
    for i in range(20):
        t = f"STK{i:02d}"
        sec = sectors[i % len(sectors)]
        if i < 6:
            read_tk[t] = _row(chance=0.83)
        elif i < 16:
            read_tk[t] = _row(chance=0.75)
        elif i < 18:
            read_tk[t] = _row(chance=0.84, rate_dep=True)
        elif i == 18:
            read_tk[t] = _row(chance=0.85, seed_base=(85.0, 115.0))  # 30% gap -> Caution
        else:
            read_tk[t] = _row(chance=0.67)  # < 70% -> Caution
        stocks[t] = _stock(t, sector=sec)

    targets, left, meta = tp.conviction_targets({"tickers": read_tk}, stocks)
    assert len(targets) == 25 and not left
    assert abs(sum(targets.values()) - 100.0) < 1e-4
    # Single-stock bounds
    for t, w in targets.items():
        assert tp.CONV_MIN_W - 1e-5 <= w <= tp.CONV_MAX_W + 1e-5, (t, w)
    # Cluster & payments % caps strictly obeyed
    assert targets["LEND1"] + targets["LEND2"] <= tp.CONV_CLUSTER_CAP_PCT + 1e-4
    assert targets["PAY1"] + targets["PAY2"] + targets["PAY3"] <= tp.CONV_PAYMENTS_CAP_PCT + 1e-4
    # Sector % caps strictly obeyed
    by_sec = {}
    for t, w in targets.items():
        s, _ = tp.limit_sector(stocks[t], read_tk[t])
        by_sec[s] = by_sec.get(s, 0.0) + w
    for s, tot in by_sec.items():
        cap = tp.CONV_PAYMENTS_CAP_PCT if s == "payments" else tp.CONV_SECTOR_CAP_PCT
        assert tot <= cap + 1e-4, (s, tot)
    # Core > Standard > Caution ordering on uncapped names
    assert meta["STK00"]["tier"] == 1 and meta["STK06"]["tier"] == 2 and meta["STK16"]["tier"] == 3
    assert meta["STK18"]["caution"] is True and meta["STK18"]["tier"] == 3
    assert targets["STK00"] > targets["STK06"] > targets["STK16"]


def test_sparse_universe_scales_to_full_investment_or_respects_6pct_cap():
    sectors = ["Technology", "Healthcare", "Industrials", "Energy", "Consumer Defensive", "Consumer Cyclical"]
    # 18 names: scales cleanly to 100% without breaching 6.0% cap
    read_18 = {f"A{i:02d}": _row(chance=0.82 if i < 6 else 0.74) for i in range(18)}
    st_18 = {f"A{i:02d}": _stock(f"A{i:02d}", sector=sectors[i % 6]) for i in range(18)}
    t18, _, _ = tp.conviction_targets({"tickers": read_18}, st_18)
    assert len(t18) == 18 and abs(sum(t18.values()) - 100.0) < 1e-4
    assert all(w <= 6.0 + 1e-5 for w in t18.values())

    # 15 names: max possible is 15 * 6% = 90%, leaving 10% cash safely
    read_15 = {f"B{i:02d}": _row(chance=0.85) for i in range(15)}
    st_15 = {f"B{i:02d}": _stock(f"B{i:02d}", sector=sectors[i % 6]) for i in range(15)}
    t15, _, _ = tp.conviction_targets({"tickers": read_15}, st_15)
    assert len(t15) == 15 and abs(sum(t15.values()) - 90.0) < 1e-4
    assert all(abs(w - 6.0) < 1e-4 for w in t15.values())


def test_patient_watch_hold_band_and_two_run_exit():
    led = tp.empty_ledger()
    stocks = {"AAA": _stock("AAA", sector="Technology"), "BBB": _stock("BBB", sector="Healthcare")}
    prices = {"AAA": 100.0, "BBB": 100.0}
    # Day 1: AAA and BBB enter as BUY; CCC is WATCH and must NOT enter
    read1 = {"tickers": {"AAA": _row(chance=0.82, upside=0.50), "BBB": _row(chance=0.75, upside=0.40),
                         "CCC": _row(verdict="WATCH", chance=0.62, upside=0.25)}}
    stocks["CCC"] = _stock("CCC", sector="Industrials")
    prices["CCC"] = 50.0
    tp.run_conviction_ledger(led, read1, stocks, None, prices, "2026-12-22")
    assert set(led["state"]["holdings"]) == {"AAA", "BBB"}

    # Day 2: AAA drifts to WATCH with +22% upside -> STAYS held (Tier 3); BBB drifts to WATCH with +10% upside -> arms exit
    read2 = {"tickers": {"AAA": _row(verdict="WATCH", chance=0.62, upside=0.22),
                         "BBB": _row(verdict="WATCH", chance=0.58, upside=0.10)}}
    _, _, tg2, _, _, _ = tp.run_conviction_ledger(led, read2, stocks, None, prices, "2026-12-23")
    assert "AAA" in tg2 and "BBB" not in tg2
    assert set(led["state"]["holdings"]) == {"AAA", "BBB"}  # BBB still on Day-1 exit grace
    assert "BBB" in led["exit_pending"]

    # Day 3: BBB misses second run -> exits cleanly; AAA still held
    tp.run_conviction_ledger(led, read2, stocks, None, prices, "2026-12-24")
    assert set(led["state"]["holdings"]) == {"AAA"}
    assert "BBB" not in led["state"]["hw_value"]


def test_swap_hysteresis_and_no_26_stock_overshoot():
    sectors = ["Technology", "Healthcare", "Industrials", "Energy", "Consumer Defensive", "Consumer Cyclical"]
    led = tp.empty_ledger()
    read_tk, stocks, prices = {}, {}, {}
    for i in range(25):
        t = f"H{i:02d}"
        read_tk[t] = _row(chance=0.72 + i * 0.004, alpha=15.0 + i)
        stocks[t] = _stock(t, sector=sectors[i % 6])
        prices[t] = 50.0
    tp.run_conviction_ledger(led, {"tickers": read_tk}, stocks, None, prices, "2026-12-22")
    assert len(led["state"]["holdings"]) == 25

    # Challenger CH1 beats weakest H00 (0.72) by only +3pp (0.75) -> blocked by +5pp hysteresis!
    read_tk["CH1"] = _row(chance=0.75, alpha=30.0)
    stocks["CH1"] = _stock("CH1", sector="Utilities")
    prices["CH1"] = 50.0
    _, _, tg_no, left_no, _, _ = tp.run_conviction_ledger(led, {"tickers": read_tk}, stocks, None, prices, "2026-12-23")
    assert "H00" in tg_no and "CH1" not in tg_no and left_no["CH1"] == "hysteresis"

    # Challenger CH2 beats H00 (0.72) by +6pp (0.78) -> targets swap, Day 1 arms H00 exit without overshooting 25!
    read_tk["CH2"] = _row(chance=0.78, alpha=35.0)
    stocks["CH2"] = _stock("CH2", sector="Utilities")
    prices["CH2"] = 50.0
    _, _, tg_d1, left_d1, _, _ = tp.run_conviction_ledger(led, {"tickers": read_tk}, stocks, None, prices, "2026-12-24")
    assert "CH2" in tg_d1 and left_d1["H00"] == "swapped:CH2"
    assert len(led["state"]["holdings"]) == 25  # NO 26-stock overshoot on Day 1!
    assert "H00" in led["state"]["holdings"] and "CH2" not in led["state"]["holdings"]

    # Day 2: H00 sells -> CH2 enters cleanly on the same session, still 25 holdings!
    tp.run_conviction_ledger(led, {"tickers": read_tk}, stocks, None, prices, "2026-12-25")
    assert len(led["state"]["holdings"]) == 25
    assert "H00" not in led["state"]["holdings"] and "CH2" in led["state"]["holdings"]


def test_split_safe_and_buyback_safe_value_cut_guard():
    led = tp.empty_ledger()
    stocks = {t: _stock(t, sector="Technology") for t in ("SPLT", "BUYB", "CUTB", "CUTW")}
    prices = {t: 50.0 for t in stocks}
    # Day 1: establish high-water marks (vb=100, ev=10B)
    read1 = {"tickers": {t: _row(chance=0.85, vb=100.0, ev=10e9, upside=0.60) for t in stocks}}
    tp.run_conviction_ledger(led, read1, stocks, None, prices, "2026-12-22")

    # Day 2:
    # - SPLT: 2-for-1 split -> vb=50, ev=10B -> NOT a value_cut (remains Tier 1)
    # - BUYB: buyback -> vb=102, ev=7.5B -> NOT a value_cut (remains Tier 1)
    # - CUTB: real cut -> vb=75, ev=7.5B, still BUY -> value_cut -> demoted to Tier 3
    # - CUTW: real cut -> vb=75, ev=7.5B, WATCH +25% upside -> value_cut -> loses WATCH hold band!
    read2 = {"tickers": {
        "SPLT": _row(chance=0.85, vb=50.0, ev=10e9, upside=0.60),
        "BUYB": _row(chance=0.85, vb=102.0, ev=7.5e9, upside=0.60),
        "CUTB": _row(chance=0.85, vb=75.0, ev=7.5e9, upside=0.60),
        "CUTW": _row(verdict="WATCH", chance=0.62, vb=75.0, ev=7.5e9, upside=0.25),
    }}
    cuts = tp._update_high_water(copy.deepcopy(led["state"]), read2["tickers"])
    assert cuts == frozenset({"CUTB", "CUTW"})
    tg, left, meta = tp.conviction_targets(read2, stocks, held=frozenset(stocks), value_cut=cuts)
    assert meta["SPLT"]["tier"] == 1 and meta["BUYB"]["tier"] == 1
    assert meta["CUTB"]["tier"] == 3 and meta["CUTB"]["caution"] is True
    assert "CUTW" not in tg and left["CUTW"] == "watch value cut"


def test_upside_ordered_trimming_not_alphabetical_and_drift_trim():
    sectors = ["Technology", "Healthcare", "Industrials", "Energy", "Consumer Defensive", "Consumer Cyclical"]
    led = tp.empty_ledger()
    # Start with 20 stocks so portfolio is 100% invested (5% each approx)
    tickers = ["AAA"] + [f"M{i:02d}" for i in range(18)] + ["ZZZ"]
    read_tk = {t: _row(chance=0.76, upside=0.80) for t in tickers}
    read_tk["AAA"] = _row(chance=0.76, upside=1.20)  # high upside, alphabetically FIRST
    read_tk["ZZZ"] = _row(chance=0.76, upside=0.25)  # low upside, alphabetically LAST
    stocks = {t: _stock(t, sector=sectors[i % 6]) for i, t in enumerate(tickers)}
    prices = {t: 50.0 for t in tickers}
    tp.run_conviction_ledger(led, {"tickers": read_tk}, stocks, None, prices, "2026-12-22")

    # Day 2: AAA and ZZZ both rally +15% (overweight, still under 1.35x drift band), and NEW1 enters needing cash
    prices["AAA"] = 57.5
    prices["ZZZ"] = 57.5
    read_tk["NEW1"] = _row(chance=0.84, upside=0.90)
    stocks["NEW1"] = _stock("NEW1", sector="Utilities")
    prices["NEW1"] = 50.0
    tp.run_conviction_ledger(led, {"tickers": read_tk}, stocks, None, prices, "2026-12-23")
    trims_d2 = [tr for tr in led["trades"] if tr["date"] == "2026-12-23" and tr["reason"] == "rebalance_conviction"]
    assert trims_d2, "Expected overweight trim to fund NEW1"
    # ZZZ (lowest upside = 0.25) MUST be trimmed before AAA (highest upside = 1.20)!
    assert trims_d2[0]["ticker"] == "ZZZ"

    # Day 3: AAA doubles -> breaches 7.5% hard single-stock cap -> trimmed back to target!
    prices["AAA"] = 115.0
    tp.run_conviction_ledger(led, {"tickers": read_tk}, stocks, None, prices, "2026-12-24")
    nav3, _ = tp.portfolio_value(led, prices)
    aaa_pct = led["state"]["holdings"]["AAA"]["shares"] * prices["AAA"] / nav3 * 100.0
    assert aaa_pct <= tp.CONV_HARD_MAX_W


def test_idempotent_same_day_rerun_and_empty_targets_hold_guard():
    led = tp.empty_ledger()
    stocks = {"AAA": _stock("AAA", sector="Technology"), "BBB": _stock("BBB", sector="Healthcare")}
    prices = {"AAA": 100.0, "BBB": 50.0}
    read1 = {"tickers": {"AAA": _row(chance=0.84, vb=120.0, ev=12e9), "BBB": _row(chance=0.76, vb=70.0, ev=7e9)}}
    tp.run_conviction_ledger(led, read1, stocks, None, prices, "2026-12-22")
    snap_state = copy.deepcopy(led["state"])
    snap_trades = copy.deepcopy(led["trades"])
    tp.run_conviction_ledger(led, read1, stocks, None, prices, "2026-12-22")
    assert led["state"] == snap_state and led["trades"] == snap_trades
    snap_full = copy.deepcopy(led)
    tp.run_conviction_ledger(led, read1, stocks, None, prices, "2026-12-22")
    assert led == snap_full

    # Day 2: corrupted empty stocks -> targets empty -> MUST hold unchanged, NOT liquidate!
    nav2, _, tg2, _, reason2, _ = tp.run_conviction_ledger(led, read1, {}, None, prices, "2026-12-23")
    assert tg2 == {} and reason2
    assert set(led["state"]["holdings"]) == {"AAA", "BBB"}
    assert nav2 > 0


def test_idle_cash_topup_skips_under_review_and_value_cut():
    led = tp.empty_ledger()
    stocks = {t: _stock(t, sector="Technology") for t in ("GOOD", "REVW", "VCUT")}
    prices = {"GOOD": 100.0, "REVW": 100.0, "VCUT": 100.0}
    read1 = {"tickers": {t: _row(chance=0.85, vb=150.0, ev=15e9) for t in stocks}}
    tp.run_conviction_ledger(led, read1, stocks, None, prices, "2026-12-22")
    # 3 names at 6% each = 18% invested, 82% cash (> 3% idle cash). Drop all 3 prices by 50% -> all < 70% of target!
    prices = {"GOOD": 50.0, "REVW": 50.0, "VCUT": 50.0}
    read2 = {"tickers": {
        "GOOD": _row(chance=0.85, vb=150.0, ev=15e9),
        "REVW": _row(chance=0.85, vb=150.0, ev=15e9, under_review=True),
        "VCUT": _row(chance=0.85, vb=100.0, ev=10e9),  # >=20% cut -> value_cut
    }}
    tp.run_conviction_ledger(led, read2, stocks, None, prices, "2026-12-23")
    topups = [tr["ticker"] for tr in led["trades"] if tr["date"] == "2026-12-23" and tr["reason"] == "topup_conviction"]
    assert topups == ["GOOD"]


def test_under_review_blocks_new_entry_but_keeps_held():
    led = tp.empty_ledger()
    stocks = {"HELD": _stock("HELD", sector="Technology"), "NEWU": _stock("NEWU", sector="Healthcare")}
    prices = {"HELD": 100.0, "NEWU": 100.0}
    read1 = {"tickers": {
        "HELD": _row(chance=0.84),
        "NEWU": _row(chance=0.88, under_review=True),
    }}
    tp.run_conviction_ledger(led, read1, stocks, None, prices, "2026-12-22")
    assert set(led["state"]["holdings"]) == {"HELD"}
    # Day 2: HELD gets under_review -> stays held (monitoring never sells)
    read2 = {"tickers": {"HELD": _row(chance=0.84, under_review=True)}}
    tp.run_conviction_ledger(led, read2, stocks, None, prices, "2026-12-23")
    tp.run_conviction_ledger(led, read2, stocks, None, prices, "2026-12-24")
    assert set(led["state"]["holdings"]) == {"HELD"}
