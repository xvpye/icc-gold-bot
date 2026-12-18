// London-session momentum into New York (gold), as walk-forward tested in LAB_RESULTS.md:
// at 8:00 ET look at the move since the 3:00 ET open. If it is up and the daily trend is up → buy (down/down → sell).
// Stop = 3 x ATR(14) of 15m bars. No target: close at 16:00 ET. One trade per day.
const { nyParts } = require('./sci.js');
const DEF = { from: 180, at: 480, flat: 960, stopAtr: 3, cost: 0.4, minRisk: 1.0 };
const hc = new Map();
const ny = (t) => { const hb = t - (t % 3600); let p = hc.get(hb); if (!p) { p = nyParts(hb); hc.set(hb, p); } return { date: p.date, mins: p.mins + Math.floor((t - hb) / 60) }; };
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const tday = (t) => { const n = ny(t); return n.mins >= 1080 ? addDays(n.date, 1) : n.date; };

// daily trend per trading day (18:00→18:00): previous trading-day close vs EMA50 of trading-day closes
function trendMap(src) {
  const close = new Map(); for (const b of src) close.set(tday(b[0]), b[4]);
  const ds = [...close.keys()].sort(); const tr = new Map(); let e = null; const k = 2 / 51;
  ds.forEach((d, j) => { const c = close.get(d); if (e !== null && j >= 49) { tr.set(ds[j + 1] || addDays(d, 1), c > e ? 1 : -1); } e = e === null ? c : e + k * (c - e); });
  return (d) => tr.get(d) || 0;
}
function atr14(b) { const out = new Array(b.length).fill(null); let s = 0; const tr = b.map((x, i) => (i ? Math.max(x[2] - x[3], Math.abs(x[2] - b[i - 1][4]), Math.abs(x[3] - b[i - 1][4])) : x[2] - x[3])); for (let i = 0; i < b.length; i++) { s += tr[i]; if (i >= 14) s -= tr[i - 14]; if (i >= 13) out[i] = s / 14; } return out; }

// bars: 15m [t,o,h,l,c], weekend bars removed. opt.dailySource: bars used for the daily trend (default: bars)
function run(bars, opt = {}) {
  const o = Object.assign({}, DEF, opt);
  const trend = trendMap(o.dailySource || bars), a = atr14(bars);
  const trades = [], events = []; let pos = null, day = null, open = null, done = false, today = {};
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i], n = ny(b[0]), d = tday(b[0]), close = b[0] + 900;
    if (d !== day) { day = d; open = null; done = false; today = { day: d, trend: trend(d), status: 'waiting for 3:00 AM' }; }
    if (pos) {
      if (pos.dir === 1 ? b[3] <= pos.stop : b[2] >= pos.stop) { const R = ((pos.stop - pos.entry) * pos.dir - o.cost) / pos.risk; trades.push({ ...pos, exitT: close, exit: pos.stop, R }); events.push({ type: 'STOP', time: close, dir: pos.dir, exit: pos.stop, R }); pos = null; today.status = 'stopped out'; }
      else if (n.mins >= o.flat - 15 && n.mins < 1080) { const R = ((b[4] - pos.entry) * pos.dir - o.cost) / pos.risk; trades.push({ ...pos, exitT: close, exit: b[4], R }); events.push({ type: 'TIME_EXIT', time: close, dir: pos.dir, exit: b[4], R }); pos = null; today.status = 'closed at 4 PM'; }
    }
    if (n.mins === o.from && n.mins < 1080) { open = b[1]; today.open = open; today.status = 'measuring 3:00→8:00 move'; }
    if (!pos && !done && n.mins === o.at - 15 && open !== null && a[i]) {
      done = true;
      const dir = Math.sign(b[4] - open), t = today.trend;
      if (!dir || dir !== t) { today.status = `no trade (3→8 AM move ${dir > 0 ? 'up' : dir < 0 ? 'down' : 'flat'}, daily trend ${t > 0 ? 'up' : t < 0 ? 'down' : '?'})`; continue; }
      const risk = o.stopAtr * a[i]; if (risk < o.minRisk) continue;
      pos = { t: close, dir, entry: b[4], stop: b[4] - dir * risk, risk, open };
      events.push({ type: 'ENTRY', time: close, dir, entry: b[4], stop: pos.stop, risk, open });
      today.status = 'trade open until 4 PM';
    }
  }
  return { trades, events, state: { pos, today } };
}
module.exports = { run, DEF };

if (require.main === module) {
  const fs = require('fs'); const { clean } = require('./clean.js');
  const bars = clean(fs.readFileSync(process.argv[2] || 'data/xau_15m.csv', 'utf8').trim().split('\n').slice(1).map((l) => l.split(',').map(Number)));
  const r = run(bars, { cost: +(process.argv[3] || 0.4) });
  const by = {}; for (const x of r.trades) { const y = new Date(x.t * 1000).toISOString().slice(0, 4); by[y] = +((by[y] || 0) + x.R).toFixed(2); }
  let e = 0, pk = 0, dd = 0; for (const x of r.trades) { e += x.R; pk = Math.max(pk, e); dd = Math.min(dd, e - pk); }
  console.log(`${r.trades.length} trades, ${Math.round(100 * r.trades.filter((x) => x.R > 0).length / r.trades.length)}% wins, ${e.toFixed(2)}R, max DD ${dd.toFixed(2)}R, avg stop $${(r.trades.reduce((s, x) => s + x.risk, 0) / r.trades.length).toFixed(2)}`, JSON.stringify(by));
  console.log(JSON.stringify(r.state));
}
