"""run_chain.py — enforced scoring chain with data-integrity invariants.

Order: (optional) fetch_macro_state --apply -> score_reverse -> filter_tier1_hygiene
-> build_daily_price_history -> build_momentum_state -> score_factors_dual_door
-> build_valuation_models -> track_paper_portfolios
-> invariant checks -> chain_manifest.json + reverse nomination forward log.

Why this exists: the daily fetch regenerates stocks.json WITHOUT re-running
score_reverse.py, which left the dashboard and the economics gate on
stale reverse data (72 of 6,602 stocks merged; May 24 scores under June 7
prices). This script makes the ordering explicit and fails loudly when any
artifact is stale, missing, or shrunken.

Usage:
    python scripts/run_chain.py               # macro -> reverse -> sifter -> ledgers
    python scripts/run_chain.py --skip-macro  # offline: reverse -> sifter -> ledgers

Exit code: 0 = all steps ran and all HARD invariants passed.
           1 = a step failed or a HARD invariant failed (soft ones only warn).
"""

import argparse
import json
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "public" / "data"
STOCKS_JSON = DATA / "stocks.json"
REVERSE_SCORES_JSON = DATA / "reverse_scores.json"
MANIFEST_JSON = DATA / "chain_manifest.json"
NOMINATION_LOG_JSONL = DATA / "reverse_nomination_log.jsonl"
SCAN_LOG = DATA / "scan.log"

# Invariant thresholds
MIN_REVERSE_COVERAGE = 0.90   # share of stocks that must carry a reverse object
MIN_NOMINATED = 1             # Stage 9 must nominate at least this many
MAX_UNIVERSE_DRIFT = 0.10     # vs previous manifest
MAX_STOCKS_AGE_DAYS = 8       # newest row Last_Updated older than this = fetch pipeline broken
# Share of the scan's names that failed to fetch (fetch_data.py "Skipped M" of "Processed N") above
# which the run is not published as fresh. Measured over the 178 runs in scan.log (2026-05-04 to
# 2026-11-11): every normal run is at or below 3.1% (since 2026-07-10 at or below 0.6%), the
# bad runs start at 13.9% (and reach 83.9%: 5,501 of 6,554 on 2026-11-06). 8% sits in the gap.
MAX_SKIPPED_SHARE = 0.08


def load_json(path):
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def round3(v):
    """3dp rounding for a nomination-context value; a missing/non-numeric input is an
    absence (None), never a guessed default — 0.0 is a value and passes through."""
    return round(v, 3) if isinstance(v, (int, float)) else None


def run_step(name, args, steps, env_note=""):
    print(f"\n=== STEP: {name} {env_note}".ljust(60, "="))
    t0 = time.monotonic()
    proc = subprocess.run([sys.executable, *args], cwd=ROOT)
    duration = round(time.monotonic() - t0, 1)
    steps.append({"name": name, "returncode": proc.returncode, "duration_s": duration})
    print(f"=== STEP DONE: {name} rc={proc.returncode} ({duration}s)")
    return proc.returncode == 0


def read_scan_log(path):
    """The last "Scan Complete. Processed N. Passed P. Skipped M." line of fetch_data.py's log,
    and the state of the bulk source (defeatbeta) from its load lines: the date it last loaded,
    the date of the first failure after that, and whether its latest event is a failure.
    None when the log is missing; the counts are None when it holds no summary (an absence,
    not a zero)."""
    try:
        f = open(path, "rb")
    except OSError:
        return None
    scan = {"processed": None, "skipped": None, "at": None,
            "bulk_down": False, "bulk_last_ok": None, "bulk_first_fail": None}
    pat = re.compile(rb"^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\S* .*Scan Complete\. Processed (\d+)\. "
                     rb"Passed (\d+)\. Skipped (\d+)\.")
    with f:
        for line in f:
            if b"defeatbeta loaded" in line:
                scan.update(bulk_down=False, bulk_first_fail=None,
                            bulk_last_ok=line[:10].decode(errors="replace"))
            elif b"defeatbeta load failed" in line or b"defeatbeta unavailable" in line:
                if not scan["bulk_down"]:
                    scan["bulk_first_fail"] = line[:10].decode(errors="replace")
                scan["bulk_down"] = True
            elif b"Scan Complete" in line:
                m = pat.match(line)
                if m:
                    scan.update(at=m.group(1).decode(), processed=int(m.group(2)),
                                skipped=int(m.group(4)))
    return scan


