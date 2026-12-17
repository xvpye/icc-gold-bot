// ICC engine following Sci's course rules (see "ICC Rules from Sci Course" in Obsidian).
//   Structure on 1H (+4H alignment), entry on 15m.
//   Indication: 1H close beyond the last confirmed 1H swing high/low (level K). Leg start S = the opposite swing.
//   Correction: any depth. Watched on 15m: it must print at least one 15m swing against the move.
//   Continuation (entry): 15m close back through that latest 15m counter-swing AND beyond K ("second time around").
//   Stop: beyond the correction extreme. TP1: the 1H indication extreme. Optional runner trailed on 15m structure.
//   Session window and alignment filters are parameters.
// Bars are [timeSec(open), o, h, l, c]. Everything uses only information available at each bar's close.

const HOUR = 3600;

const _nyCache = new Map();
const _fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, hour: '2-digit', minute: '2-digit', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' });
function nyParts(t) {
  const hit = _nyCache.get(t); if (hit) return hit;
  const f = _fmt; if (0) _fmt.x = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, hour: '2-digit', minute: '2-digit', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' });
  const p = Object.fromEntries(f.formatToParts(new Date(t * 1000)).map((x) => [x.type, x.value]));
  const h = +p.hour % 24;
  const r = { h, m: +p.minute, mins: h * 60 + +p.minute, wd: p.weekday, date: `${p.year}-${p.month}-${p.day}` };
  _nyCache.set(t, r);
  return r;
}

// Aggregate bars into buckets. key(t) gives the bucket start.
function aggregate(bars, key, len) {
  const out = [];
  let cur = null;
  for (const b of bars) {
    const k = key(b[0]);
    if (!cur || cur[0] !== k) { if (cur) out.push(cur); cur = [k, b[1], b[2], b[3], b[4]]; }
    else { if (b[2] > cur[2]) cur[2] = b[2]; if (b[3] < cur[3]) cur[3] = b[3]; cur[4] = b[4]; }
  }
  if (cur) out.push(cur);
  return out.map((b) => ({ t: b[0], o: b[1], h: b[2], l: b[3], c: b[4], end: b[0] + len }));
}

// 4H and daily buckets aligned to the 5 PM New York gold day.
function nyAligned(t, hours) {
  const p = nyParts(t);
  const sinceOpen = ((p.h - 17 + 24) % 24) * 60 + p.m; // minutes since 17:00 NY
  const bucketMin = Math.floor(sinceOpen / (hours * 60)) * hours * 60;
  return t - (sinceOpen - bucketMin) * 60 - (t % 60);
}

// Swing pivots with n bars each side; confirmed at the close of bar i+n.
function pivots(bars, n) {
  const out = []; // {type:'H'|'L', price, i, t, conf}
  for (let i = n; i < bars.length - n; i++) {
    let hi = true, lo = true;
    for (let k = 1; k <= n; k++) {
      if (!(bars[i].h > bars[i - k].h && bars[i].h >= bars[i + k].h)) hi = false;
      if (!(bars[i].l < bars[i - k].l && bars[i].l <= bars[i + k].l)) lo = false;
    }
    if (hi) out.push({ type: 'H', price: bars[i].h, i, t: bars[i].t, conf: bars[i + n].end });
    if (lo) out.push({ type: 'L', price: bars[i].l, i, t: bars[i].t, conf: bars[i + n].end });
  }
  return out.sort((a, b) => a.conf - b.conf || a.i - b.i);
}

// Break-of-structure trend per bar: +1 after a close above the last confirmed swing high, -1 after a close below the last swing low.
// Also returns the indication events (breaks) with the level, leg start and bar.
function structure(bars, n) {
  const piv = pivots(bars, n);
  let p = 0, sh = null, sl = null, dir = 0;
  const dirAt = new Array(bars.length).fill(0);
  const events = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    while (p < piv.length && piv[p].conf <= b.end - (b.end - b.t)) { // confirmed before this bar opened
      if (piv[p].type === 'H') sh = piv[p]; else sl = piv[p];
      p++;
    }
    if (sh && b.c > sh.price && sh.used !== true) {
      events.push({ dir: 1, i, end: b.end, level: sh.price, legStart: sl ? sl.price : b.l, ext: b.h });
      sh.used = true; dir = 1;
    } else if (sl && b.c < sl.price && sl.used !== true) {
      events.push({ dir: -1, i, end: b.end, level: sl.price, legStart: sh ? sh.price : b.h, ext: b.l });
      sl.used = true; dir = -1;
    }
    dirAt[i] = dir;
  }
  return { dirAt, events, piv };
}

