# ICC gold backtest

XAU/USD, 2023-12-17 to 2026-12-16 (21,725 hourly candles from Twelve Data). Rules from engine.js: 4H indication, 1H pullback of 50%, 1H continuation entry, stop at the pullback extreme, 2R target. Each trade pays $0.5 in costs. One trade at a time.

| Version | Trades | Win rate | Avg R | Total R | Worst drawdown | Years profitable | 1st half | 2nd half |
|---|---|---|---|---|---|---|---|---|
| Base rules (4H/1H, 50% zone, 2R) | 115 | 32.2% | -0.06R | -6.88R | -19.11R | 2 of 4 | -4.98R | -1.9R |
| + London/NY session only | 58 | 31% | -0.1R | -5.52R | -12.9R | 1 of 4 | -3.11R | -2.41R |
| + with the daily trend only | 66 | 36.4% | +0.07R | +4.55R | -9.9R | 2 of 4 | -4.01R | +8.56R |
| + skip very tight stops | 115 | 32.2% | -0.06R | -6.88R | -19.11R | 2 of 4 | -4.98R | -1.9R |
| + session and daily trend | 31 | 41.9% | +0.23R | +7.26R | -4.21R | 2 of 4 | +2.53R | +4.73R |
| + all three filters | 31 | 41.9% | +0.23R | +7.26R | -4.21R | 2 of 4 | +2.53R | +4.73R |

## By year

| Version | 2023 | 2024 | 2025 | 2026 |
|---|---|---|---|---|
| Base rules (4H/1H, 50% zone, 2R) | +0.88R (2) | -3.57R (41) | -4.73R (37) | +0.54R (35) |
| + London/NY session only | – | -6.06R (26) | +0.71R (17) | -0.17R (15) |
| + with the daily trend only | – | -2.73R (20) | +3.64R (20) | +3.64R (26) |
| + skip very tight stops | +0.88R (2) | -3.57R (41) | -4.73R (37) | +0.54R (35) |
| + session and daily trend | – | +1.55R (13) | +5.82R (9) | -0.11R (9) |
| + all three filters | – | +1.55R (13) | +5.82R (9) | -0.11R (9) |

A filter is only worth keeping if it helps in most years and in both halves, not just in the total.

Past results don't guarantee future results. Not financial advice.
