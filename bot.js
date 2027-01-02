// ICC alert bot. Runs on GitHub Actions every few minutes:
//  1. gets closed 1H gold candles (4H candles are built from them)
//  2. runs the ICC rules (engine.js)
//  3. sends Telegram / ntfy alerts for every new event
//  4. keeps a trade log + scoreboard (docs/trades.json), a daily check-in, and alerts you if it breaks
//  5. writes docs/data.json for the chart and state.json for the next run
'use strict';

const fs = require('fs');
const path = require('path');
const ICC = require('./engine.js');
const D = require('./data.js');

const env = (k, d) => (process.env[k] && process.env[k].trim()) || d;
const CFG = {
  source: env('DATA_SOURCE', 'twelvedata'), // "twelvedata" (works in the US) or "oanda"
  tdKey: env('TWELVEDATA_API_KEY'),
  tdSymbol: env('TD_SYMBOL', 'XAU/USD'),
  oandaKey: env('OANDA_API_KEY'),
  oandaEnv: env('OANDA_ENV', 'practice'),
  instrument: env('INSTRUMENT', 'XAU_USD'),
  ntfyTopic: env('NTFY_TOPIC'),
  ntfyServer: env('NTFY_SERVER', 'https://ntfy.sh'),
  tgToken: env('TELEGRAM_BOT_TOKEN'),
  tgChat: env('TELEGRAM_CHAT_ID'),
  sendTest: env('SEND_TEST', 'false') === 'true',
  checkinHour: +env('CHECKIN_HOUR', '8'), // New York hour for the daily check-in (Mon-Fri)
  // Telegram voice call on BUY/SELL triggers, through CallMeBot (send /start to @CallMeBot_txtbot first)
  callUser: env('TELEGRAM_CALL_USER'), // your Telegram @username
  callOnlyFiltered: env('CALL_ONLY_FILTERED', 'false') === 'true',
  // position sizing shown in entry alerts
  accountSize: +env('ACCOUNT_SIZE', '0'), // account balance in $ (GitHub variable). 0 = show sizing per $100 risked
  riskPct: +env('RISK_PCT', '1'), // % of the account to risk per trade
  sizeMode: env('SIZE_MODE', 'lots'), // 'lots' (CFD/forex broker) or 'kalshi' (Kalshi GOLDPERP, 0.001 oz steps)
  maxLev: +env('MAX_LEVERAGE', '5'), // never suggest more leverage than this
  newsMins: +env('NEWS_WINDOW_MIN', '30'), // skip entries this many minutes either side of high-impact USD news (0 = off)
  // real phone call through Twilio
  twSid: env('TWILIO_ACCOUNT_SID'),
  twToken: env('TWILIO_AUTH_TOKEN'),
  twFrom: env('TWILIO_FROM'), // your Twilio number, like +15715551234
  callTo: env('CALL_TO'), // your cell, like +17035551234
};
const SYMBOL = CFG.instrument.replace('_', '');
const S = require('./sci');
const A = require('./asian.js');
const { clean } = require('./clean.js');
const T = require('./turtle.js'); // third strategy: Turtle breakout on 4h bars
const KX = require('./kalshi.js'); // places the signals as real Kalshi GOLDPERP orders when AUTO_TRADE=on
const M = require('./sessmom.js'); // fourth strategy: London-session momentum into NY // second strategy: Asian-range breakout into London
// Sci's course rules, with the settings that did best on the 2024-2025 training data (see SCI_BACKTEST.md):
// 1H structure (3-bar swings), 15m trigger, daily trend must agree, entries 3 AM-noon ET, target 3R.
const SCI_OPT = { n1h: 3, n4h: 2, n15: 2, align4h: false, dailyTrend: true, session: [180, 720], tpMode: 3, minRR: 1, live: true };
const ROOT = __dirname;
const STATE_FILE = path.join(ROOT, 'state.json');
const DATA_FILE = path.join(ROOT, 'docs', 'data.json');
const TRADES_FILE = path.join(ROOT, 'docs', 'trades.json');
const RR = 3;
const f2 = (x) => (x == null ? '-' : Number(x).toFixed(2));

async function getBars() {
  const now = Math.floor(Date.now() / 1000);
  if (CFG.source === 'oanda') {
    if (!CFG.oandaKey) throw new Error('Missing OANDA_API_KEY secret.');
    const [h4, h1] = await Promise.all([D.oandaCandles(CFG, 'H4', 600), D.oandaCandles(CFG, 'H1', 2500)]);
    return { h4, h1, source: 'OANDA' };
  }
  if (!CFG.tdKey) throw new Error('Missing TWELVEDATA_API_KEY secret.');
  // drop the flat "bars" the feed publishes while gold is closed (Fri 5 PM - Sun 6 PM ET): not tradable, they fake signals
  const h1 = clean((await D.twelveDataPage(CFG.tdKey, CFG.tdSymbol, 2500)).filter((b) => b[0] + 3600 <= now));
  const m15 = clean((await D.twelveDataPage(CFG.tdKey, CFG.tdSymbol, 5000, null, '15min')).filter((b) => b[0] + 900 <= now));
  return { h1, m15, h4: D.group(h1, 14400, now), source: 'Twelve Data' };
}

