# Statistical accuracy on the 2025 holdout

50 independent season seeds (5000–5049), 121,500 games and 35,850,176 simulated pitches. MLB references use full regular season totals and 158,137 classified, located Statcast pitches across 539 games. Simulation uses frozen 2023 personnel and schedule.

See the [research log](log.md) for experiment selection, the repeated holdout and interpretation, and the [engine guide](../README.md) for reproduction and rule coverage.

## League results

Counts are per team-game unless labeled. Rate denominators follow the metric names. Intervals show the 2.5th and 97.5th percentiles across simulated seasons under identical assumptions. Hitless team games include shortened performances. The model treats errors and earned runs approximately.

| Measure | Sim | MLB | Sim − MLB | Season interval |
|---|---:|---:|---:|---|
| AVG | 0.24247 | 0.24525 | -0.00277 | 0.24060 – 0.24470 |
| OBP | 0.31287 | 0.31515 | -0.00228 | 0.31073 – 0.31445 |
| SLG | 0.39711 | 0.40381 | -0.00670 | 0.39408 – 0.40109 |
| OPS | 0.70998 | 0.71896 | -0.00898 | 0.70577 – 0.71528 |
| K/PA | 0.22582 | 0.22219 | +0.00363 | 0.22431 – 0.22761 |
| BB/PA | 0.08406 | 0.08407 | -0.00001 | 0.08271 – 0.08507 |
| HR/PA | 0.03001 | 0.03089 | -0.00088 | 0.02926 – 0.03073 |
| BABIP | 0.28942 | 0.29061 | -0.00119 | 0.28689 – 0.29187 |
| ERA | 4.07857 | 4.15139 | -0.07282 | 4.00329 – 4.14032 |
| WHIP | 1.29304 | 1.28885 | +0.00419 | 1.28005 – 1.30285 |
| Runs | 4.39519 | 4.44733 | -0.05214 | 4.32177 – 4.46697 |
| Pitches | 147.53159 | 146.10782 | +1.42377 | 147.03795 – 148.05640 |
| SB success | 0.79330 | 0.77670 | +0.01660 | 0.78081 – 0.80470 |
| SB attempts | 0.90943 | 0.91132 | -0.00188 | 0.88764 – 0.93487 |
| DP | 0.78444 | 0.74691 | +0.03752 | 0.76315 – 0.80695 |
| Errors | 0.53311 | 0.50432 | +0.02879 | 0.51592 – 0.54892 |
| Triple plays / 1,000 | 0.30041 | 0.61728 | -0.31687 | 0.00000 – 0.61728 |
| doubles | 1.56850 | 1.59362 | -0.02512 | 1.53398 – 1.60436 |
| triples | 0.14408 | 0.12922 | +0.01486 | 0.13528 – 0.15516 |
| HBP | 0.41409 | 0.39671 | +0.01738 | 0.40106 – 0.42654 |
| SF | 0.25712 | 0.26893 | -0.01181 | 0.24230 – 0.27647 |
| SH | 0.05264 | 0.11523 | -0.06259 | 0.04543 – 0.05850 |
| Exit mph | 88.34429 | 88.71190 | -0.36761 | 88.26966 – 88.41800 |
| Launch ° | 12.89118 | 12.98816 | -0.09698 | 12.74144 – 13.02101 |
| Home win fraction | 0.51830 | 0.54280 | -0.02449 | 0.49158 – 0.53798 |
| Shutout fraction | 0.06063 | 0.06811 | -0.00747 | 0.05503 – 0.06744 |
| 10+ run fraction | 0.05962 | 0.07922 | -0.01960 | 0.05323 – 0.06456 |
| Hitless / 1,000 | 0.57202 | 0.00000 | +0.57202 | 0.00000 – 1.18827 |

## Season distributions

Each cell gives the 10th, 50th and 90th percentiles. SD is the population standard deviation. The simulated pool includes repeated seasons of the same roster. Qualification uses 300 PA or 50 IP.

