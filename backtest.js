// Long ICC backtest on gold, run on GitHub Actions with your Twelve Data key.
// Pulls several years of 1H candles, builds 4H and daily candles, and tests the 4H/1H ICC rules
// with and without filters. Writes BACKTEST.md (readable on GitHub) and docs/backtest.json (shown on the chart page).
'use strict';

const fs = require('fs');
const path = require('path');
const ICC = require('./engine.js');
const D = require('./data.js');

const env = (k, d) => (process.env[k] && process.env[k].trim()) || d;
const KEY = env('TWELVEDATA_API_KEY');
const SYMBOL = env('TD_SYMBOL', 'XAU/USD');
const YEARS = +env('BACKTEST_YEARS', '3');
const COST = 0.5; // spread + slippage per trade, in dollars per ounce
const RR = ICC.DEFAULTS.rr;

// ---- indicators used by the filters
function ema(values, n) {
  const k = 2 / (n + 1);
  const out = [];
  let e = null;
  values.forEach((v, i) => { e = e === null ? v : v * k + e * (1 - k); out.push(i >= n - 1 ? e : null); });
  return out;
}
function atr(bars, n) {
  const out = [];
  let a = null;
  bars.forEach((b, i) => {
    const tr = i === 0 ? b[2] - b[3] : Math.max(b[2] - b[3], Math.abs(b[2] - bars[i - 1][4]), Math.abs(b[3] - bars[i - 1][4]));
    a = a === null ? tr : (a * (n - 1) + tr) / n;
    out.push(i >= n ? a : null);
  });
  return out;
}

function stats(trades) {
  const s = D.score(trades);
  s.avgR = s.trades ? Math.round((s.totalR / s.trades) * 100) / 100 : 0;
  return s;
}

