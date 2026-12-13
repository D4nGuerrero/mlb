# Calibration experiments

2023 training and 2024 calibration. Lower scores are better.

Brier scores on 155,647 tracked pitches. Outcomes are conditional on reaching each decision.

| Features | Swing | Miss | Foul | Called strike |
|---|---:|---:|---:|---:|
| pool | 0.24970 | 0.19028 | 0.24994 | 0.21585 |
| count | 0.23471 | 0.18967 | 0.24995 | 0.19394 |
| band | 0.19907 | 0.16786 | 0.24747 | 0.05497 |
| cell | 0.17559 | 0.16660 | 0.24750 | 0.05370 |

Each row uses the same eight seeds (0–7), 19,440 scheduled games. Loss is the mean absolute discrepancy across 19 metrics divided by the scales in calibrate.py.

| Revision | Loss | AVG | OPS | K/PA | BB/PA | HR/PA | BABIP | R/G | ERA | WHIP | Pitches |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| MLB 2024 | 0.0000 | 0.2433 | 0.7113 | 0.2258 | 0.0818 | 0.0299 | 0.2905 | 4.3934 | 4.0721 | 1.2699 | 146.0502 |
| Geometry only | 3.9011 | 0.2938 | 0.7997 | 0.2269 | 0.0829 | 0.0295 | 0.3604 | 5.7825 | 5.4824 | 1.5819 | 156.8467 |
| Empirical only | 1.0950 | 0.2551 | 0.7355 | 0.2254 | 0.0833 | 0.0296 | 0.3071 | 4.7759 | 4.4510 | 1.3589 | 149.4380 |
| Hybrid, low drag | 4.3791 | 0.2719 | 0.8724 | 0.2260 | 0.0832 | 0.0615 | 0.2965 | 6.3489 | 6.0322 | 1.4608 | 152.6445 |
| Hybrid, high drag | 1.3743 | 0.2331 | 0.6552 | 0.2260 | 0.0839 | 0.0201 | 0.2873 | 3.8564 | 3.5334 | 1.2404 | 145.9723 |
| Hybrid | 0.2936 | 0.2430 | 0.7099 | 0.2254 | 0.0839 | 0.0300 | 0.2900 | 4.4519 | 4.1331 | 1.2951 | 147.4665 |
| More doubles | 0.2633 | 0.2431 | 0.7116 | 0.2255 | 0.0840 | 0.0300 | 0.2901 | 4.4735 | 4.1515 | 1.2960 | 147.5109 |
| Conservative running | 0.2299 | 0.2431 | 0.7113 | 0.2253 | 0.0839 | 0.0298 | 0.2902 | 4.4123 | 4.0930 | 1.2961 | 147.4958 |
| Pitcher contact | 0.2417 | 0.2427 | 0.7111 | 0.2261 | 0.0840 | 0.0302 | 0.2896 | 4.4152 | 4.0915 | 1.2938 | 147.5724 |
| Stronger pitcher effects | 0.2937 | 0.2417 | 0.7096 | 0.2257 | 0.0841 | 0.0305 | 0.2879 | 4.3782 | 4.0653 | 1.2889 | 147.2905 |
| Fewer fouls | 0.2491 | 0.2433 | 0.7120 | 0.2231 | 0.0833 | 0.0303 | 0.2890 | 4.4283 | 4.1033 | 1.2939 | 146.9460 |
| Stronger effects and fewer fouls | 0.2809 | 0.2430 | 0.7124 | 0.2232 | 0.0832 | 0.0308 | 0.2881 | 4.4128 | 4.0999 | 1.2917 | 146.5858 |
| Shorter counts | 0.2827 | 0.2433 | 0.7118 | 0.2238 | 0.0847 | 0.0297 | 0.2900 | 4.4318 | 4.1119 | 1.3011 | 147.6377 |
| More range | 0.2945 | 0.2401 | 0.7052 | 0.2255 | 0.0839 | 0.0299 | 0.2860 | 4.3987 | 4.0714 | 1.2796 | 147.0033 |

Recheck the three lowest losses on 16 fresh seeds (100–115) to measure Monte Carlo sensitivity.

| Revision | Loss | Wins SD | Hitter OPS SD | Pitcher ERA SD |
|---|---:|---:|---:|---:|
| MLB 2024 | 0.0000 | 12.26 | 0.089 | 1.093 |
| Conservative running | 0.2448 | 9.75 | 0.096 | 0.920 |
| Pitcher contact | 0.2541 | 9.81 | 0.095 | 0.986 |
| Fewer fouls | 0.2492 | 10.00 | 0.095 | 0.995 |