| Group | Metric | Sim percentiles | MLB percentiles | Sim SD | MLB SD |
|---|---|---|---|---:|---:|
| Clubs | AVG | 0.231 / 0.242 / 0.254 | 0.232 / 0.247 / 0.255 | 0.009 | 0.010 |
| Clubs | OBP | 0.300 / 0.313 / 0.326 | 0.301 / 0.315 / 0.328 | 0.010 | 0.011 |
| Clubs | SLG | 0.360 / 0.397 / 0.431 | 0.378 / 0.398 / 0.431 | 0.027 | 0.023 |
| Clubs | OPS | 0.662 / 0.711 / 0.753 | 0.679 / 0.712 / 0.759 | 0.035 | 0.032 |
| Clubs | K | 0.211 / 0.225 / 0.242 | 0.202 / 0.226 / 0.239 | 0.012 | 0.019 |
| Clubs | BB | 0.076 / 0.084 / 0.092 | 0.077 / 0.084 / 0.092 | 0.006 | 0.007 |
| Clubs | HR | 0.022 / 0.030 / 0.037 | 0.025 / 0.030 / 0.038 | 0.006 | 0.005 |
| Clubs | BABIP | 0.278 / 0.289 / 0.300 | 0.279 / 0.291 / 0.303 | 0.009 | 0.009 |
| Clubs | ERA | 3.646 / 4.088 / 4.484 | 3.694 / 3.945 / 4.714 | 0.327 | 0.545 |
| Clubs | WHIP | 1.231 / 1.293 / 1.356 | 1.215 / 1.267 / 1.372 | 0.050 | 0.086 |
| Clubs | wins | 69.000 / 81.000 / 94.000 | 69.600 / 81.500 / 94.000 | 9.654 | 11.501 |
| Clubs | runs | 3.833 / 4.401 / 4.895 | 3.991 / 4.392 / 4.931 | 0.429 | 0.400 |
| Clubs | errors | 64.000 / 85.000 / 108.000 | 61.800 / 82.500 / 99.100 | 17.472 | 15.363 |
| Clubs | dp | 111.000 / 126.000 / 144.000 | 104.700 / 120.000 / 135.300 | 13.195 | 14.688 |
| Hitters | AVG | 0.209 / 0.242 / 0.277 | 0.219 / 0.252 / 0.288 | 0.026 | 0.026 |
| Hitters | OBP | 0.275 / 0.313 / 0.350 | 0.282 / 0.319 / 0.362 | 0.030 | 0.032 |
| Hitters | SLG | 0.310 / 0.390 / 0.493 | 0.346 / 0.410 / 0.494 | 0.072 | 0.063 |
| Hitters | OPS | 0.592 / 0.703 / 0.835 | 0.635 / 0.731 / 0.847 | 0.095 | 0.086 |
| Hitters | K | 0.179 / 0.226 / 0.272 | 0.138 / 0.216 / 0.278 | 0.037 | 0.058 |
| Hitters | BB | 0.059 / 0.083 / 0.110 | 0.050 / 0.082 / 0.126 | 0.020 | 0.029 |
| Hitters | HR | 0.013 / 0.028 / 0.050 | 0.014 / 0.031 / 0.051 | 0.015 | 0.015 |
| Hitters | BABIP | 0.253 / 0.289 / 0.326 | 0.253 / 0.292 / 0.335 | 0.028 | 0.032 |
| Pitchers | ERA | 2.769 / 3.986 / 5.315 | 2.494 / 3.797 / 5.380 | 0.996 | 1.169 |
| Pitchers | WHIP | 1.093 / 1.287 / 1.486 | 0.984 / 1.249 / 1.462 | 0.155 | 0.190 |

Sample sizes in simulated and MLB seasons are 1,500 and 30 club seasons, 16,442 and 277 hitter seasons, and 19,500 and 339 pitcher seasons.

### Matched identities

Errors compare each player’s pooled simulated rate across seasons with their 2025 rate. Both sides must meet the qualification threshold on average. Players who left the league and new players drop out. Club wins use all 30 IDs. Changes in team composition are part of this error.

| Metric | IDs | Mean absolute error | Pearson r |
|---|---:|---:|---:|
| OPS | 182 | 0.073 | 0.431 |
| ERA | 168 | 0.903 | 0.227 |
| Wins | 30 | 9.23 | 0.393 |

## Distribution checks

Total variation is half the absolute difference summed across normalized bins. Bin labels are lower edges, with underflow added to the first bin and overflow to the last. Pitch counts use both sides of each sampled game with both halves represented. Speed and contact include all eligible pitches.

| Measure | Bin starts | TV | Simulated % | MLB % |
|---|---|---:|---|---|
| mix | FF, SI, FC, SL, ST, CU, CH, FS | 0.0227 | 31.80, 15.90, 7.82, 16.68, 7.06, 8.48, 10.07, 2.19 | 31.89, 15.51, 7.67, 14.95, 7.75, 8.54, 10.46, 3.24 |
| speed | 70, 74, 78, 82, 86, 90, 94, 98, 102, 106 | 0.0390 | 0.90, 2.90, 9.67, 18.30, 18.98, 24.39, 21.02, 3.72, 0.13, 0.00 | 0.78, 2.54, 8.72, 16.62, 20.14, 23.82, 23.75, 3.59, 0.05, 0.00 |
| ev | 50, 57, 64, 71, 78, 85, 92, 99, 106, 113 | 0.0216 | 3.69, 3.19, 5.71, 9.51, 13.02, 17.27, 20.87, 18.86, 7.31, 0.56 | 3.65, 2.81, 5.69, 9.04, 12.41, 16.85, 21.25, 20.49, 7.46, 0.35 |
| angle | -30, -20, -10, 0, 10, 20, 30, 40, 50, 60 | 0.0099 | 11.78, 7.80, 11.36, 13.99, 15.04, 13.95, 10.00, 6.14, 4.03, 5.91 | 10.96, 7.81, 11.34, 13.99, 15.01, 14.03, 10.53, 6.18, 4.35, 5.80 |
| pitch_counts | 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210, 220, 230 | 0.0300 | 0.03, 0.32, 1.79, 5.72, 12.06, 17.46, 19.27, 16.76, 11.95, 7.23, 3.97, 1.92, 0.86, 0.37, 0.17, 0.11 | 0.00, 0.65, 2.04, 5.47, 13.17, 17.81, 18.65, 15.77, 11.97, 7.88, 4.27, 1.48, 0.37, 0.37, 0.00, 0.09 |
| runs | 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20 | 0.0386 | 6.06, 10.37, 13.08, 13.99, 13.37, 11.77, 9.58, 7.17, 5.18, 3.46, 2.34, 1.42, 0.93, 0.53, 0.32, 0.17, 0.11, 0.07, 0.03, 0.02, 0.02 | 6.81, 11.52, 12.72, 13.83, 13.33, 10.53, 8.48, 6.56, 4.88, 3.42, 2.70, 2.10, 1.15, 0.70, 0.41, 0.21, 0.19, 0.10, 0.12, 0.10, 0.14 |
