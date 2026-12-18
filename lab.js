// Strategy lab: ~20 well-known strategies on gold, judged by anchored walk-forward.
// Usage: node lab.js [data/xau_15m_clean.csv] [cost]
// Walk-forward: first 12 months = training only. Then 4 folds of 6 months: for each fold, the settings with the best
// result on ALL earlier data (min 10 trades) are traded in that fold. Only those out-of-sample trades are scored.
// Entries at the close of the signal bar; stop checked before target inside a bar (conservative). Cost $/oz per trade.
const fs = require('fs');
const S = require('./sci.js');
const A = require('./asian.js');
const T = require('./turtle.js');
const { clean } = require('./clean.js');

const FILE = process.argv[2] || 'data/xau_15m_clean.csv';
const COST = +(process.argv[3] || 0.4);
const MIN_RISK = 1.0;
const m15 = clean(fs.readFileSync(FILE, 'utf8').trim().split('\n').slice(1).map((l) => l.split(',').map(Number)));

// ---------- time helpers ----------
const hc = new Map();
const ny = (t) => { const hb = t - (t % 3600); let p = hc.get(hb); if (!p) { p = S.nyParts(hb); hc.set(hb, p); } return { date: p.date, wd: p.wd, mins: p.mins + Math.floor((t - hb) / 60) }; };
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const NY = m15.map((b) => ny(b[0]));
const TD = NY.map((n) => (n.mins >= 1080 ? addDays(n.date, 1) : n.date)); // trading day 18:00→18:00
function group(keyFn) { const out = []; let cur = null, ck = null; m15.forEach((x, i) => { const k = keyFn(i); if (k !== ck) { if (cur) out.push(cur); cur = [x[0], x[1], x[2], x[3], x[4], i]; ck = k; } else { cur[2] = Math.max(cur[2], x[2]); cur[3] = Math.min(cur[3], x[3]); cur[4] = x[4]; } }); if (cur) out.push(cur); return out; }
const TF = {
  '15m': m15.map((x, i) => [...x, i]),
  '1h': group((i) => m15[i][0] - (m15[i][0] % 3600)),
  '4h': group((i) => TD[i] + ':' + Math.floor(((NY[i].mins + 360) % 1440) / 240)),
  daily: group((i) => TD[i]),
};
const SEC = { '15m': 900, '1h': 3600, '4h': 14400, daily: 86400 };

// ---------- indicators ----------
const ema = (v, n) => { const a = []; const k = 2 / (n + 1); let e = null; v.forEach((x, i) => { e = e === null ? x : e + k * (x - e); a.push(i >= n - 1 ? e : null); }); return a; };
const sma = (v, n) => { const a = []; let s = 0; v.forEach((x, i) => { s += x; if (i >= n) s -= v[i - n]; a.push(i >= n - 1 ? s / n : null); }); return a; };
const sd = (v, n) => { const m = sma(v, n); return v.map((x, i) => { if (i < n - 1) return null; let s = 0; for (let j = i - n + 1; j <= i; j++) s += (v[j] - m[i]) ** 2; return Math.sqrt(s / n); }); };
const atr = (b, n) => { const tr = b.map((x, i) => (i ? Math.max(x[2] - x[3], Math.abs(x[2] - b[i - 1][4]), Math.abs(x[3] - b[i - 1][4])) : x[2] - x[3])); return sma(tr, n); };
const rsi = (v, n) => { const a = new Array(v.length).fill(null); let g = 0, l = 0; for (let i = 1; i < v.length; i++) { const d = v[i] - v[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0); if (i <= n) { g += up / n; l += dn / n; } else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; } if (i >= n) a[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } return a; };
const hh = (b, i, n) => { let m = -Infinity; for (let j = Math.max(0, i - n); j < i; j++) m = Math.max(m, b[j][2]); return m; };
const ll = (b, i, n) => { let m = Infinity; for (let j = Math.max(0, i - n); j < i; j++) m = Math.min(m, b[j][3]); return m; };
const IND = {};
for (const [k, b] of Object.entries(TF)) { const c = b.map((x) => x[4]); IND[k] = { c, atr14: atr(b, 14), atr20: atr(b, 20), e20: ema(c, 20), e50: ema(c, 50), e200: ema(c, 200), s5: sma(c, 5), s20: sma(c, 20), s200: sma(c, 200), sd20: sd(c, 20), rsi2: rsi(c, 2) }; }
// daily trend known at the start of a trading day: previous daily close vs EMA50
const dl = TF.daily, dE = IND.daily.e50, trendOf = new Map();
for (let i = 1; i < dl.length; i++) if (dE[i - 1] !== null) trendOf.set(TD[dl[i][5]], dl[i - 1][4] > dE[i - 1] ? 1 : -1);
const trendAt = (i15) => trendOf.get(TD[i15]) || 0;

