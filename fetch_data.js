// Downloads several years of 15-minute XAU/USD bars from Twelve Data and saves them as data/xau_15m.csv
// so backtests can run offline. Usage: TWELVEDATA_API_KEY=... YEARS=3 node fetch_data.js
const fs = require('fs');
const path = require('path');
const D = require('./data');
(async () => {
  const key = (process.env.TWELVEDATA_API_KEY || '').trim();
  if (!key) throw new Error('Missing TWELVEDATA_API_KEY');
  const years = +(process.env.YEARS || 3);
  const interval = process.env.INTERVAL || '15min';
  const step = { '1min': 60, '5min': 300, '15min': 900 }[interval] || 900;
  const out = process.env.OUT || (interval === '15min' ? 'xau_15m.csv' : `xau_${interval.replace('min', 'm')}.csv`);
  const sym = process.env.TD_SYMBOL || 'XAU/USD';
  const from = Math.floor(Date.now() / 1000) - years * 365 * 86400;
  const map = new Map();
  let end = null;
  for (let page = 0; page < 200; page++) {
    const bars = await D.twelveDataPage(key, sym, 5000, end, interval);
    if (!bars.length) break;
    for (const b of bars) map.set(b[0], b);
    console.log(`page ${page + 1}: ${bars.length} bars from ${new Date(bars[0][0] * 1000).toISOString().slice(0, 16)}`);
    if (bars[0][0] <= from || bars.length < 100) break;
    end = new Date((bars[0][0] - step) * 1000).toISOString().slice(0, 19).replace('T', ' ');
    await D.sleep(+(process.env.FETCH_SLEEP_MS || 8500));
  }
  const rows = [...map.values()].filter((b) => b[0] >= from).sort((a, b) => a[0] - b[0]);
  fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
  fs.writeFileSync(path.join(__dirname, 'data', out), 't,o,h,l,c\n' + rows.map((b) => b.join(',')).join('\n') + '\n');
  console.log(`saved ${rows.length} bars ${new Date(rows[0][0] * 1000).toISOString()} → ${new Date(rows[rows.length - 1][0] * 1000).toISOString()}`);
})().catch((e) => { console.error(e.message); process.exit(1); });
