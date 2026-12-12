"""Stand-in for yfinance used by test_store.py. Deterministic synthetic data shaped like Yahoo's."""
import hashlib
import numpy as np
import pandas as pd

CALLS = {"info": 0}
RATE_LIMIT_SYMS = set()
LATEST_Q = "2026-09-30"          # tests move this to simulate Yahoo publishing a new quarter


def _seed(s):
    return int(hashlib.md5(s.encode()).hexdigest()[:8], 16)


def _quarters(n=5, latest=None):
    end = pd.Timestamp(latest or LATEST_Q)
    return [end - pd.DateOffset(months=3 * i) for i in range(n)]


def _stmt(rows, dates, rng, scale=1e7):
    data = {}
    for d in dates:
        data[d] = {k: float(v * (0.9 + 0.2 * rng.random())) for k, v in rows.items()}
    return pd.DataFrame(data)


class Ticker:
    def __init__(self, tk):
        self.tk = tk
        self.sym = tk.rsplit(".", 1)[0]
        self.rng = np.random.default_rng(_seed(self.sym))
        self.nodata = self.sym.startswith("NODATA")

    def _check(self):
        if self.sym in RATE_LIMIT_SYMS:
            raise Exception("429 Client Error: Too Many Requests")

    @property
    def info(self):
        self._check()
        CALLS["info"] += 1
        if self.nodata:
            return {}
        return {"shortName": self.sym + " Ltd", "sector": "Financial Services", "industry": "Capital Markets",
                "financialCurrency": "INR", "sharesOutstanding": 51_000_000, "marketCap": 2.0e11, "currentPrice": 4000.0,
                "trailingEps": 80.0, "bookValue": 300.0, "trailingPE": 50.0, "priceToBook": 13.0, "beta": 0.9,
                "returnOnEquity": 0.27, "debtToEquity": 5.5, "profitMargins": 0.4, "heldPercentInsiders": 0.0,
                "heldPercentInstitutions": 0.6, "targetMeanPrice": 4500.0, "targetLowPrice": 3500.0, "targetHighPrice": 5200.0,
                "numberOfAnalystOpinions": 12, "recommendationKey": "buy", "longBusinessSummary": "Runs an exchange. " * 10}

    def _q(self, rows):
        if self.nodata:
            return pd.DataFrame()
        return _stmt(rows, _quarters(), self.rng)

    @property
    def quarterly_financials(self):
        self._check()
        return self._q({"Total Revenue": 1.2e10, "Operating Income": 6e9, "Net Income": 4e9, "Diluted EPS": 20,
                        "EBITDA": 7e9, "Tax Provision": 1.2e9, "Pretax Income": 5.2e9})

    @property
    def quarterly_balance_sheet(self):
        return self._q({"Total Debt": 3e9, "Stockholders Equity": 1.5e10})

    @property
    def quarterly_cashflow(self):
        return self._q({"Operating Cash Flow": 5e9, "Free Cash Flow": 4e9})

    def _a(self, rows):
        if self.nodata:
            return pd.DataFrame()
        return _stmt(rows, [pd.Timestamp("2026-03-31") - pd.DateOffset(years=i) for i in range(4)], self.rng)

    @property
    def financials(self):
        return self._a({"Total Revenue": 4.5e10, "Operating Income": 2.2e10, "Net Income": 1.5e10, "Diluted EPS": 80, "EBITDA": 2.6e10})

    @property
    def balance_sheet(self):
        return self._a({"Total Assets": 6e10, "Total Debt": 3e9, "Stockholders Equity": 1.5e10, "Cash And Cash Equivalents": 4e9})

    @property
    def cashflow(self):
        return self._a({"Operating Cash Flow": 1.8e10, "Free Cash Flow": 1.4e10, "Capital Expenditure": -4e9})

    @property
    def major_holders(self):
        return pd.DataFrame() if self.nodata else pd.DataFrame({0: ["0.0%", "60.1%"], 1: ["insiders", "institutions"]})

    @property
    def institutional_holders(self):
        if self.nodata:
            return pd.DataFrame()
        return pd.DataFrame({"Holder": ["Fund A", "Fund B"], "Shares": [1000, 900], "% Out": [0.03, 0.02],
                             "Date Reported": [pd.Timestamp("2026-09-30")] * 2, "Value": [4e9, 3.6e9]})

    def history(self, period="max", interval="1d", auto_adjust=False, actions=True, **kw):
        if self.nodata:
            return pd.DataFrame()
        idx = pd.bdate_range("2010-01-04", "2026-12-11")
        df = pd.DataFrame({"Close": 100 + np.arange(len(idx)) * 0.5, "Dividends": 0.0, "Stock Splits": 0.0}, index=idx)
        for y in range(2014, 2027):
            df.loc[df.index[df.index.year == y][40], "Dividends"] = 5.0 + y - 2014
        df.loc[idx[1000], "Stock Splits"] = 5.0
        return df


def download(tickers, period="1y", interval="1d", **kw):
    idx = pd.bdate_range(end="2026-12-11", periods=252)
    cols, data = [], {}
    for tk in tickers:
        rng = np.random.default_rng(_seed(tk))
        if tk.startswith("NOPRICE"):
            continue
        base = 3000 + 1000 * rng.random()
        close = base * (1 + np.cumsum(rng.normal(0.0005, 0.012, len(idx))))
        data[("Close", tk)] = close
        data[("High", tk)] = close * 1.01
        data[("Low", tk)] = close * 0.99
        data[("Volume", tk)] = rng.integers(2e5, 9e5, len(idx)).astype(float)
    df = pd.DataFrame(data, index=idx)
    df.columns = pd.MultiIndex.from_tuples(df.columns)
    return df
