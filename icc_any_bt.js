// Sci ICC rules on any 15m file. Usage: node icc_any_bt.js data/nq_15m.csv COST BUFFER
// Same 192-version grid as the gold test; train = all but last 365 days, test = last 365 days.
const fs = require('fs');
const S = require('./sci');
const file = process.argv[2], COST = +process.argv[3], BUF = +process.argv[4];
const m15 = fs.readFileSync(file, 'utf8').trim().split('\n').slice(1).map((l) => l.split(',').map(Number));
const lastT = m15[m15.length - 1][0], split = lastT - 365 * 86400;
const yr = (t) => new Date(t * 1000).toISOString().slice(0, 4);
const sessions = { 'NY 8-12': [480, 720], 'NY 9:30-12': [570, 720], 'London+NY 3-12': [180, 720], 'any time': null };
const rows = [];
const run = (name, opt) => {
  const tr = S.run(m15, Object.assign({ cost: COST, buffer: BUF }, opt));
  const by = {}; for (const x of tr) (by[yr(x.t)] = by[yr(x.t)] || []).push(x);
  rows.push({ name, all: S.stats(tr), train: S.stats(tr.filter((x) => x.t < split)), test: S.stats(tr.filter((x) => x.t >= split)), years: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, S.stats(v).totalR])) });
};
const LIVE = { n1h: 3, n4h: 2, n15: 2, align4h: false, dailyTrend: true, session: [180, 720], tpMode: 3, minRR: 1 };
run('LIVE GOLD SETTINGS', LIVE);
run('LIVE but NY 9:30-16:00', Object.assign({}, LIVE, { session: [570, 960] }));
for (const [sn, sv] of Object.entries(sessions)) for (const align4h of [true, false]) for (const dailyTrend of [false, true]) for (const tpMode of ['tp1', 'runner', 3]) for (const minRR of [1, 2]) for (const n1h of [2, 3])
  run(`${sn} | 4H ${align4h ? 'on' : 'off'} | daily ${dailyTrend ? 'on' : 'off'} | ${typeof tpMode === 'number' ? tpMode + 'R' : tpMode} | minRR ${minRR} | piv ${n1h}`, { session: sv, align4h, dailyTrend, tpMode, minRR, n1h });
const fmt = (r) => `| ${r.name} | ${r.all.n} | ${r.all.winRate}% | ${r.all.pf} | ${r.train.totalR} | **${r.test.totalR}** | ${Object.entries(r.years).map(([k, v]) => `${k}: ${v}`).join(', ')} | ${r.all.maxDD} |`;
const grid = rows.slice(2);
let md = `# Sci ICC on ${file} — cost ${COST}, stop buffer ${BUF}\n\nGrid: ${grid.filter((r) => r.test.totalR > 0).length}/${grid.length} positive in test, ${grid.filter((r) => r.test.totalR > 0 && r.train.totalR > 0).length}/${grid.length} positive in train AND test.\n\n| Version | Trades | Win | PF | Train R | Test R | By year | Max DD |\n|---|---|---|---|---|---|---|---|\n`;
md += rows.slice(0, 2).map(fmt).join('\n') + '\n\nTop 8 by TRAIN:\n\n| Version | Trades | Win | PF | Train R | Test R | By year | Max DD |\n|---|---|---|---|---|---|---|---|\n';
md += grid.filter((r) => r.train.n >= 25).sort((a, b) => b.train.totalR - a.train.totalR).slice(0, 8).map(fmt).join('\n') + '\n';
console.log(md);
if (process.env.OUT) fs.writeFileSync(process.env.OUT, md);
