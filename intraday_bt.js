// Intraday "scalp" methods on gold: opening range breakout (ORB), Asian-range breakout
// into London, and intraday momentum (open predicts close).
// Usage: node intraday_bt.js data/xau_1m.csv [testDays] [cost]
// Train = everything before the last testDays; test = the last testDays (never used to pick settings).
const fs = require('fs');
const { nyParts } = require('./sci.js');

const file = process.argv[2] || 'data/xau_1m.csv';
const TEST_DAYS = +(process.argv[3] || 120);
const COST = +(process.argv[4] || process.env.COST || 0.4); // $/oz round trip
const MIN_RISK = 1.0; // skip trades whose stop is under $1/oz (costs would dominate)

const bars = fs.readFileSync(file, 'utf8').trim().split('\n').slice(1).map((l) => l.split(',').map(Number));
const barSec = bars[1][0] - bars[0][0];
const lastT = bars[bars.length - 1][0];
const split = lastT - TEST_DAYS * 86400;

// NY clock per bar, cached per hour
const hourCache = new Map();
function ny(t) {
  const hb = t - (t % 3600);
  let p = hourCache.get(hb);
  if (!p) { p = nyParts(hb); hourCache.set(hb, p); }
  const extra = Math.floor((t - hb) / 60);
  return { date: p.date, mins: p.mins + extra };
}
const NY = bars.map((b) => ny(b[0]));
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

// Session days for a given shift (minutes added to NY clock, so ranges crossing midnight fit in one day)
const dayCache = new Map();
function days(shift) {
  if (dayCache.has(shift)) return dayCache.get(shift);
  const map = new Map();
  for (let i = 0; i < bars.length; i++) {
    let m = NY[i].mins + shift, d = NY[i].date;
    if (m >= 1440) { m -= 1440; d = addDays(d, 1); }
    if (!map.has(d)) map.set(d, []);
    map.get(d).push([i, m]);
  }
  const out = [...map.entries()].map(([d, arr]) => ({ d, arr }));
  dayCache.set(shift, out);
  return out;
}

// Daily trend: NY-date close vs EMA50 of prior closes. trend[d] = +1 / -1 using info before day d.
const dailyClose = new Map();
for (let i = 0; i < bars.length; i++) dailyClose.set(NY[i].date, bars[i][4]);
const dds = [...dailyClose.keys()].sort();
const trend = new Map(); let ema = null; const k = 2 / 51;
for (let j = 0; j < dds.length; j++) {
  const c = dailyClose.get(dds[j]);
  if (j + 1 < dds.length && ema !== null && j >= 20) trend.set(dds[j + 1], c > ema ? 1 : -1);
  ema = ema === null ? c : ema + k * (c - ema);
}
const trendFor = (d) => trend.get(d) ?? trend.get(addDays(d, -1)) ?? trend.get(addDays(d, -2)) ?? trend.get(addDays(d, -3)) ?? 0;

// Simulate one breakout strategy. spec: {shift, rs, re, we, mode:'break'|'candle', stop:'opp'|'mid', tp:number|null, daily:bool}
function runBreakout(spec) {
  const trades = [];
  for (const { d, arr } of days(spec.shift)) {
    const rng = arr.filter(([, m]) => m >= spec.rs && m < spec.re);
    if (rng.length < Math.max(1, ((spec.re - spec.rs) * 60 / barSec) * 0.6)) continue;
    let hi = -Infinity, lo = Infinity;
    for (const [i] of rng) { hi = Math.max(hi, bars[i][2]); lo = Math.min(lo, bars[i][3]); }
    const rOpen = bars[rng[0][0]][1], rClose = bars[rng[rng.length - 1][0]][4];
    const after = arr.filter(([, m]) => m >= spec.re && m < spec.we);
    if (!after.length) continue;
    const tdir = spec.daily ? trendFor(d) : 0;
    if (spec.daily && !tdir) continue;
    let dir = 0, entry = 0, startK = 0;
    if (spec.mode === 'candle') {
      dir = rClose > rOpen ? 1 : rClose < rOpen ? -1 : 0;
      entry = rClose; startK = 0;
    } else {
      for (let k2 = 0; k2 < after.length; k2++) {
        const c = bars[after[k2][0]][4];
        if (c > hi) { dir = 1; entry = c; startK = k2 + 1; break; }
        if (c < lo) { dir = -1; entry = c; startK = k2 + 1; break; }
      }
    }
    if (!dir || (spec.daily && dir !== tdir)) continue;
    const stop = spec.stop === 'mid' ? (hi + lo) / 2 : dir === 1 ? lo : hi;
    const risk = (entry - stop) * dir;
    if (!(risk >= MIN_RISK)) continue;
    const target = spec.tp ? entry + dir * spec.tp * risk : null;
    let exit = null;
    for (let k2 = startK; k2 < after.length; k2++) {
      const b = bars[after[k2][0]];
      const hitStop = dir === 1 ? b[3] <= stop : b[2] >= stop;
      const hitTp = target !== null && (dir === 1 ? b[2] >= target : b[3] <= target);
      if (hitStop) { exit = stop; break; } // stop first if both (conservative)
      if (hitTp) { exit = target; break; }
    }
    if (exit === null) exit = bars[after[after.length - 1][0]][4];
    const pnl = (exit - entry) * dir - COST;
    trades.push({ t: bars[after[0][0]][0], R: pnl / risk, pnl, risk });
  }
  return trades;
}

