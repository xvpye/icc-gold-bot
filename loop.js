// Keeps one GitHub Actions run alive for ~5.5 hours and runs the scan right after every 15-minute candle closes,
// so alerts don't depend on GitHub's (often late) cron schedule. Saves state/chart data to the repo after each scan.
// Env: LOOP_MINUTES (default 330), CANDLE_DELAY_SEC (default 45: wait for the data provider to publish the candle).
const { execSync, spawnSync } = require('child_process');

const LOOP_MS = +(process.env.LOOP_MINUTES || 330) * 60000;
const DELAY = +(process.env.CANDLE_DELAY_SEC || 45);
const started = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd) => { try { return execSync(cmd, { stdio: 'pipe' }).toString().trim(); } catch (e) { return `ERR ${e.message.split('\n')[0]}`; } };

function scan(first) {
  const env = Object.assign({}, process.env);
  if (!first) env.SEND_TEST = 'false'; // only send the test on the first scan
  const r = spawnSync('node', ['bot.js'], { env, stdio: 'inherit', timeout: 120000 });
  if (r.status !== 0) console.log(`scan exited with ${r.status}`);
}

function save() {
  sh('git config user.name "icc-bot"');
  sh('git config user.email "icc-bot@users.noreply.github.com"');
  sh('git add -A state.json docs/');
  if (sh('git diff --cached --quiet && echo none') === 'none') return console.log('save: no changes');
  sh('git commit -m "ICC update"');
  for (let i = 0; i < 3; i++) {
    sh('git pull --rebase -X theirs --quiet');
    const out = sh('git push');
    if (!out.startsWith('ERR')) return console.log('save: pushed');
  }
  console.log('save: push failed (will retry next scan)');
}

(async () => {
  let first = true;
  while (true) {
    sh('git pull --rebase --quiet'); // pick up any code or state changes
    console.log(`\n=== scan at ${new Date().toISOString()} ===`);
    scan(first);
    save();
    first = false;
    // next 15-minute candle close + delay
    const now = Date.now();
    const next = Math.ceil((now / 1000 - DELAY) / 900) * 900 * 1000 + DELAY * 1000;
    const wait = next <= now ? next + 900000 - now : next - now;
    if (Date.now() + wait - started > LOOP_MS) { console.log('Loop time used up; the next scheduled run takes over.'); break; }
    await sleep(wait);
  }
})();
