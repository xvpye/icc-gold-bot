// Places the gold bot's signals as real orders on Kalshi perpetual futures (GOLDPERP), through Kalshi's Perps API.
// Off unless the GitHub variable AUTO_TRADE is "on". Every order is checked first:
//   • only the setups in AUTO_STRATEGIES (default: icc) are traded, and ICC only with the daily trend
//   • only one bot position at a time (Kalshi nets everything on one ticker into one position)
//   • MAX_DAILY_LOSS: no new trades once today's account equity (New York day) is down that many dollars
//   • signal must be fresh (SIGNAL_MAX_AGE_MIN), entry uses a limit price (KALSHI_SLIPPAGE_PCT) so it can't fill far away
//   • right after a fill, a stop-loss (and take-profit if the strategy has one) is placed on Kalshi itself;
//     if that fails, the position is closed straight away so it never sits unprotected
// Run `node kalshi.js check` to test the connection without placing anything.
'use strict';
const crypto = require('crypto');

const env = (k, d) => (process.env[k] && process.env[k].trim()) || d;
const K = {
  on: env('AUTO_TRADE', 'off').toLowerCase() === 'on',
  base: env('KALSHI_ENV', 'live') === 'demo' ? 'https://external-api.demo.kalshi.co' : 'https://external-api.kalshi.com',
  keyId: env('KALSHI_API_KEY_ID'),
  pem: (process.env.KALSHI_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim(),
  ticker: env('KALSHI_TICKER', 'KXGOLDPERP'),
  maxDailyLoss: +env('MAX_DAILY_LOSS', '0'),
  slipPct: +env('KALSHI_SLIPPAGE_PCT', '0.3'),
  maxAgeMin: +env('SIGNAL_MAX_AGE_MIN', '20'),
  accountSize: +env('ACCOUNT_SIZE', '0'),
  riskPct: +env('RISK_PCT', '1'),
  maxLev: +env('MAX_LEVERAGE', '5'),
  // which setups may place real trades; the others stay alert-only
  strategies: env('AUTO_STRATEGIES', 'icc').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean),
};
const PREFIX = '/trade-api/v2';
const f2 = (x) => Number(x).toFixed(2);

function sign(ts, method, path) {
  const key = crypto.createPrivateKey(K.pem);
  const msg = Buffer.from(ts + method + path);
  const sig = key.asymmetricKeyType === 'ed25519'
    ? crypto.sign(null, msg, key)
    : crypto.sign('sha256', msg, { key, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST });
  return sig.toString('base64');
}

