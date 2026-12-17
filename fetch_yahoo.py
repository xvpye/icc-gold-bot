# Yahoo Finance NQ futures (NQ=F): 15m for ~60 days and 1h for ~2 years. Usage: python3 fetch_yahoo.py NQ=F data/nq_yahoo
import json, sys, urllib.request, time
sym, prefix = sys.argv[1], sys.argv[2]
def get(interval, rng):
    for host in ("query1", "query2"):
        url = f"https://{host}.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(sym)}?interval={interval}&range={rng}&includePrePost=true"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30) as r:
                j = json.load(r)
            res = j["chart"]["result"][0]; q = res["indicators"]["quote"][0]
            rows = [(t, o, h, l, c) for t, o, h, l, c in zip(res["timestamp"], q["open"], q["high"], q["low"], q["close"]) if None not in (o, h, l, c) and h >= l]
            return rows
        except Exception as e:
            print(host, interval, "failed:", repr(e)[:120]); time.sleep(3)
    return []
import urllib.parse
for interval, rng in (("15m", "60d"), ("60m", "730d")):
    rows = get(interval, rng)
    if rows:
        name = f"{prefix}_{'15m' if interval == '15m' else '1h'}.csv"
        with open(name, "w") as f:
            f.write("t,o,h,l,c\n" + "".join(f"{t},{o:.2f},{h:.2f},{l:.2f},{c:.2f}\n" for t, o, h, l, c in rows))
        print("saved", name, len(rows), "bars")