async function notify(title, body) {
  const sent = [];
  try {
    if (CFG.ntfyTopic) {
      const r = await fetch(`${CFG.ntfyServer}/${encodeURIComponent(CFG.ntfyTopic)}`, { method: 'POST', headers: { Title: title, Priority: '4' }, body });
      sent.push(`ntfy ${r.status}`);
    }
    if (CFG.tgToken && CFG.tgChat) {
      const r = await fetch(`https://api.telegram.org/bot${CFG.tgToken}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: CFG.tgChat, text: `${title}\n${body}` }),
      });
      sent.push(`telegram ${r.status}`);
    }
  } catch (e) {
    sent.push(`send failed: ${e.message}`);
  }
  if (!sent.length) console.log('No notification channel set (NTFY_TOPIC or TELEGRAM_*).');
  console.log(`notify: ${title} | ${body} -> ${sent.join(', ')}`);
}

// Rings your real phone and reads the message out loud twice (Twilio).
async function phoneCall(text) {
  if (!(CFG.twSid && CFG.twToken && CFG.twFrom && CFG.callTo)) return;
  // Trial accounts only accept To/From/Url, so the spoken message comes from Twilio's own "message" twimlet.
  const say = new URLSearchParams();
  say.append('Message[0]', text);
  say.append('Message[1]', 'Again. ' + text);
  const url = `https://twimlets.com/message?${say}`;
  try {
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${CFG.twSid}/Calls.json`, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + Buffer.from(`${CFG.twSid}:${CFG.twToken}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: CFG.callTo, From: CFG.twFrom, Url: url }),
    });
    const j = await r.json().catch(() => ({}));
    console.log(`twilio call ${r.status}${j.message ? ': ' + j.message : ''}${j.status ? ' (' + j.status + ')' : ''}`);
  } catch (e) {
    console.log('twilio call failed:', e.message);
  }
}

// Rings your Telegram and reads the message out loud (CallMeBot free API).
async function call(text) {
  await phoneCall(text);
  if (!CFG.callUser) return;
  const user = CFG.callUser.startsWith('@') || CFG.callUser.startsWith('+') ? CFG.callUser : '@' + CFG.callUser;
  const q = new URLSearchParams({ user, text, lang: 'en-US-Standard-B', rpt: '2', cc: 'missed' });
  // the free service often answers "FLOOD - too many users"; it also refuses two calls within 65s, so wait 70s between tries
  for (let i = 1; i <= 3; i++) {
    try {
      const r = await fetch(`https://api.callmebot.com/start.php?${q}`);
      const t = (await r.text()).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const err = (t.match(/(Error:[^.]*|ERROR:[^.]*|not authorized|not received)/i) || [])[0];
      console.log(`call try ${i}: ${err || 'OK'}`);
      if (!err) return;
      if (/not authorized|not received/i.test(err)) return; // retrying won't help
    } catch (e) {
      console.log(`call try ${i} failed:`, e.message);
    }
    if (i < 3) await new Promise((res) => setTimeout(res, 70000));
  }
}

// If only the bot token is set, find the chat of whoever messaged the bot (send it /start once).
async function findTelegramChat(prev) {
  if (!CFG.tgToken || CFG.tgChat) return;
  if (prev && prev.tgChat) { CFG.tgChat = String(prev.tgChat); return; }
  try {
    const j = await (await fetch(`https://api.telegram.org/bot${CFG.tgToken}/getUpdates`)).json();
    if (!j.ok) { console.log('Telegram token problem:', j.description); return; }
    const msgs = (j.result || []).map((u) => u.message || u.edited_message || u.channel_post).filter(Boolean);
    const last = msgs[msgs.length - 1];
    if (last) { CFG.tgChat = String(last.chat.id); console.log('Telegram chat found.'); }
    else console.log('Telegram: no chat yet. Open your bot in Telegram and send /start.');
  } catch (e) {
    console.log('Telegram lookup failed:', e.message);
  }
}

const readJSON = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; } };
function writeIfChanged(file, obj) {
  const text = JSON.stringify(obj, null, 1) + '\n';
  if ((fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '') === text) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return true;
}

const scoreLine = (s) => (s.trades ? `Forward test: ${s.trades} trades, ${s.wins}W ${s.losses}L (${s.winRate}%), ${s.totalR >= 0 ? '+' : ''}${s.totalR}R` : 'Forward test: no closed trades yet');

