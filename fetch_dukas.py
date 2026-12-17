# Downloads Dukascopy 1-minute candles (free public datafeed) and saves 15-minute bars.
# Usage: python3 fetch_dukas.py USATECHIDXUSD 3 data/nq_15m.csv
import sys, struct, lzma, urllib.request, datetime as dt, os, time
from concurrent.futures import ThreadPoolExecutor
inst, years, out = sys.argv[1], float(sys.argv[2]), sys.argv[3]
end = dt.date.today()
start = end - dt.timedelta(days=int(years * 365))
def get(day):
    url = f"https://datafeed.dukascopy.com/datafeed/{inst}/{day.year}/{day.month-1:02d}/{day.day:02d}/BID_candles_min_1.bi5"
    last = ""
    for i in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=30) as r:
                raw = r.read()
            if not raw: return day, []
            data = lzma.decompress(raw, format=lzma.FORMAT_ALONE)
            base = int(dt.datetime(day.year, day.month, day.day, tzinfo=dt.timezone.utc).timestamp())
            rows = []
            for k in range(0, len(data) - 23, 24):
                t, o, c, l, h, v = struct.unpack(">iiiiif", data[k:k+24])
                if v > 0: rows.append((base + t, o, h, l, c))
            return day, rows
        except urllib.error.HTTPError as e:
            if e.code == 404: return day, []
            last = f"HTTP {e.code}"; time.sleep(3 * 2 ** i)
        except Exception as e:
            last = repr(e)[:80]; time.sleep(3 * 2 ** i)
    print("failed", day, last, flush=True); return day, []
days = [start + dt.timedelta(days=i) for i in range((end - start).days) if (start + dt.timedelta(days=i)).weekday() != 5]
bars = []
with ThreadPoolExecutor(int(os.environ.get('THREADS', '2'))) as ex:
    for n, (d, rows) in enumerate(ex.map(get, days)):
        bars += rows
        if n % 50 == 0: print(d, len(bars), flush=True)
        time.sleep(0.2)
bars.sort()
# pick the price scale so values look like the index level (Dukascopy stores ints)
mid = sorted(b[4] for b in bars)[len(bars) // 2]
div = next(d for d in (1, 10, 100, 1000, 10000, 100000) if mid / d < 60000)
agg = {}
for t, o, h, l, c in bars:
    k = t - t % 900
    if k not in agg: agg[k] = [k, o, h, l, c]
    else:
        a = agg[k]; a[2] = max(a[2], h); a[3] = min(a[3], l); a[4] = c
os.makedirs(os.path.dirname(out) or ".", exist_ok=True)
with open(out, "w") as f:
    f.write("t,o,h,l,c\n")
    for k in sorted(agg):
        a = agg[k]; f.write(f"{a[0]},{a[1]/div:.2f},{a[2]/div:.2f},{a[3]/div:.2f},{a[4]/div:.2f}\n")
print("saved", len(agg), "bars, scale /", div, "median", mid / div)
