// Famous strategies on gold: ICT Silver Bullet, RSI(2) mean reversion, VWAP trend / VWAP reversion, Turtle breakout.
// Usage: node famous_bt.js data/xau_15m.csv 365 [cost]   (or data/xau_1m.csv 120 → resampled to 5m)
// Train = all but the last TEST_DAYS; test = last TEST_DAYS. Stop is checked before target inside a bar (conservative).
const fs = require('fs');
const { nyParts } = require('./sci.js');

const file = process.argv[2] || 'data/xau_15m.csv';
const TEST_DAYS = +(process.argv[3] || 365);
const COST = +(process.argv[4] || 0.4);
let bars = fs.readFileSync(file, 'utf8').trim().split('\n').slice(1).map((l) => l.split(',').map(Number));
let barSec = bars[1][0] - bars[0][0];
if (barSec === 60) { bars = resample(bars, 300); barSec = 300; } // 1m → 5m
const lastT = bars[bars.length - 1][0], split = lastT - TEST_DAYS * 86400;

function resample(b, sec) {
  const out = []; let cur = null;
  for (const x of b) { const k = x[0] - (x[0] % sec); if (!cur || cur[0] !== k) { if (cur) out.push(cur); cur = [k, x[1], x[2], x[3], x[4]]; } else { cur[2] = Math.max(cur[2], x[2]); cur[3] = Math.min(cur[3], x[3]); cur[4] = x[4]; } }
  if (cur) out.push(cur); return out;
}
const hc = new Map();
const ny = (t) => { const hb = t - (t % 3600); let p = hc.get(hb); if (!p) { p = nyParts(hb); hc.set(hb, p); } return { date: p.date, mins: p.mins + Math.floor((t - hb) / 60) }; };
const NY = bars.map((b) => ny(b[0]));

// group into bigger bars by key function
function group(b, keyFn) {
  const out = []; let cur = null, ck = null;
  b.forEach((x, i) => { const k = keyFn(x, i); if (k !== ck) { if (cur) out.push(cur); cur = [x[0], x[1], x[2], x[3], x[4]]; ck = k; } else { cur[2] = Math.max(cur[2], x[2]); cur[3] = Math.min(cur[3], x[3]); cur[4] = x[4]; } });
  if (cur) out.push(cur); return out;
}
// trading day = 18:00 ET to 18:00 ET (Globex), labelled by the day it ends
const tradeDay = (i) => { const n = NY[i]; if (n.mins >= 1080) { const d = new Date(n.date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); } return n.date; };
const TD = bars.map((_, i) => tradeDay(i));
const daily = group(bars, (x, i) => TD[i]);
const h1 = group(bars, (x) => x[0] - (x[0] % 3600));
const h4 = group(bars, (x, i) => TD[i] + ':' + Math.floor(((NY[i].mins + 360) % 1440) / 240)); // 4h blocks from 18:00

