# Intraday methods on gold — 15-minute bars

Data 2023-12-18 → 2026-12-17. Test = last 365 days (not used to choose). Cost $0.4/oz per trade. Stop checked before target inside a bar.

| Family | Versions | Positive in test | Positive in train AND test |
|---|---|---|---|
| ORB London 3:00 | 72 | 4 | 0 |
| ORB COMEX 8:20 | 72 | 13 | 1 |
| ORB NY 9:30 | 72 | 26 | 21 |
| Asian→London | 48 | 48 | 16 |
| Momentum | 6 | 0 | 0 |
| **All** | 270 | 91 | 38 |

## ORB London 3:00

Top 5 by TRAIN result (what you'd have picked), with how they did in test:

| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |
|---|---|---|---|---|---|---|---|
| London 3:00 | 15m range | candle | stop opp | 2R | daily on | 353 | 39% | 0.98 | 2.12 (227) | **-7.07** (126, PF 0.92) | -24.87 | $5.18 |
| London 3:00 | 30m range | candle | stop opp | hold to 8:00 | daily on | 376 | 32% | 0.97 | 1.58 (249) | **-11.18** (127, PF 0.89) | -29.11 | $6.55 |
| London 3:00 | 30m range | break | stop opp | hold to 8:00 | daily on | 398 | 42% | 0.99 | -2.68 (270) | **0.73** (128, PF 1.01) | -22.11 | $10.39 |
| London 3:00 | 15m range | candle | stop opp | hold to 8:00 | daily on | 353 | 25% | 0.83 | -5.61 (227) | **-45.75** (126, PF 0.58) | -54.46 | $5.18 |
| London 3:00 | 30m range | break | stop mid | hold to 8:00 | daily on | 396 | 32% | 0.95 | -5.73 (268) | **-6.92** (128, PF 0.92) | -38 | $6.39 |

## ORB COMEX 8:20

Top 5 by TRAIN result (what you'd have picked), with how they did in test:

| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |
|---|---|---|---|---|---|---|---|
| COMEX 8:20 | 15m range | candle | stop opp | hold to 13:30 | daily off | 767 | 25% | 0.99 | 13.06 (510) | **-19.38** (257, PF 0.91) | -56.56 | $8.22 |
| COMEX 8:20 | 60m range | candle | stop opp | hold to 13:30 | daily off | 793 | 37% | 0.96 | 12.29 (531) | **-29.28** (262, PF 0.82) | -57.05 | $13.12 |
| COMEX 8:20 | 30m range | candle | stop opp | 1R | daily on | 400 | 55% | 1.03 | 8.16 (261) | **-3.04** (139, PF 0.96) | -18.74 | $9.71 |
| COMEX 8:20 | 15m range | candle | stop opp | hold to 13:30 | daily on | 387 | 28% | 1.08 | 7.92 (253) | **15.65** (134, PF 1.15) | -33.98 | $7.95 |
| COMEX 8:20 | 30m range | break | stop opp | hold to 13:30 | daily off | 773 | 43% | 0.98 | 6.47 (516) | **-14.92** (257, PF 0.88) | -31.31 | $16.78 |

## ORB NY 9:30

Top 5 by TRAIN result (what you'd have picked), with how they did in test:

| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |
|---|---|---|---|---|---|---|---|
| NY 9:30 | 30m range | candle | stop opp | hold to 16:00 | daily on | 381 | 38% | 1.19 | 31.2 (259) | **12.99** (122, PF 1.17) | -20.95 | $10.53 |
| NY 9:30 | 15m range | candle | stop opp | hold to 16:00 | daily on | 384 | 29% | 1.26 | 29.62 (254) | **43.02** (130, PF 1.46) | -25.03 | $8.56 |
| NY 9:30 | 60m range | candle | stop opp | hold to 16:00 | daily on | 388 | 46% | 1.13 | 25.76 (249) | **-1.41** (139, PF 0.98) | -27.01 | $15.13 |
| NY 9:30 | 15m range | break | stop opp | hold to 16:00 | daily on | 409 | 44% | 1.11 | 15.97 (271) | **5.4** (138, PF 1.08) | -16.58 | $14.15 |
| NY 9:30 | 60m range | candle | stop opp | 3R | daily on | 388 | 47% | 1.06 | 15.55 (249) | **-4.49** (139, PF 0.93) | -23.26 | $15.13 |

## Asian→London

Top 5 by TRAIN result (what you'd have picked), with how they did in test:

| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |
|---|---|---|---|---|---|---|---|
| Asia 19:00–2:00 | trade till 12:00 | stop mid | 1R | daily on | 381 | 58% | 1.3 | 16.33 (260) | **26.57** (121, PF 1.76) | -6.85 | $18.80 |
| Asia 19:00–2:00 | trade till 12:00 | stop opp | 2R | daily on | 381 | 53% | 1.32 | 12.05 (260) | **24.17** (121, PF 1.98) | -9.99 | $34.67 |
| Asia 19:00–2:00 | trade till 12:00 | stop opp | hold | daily on | 381 | 52% | 1.33 | 10.61 (260) | **27.5** (121, PF 2.11) | -10.56 | $34.67 |
| Asia 19:00–3:00 | trade till 12:00 | stop opp | 2R | daily on | 364 | 54% | 1.3 | 9.77 (250) | **19.94** (114, PF 1.93) | -8.47 | $35.78 |
| Asia 19:00–3:00 | trade till 12:00 | stop mid | 1R | daily on | 364 | 57% | 1.22 | 6.95 (250) | **22.68** (114, PF 1.7) | -11.17 | $19.43 |

## Momentum

Top 5 by TRAIN result (what you'd have picked), with how they did in test:

| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |
|---|---|---|---|---|---|---|---|
| NY: prev 16:00→10:00 predicts 10:00–16:00 | daily off | 879 | 38% | 0.97 | 41.7 (517) | **-54.14** (362, PF 0.72) | -62.41 | $13.55 |
| NY: prev 16:00→10:00 predicts 10:00–16:00 | daily on | 476 | 40% | 1.13 | 39.94 (287) | **-8.95** (189, PF 0.91) | -34.48 | $13.57 |
| NY: prev 16:00→10:00 predicts 15:30–16:00 | daily on | 470 | 44% | 0.75 | -2.43 (281) | **-16.14** (189, PF 0.59) | -21.67 | $13.68 |
| NY: prev 16:00→10:00 predicts 15:30–16:00 | daily off | 861 | 41% | 0.72 | -11 (499) | **-28.21** (362, PF 0.62) | -47.4 | $13.73 |
| COMEX: prev 13:30→8:50 predicts 13:00–13:30 | daily on | 492 | 38% | 0.52 | -20.53 (289) | **-34.91** (203, PF 0.34) | -56.63 | $12.44 |

## Positive in both train and test (best 15 by weaker half)

| Version | Trades | Win | PF | Train R (n) | Test R (n, PF) | Max DD R | Avg stop |
|---|---|---|---|---|---|---|---|
| NY 9:30 | 15m range | candle | stop opp | hold to 16:00 | daily on | 384 | 29% | 1.26 | 29.62 (254) | **43.02** (130, PF 1.46) | -25.03 | $8.56 |
| Asia 19:00–2:00 | trade till 12:00 | stop mid | 1R | daily on | 381 | 58% | 1.3 | 16.33 (260) | **26.57** (121, PF 1.76) | -6.85 | $18.80 |
| NY 9:30 | 30m range | candle | stop opp | hold to 16:00 | daily on | 381 | 38% | 1.19 | 31.2 (259) | **12.99** (122, PF 1.17) | -20.95 | $10.53 |
| Asia 19:00–2:00 | trade till 12:00 | stop opp | 2R | daily on | 381 | 53% | 1.32 | 12.05 (260) | **24.17** (121, PF 1.98) | -9.99 | $34.67 |
| NY 9:30 | 15m range | break | stop mid | hold to 16:00 | daily on | 408 | 37% | 1.11 | 11.83 (270) | **17.13** (138, PF 1.2) | -28.65 | $9.06 |
| NY 9:30 | 30m range | candle | stop opp | 2R | daily on | 381 | 43% | 1.12 | 11.82 (259) | **14.46** (122, PF 1.22) | -17.92 | $10.53 |
| Asia 19:00–2:00 | trade till 12:00 | stop opp | hold | daily on | 381 | 52% | 1.33 | 10.61 (260) | **27.5** (121, PF 2.11) | -10.56 | $34.67 |
| Asia 19:00–3:00 | trade till 12:00 | stop opp | 2R | daily on | 364 | 54% | 1.3 | 9.77 (250) | **19.94** (114, PF 1.93) | -8.47 | $35.78 |
| COMEX 8:20 | 15m range | candle | stop opp | hold to 13:30 | daily on | 387 | 28% | 1.08 | 7.92 (253) | **15.65** (134, PF 1.15) | -33.98 | $7.95 |
| NY 9:30 | 30m range | candle | stop opp | 3R | daily on | 381 | 40% | 1.13 | 7.07 (259) | **23.22** (122, PF 1.33) | -24.94 | $10.53 |
| NY 9:30 | 30m range | candle | stop opp | 2R | daily off | 771 | 41% | 1.03 | 8.15 (511) | **6.96** (260, PF 1.05) | -34.3 | $11.25 |
| Asia 19:00–3:00 | trade till 12:00 | stop mid | 1R | daily on | 364 | 57% | 1.22 | 6.95 (250) | **22.68** (114, PF 1.7) | -11.17 | $19.43 |
| NY 9:30 | 15m range | break | stop opp | 2R | daily on | 409 | 46% | 1.07 | 6.74 (271) | **7.1** (138, PF 1.11) | -17.03 | $14.15 |
| NY 9:30 | 15m range | break | stop opp | hold to 16:00 | daily on | 409 | 44% | 1.11 | 15.97 (271) | **5.4** (138, PF 1.08) | -16.58 | $14.15 |
| NY 9:30 | 15m range | break | stop mid | 3R | daily on | 408 | 38% | 1.09 | 4.36 (270) | **17.77** (138, PF 1.21) | -26.45 | $9.06 |