// ---------- generic engine on one timeframe ----------
// cfg.signal(i) → {dir, stop, tp?} when flat; cfg.exit(i, pos) → true to exit at close; cfg.maxBars; cfg.trail(i,pos) → new stop
function engine(tf, cfg) {
  const b = TF[tf], trades = []; let pos = null;
  for (let i = 1; i < b.length; i++) {
    const x = b[i];
    if (pos) {
      let exit = null;
      if (pos.dir === 1 ? x[3] <= pos.stop : x[2] >= pos.stop) exit = pos.stop;
      else if (pos.tp != null && (pos.dir === 1 ? x[2] >= pos.tp : x[3] <= pos.tp)) exit = pos.tp;
      else if ((cfg.exit && cfg.exit(i, pos)) || (cfg.maxBars && i - pos.i >= cfg.maxBars)) exit = x[4];
      if (exit !== null) { trades.push({ t: pos.t, x: x[0] + SEC[tf], R: ((exit - pos.entry) * pos.dir - COST) / pos.risk, risk: pos.risk }); pos = null; continue; }
      if (cfg.trail) { const ns = cfg.trail(i, pos); if (ns !== null && (pos.dir === 1 ? ns > pos.stop : ns < pos.stop)) pos.stop = ns; }
      continue;
    }
    const s = cfg.signal(i); if (!s) continue;
    const entry = x[4], risk = (entry - s.stop) * s.dir;
    if (!(risk >= MIN_RISK)) continue;
    pos = { i, t: x[0] + SEC[tf], dir: s.dir, entry, stop: s.stop, risk, tp: s.tpR ? entry + s.dir * s.tpR * risk : null };
  }
  return trades;
}

// ---------- strategy catalogue ----------
const grid = (o) => Object.entries(o).reduce((acc, [k, vs]) => acc.flatMap((a) => vs.map((v) => ({ ...a, [k]: v }))), [{}]);
const ST = [];
const add = (name, family, params, fn) => ST.push({ name, family, params, fn });

add('Donchian / Turtle-style breakout', 'trend', grid({ tf: ['1h', '4h', 'daily'], N: [20, 55] }), (p) => { const b = TF[p.tf], I = IND[p.tf], xN = Math.round(p.N / 2);
  return engine(p.tf, { signal: (i) => (I.atr20[i] && b[i][4] > hh(b, i, p.N) ? { dir: 1, stop: b[i][4] - 2 * I.atr20[i] } : I.atr20[i] && b[i][4] < ll(b, i, p.N) ? { dir: -1, stop: b[i][4] + 2 * I.atr20[i] } : null),
    exit: (i, s) => (s.dir === 1 ? b[i][4] < ll(b, i, xN) : b[i][4] > hh(b, i, xN)) }); });