function atr(b, n) { const a = new Array(b.length).fill(null); let s = 0; const tr = b.map((x, i) => (i ? Math.max(x[2] - x[3], Math.abs(x[2] - b[i - 1][4]), Math.abs(x[3] - b[i - 1][4])) : x[2] - x[3])); for (let i = 0; i < b.length; i++) { s += tr[i]; if (i >= n) s -= tr[i - n]; if (i >= n - 1) a[i] = s / n; } return a; }
function sma(v, n) { const a = new Array(v.length).fill(null); let s = 0; for (let i = 0; i < v.length; i++) { s += v[i]; if (i >= n) s -= v[i - n]; if (i >= n - 1) a[i] = s / n; } return a; }
function ema(v, n) { const a = []; const k = 2 / (n + 1); let e = null; for (let i = 0; i < v.length; i++) { e = e === null ? v[i] : e + k * (v[i] - e); a.push(i >= n - 1 ? e : null); } return a; }
function rsi(v, n) { const a = new Array(v.length).fill(null); let g = 0, l = 0; for (let i = 1; i < v.length; i++) { const d = v[i] - v[i - 1]; const up = Math.max(d, 0), dn = Math.max(-d, 0); if (i <= n) { g += up / n; l += dn / n; if (i === n) a[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; a[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } } return a; }

// daily trend known at the start of each trading day: prior daily close vs EMA50 of daily closes
const dCl = daily.map((d) => d[4]), dE50 = ema(dCl, 50);
const dayLabel = []; { let last = null; bars.forEach((x, i) => { if (TD[i] !== last) { dayLabel.push(TD[i]); last = TD[i]; } }); }
const trendOf = new Map(); for (let i = 1; i < daily.length; i++) if (dE50[i - 1] !== null) trendOf.set(dayLabel[i], dCl[i - 1] > dE50[i - 1] ? 1 : -1);
const trendAtBar = (i) => trendOf.get(TD[i]) || 0;

function stats(tr) {
  const n = tr.length; if (!n) return { n: 0, win: 0, R: 0, pf: 0, dd: 0 };
  let R = 0, peak = 0, dd = 0, gp = 0, gl = 0, w = 0;
  for (const x of tr) { R += x.R; peak = Math.max(peak, R); dd = Math.min(dd, R - peak); if (x.R > 0) { w++; gp += x.R; } else gl -= x.R; }
  return { n, win: Math.round((w / n) * 100), R: +R.toFixed(2), pf: +(gl ? gp / gl : 99).toFixed(2), dd: +dd.toFixed(2) };
}
const rows = [];
function add(family, name, tr) {
  const yrs = {}; for (const x of tr) { const y = new Date(x.t * 1000).toISOString().slice(0, 4); yrs[y] = +((yrs[y] || 0) + x.R).toFixed(2); }
  rows.push({ family, name, all: stats(tr), train: stats(tr.filter((x) => x.t < split)), test: stats(tr.filter((x) => x.t >= split)), yrs, avgRisk: tr.length ? tr.reduce((s, x) => s + x.risk, 0) / tr.length : 0 });
}
const mk = (t, dir, entry, exit, risk) => ({ t, R: ((exit - entry) * dir - COST) / risk, risk });

// ---------- 1. ICT Silver Bullet ----------
function silverBullet({ ws, we, tp, dirMode, cutoff }) {
  const trades = []; let i = 2;
  while (i < bars.length) {
    const m = NY[i].mins;
    if (m < ws || m >= we || NY[i - 2].date !== NY[i].date) { i++; continue; }
    const day = NY[i].date;
    let dir = 0, entry, stop;
    if (bars[i][3] > bars[i - 2][2]) { dir = 1; entry = bars[i][3]; stop = bars[i - 2][3]; }
    else if (bars[i][2] < bars[i - 2][3]) { dir = -1; entry = bars[i][2]; stop = bars[i - 2][2]; }
    if (!dir) { i++; continue; }
    if (dirMode === 'daily' && trendAtBar(i) !== dir) { i++; continue; }
    const risk = (entry - stop) * dir;
    if (risk < 0.5) { i++; continue; }
    const target = entry + dir * tp * risk;
    // wait for the retrace into the gap (limit at the gap edge) before the window ends
    let fill = -1;
    for (let k = i + 1; k < bars.length && NY[k].date === day && NY[k].mins < we; k++) if (dir === 1 ? bars[k][3] <= entry : bars[k][2] >= entry) { fill = k; break; }
    if (fill < 0) { i++; continue; }
    let exit = null, k = fill;
    for (; k < bars.length && NY[k].date === day && NY[k].mins < cutoff; k++) {
      const b = bars[k];
      if (dir === 1 ? b[3] <= stop : b[2] >= stop) { exit = stop; break; }
      if (k > fill && (dir === 1 ? b[2] >= target : b[3] <= target)) { exit = target; break; }
    }
    if (exit === null) exit = bars[Math.min(k, bars.length) - 1][4];
    trades.push(mk(bars[fill][0], dir, entry, exit, risk));
    // one trade per window per day
    while (i < bars.length && NY[i].date === day && NY[i].mins < we) i++;
  }
  return trades;
}
const windows = { 'London 3-4': [180, 240], 'NY AM 10-11': [600, 660], 'NY PM 14-15': [840, 900] };
for (const [wn, [ws, we]] of Object.entries(windows)) for (const tp of [1, 2, 3]) for (const dirMode of ['none', 'daily'])
  add('ICT Silver Bullet', `${wn} | ${tp}R | bias ${dirMode === 'daily' ? 'daily trend' : 'none'}`, silverBullet({ ws, we, tp, dirMode, cutoff: we + 90 }));

// ---------- 2. RSI(2) mean reversion ----------
function rsi2(b, { th, stopAtr, trend, both, maxHold, trendSrc }) {
  const c = b.map((x) => x[4]), r = rsi(c, 2), s5 = sma(c, 5), s200 = sma(c, 200), a = atr(b, 14);
  const trades = []; let pos = null;
  const bi = b === bars ? null : new Map(b.map((x, i) => [x[0], i]));
  for (let i = 201; i < b.length; i++) {
    const x = b[i];
    if (pos) {
      const hitStop = pos.dir === 1 ? x[3] <= pos.stop : x[2] >= pos.stop;
      if (hitStop) { trades.push(mk(pos.t, pos.dir, pos.entry, pos.stop, pos.risk)); pos = null; continue; }
      if ((pos.dir === 1 ? x[4] > s5[i] : x[4] < s5[i]) || i - pos.i >= maxHold) { trades.push(mk(pos.t, pos.dir, pos.entry, x[4], pos.risk)); pos = null; }
      continue;
    }
    if (r[i] === null || a[i] === null) continue;
    const up = x[4] > s200[i] ? 1 : -1;
    let dir = 0;
    if (r[i] < th && up === 1) dir = 1;
    else if (both && r[i] > 100 - th && up === -1) dir = -1;
    if (!dir) continue;
    const risk = stopAtr * a[i];
    pos = { t: x[0], i, dir, entry: x[4], stop: x[4] - dir * risk, risk };
  }
  return trades;
}
// map each bar's first 15m index once for the daily-trend lookups
const firstIdx = new Map(); bars.forEach((x, i) => { if (!firstIdx.has(x[0])) firstIdx.set(x[0], i); });
const tfs = { daily, '4h': h4, '1h': h1 };
for (const [tn, b] of Object.entries(tfs)) for (const th of [5, 10]) for (const stopAtr of [1.5, 3]) for (const both of [false, true]) {
  const trend = tn === 'daily' ? 'sma200' : 'sma200';
  if (tn === 'daily' && b.length < 260) continue;
  add('RSI(2) mean reversion', `${tn} | RSI2 < ${th} | stop ${stopAtr} ATR | ${both ? 'long + short' : 'long only'} | trend ${trend}`, rsi2(b, { th, stopAtr, trend, both, maxHold: tn === 'daily' ? 10 : 20 }));
}

// ---------- 3. VWAP (equal-weight session average: spot gold has no real volume) ----------
function vwapRun({ ss, se, mode, k, daily: useDaily }) {
  const a = atr(bars, 14); const trades = []; let day = null, sum = 0, cnt = 0, pos = null;
  for (let i = 0; i < bars.length; i++) {
    const x = bars[i], m = NY[i].mins;
    if (TD[i] !== day) { day = TD[i]; sum = 0; cnt = 0; if (pos) { trades.push(mk(pos.t, pos.dir, pos.entry, bars[i - 1][4], pos.risk)); pos = null; } }
    sum += (x[2] + x[3] + x[4]) / 3; cnt++;
    const v = sum / cnt, inS = m >= ss && m < se, lastBar = inS && m + barSec / 60 >= se;
    if (pos) {
      const hit = pos.stop !== null && (pos.dir === 1 ? x[3] <= pos.stop : x[2] >= pos.stop);
      if (hit) { trades.push(mk(pos.t, pos.dir, pos.entry, pos.stop, pos.risk)); pos = null; }
      else if (!inS || lastBar) { trades.push(mk(pos.t, pos.dir, pos.entry, x[4], pos.risk)); pos = null; continue; }
      else if (mode === 'trend' && Math.sign(x[4] - v) === -pos.dir) { trades.push(mk(pos.t, pos.dir, pos.entry, x[4], pos.risk)); pos = null; }
      else if (mode === 'revert' && (pos.dir === 1 ? x[4] >= v : x[4] <= v)) { trades.push(mk(pos.t, pos.dir, pos.entry, x[4], pos.risk)); pos = null; continue; }
    }
    if (pos || !inS || lastBar || a[i] === null || cnt < 4) continue;
    const td = trendAtBar(i);
    if (mode === 'trend') {
      const dir = Math.sign(x[4] - v); if (!dir || (useDaily && dir !== td)) continue;
      pos = { t: x[0], dir, entry: x[4], stop: null, risk: a[i] };
    } else {
      const dist = (x[4] - v) / a[i]; let dir = 0;
      if (dist > k) dir = -1; else if (dist < -k) dir = 1;
      if (!dir || (useDaily && dir !== td)) continue;
      const risk = a[i] * 1.5; pos = { t: x[0], dir, entry: x[4], stop: x[4] - dir * risk, risk };
    }
  }
  return trades;
}
const sessions = { 'NY 9:30-16': [570, 960], 'COMEX 8:20-13:30': [500, 810], 'London+NY 3-12': [180, 720] };
for (const [sn, [ss, se]] of Object.entries(sessions)) for (const d of [false, true]) {
  add('VWAP trend', `${sn} | daily filter ${d ? 'on' : 'off'} (R = 1 ATR)`, vwapRun({ ss, se, mode: 'trend', daily: d }));
  for (const k of [2, 3]) add('VWAP reversion', `${sn} | fade ${k} ATR from VWAP | daily filter ${d ? 'on' : 'off'}`, vwapRun({ ss, se, mode: 'revert', k, daily: d }));
}

// ---------- 4. Turtle breakout ----------
function turtle(b, { entryN, exitN }) {
  const a = atr(b, 20); const trades = []; let pos = null;
  for (let i = entryN + 1; i < b.length; i++) {
    const x = b[i];
    let hh = -Infinity, ll = Infinity, xh = -Infinity, xl = Infinity;
    for (let j = i - entryN; j < i; j++) { hh = Math.max(hh, b[j][2]); ll = Math.min(ll, b[j][3]); }
    for (let j = Math.max(0, i - exitN); j < i; j++) { xh = Math.max(xh, b[j][2]); xl = Math.min(xl, b[j][3]); }
    if (pos) {
      if (pos.dir === 1 ? x[3] <= pos.stop : x[2] >= pos.stop) { trades.push(mk(pos.t, pos.dir, pos.entry, pos.stop, pos.risk)); pos = null; continue; }
      if (pos.dir === 1 ? x[3] < xl : x[2] > xh) { trades.push(mk(pos.t, pos.dir, pos.entry, pos.dir === 1 ? Math.min(xl, x[1]) : Math.max(xh, x[1]), pos.risk)); pos = null; }
      continue;
    }
    if (a[i - 1] === null) continue;
    let dir = 0, entry;
    if (x[2] > hh) { dir = 1; entry = Math.max(hh, x[1]); } else if (x[3] < ll) { dir = -1; entry = Math.min(ll, x[1]); }
    if (!dir) continue;
    const risk = 2 * a[i - 1];
    pos = { t: x[0], dir, entry, stop: entry - dir * risk, risk };
    if (dir === 1 ? x[3] <= pos.stop : x[2] >= pos.stop) { trades.push(mk(pos.t, dir, entry, pos.stop, risk)); pos = null; }
  }
  if (pos) trades.push(mk(pos.t, pos.dir, pos.entry, b[b.length - 1][4], pos.risk));
  return trades;
}
for (const [tn, b] of Object.entries(tfs)) for (const [en, ex] of [[20, 10], [55, 20]]) add('Turtle breakout', `${tn} bars | ${en}-bar breakout, ${ex}-bar exit, 2N stop`, turtle(b, { entryN: en, exitN: ex }));

// ---------- report ----------
const d0 = new Date(bars[0][0] * 1000).toISOString().slice(0, 10), d1 = new Date(lastT * 1000).toISOString().slice(0, 10);
let md = `# Famous strategies on gold (${barSec / 60}-minute base bars)\n\nData ${d0} → ${d1}. Test = last ${TEST_DAYS} days. Cost $${COST}/oz per trade.\n\n| Family | Versions | Positive in test | Positive in train AND test |\n|---|---|---|---|\n`;
const fams = [...new Set(rows.map((r) => r.family))];
for (const f of fams) { const rs = rows.filter((r) => r.family === f); md += `| ${f} | ${rs.length} | ${rs.filter((r) => r.test.R > 0).length} | ${rs.filter((r) => r.test.R > 0 && r.train.R > 0).length} |\n`; }
const hdr = `| Version | Trades | Win | PF | Train R (n) | Test R (n) | By year | Max DD | Avg risk |\n|---|---|---|---|---|---|---|---|---|\n`;
const fmt = (r) => `| ${r.name} | ${r.all.n} | ${r.all.win}% | ${r.all.pf} | ${r.train.R} (${r.train.n}) | **${r.test.R}** (${r.test.n}) | ${Object.entries(r.yrs).map(([y, v]) => `${y}: ${v}`).join(', ')} | ${r.all.dd} | $${r.avgRisk.toFixed(2)} |`;
for (const f of fams) md += `\n## ${f}\n\nTop 4 by TRAIN:\n\n${hdr}${rows.filter((r) => r.family === f).sort((a, b) => b.train.R - a.train.R).slice(0, 4).map(fmt).join('\n')}\n`;
const both = rows.filter((r) => r.test.R > 0 && r.train.R > 0 && r.all.n >= 20).sort((a, b) => Math.min(b.train.R, b.test.R) - Math.min(a.train.R, a.test.R));
md += `\n## Positive in train AND test (20+ trades)\n\n${hdr}${both.slice(0, 12).map(fmt).join('\n')}\n`;
if (process.env.OUT) fs.writeFileSync(process.env.OUT, md);
console.log(md);
