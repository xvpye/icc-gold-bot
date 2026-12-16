# ICC gold bot

Watches gold (XAU/USD) every 5 minutes for the ICC setup (4H indication → 1H 50% correction → 1H continuation) and sends alerts to your phone. It runs free on GitHub, so it works with your computers off. It also keeps a live chart at your GitHub Pages address.

**Alerts you get:** new 4H indication · price in the 50% zone · SELL/BUY TRIGGER (entry, stop, 2R target) · 2R target hit · stop hit · setup invalidated.

Analysis only. It never places trades. Not financial advice.

---

## Setup (about 15 minutes)

### 1. Get a free gold data key (Twelve Data)
1. Sign up at https://twelvedata.com (free Basic plan).
2. Open **Account → API Keys** and copy your key.

> OANDA also works (set the `DATA_SOURCE` variable to `oanda` and add `OANDA_API_KEY`), but OANDA no longer offers gold to US-based accounts.

### 2. Set up phone notifications (ntfy)
1. Install the **ntfy** app (iPhone or Android).
2. Tap **+**, subscribe to a topic with a long random name nobody would guess, e.g. `jay-gold-icc-7k3x9q2m`. Anyone who knows the name can read it, so keep it private.

**Or use Telegram instead of (or as well as) ntfy:**
1. In Telegram, open **@BotFather**, send `/newbot`, pick a name and a username ending in `bot`.
2. BotFather replies with a **token**. Save it as the `TELEGRAM_BOT_TOKEN` secret (step 4).
3. Open your new bot in Telegram and tap **Start**. The bot finds your chat by itself on its next run (no chat ID needed; `TELEGRAM_CHAT_ID` is optional).

### 3. Put this code on GitHub
1. Make a free account at https://github.com and click **New repository**.
2. Name it `icc-gold-bot`, choose **Public** (public repos get unlimited free Actions minutes and free Pages; your keys stay hidden in Secrets), then **Create repository**.
3. Click **uploading an existing file**, drag in `README.md`, `bot.js`, `engine.js` and the `docs` folder, then **Commit changes**.
4. Add the schedule file: **Add file → Create new file**, type the name `.github/workflows/icc-alerts.yml` (the slashes make the folders), open `workflow-icc-alerts.yml` from this folder, copy everything in it, paste it into GitHub, then **Commit changes**.

### 4. Add your keys as Secrets
Repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Name | Value |
|---|---|
| `TWELVEDATA_API_KEY` | your Twelve Data key |
| `NTFY_TOPIC` | your ntfy topic name (if using ntfy) |
| `TELEGRAM_BOT_TOKEN` | your Telegram bot token (if using Telegram) |

### 5. Turn on the live chart
Repo → **Settings → Pages** → Source: **Deploy from a branch** → Branch **main**, folder **/docs** → **Save**.
Your chart will be at `https://YOUR-USERNAME.github.io/icc-gold-bot/` (it shows data after the bot's first run).

### 6. Start it and test
1. Repo → **Actions** tab → click **I understand my workflows, go ahead and enable them** if asked.
2. Click **ICC gold alerts → Run workflow**, tick **Send a test notification**, then **Run workflow**.
3. Within a minute your phone should get **"XAUUSD ICC bot: test"** and **"XAUUSD ICC bot is running"**.

After that it runs by itself every 5 minutes. GitHub sometimes delays scheduled runs by a few minutes.

---

## Settings (optional)
Repo → Settings → Secrets and variables → Actions → **Variables** tab:

| Variable | Default | What it does |
|---|---|---|
| `DATA_SOURCE` | `twelvedata` | or `oanda` |
| `TD_SYMBOL` | `XAU/USD` | Twelve Data symbol |
| `INSTRUMENT` | `XAU_USD` | OANDA instrument |
| `OANDA_ENV` | `practice` | `practice` or `live` (OANDA only) |

The rules themselves (50% zone, 2R target, swing sizes) are at the top of `engine.js` in `DEFAULTS`.

## If something goes wrong
- **No test notification:** check the `NTFY_TOPIC` secret matches the topic in the app exactly.
- **Red ❌ run in Actions:** open it and read the last lines. "rejected the API key" means the secret is wrong. "plan has no access" means the data plan doesn't include gold.
- **Chart says "data not found":** the bot hasn't finished its first successful run yet, or Pages isn't turned on.

## Files
- `engine.js` – the ICC rules (same logic as the TradingView indicator and the backtest).
- `bot.js` – gets prices, runs the rules, sends alerts, writes `docs/data.json`.
- `.github/workflows/icc-alerts.yml` – runs the bot every 5 minutes.
- `docs/index.html` – your chart.