add('EMA crossover', 'trend', grid({ tf: ['1h', '4h'], fs: ['20/50', '50/200'] }), (p) => { const I = IND[p.tf], [f, s] = p.fs === '20/50' ? [I.e20, I.e50] : [I.e50, I.e200];
  const cross = (i) => (f[i - 1] !== null && s[i - 1] !== null ? Math.sign(f[i] - s[i]) !== Math.sign(f[i - 1] - s[i - 1]) ? Math.sign(f[i] - s[i]) : 0 : 0);
  return engine(p.tf, { signal: (i) => { const d = cross(i); return d && I.atr20[i] ? { dir: d, stop: I.c[i] - d * 2 * I.atr20[i] } : null; }, exit: (i, pos) => cross(i) === -pos.dir }); });
add('EMA trend pullback', 'trend', grid({ tf: ['1h', '4h'], tpR: [2, 3] }), (p) => { const b = TF[p.tf], I = IND[p.tf];
  return engine(p.tf, { signal: (i) => { if (!I.e50[i] || !I.atr14[i]) return null;
    if (I.e20[i] > I.e50[i] && b[i][4] > I.e50[i] && b[i][3] <= I.e20[i] && b[i][4] > I.e20[i] && b[i][4] > b[i][1]) return { dir: 1, stop: Math.min(b[i][3], b[i - 1][3]) - 0.2 * I.atr14[i], tpR: p.tpR };
    if (I.e20[i] < I.e50[i] && b[i][4] < I.e50[i] && b[i][2] >= I.e20[i] && b[i][4] < I.e20[i] && b[i][4] < b[i][1]) return { dir: -1, stop: Math.max(b[i][2], b[i - 1][2]) + 0.2 * I.atr14[i], tpR: p.tpR };
    return null; }, maxBars: 60 }); });
add('Bollinger squeeze breakout', 'volatility', grid({ tf: ['1h', '4h'], exit: ['2R', 'middle band'] }), (p) => { const I = IND[p.tf], bw = I.sd20.map((s, i) => (s && I.s20[i] ? s / I.s20[i] : null));
  const sq = (i) => { if (bw[i - 1] === null || i < 120) return false; let mn = Infinity; for (let j = i - 100; j < i - 1; j++) if (bw[j] !== null) mn = Math.min(mn, bw[j]); return bw[i - 1] <= mn * 1.05; };
  return engine(p.tf, { signal: (i) => { if (!sq(i)) return null; const up = I.s20[i] + 2 * I.sd20[i], dn = I.s20[i] - 2 * I.sd20[i];
    return I.c[i] > up ? { dir: 1, stop: I.s20[i], tpR: p.exit === '2R' ? 2 : null } : I.c[i] < dn ? { dir: -1, stop: I.s20[i], tpR: p.exit === '2R' ? 2 : null } : null; },
    exit: p.exit === 'middle band' ? (i, pos) => (pos.dir === 1 ? I.c[i] < I.s20[i] : I.c[i] > I.s20[i]) : null, maxBars: 80 }); });
add('Bollinger mean reversion (with SMA200 trend)', 'mean reversion', grid({ tf: ['1h', '4h'], k: [2, 2.5] }), (p) => { const I = IND[p.tf];
  return engine(p.tf, { signal: (i) => { if (!I.s200[i] || !I.atr14[i]) return null; const up = I.s20[i] + p.k * I.sd20[i], dn = I.s20[i] - p.k * I.sd20[i];
    if (I.c[i] < dn && I.c[i] > I.s200[i]) return { dir: 1, stop: I.c[i] - 1.5 * I.atr14[i] }; if (I.c[i] > up && I.c[i] < I.s200[i]) return { dir: -1, stop: I.c[i] + 1.5 * I.atr14[i] }; return null; },
    exit: (i, pos) => (pos.dir === 1 ? I.c[i] >= I.s20[i] : I.c[i] <= I.s20[i]), maxBars: 30 }); });
