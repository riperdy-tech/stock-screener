"""ai_book: the AI analyst's own paper book (operator 2026-11-27).

Pins:
  * its targets are every stock the filings read (gemini_c_overlay.json) ran on and gives BUY, equally weighted, with no
    screener gate: a stock that is not in factor_scores counts as one that is; WATCH, AVOID, NO_CALL and a read that did not
    run are not bought;
  * it holds, never liquidates, when the file is missing or empty; a held name the file no longer lists is carried;
  * a name that stops being BUY is sold after the usual two-run exit grace;
  * code_book and qwen_book are no longer advanced or seeded; a book that already holds them keeps their history untouched;
  * a BUY stock that is under review is not entered until the mark goes; a held stock under review stays (monitoring never sells).

main() runs over tmp files only (made-up tickers); no network. Run: python -m pytest scripts/test_ai_book_ledger.py -q
"""

import copy
import importlib.util
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("tp", str(HERE / "track_paper_portfolios.py"))
tp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tp)

NAMES = ("TESTA", "TESTB", "TESTC", "TESTD", "TESTE")
ON_LIST = ("TESTA", "TESTB", "TESTC", "TESTD")            # TESTE is read on request: priced, but not in factor_scores


def read(**verdicts):
    rows = {"TESTA": "BUY", "TESTB": "WATCH", "TESTC": "NO_CALL", "TESTD": "AVOID", "TESTE": "BUY"}
    rows.update(verdicts)
    return {"tickers": {t: {"verdict": v, "analysis": "complete"} for t, v in rows.items() if v is not None}}


def test_targets_are_the_buy_names_with_no_screener_gate():
    w = tp.ai_book_targets(read())
    assert set(w) == {"TESTA", "TESTE"} and w["TESTA"] == 100.0 / tp.MIN_EQUAL_NAMES
    r = read()
    r["tickers"]["TESTA"]["analysis"] = "not run"            # a verdict left by a read that did not run is not followed
    assert set(tp.ai_book_targets(r)) == {"TESTE"}
    assert tp.ai_book_targets({}) == {} and tp.ai_book_targets(None) == {} and tp.ai_book_targets({"tickers": {}}) == {}


