// Checks which Nasdaq-100 symbols this Twelve Data plan can see, and whether they have overnight (non 9:30-16:00 ET) bars.
// Prints the best symbol on the last line as BEST=<symbol>. Spaced out so the live bot keeps its request budget.
const D = require('./data');
const key = (process.env.TWELVEDATA_API_KEY || '').trim();
const syms = (process.env.PROBE_SYMBOLS || 'NQ,NDX,NQ1!,MNQ,NAS100,US100,IXIC,QQQ').split(',');
(async () => {
  const ok = [];
  for (const s of syms) {
    try {
      const b = await D.twelveDataPage(key, s, 500, null, '15min');
      const night = b.filter((x) => { const h = new Date(x[0] * 1000).getUTCHours(); return h >= 22 || h < 12; }).length; // 5 PM-7 AM ET
      console.log(`${s}: ${b.length} bars, overnight bars ${night}, last ${b.length ? new Date(b[b.length - 1][0] * 1000).toISOString() : '-'} close ${b.length ? b[b.length - 1][4] : '-'}`);
      if (b.length) ok.push({ s, night, n: b.length });
    } catch (e) { console.log(`${s}: ${e.message.slice(0, 140)}`); }
    await D.sleep(11000);
  }
  ok.sort((a, b) => b.night - a.night || b.n - a.n);
  console.log(`BEST=${ok.length ? ok[0].s : ''}`);
})();