// High-impact USD news from the Forex Factory weekly calendar feed, cached in state for 4 hours.
async function newsEvents(state, nowSec) {
  const c = state.news;
  if (c && nowSec - c.fetchedAt < 4 * 3600) return c.events;
  const events = [];
  for (const which of ['thisweek', 'nextweek']) {
    try {
      const r = await fetch(`https://nfs.faireconomy.media/ff_calendar_${which}.json`);
      if (!r.ok) continue;
      for (const e of await r.json()) if (e.country === 'USD' && e.impact === 'High') events.push({ t: Math.floor(Date.parse(e.date) / 1000), title: e.title });
    } catch (e) { console.log('news feed failed:', e.message); }
  }
  if (events.length || !c) state.news = { fetchedAt: nowSec, events };
  return state.news ? state.news.events : [];
}
const nearNews = (events, t) => (CFG.newsMins > 0 ? events.filter((e) => Math.abs(e.t - t) <= CFG.newsMins * 60) : []);
const etTime = (t) => new Date(t * 1000).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: '2-digit' });

// How big to trade so that hitting the stop loses exactly the planned amount. Gold: 1 standard lot = 100 oz, 0.01 lot = 1 oz.
function sizing(entry, stop, rr = 3, fit = false) {
  const perOz = Math.abs(entry - stop);
  if (!(perOz > 0)) return '';
  if (CFG.sizeMode === 'kalshi') {
    const acct = CFG.accountSize > 0 ? CFG.accountSize : 200;
    const riskUsd = acct * CFG.riskPct / 100;
    let oz = Math.floor((riskUsd / perOz) * 1000) / 1000; // Kalshi GOLDPERP trades in 0.001 oz steps; round down
    let shrunk = '';
    if (fit && (oz * entry) / acct > CFG.maxLev - 1) { // too big for the leverage cap: shrink to fit instead of skipping
      oz = Math.floor(((acct * (CFG.maxLev - 1)) / entry) * 1000) / 1000;
      shrunk = `\nℹ️ Full ${CFG.riskPct}% size needs more than ${CFG.maxLev}x, so this is shrunk to fit: you risk $${(oz * perOz).toFixed(2)} instead of $${riskUsd.toFixed(2)}.`;
    }
    if (oz < 0.001) return `\nKalshi GOLDPERP: stop too wide for a $${riskUsd.toFixed(2)} risk. SKIP.`;
    const notional = oz * entry;
    const need = notional / acct; // leverage needed just to hold the position with the whole account as margin
    const lev = Math.max(1, Math.min(CFG.maxLev, Math.ceil(need) + 1)); // one step of headroom
    const margin = notional / lev;
    const moveToWipe = (margin / oz); // $/oz move that would eat the posted margin (liquidation comes a bit before this)
    const warn = shrunk || (need > CFG.maxLev ? `\n⚠️ Needs ${need.toFixed(1)}x, above your ${CFG.maxLev}x cap: SKIP this one.` : '');
    return `\nKalshi GOLDPERP order (${CFG.riskPct}% of $${acct} = $${riskUsd.toFixed(2)} risk):\n• ${entry > stop ? 'BUY / long' : 'SELL / short'} ${oz.toFixed(3)} oz (≈ $${notional.toFixed(0)} of gold)\n• Leverage: ${lev}x → about $${margin.toFixed(0)} margin\n• Stop-loss ${f2(stop)} (−$${(oz * perOz).toFixed(2)}), ${rr ? `take-profit at the target (+$${(oz * perOz * rr).toFixed(2)})` : 'NO take-profit: the bot calls you when it is time to exit'}\n• Liquidation is about $${moveToWipe.toFixed(0)}/oz away vs your $${perOz.toFixed(0)}/oz stop, so the stop hits first${warn}`;
  }
  const riskUsd = CFG.accountSize > 0 ? CFG.accountSize * CFG.riskPct / 100 : 100;
  const oz = riskUsd / perOz;
  const lots = Math.floor(oz) / 100; // round DOWN so you never risk more than planned
  const head = CFG.accountSize > 0 ? `Size for ${CFG.riskPct}% of $${CFG.accountSize.toLocaleString('en-US')} = $${riskUsd.toFixed(0)} risk` : 'Size per $100 risked (set ACCOUNT_SIZE to get your exact size)';
  return `\n${head}:\n• ${oz.toFixed(2)} oz → ${lots >= 0.01 ? `${lots.toFixed(2)} lots (risks $${(lots * 100 * perOz).toFixed(0)} at that size)` : 'smaller than 0.01 lot: SKIP or risk more'}\n• Stop is $${perOz.toFixed(2)}/oz away; ${rr ? `target $${(rr * perOz).toFixed(2)}/oz (≈ $${(riskUsd * rr).toFixed(0)} win)` : 'no fixed target: the bot calls the exit'}`;
}

function statusLine(st, lastClose) {
  if (st.openTrade) {
    const t = st.openTrade;
    return `${t.dir === -1 ? 'SELL' : 'BUY'} trade open from ${f2(t.entry)}: stop ${f2(t.stop)}, target ${f2(t.target)}. Last close ${f2(lastClose)}.`;
  }
  if (st.bias === 0) return `No active 1H setup. Last close ${f2(lastClose)}.`;
  const side = st.bias === -1 ? 'SELL' : 'BUY';
  const beyond = st.bias === -1 ? 'below' : 'above';
  if (st.zoneReached) return `${side} setup pulling back. Entry on a 15m close ${beyond} ${st.triggerLevel != null ? f2(st.triggerLevel) : '(waiting for a 15m swing)'} while ${beyond} ${f2(st.zoneLevel)}. Invalid beyond ${f2(st.leg)}. Last close ${f2(lastClose)}.`;
  return `${side} setup: 1H broke ${f2(st.zoneLevel)}. Waiting for the pullback. Invalid beyond ${f2(st.leg)}. Last close ${f2(lastClose)}.`;
}

