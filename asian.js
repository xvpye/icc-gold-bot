// Asian-range breakout into London (gold), as backtested in INTRADAY_BACKTEST_15m.md:
// range = 7 PM (previous evening) to 2 AM New York time; from 2 AM to noon, the first 15m close beyond the range
// is the entry, only in the direction of the daily trend (close vs EMA50). Stop = middle of the range,
// target = 1R, anything still open at noon is closed. One trade per day.
const { nyParts } = require('./sci.js');

const DEF = { rangeStart: 0, rangeEnd: 420, tradeEnd: 1020, shift: 300, tpR: 1, cost: 0.4, minRisk: 1.0 }; // minutes after 7 PM ET

const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const hc = new Map();
function ny(t) {
  const hb = t - (t % 3600);
  let p = hc.get(hb);
  if (!p) { p = nyParts(hb); hc.set(hb, p); }
  return { date: p.date, mins: p.mins + Math.floor((t - hb) / 60) };
}

// trend[d] = +1/-1 from daily closes before day d (NY date close vs EMA50)
function trendMap(dailySource) {
  const close = new Map();
  for (const b of dailySource) close.set(ny(b[0]).date, b[4]);
  const ds = [...close.keys()].sort();
  const tr = new Map(); let ema = null; const k = 2 / 51;
  for (let j = 0; j < ds.length; j++) {
    const c = close.get(ds[j]);
    if (j + 1 < ds.length && ema !== null && j >= 20) tr.set(ds[j + 1], c > ema ? 1 : -1);
    ema = ema === null ? c : ema + k * (c - ema);
  }
  // also the trend for "tomorrow" (the day after the last daily close), for the live session
  if (ema !== null && ds.length > 20) tr.set(addDays(ds[ds.length - 1], 1), close.get(ds[ds.length - 1]) > ema ? 1 : -1);
  return (d) => tr.get(d) ?? tr.get(addDays(d, -1)) ?? tr.get(addDays(d, -2)) ?? tr.get(addDays(d, -3)) ?? 0;
}

// bars: 15m [t,o,h,l,c] (t = bar start, seconds). Returns { trades, events, today }.
function run(bars, opt = {}) {
  const o = Object.assign({}, DEF, opt);
  const barSec = o.barSec || 900;
  const trendFor = trendMap(o.dailySource || bars);
  const days = new Map();
  for (let i = 0; i < bars.length; i++) {
    const p = ny(bars[i][0]);
    let m = p.mins + o.shift, d = p.date;
    if (m >= 1440) { m -= 1440; d = addDays(d, 1); }
    if (!days.has(d)) days.set(d, []);
    days.get(d).push([i, m]);
  }
  const trades = [], events = []; let today = null;
  const lastDay = [...days.keys()].pop();
  for (const [d, arr] of days) {
    const rng = arr.filter(([, m]) => m >= o.rangeStart && m < o.rangeEnd);
    const after = arr.filter(([, m]) => m >= o.rangeEnd && m < o.tradeEnd);
    const info = { day: d, trend: trendFor(d), hi: null, lo: null, mid: null, status: 'building range' };
    today = info;
    if (rng.length < ((o.rangeEnd - o.rangeStart) * 60 / barSec) * 0.6) { info.status = 'not enough data'; continue; }
    let hi = -Infinity, lo = Infinity;
    for (const [i] of rng) { hi = Math.max(hi, bars[i][2]); lo = Math.min(lo, bars[i][3]); }
    Object.assign(info, { hi, lo, mid: (hi + lo) / 2 });
    if (!after.length) continue;
    info.status = 'waiting for a 15m close outside the range';
    let dir = 0, entry = 0, k0 = 0;
    for (let k = 0; k < after.length; k++) {
      const c = bars[after[k][0]][4];
      if (c > hi) { dir = 1; entry = c; k0 = k + 1; break; }
      if (c < lo) { dir = -1; entry = c; k0 = k + 1; break; }
    }
    if (!dir) { info.status = after[after.length - 1][1] >= o.tradeEnd - barSec / 60 ? 'no breakout today' : info.status; continue; }
    const t = bars[after[k0 - 1][0]][0] + barSec; // signal known when the breakout bar closes
    const stop = info.mid, risk = (entry - stop) * dir;
    if (!info.trend || dir !== info.trend) { info.status = `broke ${dir === 1 ? 'up' : 'down'} against the daily trend: no trade`; events.push({ type: 'AGAINST', time: t, dir, entry }); continue; }
    if (!(risk >= o.minRisk)) { info.status = 'range too small: no trade'; continue; }
    const tp = entry + dir * o.tpR * risk;
    events.push({ type: 'ENTRY', time: t, dir, entry, stop, tp, risk, hi, lo });
    let exit = null, type = null, xt = null;
    for (let k = k0; k < after.length; k++) {
      const b = bars[after[k][0]];
      if (dir === 1 ? b[3] <= stop : b[2] >= stop) { exit = stop; type = 'STOP'; xt = b[0] + barSec; break; }
      if (dir === 1 ? b[2] >= tp : b[3] <= tp) { exit = tp; type = 'TARGET'; xt = b[0] + barSec; break; }
    }
    const lastM = after[after.length - 1][1];
    if (exit === null && (lastM >= o.tradeEnd - barSec / 60 || d !== lastDay)) { const b = bars[after[after.length - 1][0]]; exit = b[4]; type = 'TIME_EXIT'; xt = b[0] + barSec; }
    if (exit === null) { info.status = 'trade open'; info.open = { dir, entry, stop, tp, risk, time: t }; continue; }
    const R = ((exit - entry) * dir - o.cost) / risk;
    events.push({ type, time: xt, dir, exit, R });
    trades.push({ t, dir, entry, stop, tp, risk, exitT: xt, exit, R });
    info.status = `done: ${type === 'TARGET' ? 'target hit' : type === 'STOP' ? 'stopped' : 'closed at noon'}`;
  }
  return { trades, events, today };
}

module.exports = { run, DEF };

if (require.main === module) {
  const fs = require('fs');
  const bars = fs.readFileSync(process.argv[2] || 'data/xau_15m.csv', 'utf8').trim().split('\n').slice(1).map((l) => l.split(',').map(Number));
  const r = run(bars);
  const R = r.trades.reduce((s, x) => s + x.R, 0);
  console.log(`${r.trades.length} trades, ${Math.round(100 * r.trades.filter((x) => x.R > 0).length / r.trades.length)}% wins, ${R.toFixed(2)}R`);
}
