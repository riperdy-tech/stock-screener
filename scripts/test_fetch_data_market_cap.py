"""A quote without a market value keeps the last known figure instead of writing 0 over it."""
import importlib.util
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("_fd_market_cap", HERE / "fetch_data.py")
fd = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fd)

PREV = {"price": 50.0, "marketCap": 1_000_000_000, "metrics": {"psRatio": 0.6}}


def row(price, cap=0.0, ps=100.0):
    d = fd.StockData("AAA")
    d.price, d.market_cap, d.price_to_sales = price, cap, ps
    return d


def test_a_missing_figure_is_carried_moved_by_the_price_and_stamped():
    d = row(55.0)
    fd.carry_market_cap(d, PREV)
    assert d.market_cap == 1_100_000_000 and d.market_cap_carried
    assert d.price_to_sales == pytest.approx(0.66)


def test_a_live_figure_is_left_alone():
    d = row(55.0, cap=2e9, ps=1.2)
    fd.carry_market_cap(d, PREV)
    assert (d.market_cap, d.market_cap_carried, d.price_to_sales) == (2e9, False, 1.2)


def test_a_split_sized_move_does_not_scale_the_figure():
    d = row(5.0)
    fd.carry_market_cap(d, PREV)
    assert d.market_cap == 1_000_000_000


def test_no_price_keeps_the_figure_and_no_history_invents_none():
    d = row(0.0)
    fd.carry_market_cap(d, PREV)
    assert d.market_cap == 1_000_000_000
    e = row(55.0)
    fd.carry_market_cap(e, {})
    assert e.market_cap == 0.0 and not e.market_cap_carried


def test_a_live_ps_ratio_is_not_replaced():
    d = row(55.0, ps=0.7)
    fd.carry_market_cap(d, PREV)
    assert d.price_to_sales == 0.7


def test_the_no_figure_default_is_not_scaled():
    d = row(55.0)
    fd.carry_market_cap(d, {**PREV, "metrics": {"psRatio": 100.0}})
    assert d.price_to_sales == 100.0


def test_process_stock_carries_through_the_yahoo_path(monkeypatch):
    class T:
        info = {"currentPrice": 55.0, "longName": "A"}
    monkeypatch.setattr(fd.yf, "Ticker", lambda s: T())
    monkeypatch.setattr(fd, "EXISTING_DATA_REF", {"AAA": PREV})
    monkeypatch.setattr(fd, "sec_fundamentals", lambda t, m: (None, None, None))
    d, _ = fd.process_stock("AAA")
    assert d.market_cap == 1_100_000_000 and d.market_cap_carried


KNOWN = {**PREV, "sector": "Healthcare", "industry": "Biotechnology", "country": "United States", "description": "Makes a drug."}


def test_a_quote_without_a_profile_keeps_the_last_known_one(monkeypatch):
    class T:
        info = {"currentPrice": 55.0, "longName": "A", "sector": None, "industry": ""}
    monkeypatch.setattr(fd.yf, "Ticker", lambda s: T())
    monkeypatch.setattr(fd, "EXISTING_DATA_REF", {"AAA": KNOWN})
    monkeypatch.setattr(fd, "sec_fundamentals", lambda t, m: (None, None, None))
    d, _ = fd.process_stock("AAA")
    assert (d.sector, d.industry, d.country, d.description) == ("Healthcare", "Biotechnology", "United States", "Makes a drug.")


def test_a_profile_that_is_sent_wins_and_an_unknown_one_stays_unknown():
    d = row(55.0)
    d.sector, d.industry, d.country, d.description = "Technology", "Software", "Canada", "Writes software."
    fd.carry_profile(d, KNOWN)
    assert (d.sector, d.industry, d.country, d.description) == ("Technology", "Software", "Canada", "Writes software.")
    e = row(55.0)
    fd.carry_profile(e, {})
    assert (e.sector, e.industry, e.country) == ("Unknown",) * 3
