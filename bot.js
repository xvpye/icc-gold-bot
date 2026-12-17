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
  // real phone call through Twilio
  twSid: env('TWILIO_ACCOUNT_SID'),
  twToken: env('TWILIO_AUTH_TOKEN'),
  twFrom: env('TWILIO_FROM'), // your Twilio number, like +15715551234
  callTo: env('CALL_TO'), // your cell, like +17035551234
};
const SYMBOL = CFG.instrument.replace('_', '');
const ROOT = __dirname;
const STATE_FILE = path.join(ROOT, 'state.json');
const DATA_FILE = path.join(ROOT, 'docs', 'data.json');
const TRADES_FILE = path.join(ROOT, 'docs', 'trades.json');
const RR = ICC.DEFAULTS.rr;
const f2 = (x) => (x == null ? '-' : Number(x).toFixed(2));

async function getBars() {
  const now = Math.floor(Date.now() / 1000);
  if (CFG.source === 'oanda') {
    if (!CFG.oandaKey) throw new Error('Missing OANDA_API_KEY secret.');
    const [h4, h1] = await Promise.all([D.oandaCandles(CFG, 'H4', 600), D.oandaCandles(CFG, 'H1', 2500)]);
    return { h4, h1, source: 'OANDA' };
  }
  if (!CFG.tdKey) throw new Error('Missing TWELVEDATA_API_KEY secret.');
  const h1 = (await D.twelveDataPage(CFG.tdKey, CFG.tdSymbol, 2500)).filter((b) => b[0] + 3600 <= now);
  return { h1, h4: D.group(h1, 14400, now), source: 'Twelve Data' };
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

function statusLine(st, lastClose) {
  if (st.openTrade) {
    const t = st.openTrade;
    return `${t.dir === -1 ? 'SELL' : 'BUY'} trade open from ${f2(t.entry)}: stop ${f2(t.stop)}, target ${f2(t.target)}. Last close ${f2(lastClose)}.`;
  }
  if (st.bias === 0) return `No active 4H setup. Last close ${f2(lastClose)}.`;
  const side = st.bias === -1 ? 'SELL' : 'BUY';
  if (st.zoneReached) return `${side} setup in the 50% zone, waiting for the 1H trigger${st.triggerLevel != null ? ` (close ${st.bias === -1 ? 'below' : 'above'} ${f2(st.triggerLevel)})` : ''}. Last close ${f2(lastClose)}.`;
  return `${side} setup waiting for the pullback to ${f2(st.zoneLevel)}. Invalid beyond ${f2(st.leg)}. Last close ${f2(lastClose)}.`;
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

    const { h4, h1, source } = await getBars();
    if (h1.length < 300 || h4.length < 50) throw new Error(`Not enough price history (${h1.length} 1H / ${h4.length} 4H bars).`);
    const result = ICC.run(h4, h1);
    const st = result.state;
    const lastClose = h1[h1.length - 1][4];

    // filters that held up in the 3-year backtest: trade with the daily trend, entry during London/NY hours
    const F = D.makeFilters(h1, Math.floor(Date.now() / 1000));
    const trendTxt = (dir, t) => { const tr = F.trendAt(t); return tr === 0 ? 'unknown' : tr === dir ? 'agrees ✅' : 'against ❌'; };

    // trade log: everything in the data window, plus the forward test since the bot started
    const all = D.tradesFromRun(result, RR).map((t) => Object.assign(t, { filters: F.check(t) }));
    const forward = all.filter((t) => t.time >= state.startedAt);
    const fwdScore = D.score(forward);
    const fwdFiltered = D.score(forward.filter((t) => t.filters.pass));

    // new events -> alerts
    const lastSent = prev ? prev.lastEventTime || 0 : null;
    const fresh = lastSent === null ? [] : result.events.filter((e) => e.time > lastSent && e.type !== 'FILTERED');
    for (const ev of fresh) {
      const d = ICC.describe(ev, SYMBOL);
      let extra = '';
      if (ev.type === 'INDICATION' || ev.type === 'ZONE') extra = `\nDaily trend ${trendTxt(ev.bias, ev.time)}`;
      if (ev.type === 'TRIGGER') {
        const c = F.check(ev.trade);
        extra = `\nDaily trend ${c.trend ? 'agrees ✅' : 'against ❌'} | London/NY hours ${c.session ? '✅' : '❌'}\n${c.pass ? 'PASSES both filters (the version that held up in the 3-year backtest).' : 'Does NOT pass both filters. The backtest says skip or paper trade only.'}`;
      }
      if (ev.type === 'TARGET_HIT' || ev.type === 'STOPPED') extra = `\n${scoreLine(fwdScore)}\nFiltered trades only: ${fwdFiltered.trades} trades, ${fwdFiltered.totalR >= 0 ? '+' : ''}${fwdFiltered.totalR}R`;
      await notify(d.title, d.body + extra);
      if (ev.type === 'TRIGGER') {
        const t = ev.trade, c = F.check(t);
        if (!CFG.callOnlyFiltered || c.pass) {
          await call(`Gold ${t.dir === -1 ? 'sell' : 'buy'} signal now. Entry ${Math.round(t.entry)}. Stop ${Math.round(t.stop)}. Target ${Math.round(t.target)}. ${c.pass ? 'It passes both filters.' : 'It does not pass the filters.'} Check Telegram.`);
        }
      }
    }
    if (lastSent === null) await notify(`${SYMBOL} ICC bot is running`, statusLine(st, lastClose));
    if (result.events.length) state.lastEventTime = Math.max(result.events[result.events.length - 1].time, lastSent || 0);
    else state.lastEventTime = lastSent || 0;

    // recovered after an error
    if (state.lastError) {
      await notify(`${SYMBOL} ICC bot is working again`, statusLine(st, lastClose));
      delete state.lastError;
      delete state.lastErrorAt;
    }

    // daily check-in, Monday-Friday after CHECKIN_HOUR New York time
    const n = D.ny(nowSec);
    if (!['Sat', 'Sun'].includes(n.weekday) && n.hour >= CFG.checkinHour && state.lastCheckin !== n.date) {
      const dTrend = F.trendAt(nowSec);
      await notify(`${SYMBOL} ICC daily check-in`, `${statusLine(st, lastClose)}\nDaily trend: ${dTrend === 1 ? 'up' : dTrend === -1 ? 'down' : 'unknown'}${st.bias !== 0 ? (dTrend === st.bias ? ' (agrees with the setup ✅)' : ' (against the setup ❌)') : ''}\n${scoreLine(fwdScore)}\nChart: https://${process.env.GITHUB_REPOSITORY_OWNER || 'you'}.github.io/${(process.env.GITHUB_REPOSITORY || '/icc-gold-bot').split('/')[1]}/`);
      state.lastCheckin = n.date;
    }

    writeIfChanged(TRADES_FILE, {
      startedAt: state.startedAt,
      rr: RR,
      forward: { score: fwdScore, filteredScore: fwdFiltered, trades: forward },
      dailyTrend: F.trendAt(nowSec),
      window: { score: D.score(all), trades: all.slice(-30), from: h1[0][0] },
    });
    writeIfChanged(DATA_FILE, {
      symbol: SYMBOL, source,
      asOf: h1[h1.length - 1][0] + 3600,
      lastClose, state: st,
      events: result.events.filter((e) => e.type !== 'FILTERED').slice(-40),
      swings: result.swings.slice(-30),
      h4: h4.slice(-200), h1: h1.slice(-500),
    });
    console.log(`Done. ${fresh.length} new event(s). ${scoreLine(fwdScore)}. State:`, JSON.stringify(st));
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