def newest_last_updated_age_days(stocks, now):
    """Age in days of the newest row `Last_Updated` (UTC "YYYY-MM-DD HH:MM", stamped by
    fetch_data.py). None when no row carries one."""
    newest = None
    for s in stocks:
        raw = s.get("Last_Updated") if isinstance(s, dict) else None
        try:
            t = datetime.strptime(raw[:16], "%Y-%m-%d %H:%M").replace(tzinfo=timezone.utc)
        except (TypeError, ValueError):
            continue
        if newest is None or t > newest:
            newest = t
    return None if newest is None else (now - newest).total_seconds() / 86400


def add_fetch_invariants(invariants, stocks, scan, now):
    """Freshness from the rows themselves, and how much of the last scan was refreshed. Returns
    the counts for the manifest."""
    age = newest_last_updated_age_days(stocks, now)
    add_invariant(invariants, "stocks_json_fresh", "soft",
                  age is not None and age <= MAX_STOCKS_AGE_DAYS,
                  "no row carries Last_Updated" if age is None else
                  f"newest row Last_Updated is {age:.1f} days old (max {MAX_STOCKS_AGE_DAYS})")
    if scan and scan.get("bulk_down"):
        add_invariant(invariants, "bulk_source_available", "soft", False,
                      f"bulk source (defeatbeta) unavailable: last loaded {scan.get('bulk_last_ok') or 'never in this log'}, "
                      f"failing since {scan.get('bulk_first_fail')}; every scan is the slow Yahoo path and the "
                      f"20-day dollar volume and daily detail rebuild it fills are not refreshed")
    processed = scan.get("processed") if scan else None
    skipped = scan.get("skipped") if scan else None
    counts = {"processed": processed, "skipped": skipped,
              "refreshed": None if processed is None else processed - skipped,
              "skipped_share": None, "scan_logged_at": scan.get("at") if scan else None,
              "newest_last_updated_age_days": None if age is None else round(age, 2)}
    if not processed:
        add_invariant(invariants, "fetch_skipped_share", "soft", False,
                      "no 'Scan Complete' line in scan.log: how much of the last scan was refreshed is unknown")
    else:
        share = skipped / processed
        counts["skipped_share"] = round(share, 4)
        add_invariant(invariants, "fetch_skipped_share", "hard", share <= MAX_SKIPPED_SHARE,
                      f"last scan ({counts['scan_logged_at']}) refreshed {processed - skipped}, skipped {skipped} "
                      f"of {processed} ({share:.1%}, max {MAX_SKIPPED_SHARE:.0%})")
    return counts


def add_invariant(invariants, name, level, ok, detail):
    invariants.append({"name": name, "level": level, "ok": bool(ok), "detail": detail})
    tag = "PASS" if ok else ("FAIL" if level == "hard" else "WARN")
    print(f"  [{tag}] ({level}) {name}: {detail}")


def build_factor_signal_rows(factor):
    """factor_signal_log.jsonl signal rows: one per research_now/watchlist ticker, carrying
    nomination context (fct_nominated_doors, fct_z, cluster, sector) from the same dual-door
    profile the other fct_* fields come from (P2.3). A name with no profile, or a missing
    value within it, gets None for that field — never a guessed default."""
    return [
        {"symbol": sym, "fct_composite": e.get("fct_composite"),
         "fct_rank": e.get("fct_rank"), "fct_band": e.get("fct_band"),
         "fct_nominated_doors": e.get("fct_nominated_doors"),
         "fct_z": {k: round3(v) for k, v in e["fct_z"].items()} if isinstance(e.get("fct_z"), dict) else None,
         "cluster": e.get("cluster"), "sector": e.get("sector")}
        for sym, e in (factor.get("tickers") or {}).items()
        if e.get("fct_band") in ("research_now", "watchlist")
    ]


