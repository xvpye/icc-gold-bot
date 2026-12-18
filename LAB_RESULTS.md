# Strategy lab — gold, anchored walk-forward

Data 2023-12-18 → 2026-12-17 (weekend bars removed). Out-of-sample: 2024-12-17 → 2026-12-17 in 4 six-month folds; settings re-picked before each fold using only earlier data. Cost $0.4/oz; "2x cost" adds another $0.4/oz per trade.

| # | Strategy | Type | Versions | OOS trades | Win | OOS R | 2x cost R | PF | Max DD | Folds + | Fold R | Settings picked (last fold) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | London-session momentum into NY | session | 4 | 270 | 43% | **71.27** | 63.22 | 1.49 | -12.9 | 4/4 | 20.22 / 41.35 / 3.53 / 6.17 | daily=true flat=960 |
| 2 | Session momentum: London → NY (3:00-8:00 move, hold 8:00 to exit) | session | 4 | 270 | 43% | **71.27** | 63.22 | 1.49 | -12.9 | 4/4 | 20.22 / 41.35 / 3.53 / 6.17 | daily=true exit=1320 stopAtr=3 |
| 3 | Donchian / Turtle-style breakout | trend | 6 | 298 | 34% | **47.24** | 42.58 | 1.27 | -16.02 | 4/4 | 6.3 / 19.71 / 20.54 / 0.69 | tf=1h N=20 |
| 4 | MACD cross with EMA200 trend | trend | 4 | 181 | 39% | **44.68** | 42.69 | 1.61 | -7.02 | 4/4 | 14.72 / 2.73 / 12 / 15.24 | tf=1h tpR=none |
| 5 | LIVE: Asian range breakout | live | 1 | 252 | 60% | **40.75** | 34.61 | 1.47 | -6.24 | 4/4 | 7.96 / 6.21 / 15.37 / 11.21 | fixed |
| 6 | LIVE: Turtle 4h | live | 1 | 132 | 40% | **39.54** | 38.4 | 1.69 | -8.34 | 4/4 | 4.5 / 19.59 / 14.89 / 0.57 | fixed |
| 7 | EMA trend pullback | trend | 4 | 111 | 36% | **37.05** | 35.6 | 1.51 | -12.75 | 4/4 | 9.36 / 12.48 / 8.94 / 6.27 | tf=4h tpR=3 |
| 8 | NY open first-15m candle (ORB) | session | 2 | 265 | 30% | **90.73** | 73.19 | 1.47 | -21.49 | 3/4 | 12 / 30.39 / 49.29 / -0.94 | daily=true |
| 9 | Session momentum: NY open → close (8:30-10:00 move, hold 10:00 to exit) | session | 4 | 270 | 53% | **42.48** | 37 | 1.46 | -11.47 | 3/4 | 6.73 / 27.9 / 9.32 / -1.46 | daily=true exit=1320 stopAtr=3 |
| 10 | Inside-bar breakout | volatility | 4 | 230 | 44% | **41.41** | 37.66 | 1.34 | -12 | 3/4 | 38.29 / 3.89 / 2.27 / -3.04 | tf=4h tpR=2 |
| 11 | Previous-day high/low breakout | session | 4 | 348 | 34% | **31.87** | 19.97 | 1.14 | -13.28 | 3/4 | 7.84 / 12.47 / 12.43 / -0.87 | daily=false tpR=3 |
| 12 | Keltner channel breakout | trend | 4 | 359 | 34% | **31.13** | 25.1 | 1.17 | -15.63 | 3/4 | 1.32 / 5.93 / 26.5 / -2.62 | tf=1h k=1.5 |
| 13 | EMA crossover | trend | 4 | 71 | 35% | **27.16** | 25.51 | 1.63 | -12.02 | 3/4 | 12.56 / 14.42 / 0 / 0.19 | tf=4h fs=50/200 |
| 14 | LIVE: ICC (Sci rules) | live | 1 | 120 | 31% | **24.9** | 21.8 | 1.29 | -13.22 | 3/4 | 7.02 / 17.93 / -1.53 / 1.47 | fixed |
| 15 | Supertrend flip | trend | 4 | 135 | 43% | **21.83** | 20.51 | 1.48 | -8.04 | 3/4 | -1.76 / 7.61 / 4.29 / 11.7 | tf=1h mult=3 |
| 16 | Session momentum: Asia → London (19:00-3:00 move, hold 3:00 to exit) | session | 4 | 331 | 42% | **13.76** | 5.03 | 1.08 | -28.19 | 3/4 | 11.51 / -10.76 / 2.04 / 10.97 | daily=false exit=840 stopAtr=3 |
| 17 | Session momentum: NY AM → PM (9:30-12:00 move, hold 12:00 to exit) | session | 4 | 273 | 52% | **9.01** | 4.04 | 1.14 | -8.04 | 3/4 | 3.22 / 5.89 / 4.89 / -5 | daily=true exit=1350 stopAtr=3 |
| 18 | Bollinger squeeze breakout | volatility | 4 | 22 | 36% | **1.68** | 1.43 | 1.13 | -5.81 | 2/4 | 2.58 / -5.81 / 6.97 / -2.06 | tf=4h exit=2R |
| 19 | Bollinger mean reversion (with SMA200 trend) | mean reversion | 4 | 26 | 58% | **1.48** | 1.23 | 1.13 | -4.24 | 2/4 | -0.6 / -1.51 / 1.73 / 1.87 | tf=4h k=2.5 |
| 20 | NR7 breakout (narrowest day in 7) | volatility | 4 | 51 | 53% | **-0.16** | -0.49 | 0.99 | -3.09 | 2/4 | 2.13 / -0.75 / 1.17 / -2.72 | tpR=2 hold=1 |
| 21 | RSI(2) pullback (Connors) | mean reversion | 6 | 72 | 61% | **-3.3** | -4.03 | 0.83 | -6.77 | 1/4 | 1.13 / -2.69 / -1.18 / -0.56 | tf=daily th=5 |
| 22 | Previous-day high/low false-break fade | session | 2 | 240 | 35% | **-24.17** | -34.21 | 0.83 | -52.26 | 1/4 | 16.34 / -10 / -16.22 / -14.29 | tpR=2 |
| 23 | Sunday-open gap fade | session | 2 | 10 | 50% | **-2.73** | -3.24 | 0.49 | -3 | 0/4 | 0 / -0.61 / -2.12 / 0 | minGap=1 |

