# Intraday methods on gold — 1-minute bars

Data 2025-12-17 → 2026-12-17. Test = last 120 days (not used to choose). Cost $0.4/oz per trade. Stop checked before target inside a bar.

| Family | Versions | Positive in test | Positive in train AND test |
|---|---|---|---|
| ORB London 3:00 | 72 | 9 | 0 |
| ORB COMEX 8:20 | 72 | 45 | 7 |
| ORB NY 9:30 | 72 | 51 | 22 |
| Asian→London | 48 | 39 | 30 |
| Momentum | 6 | 1 | 0 |
| **All** | 270 | 145 | 59 |

## ORB London 3:00

Top 5 by TRAIN result (what you'd have picked), with how they did in test:

| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |
|---|---|---|---|---|---|---|---|
| London 3:00 | 15m range | break | stop opp | hold to 8:00 | daily on | 126 | 28% | 1.02 | 16.06 (82) | **-13.96** (44, PF 0.58) | -18.78 | $10.07 |
| London 3:00 | 30m range | break | stop opp | hold to 8:00 | daily on | 124 | 37% | 1.1 | 10.44 (83) | **-3.01** (41, PF 0.88) | -14.33 | $12.72 |
| London 3:00 | 15m range | break | stop mid | hold to 8:00 | daily on | 126 | 15% | 0.91 | 7.23 (82) | **-18.36** (44, PF 0.55) | -32.09 | $5.43 |
| London 3:00 | 30m range | break | stop mid | hold to 8:00 | daily on | 124 | 23% | 1.03 | 5.24 (83) | **-1.93** (41, PF 0.94) | -22.83 | $6.76 |
| London 3:00 | 30m range | candle | stop opp | 2R | daily on | 118 | 34% | 0.87 | -2.29 (78) | **-7.73** (40, PF 0.73) | -16.97 | $9.66 |

## ORB COMEX 8:20

Top 5 by TRAIN result (what you'd have picked), with how they did in test:

| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |
|---|---|---|---|---|---|---|---|
| COMEX 8:20 | 5m range | candle | stop opp | hold to 13:30 | daily on | 136 | 16% | 1.31 | 24.47 (97) | **14** (39, PF 1.41) | -26.62 | $6.18 |
| COMEX 8:20 | 15m range | break | stop mid | 2R | daily on | 124 | 41% | 1.24 | 15.09 (82) | **3.52** (42, PF 1.13) | -9.38 | $9.34 |
| COMEX 8:20 | 15m range | break | stop mid | 3R | daily on | 124 | 33% | 1.22 | 14.55 (82) | **4.43** (42, PF 1.15) | -11.77 | $9.34 |
| COMEX 8:20 | 15m range | break | stop mid | hold to 13:30 | daily on | 124 | 21% | 1.02 | 10.35 (82) | **-8.47** (42, PF 0.74) | -17.14 | $9.34 |
| COMEX 8:20 | 5m range | break | stop mid | hold to 13:30 | daily on | 127 | 13% | 1.18 | 9.34 (88) | **12.67** (39, PF 1.35) | -39.59 | $5.66 |

## ORB NY 9:30

Top 5 by TRAIN result (what you'd have picked), with how they did in test:

| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |
|---|---|---|---|---|---|---|---|
| NY 9:30 | 5m range | break | stop mid | 2R | daily off | 265 | 42% | 1.29 | 43.18 (178) | **4.97** (87, PF 1.09) | -17.65 | $6.17 |
| NY 9:30 | 15m range | candle | stop opp | hold to 16:00 | daily on | 123 | 31% | 1.53 | 38.34 (75) | **8.04** (48, PF 1.28) | -25.03 | $13.67 |
| NY 9:30 | 15m range | candle | stop opp | hold to 16:00 | daily off | 257 | 28% | 1.08 | 32.88 (171) | **-17.87** (86, PF 0.7) | -53.91 | $13.56 |
| NY 9:30 | 5m range | candle | stop opp | hold to 16:00 | daily on | 121 | 24% | 1.6 | 24.54 (77) | **33.91** (44, PF 2.08) | -17.12 | $7.58 |
| NY 9:30 | 30m range | candle | stop opp | 3R | daily off | 260 | 37% | 1.12 | 20.54 (173) | **-2.37** (87, PF 0.96) | -20.15 | $18.09 |

## Asian→London

Top 5 by TRAIN result (what you'd have picked), with how they did in test:

| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |
|---|---|---|---|---|---|---|---|
| Asia 19:00–2:00 | trade till 12:00 | stop mid | hold | daily off | 234 | 50% | 1.61 | 48.07 (154) | **16.52** (80, PF 1.44) | -8.83 | $28.92 |
| Asia 19:00–3:00 | trade till 12:00 | stop mid | hold | daily off | 227 | 52% | 1.49 | 36.34 (147) | **11.47** (80, PF 1.31) | -9.02 | $30.61 |
| Asia 19:00–2:00 | trade till 12:00 | stop mid | hold | daily on | 121 | 50% | 2.04 | 34.61 (81) | **20.48** (40, PF 2.35) | -5.26 | $29.31 |
| Asia 19:00–2:00 | trade till 12:00 | stop opp | hold | daily off | 235 | 57% | 1.51 | 32.03 (154) | **0.28** (81, PF 1.01) | -8.22 | $56.29 |
| Asia 19:00–3:00 | trade till 12:00 | stop mid | hold | daily on | 115 | 55% | 1.94 | 29.44 (73) | **14.54** (42, PF 1.82) | -3.79 | $30.27 |

## Momentum

Top 5 by TRAIN result (what you'd have picked), with how they did in test:

| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |
|---|---|---|---|---|---|---|---|
| NY: prev 16:00→10:00 predicts 15:30–16:00 | daily on | 183 | 37% | 0.53 | -9.25 (124) | **-8.42** (59, PF 0.36) | -18.43 | $18.32 |
| NY: prev 16:00→10:00 predicts 10:00–16:00 | daily on | 183 | 31% | 0.85 | -18.72 (125) | **5.27** (58, PF 1.19) | -35.46 | $18.32 |
| NY: prev 16:00→10:00 predicts 15:30–16:00 | daily off | 361 | 35% | 0.62 | -20.08 (241) | **-7.64** (120, PF 0.68) | -33.3 | $17.59 |
| COMEX: prev 13:30→8:50 predicts 13:00–13:30 | daily on | 186 | 33% | 0.38 | -26.76 (132) | **-3.34** (54, PF 0.65) | -31.48 | $17.72 |
| COMEX: prev 13:30→8:50 predicts 13:00–13:30 | daily off | 361 | 33% | 0.42 | -43.07 (241) | **-8.19** (120, PF 0.6) | -51.93 | $16.46 |

## Positive in both train and test (best 15 by weaker half)

| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |
|---|---|---|---|---|---|---|---|
| NY 9:30 | 5m range | candle | stop opp | hold to 16:00 | daily on | 121 | 24% | 1.6 | 24.54 (77) | **33.91** (44, PF 2.08) | -17.12 | $7.58 |
| Asia 19:00–2:00 | trade till 12:00 | stop mid | hold | daily on | 121 | 50% | 2.04 | 34.61 (81) | **20.48** (40, PF 2.35) | -5.26 | $29.31 |
| NY 9:30 | 5m range | break | stop mid | hold to 16:00 | daily on | 122 | 21% | 1.49 | 18.27 (80) | **33.42** (42, PF 2.02) | -28.48 | $5.96 |
| NY 9:30 | 5m range | break | stop mid | 3R | daily off | 265 | 31% | 1.19 | 20.36 (178) | **17.97** (87, PF 1.28) | -28.85 | $6.17 |
| Asia 19:00–2:00 | trade till 12:00 | stop mid | hold | daily off | 234 | 50% | 1.61 | 48.07 (154) | **16.52** (80, PF 1.44) | -8.83 | $28.92 |
| Asia 19:00–3:00 | trade till 12:00 | stop mid | hold | daily on | 115 | 55% | 1.94 | 29.44 (73) | **14.54** (42, PF 1.82) | -3.79 | $30.27 |
| COMEX 8:20 | 5m range | candle | stop opp | hold to 13:30 | daily on | 136 | 16% | 1.31 | 24.47 (97) | **14** (39, PF 1.41) | -26.62 | $6.18 |
| Asia 19:00–2:00 | trade till 12:00 | stop mid | 2R | daily on | 121 | 51% | 1.49 | 12.31 (81) | **13.04** (40, PF 1.86) | -5.26 | $29.31 |
| NY 9:30 | 5m range | break | stop mid | 2R | daily on | 122 | 43% | 1.35 | 11.86 (80) | **14.4** (42, PF 1.6) | -14.85 | $5.96 |
| Asia 19:00–3:00 | trade till 12:00 | stop mid | hold | daily off | 227 | 52% | 1.49 | 36.34 (147) | **11.47** (80, PF 1.31) | -9.02 | $30.61 |
| NY 9:30 | 5m range | candle | stop opp | hold to 16:00 | daily off | 255 | 19% | 1.11 | 11.42 (170) | **13.15** (85, PF 1.19) | -55.06 | $7.76 |
| Asia 19:00–2:00 | trade till 12:00 | stop mid | 2R | daily off | 234 | 50% | 1.33 | 23.65 (154) | **10.49** (80, PF 1.28) | -8.62 | $28.92 |
| Asia 19:00–3:00 | trade till 12:00 | stop mid | 2R | daily on | 115 | 56% | 1.66 | 20.28 (73) | **10.02** (42, PF 1.56) | -4.77 | $30.27 |
| COMEX 8:20 | 5m range | break | stop mid | hold to 13:30 | daily on | 127 | 13% | 1.18 | 9.34 (88) | **12.67** (39, PF 1.35) | -39.59 | $5.66 |
| Asia 19:00–3:00 | trade till 12:00 | stop mid | 2R | daily off | 227 | 53% | 1.38 | 26.88 (147) | **8.79** (80, PF 1.24) | -8.62 | $30.61 |