add('RSI(2) pullback (Connors)', 'mean reversion', grid({ tf: ['1h', '4h', 'daily'], th: [5, 10] }), (p) => { const I = IND[p.tf];
  return engine(p.tf, { signal: (i) => { if (!I.s200[i] || !I.atr14[i] || I.rsi2[i] === null) return null;
    if (I.rsi2[i] < p.th && I.c[i] > I.s200[i]) return { dir: 1, stop: I.c[i] - 2 * I.atr14[i] }; if (I.rsi2[i] > 100 - p.th && I.c[i] < I.s200[i]) return { dir: -1, stop: I.c[i] + 2 * I.atr14[i] }; return null; },
    exit: (i, pos) => (pos.dir === 1 ? I.c[i] > I.s5[i] : I.c[i] < I.s5[i]), maxBars: 20 }); });
add('MACD cross with EMA200 trend', 'trend', grid({ tf: ['1h', '4h'], tpR: [2, null] }), (p) => { const I = IND[p.tf], e12 = ema(I.c, 12), e26 = ema(I.c, 26), m = e12.map((v, i) => (v !== null && e26[i] !== null ? v - e26[i] : null)), sig = ema(m.map((v) => v ?? 0), 9);
  const cross = (i) => (m[i - 1] === null ? 0 : Math.sign(m[i] - sig[i]) !== Math.sign(m[i - 1] - sig[i - 1]) ? Math.sign(m[i] - sig[i]) : 0);
  return engine(p.tf, { signal: (i) => { const d = cross(i); if (!d || !I.e200[i] || !I.atr20[i] || Math.sign(I.c[i] - I.e200[i]) !== d) return null; return { dir: d, stop: I.c[i] - d * 2 * I.atr20[i], tpR: p.tpR }; },
    exit: (i, pos) => cross(i) === -pos.dir }); });
add('Inside-bar breakout', 'volatility', grid({ tf: ['4h', 'daily'], tpR: [1, 2] }), (p) => { const b = TF[p.tf];
  return engine(p.tf, { signal: (i) => { if (i < 2) return null; const m = b[i - 1], o = b[i - 2]; if (!(m[2] < o[2] && m[3] > o[3])) return null;
    if (b[i][4] > m[2]) return { dir: 1, stop: m[3], tpR: p.tpR }; if (b[i][4] < m[3]) return { dir: -1, stop: m[2], tpR: p.tpR }; return null; }, maxBars: 10 }); });
add('NR7 breakout (narrowest day in 7)', 'volatility', grid({ tpR: [1, 2], hold: [1, 3] }), (p) => { const b = TF.daily;
  return engine('daily', { signal: (i) => { if (i < 8) return null; const r = (k) => b[k][2] - b[k][3]; let nr = true; for (let k = i - 7; k < i - 1; k++) if (r(k) <= r(i - 1)) nr = false; if (!nr) return null;
    if (b[i][4] > b[i - 1][2]) return { dir: 1, stop: b[i - 1][3], tpR: p.tpR }; if (b[i][4] < b[i - 1][3]) return { dir: -1, stop: b[i - 1][2], tpR: p.tpR }; return null; }, maxBars: p.hold }); });
add('Supertrend flip', 'trend', grid({ tf: ['1h', '4h'], mult: [2, 3] }), (p) => { const b = TF[p.tf], a = atr(b, 10), st = [], dirA = []; let up = null, dn = null, d = 1;
  for (let i = 0; i < b.length; i++) { if (a[i] === null) { st.push(null); dirA.push(0); continue; } const hl = (b[i][2] + b[i][3]) / 2, bu = hl + p.mult * a[i], bl = hl - p.mult * a[i];
    up = up === null || bu < up || b[i - 1][4] > up ? bu : up; dn = dn === null || bl > dn || b[i - 1][4] < dn ? bl : dn; if (d === 1 && b[i][4] < dn) d = -1; else if (d === -1 && b[i][4] > up) d = 1; st.push(d === 1 ? dn : up); dirA.push(d); }
  return engine(p.tf, { signal: (i) => (dirA[i] && dirA[i - 1] && dirA[i] !== dirA[i - 1] ? { dir: dirA[i], stop: st[i] } : null), trail: (i) => st[i], exit: (i, pos) => dirA[i] === -pos.dir }); });
