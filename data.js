// Price data helpers shared by bot.js and backtest.js.
// Bars are [openTimeSeconds, open, high, low, close], oldest first.
'use strict';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const nyFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
});

// New York local time parts for a unix time
function ny(t) {
  const p = Object.fromEntries(nyFmt.formatToParts(new Date(t * 1000)).map((x) => [x.type, x.value]));
  const offset = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) / 1000 - t;
  return { year: +p.year, month: +p.month, day: +p.day, hour: +p.hour, minute: +p.minute, weekday: p.weekday, offset, date: `${p.year}-${p.month}-${p.day}` };
}

// Group 1H bars into bigger bars that start at 5 PM New York (the gold trading day),
// e.g. 4H = 14400 (matches TradingView's OANDA:XAUUSD 4H) or daily = 86400.
function group(h1, periodSec, nowSec) {
  const out = [];
  for (const b of h1) {
    const off = ny(b[0]).offset;
    const local = b[0] + off;
    const start = Math.floor((local - 17 * 3600) / periodSec) * periodSec + 17 * 3600 - off;
    const last = out[out.length - 1];
    if (!last || last[0] !== start) out.push([start, b[1], b[2], b[3], b[4]]);
    else { last[2] = Math.max(last[2], b[2]); last[3] = Math.min(last[3], b[3]); last[4] = b[4]; }
  }
  if (nowSec && out.length && out[out.length - 1][0] + periodSec > nowSec) out.pop(); // still forming
  return out;
}

// One page of 1H bars from Twelve Data (max 5000). endDate is optional, UTC 'YYYY-MM-DD HH:MM:SS'.
async function twelveDataPage(key, symbol, outputsize, endDate, interval = '1h') {
  let url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(symbol)}&interval=${interval}&outputsize=${outputsize}&timezone=UTC&order=asc&apikey=${key}`;
  if (endDate) url += `&end_date=${encodeURIComponent(endDate)}`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch(url);
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.status !== 'error' && Array.isArray(j.values)) {
      return j.values
        .map((v) => [Math.floor(Date.parse(v.datetime.replace(' ', 'T') + 'Z') / 1000), +v.open, +v.high, +v.low, +v.close])
        .filter((b) => b[2] > b[3]) // drop empty weekend/holiday bars
        .sort((a, b) => a[0] - b[0]);
    }
    const msg = j.message || `HTTP ${r.status}`;
    if (j.code === 401 || r.status === 401) throw new Error('Twelve Data rejected the API key. Check the TWELVEDATA_API_KEY secret.');
    if (j.code === 403) throw new Error(`Twelve Data plan has no access to ${symbol}: ${msg}`);
    if (j.code === 400 && /no data/i.test(msg)) return [];
    if (attempt === 3) throw new Error(`Twelve Data failed: ${msg}`);
    await sleep(9000 * attempt); // free plan allows 8 requests a minute
  }
}

// Many years of 1H bars: pages backwards with end_date.
async function twelveDataHistory(key, symbol, fromSec, log) {
  const pages = [];
  let end = null;
  for (let page = 0; page < 12; page++) {
    const bars = await twelveDataPage(key, symbol, 5000, end);
    if (!bars.length) break;
    pages.unshift(bars);
    if (log) log(`  page ${page + 1}: ${bars.length} bars from ${new Date(bars[0][0] * 1000).toISOString().slice(0, 10)}`);
    if (bars[0][0] <= fromSec || bars.length < 100) break;
    end = new Date((bars[0][0] - 3600) * 1000).toISOString().slice(0, 19).replace('T', ' ');
    await sleep(9000);
  }
  const map = new Map();
  for (const p of pages) for (const b of p) map.set(b[0], b);
  return [...map.values()].sort((a, b) => a[0] - b[0]).filter((b) => b[0] >= fromSec);
}

// OANDA (not available for gold to US-based accounts)
async function oandaCandles(cfg, granularity, count) {
  const host = cfg.oandaEnv === 'live' ? 'api-fxtrade.oanda.com' : 'api-fxpractice.oanda.com';
  const url = `https://${host}/v3/instruments/${cfg.instrument}/candles?granularity=${granularity}&count=${count}&price=M&dailyAlignment=17&alignmentTimezone=America%2FNew_York`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${cfg.oandaKey}` } });
    if (r.ok) {
      const j = await r.json();
      return j.candles.filter((c) => c.complete).map((c) => [Math.floor(Date.parse(c.time) / 1000), +c.mid.o, +c.mid.h, +c.mid.l, +c.mid.c]);
    }
    if (r.status === 401) throw new Error('OANDA rejected the API key (401). Check OANDA_API_KEY and OANDA_ENV.');
    if (attempt === 3) throw new Error(`OANDA ${granularity} candles failed: HTTP ${r.status}`);
    await sleep(2000 * attempt);
  }
}

