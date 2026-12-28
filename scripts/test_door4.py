"""Door 4 "cheap and steady" (docs/SPEC_door4_2026-12-28.md): the pure selection, the candidate file, and the
invariant that Door 4 changes no rank, no research_now name and no other door's watchlist name."""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
for p in (str(SCRIPTS_DIR), str(SCRIPTS_DIR / "tools")):
    if p not in sys.path:
        sys.path.insert(0, p)

import score_factors_dual_door as sfdd  # noqa: E402
from dual_door_diff import DEFAULT_SIFTER_PATH, load_sifter_module, run_sifter  # noqa: E402
from test_p3_review_b1 import _build_fixture  # noqa: E402

NOW = datetime(2026, 12, 28, 6, tzinfo=timezone.utc)
CFG = sfdd._load_door4_config(SCRIPTS_DIR / "sifter_config.json")
TAG = sfdd.DOOR4_TAG


def profile(value=1.0, momentum=0.0, industry=None, sector=None, slow=False, out=None, t=""):
    return {"z_value": value, "z_momentum": momentum, "industry": industry or f"ind-{t}", "sector": sector or f"sec-{t}",
            "fct_flags": ["falling_knife"] if slow else [], "door4_out": out}


def pick(names, held=(), verdicts=None, profiles=None, **cfg):
    profs = {t: profile(t=t) for t in names}
    profs.update(profiles or {})
    return sfdd.select_door4([{"ticker": t} for t in names], set(held), verdicts or {}, profs, {**CFG, **cfg}, NOW)


