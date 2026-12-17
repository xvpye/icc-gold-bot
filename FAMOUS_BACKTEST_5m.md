# Famous strategies on gold (5-minute base bars)

Data 2025-12-17 → 2026-12-17. Test = last 120 days. Cost $0.4/oz per trade.

| Family | Versions | Positive in test | Positive in train AND test |
|---|---|---|---|
| ICT Silver Bullet | 18 | 13 | 2 |
| RSI(2) mean reversion | 24 | 20 | 7 |
| VWAP trend | 6 | 4 | 1 |
| VWAP reversion | 12 | 4 | 1 |
| Turtle breakout | 6 | 2 | 0 |

## ICT Silver Bullet

Top 4 by TRAIN:

| Version | Trades | Win | PF | Train R (n) | Test R (n) | By year | Max DD | Avg risk |
|---|---|---|---|---|---|---|---|---|
| NY PM 14-15 | 2R | bias daily trend | 144 | 40% | 1.03 | 14.14 (94) | **-11.82** (50) | 2026: 2.33 | -16.18 | $6.00 |
| NY AM 10-11 | 3R | bias none | 229 | 39% | 1.15 | 6.17 (154) | **14.9** (75) | 2025: 5.42, 2026: 15.67 | -13.09 | $11.57 |
| NY PM 14-15 | 3R | bias daily trend | 144 | 35% | 0.92 | 3.73 (94) | **-11.61** (50) | 2026: -7.87 | -23.24 | $6.00 |
| NY AM 10-11 | 2R | bias none | 229 | 42% | 1.08 | 3.63 (154) | **6.54** (75) | 2025: 3.46, 2026: 6.71 | -14.79 | $11.57 |

## RSI(2) mean reversion

Top 4 by TRAIN:

| Version | Trades | Win | PF | Train R (n) | Test R (n) | By year | Max DD | Avg risk |
|---|---|---|---|---|---|---|---|---|
| 4h | RSI2 < 5 | stop 1.5 ATR | long + short | trend sma200 | 34 | 65% | 1.66 | 4.97 (23) | **0.14** (11) | 2026: 5.1 | -2.52 | $68.13 |
| 4h | RSI2 < 10 | stop 1.5 ATR | long + short | trend sma200 | 61 | 62% | 1.5 | 3.21 (38) | **4.27** (23) | 2026: 7.45 | -1.66 | $65.12 |
| 4h | RSI2 < 5 | stop 1.5 ATR | long only | trend sma200 | 10 | 60% | 3.07 | 2.27 (6) | **0.29** (4) | 2026: 2.56 | -1.13 | $67.82 |
| 4h | RSI2 < 10 | stop 1.5 ATR | long only | trend sma200 | 17 | 59% | 1.51 | 1.18 (11) | **1.08** (6) | 2026: 2.24 | -1.24 | $68.27 |

## VWAP trend

Top 4 by TRAIN:

| Version | Trades | Win | PF | Train R (n) | Test R (n) | By year | Max DD | Avg risk |
|---|---|---|---|---|---|---|---|---|
| London+NY 3-12 | daily filter on (R = 1 ATR) | 588 | 18% | 1.06 | 0.2 (351) | **37.5** (237) | 2026: 37.66 | -147.26 | $4.95 |
| COMEX 8:20-13:30 | daily filter on (R = 1 ATR) | 392 | 22% | 0.93 | -36.76 (230) | **8.81** (162) | 2026: -28.07 | -79.43 | $5.67 |
| NY 9:30-16 | daily filter on (R = 1 ATR) | 382 | 23% | 0.88 | -70.59 (235) | **21.93** (147) | 2026: -48.72 | -97.75 | $5.95 |
| COMEX 8:20-13:30 | daily filter off (R = 1 ATR) | 1044 | 21% | 0.88 | -78.39 (716) | **-59.19** (328) | 2025: -81.08, 2026: -56.59 | -159.43 | $5.61 |

## VWAP reversion