// Intraday momentum: sign of (prev-day close at refMin → today's signal end) picks direction for [tradeStart, tradeEnd).
// R is measured against a nominal stop = signal-window high-low range (the trade also uses it as a hard stop).
function runMomentum(spec) {
  const trades = []; let prevRef = null;
  for (const { d, arr } of days(0)) {
    const at = (m) => { let best = null; for (const [i, mm] of arr) if (mm <= m) best = i; return best; };
    const refI = at(spec.refMin);
    const sig = arr.filter(([, m]) => m >= spec.sigStart && m < spec.sigEnd);
    const tr = arr.filter(([, m]) => m >= spec.tStart && m < spec.tEnd);
    if (sig.length && tr.length && prevRef !== null) {
      const sigClose = bars[sig[sig.length - 1][0]][4];
      const ret = sigClose - prevRef;
      let dir = ret > 0 ? 1 : ret < 0 ? -1 : 0;
      if (spec.daily) { const td = trendFor(d); if (td !== dir) dir = 0; }
      let hi = -Infinity, lo = Infinity;
      for (const [i] of sig) { hi = Math.max(hi, bars[i][2]); lo = Math.min(lo, bars[i][3]); }
      const risk = Math.max(hi - lo, MIN_RISK);
      if (dir) {
        const entry = bars[tr[0][0]][1];
        const stop = entry - dir * risk;
        let exit = null;
        for (const [i] of tr) { const b = bars[i]; if (dir === 1 ? b[3] <= stop : b[2] >= stop) { exit = stop; break; } }
        if (exit === null) exit = bars[tr[tr.length - 1][0]][4];
        const pnl = (exit - entry) * dir - COST;
        trades.push({ t: bars[tr[0][0]][0], R: pnl / risk, pnl, risk });
      }
    }
    if (refI !== null) prevRef = bars[refI][4];
  }
  return trades;
}

function stats(tr) {
  const n = tr.length; if (!n) return { n: 0, win: 0, R: 0, pf: 0, dd: 0, pnl: 0 };
  let R = 0, peak = 0, dd = 0, gp = 0, gl = 0, w = 0, pnl = 0;
  for (const x of tr) { R += x.R; pnl += x.pnl; peak = Math.max(peak, R); dd = Math.min(dd, R - peak); if (x.R > 0) { w++; gp += x.R; } else gl -= x.R; }
  return { n, win: Math.round((w / n) * 100), R: +R.toFixed(2), pf: +(gl ? gp / gl : 99).toFixed(2), dd: +dd.toFixed(2), pnl: +pnl.toFixed(1) };
}

const rows = [];
function add(family, name, tr) {
  const a = tr.filter((x) => x.t < split), b = tr.filter((x) => x.t >= split);
  const avgRisk = tr.length ? tr.reduce((s, x) => s + x.risk, 0) / tr.length : 0;
  rows.push({ family, name, all: stats(tr), train: stats(a), test: stats(b), avgRisk });
}

