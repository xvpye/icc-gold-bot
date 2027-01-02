// Runs the bot's REAL order code (kalshi.js) on Kalshi's DEMO exchange with fake money: open, stop, handoff, close.
// Started by the "Demo trade test" box in the ICC gold alerts workflow. Refuses to run against the live exchange.
'use strict';
process.env.KALSHI_ENV = 'demo'; process.env.AUTO_TRADE = 'on';
process.env.KALSHI_TICKER = process.env.KALSHI_DEMO_TICKER || 'KXGOLDPERP1';
// tiny size: 2 contracts, then 1 after the handoff (0.001 oz each)
Object.assign(process.env, { ACCOUNT_SIZE: '1', RISK_PCT: '2.5', MAX_LEVERAGE: '10', MAX_DAILY_LOSS: '1000000', KALSHI_SLIPPAGE_PCT: '2' });
process.env.AUTO_STRATEGIES = 'icc,asian,london,turtle'; // fake-money test covers every setup
const X = require('./kalshi.js'); const { K, _t } = X;
if (!K.base.includes('.demo.')) { console.error('Not the demo exchange. Stopping.'); process.exit(1); }
if (!K.keyId || !K.pem) { console.error('Add the secrets KALSHI_DEMO_API_KEY_ID and KALSHI_DEMO_PRIVATE_KEY first.'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(method, p, body) {
  const path = '/trade-api/v2' + p, ts = String(Date.now());
  const r = await fetch(K.base + path, { method, headers: { 'KALSHI-ACCESS-KEY': K.keyId, 'KALSHI-ACCESS-TIMESTAMP': ts, 'KALSHI-ACCESS-SIGNATURE': _t.sign(ts, method, path.split('?')[0]), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch (e) { /* empty */ }
  return { ok: r.ok, status: r.status, j, text };
}
const must = async (p) => { const r = await api('GET', p); if (!r.ok) throw new Error(`GET ${p}: ${r.status} ${r.text.slice(0, 200)}`); return r.j; };
const T = `/margin/cross/positions/${K.ticker}/exit_trigger`;
const pos = async () => ((await must(`/margin/positions?ticker=${K.ticker}`)).positions || []).filter((x) => x.market_ticker === K.ticker).reduce((s, x) => s + +x.position, 0);
const live = async () => ((await must(T)).exit_triggers || []).filter((x) => ['active', 'pending_on_entry'].includes(x.status));
const near = (a, b) => Math.abs(+a - b) < 0.0002;
let fails = 0; const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); if (!ok) fails++; };
const say = (r) => console.log('      bot: ' + (r.trim() || '(did nothing)'));
(async () => {
  const st = {}; let n = 0; const now = () => Math.floor(Date.now() / 1000);
  const quote = async () => { const m = (await must(`/margin/markets/${K.ticker}`)).market; const px = (+m.bid + +m.ask) / 2; if (!(+m.bid > 0 && +m.ask > 0)) throw new Error('demo gold market has no bid/ask right now, try again later'); return px / (+m.contract_size * +m.underlying_multiplier); };
  const sig = (dir, ref, d, tp) => ({ type: 'ENTRY', time: now() - ++n, dir, entry: ref, stop: ref - dir * d, tp: tp ? ref + dir * tp : undefined });
  const p0 = await pos(); if (p0) { console.error(`Demo account already holds ${p0} contracts of ${K.ticker}. Close them first.`); process.exit(1); }
  try {
    console.log(`Demo exchange ${K.base}, ${K.ticker}\n\n1. London sell`);
    let ref = await quote(); const a = sig(-1, ref, 10); say(await X.onEntry('london', a, { fit: true, target: false }, st, ref, now())); await sleep(1500);
    const p1 = await pos(); let t = await live();
    check('short position open', p1 < 0, `${p1} contracts`);
    check('stop-loss is on Kalshi', t.length === 1 && near(t[0].stop_loss_price, a.stop / 1000), t.map((x) => `${x.kind} stop ${x.stop_loss_price} ${x.status}`).join('; ') || 'none');
    if (!(p1 < 0)) throw new Error('no position, cannot test the rest');
    const old = await api('PUT', T, { kind: 'bracket', stop_loss_price: (a.stop / 1000).toFixed(4), client_trigger_id: 'old-' + Date.now() });
    console.log(`INFO  the old request format (before the Dec 21 fix) is ${old.ok ? 'ACCEPTED' : 'REJECTED: ' + old.status + ' ' + old.text.slice(0, 160)}`);
    console.log('\n2. Turtle sell while London is open (handoff)');
    ref = await quote(); const b = sig(-1, ref, 20); say(await X.onEntry('turtle', b, { fit: true, target: false }, st, ref, now())); await sleep(1500);
    const p2 = await pos(); t = await live();
    check('still one short, not bigger', p2 < 0 && p2 >= p1, `${p1} -> ${p2}`);
    check('only one stop, moved to Turtle\'s', t.length === 1 && near(t[0].stop_loss_price, b.stop / 1000), t.map((x) => x.stop_loss_price).join('; ') || 'none');
    console.log('\n3. London 4 PM exit must not close it');
    say(await X.onExit('london', { type: 'TIME_EXIT', exit: ref }, st, ref)); check('position kept', (await pos()) === p2);
    console.log('\n4. Turtle exit');
    ref = await quote(); say(await X.onExit('turtle', { type: 'CHANNEL_EXIT', exit: ref }, st, ref)); await sleep(1500);
    check('flat', (await pos()) === 0); t = await live(); check('no leftover stop', t.length === 0, t.length ? `${t.length} still live` : '');
    console.log('\n5. Asian-range buy with a target');
    ref = await quote(); const c = sig(1, ref, 10, 10); say(await X.onEntry('asian', c, { fit: true, target: true }, st, ref, now())); await sleep(1500);
    t = await live(); check('long open', (await pos()) > 0);
    check('stop and target on Kalshi', t.length === 1 && near(t[0].stop_loss_price, c.stop / 1000) && near(t[0].take_profit_price, c.tp / 1000), t.map((x) => `stop ${x.stop_loss_price} target ${x.take_profit_price}`).join('; ') || 'none');
    ref = await quote(); say(await X.onExit('asian', { type: 'TIME_EXIT', exit: ref }, st, ref)); await sleep(1500); check('flat again', (await pos()) === 0);
  } catch (e) { fails++; console.log('FAIL  ' + e.message); } finally {
    const left = await pos().catch(() => NaN);
    if (left) { const ref = await quote().catch(() => 0); st.kalshi = { ...(st.kalshi || {}), open: { strategy: 'x' } }; console.log(`\nCleaning up ${left} demo contracts`); say(await X.onExit('x', { type: 'CLEANUP', exit: ref }, st, ref)); }
  }
  console.log(`\n${fails ? `RESULT: ${fails} CHECK(S) FAILED` : 'RESULT: ALL CHECKS PASSED'}`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error('FAILED: ' + e.message); process.exit(1); });
