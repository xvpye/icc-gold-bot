// Gold (CME/spot) is closed from Friday 17:00 to Sunday 18:00 New York time. Some feeds still publish flat "bars"
// in that gap; they are not tradable and distort structure, ranges and ATR. isClosed(t) is true for those bar times.
const { nyParts } = require('./sci.js');
const cache = new Map();
function isClosed(t) {
  const hb = t - (t % 3600);
  let v = cache.get(hb);
  if (v === undefined) {
    const p = nyParts(hb);
    v = p.wd === 'Sat' || (p.wd === 'Sun' && p.h < 18) || (p.wd === 'Fri' && p.h >= 17);
    cache.set(hb, v);
  }
  return v;
}
const clean = (bars) => bars.filter((b) => !isClosed(b[0]));
module.exports = { isClosed, clean };
if (require.main === module) {
  const fs = require('fs');
  const [inp, out] = process.argv.slice(2);
  const lines = fs.readFileSync(inp, 'utf8').trim().split('\n');
  const kept = lines.slice(1).filter((l) => !isClosed(+l.split(',')[0]));
  fs.writeFileSync(out, lines[0] + '\n' + kept.join('\n') + '\n');
  console.log(`${inp}: kept ${kept.length} of ${lines.length - 1} bars → ${out}`);
}
