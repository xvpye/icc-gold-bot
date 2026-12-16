// ICC engine: Indication -> Correction -> Continuation
// Bias from a higher timeframe (default 4H), entries on a lower timeframe (default 1H).
// Works in Node (require) and in the browser (window.ICC).
// Bars are arrays: [openTimeSeconds, open, high, low, close], oldest first, CLOSED bars only.
(function (root) {
  'use strict';

  const DEFAULTS = {
    htfSec: 4 * 3600, // bias timeframe length in seconds
    ltfSec: 3600, // entry timeframe length in seconds
    htfPivot: 3, // bars each side for a higher-timeframe swing
    ltfPivot: 2, // bars each side for an entry-timeframe swing
    zonePct: 0.5, // correction must retrace this much of the leg
    rr: 2, // target, in multiples of risk
  };

  function run(htf, ltf, options) {
    const o = Object.assign({}, DEFAULTS, options || {});
    const N = o.htfPivot;
    const n = o.ltfPivot;

    const ev = [];
    htf.forEach((b, i) => ev.push({ tc: b[0] + o.htfSec, k: 'H', i }));
    ltf.forEach((b, i) => ev.push({ tc: b[0] + o.ltfSec, k: 'L', i }));
    ev.sort((a, b) => a.tc - b.tc || (a.k === 'H' ? -1 : 1));

    // higher-timeframe structure
    let sh = null; // last confirmed swing high {p, t}
    let sl = null; // last confirmed swing low {p, t}
    let shUsed = false;
    let slUsed = false;

    // setup state
    const s = {
      bias: 0, // -1 sell setup, 1 buy setup, 0 none
      leg: null, // leg start (invalidation level)
      ext: null, // indication extreme (lowest low for sells, highest high for buys)
      extTime: null,
      zone: false, // correction reached the zone
      corr: null, // correction extreme since the zone was reached
      swing: null, // latest entry-timeframe swing in the trend direction (trigger level)
      armed: false,
      trade: null, // {dir, entry, stop, target, time, risk}
      indicationTime: null,
    };
    const events = [];
    const swingsH = [];

    const emit = (type, t, extra) => events.push(Object.assign({ type, time: t, bias: s.bias }, extra));
    const zoneLevel = () =>
      s.bias === -1 ? s.ext + o.zonePct * (s.leg - s.ext) : s.bias === 1 ? s.ext - o.zonePct * (s.ext - s.leg) : null;

    for (const e of ev) {
      if (e.k === 'H') {
        const i = e.i;
        const b = htf[i];
        const p = i - N;
        if (p >= N) {
          const P = htf[p];
          let isH = true;
          let isL = true;
          for (let j = p - N; j <= p + N; j++) {
            if (j === p) continue;
            if (j < p) {
              if (htf[j][2] >= P[2]) isH = false;
              if (htf[j][3] <= P[3]) isL = false;
            } else {
              if (htf[j][2] > P[2]) isH = false;
              if (htf[j][3] < P[3]) isL = false;
            }
          }
          if (isH) { sh = { p: P[2], t: P[0] }; shUsed = false; swingsH.push({ type: 'H', price: P[2], time: P[0] }); }
          if (isL) { sl = { p: P[3], t: P[0] }; slUsed = false; swingsH.push({ type: 'L', price: P[3], time: P[0] }); }
        }
        let dir = 0;
        if (sl && !slUsed && b[4] < sl.p) dir = -1;
        else if (sh && !shUsed && b[4] > sh.p) dir = 1;
        if (dir !== 0) {
          const broken = dir === -1 ? sl.p : sh.p;
          if (dir === -1) slUsed = true; else shUsed = true;
          s.bias = dir;
          s.leg = dir === -1 ? (sh ? sh.p : b[2]) : (sl ? sl.p : b[3]);
          s.ext = dir === -1 ? b[3] : b[2];
          s.extTime = b[0];
          s.zone = false; s.corr = null; s.swing = null; s.armed = false;
          s.indicationTime = e.tc;
          emit('INDICATION', e.tc, { broken, leg: s.leg, ext: s.ext, zoneLevel: zoneLevel(), close: b[4] });
        }
        continue;
      }

      // entry timeframe bar
      const i = e.i;
      const b = ltf[i];
      const [t, , hi, lo, cl] = b;

      // manage an open trade first
      if (s.trade && t >= s.trade.time) {
        const tr = s.trade;
        const hitStop = tr.dir === -1 ? hi >= tr.stop : lo <= tr.stop;
        const hitTarget = tr.dir === -1 ? lo <= tr.target : hi >= tr.target;
        if (hitStop || hitTarget) {
          emit(hitStop ? 'STOPPED' : 'TARGET_HIT', e.tc, { bias: tr.dir, trade: Object.assign({}, tr), price: hitStop ? tr.stop : tr.target });
          s.trade = null;
        }
      }

      if (s.bias === 0) continue;
      const d = s.bias;

      // new extreme in the trend direction resets the correction
      if (d === -1 ? lo < s.ext : hi > s.ext) {
        s.ext = d === -1 ? lo : hi;
        s.extTime = t;
        s.zone = false; s.corr = null; s.swing = null; s.armed = false;
      }

      // entry-timeframe swing in the trend direction, confirmed n bars later, formed after the extreme
      const p = i - n;
      if (p >= n && ltf[p][0] > s.extTime) {
        const P = ltf[p];
        let ok = true;
        for (let j = p - n; j <= p + n; j++) {
          if (j === p) continue;
          if (d === -1) { if (j < p ? ltf[j][3] <= P[3] : ltf[j][3] < P[3]) ok = false; }
          else { if (j < p ? ltf[j][2] >= P[2] : ltf[j][2] > P[2]) ok = false; }
        }
        if (ok) s.swing = d === -1 ? P[3] : P[2];
      }

      // correction reaches the zone
      if (!s.zone && (d === -1 ? hi - s.ext >= o.zonePct * (s.leg - s.ext) : s.ext - lo >= o.zonePct * (s.ext - s.leg))) {
        s.zone = true;
        emit('ZONE', e.tc, { zoneLevel: zoneLevel(), price: cl, swing: s.swing, leg: s.leg, ext: s.ext });
      }
      if (s.zone) s.corr = s.corr === null ? (d === -1 ? hi : lo) : d === -1 ? Math.max(s.corr, hi) : Math.min(s.corr, lo);

      // continuation trigger
      if (s.zone && !s.armed && s.swing !== null && (d === -1 ? cl < s.swing : cl > s.swing)) {
        const stop = s.corr;
        const risk = Math.abs(stop - cl);
        if (risk > 0 && (d === -1 ? stop > cl : stop < cl)) {
          s.armed = true;
          const target = cl + d * o.rr * risk;
          const trade = { dir: d, entry: cl, stop, target, risk, time: e.tc };
          // optional filter (used by the backtest to test session / trend / risk filters)
          if (o.filter && !o.filter(trade, i, ltf)) {
            emit('FILTERED', e.tc, { trade });
          } else {
            if (!s.trade) s.trade = trade;
            emit('TRIGGER', e.tc, { trade, swing: s.swing });
          }
        }
      }

      // correction keeps going past its own extreme -> trigger is void until a new one forms
      if (s.armed && (d === -1 ? cl > s.corr : cl < s.corr)) s.armed = false;

      // invalidation: close beyond the leg start
      if (d === -1 ? cl > s.leg : cl < s.leg) {
        emit('INVALIDATED', e.tc, { leg: s.leg, close: cl });
        s.bias = 0; s.armed = false; s.zone = false;
      }
    }

    return {
      state: {
        bias: s.bias,
        leg: s.leg,
        ext: s.ext,
        zoneLevel: zoneLevel(),
        zoneReached: s.zone,
        correctionExtreme: s.corr,
        triggerLevel: s.swing,
        armed: s.armed,
        openTrade: s.trade,
        indicationTime: s.indicationTime,
      },
      events,
      swings: swingsH,
    };
  }

  function describe(ev, symbol, fmt) {
    const f = fmt || ((x) => (x == null ? '-' : Number(x).toFixed(2)));
    const side = ev.bias === -1 ? 'SELL' : ev.bias === 1 ? 'BUY' : '';
    switch (ev.type) {
      case 'INDICATION':
        return { title: `${symbol} ICC: new 4H ${side} indication`, body: `4H closed ${f(ev.close)} beyond ${f(ev.broken)}. Wait for a 1H pullback to ${f(ev.zoneLevel)} (50%). Invalid beyond ${f(ev.leg)}.` };
      case 'ZONE':
        return { title: `${symbol} ICC: price in 50% zone (${side.toLowerCase()} setup)`, body: `Price ${f(ev.price)} reached ${f(ev.zoneLevel)}. Entry = 1H close ${ev.bias === -1 ? 'below' : 'above'} the bounce's latest swing${ev.swing != null ? ` (now ${f(ev.swing)})` : ''}. Invalid beyond ${f(ev.leg)}.` };
      case 'TRIGGER':
        return { title: `${symbol} ICC ${side} TRIGGER`, body: `Entry ${f(ev.trade.entry)} | Stop ${f(ev.trade.stop)} | 2R target ${f(ev.trade.target)} (risk ${f(ev.trade.risk)})` };
      case 'TARGET_HIT':
        return { title: `${symbol} ICC: 2R target hit`, body: `${ev.trade.dir === -1 ? 'Sell' : 'Buy'} from ${f(ev.trade.entry)} reached ${f(ev.trade.target)}.` };
      case 'STOPPED':
        return { title: `${symbol} ICC: stop hit`, body: `${ev.trade.dir === -1 ? 'Sell' : 'Buy'} from ${f(ev.trade.entry)} stopped at ${f(ev.trade.stop)}.` };
      case 'INVALIDATED':
        return { title: `${symbol} ICC: setup invalidated`, body: `1H closed ${f(ev.close)} beyond ${f(ev.leg)}. Wait for a new 4H indication.` };
      default:
        return { title: `${symbol} ICC: ${ev.type}`, body: '' };
    }
  }

  const api = { run, describe, DEFAULTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ICC = api;
})(typeof self !== 'undefined' ? self : this);