def verdict(v, days):
    return {"verdict": v, "date": (NOW - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")}


def test_config_is_the_spec():
    assert CFG == {"DOOR4_SLOTS": 50, "DOOR4_ENTER_VALUE_Z": 0.75, "DOOR4_KEEP_VALUE_Z": 0.5, "DOOR4_MOMENTUM_FLOOR": -1.5,
                   "DOOR4_PER_INDUSTRY": 3, "DOOR4_SECTOR_MAX": 10, "DOOR4_SLOW_SHARE": 0.34, "DOOR4_AVOID_DAYS": 90,
                   "DOOR4_FILE_MAX_AGE_DAYS": 21}


def test_free_seats_go_in_file_order_up_to_the_slots():
    r = pick(["CCC", "AAA", "BBB"], DOOR4_SLOTS=2)
    assert r["names"] == ["CCC", "AAA"] and r["new"] == ["CCC", "AAA"] and r["retained"] == []
    assert r["skipped"] == {"no_free_seat": 1}


def test_entry_and_keep_floors_and_zero_is_a_value():
    profs = {"AAA": profile(value=0.6, t="A"), "BBB": profile(value=0.6, t="B"), "CCC": profile(momentum=-1.6, t="C"),
             "DDD": profile(momentum=None, t="D"), "EEE": profile(value=None, t="E"), "FFF": profile(value=0.0, momentum=0.0, t="F")}
    r = pick(list(profs), held={"AAA"}, profiles=profs)
    assert r["retained"] == ["AAA"] and r["new"] == ["DDD"]
    assert r["skipped"] == {"value_below_floor": 3, "momentum_below_floor": 1}
    assert pick(["FFF"], profiles=profs, DOOR4_ENTER_VALUE_Z=0.0)["new"] == ["FFF"]


def test_a_recent_avoid_or_no_call_holds_no_seat():
    v = {"AAA": verdict("AVOID", 10), "BBB": verdict("NO_CALL", 89), "CCC": verdict("AVOID", 90),
         "DDD": verdict("BUY", 1), "EEE": verdict("WATCH", 1)}
    r = pick(list(v) + ["FFF"], held={"AAA", "DDD"}, verdicts=v)
    assert r["retained"] == ["DDD"] and r["new"] == ["CCC", "EEE", "FFF"]
    assert r["skipped"] == {"recent_avoid_or_no_call": 2}


def test_held_names_come_first_and_count_against_the_caps():
    names = ["AAA", "BBB", "CCC", "DDD", "EEE"]
    profs = {t: profile(industry="I", sector="S", t=t) for t in names}
    r = pick(names, held={"EEE"}, profiles=profs)
    assert r["names"] == ["EEE", "AAA", "BBB"] and r["skipped"] == {"industry_cap": 2}
    profs = {t: profile(sector="S", t=t) for t in names}
    r = pick(names, held={"EEE"}, profiles=profs, DOOR4_SECTOR_MAX=2)
    assert r["names"] == ["EEE", "AAA"] and r["skipped"] == {"sector_cap": 3}


def test_slow_names_take_at_most_their_share():
    names = [f"S{i:02d}" for i in range(20)] + ["AAA"]
    profs = {t: profile(slow=t.startswith("S"), t=t) for t in names}
    r = pick(names, profiles=profs)
    assert len([t for t in r["names"] if t.startswith("S")]) == 17 and "AAA" in r["names"]
    assert r["skipped"] == {"slow_cap": 3}


def test_names_barred_by_the_screen_and_held_names_not_in_the_file():
    profs = {"AAA": profile(out="on_list", t="A"), "BBB": profile(out="not_nominated", t="B"),
             "CCC": profile(out="vetoed", t="C"), "HHH": profile(t="H")}
    r = sfdd.select_door4([{"ticker": t} for t in ("AAA", "BBB", "CCC", "ZZZ")], {"HHH"}, {}, profs, CFG, NOW)
    assert r["names"] == ["HHH"] and r["retained"] == ["HHH"]
    assert r["skipped"] == {"on_list": 1, "not_nominated": 1, "vetoed": 1, "not_scored": 1}
    assert sfdd.select_door4([], {"HHH"}, {}, profs, {**CFG, "DOOR4_SLOTS": 0}, NOW)["names"] == []


def test_the_candidate_file_status(tmp_path):
    f = tmp_path / "door4_candidates.json"
    assert sfdd.read_door4_file(f, NOW, 21) == ([], "missing", None)
    f.write_text("{not json", encoding="utf-8")
    assert sfdd.read_door4_file(f, NOW, 21)[1] == "missing"
    for days, status, n in ((21, "ok", 1), (22, "stale", 0)):
        asof = (NOW - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
        f.write_text(json.dumps({"asof": asof, "names": [{"ticker": "AAA"}]}), encoding="utf-8")
        names, got, at = sfdd.read_door4_file(f, NOW, 21)
        assert (len(names), got, at) == (n, status, asof)


# ── The whole scorer ────────────────────────────────────────────────────────

def _run(data_dir, out_dir, name, slots):
    mod = load_sifter_module(DEFAULT_SIFTER_PATH.read_text(encoding="utf-8"), name, DEFAULT_SIFTER_PATH)
    # The synthetic names' value and momentum scores are not the point here: open floors and caps.
    cfg = {**CFG, "DOOR4_SLOTS": slots, "DOOR4_ENTER_VALUE_Z": -10.0, "DOOR4_KEEP_VALUE_Z": -10.0,
           "DOOR4_MOMENTUM_FLOOR": -10.0, "DOOR4_PER_INDUSTRY": 99, "DOOR4_SECTOR_MAX": 99}
    mod._load_door4_config = lambda path=None: cfg
    return run_sifter(mod, out_dir, data_dir=data_dir, quiet=True)


def _doors_1_to_3(compat):
    """{ticker: (band, rank, doors)} with every Door-4 seat read as the pass it would otherwise be."""
    out = {}
    for t, p in compat["tickers"].items():
        four = TAG in p["fct_nominated_doors"]
        out[t] = ("pass" if four else p["fct_band"], p["fct_rank"], [] if four else p["fct_nominated_doors"])
    return out


def test_door4_changes_nothing_for_doors_1_to_3(tmp_path):
    data_dir = _build_fixture(tmp_path)
    _, plain = _run(data_dir, tmp_path / "plain", "sifter_d4_plain", 0)
    # best ranks first, so that some seats sit inside the hysteresis book rank (150)
    everyone = sorted((t for t, p in plain["tickers"].items() if p["fct_rank"]), key=lambda t: plain["tickers"][t]["fct_rank"])
    (data_dir / "door4_candidates.json").write_text(json.dumps(
        {"asof": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "names": [{"ticker": t} for t in everyone]}),
        encoding="utf-8")
    previous = None
    for turn in (1, 2):          # no previous list, then a previous list that holds Door-4 names
        if previous:
            (data_dir / "factor_scores.json").write_text(json.dumps(previous), encoding="utf-8")
        _, off = _run(data_dir, tmp_path / f"off{turn}", f"sifter_d4_off{turn}", 0)
        summary, on = _run(data_dir, tmp_path / f"on{turn}", f"sifter_d4_on{turn}", 10)
        assert _doors_1_to_3(on) == _doors_1_to_3(off)
        assert on["band_counts"]["research_now"] == off["band_counts"]["research_now"]
        seats = summary["door4_names"]
        assert summary["door4_count"] == len(seats) > 0 and summary["door4_file_status"] == "ok"
        assert on["door4_file_status"] == "ok"
        assert on["band_counts"]["watchlist"] == off["band_counts"]["watchlist"] + len(seats)
        for t in seats:
            assert on["tickers"][t]["fct_band"] == "watchlist" and on["tickers"][t]["fct_nominated_doors"][0] == TAG
        if previous:
            # a previous Door-4 seat inside the hysteresis book rank is not held on to by Door 1/2
            buffered = [t for t in seats if on["tickers"][t]["fct_rank"] <= 150]
            assert buffered and all(off["tickers"][t]["fct_band"] == "pass" for t in buffered)
            assert summary["door4_retained"] == seats and summary["door4_new"] == []
            assert all(on["tickers"][t]["fct_nominated_doors"] == [TAG, "HYSTERESIS_RETAINED"] for t in seats)
        previous = on

    # No file: held seats stay, no new seat is given.
    (data_dir / "door4_candidates.json").unlink()
    (data_dir / "factor_scores.json").write_text(json.dumps(previous), encoding="utf-8")
    summary, _ = _run(data_dir, tmp_path / "gone", "sifter_d4_gone", 20)
    assert summary["door4_file_status"] == "missing" and summary["door4_new"] == []
    assert sorted(summary["door4_retained"]) == sorted(seats)