add('Keltner channel breakout', 'trend', grid({ tf: ['1h', '4h'], k: [1.5, 2] }), (p) => { const I = IND[p.tf];
  return engine(p.tf, { signal: (i) => { if (!I.e20[i] || !I.atr20[i]) return null; if (I.c[i] > I.e20[i] + p.k * I.atr20[i]) return { dir: 1, stop: I.c[i] - 2 * I.atr20[i] }; if (I.c[i] < I.e20[i] - p.k * I.atr20[i]) return { dir: -1, stop: I.c[i] + 2 * I.atr20[i] }; return null; },
    exit: (i, pos) => (pos.dir === 1 ? I.c[i] < I.e20[i] : I.c[i] > I.e20[i]) }); });

// intraday 15m strategies using NY time
function intraday(cfg) { // cfg.signal(i, st) with per-day state; flat at cfg.flatAt (NY minutes) each day
  const b = TF['15m'], I = IND['15m']; let st = null, day = null;
  return engine('15m', { signal: (i) => { if (TD[i] !== day) { day = TD[i]; st = { traded: false }; } if (st.traded) return null; const s = cfg.signal(i, st, b, I); if (s) st.traded = true; return s; },
    exit: (i) => NY[i].mins >= cfg.flatAt - 15 && NY[i].mins < cfg.flatAt + 60 && NY[i].mins >= (cfg.notBefore || 0), maxBars: 96 });
}
// previous trading day high/low per trading day
const pdh = new Map(), pdl = new Map(); for (let i = 1; i < dl.length; i++) { pdh.set(TD[dl[i][5]], dl[i - 1][2]); pdl.set(TD[dl[i][5]], dl[i - 1][3]); }
add('Previous-day high/low breakout', 'session', grid({ daily: [false, true], tpR: [2, 3] }), (p) => intraday({ flatAt: 960, signal: (i, st, b, I) => { const m = NY[i].mins; if (m < 180 || m >= 720 || !I.atr14[i]) return null; const H = pdh.get(TD[i]), L = pdl.get(TD[i]); if (H == null) return null;
  let d = b[i][4] > H ? 1 : b[i][4] < L ? -1 : 0; if (!d || (p.daily && trendAt(i) !== d)) return null; return { dir: d, stop: b[i][4] - d * 2 * I.atr14[i], tpR: p.tpR }; } }));
add('Previous-day high/low false-break fade', 'session', grid({ tpR: [1, 2] }), (p) => intraday({ flatAt: 960, signal: (i, st, b, I) => { const m = NY[i].mins; if (m < 180 || m >= 720) return null; const H = pdh.get(TD[i]), L = pdl.get(TD[i]); if (H == null) return null;
  st.hi = Math.max(st.hi ?? -Infinity, b[i][2]); st.lo = Math.min(st.lo ?? Infinity, b[i][3]);
  if (st.hi > H && b[i][4] < H && b[i][4] < b[i][1]) return { dir: -1, stop: st.hi + 0.3, tpR: p.tpR }; if (st.lo < L && b[i][4] > L && b[i][4] > b[i][1]) return { dir: 1, stop: st.lo - 0.3, tpR: p.tpR }; return null; } }));
add('London-session momentum into NY', 'session', grid({ daily: [false, true], flat: [720, 960] }), (p) => intraday({ flatAt: p.flat, signal: (i, st, b, I) => { const m = NY[i].mins; if (m === 180) st.open = b[i][1]; if (m !== 465 || st.open == null || !I.atr14[i]) return null; // 7:45 bar closes at 8:00
  const d = Math.sign(b[i][4] - st.open); if (!d || (p.daily && trendAt(i) !== d)) return null; return { dir: d, stop: b[i][4] - d * 3 * I.atr14[i] }; } }));
