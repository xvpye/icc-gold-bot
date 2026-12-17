// Turtle breakout on 4-hour gold bars (blocks start 18:00 ET), as backtested in FAMOUS_BACKTEST_15m.md:
// enter when price breaks the high/low of the previous 20 completed 4h bars; stop = 2 x ATR(20) of 4h bars ("2N");
// exit when price breaks the opposite 10-bar channel. No fixed target. Long and short. Checked on 15m bars so a live
// scan every 15 minutes catches the breakout as it happens.
const { nyParts } = require('./sci.js');

const DEF = { entryN: 20, exitN: 10, stopN: 2, atrN: 20, cost: 0.4 };
const hc = new Map();
function blockKey(t) {
  const hb = t - (t % 3600);
  let p = hc.get(hb);
  if (!p) { p = nyParts(hb); hc.set(hb, p); }
  let d = p.date; const m = p.mins + Math.floor((t - hb) / 60);
  if (m >= 1080) { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); d = x.toISOString().slice(0, 10); }
  return d + ':' + Math.floor(((m + 360) % 1440) / 240);
}

// bars: 15m [t,o,h,l,c] with weekend bars already removed. Returns { trades, events, state }.
function run(bars, opt = {}) {
  const o = Object.assign({}, DEF, opt);
  const blocks = []; // completed 4h bars
  let cur = null, curKey = null;
  const trades = [], events = []; let pos = null;
  const levels = () => {
    if (blocks.length < Math.max(o.entryN, o.atrN + 1)) return null;
    const last = (n) => blocks.slice(-n);
    const hi = Math.max(...last(o.entryN).map((b) => b[2])), lo = Math.min(...last(o.entryN).map((b) => b[3]));
    const xhi = Math.max(...last(o.exitN).map((b) => b[2])), xlo = Math.min(...last(o.exitN).map((b) => b[3]));
    let s = 0; const tail = blocks.slice(-(o.atrN + 1));
    for (let i = 1; i < tail.length; i++) s += Math.max(tail[i][2] - tail[i][3], Math.abs(tail[i][2] - tail[i - 1][4]), Math.abs(tail[i][3] - tail[i - 1][4]));
    return { hi, lo, xhi, xlo, N: s / o.atrN };
  };
  let L = null;
  for (const b of bars) {
    const k = blockKey(b[0]);
    if (k !== curKey) { if (cur) { blocks.push(cur); L = levels(); } cur = [b[0], b[1], b[2], b[3], b[4]]; curKey = k; }
    else { cur[2] = Math.max(cur[2], b[2]); cur[3] = Math.min(cur[3], b[3]); cur[4] = b[4]; }
    if (!L) continue;
    const tClose = b[0] + 900;
    if (pos) {
      if (pos.dir === 1 ? b[3] <= pos.stop : b[2] >= pos.stop) {
        const R = ((pos.stop - pos.entry) * pos.dir - o.cost) / pos.risk;
        trades.push({ ...pos, exitT: tClose, exit: pos.stop, R }); events.push({ type: 'STOP', time: tClose, dir: pos.dir, exit: pos.stop, R }); pos = null; continue;
      }
      const xl = pos.dir === 1 ? L.xlo : L.xhi;
      if (pos.dir === 1 ? b[3] < xl : b[2] > xl) {
        const exit = pos.dir === 1 ? Math.min(xl, b[1]) : Math.max(xl, b[1]);
        const R = ((exit - pos.entry) * pos.dir - o.cost) / pos.risk;
        trades.push({ ...pos, exitT: tClose, exit, R }); events.push({ type: 'CHANNEL_EXIT', time: tClose, dir: pos.dir, exit, R, level: xl }); pos = null;
      }
      continue;
    }
    let dir = 0, entry;
    if (b[2] > L.hi) { dir = 1; entry = Math.max(L.hi, b[1]); } else if (b[3] < L.lo) { dir = -1; entry = Math.min(L.lo, b[1]); }
    if (!dir) continue;
    const risk = o.stopN * L.N;
    pos = { t: tClose, dir, entry, stop: entry - dir * risk, risk, level: dir === 1 ? L.hi : L.lo, N: L.N };
    events.push({ type: 'ENTRY', time: tClose, dir, entry, stop: pos.stop, risk, level: pos.level, N: L.N, lastPrice: b[4] });
    if (dir === 1 ? b[3] <= pos.stop : b[2] >= pos.stop) {
      const R = ((pos.stop - entry) * dir - o.cost) / risk;
      trades.push({ ...pos, exitT: tClose, exit: pos.stop, R }); events.push({ type: 'STOP', time: tClose, dir, exit: pos.stop, R }); pos = null;
    }
  }
  return { trades, events, state: { pos, levels: L } };
}
module.exports = { run, DEF };

if (require.main === module) {
  const fs = require('fs'); const { clean } = require('./clean.js');
  const bars = clean(fs.readFileSync(process.argv[2] || 'data/xau_15m.csv', 'utf8').trim().split('\n').slice(1).map((l) => l.split(',').map(Number)));
  const r = run(bars, { cost: +(process.argv[3] || 0.4) });
  const by = {}; for (const x of r.trades) { const y = new Date(x.t * 1000).toISOString().slice(0, 4); by[y] = +((by[y] || 0) + x.R).toFixed(2); }
  let eq = 0, pk = 0, dd = 0; for (const x of r.trades) { eq += x.R; pk = Math.max(pk, eq); dd = Math.min(dd, eq - pk); }
  console.log(`${r.trades.length} trades, ${Math.round(100 * r.trades.filter((x) => x.R > 0).length / r.trades.length)}% wins, ${eq.toFixed(2)}R, max DD ${dd.toFixed(2)}R, avg stop $${(r.trades.reduce((s, x) => s + x.risk, 0) / r.trades.length).toFixed(2)}`, JSON.stringify(by));
  console.log('state', JSON.stringify(r.state));
}