def main():
    parser = argparse.ArgumentParser(description="Run the scoring chain with invariants.")
    parser.add_argument("--skip-macro", action="store_true",
                        help="Skip the FRED macro fetch (offline / no API key).")
    args = parser.parse_args()

    run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    chain_start = time.time()
    steps = []
    invariants = []

    previous_manifest = {}
    if MANIFEST_JSON.exists():
        try:
            previous_manifest = load_json(MANIFEST_JSON)
        except Exception:
            previous_manifest = {}

    # ── Preflight ────────────────────────────────────────────────────────
    print(f"run_chain {run_id}")
    if not STOCKS_JSON.exists():
        print("FATAL: stocks.json missing — run fetch_data.py first.")
        sys.exit(1)

    # Freshness and the scan's refreshed/skipped counts come from the data, not file mtime.
    fetch_counts = add_fetch_invariants(invariants, load_json(STOCKS_JSON), read_scan_log(SCAN_LOG),
                                        datetime.now(timezone.utc))

    # ── Steps ────────────────────────────────────────────────────────────
    ok = True
    if not args.skip_macro:
        # Macro overlay is non-load-bearing; tolerate failure with a warning.
        macro_ok = run_step("fetch_macro_state", ["scripts/fetch_macro_state.py", "--apply"], steps)
        add_invariant(invariants, "macro_fetch", "soft", macro_ok,
                      "FRED macro state fetched" if macro_ok else "macro fetch failed (flags will be stale)")

    if not run_step("score_reverse", ["scripts/score_reverse.py"], steps):
        print("FATAL: score_reverse failed — aborting before the sifter.")
        ok = False
    # Tier 1 hygiene, then the dual-door sifter. These replaced the equal-weight Factor Lab
    # (score_factors.py, retired 2026-09-22): the declared 1/N weights were never the effective
    # ones, and the unconstrained global pool let one sector take 29% of the slots. Tier 1 must
    # run first — the sifter reads tier1_hygiene_survivors.json as a hard pre-condition.
    if ok and not run_step("filter_tier1_hygiene", ["scripts/filter_tier1_hygiene.py"], steps):
        print("FATAL: filter_tier1_hygiene failed — the sifter has no survivor set to gate on.")
        ok = False
    if ok:
        if not run_step("build_daily_price_history", ["scripts/build_daily_price_history.py"], steps):
            print("WARN: build_daily_price_history failed (non-fatal; cache or fallback will be used).")
        # Each stock's measured driver sensitivities (WO_MW1): annotation only, never fatal; an old or missing exposures file writes an empty list.
        if not run_step("build_stock_driver_flags", ["scripts/build_stock_driver_flags.py"], steps):
            print("WARN: build_stock_driver_flags failed (non-fatal; the stock pages show no driver flags).")
        if not run_step("build_momentum_state", ["scripts/build_momentum_state.py"], steps):
            print("WARN: build_momentum_state failed (non-fatal; sifter will use inline fallback).")
    if ok and not run_step("score_factors_dual_door", ["scripts/score_factors_dual_door.py"], steps):
        print("FATAL: score_factors_dual_door failed.")
        ok = False
    # Display-only analyst targets for the list (WO_ST1): never fatal; needs the network, so off in the offline mode.
    if ok and not args.skip_macro and not run_step("fetch_analyst_targets", ["scripts/fetch_analyst_targets.py"], steps):
        print("WARNING: fetch_analyst_targets failed; the analyst-target yardstick was not refreshed.")
    if ok and not run_step("build_valuation_models", ["scripts/build_valuation_models.py"], steps):
        print("FATAL: build_valuation_models failed.")
        ok = False
    # (The parallel LLM-overlay plan variant was RETIRED in the depth migration, 2026-08-26;
    # rn_depth replaced the LLM A/B lane. build_portfolio_plan.py itself was retired 2026-10-04.)
    # P3.11: build_momo_plan removed from the chain — it is diagnostic-only (see its own
    # docstring); its regime throttle is an input to Phase 5, not a step this chain runs.
    # MRI-15 display index (operator D5, 2026-10-22): never fatal; a missing MRI register leaves the old index.
    if ok and not run_step("build_macro_events", ["scripts/build_macro_events.py"], steps):
        print("WARNING: build_macro_events failed; the stock-page news index was not refreshed.")
    if ok and not run_step("track_paper_portfolios", ["scripts/track_paper_portfolios.py"]
                           + (["--skip-benchmark"] if args.skip_macro else []), steps):
        print("FATAL: track_paper_portfolios failed.")
        ok = False

    # ── Post-run invariants (artifact-based, not stdout-parsed) ─────────
    print("\n=== INVARIANTS ".ljust(60, "="))
    n_stocks = None
    price_asof = None
    if ok:
        stocks = load_json(STOCKS_JSON)
        n_stocks = len(stocks)
        # the session the prices are the close of (stamped by refresh_prices.py); None = not a completed session's close
        price_asof = ((stocks[0].get("_meta") or {}).get("price_asof")
                      if stocks and isinstance(stocks[0], dict) else None)

        prev_n = previous_manifest.get("counts", {}).get("stocks")
        if prev_n:
            drift = abs(n_stocks - prev_n) / prev_n
            add_invariant(invariants, "universe_drift", "soft", drift <= MAX_UNIVERSE_DRIFT,
                          f"universe {prev_n} -> {n_stocks} ({drift:.1%} drift, max {MAX_UNIVERSE_DRIFT:.0%})")

        with_reverse = sum(1 for s in stocks if s.get("reverse"))
        coverage = with_reverse / n_stocks if n_stocks else 0
        add_invariant(invariants, "reverse_coverage", "hard", coverage >= MIN_REVERSE_COVERAGE,
                      f"{with_reverse}/{n_stocks} stocks carry reverse object ({coverage:.1%}, min {MIN_REVERSE_COVERAGE:.0%})")

        add_invariant(invariants, "reverse_scores_regenerated", "hard",
                      REVERSE_SCORES_JSON.stat().st_mtime >= chain_start,
                      "reverse_scores.json written by this run")

        reverse_scores = load_json(REVERSE_SCORES_JSON)
        nominated = [
            {"symbol": sym,
             "rev_composite": rv.get("rev_composite"),
             "rev_rank": rv.get("rev_rank"),
             "rev_archetype": rv.get("rev_archetype"),
             "rev_band": rv.get("rev_band")}
            for sym, rv in reverse_scores.items()
            if isinstance(rv, dict) and rv.get("rev_nominated")
        ]
        add_invariant(invariants, "nomination_nonempty", "hard", len(nominated) >= MIN_NOMINATED,
                      f"{len(nominated)} stocks nominated (min {MIN_NOMINATED})")

        factor_path = DATA / "factor_scores.json"
        factor = load_json(factor_path) if factor_path.exists() else {}
        fct_scored = factor.get("scored_count", 0)
        add_invariant(invariants, "factor_scored", "hard", fct_scored >= 500,
                      f"{fct_scored} stocks carry a Factor Lab score (min 500)")

        # P3.11 (SCR-00): the chain must be running the dual-door sifter, not a stale/retired
        # engine — this is hard because everything downstream assumes this contract.
        factor_engine = factor.get("engine")
        add_invariant(invariants, "factor_engine", "hard",
                      factor_engine == "dual_door_dynamic_macro_v2_cluster_guarded",
                      f"engine={factor_engine}")

        # P3.11 soft: the reverse-DCF discount rate should come from the MRI cost-of-capital
        # anchor (P3.9), not the hardcoded constant.
        discount_rate_source = factor.get("discount_rate_source")
        add_invariant(invariants, "discount_rate_source", "soft",
                      discount_rate_source == "anchor",
                      f"discount_rate_source={discount_rate_source}")
        # Door 4's candidate file is written weekly on the PC; a missing or old one only stops new seats.
        door4_status = factor.get("door4_file_status")
        add_invariant(invariants, "door4_file", "soft", door4_status == "ok",
                      f"door4_file_status={door4_status} (asof={factor.get('door4_file_asof')})")
        research_now = factor.get("band_counts", {}).get("research_now", 0)
        add_invariant(invariants, "factor_research_now", "soft", research_now >= 10,
                      f"{research_now} research_now candidates")

        mom_coverage = factor.get("momentum_coverage")
        if mom_coverage is None:
            mom_coverage = sum(
                1 for d in factor.get("tickers", {}).values()
                if d.get("fct_band") != "vetoed" and (d.get("fct_momentum_state") or {}).get("mom_12_1") is not None
            )
        mom_coverage_pct = f"{(mom_coverage / fct_scored):.1%}" if fct_scored else "0%"
        add_invariant(invariants, "momentum_coverage", "soft",
                      mom_coverage >= 0.95 * fct_scored if fct_scored else False,
                      f"{mom_coverage}/{fct_scored} scored names carry momentum "
                      f"({mom_coverage_pct}, min 95.0%)")

        # MRI-11: the sector-quota loader (score_factors_dual_door.load_sector_ranking) fails
        # closed to a neutral quota when it cannot find a usable MRI ranking at all. That state
        # is reported, not silently accepted — but it does not fail the chain the way
        # "neutral_no_validated_edge" (a found, fresh ranking whose validation gate is closed)
        # does not: the latter is the approved, correct state per the review's validation gate.
        sector_quota_source = factor.get("sector_quota_source")
        add_invariant(invariants, "sector_quota_source", "soft",
                      sector_quota_source != "neutral_fallback",
                      f"sector_quota_source={sector_quota_source} "
                      f"(reason={(factor.get('sector_ranking_meta') or {}).get('reason')})")

        valuation_path = DATA / "valuation_models.json"
        valuation = load_json(valuation_path) if valuation_path.exists() else {}
        add_invariant(invariants, "valuation_models", "soft",
                      valuation.get("modeled_count", 0) >= 50,
                      f"{valuation.get('modeled_count', 0)} reverse-DCF models built")

        ledgers_path = DATA / "paper_ledgers.json"
        ledgers = load_json(ledgers_path) if ledgers_path.exists() else {}
        # Freshness sentinel repointed plan -> equal 2026-08-27 (the plan book was retired).
        # `equal` is the live book that proves the tracker advanced. Rows are keyed by the SESSION
        # the prices close (not the run date), and the tracker writes none on a session it already
        # holds or when the benchmark's close for it is not out yet: the row must reach the stamped
        # session (price_asof); a missing stamp means the tracker deliberately wrote nothing.
        equal_series = ((ledgers.get("ledgers") or {}).get("equal") or {}).get("nav_series") or []
        latest_row = equal_series[-1].get("date") if equal_series else None
        ledger_current = bool(price_asof) and bool(latest_row) and latest_row >= price_asof
        add_invariant(invariants, "paper_ledger_updated", "soft", ledger_current,
                      f"paper ledger latest row {latest_row or 'none'} (expect >= price session {price_asof or 'none stamped'})")
        mine_series = ((ledgers.get("ledgers") or {}).get("mine") or {}).get("nav_series") or []
        mine_live = bool(mine_series) and mine_series[-1].get("nav") is not None
        add_invariant(invariants, "mine_ledger_active", "soft", mine_live,
                      "mine ledger tracking" if mine_live else "mine ledger idle (no My Portfolio snapshot saved yet)")

        # ── Factor Lab forward log (dated, append-only — outcome tracking) ──
        factor_log = DATA / "factor_signal_log.jsonl"
        log_rows = build_factor_signal_rows(factor)
        transitions = factor.get("band_transitions") or {}
        with factor_log.open("a", encoding="utf-8") as f:
            f.write(json.dumps({
                "run_id": run_id,
                "snapshot_date": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
                "engine": factor.get("engine", "factor_lab_v1"),
                "entered_rn": transitions.get("entered_rn", factor.get("entered_rn", [])),
                "left_rn": transitions.get("left_rn", factor.get("left_rn", [])),
                "entered_book": transitions.get("entered_book", factor.get("entered_book", [])),
                "left_book": transitions.get("left_book", factor.get("left_book", [])),
                "retained_by_hysteresis": transitions.get("retained_by_hysteresis", factor.get("hysteresis_retained", [])),
                "signals": sorted(log_rows, key=lambda x: (x.get("fct_rank") or 10**9)),
            }, sort_keys=True) + "\n")
        print(f"  Appended {len(log_rows)} factor signals to {factor_log.name}")

        # ── Reverse nomination forward log (dated, append-only) ─────────
        snapshot = {
            "run_id": run_id,
            "snapshot_date": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            "nominated": sorted(nominated, key=lambda x: (x.get("rev_rank") or 10**9)),
        }
        with NOMINATION_LOG_JSONL.open("a", encoding="utf-8") as f:
            f.write(json.dumps(snapshot, sort_keys=True) + "\n")
        print(f"  Appended {len(nominated)} nominations to {NOMINATION_LOG_JSONL.name}")

    hard_failed = [i for i in invariants if i["level"] == "hard" and not i["ok"]]
    soft_failed = [i for i in invariants if i["level"] == "soft" and not i["ok"]]
    chain_ok = ok and not hard_failed

    manifest = {
        "run_id": run_id,
        "finished_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "ok": chain_ok,
        "steps": steps,
        "invariants": invariants,
        "counts": {
            "stocks": n_stocks,
        },
        "fetch_run": fetch_counts,
        "price_asof": price_asof,
    }
    with MANIFEST_JSON.open("w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, sort_keys=True)
        f.write("\n")

    print(f"\n=== CHAIN {'OK' if chain_ok else 'FAILED'} "
          f"(hard fails: {len(hard_failed)}, warnings: {len(soft_failed)}) — manifest written")
    sys.exit(0 if chain_ok else 1)


if __name__ == "__main__":
    main()