add('NY open first-15m candle (ORB)', 'session', grid({ daily: [false, true] }), (p) => intraday({ flatAt: 960, signal: (i, st, b) => { if (NY[i].mins !== 570) return null; const d = Math.sign(b[i][4] - b[i][1]); if (!d || (p.daily && trendAt(i) !== d)) return null; return { dir: d, stop: d === 1 ? b[i][3] : b[i][2] }; } }));
add('Sunday-open gap fade', 'session', grid({ minGap: [0.5, 1] }), (p) => { const b = TF['15m'], I = IND['15m'];
  return engine('15m', { signal: (i) => { if (NY[i].wd !== 'Sun' || NY[i].mins !== 1080 || i < 1 || !I.atr14[i - 1]) return null; const fri = b[i - 1][4], gap = b[i][1] - fri; if (Math.abs(gap) < p.minGap * I.atr14[i - 1] * 4) return null; const d = -Math.sign(gap);
    const s = { dir: d, stop: b[i][4] - d * Math.abs(gap) }; s.tpR = Math.abs(fri - b[i][4]) / Math.abs(gap); return s.tpR > 0.2 ? s : null; }, maxBars: 36 }); });
// generic session momentum: direction of the move over [from, to) (trading-day clock, 0 = 18:00 ET) → enter at `to`, exit at `exit`
const SM = NY.map((n) => (n.mins + 360) % 1440);
function sessMom(p) { const b = TF['15m'], I = IND['15m']; let day = null, st = null;
  return engine('15m', { signal: (i) => { if (TD[i] !== day) { day = TD[i]; st = {}; } const m = SM[i];
      if (m === p.from) st.open = b[i][1]; if (m !== p.to - 15 || st.open == null || st.done || !I.atr14[i]) return null; st.done = true;
      const d = Math.sign(b[i][4] - st.open); if (!d || (p.daily && trendAt(i) !== d)) return null; return { dir: d, stop: b[i][4] - d * p.stopAtr * I.atr14[i] }; },
    exit: (i) => SM[i] >= p.exit - 15, maxBars: 96 }); }
const tdm = (h, mm = 0) => ((h * 60 + mm + 360) % 1440); // ET clock → trading-day minutes
add('Session momentum: Asia → London (19:00-3:00 move, hold 3:00 to exit)', 'session', grid({ daily: [false, true], exit: [tdm(8), tdm(12)], stopAtr: [3] }), (p) => sessMom({ ...p, from: tdm(19), to: tdm(3) }));
add('Session momentum: London → NY (3:00-8:00 move, hold 8:00 to exit)', 'session', grid({ daily: [false, true], exit: [tdm(12), tdm(16)], stopAtr: [3] }), (p) => sessMom({ ...p, from: tdm(3), to: tdm(8) }));
add('Session momentum: NY AM → PM (9:30-12:00 move, hold 12:00 to exit)', 'session', grid({ daily: [false, true], exit: [tdm(15), tdm(16, 30)], stopAtr: [3] }), (p) => sessMom({ ...p, from: tdm(9, 30), to: tdm(12) }));
add('Session momentum: NY open → close (8:30-10:00 move, hold 10:00 to exit)', 'session', grid({ daily: [false, true], exit: [tdm(13, 30), tdm(16)], stopAtr: [3] }), (p) => sessMom({ ...p, from: tdm(8, 30), to: tdm(10) }));
// live strategies, fixed settings
add('LIVE: ICC (Sci rules)', 'live', [{}], () => S.run(m15, { n1h: 3, n4h: 2, n15: 2, align4h: false, dailyTrend: true, session: [180, 720], tpMode: 3, minRR: 1, cost: COST }).map((x) => ({ t: x.t, x: x.exitT, R: x.R, risk: x.risk })));
add('LIVE: Asian range breakout', 'live', [{}], () => A.run(m15, { cost: COST }).trades.map((x) => ({ t: x.t, x: x.exitT, R: x.R, risk: x.risk })));
add('LIVE: Turtle 4h', 'live', [{}], () => T.run(m15, { cost: COST }).trades.map((x) => ({ t: x.t, x: x.exitT, R: x.R, risk: x.risk })));

