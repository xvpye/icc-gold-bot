// ICC alert bot. Runs on GitHub Actions every few minutes:
//  1. pulls closed 4H and 1H candles from OANDA
//  2. runs the ICC engine (engine.js)
//  3. sends a phone notification (ntfy and/or Telegram) for every new event
//  4. writes docs/data.json for the chart page and state.json for the next run
'use strict';

const fs = require('fs');
const path = require('path');
const ICC = require('./engine.js');

const env = (k, d) => (process.env[k] && process.env[k].trim()) || d;
const CFG = {
  source: env('DATA_SOURCE', 'twelvedata'), // "twelvedata" (works in the US) or "oanda"
  tdKey: env('TWELVEDATA_API_KEY'),
  tdSymbol: env('TD_SYMBOL', 'XAU/USD'),
  oandaKey: env('OANDA_API_KEY'),
  oandaEnv: env('OANDA_ENV', 'practice'), // "practice" or "live"
  instrument: env('INSTRUMENT', 'XAU_USD'),
  ntfyTopic: env('NTFY_TOPIC'),
  ntfyServer: env('NTFY_SERVER', 'https://ntfy.sh'),
  tgToken: env('TELEGRAM_BOT_TOKEN'),
  tgChat: env('TELEGRAM_CHAT_ID'),
  sendTest: env('SEND_TEST', 'false') === 'true',
};
const SYMBOL = CFG.instrument.replace('_', '');
const ROOT = __dirname;
const STATE_FILE = path.join(ROOT, 'state.json');
const DATA_FILE = path.join(ROOT, 'docs', 'data.json');

async function candles(granularity, count) {
  const host = CFG.oandaEnv === 'live' ? 'api-fxtrade.oanda.com' : 'api-fxpractice.oanda.com';
  // dailyAlignment 17 + New York time = same 4H bars as TradingView's OANDA:XAUUSD
  const url = `https://${host}/v3/instruments/${CFG.instrument}/candles?granularity=${granularity}&count=${count}&price=M&dailyAlignment=17&alignmentTimezone=America%2FNew_York`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch(url, { headers: { Authorization: `Bearer ${CFG.oandaKey}` } });
    if (r.ok) {
      const j = await r.json();
      return j.candles
        .filter((c) => c.complete)
        .map((c) => [Math.floor(Date.parse(c.time) / 1000), +c.mid.o, +c.mid.h, +c.mid.l, +c.mid.c]);
    }
    const text = await r.text();
    if (r.status === 401) throw new Error('OANDA rejected the API key (401). Check the OANDA_API_KEY secret and OANDA_ENV.');
    if (attempt === 3) throw new Error(`OANDA ${granularity} candles failed: ${r.status} ${text.slice(0, 200)}`);
    await new Promise((res) => setTimeout(res, 2000 * attempt));
  }
}

// ---- Twelve Data: one 1H request per run; 4H bars are built from 1H bars on New York 5 PM boundaries
// (the same 4H candles TradingView shows for OANDA:XAUUSD).
const nyFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function nyOffsetSec(t) {
  const p = Object.fromEntries(nyFmt.formatToParts(new Date(t * 1000)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) / 1000 - t;
}
function to4H(h1, nowSec) {
  const out = [];
  for (const b of h1) {
    const off = nyOffsetSec(b[0]);
    const local = b[0] + off;
    const start = Math.floor((local - 17 * 3600) / 14400) * 14400 + 17 * 3600 - off;
    const last = out[out.length - 1];
    if (!last || last[0] !== start) out.push([start, b[1], b[2], b[3], b[4]]);
    else { last[2] = Math.max(last[2], b[2]); last[3] = Math.min(last[3], b[3]); last[4] = b[4]; }
  }
  if (out.length && out[out.length - 1][0] + 14400 > nowSec) out.pop(); // drop the 4H bar still forming
  return out;
}
async function twelveData() {
  const url = `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(CFG.tdSymbol)}&interval=1h&outputsize=2500&timezone=UTC&order=asc&apikey=${CFG.tdKey}`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await fetch(url);
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.status !== 'error' && Array.isArray(j.values)) {
      const now = Math.floor(Date.now() / 1000);
      const h1 = j.values
        .map((v) => [Math.floor(Date.parse(v.datetime.replace(' ', 'T') + 'Z') / 1000), +v.open, +v.high, +v.low, +v.close])
        .filter((b) => b[0] + 3600 <= now) // closed bars only
        .filter((b) => b[2] > b[3]) // drop empty weekend/holiday bars (no price movement)
        .sort((a, b) => a[0] - b[0]);
      return { h1, h4: to4H(h1, now) };
    }
    const msg = j.message || `${r.status}`;
    if (j.code === 401 || r.status === 401) throw new Error('Twelve Data rejected the API key. Check the TWELVEDATA_API_KEY secret.');
    if (j.code === 403) throw new Error(`Twelve Data plan has no access to ${CFG.tdSymbol}: ${msg}`);
    if (attempt === 3) throw new Error(`Twelve Data failed: ${msg}`);
    await new Promise((res) => setTimeout(res, 8000 * attempt)); // free plan: 8 requests per minute
  }
}