def _run(tmp_path, monkeypatch, session, overlay, seed=None, start="2026-11-27", stocks=None):
    monkeypatch.setattr(tp, "AI_BOOK_START", start)
    d = tmp_path / "data"
    d.mkdir(parents=True, exist_ok=True)
    sp = d / "stocks.json"
    sp.write_text(json.dumps(stocks or [{"symbol": t, "price": 10.0, "Last_Updated": f"{session} 18:00"} for t in NAMES]), encoding="utf-8")
    factor = {"generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "scored_count": len(ON_LIST),
              "tickers": {t: {"fct_rank": i + 1, "fct_band": "research_now", "fct_veto": None, "fct_llm_veto": None} for i, t in enumerate(ON_LIST)}}
    (d / "factor_scores.json").write_text(json.dumps(factor), encoding="utf-8")
    monkeypatch.setattr(tp, "FACTOR_SCORES_JSON", d / "factor_scores.json")
    for name in ("DEPTH_OVERLAY_JSON", "OPUS_OVERLAY_JSON", "V4_PAPER_OVERLAY_JSON", "DIVIDENDS_JSON", "MY_PORTFOLIO_JSON", "RISK_STATE_JSON", "CIK_MAP_JSON"):
        monkeypatch.setattr(tp, name, d / f"absent_{name}.json")
    op = d / "gemini_c_overlay.json"
    if overlay is None:
        op.unlink(missing_ok=True)
    else:
        op.write_text(json.dumps(overlay), encoding="utf-8")
    monkeypatch.setattr(tp, "GEMINI_C_OVERLAY_JSON", op)
    lp = d / "paper_ledgers.json"
    if seed is not None and not lp.exists():
        lp.write_text(json.dumps(seed), encoding="utf-8")
    monkeypatch.setattr(tp, "LEDGERS_JSON", lp)
    for k in ("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_KEY"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setattr(sys, "argv", ["track_paper_portfolios.py", "--stocks-json", str(sp), "--as-of", session, "--skip-benchmark"])
    tp.main()
    return json.loads(lp.read_text(encoding="utf-8"))


def _ai(book):
    return book["ledgers"]["ai_book"]


def test_main_buys_the_buy_names_also_one_not_on_the_screener_list(tmp_path, monkeypatch):
    book = _run(tmp_path, monkeypatch, "2026-11-27", read())
    assert set(_ai(book)["state"]["holdings"]) == {"TESTA", "TESTE"}
    assert [r["date"] for r in _ai(book)["nav_series"]] == ["2026-11-27"]


def test_main_holds_when_the_file_is_missing_or_empty_and_carries_a_name_the_file_dropped(tmp_path, monkeypatch):
    book = _run(tmp_path, monkeypatch, "2026-11-27", read())
    held = copy.deepcopy(_ai(book)["state"]["holdings"])
    for session, overlay in (("2026-11-30", None), ("2026-12-01", {"tickers": {}})):
        book = _run(tmp_path, monkeypatch, session, overlay)
        assert _ai(book)["state"]["holdings"] == held, session
        assert any(a.get("scope") == "ai_book" and a.get("kind") == "held" for a in book["alerts"] if a["date"] == session), session
    for session in ("2026-12-02", "2026-12-03", "2026-12-04"):
        book = _run(tmp_path, monkeypatch, session, read(TESTE=None))             # the file no longer lists TESTE: no verdict is not a verdict
    assert set(_ai(book)["state"]["holdings"]) == {"TESTA", "TESTE"}


def test_a_name_that_stops_being_buy_leaves_after_the_exit_grace_and_a_new_buy_enters(tmp_path, monkeypatch):
    _run(tmp_path, monkeypatch, "2026-11-27", read())
    book = _run(tmp_path, monkeypatch, "2026-11-30", read(TESTA="AVOID", TESTB="BUY"))
    assert set(_ai(book)["state"]["holdings"]) == {"TESTA", "TESTB", "TESTE"}      # the entry is at once, the exit waits one more run
    book = _run(tmp_path, monkeypatch, "2026-12-01", read(TESTA="AVOID", TESTB="BUY"))
    assert set(_ai(book)["state"]["holdings"]) == {"TESTB", "TESTE"}


def test_the_restart_keeps_the_old_record_and_starts_a_new_book_from_cash(tmp_path, monkeypatch):
    _run(tmp_path, monkeypatch, "2026-11-27", read())
    before = _run(tmp_path, monkeypatch, "2026-11-30", read(TESTA="AVOID"))                     # TESTA is in its exit grace
    start = "2026-12-22"
    wait = _run(tmp_path, monkeypatch, "2026-12-21", read(TESTB="BUY"), start=start)             # before the start: neither traded nor marked
    assert _ai(wait) == _ai(before) and tp.AI_BOOK_OLD not in wait["ledgers"]
    assert wait["ledgers"]["equal"]["nav_series"][-1]["date"] == "2026-12-21"
    new = _run(tmp_path, monkeypatch, start, read(TESTA="AVOID", TESTB="BUY"), start=start)
    assert new["ledgers"][tp.AI_BOOK_OLD] == _ai(before)                                        # the whole old record
    assert set(_ai(new)["state"]["holdings"]) == {"TESTB", "TESTE"}                            # today's BUY names at once, no leftover, no exit wait
    assert [r["date"] for r in _ai(new)["nav_series"]] == [start] and _ai(new)["summary"]["inception"] == start and _ai(new)["closed"] == []
    nxt = _run(tmp_path, monkeypatch, "2026-12-23", read(TESTB="BUY"), start=start)              # once only
    assert nxt["ledgers"][tp.AI_BOOK_OLD] == _ai(before) and [r["date"] for r in _ai(nxt)["nav_series"]] == [start, "2026-12-23"]


def test_the_stopped_books_are_no_longer_seeded_or_advanced_and_raise_no_alarm(tmp_path, monkeypatch):
    fresh = _run(tmp_path / "a", monkeypatch, "2026-11-27", read())
    stopped = ("code_book", "qwen_book", "rn_gemini")
    assert not set(stopped) & set(fresh["ledgers"]) and not hasattr(tp, "M3O_BOOKS_JSON")
    assert not [a for a in fresh["alerts"] if a["scope"] == "rn_gemini"]
    old = copy.deepcopy(fresh)
    frozen = {"nav_series": [{"date": "2026-11-24", "nav": 101.0}], "state": {"holdings": {"TESTD": {"shares": 1.0}}}, "trades": []}
    old["ledgers"].update({k: copy.deepcopy(frozen) for k in stopped})
    kept = {"date": "2026-11-27", "scope": "rn_opus", "kind": "held", "severity": "error", "detail": "x"}
    old["alerts"] = [kept, dict(kept, scope="rn_gemini")]
    book = _run(tmp_path / "b", monkeypatch, "2026-11-30", read(), seed=old)
    assert all(book["ledgers"][k] == frozen for k in stopped)                                     # history kept, untouched
    assert kept in book["alerts"] and not [a for a in book["alerts"] if a["scope"] == "rn_gemini"]      # a live book's alarm stays
    assert _ai(book)["nav_series"][-1]["date"] == "2026-11-30"


REVIEW = {"since": "2026-11-27", "headline": "h", "why": "w", "id": "x"}


def _under_review(overlay, *tickers):
    for t in tickers:
        overlay["tickers"][t]["under_review"] = dict(REVIEW)
    return overlay


def test_a_buy_stock_under_review_is_not_a_target_unless_it_is_held():
    r = _under_review(read(), "TESTA")
    assert set(tp.ai_book_targets(r)) == {"TESTE"}
    assert set(tp.ai_book_targets(r, held=frozenset({"TESTA"}))) == {"TESTA", "TESTE"}
    r["tickers"]["TESTA"]["under_review"] = None                                  # the mark is gone: a target again
    assert set(tp.ai_book_targets(r)) == {"TESTA", "TESTE"}


def test_main_does_not_enter_a_stock_under_review_keeps_a_held_one_and_enters_when_the_mark_goes(tmp_path, monkeypatch):
    book = _run(tmp_path, monkeypatch, "2026-11-27", _under_review(read(TESTB="BUY"), "TESTB"))
    assert set(_ai(book)["state"]["holdings"]) == {"TESTA", "TESTE"}              # TESTB is BUY but under review: not bought
    for session in ("2026-11-30", "2026-12-01", "2026-12-02"):                    # a HELD stock goes under review: it stays, run after run
        book = _run(tmp_path, monkeypatch, session, _under_review(read(TESTB="BUY"), "TESTA", "TESTB"))
        assert set(_ai(book)["state"]["holdings"]) == {"TESTA", "TESTE"}, session
    assert not [t for t in _ai(book)["trades"] if t["side"] == "sell"]
    book = _run(tmp_path, monkeypatch, "2026-12-03", _under_review(read(TESTB="BUY"), "TESTA"))      # TESTB was read again: the mark is gone
    assert set(_ai(book)["state"]["holdings"]) == {"TESTA", "TESTB", "TESTE"}
    assert [t["date"] for t in _ai(book)["trades"] if t["ticker"] == "TESTB"] == ["2026-12-03"]


def test_one_share_class_for_each_company():
    r = read(TESTB="BUY")
    for t, alpha in (("TESTA", 17.0), ("TESTB", 20.0), ("TESTE", 5.0)):
        r["tickers"][t]["alpha_pts"] = alpha
    cik = {"TESTA": "1", "TESTB": "1", "TESTE": "2"}
    pick = lambda *held, m=cik: set(tp.ai_book_targets(r, held=frozenset(held), cik=m))    # noqa: E731
    assert pick() == pick("TESTA", "TESTB") == {"TESTB", "TESTE"}                          # the higher expected return, new or both held
    assert pick("TESTA") == {"TESTA", "TESTE"}                                             # a class held alone stays
    assert pick(m={}) == pick(m=None) == {"TESTA", "TESTB", "TESTE"}                       # no map: every ticker is its own company
    r["tickers"]["TESTB"]["verdict"] = "WATCH"
    assert pick("TESTB") == {"TESTA", "TESTE"}


# ---- the AI book under the limits set for real money (operator 2026-12-25), paper only ----------------------------------------------------

def _limits(rows, held=frozenset()):
    """rows: {ticker: (chance, sector, industry, family, market value, daily value)}"""
    read_tk = {t: {"verdict": "BUY", "chance_above_price": r[0], "alpha_pts": 10.0, "family": r[3]} for t, r in rows.items()}
    stocks = {t: {"sector": r[1], "industry": r[2], "marketCap": r[4], "metrics": {"adv_20d_usd": r[5]}} for t, r in rows.items()}
    return tp.limits_targets({t: 1.0 for t in rows}, read_tk, stocks, held)


def test_the_limits_take_the_best_ranked_names_while_their_sector_and_cluster_have_room():
    big = (1e9, 5e6)
    rows = {f"P{i}": (0.90 - i / 100, "Financial Services", "Insurance - Reinsurance" if i % 2 else "Insurance - Property & Casualty", "financial", *big) for i in range(3)}
    rows |= {f"L{i}": (0.86 - i / 100, "Financial Services", "Credit Services", "financial", *big) for i in range(3)}
    rows |= {f"N{i}": (0.80 - i / 100, "Financial Services", "Credit Services", "operating", *big) for i in range(4)}
    rows |= {f"T{i}": (0.70 - i / 1000, f"Sector {i // 6}", "x", "operating", *big) for i in range(30)}
    got, left = _limits(rows)
    assert len(got) == 25 and set(got.values()) == {4.0}
    assert {"P0", "P1", "L0", "L1", "N0", "N1"} <= set(got) and left["P2"] == "property insurers" and left["L2"] == "consumer lenders" and left["N2"] == "Financial Services"
    assert "T18" in got and left["T19"] == "rank"


def test_the_limits_leave_out_small_and_thinly_traded_names_and_keep_the_rest_in_cash():
    ok = ("Technology", "x", "operating")
    got, left = _limits({"A": (0.7, *ok, 300e6, 2e6), "B": (0.9, *ok, 299e6, 9e6), "C": (0.9, *ok, 9e9, 1.9e6), "D": (0.9, *ok, None, 9e6), "E": (0.9, *ok, 9e9, None)})
    assert got == {"A": 4.0} and left == {"B": "market value", "C": "trading value", "D": "market value", "E": "trading value"}


def test_a_held_name_stays_on_the_lower_trading_value_and_a_new_one_needs_the_full_one():
    ok = ("Technology", "x", "operating", 1e9)
    rows = {"A": (0.9, *ok, 1.6e6), "B": (0.8, *ok, 1.6e6), "C": (0.7, *ok, 1.4e6)}
    got, left = _limits(rows, held=frozenset({"A", "C"}))
    assert set(got) == {"A"} and left == {"B": "trading value", "C": "trading value"}


def test_a_held_name_stays_on_the_lower_market_value_and_a_new_one_needs_the_full_one():
    ok = ("Technology", "x", "operating")
    rows = {"A": (0.9, *ok, 250e6, 9e6), "B": (0.8, *ok, 299e6, 9e6), "C": (0.7, *ok, 249e6, 9e6), "D": (0.6, *ok, None, 9e6)}
    got, left = _limits(rows, held=frozenset({"A", "C", "D"}))
    assert set(got) == {"A"} and left == {"B": "market value", "C": "market value", "D": "market value"}


def test_a_buy_only_the_screening_reader_gave_waits_for_the_second_read():
    model = {"A": "gemini-helium-medium", "B": "claude-sonnet-5-6", "C": "gemini-helium-medium", "D": None}
    read_tk = {t: {"chance_above_price": 0.9, "alpha_pts": 1.0, "family": "operating", "model": m} for t, m in model.items()}
    stocks = {t: {"sector": "Technology", "industry": "x", "marketCap": 1e9, "metrics": {"adv_20d_usd": 9e6}} for t in model}
    got, left = tp.limits_targets(dict.fromkeys(model, 1.0), read_tk, stocks, frozenset({"C"}))
    assert set(got) == {"B", "C", "D"} and left == {"A": "second read"}          # a held name is never sold for its reader


def test_a_lease_to_own_company_counts_with_the_consumer_lenders():
    say = lambda text: tp.limit_cluster({"industry": "Rental & Leasing Services", "description": text}, {"family": "operating"})      # noqa: E731
    assert say("A point-of-sale lease-to-own provider.") == say("It rents furniture, rent to own.") == "consumer lenders"
    assert say("It leases aircraft to airlines.") is None and tp.limit_cluster({"industry": "Rental & Leasing Services"}, {}) is None


def test_payment_companies_are_a_sector_of_their_own():
    where = lambda industry, text, family="operating", sector="Financial Services": tp.limit_sector({"sector": sector, "industry": industry, "description": text}, {"family": family})      # noqa: E731
    assert where("Credit Services", "It makes payment cards for banks.") == where("Software - Infrastructure", "It processes payments.", sector="Technology") == ("payments", 3)
    assert where("Credit Services", "It provides payment and lending solutions.", "financial") == ("Financial Services", 6)              # it lends
    assert where("Insurance Brokers", "It audits medical bills and payment integrity.") == ("Financial Services", 6)
    assert where("Software - Infrastructure", "It hosts websites. " + "x" * 200 + " It also takes payments.", sector="Technology") == ("Technology", 6)
    assert tp.limit_sector({"industry": "Credit Services"}, None) == ("unknown", 6)
    big = (1e9, 5e6)
    rows = {f"F{i}": (0.9 - i / 100, "Financial Services", "Insurance - Life", "financial", *big) for i in range(7)} | {f"P{i}": (0.8 - i / 100, "Financial Services", "Credit Services", "operating", *big) for i in range(4)}
    read_tk = {t: {"chance_above_price": r[0], "alpha_pts": 1.0, "family": r[3]} for t, r in rows.items()}
    stocks = {t: {"sector": r[1], "industry": r[2], "marketCap": r[4], "metrics": {"adv_20d_usd": r[5]}, "description": "A payments company." if t[0] == "P" else ""} for t, r in rows.items()}
    got, left = tp.limits_targets({t: 1.0 for t in rows}, read_tk, stocks)
    assert set(got) == {"F0", "F1", "F2", "F3", "F4", "F5", "P0", "P1", "P2"} and left == {"F6": "Financial Services", "P3": "payments"}


def test_main_keeps_the_limits_book_beside_the_ai_book_and_no_broker_may_follow_it(tmp_path, monkeypatch):
    book = _run(tmp_path, monkeypatch, "2026-11-27", read())                      # the names of this fixture have no market value on file: nothing passes
    assert set(_ai(book)["state"]["holdings"]) == {"TESTA", "TESTE"} and book["ledgers"][tp.LIMITS_LEDGER]["state"]["holdings"] == {}
    from kis import ledger_policy
    assert tp.LIMITS_LEDGER not in ledger_policy.KIS_REAL_LEDGERS and ledger_policy.ledger_refusals(tp.LIMITS_LEDGER, "real", {})


def test_a_scan_on_the_day_after_the_session_is_no_alarm_while_the_price_stamp_names_that_session(tmp_path, monkeypatch):
    def alarms(name, stamped_at):
        rows = [{"symbol": t, "price": 10.0, "Last_Updated": "2026-12-25 15:36"} for t in NAMES]      # a market holiday
        rows[0]["_meta"] = {"price_asof": "2026-12-24", "price_refresh_at": stamped_at}
        book = _run(tmp_path / name, monkeypatch, "2026-12-24", read(), stocks=rows)
        return [a["kind"] for a in book.get("alerts", []) if a["kind"] == "snapshot_ahead"]
    assert alarms("closes", "2026-12-25T15:57:10Z") == []
    assert alarms("fetched_after_the_stamp", "2026-12-25T15:00:00Z") == ["snapshot_ahead"]