(async () => {
  const prev = readJSON(STATE_FILE, null);
  const nowSec = Math.floor(Date.now() / 1000);
  const state = Object.assign({ startedAt: nowSec }, prev || {});
  await findTelegramChat(prev);
  if (!process.env.TELEGRAM_CHAT_ID && CFG.tgChat) state.tgChat = CFG.tgChat;

  try {
    if (CFG.sendTest) {
      await notify(`${SYMBOL} ICC bot: test`, 'If you can read this, alerts reach your phone.');
      await call('This is your gold bot. Test call. Calls are working.');
    }

    const { h4, h1, m15, source } = await getBars();
    if (h1.length < 300 || m15.length < 1000) throw new Error(`Not enough price history (${h1.length} 1H / ${m15.length} 15m bars).`);
    const sci = S.run(m15, Object.assign({}, SCI_OPT, { dailySource: h1 }));
    const ss = sci.state;
    const lastClose = m15[m15.length - 1][4];
    // shape the state for the chart page
    const st = {
      bias: ss.pos ? ss.pos.dir : ss.setup ? ss.setup.dir : 0,
      leg: ss.setup ? ss.setup.legStart : null,
      ext: ss.setup ? ss.setup.ext : ss.pos ? ss.pos.ext : null,
      zoneLevel: ss.setup ? ss.setup.level : ss.pos ? ss.pos.level : null,
      zoneReached: !!(ss.setup && ss.setup.corr),
      corrExt: ss.setup && ss.setup.corr ? ss.setup.corr.ext : null,
      triggerLevel: ss.setup && ss.setup.corr ? ss.setup.corr.trigger : null,
      dailyTrend: ss.dirD, trend4h: ss.dir4,
      openTrade: ss.pos ? { dir: ss.pos.dir, entry: ss.pos.entry, stop: ss.pos.stop, target: ss.pos.tp, risk: ss.pos.risk, time: ss.pos.t } : null,
    };

    // trade log in the chart's format
    const toRow = (x) => ({ time: x.t, dir: x.dir, entry: x.entry, stop: x.stop, target: x.tp, risk: x.risk, exitTime: x.exitT, result: x.R > 0 ? 'win' : 'loss', R: Math.round(x.R * 100) / 100, filters: { trend: true, session: true, pass: true } });
    const all = sci.map(toRow);
    if (st.openTrade) all.push({ time: st.openTrade.time, dir: st.openTrade.dir, entry: st.openTrade.entry, stop: st.openTrade.stop, target: st.openTrade.target, risk: st.openTrade.risk, exitTime: null, result: 'open', R: 0, filters: { trend: true, session: true, pass: true } });
    if (!state.sciStartedAt) state.sciStartedAt = nowSec;
    const forward = all.filter((t) => t.time >= state.sciStartedAt);
    const fwdScore = D.score(forward);

    // alerts for new events since the last run (first run on the new rules: just record where we are)
    const firstSci = state.sciLast == null;
    const lastSent = firstSci ? ss.lastEnd : state.sciLast;
    const fresh = sci.events.filter((e) => e.time > lastSent && e.type !== 'OPEN');
    const news = await newsEvents(state, nowSec);
    for (const e of fresh) {
      const side = e.dir === -1 ? 'SELL' : 'BUY';
      if (e.type === 'SETUP') {
        await notify(`${SYMBOL} new 1H ${side} setup`, `1H closed ${e.dir === -1 ? 'below' : 'above'} ${f2(e.level)}. Leg start ${f2(e.legStart)}.\nNow wait for the pullback, then a 15m trigger. Daily trend ${ss.dirD === e.dir ? 'agrees ✅' : 'against ❌ (no trade unless it flips)'}.`);
      } else if (e.type === 'ENTRY' && nearNews(news, e.time).length) {
        const n = nearNews(news, e.time);
        await notify(`⚠️ ${SYMBOL} ${side} signal SKIPPED (news)`, `Entry ${f2(e.entry)} came within ${CFG.newsMins} min of high-impact news: ${n.map((x) => `${x.title} (${etTime(x.t)} ET)`).join(', ')}.\nSci stays out around big news, so no trade and no call. The bot still tracks it on paper.`);
      } else if (e.type === 'ENTRY') {
        const auto = await KX.onEntry('icc', e, { fit: false, target: true, dailyTrend: ss.dirD }, state, lastClose, nowSec);
        await notify(`🚨 ${SYMBOL} ${side} NOW`, `Entry ${f2(e.entry)}\nStop ${f2(e.stop)} (risk ${f2(e.risk)})\nTarget ${f2(e.tp)} (3R)${sizing(e.entry, e.stop)}${auto}\nSci rules: 1H indication → pullback → 15m continuation, daily trend agrees, inside 3 AM-noon ET.\nNot financial advice.`);
        await call(`Gold ${side.toLowerCase()} signal now. Entry ${Math.round(e.entry)}. Stop ${Math.round(e.stop)}. Target ${Math.round(e.tp)}. Check Telegram.`);
      } else {
        const what = e.type === 'TARGET' ? 'target hit ✅' : e.type === 'TRAIL_EXIT' ? 'closed on trail' : 'stopped out ❌';
        const auto = await KX.onExit('icc', e, state, lastClose);
        await notify(`${SYMBOL} ${side} ${what}`, `Exit ${f2(e.exit)} (${e.R >= 0 ? '+' : ''}${e.R.toFixed(2)}R)\n${scoreLine(fwdScore)}${auto}`);
        await call(`Gold I C C ${side.toLowerCase()} trade ${what.replace(/[^a-zA-Z ]/g, '').trim()} at ${Math.round(e.exit)}. Check Telegram.`);
      }
    }
    if (firstSci) await notify(`${SYMBOL} bot switched to Sci's rules`, `Now: 1H structure, 15m entries, daily trend filter, 3 AM-noon ET, 3R target.\n${statusLine(st, lastClose)}`);
    state.sciLast = Math.max(lastSent, ...sci.events.map((e) => e.time), 0);
    state.lastEventTime = state.sciLast;

    // ---- Strategy 2: Asian range (7 PM-2 AM ET) breakout, 2 AM-noon, with the daily trend, stop = range middle, 1R ----
    const asia = A.run(m15, { dailySource: h1 });
    const at = asia.today || {};
    if (!state.asianStartedAt) state.asianStartedAt = nowSec;
    const asiaScore = D.score(asia.trades.filter((x) => x.t >= state.asianStartedAt).map((x) => ({ result: x.R > 0 ? 'win' : 'loss', R: Math.round(x.R * 100) / 100 })));
    const asiaLine = (sc) => (sc.trades ? `Asian-range forward test: ${sc.trades} trades, ${sc.wins}W ${sc.losses}L, ${sc.totalR >= 0 ? '+' : ''}${sc.totalR}R` : 'Asian-range forward test: no closed trades yet');
    const asiaStatus = () => (at.hi != null ? `Asian range ${f2(at.lo)}–${f2(at.hi)} (middle ${f2(at.mid)}), daily trend ${at.trend === 1 ? 'up → buys only' : at.trend === -1 ? 'down → sells only' : 'unknown'}: ${at.status}.` : `Asian range: ${at.status || 'n/a'}.`);
    const firstAsia = state.asianLast == null;
    const aLast = firstAsia ? Math.max(0, ...asia.events.map((e) => e.time)) : state.asianLast;
    for (const e of asia.events.filter((x) => x.time > aLast)) {
      const side = e.dir === -1 ? 'SELL' : 'BUY';
      if (e.type === 'ENTRY' && nearNews(news, e.time).length) {
        const n2 = nearNews(news, e.time);
        await notify(`⚠️ ${SYMBOL} Asian-range ${side} SKIPPED (news)`, `Breakout at ${f2(e.entry)} came within ${CFG.newsMins} min of high-impact news: ${n2.map((x) => `${x.title} (${etTime(x.t)} ET)`).join(', ')}.\nNo trade, no call.`);
      } else if (e.type === 'ENTRY') {
        const auto = await KX.onEntry('asian', e, { fit: true, target: true }, state, lastClose, nowSec);
        await notify(`🌏 ${SYMBOL} ASIAN-RANGE ${side} NOW`, `Entry ${f2(e.entry)}\nStop ${f2(e.stop)} (middle of the range, risk ${f2(e.risk)})\nTarget ${f2(e.tp)} (1R)\nIf neither hits, close at 12:00 noon ET.${sizing(e.entry, e.stop, 1, true)}${auto}\nWhy: 15m close ${e.dir === 1 ? 'above' : 'below'} the 7 PM-2 AM range (${f2(e.lo)}–${f2(e.hi)}), daily trend agrees.\nNot financial advice.`);
        await call(`Gold Asian range ${side.toLowerCase()} signal now. Entry ${Math.round(e.entry)}. Stop ${Math.round(e.stop)}. Target ${Math.round(e.tp)}. Close by noon. Check Telegram.`);
      } else if (e.type !== 'AGAINST') {
        const what = e.type === 'TARGET' ? 'target hit ✅' : e.type === 'STOP' ? 'stopped out ❌' : 'noon close ⏰ (close it now)';
        const auto = await KX.onExit('asian', e, state, lastClose);
        await notify(`${SYMBOL} Asian-range ${side} ${what}`, `Exit ${f2(e.exit)} (${e.R >= 0 ? '+' : ''}${e.R.toFixed(2)}R)\n${asiaLine(asiaScore)}${auto}`);
        await call(e.type === 'TIME_EXIT' ? `Gold Asian range. It is noon, close your ${side.toLowerCase()} trade now, around ${Math.round(e.exit)}.` : `Gold Asian range ${side.toLowerCase()} trade ${e.type === 'TARGET' ? 'hit its target' : 'stopped out'} at ${Math.round(e.exit)}. Check Telegram.`);
      }
    }
    if (firstAsia) await notify(`${SYMBOL} bot: Asian-range strategy added`, `Second signal type, with calls. Range 7 PM-2 AM ET; trades a 15m close outside it from 2 AM to noon, daily trend only; stop at the range middle, target 1R, out by noon.\n${asiaStatus()}`);
    state.asianLast = Math.max(aLast, ...asia.events.map((e) => e.time), 0);

    // ---- Strategy 3: Turtle breakout on 4h bars (20-bar breakout, 2N stop, 10-bar exit, no target) ----
    const turtle = T.run(m15);
    const tp = turtle.state.pos, tl = turtle.state.levels || {};
    if (!state.turtleStartedAt) state.turtleStartedAt = nowSec;
    const turtleScore = D.score(turtle.trades.filter((x) => x.t >= state.turtleStartedAt).map((x) => ({ result: x.R > 0 ? 'win' : 'loss', R: Math.round(x.R * 100) / 100 })));
    const turtleLine = (sc) => (sc.trades ? `Turtle forward test: ${sc.trades} trades, ${sc.wins}W ${sc.losses}L, ${sc.totalR >= 0 ? '+' : ''}${sc.totalR}R` : 'Turtle forward test: no closed trades yet');
    const turtleStatus = () => (tp
      ? `Turtle: ${tp.dir === 1 ? 'LONG' : 'SHORT'} open since ${etTime(tp.t)} ET from ${f2(tp.entry)}, stop ${f2(tp.stop)}, exit if price goes ${tp.dir === 1 ? 'below ' + f2(tl.xlo) : 'above ' + f2(tl.xhi)} (10-bar channel, moves every 4h).`
      : `Turtle: flat. Buy if price goes above ${f2(tl.hi)}, sell if below ${f2(tl.lo)} (20-bar channel, updates every 4h).`);
    const firstTurtle = state.turtleLast == null;
    const tLast = firstTurtle ? Math.max(0, ...turtle.events.map((e) => e.time)) : state.turtleLast;
    for (const e of turtle.events.filter((x) => x.time > tLast)) {
      const side = e.dir === -1 ? 'SELL' : 'BUY';
      if (e.type === 'ENTRY') {
        const auto = await KX.onEntry('turtle', e, { fit: true, target: false }, state, lastClose, nowSec);
        await notify(`🐢 ${SYMBOL} TURTLE ${side} NOW`, `Broke the 20-bar 4h ${e.dir === 1 ? 'high' : 'low'} ${f2(e.level)}. Last price ${f2(e.lastPrice)}.\nEntry ≈ ${f2(e.entry)}\nStop ${f2(e.stop)} (2 x ATR = $${f2(e.risk)}/oz)\nNo target: hold until the bot calls the exit (opposite 10-bar break). Usually days, sometimes weeks.${sizing(e.entry, e.stop, null, true)}${auto}\nNote: this can be held over weekends; check Kalshi funding.\nNot financial advice.`);
        await call(`Gold turtle ${side.toLowerCase()} signal now. Entry about ${Math.round(e.entry)}. Stop ${Math.round(e.stop)}. No target, hold until the bot calls the exit. Check Telegram.`);
      } else if (e.type === 'CHANNEL_EXIT') {
        const auto = await KX.onExit('turtle', e, state, lastClose);
        await notify(`🐢 ${SYMBOL} TURTLE EXIT: close your ${side} now`, `Price broke the 10-bar ${e.dir === 1 ? 'low' : 'high'} ${f2(e.level)}. Exit ≈ ${f2(e.exit)} (${e.R >= 0 ? '+' : ''}${e.R.toFixed(2)}R)\n${turtleLine(turtleScore)}${auto}`);
        await call(`Gold turtle exit. Close your ${side.toLowerCase()} trade now, around ${Math.round(e.exit)}. Check Telegram.`);
      } else if (e.type === 'STOP') {
        const auto = await KX.onExit('turtle', e, state, lastClose);
        await notify(`🐢 ${SYMBOL} TURTLE ${side} stopped out ❌`, `Exit ${f2(e.exit)} (${e.R.toFixed(2)}R)\n${turtleLine(turtleScore)}${auto}`);
        await call(`Gold turtle ${side.toLowerCase()} trade stopped out at ${Math.round(e.exit)}. Your stop-loss should have closed it. Check Telegram.`);
      }
    }
    if (firstTurtle) await notify(`${SYMBOL} bot: Turtle strategy added (live, with calls)`, `4h bars: enter on a break of the last 20 bars' high/low, stop 2 x ATR, exit on the opposite 10-bar break, no target. Backtest (3y, weekend-cleaned): 202 trades, 39% wins, +54R, worst drawdown -8R.\n${turtleStatus()}${tp ? '\nThat trade started before today, so wait for the next fresh signal instead of chasing it.' : ''}`);
    state.turtleLast = Math.max(tLast, ...turtle.events.map((e) => e.time), 0);

    // ---- Strategy 4: London momentum (3:00→8:00 ET move, with the daily trend, enter 8:00, stop 3 ATR, out 16:00) ----
    const mom = M.run(m15, { dailySource: h1 });
    const mt = mom.state.today || {};
    if (!state.momStartedAt) state.momStartedAt = nowSec;
    const momScore = D.score(mom.trades.filter((x) => x.t >= state.momStartedAt).map((x) => ({ result: x.R > 0 ? 'win' : 'loss', R: Math.round(x.R * 100) / 100 })));
    const momLine = (sc) => (sc.trades ? `London-momentum forward test: ${sc.trades} trades, ${sc.wins}W ${sc.losses}L, ${sc.totalR >= 0 ? '+' : ''}${sc.totalR}R` : 'London-momentum forward test: no closed trades yet');
    const momStatus = () => `London momentum: ${mt.status || 'n/a'}${mt.open != null ? ` (3 AM open ${f2(mt.open)})` : ''}; daily trend ${mt.trend === 1 ? 'up' : mt.trend === -1 ? 'down' : '?'}.`;
    const firstMom = state.momLast == null;
    const mLast = firstMom ? Math.max(0, ...mom.events.map((e) => e.time)) : state.momLast;
    for (const e of mom.events.filter((x) => x.time > mLast)) {
      const side = e.dir === -1 ? 'SELL' : 'BUY';
      if (e.type === 'ENTRY' && nearNews(news, e.time).length) {
        await notify(`⚠️ ${SYMBOL} London-momentum ${side} SKIPPED (news)`, `Signal at ${f2(e.entry)} came within ${CFG.newsMins} min of high-impact news: ${nearNews(news, e.time).map((x) => `${x.title} (${etTime(x.t)} ET)`).join(', ')}.\nNo trade, no call.`);
      } else if (e.type === 'ENTRY') {
        const auto = await KX.onEntry('london', e, { fit: true, target: false }, state, lastClose, nowSec);
        await notify(`🇬🇧 ${SYMBOL} LONDON MOMENTUM ${side} NOW`, `Gold moved ${e.dir === 1 ? 'UP' : 'DOWN'} from ${f2(e.open)} (3 AM) to ${f2(e.entry)} (8 AM), same as the daily trend.\nEntry ${f2(e.entry)}\nStop ${f2(e.stop)} (3 x ATR = $${f2(e.risk)}/oz)\nNo target: close at 4:00 PM ET (the bot calls you).${sizing(e.entry, e.stop, null, true)}${auto}\nNot financial advice.`);
        await call(`Gold London momentum ${side.toLowerCase()} signal now. Entry ${Math.round(e.entry)}. Stop ${Math.round(e.stop)}. Close at 4 PM. Check Telegram.`);
      } else if (e.type === 'TIME_EXIT') {
        const auto = await KX.onExit('london', e, state, lastClose);
        await notify(`🇬🇧 ${SYMBOL} London momentum: CLOSE your ${side} now (4 PM)`, `Exit ≈ ${f2(e.exit)} (${e.R >= 0 ? '+' : ''}${e.R.toFixed(2)}R)\n${momLine(momScore)}${auto}`);
        await call(`Gold London momentum. It is 4 PM, close your ${side.toLowerCase()} trade now, around ${Math.round(e.exit)}.`);
      } else if (e.type === 'STOP') {
        const auto = await KX.onExit('london', e, state, lastClose);
        await notify(`🇬🇧 ${SYMBOL} London momentum ${side} stopped out ❌`, `Exit ${f2(e.exit)} (${e.R.toFixed(2)}R)\n${momLine(momScore)}${auto}`);
        await call(`Gold London momentum ${side.toLowerCase()} trade stopped out at ${Math.round(e.exit)}. Your stop-loss should have closed it. Check Telegram.`);
      }
    }
    if (firstMom) await notify(`${SYMBOL} bot: London momentum added (live, with calls)`, `Every weekday at 8:00 AM ET: if gold moved the same way as the daily trend since 3:00 AM, trade that direction. Stop 3 x ATR (~$15/oz), close at 4 PM. Walk-forward test: positive in all 4 six-month periods, +71R over 2 years.\n${momStatus()}`);
    state.momLast = Math.max(mLast, ...mom.events.map((e) => e.time), 0);

    // recovered after an error
    if (state.lastError) {
      await notify(`${SYMBOL} ICC bot is working again`, statusLine(st, lastClose));
      delete state.lastError;
      delete state.lastErrorAt;
    }

    // daily check-in, Monday-Friday after CHECKIN_HOUR New York time
    const n = D.ny(nowSec);
    if (!['Sat', 'Sun'].includes(n.weekday) && n.hour >= CFG.checkinHour && state.lastCheckin !== n.date) {
      await notify(`${SYMBOL} ICC daily check-in`, `${statusLine(st, lastClose)}\nDaily trend: ${ss.dirD === 1 ? 'up' : ss.dirD === -1 ? 'down' : 'unknown'}${st.bias !== 0 ? (ss.dirD === st.bias ? ' (agrees with the setup ✅)' : ' (against the setup ❌)') : ''}\n${scoreLine(fwdScore)}\n${asiaStatus()}\n${asiaLine(asiaScore)}\n${turtleStatus()}\n${turtleLine(turtleScore)}\n${momStatus()}\n${momLine(momScore)}\nChart: https://${process.env.GITHUB_REPOSITORY_OWNER || 'you'}.github.io/${(process.env.GITHUB_REPOSITORY || '/icc-gold-bot').split('/')[1]}/`);
      state.lastCheckin = n.date;
    }

    // weekly report: Friday after 5 PM New York time
    if (n.weekday === 'Fri' && n.hour >= 17 && state.lastWeekly !== n.date) {
      const weekAgo = nowSec - 7 * 86400;
      const wk = all.filter((t) => t.time >= weekAgo && t.result !== 'open');
      const ws = D.score(wk);
      const riskUsd = (CFG.accountSize > 0 ? CFG.accountSize : 200) * CFG.riskPct / 100;
      const upcoming = news.filter((e) => e.t > nowSec && e.t < nowSec + 7 * 86400).slice(0, 8);
      const lines = wk.map((t) => `• ${etTime(t.time)} ${t.dir === -1 ? 'SELL' : 'BUY'} ${f2(t.entry)} → ${t.result === 'win' ? 'target' : 'stop'} (${t.R >= 0 ? '+' : ''}${t.R}R)`).join('\n');
      await notify(`${SYMBOL} weekly report`, `This week: ${ws.trades ? `${ws.trades} trades, ${ws.wins}W ${ws.losses}L, ${ws.totalR >= 0 ? '+' : ''}${ws.totalR}R (≈ ${ws.totalR >= 0 ? '+' : '−'}$${Math.abs(ws.totalR * riskUsd).toFixed(0)} at ${CFG.riskPct}% risk)` : 'no trades'}${lines ? '\n' + lines : ''}\n${scoreLine(fwdScore)} (since the bot started)\nBacktest expectation: ~5 trades/month, ~1 win in 3, about +0.37R per trade on average.\n${asiaLine(asiaScore)} (Asian-range backtest: ~10 trades/month, ~58% wins, ~+0.11R per trade)\n${turtleLine(turtleScore)} (Turtle backtest: ~5-6 trades/month, ~39% wins, ~+0.27R per trade)\n${turtleStatus()}\n${momLine(momScore)} (London-momentum backtest: ~10 trades/month, ~41% wins, ~+0.18R per trade)\nNow: ${statusLine(st, lastClose)}\nHigh-impact USD news next week:\n${upcoming.length ? upcoming.map((e) => `• ${etTime(e.t)} ET — ${e.title}`).join('\n') : '• none listed yet'}`);
      state.lastWeekly = n.date;
    }

    const evMap = { SETUP: 'INDICATION', ENTRY: 'TRIGGER', TARGET: 'TARGET_HIT', STOP: 'STOPPED', TRAIL_EXIT: 'STOPPED' };
    const chartEvents = sci.events.filter((e) => evMap[e.type]).slice(-40).map((e) => ({ type: evMap[e.type], time: e.time, bias: e.dir, zoneLevel: e.level, trade: e.type === 'ENTRY' ? { entry: e.entry, stop: e.stop, target: e.tp } : undefined }));
    writeIfChanged(TRADES_FILE, {
      startedAt: state.sciStartedAt,
      rr: RR,
      forward: { score: fwdScore, filteredScore: fwdScore, trades: forward },
      dailyTrend: ss.dirD,
      window: { score: D.score(all), trades: all.slice(-30), from: m15[0][0] },
    });
    writeIfChanged(DATA_FILE, {
      symbol: SYMBOL, source,
      asOf: m15[m15.length - 1][0] + 900,
      lastClose, state: st,
      events: chartEvents,
      swings: [],
      h4: h4.slice(-200), h1: h1.slice(-500),
    });
    console.log(`Done. ${fresh.length} new event(s). ${scoreLine(fwdScore)}. ${asiaStatus()} ${turtleStatus()} ${momStatus()} State:`, JSON.stringify(st));
  } catch (err) {
    console.error(err);
    const msg = String(err.message || err).slice(0, 300);
    // alert once per new problem, then at most every 6 hours while it continues
    if (state.lastError !== msg || nowSec - (state.lastErrorAt || 0) > 6 * 3600) {
      await notify(`${SYMBOL} ICC bot problem`, `${msg}\nCheck the Actions tab in your GitHub repo.`);
      state.lastError = msg;
      state.lastErrorAt = nowSec;
    }
    process.exitCode = 1;
  } finally {
    writeIfChanged(STATE_FILE, state);
  }
})();