// Reads are retried when the connection drops. Orders are never blindly resent: see sendOrder.
async function api(method, p, body) {
  for (let n = 1; ; n++) {
    try { return await call1(method, p, body); } catch (err) {
      if (method !== 'GET' || n >= 4 || (err.status && err.status < 500)) throw err;
      await new Promise((r) => setTimeout(r, 700 * n));
    }
  }
}
async function call1(method, p, body) {
  const path = PREFIX + p;
  const ts = String(Date.now());
  const headers = { 'KALSHI-ACCESS-KEY': K.keyId, 'KALSHI-ACCESS-TIMESTAMP': ts, 'KALSHI-ACCESS-SIGNATURE': sign(ts, method, path.split('?')[0]) };
  if (body) headers['content-type'] = 'application/json';
  const r = await fetch(K.base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let j; try { j = text ? JSON.parse(text) : {}; } catch (e) { j = { raw: text }; }
  if (!r.ok) { const err = new Error(`Kalshi ${method} ${p} → ${r.status}: ${(j.error && (j.error.message || j.error.code)) || j.message || text.slice(0, 200)}`); err.status = r.status; throw err; }
  return j;
}

let market = null;
async function getMarket() {
  if (market) return market;
  try {
    const j = await api('GET', `/margin/markets/${K.ticker}`);
    market = j.market || j;
  } catch (e) {
    if (e.status !== 404) throw e;
    const all = (await api('GET', '/margin/markets')).markets || [];
    const gold = all.filter((m) => /GOLD|XAU/i.test(`${m.ticker} ${m.underlying_ticker} ${m.title}`)).map((m) => m.ticker);
    throw new Error(`Kalshi has no market "${K.ticker}". Gold markets found: ${gold.join(', ') || 'none'}. Set the KALSHI_TICKER variable.`);
  }
  if (market.status && market.status !== 'active') throw new Error(`Kalshi ${K.ticker} is ${market.status}, not active.`);
  return market;
}

// gold $/oz → Kalshi price per contract, rounded to the tick
function toPx(m, gold, roundUp) {
  const per = gold * +m.underlying_multiplier * +m.contract_size;
  const tick = +m.tick_size || 0.01;
  const n = roundUp ? Math.ceil(per / tick - 1e-9) : Math.floor(per / tick + 1e-9);
  const dec = Math.max(2, Math.min(4, (String(m.tick_size).split('.')[1] || '').replace(/0+$/, '').length));
  return (n * tick).toFixed(dec);
}
// ounces → contract count string (2 decimals if fractional trading, whole contracts otherwise), rounded down
function toCount(m, oz) {
  const c = oz / (+m.contract_size * +m.underlying_multiplier || 1);
  const v = m.fractional_trading_enabled ? Math.floor(c * 100 + 1e-9) / 100 : Math.floor(c + 1e-9);
  return v >= (+m.minimum_quantity || 0.01) && v > 0 ? v.toFixed(2) : null;
}

async function equity() {
  const j = await api('GET', '/margin/balance');
  const b = (j.subaccount_balances || []).find((x) => +x.subaccount === 0) || (j.subaccount_balances || [])[0];
  const v = b ? +b.account_equity : NaN;
  if (!(v > 0)) throw new Error('Kalshi did not return an account equity, so the daily loss limit cannot be checked.');
  return v;
}
async function position() {
  // Read every page, keep only this ticker on the main account, and refuse to guess if a value is malformed.
  let all = [], cursor = '', pages = 0;
  do {
    const j = await api('GET', `/margin/positions?ticker=${K.ticker}${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
    if (!Array.isArray(j.positions)) throw new Error('Cannot verify position: Kalshi returned no positions list. Check exposure and stop manually.');
    all = all.concat(j.positions);
    cursor = j.cursor || j.next_cursor || '';
    if (j.positions.length === 0) cursor = '';
  } while (cursor && ++pages < 20);
  if (cursor) throw new Error('Cannot verify position: too many pages. Check exposure and stop manually.');
  const mine = all.filter((x) => x && x.market_ticker === K.ticker && (x.subaccount == null || +x.subaccount === 0));
  if (mine.some((x) => !/^-?\d+(?:\.\d+)?$/.test(String(x.position)))) throw new Error('Cannot verify position: unreadable size. Check exposure and stop manually.');
  return mine.reduce((s, x) => s + Number(x.position), 0);
}

// Kalshi's position list and stop service lag a fill by a moment (seen on the demo exchange, Dec 21): a position can
// read as flat right after an order filled. So after every order, wait until the read matches what must be true.
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
const SETTLE_MS = +env('KALSHI_SETTLE_MS', '10000');
async function settle(done) {
  const end = Date.now() + SETTLE_MS;
  for (;;) { const p = await position(); if (done(p) || Date.now() >= end) return p; await nap(400); }
}
// Place/replace the whole-position stop; retry while Kalshi has not registered the position yet (or has a server error).
async function putStop(trig) {
  const end = Date.now() + SETTLE_MS;
  for (;;) {
    try { return await api('PUT', `/margin/cross/positions/${K.ticker}/exit_trigger`, trig); } catch (err) {
      if (!(/no open position/i.test(err.message) || !err.status || err.status >= 500) || Date.now() >= end) throw err;
      await nap(400);
    }
  }
}

// Send an order. If the answer is lost (dropped connection / server error) the order may still have filled,
// so work out the fill from the change in position instead of assuming nothing happened.
async function sendOrder(before, body) {
  try { return await api('POST', '/margin/orders', { ticker: K.ticker, client_order_id: crypto.randomUUID(), time_in_force: 'immediate_or_cancel', self_trade_prevention_type: 'taker_at_cross', ...body }); } catch (err) {
    if (err.status && err.status < 500) throw err; // Kalshi clearly refused it
    const now = await settle((p) => Math.abs(p - before) > 1e-9);
    return { fill_count: Math.abs(now - before).toFixed(2), unsure: true };
  }
}

const nyDate = (t) => new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

// Same dollar risk as the alerts: ACCOUNT_SIZE x RISK_PCT (200 x 2.5% = $5 per trade), even if the Kalshi balance is smaller.
// Position size is still capped at MAX_LEVERAGE of the REAL balance, so tight-stop trades risk less than that.
const riskUsd = (acct) => (K.accountSize > 0 ? K.accountSize : acct) * K.riskPct / 100;
function ounces(entry, stop, fit, acct) {
  const perOz = Math.abs(entry - stop);
  if (!(perOz > 0)) return 0;
  let oz = Math.floor((riskUsd(acct) / perOz) * 1000) / 1000;
  if ((oz * entry) / acct > K.maxLev - 1) { if (!fit) return 0; oz = Math.floor(((acct * (K.maxLev - 1)) / entry) * 1000) / 1000; }
  return oz;
}

// expect: signed contracts we KNOW just filled. With it, a flat read is never trusted: the close order is sent anyway
// (reduce-only, so it cannot open anything).
async function flatten(m, why, refGold, expect = 0) {
  let pos = expect ? await settle((p) => Math.abs(p) > 1e-9) : await position();
  if (Math.abs(pos) < 1e-9) { if (!expect) return 'already flat'; pos = expect; }
  const side = pos > 0 ? 'ask' : 'bid';
  if (!(refGold > 0)) throw new Error('no reference price to close with');
  // reduce-only IOC, priced 2% through the market: closes at the best available price, can never open or flip
  const price = toPx(m, refGold * (side === 'ask' ? 0.98 : 1.02), side === 'bid');
  const o = await sendOrder(pos, { side, count: Math.abs(pos).toFixed(2), price, reduce_only: true });
  // Never cancel a ticker-wide stop after an IOC. Even a flat read can
  // race another entry. Kalshi tracks position_closed on position triggers.
  const left = Math.abs(await settle((p) => Math.abs(p) < 1e-9));
  if (expect && !(+o.fill_count >= Math.abs(pos) - 0.005)) return `Incomplete close (${why}): only ${o.fill_count} of ${Math.abs(pos)} closed, still open`;
  if (left > 0) return `Incomplete close (${why}): ${left} still open. Check stop coverage immediately. No cancel requested.`;
  return `closed ${o.fill_count} contracts (${why})`;
}

// Same-direction signal from a longer-running setup while a trade is open: keep ONE position and move it to the new
// setup's stop and exit (HANDOFF_BACKTEST.md). Never adds size; trims first if the new stop would risk more than RISK_PCT.
const HOLD = { asian: 0, london: 1, icc: 2, turtle: 3 }; // how long each setup normally holds
async function handoff(m, strategy, e, opts, st, pos, ref, acct) {
  const from = st.open.strategy, long = e.dir === 1, have = Math.abs(pos);
  const keep = `Still on the ${from} plan with its stop.`;
  if (!((ref - e.stop) * e.dir > 0)) return `\n🤖 Auto-trade: ${strategy} agrees, but price is already past its stop. ${keep}`;
  const want = toCount(m, ounces(ref, e.stop, true, acct));
  if (!want) return `\n🤖 Auto-trade: ${strategy} agrees, but its stop is too wide for this account. ${keep}`;
  let left = have;
  if (have - +want > 0.005) { // the old stop stays in place while trimming
    await sendOrder(pos, { side: long ? 'ask' : 'bid', count: (have - +want).toFixed(2), price: toPx(m, ref * (long ? 0.98 : 1.02), !long), reduce_only: true });
    left = Math.abs(await settle((p) => Math.abs(p) <= +want + 0.005));
    if (!(left > 0)) { delete st.open; return `\n🤖 Auto-trade: position closed while switching to ${strategy}. Now flat.`; }
    if (left - +want > 0.005) return `\n🚨 Auto-trade: could not trim for ${strategy} (${left} contracts left, wanted ${want}). ${keep}`;
  }
  const trig = { kind: 'bracket', stop_loss_price: toPx(m, e.stop, long) };
  if (opts.target && e.tp) trig.take_profit_price = toPx(m, e.tp, !long);
  try { await putStop(trig); } catch (err) { return `\n🚨 Auto-trade: could not move the stop for ${strategy} (${err.message}). ${keep} Check the stop on Kalshi.`; }
  st.open = { strategy, dir: e.dir, count: left.toFixed(2), time: e.time, from };
  return `\n🤖 Auto-trade: same move, one position. ${long ? 'Long' : 'Short'} ${left.toFixed(2)} contracts handed from ${from} to ${strategy}${left < have ? ` (trimmed from ${have.toFixed(2)})` : ''}. New stop-loss ${trig.stop_loss_price}${trig.take_profit_price ? `, take-profit ${trig.take_profit_price}` : ''}; now exits on ${strategy}'s rules.`;
}

// Called by bot.js. Returns a line for the alert, or '' when trading is off.
async function onEntry(strategy, e, opts, state, lastClose, nowSec) {
  if (!K.on) return '';
  if (!K.strategies.includes(strategy)) return `\n🤖 Auto-trade: alert only, no order placed (only ${K.strategies.join(', ').toUpperCase() || 'no'} signals are traded).`;
  // ICC must agree with the daily trend. sci.js already filters this; checked again here before real money is used.
  if (strategy === 'icc' && opts.dailyTrend !== e.dir) return '\n🤖 Auto-trade: no order placed, the signal does not match the daily trend.';
  const st = (state.kalshi = state.kalshi || {});
  const tag = `${strategy}:${e.time}`;
  if ((st.done || []).includes(tag)) return '';
  st.done = [...(st.done || []), tag].slice(-50);
  try {
    if (!K.keyId || !K.pem) throw new Error('KALSHI_API_KEY_ID / KALSHI_PRIVATE_KEY secrets are missing.');
    if (!(K.maxDailyLoss > 0)) throw new Error('MAX_DAILY_LOSS variable is not set, so the bot will not trade.');
    if ((nowSec - e.time) / 60 > K.maxAgeMin + 15) return `\n🤖 Auto-trade: skipped, signal is ${Math.round((nowSec - e.time) / 60)} min old.`;
    const m = await getMarket();
    // daily loss limit
    const eq = await equity();
    const today = nyDate(nowSec);
    if (!st.day || st.day.date !== today) st.day = { date: today, start: eq };
    const lost = st.day.start - eq;
    if (lost >= K.maxDailyLoss) return `\n🤖 Auto-trade: skipped, down $${f2(lost)} today (limit $${f2(K.maxDailyLoss)}).`;
    // one position at a time
    const pos = await position();
    if (Math.abs(pos) > 1e-9) {
      const o = st.open;
      if (o && o.dir === e.dir && Math.sign(pos) === e.dir && HOLD[strategy] > HOLD[o.strategy]) return await handoff(m, strategy, e, opts, st, pos, lastClose || e.entry, K.accountSize > 0 ? Math.min(K.accountSize, eq) : eq);
      return `\n🤖 Auto-trade: skipped, a ${pos > 0 ? 'long' : 'short'} ${Math.abs(pos)} contract position is already open${st.open ? ` (${st.open.strategy})` : ''}.`;
    }
    if (st.open) delete st.open; // flat on Kalshi: forget any old record
    const acct = K.accountSize > 0 ? Math.min(K.accountSize, eq) : eq;
    const oz = ounces(e.entry, e.stop, true, acct);
    const count = oz > 0 ? toCount(m, oz) : null;
    if (!count) return `\n🤖 Auto-trade: skipped, ${oz > 0 ? 'size is below Kalshi\'s minimum' : `needs more than ${K.maxLev}x leverage`}.`;
    const long = e.dir === 1;
    const ref = lastClose || e.entry;
    const limit = toPx(m, ref * (1 + (long ? 1 : -1) * K.slipPct / 100), !long);
    const o = await sendOrder(0, { side: long ? 'bid' : 'ask', count, price: limit });
    if (!(+o.fill_count > 0)) return `\n🤖 Auto-trade: order for ${count} contracts at ${limit} did NOT fill (${o.unsure ? 'connection dropped, and Kalshi shows no position. Check Kalshi' : 'price moved'}). No position.`;
    // protect it on Kalshi right away
    const trig = { kind: 'bracket', stop_loss_price: toPx(m, e.stop, long) }; // whole-position bracket: Kalshi rejects client_trigger_id here
    if (opts.target && e.tp) trig.take_profit_price = toPx(m, e.tp, !long);
    try {
      await putStop(trig);
    } catch (err) {
      const c = await flatten(m, 'stop-loss could not be placed', ref, e.dir * +o.fill_count).catch((x) => `CLOSE FAILED, position may still be open with NO stop: ${x.message}`);
      if (!/^closed/.test(c)) st.open = { strategy, dir: e.dir, count: o.fill_count, time: e.time }; // still ours: this setup's exit signal must close it
      return `\n🚨 Auto-trade: bought/sold ${o.fill_count} contracts but Kalshi refused the stop-loss (${err.message}). ${c}. CHECK KALSHI NOW.`;
    }
    st.open = { strategy, dir: e.dir, count: o.fill_count, time: e.time };
    return `\n🤖 Auto-trade: ${long ? 'BOUGHT' : 'SOLD'} ${o.fill_count} contracts${o.average_fill_price ? ` at ${o.average_fill_price}` : ''} on Kalshi ${K.ticker}. Stop-loss ${trig.stop_loss_price}${trig.take_profit_price ? `, take-profit ${trig.take_profit_price}` : ' (no take-profit; the bot closes it)'} placed on Kalshi. Risk about $${f2(Math.abs((+o.average_fill_price || toPx(m, e.entry, long)) - trig.stop_loss_price) * o.fill_count)}.`;
  } catch (err) {
    return `\n🚨 Auto-trade FAILED: ${err.message}`;
  }
}

// Exit events (target, stop, time exit, channel exit). Only acts on the position this strategy opened.
async function onExit(strategy, e, state, lastClose) {
  if (!K.on) return '';
  const st = state.kalshi || {};
  if (!st.open || st.open.strategy !== strategy) return '';
  try {
    const m = await getMarket();
    const r = await flatten(m, e.type.toLowerCase(), lastClose || e.exit);
    if (/still open/.test(r)) return `\n🚨 Auto-trade: ${r}. CLOSE THE REST ON KALSHI.`;
    delete st.open;
    return `\n🤖 Auto-trade: ${r}.`;
  } catch (err) {
    return `\n🚨 Auto-trade could not close the position: ${err.message}. CLOSE IT ON KALSHI.`;
  }
}

module.exports = { onEntry, onExit, K, _t: { toPx, toCount, ounces, sign } };

if (require.main === module && process.argv[2] === 'check') {
  (async () => {
    console.log(`AUTO_TRADE=${K.on ? 'on' : 'off'}, ${K.base}, ticker ${K.ticker}, MAX_DAILY_LOSS $${K.maxDailyLoss || 'NOT SET'}, trades only: ${K.strategies.join(', ')}`);
    console.log('perps enabled:', JSON.stringify(await api('GET', '/margin/enabled')));
    const m = await getMarket();
    console.log(`market ${m.ticker}: ${m.title}, contract_size ${m.contract_size}, multiplier ${m.underlying_multiplier}, tick ${m.tick_size}, min qty ${m.minimum_quantity}, fractional ${m.fractional_trading_enabled}`);
    console.log('equity $', await equity());
    console.log(`risk per trade $${f2(riskUsd(await equity()))} max, capped at ${K.maxLev}x leverage`);
    console.log('open position (contracts):', await position());
    console.log('Connection OK. No orders were placed.');
  })().catch((e) => { console.error('CHECK FAILED:', e.message); process.exit(1); });
}