Top 4 by TRAIN:

| Version | Trades | Win | PF | Train R (n) | Test R (n) | By year | Max DD | Avg risk |
|---|---|---|---|---|---|---|---|---|
| NY 9:30-16 | fade 3 ATR from VWAP | daily filter on | 340 | 33% | 1.05 | 16.02 (222) | **-5.04** (118) | 2026: 10.99 | -21.22 | $11.11 |
| London+NY 3-12 | fade 3 ATR from VWAP | daily filter on | 568 | 29% | 1.02 | 6.63 (347) | **0.69** (221) | 2026: 7.4 | -34.22 | $9.05 |
| COMEX 8:20-13:30 | fade 3 ATR from VWAP | daily filter on | 358 | 35% | 1.1 | -2.62 (236) | **24.95** (122) | 2026: 22.37 | -28.09 | $10.61 |
| NY 9:30-16 | fade 2 ATR from VWAP | daily filter on | 407 | 32% | 0.98 | -4.1 (267) | **-1.91** (140) | 2026: -5.94 | -28.43 | $10.98 |

## Turtle breakout

Top 4 by TRAIN:

| Version | Trades | Win | PF | Train R (n) | Test R (n) | By year | Max DD | Avg risk |
|---|---|---|---|---|---|---|---|---|
| 1h bars | 20-bar breakout, 10-bar exit, 2N stop | 309 | 31% | 1.09 | 30.81 (201) | **-13.64** (108) | 2025: -0.14, 2026: 17.39 | -28.36 | $34.61 |
| 1h bars | 55-bar breakout, 20-bar exit, 2N stop | 157 | 24% | 1.15 | 21.28 (105) | **-4.67** (52) | 2025: 3.13, 2026: 13.58 | -28.6 | $36.18 |
| 4h bars | 20-bar breakout, 10-bar exit, 2N stop | 72 | 33% | 1.21 | 10.55 (47) | **-2.56** (25) | 2025: 1.76, 2026: 6.14 | -9.97 | $76.81 |
| daily bars | 20-bar breakout, 10-bar exit, 2N stop | 9 | 56% | 1.09 | -0.93 (7) | **1.3** (2) | 2026: 0.37 | -3.65 | $225.31 |

## Positive in train AND test (20+ trades)

| Version | Trades | Win | PF | Train R (n) | Test R (n) | By year | Max DD | Avg risk |
|---|---|---|---|---|---|---|---|---|
| NY AM 10-11 | 3R | bias none | 229 | 39% | 1.15 | 6.17 (154) | **14.9** (75) | 2025: 5.42, 2026: 15.67 | -13.09 | $11.57 |
| NY AM 10-11 | 2R | bias none | 229 | 42% | 1.08 | 3.63 (154) | **6.54** (75) | 2025: 3.46, 2026: 6.71 | -14.79 | $11.57 |
| 4h | RSI2 < 10 | stop 1.5 ATR | long + short | trend sma200 | 61 | 62% | 1.5 | 3.21 (38) | **4.27** (23) | 2026: 7.45 | -1.66 | $65.12 |
| London+NY 3-12 | fade 3 ATR from VWAP | daily filter on | 568 | 29% | 1.02 | 6.63 (347) | **0.69** (221) | 2026: 7.4 | -34.22 | $9.05 |
| London+NY 3-12 | daily filter on (R = 1 ATR) | 588 | 18% | 1.06 | 0.2 (351) | **37.5** (237) | 2026: 37.66 | -147.26 | $4.95 |
| 4h | RSI2 < 5 | stop 1.5 ATR | long + short | trend sma200 | 34 | 65% | 1.66 | 4.97 (23) | **0.14** (11) | 2026: 5.1 | -2.52 | $68.13 |
| 4h | RSI2 < 5 | stop 3 ATR | long + short | trend sma200 | 30 | 67% | 1.27 | 1.17 (20) | **0.01** (10) | 2026: 1.18 | -1.34 | $137.92 |