// Turn engine events into a list of trades (one open trade at a time, held to stop or 2R target).
function tradesFromRun(result, rr) {
  const trades = [];
  for (const e of result.events) {
    if ((e.type === 'TARGET_HIT' || e.type === 'STOPPED') && e.trade) {
      const t = e.trade;
      trades.push({ time: t.time, dir: t.dir, entry: t.entry, stop: t.stop, target: t.target, risk: t.risk, exitTime: e.time, result: e.type === 'TARGET_HIT' ? 'win' : 'loss', R: e.type === 'TARGET_HIT' ? rr : -1 });
    }
  }
  const o = result.state.openTrade;
  if (o) trades.push({ time: o.time, dir: o.dir, entry: o.entry, stop: o.stop, target: o.target, risk: o.risk, exitTime: null, result: 'open', R: 0 });
  return trades;
}

function score(trades) {
  const closed = trades.filter((t) => t.result !== 'open');
  const wins = closed.filter((t) => t.result === 'win').length;
  const totalR = closed.reduce((a, t) => a + t.R, 0);
  let streak = 0;
  for (let i = closed.length - 1; i >= 0 && closed[i].result === 'loss'; i--) streak++;
  let eq = 0, peak = 0, dd = 0;
  for (const t of closed) { eq += t.R; peak = Math.max(peak, eq); dd = Math.min(dd, eq - peak); }
  return { trades: closed.length, wins, losses: closed.length - wins, open: trades.length - closed.length, winRate: closed.length ? Math.round((wins / closed.length) * 1000) / 10 : 0, totalR: Math.round(totalR * 100) / 100, lossStreak: streak, maxDrawdownR: Math.round(dd * 100) / 100 };
}

// ---- The two filters that held up best in the 3-year backtest (see BACKTEST.md)
function ema(values, n) {
  const k = 2 / (n + 1);
  let e = null;
  return values.map((v, i) => { e = e === null ? v : v * k + e * (1 - k); return i >= n - 1 ? e : null; });
}
// Returns { trendAt(t): 1 up / -1 down / 0 unknown, sessionOk(t), check(trade) }
function makeFilters(h1, nowSec) {
  const d1 = group(h1, 86400, nowSec);
  const e = ema(d1.map((b) => b[4]), 50);
  const trendAt = (t) => {
    let lo = 0, hi = d1.length - 1, k = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (d1[m][0] + 86400 <= t) { k = m; lo = m + 1; } else hi = m - 1; }
    if (k < 0 || e[k] == null) return 0;
    return d1[k][4] > e[k] ? 1 : -1;
  };
  const sessionOk = (t) => { const h = ny(t).hour; return h >= 3 && h < 12; }; // London open to NY late morning
  const check = (trade) => {
    const trend = trendAt(trade.time) === trade.dir;
    const session = sessionOk(trade.time);
    return { trend, session, pass: trend && session };
  };
  return { trendAt, sessionOk, check };
}

module.exports = { sleep, ny, group, twelveDataPage, twelveDataHistory, oandaCandles, tradesFromRun, score, ema, makeFilters };