In-sample best (optimistic, for reference only):

| Strategy | Best settings | Trades | R |
|---|---|---|---|
| London-session momentum into NY | daily=true flat=960 | 379 | 68.04 |
| Session momentum: London → NY (3:00-8:00 move, hold 8:00 to exit) | daily=true exit=1320 stopAtr=3 | 379 | 68.04 |
| Donchian / Turtle-style breakout | tf=1h N=55 | 255 | 64.79 |
| MACD cross with EMA200 trend | tf=1h tpR=none | 632 | 76.82 |
| LIVE: Asian range breakout | fixed | 371 | 44.47 |
| LIVE: Turtle 4h | fixed | 202 | 54.23 |
| EMA trend pullback | tf=4h tpR=3 | 176 | 25.45 |
| NY open first-15m candle (ORB) | daily=true | 360 | 83.50 |
| Session momentum: NY open → close (8:30-10:00 move, hold 10:00 to exit) | daily=true exit=1320 stopAtr=3 | 380 | 44.50 |
| Inside-bar breakout | tf=4h tpR=2 | 352 | 49.42 |
| Previous-day high/low breakout | daily=false tpR=3 | 529 | 15.40 |
| Keltner channel breakout | tf=1h k=1.5 | 661 | 48.11 |
| EMA crossover | tf=4h fs=50/200 | 14 | 102.00 |
| LIVE: ICC (Sci rules) | fixed | 167 | 51.47 |
| Supertrend flip | tf=1h mult=2 | 592 | 39.95 |
| Session momentum: Asia → London (19:00-3:00 move, hold 3:00 to exit) | daily=true exit=1080 stopAtr=3 | 371 | 47.05 |
| Session momentum: NY AM → PM (9:30-12:00 move, hold 12:00 to exit) | daily=true exit=1350 stopAtr=3 | 376 | 22.57 |
| Bollinger squeeze breakout | tf=1h exit=middle band | 137 | 12.66 |
| Bollinger mean reversion (with SMA200 trend) | tf=4h k=2 | 62 | 11.11 |
| NR7 breakout (narrowest day in 7) | tpR=2 hold=1 | 72 | -1.84 |
| RSI(2) pullback (Connors) | tf=4h th=10 | 196 | 4.00 |
| Previous-day high/low false-break fade | tpR=2 | 387 | -15.93 |
| Sunday-open gap fade | minGap=1 | 11 | 0.50 |
