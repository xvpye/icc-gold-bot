// Backtest Sci's ICC rules on 15m gold history (data/xau_15m.csv).
// Train = everything except the last 365 days, test = last 365 days (never used for choosing settings).
const fs = require('fs');
const path = require('path');
const S = require('./sci');

const file = process.argv[2] || path.join(__dirname, 'data', 'xau_15m.csv');
const m15 = fs.readFileSync(file, 'utf8').trim().split('\n').slice(1).map((l) => l.split(',').map(Number));
const lastT = m15[m15.length - 1][0];
const split = lastT - 365 * 86400;
const fmt = (t) => new Date(t * 1000).toISOString().slice(0, 10);

const sessions = { 'NY 8-12': [480, 720], 'NY 9:30-12': [570, 720], 'London+NY 3-12': [180, 720], 'any time': null };
const grid = [];
for (const [sn, sv] of Object.entries(sessions))
  for (const align4h of [true, false])
    for (const dailyTrend of [false, true])
      for (const tpMode of ['tp1', 'runner', 3])
        for (const minRR of [1, 2])
          for (const n1h of [2, 3])
            grid.push({ name: `${sn} | 4H ${align4h ? 'on' : 'off'} | daily ${dailyTrend ? 'on' : 'off'} | ${typeof tpMode === 'number' ? tpMode + 'R' : tpMode} | minRR ${minRR} | piv ${n1h}`, opt: { session: sv, align4h, dailyTrend, tpMode, minRR, n1h } });

const sciDefault = { name: 'SCI DEFAULT (NY 8-12, 4H+1H+15m aligned, TP1, minRR 1)', opt: {} };

function evalCfg(c) {
  const tr = S.run(m15, c.opt);
  const train = tr.filter((x) => x.t < split), test = tr.filter((x) => x.t >= split);
  const months = (lastT - m15[0][0]) / (30.4 * 86400);
  return { name: c.name, opt: c.opt, all: S.stats(tr), train: S.stats(train), test: S.stats(test), perMonth: +(tr.length / months).toFixed(1), trades: tr };
}

const base = evalCfg(sciDefault);
const results = grid.map(evalCfg);
// choose on TRAIN only: need enough trades, rank by total R then profit factor
const ranked = results.filter((r) => r.train.n >= 25).sort((a, b) => b.train.totalR - a.train.totalR || b.train.pf - a.train.pf);
const best = ranked[0];

const byYear = (tr) => { const y = {}; for (const x of tr) { const k = fmt(x.t).slice(0, 4); (y[k] = y[k] || []).push(x); } return Object.fromEntries(Object.entries(y).map(([k, v]) => [k, S.stats(v)])); };
const row = (r) => `| ${r.name} | ${r.all.n} (${r.perMonth}/mo) | ${r.all.winRate}% | ${r.all.totalR} | ${r.train.totalR} (${r.train.n}) | **${r.test.totalR}** (${r.test.n}, ${r.test.winRate}%) | ${r.all.maxDD} | ${r.all.pf} |`;

let md = `# Sci ICC rules — gold 15m backtest\n\nData: ${fmt(m15[0][0])} → ${fmt(lastT)} (${m15.length} bars). Test year starts ${fmt(split)}. Costs $0.40/oz per trade.\n\n`;
md += `| Version | Trades | Win | Total R | Train R (n) | Test R (n, win) | Max DD R | PF |\n|---|---|---|---|---|---|---|---|\n`;
md += row(base) + '\n';
md += row(best) + ' ← best on train\n';
for (const r of ranked.slice(1, 8)) md += row(r) + '\n';
md += `\n## By year — Sci default\n${JSON.stringify(byYear(base.trades), null, 1)}\n\n## By year — best on train\n${JSON.stringify(byYear(best.trades), null, 1)}\n`;
md += `\n## How many of all ${results.length} versions were positive in the test year: ${results.filter((r) => r.test.totalR > 0).length}\n`;
md += `\n## Last 15 trades — Sci default\n| Date (UTC) | Side | Entry | Stop | TP | Exit | Why | R |\n|---|---|---|---|---|---|---|---|\n` + base.trades.slice(-15).map((x) => `| ${new Date(x.t * 1000).toISOString().slice(0, 16)} | ${x.dir === 1 ? 'BUY' : 'SELL'} | ${x.entry.toFixed(2)} | ${x.stop.toFixed(2)} | ${x.tp ? x.tp.toFixed(2) : '-'} | ${x.exit.toFixed(2)} | ${x.why} | ${x.R.toFixed(2)} |`).join('\n') + '\n';
fs.writeFileSync(path.join(__dirname, 'SCI_BACKTEST.md'), md);
fs.writeFileSync(path.join(__dirname, 'sci_results.json'), JSON.stringify({ base: { ...base, trades: base.trades }, best: { ...best }, top: ranked.slice(0, 10).map((r) => ({ name: r.name, all: r.all, train: r.train, test: r.test })) }, null, 1));
console.log(md);