// ---------- walk-forward ----------
const t0 = m15[0][0], tEnd = m15[m15.length - 1][0] + 900, MON = 30.44 * 86400;
const folds = [12, 18, 24, 30].map((mo, k, arr) => [t0 + mo * MON, k + 1 < arr.length ? t0 + arr[k + 1] * MON : tEnd]);
const pstr = (p) => Object.entries(p).map(([k, v]) => `${k}=${v ?? 'none'}`).join(' ') || 'fixed';
const sumR = (tr) => tr.reduce((s, x) => s + x.R, 0);
function dd(tr) { let e = 0, pk = 0, d = 0; for (const x of tr) { e += x.R; pk = Math.max(pk, e); d = Math.min(d, e - pk); } return d; }
const results = [];
for (const s of ST) {
  const runs = s.params.map((p) => ({ p, tr: s.fn(p).sort((a, b) => a.t - b.t) }));
  const oos = [], picks = [], foldR = [];
  for (const [a, b] of folds) {
    let best = null;
    for (const r of runs) { const tr = r.tr.filter((x) => x.t < a); if (tr.length < 10 && s.family !== 'live') continue; const R = sumR(tr); if (!best || R > best.R) best = { R, r }; }
    if (!best) { foldR.push(0); picks.push('—'); continue; }
    const ft = best.r.tr.filter((x) => x.t >= a && x.t < b); oos.push(...ft); foldR.push(+sumR(ft).toFixed(2)); picks.push(pstr(best.r.p));
  }
  const ins = runs.map((r) => ({ p: r.p, R: sumR(r.tr), n: r.tr.length })).sort((x, y) => y.R - x.R)[0];
  const w = oos.filter((x) => x.R > 0), gl = -oos.filter((x) => x.R <= 0).reduce((q, x) => q + x.R, 0);
  results.push({ name: s.name, family: s.family, versions: s.params.length, oos, oosR: +sumR(oos).toFixed(2), n: oos.length, win: oos.length ? Math.round((100 * w.length) / oos.length) : 0,
    pf: gl ? +(w.reduce((q, x) => q + x.R, 0) / gl).toFixed(2) : 0, dd: +dd(oos).toFixed(2), foldR, posFolds: foldR.filter((r) => r > 0).length, picks,
    stress: +oos.reduce((q, x) => q + x.R - COST / x.risk, 0).toFixed(2), best: ins });
}
results.sort((a, b) => b.posFolds - a.posFolds || b.oosR - a.oosR);
const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);
let md = `# Strategy lab — gold, anchored walk-forward\n\nData ${iso(t0)} → ${iso(tEnd)} (weekend bars removed). Out-of-sample: ${iso(folds[0][0])} → ${iso(tEnd)} in 4 six-month folds; settings re-picked before each fold using only earlier data. Cost $${COST}/oz; "2x cost" adds another $${COST}/oz per trade.\n\n`;
md += `| # | Strategy | Type | Versions | OOS trades | Win | OOS R | 2x cost R | PF | Max DD | Folds + | Fold R | Settings picked (last fold) |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|\n`;
results.forEach((r, k) => { md += `| ${k + 1} | ${r.name} | ${r.family} | ${r.versions} | ${r.n} | ${r.win}% | **${r.oosR}** | ${r.stress} | ${r.pf} | ${r.dd} | ${r.posFolds}/4 | ${r.foldR.join(' / ')} | ${r.picks[r.picks.length - 1]} |\n`; });
md += `\nIn-sample best (optimistic, for reference only):\n\n| Strategy | Best settings | Trades | R |\n|---|---|---|---|\n` + results.map((r) => `| ${r.name} | ${pstr(r.best.p)} | ${r.best.n} | ${r.best.R.toFixed(2)} |`).join('\n') + '\n';
fs.writeFileSync(process.env.OUT || 'LAB_RESULTS.md', md);
fs.writeFileSync('lab_oos.json', JSON.stringify(results.map((r) => ({ name: r.name, family: r.family, trades: r.oos.map((x) => [x.t, x.x, +x.R.toFixed(3)]) }))));
console.log(md);
