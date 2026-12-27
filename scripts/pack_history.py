#!/usr/bin/env python3
"""Pack history into compact files, and restore them to the original layout when a job needs them.

Layout
  history/<L>/<SYM>.json.gz          { sym, bars: { t, o, h, l, c, v } }   (adjusted prices, t = exact unix seconds)
  history/bhav/<L>/<SYM>.json.gz     { symbol, bars: [[YYYY-MM-DD, o, h, l, c, v], ...], closes: [[date, c], ...] } (raw)
  packed/prices/<L>/<SYM>.bin        DLH1 files (one per stock, what the site and the repo keep)
  packed/bhav/<L>/<SYM>.bin

DLH1 format: b"DLH1" + gzip(payload). payload = varint(count), then per bar:
  zigzag(day - prevDay)      day = floor(t / 86400)
  zigzag(tod - prevTod)      tod = t mod 86400 (time of day; 0 for bhav dates)
  zigzag(close - prevClose)  prices in ten-thousandths
  zigzag(open - close), zigzag(high - close), zigzag(low - close)
  varint(volume)

Usage
  python3 scripts/pack_history.py                 pack history/ -> packed/
  python3 scripts/pack_history.py --verify        pack, then check every file against its original (exact)
  python3 scripts/pack_history.py --unpack        rebuild history/ from packed/ (for jobs that read raw files)
"""
import argparse, datetime as dt, glob, gzip, json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, ".."))
HIST = os.environ.get("DLH_HIST", os.path.join(ROOT, "history"))
PACKED = os.environ.get("DLH_PACKED", os.path.join(ROOT, "packed"))
MAGIC = b"DLH1"
SCALE = 10000  # prices are stored as whole ten-thousandths (the data has at most 4 decimals)
EPOCH = dt.date(1970, 1, 1)

def zz(n): return (n << 1) ^ (n >> 63)
def unzz(u): return (u >> 1) ^ -(u & 1)

def put_varint(out, n):
    n = int(n)
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return

def get_varint(buf, pos):
    shift = 0; val = 0
    while True:
        b = buf[pos]; pos += 1
        val |= (b & 0x7F) << shift
        if not b & 0x80:
            return val, pos
        shift += 7

def bars_from_file(d):
    """-> list of (t, o, h, l, c, v). t is exact unix seconds (bhav: midnight of the date)."""
    b = d.get("bars")
    if isinstance(b, dict):
        return [(int(b["t"][i]), b["o"][i], b["h"][i], b["l"][i], b["c"][i], b["v"][i] or 0) for i in range(len(b["t"]))]
    if isinstance(b, list):
        out = []
        for row in b:
            t = (dt.date.fromisoformat(row[0]) - EPOCH).days * 86400
            out.append((t, row[1], row[2], row[3], row[4], row[5] or 0))
        return out
    raise ValueError("unknown schema")

def encode(bars):
    out = bytearray()
    put_varint(out, len(bars))
    pday = ptod = pc = 0
    for t, o, h, l, c, v in bars:
        day, tod = divmod(int(t), 86400)
        cp, op, hp, lp = round(c * SCALE), round(o * SCALE), round(h * SCALE), round(l * SCALE)
        put_varint(out, zz(day - pday)); pday = day
        put_varint(out, zz(tod - ptod)); ptod = tod
        put_varint(out, zz(cp - pc)); pc = cp
        put_varint(out, zz(op - cp))
        put_varint(out, zz(hp - cp))
        put_varint(out, zz(lp - cp))
        put_varint(out, max(0, round(v)))
    return bytes(out)

def decode(blob):
    if blob[:4] != MAGIC:
        raise ValueError("not a DLH1 file")
    payload = gzip.decompress(blob[4:])
    n, pos = get_varint(payload, 0)
    bars = []; day = tod = c = 0
    for _ in range(n):
        u, pos = get_varint(payload, pos); day += unzz(u)
        u, pos = get_varint(payload, pos); tod += unzz(u)
        u, pos = get_varint(payload, pos); c += unzz(u)
        u, pos = get_varint(payload, pos); op = c + unzz(u)
        u, pos = get_varint(payload, pos); hp = c + unzz(u)
        u, pos = get_varint(payload, pos); lp = c + unzz(u)
        v, pos = get_varint(payload, pos)
        bars.append((day * 86400 + tod, op / SCALE, hp / SCALE, lp / SCALE, c / SCALE, v))
    return bars