async function getBars() {
  if (CFG.source === 'oanda') {
    if (!CFG.oandaKey) throw new Error('Missing OANDA_API_KEY secret.');
    const [h4, h1] = await Promise.all([candles('H4', 600), candles('H1', 2500)]);
    return { h4, h1, source: 'OANDA' };
  }
  if (!CFG.tdKey) throw new Error('Missing TWELVEDATA_API_KEY secret.');
  const { h1, h4 } = await twelveData();
  return { h4, h1, source: 'Twelve Data' };
}

async function notify(title, body, tags) {
  const sent = [];
  if (CFG.ntfyTopic) {
    const r = await fetch(`${CFG.ntfyServer}/${encodeURIComponent(CFG.ntfyTopic)}`, {
      method: 'POST',
      headers: { Title: title, Tags: tags || 'chart_with_upwards_trend', Priority: '4' },
      body,
    });
    sent.push(`ntfy ${r.status}`);
  }
  if (CFG.tgToken && CFG.tgChat) {
    // (chat id comes from the TELEGRAM_CHAT_ID secret, or is found automatically - see findTelegramChat)
    const r = await fetch(`https://api.telegram.org/bot${CFG.tgToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: CFG.tgChat, text: `${title}\n${body}` }),
    });
    sent.push(`telegram ${r.status}`);
  }
  if (!sent.length) console.log('No notification channel set (NTFY_TOPIC or TELEGRAM_*).');
  console.log(`notify: ${title} | ${body} -> ${sent.join(', ')}`);
}

// If only the bot token is set, find the chat of whoever last messaged the bot (send it /start once).
async function findTelegramChat(prevState) {
  if (!CFG.tgToken || CFG.tgChat) return;
  if (prevState && prevState.tgChat) { CFG.tgChat = String(prevState.tgChat); return; }
  try {
    const r = await fetch(`https://api.telegram.org/bot${CFG.tgToken}/getUpdates`);
    const j = await r.json();
    if (!j.ok) { console.log('Telegram token problem:', j.description); return; }
    const msgs = (j.result || []).map((u) => u.message || u.edited_message || u.channel_post).filter(Boolean);
    const last = msgs[msgs.length - 1];
    if (last) { CFG.tgChat = String(last.chat.id); console.log('Telegram chat found.'); }
    else console.log('Telegram: no chat yet. Open your bot in Telegram and send /start.');
  } catch (e) {
    console.log('Telegram lookup failed:', e.message);
  }
}

const TAGS = {
  INDICATION: 'warning',
  ZONE: 'eyes',
  TRIGGER: 'rotating_light',
  TARGET_HIT: 'white_check_mark',
  STOPPED: 'x',
  INVALIDATED: 'no_entry',
};

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return fallback;
  }
}

function writeIfChanged(file, obj) {
  const text = JSON.stringify(obj, null, 1) + '\n';
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (old !== text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return true;
  }
  return false;
}

(async () => {
  const prevState = readJSON(STATE_FILE, null);
  await findTelegramChat(prevState);

  if (CFG.sendTest) {
    await notify(`${SYMBOL} ICC bot: test`, 'If you can read this, alerts reach your phone.', 'bell');
  }

  const { h4, h1, source } = await getBars();
  if (h1.length < 300 || h4.length < 50) throw new Error(`Not enough price history (${h1.length} 1H / ${h4.length} 4H bars).`);
  const result = ICC.run(h4, h1);
  const prev = prevState;
  const lastSent = prev ? prev.lastEventTime || 0 : null;

  const fresh = lastSent === null ? [] : result.events.filter((e) => e.time > lastSent);
  for (const ev of fresh) {
    const d = ICC.describe(ev, SYMBOL);
    await notify(d.title, d.body, TAGS[ev.type]);
  }

  if (lastSent === null) {
    const st = result.state;
    const side = st.bias === -1 ? 'SELL' : st.bias === 1 ? 'BUY' : 'no';
    await notify(
      `${SYMBOL} ICC bot is running`,
      st.bias === 0
        ? 'No active 4H setup. You will get an alert on the next 4H indication.'
        : `Active ${side} setup. 50% zone ${st.zoneLevel.toFixed(2)}, invalid beyond ${st.leg.toFixed(2)}. Zone reached: ${st.zoneReached ? 'yes' : 'no'}.`,
      'robot'
    );
  }

  const lastEventTime = result.events.length ? result.events[result.events.length - 1].time : 0;
  // the Telegram chat id is only a number that lets this bot reach you; it can't be used to read your chats
  const remembered = !process.env.TELEGRAM_CHAT_ID && CFG.tgChat ? { tgChat: CFG.tgChat } : {};
  writeIfChanged(STATE_FILE, Object.assign({ lastEventTime: Math.max(lastEventTime, lastSent || 0) }, remembered));

  const lastBar = h1[h1.length - 1];
  writeIfChanged(DATA_FILE, {
    symbol: SYMBOL,
    source,
    asOf: lastBar[0] + 3600,
    lastClose: lastBar[4],
    state: result.state,
    events: result.events.slice(-40),
    swings: result.swings.slice(-30),
    h4: h4.slice(-200),
    h1: h1.slice(-500),
  });

  console.log(`Done. ${fresh.length} new event(s). State:`, JSON.stringify(result.state));
})().catch(async (err) => {
  console.error(err);
  process.exitCode = 1;
});