const oneMin = barSec === 60;
const rangeLens = oneMin ? [5, 15, 30] : [15, 30, 60];
// ORB at three opens: London 3:00, COMEX 8:20, NY stocks 9:30 (ET)
const opens = [{ n: 'London 3:00', o: 180, we: 480 }, { n: 'COMEX 8:20', o: 500, we: 810 }, { n: 'NY 9:30', o: 570, we: 960 }];
for (const op of opens) for (const L of rangeLens) {
  const o = oneMin ? op.o : Math.ceil(op.o / 15) * 15;
  for (const mode of ['break', 'candle']) for (const stop of ['opp', 'mid']) for (const tp of [1, 2, 3, null]) for (const daily of [false, true]) {
    if (mode === 'candle' && stop === 'mid') continue;
    add(`ORB ${op.n}`, `${op.n} | ${L}m range | ${mode} | stop ${stop} | ${tp ? tp + 'R' : 'hold to ' + Math.floor(op.we / 60) + ':' + String(op.we % 60).padStart(2, '0')} | daily ${daily ? 'on' : 'off'}`,
      runBreakout({ shift: 0, rs: o, re: o + L, we: op.we, mode, stop, tp, daily }));
  }
}
// Asian range (19:00 prev → 2:00 or 3:00 ET) broken into London; shift +5h puts 19:00 at minute 0
for (const reH of [2, 3]) for (const weH of [8, 12]) for (const stop of ['opp', 'mid']) for (const tp of [1, 2, null]) for (const daily of [false, true]) {
  add('Asian→London', `Asia 19:00–${reH}:00 | trade till ${weH}:00 | stop ${stop} | ${tp ? tp + 'R' : 'hold'} | daily ${daily ? 'on' : 'off'}`,
    runBreakout({ shift: 300, rs: 0, re: (reH + 5) * 60, we: (weH + 5) * 60, mode: 'break', stop, tp, daily }));
}
// Intraday momentum
const mom = [
  { n: 'COMEX: prev 13:30→8:50 predicts 13:00–13:30', refMin: 810, sigStart: 500, sigEnd: 530, tStart: 780, tEnd: 810 },
  { n: 'NY: prev 16:00→10:00 predicts 15:30–16:00', refMin: 960, sigStart: 570, sigEnd: 600, tStart: 930, tEnd: 960 },
  { n: 'NY: prev 16:00→10:00 predicts 10:00–16:00', refMin: 960, sigStart: 570, sigEnd: 600, tStart: 600, tEnd: 960 },
];
if (!oneMin) for (const m of mom) for (const k3 of ['sigStart', 'sigEnd', 'tStart', 'tEnd']) m[k3] = Math.floor(m[k3] / 15) * 15;
for (const m of mom) for (const daily of [false, true]) add('Momentum', `${m.n} | daily ${daily ? 'on' : 'off'}`, runMomentum({ ...m, daily }));

// Report
const d0 = new Date(bars[0][0] * 1000).toISOString().slice(0, 10), d1 = new Date(lastT * 1000).toISOString().slice(0, 10);
let md = `# Intraday methods on gold — ${oneMin ? '1-minute' : barSec / 60 + '-minute'} bars\n\nData ${d0} → ${d1}. Test = last ${TEST_DAYS} days (not used to choose). Cost $${COST}/oz per trade. Stop checked before target inside a bar.\n\n`;
md += `| Family | Versions | Positive in test | Positive in train AND test |\n|---|---|---|---|\n`;
const fams = [...new Set(rows.map((r) => r.family))];
for (const f of fams) { const rs = rows.filter((r) => r.family === f); md += `| ${f} | ${rs.length} | ${rs.filter((r) => r.test.R > 0).length} | ${rs.filter((r) => r.test.R > 0 && r.train.R > 0).length} |\n`; }
md += `| **All** | ${rows.length} | ${rows.filter((r) => r.test.R > 0).length} | ${rows.filter((r) => r.test.R > 0 && r.train.R > 0).length} |\n\n`;
const fmt = (r) => `| ${r.name} | ${r.all.n} | ${r.all.win}% | ${r.all.pf} | ${r.train.R} (${r.train.n}) | **${r.test.R}** (${r.test.n}, PF ${r.test.pf}) | ${r.all.dd} | $${r.avgRisk.toFixed(2)} |`;
const hdr = `| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |\n|---|---|---|---|---|---|---|---|\n`;
for (const f of fams) {
  const rs = rows.filter((r) => r.family === f).sort((a, b) => b.train.R - a.train.R);
  md += `## ${f}\n\nTop 5 by TRAIN result (what you'd have picked), with how they did in test:\n\n${hdr}${rs.slice(0, 5).map(fmt).join('\n')}\n\n`;
}
const both = rows.filter((r) => r.test.R > 0 && r.train.R > 0).sort((a, b) => Math.min(a.train.R, a.test.R) - Math.min(b.train.R, b.test.R)).reverse();
md += `## Positive in both train and test (best 15 by weaker half)\n\n${hdr}${both.slice(0, 15).map(fmt).join('\n')}\n`;
const out = process.env.OUT || `INTRADAY_BACKTEST${oneMin ? '' : '_' + barSec / 60 + 'm'}.md`;
fs.writeFileSync(out, md);
console.log(md);