(async () => {
  if (!KEY) throw new Error('Missing TWELVEDATA_API_KEY secret.');
  const now = Math.floor(Date.now() / 1000);
  const from = now - Math.round(YEARS * 365.25 * 86400);
  console.log(`Downloading ${YEARS} years of 1H ${SYMBOL}...`);
  const h1 = (await D.twelveDataHistory(KEY, SYMBOL, from - 30 * 86400, console.log)).filter((b) => b[0] + 3600 <= now);
  if (h1.length < 2000) throw new Error(`Only ${h1.length} hourly candles came back; the data plan may limit history.`);
  const h4 = D.group(h1, 14400, now);
  const d1 = D.group(h1, 86400, now);
  console.log(`Got ${h1.length} 1H, ${h4.length} 4H, ${d1.length} daily candles from ${new Date(h1[0][0] * 1000).toISOString().slice(0, 10)}.`);

  // daily trend: last COMPLETED daily close vs its 50-day EMA, looked up by time
  const dEma = ema(d1.map((b) => b[4]), 50);
  const dailyTrendAt = (t) => {
    let lo = 0, hi = d1.length - 1, k = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (d1[m][0] + 86400 <= t) { k = m; lo = m + 1; } else hi = m - 1; }
    if (k < 0 || dEma[k] == null) return 0;
    return d1[k][4] > dEma[k] ? 1 : -1;
  };
  const a1 = atr(h1, 14);

  const filters = {
    session: (tr) => { const h = D.ny(tr.time).hour; return h >= 3 && h < 12; }, // trigger candle closes in London / NY morning
    trend: (tr) => dailyTrendAt(tr.time) === tr.dir, // trade only with the daily trend
    minRisk: (tr, i) => a1[i] != null && tr.risk >= 0.5 * a1[i], // skip stops tighter than half a normal 1H range
  };
  const variants = [
    { name: 'Base rules (4H/1H, 50% zone, 2R)', use: [] },
    { name: '+ London/NY session only', use: ['session'] },
    { name: '+ with the daily trend only', use: ['trend'] },
    { name: '+ skip very tight stops', use: ['minRisk'] },
    { name: '+ session and daily trend', use: ['session', 'trend'] },
    { name: '+ all three filters', use: ['session', 'trend', 'minRisk'] },
  ];

  const startTest = from; // the month before is warm-up for swings and EMAs
  const years = [...new Set(h1.filter((b) => b[0] >= startTest).map((b) => D.ny(b[0]).year))];
  const out = [];
  for (const v of variants) {
    const filter = v.use.length ? (tr, i) => v.use.every((k) => filters[k](tr, i)) : null;
    const res = ICC.run(h4, h1, { filter });
    const trades = D.tradesFromRun(res, RR)
      .filter((t) => t.result !== 'open' && t.time >= startTest)
      .map((t) => Object.assign(t, { R: Math.round(((t.result === 'win' ? RR * t.risk : -t.risk) - COST) / t.risk * 100) / 100 }));
    const byYear = years.map((y) => ({ year: y, ...stats(trades.filter((t) => D.ny(t.time).year === y)) }));
    const half = Math.floor(trades.length / 2);
    out.push({
      name: v.name, filters: v.use,
      all: stats(trades),
      firstHalf: stats(trades.slice(0, half)), secondHalf: stats(trades.slice(half)),
      years: byYear, yearsUp: byYear.filter((y) => y.trades && y.totalR > 0).length,
      last10: trades.slice(-10).map((t) => ({ time: t.time, dir: t.dir, R: t.R })),
    });
    console.log(`${v.name}: ${JSON.stringify(stats(trades))}`);
  }

  const fmtR = (x) => `${x > 0 ? '+' : ''}${x}R`;
  const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  const report = {
    symbol: SYMBOL, from: iso(startTest), to: iso(h1[h1.length - 1][0]), bars1h: h1.length, cost: COST, rr: RR,
    ranAt: iso(now), variants: out,
  };
  fs.mkdirSync(path.join(__dirname, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'docs', 'backtest.json'), JSON.stringify(report, null, 1) + '\n');

  let md = `# ICC gold backtest\n\n${SYMBOL}, ${report.from} to ${report.to} (${h1.length.toLocaleString()} hourly candles from Twelve Data). Rules from engine.js: 4H indication, 1H pullback of 50%, 1H continuation entry, stop at the pullback extreme, ${RR}R target. Each trade pays $${COST} in costs. One trade at a time.\n\n`;
  md += `| Version | Trades | Win rate | Avg R | Total R | Worst drawdown | Years profitable | 1st half | 2nd half |\n|---|---|---|---|---|---|---|---|---|\n`;
  for (const v of out) md += `| ${v.name} | ${v.all.trades} | ${v.all.winRate}% | ${fmtR(v.all.avgR)} | ${fmtR(v.all.totalR)} | ${fmtR(v.all.maxDrawdownR)} | ${v.yearsUp} of ${v.years.length} | ${fmtR(v.firstHalf.totalR)} | ${fmtR(v.secondHalf.totalR)} |\n`;
  md += `\n## By year\n\n| Version | ${years.join(' | ')} |\n|---|${years.map(() => '---').join('|')}|\n`;
  for (const v of out) md += `| ${v.name} | ${v.years.map((y) => (y.trades ? `${fmtR(y.totalR)} (${y.trades})` : '–')).join(' | ')} |\n`;
  md += `\nA filter is only worth keeping if it helps in most years and in both halves, not just in the total.\n\nPast results don't guarantee future results. Not financial advice.\n`;
  fs.writeFileSync(path.join(__dirname, 'BACKTEST.md'), md);
  console.log(md);

  // short summary to your phone
  const tg = env('TELEGRAM_BOT_TOKEN');
  const state = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'state.json'), 'utf8')); } catch (e) { return {}; } })();
  const chat = env('TELEGRAM_CHAT_ID') || state.tgChat;
  if (tg && chat) {
    const best = out.slice().sort((a, b) => b.all.avgR - a.all.avgR)[0];
    const text = `XAUUSD ICC backtest done (${report.from} to ${report.to})\n` + out.map((v) => `${v.name}: ${v.all.trades} trades, ${v.all.winRate}% win, ${fmtR(v.all.totalR)}, ${v.yearsUp}/${v.years.length} yrs up`).join('\n') + `\nBest avg: ${best.name}. Full table on your chart page.`;
    await fetch(`https://api.telegram.org/bot${tg}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text }) }).catch(() => {});
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