const DEFAULTS = {
  n1h: 2, n4h: 2, n15: 2,
  align4h: true, // 4H structure must agree (Sci: 4H, 1H, 15m aligned)
  dailyTrend: false, // extra: daily close vs 50-day EMA must agree (not one of Sci's rules)
  session: [8 * 60, 12 * 60], // NY minutes window for entries (null = any time)
  aboveLevel: true, // entry only when price is back beyond the broken 1H level
  minRR: 1.0, // skip if TP1 is less than this many R away
  tpMode: 'tp1', // 'tp1' | 'runner' (50% at TP1, rest trailed on 15m structure) | number (fixed R)
  cost: 0.4, // $ per oz round trip (spread + slippage)
  buffer: 0.2, // $ beyond the correction extreme for the stop
  maxSetupHours: 72, // forget an indication after this long without entry
  entrySec: 900, structSec: 3600, alignSec: 14400, // timeframes: entry bars (input), structure (indication), alignment
  chopN: 24, minER: 0, // choppy-market filter: efficiency ratio of the last chopN structure bars must be >= minER (0 = off)
};

function run(m15, opt = {}) {
  const o = Object.assign({}, DEFAULTS, opt);
  const ES = o.entrySec;
  const h1 = aggregate(m15, (t) => t - (t % o.structSec), o.structSec);
  const h4 = o.alignSec >= 14400 ? aggregate(m15, (t) => nyAligned(t, o.alignSec / 3600), o.alignSec) : aggregate(m15, (t) => t - (t % o.alignSec), o.alignSec);
  // efficiency ratio per structure bar: net move / path over the last chopN bars (1 = clean trend, ~0 = chop)
  const er = h1.map((b, i) => { if (i < o.chopN) return 1; let path = 0; for (let k = i - o.chopN + 1; k <= i; k++) path += Math.abs(h1[k].c - h1[k - 1].c); return path ? Math.abs(b.c - h1[i - o.chopN].c) / path : 0; });
  let erNow = 1;
  const d1 = aggregate(o.dailySource || m15, (t) => nyAligned(t, 24), 24 * HOUR);
  const S1 = structure(h1, o.n1h);
  const S4 = structure(h4, o.n4h);
  const p15 = pivots(m15.map((b) => ({ t: b[0], h: b[2], l: b[3], end: b[0] + ES })), o.n15);
  // daily EMA50 trend known at each daily close
  const dTrend = []; { let e = null; const k = 2 / 51; d1.forEach((b, i) => { e = e === null ? b.c : b.c * k + e * (1 - k); dTrend.push({ end: b.end, dir: i >= 50 ? (b.c > e ? 1 : -1) : 0 }); }); }

  let i1 = 0, i4 = 0, id = 0, ip = 0, ev = 0;
  let dir4 = 0, dirD = 0;
  let setup = null, pos = null;
  const sw15 = { H: [], L: [] }; // confirmed 15m swings
  const trades = [];
  const events = [];

  for (let j = 0; j < m15.length; j++) {
    const [t, , hi, lo, cl] = m15[j];
    const end = t + ES;
    while (i4 < h4.length && h4[i4].end <= end) { dir4 = S4.dirAt[i4]; i4++; }
    while (id < dTrend.length && dTrend[id].end <= end) { dirD = dTrend[id].dir; id++; }
    while (ip < p15.length && p15[ip].conf <= end) { sw15[p15[ip].type].push(p15[ip]); ip++; }
    // new 1H indications that completed by now
    while (i1 < h1.length && h1[i1].end <= end) {
      erNow = er[i1];
      while (ev < S1.events.length && S1.events[ev].i === i1) {
        const e = S1.events[ev++];
        if (!pos) { setup = { dir: e.dir, level: e.level, legStart: e.legStart, ext: e.ext, extT: h1[e.i].t, corr: null, start: e.end }; events.push({ type: 'SETUP', time: e.end, dir: e.dir, level: e.level, legStart: e.legStart, ext: e.ext }); }
      }
      i1++;
    }

    // manage open position
    if (pos) {
      const d = pos.dir;
      const hitStop = d === 1 ? lo <= pos.stop : hi >= pos.stop;
      const hitTp = pos.tp != null && (d === 1 ? hi >= pos.tp : lo <= pos.tp);
      if (hitStop) { close(pos.stop, t, pos.partial ? 'stop after TP1' : 'stop'); }
      else if (hitTp) {
        if (o.tpMode === 'runner' && !pos.partial) {
          pos.partial = true; pos.bank += 0.5 * ((pos.tp - pos.entry) * d); pos.size = 0.5;
          pos.stop = pos.entry; pos.tp = null; // breakeven, trail the rest
        } else close(pos.tp, t, 'target');
      } else if (pos.partial) {
        // trail: exit the runner on a 15m close beyond the latest 15m swing against the trade (formed after entry)
        const sw = d === 1 ? sw15.L : sw15.H;
        const last = sw.length ? sw[sw.length - 1] : null;
        if (last && last.t > pos.t && (d === 1 ? cl < last.price : cl > last.price)) close(cl, t, 'trail');
      }
      if (pos) continue;
    }

    if (!setup) continue;
    const d = setup.dir;
    if (end - setup.start > o.maxSetupHours * HOUR) { setup = null; continue; }
    // invalidation: close beyond the leg start
    if (d === 1 ? cl < setup.legStart : cl > setup.legStart) { setup = null; continue; }
    // track the indication extreme until the pullback begins (first counter swing)
    if (!setup.corr) {
      if (d === 1 ? hi > setup.ext : lo < setup.ext) { setup.ext = d === 1 ? hi : lo; setup.extT = t; }
      const sw = d === 1 ? sw15.H : sw15.L; // a 15m swing high (for buys) after the extreme means the correction has started
      const last = sw.length ? sw[sw.length - 1] : null;
      if (last && last.t >= setup.extT - ES) setup.corr = { ext: d === 1 ? lo : hi, trigger: null };
      else continue;
    }
    // correction running: track its extreme and the latest 15m counter swing (the lower high for buys)
    const c = setup.corr;
    // price pushed to a new extreme instead of correcting: the leg is still running, start over
    if (d === 1 ? hi > setup.ext : lo < setup.ext) { setup.ext = d === 1 ? hi : lo; setup.extT = t; setup.corr = null; continue; }
    if (d === 1 ? lo < c.ext : hi > c.ext) c.ext = d === 1 ? lo : hi;
    const csw = d === 1 ? sw15.H : sw15.L;
    const lastC = csw.length ? csw[csw.length - 1] : null;
    // the counter swing must form after the extreme and sit inside the leg (a lower high for buys)
    if (lastC && lastC.t > setup.extT && (d === 1 ? lastC.price < setup.ext : lastC.price > setup.ext)) c.trigger = lastC.price;
    if (c.trigger == null) continue;
    const broke = d === 1 ? cl > c.trigger : cl < c.trigger;
    if (!broke) continue;
    const beyond = !o.aboveLevel || (d === 1 ? cl > setup.level : cl < setup.level);
    if (!beyond) continue;
    // filters
    const nyp = nyParts(t + ES);
    if (o.session && (nyp.mins < o.session[0] || nyp.mins >= o.session[1])) continue;
    if (o.align4h && dir4 !== d) continue;
    if (o.dailyTrend && dirD !== d) continue;
    if (o.minER > 0 && erNow < o.minER) continue;
    const entry = cl;
    const stop = d === 1 ? c.ext - o.buffer : c.ext + o.buffer;
    const risk = (entry - stop) * d;
    if (!(risk > 0.5)) { setup = null; continue; }
    let tp = setup.ext;
    if (typeof o.tpMode === 'number') tp = entry + d * o.tpMode * risk;
    const rr = (tp - entry) * d / risk;
    if (rr < o.minRR) continue; // maybe later bars give a better price; keep the setup
    pos = { dir: d, entry, stop, tp, risk, t: end, size: 1, bank: 0, partial: false, level: setup.level, ext: setup.ext, dir4, dirD, inSession: true };
    events.push({ type: 'ENTRY', time: end, dir: d, entry, stop, tp, risk });
    setup = null;
  }
  const state = { setup, pos, dir4, dirD, lastEnd: m15.length ? m15[m15.length - 1][0] + ES : 0, er: erNow };
  if (pos && !o.live) close(m15[m15.length - 1][4], m15[m15.length - 1][0], 'open at end');
  trades.state = state;
  trades.events = events;
  return trades;

  function close(px, t, why) {
    const p = pos;
    const pnl = p.bank + p.size * (px - p.entry) * p.dir - o.cost;
    events.push({ type: why === 'target' ? 'TARGET' : why === 'trail' ? 'TRAIL_EXIT' : why === 'open at end' ? 'OPEN' : 'STOP', time: t + ES, dir: p.dir, exit: px, R: pnl / p.risk });
    trades.push({ t: p.t, exitT: t + ES, dir: p.dir, entry: p.entry, stop: p.stop, tp: p.tp, risk: p.risk, exit: px, why, R: pnl / p.risk, usd: pnl });
    pos = null;
  }
}

function stats(tr) {
  const n = tr.length;
  if (!n) return { n: 0, winRate: 0, totalR: 0, avgR: 0, maxDD: 0, pf: 0, worstStreak: 0 };
  let tot = 0, peak = 0, dd = 0, gw = 0, gl = 0, wins = 0, streak = 0, worst = 0;
  for (const x of tr) {
    tot += x.R; peak = Math.max(peak, tot); dd = Math.min(dd, tot - peak);
    if (x.R > 0) { wins++; gw += x.R; streak = 0; } else { gl -= x.R; streak++; worst = Math.max(worst, streak); }
  }
  return { n, winRate: +(100 * wins / n).toFixed(1), totalR: +tot.toFixed(2), avgR: +(tot / n).toFixed(3), maxDD: +dd.toFixed(2), pf: gl ? +(gw / gl).toFixed(2) : 99, worstStreak: worst };
}

module.exports = { run, stats, DEFAULTS, nyParts, aggregate, pivots, structure };