def same(a, b):
    """Exact check: same timestamps and volumes, and every price equal to the original within 1e-9 (a float rounding gap, not a data change)."""
    if len(a) != len(b):
        return False
    for x, y in zip(a, b):
        if x[0] != y[0] or x[5] != y[5]:
            return False
        for i in range(1, 5):
            if abs(x[i] - y[i]) > 1e-9:
                return False
    return True

def pack_all(verify):
    srcs = [("prices", p) for p in sorted(glob.glob(os.path.join(HIST, "[A-Z0-9]", "*.json.gz")))]
    srcs += [("bhav", p) for p in sorted(glob.glob(os.path.join(HIST, "bhav", "[A-Z0-9]", "*.json.gz")))]
    tin = tout = bad = 0
    # Keep the name map from earlier runs: a run only sees the files it packed, so it must not erase the rest.
    names_path = os.path.join(PACKED, "names.json")
    names = {}
    if os.path.exists(names_path):
        with open(names_path) as f:
            names = json.load(f)
    for kind, src in srcs:
        letter = os.path.basename(os.path.dirname(src))
        base = os.path.basename(src)[:-len(".json.gz")]
        dst = os.path.join(PACKED, kind, letter, base + ".bin")
        with gzip.open(src, "rt") as f:
            d = json.load(f)
        bars = bars_from_file(d)
        inner = d.get("sym") or d.get("symbol")
        key = f"{kind}/{letter}/{base}"
        if inner and inner != base:
            names[key] = inner
        else:
            names.pop(key, None)
        blob = MAGIC + gzip.compress(encode(bars), 9, mtime=0)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        with open(dst, "wb") as f:
            f.write(blob)
        tin += os.path.getsize(src); tout += len(blob)
        if verify:
            with open(dst, "rb") as f:
                if not same(decode(f.read()), bars):
                    bad += 1
                    print("MISMATCH", kind, letter, base)
    os.makedirs(PACKED, exist_ok=True)
    with open(os.path.join(PACKED, "names.json"), "w") as f:
        json.dump(names, f, indent=0, sort_keys=True)
    print(f"files: {len(srcs)}  input: {tin/1e6:.1f} MB  packed: {tout/1e6:.1f} MB  name exceptions: {len(names)}")
    if verify:
        print(f"verify: {bad} mismatches")
        if bad:
            sys.exit(1)

def unpack_all():
    """Rebuild history/ in the original layout from packed/. Existing files are overwritten with identical content."""
    n = 0
    names = {}
    npath = os.path.join(PACKED, "names.json")
    if os.path.exists(npath):
        with open(npath) as f:
            names = json.load(f)
    for kind in ("prices", "bhav"):
        for dst_sub in glob.glob(os.path.join(PACKED, kind, "*")):
            letter = os.path.basename(dst_sub)
            for p in glob.glob(os.path.join(dst_sub, "*.bin")):
                fname = os.path.basename(p)[:-4]
                sym = names.get(f"{kind}/{letter}/{fname}", fname)
                with open(p, "rb") as f:
                    bars = decode(f.read())
                if kind == "prices":
                    out_path = os.path.join(HIST, letter, fname + ".json.gz")
                    obj = {"sym": sym, "bars": {
                        "t": [b[0] for b in bars], "o": [b[1] for b in bars], "h": [b[2] for b in bars],
                        "l": [b[3] for b in bars], "c": [b[4] for b in bars], "v": [b[5] for b in bars]}}
                else:
                    out_path = os.path.join(HIST, "bhav", letter, fname + ".json.gz")
                    rows = [[(EPOCH + dt.timedelta(days=b[0] // 86400)).isoformat(), b[1], b[2], b[3], b[4], b[5]] for b in bars]
                    obj = {"symbol": sym, "bars": rows, "closes": [[r[0], r[4]] for r in rows]}
                os.makedirs(os.path.dirname(out_path), exist_ok=True)
                with gzip.open(out_path, "wt") as f:
                    json.dump(obj, f, separators=(",", ":"))
                n += 1
    print(f"restored {n} files into history/")
    # Join NSE's daily files, so jobs that read the raw files see every session. Skipped when tests point elsewhere.
    if "DLH_HIST" not in os.environ and "DLH_PACKED" not in os.environ:
        subprocess.run(["node", os.path.join(HERE, "apply_tail.mjs"), "--history"], check=True)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--verify", action="store_true")
    ap.add_argument("--unpack", action="store_true")
    a = ap.parse_args()
    if a.unpack:
        unpack_all()
    else:
        pack_all(a.verify)

if __name__ == "__main__":
    main()
