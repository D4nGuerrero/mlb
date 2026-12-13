"""Choose among prespecified model alternatives using only the calibration split."""

import numpy as np
from train import pitches, fit_rates, CACHE
from metrics import simulate, historical, results, splits, batting, pitching, convert

# Resolution scales, not confidence limits. Kept fixed across all candidates.
SCALES = dict(
    AVG=0.005,
    OBP=0.006,
    SLG=0.012,
    K=0.008,
    BB=0.005,
    HR=0.002,
    BABIP=0.006,
    runs=0.2,
    ERA=0.2,
    WHIP=0.04,
    pitches=3,
    attempts=0.1,
    SB=0.03,
    DP=0.08,
    errors=0.06,
    doubles=0.12,
    triples=0.025,
    shutout=0.01,
    tail=0.01,
)
BASE = dict(
    drag=0.388,
    zone=0.985,
    range=0.028,
    miss=-0.003,
    doubles=0.71,
    steals=1.25,
    advancement=1.0,
    pitcher_contact=0.0,
    foul=0.0,
)
RUNNING = dict(BASE, doubles=0.74, advancement=0.90)
CANDIDATES = {
    "Geometry only": dict(BASE, empirical=0.0, range=0.0),
    "Empirical only": dict(BASE, empirical=1.0, range=0.0),
    "Hybrid, low drag": dict(BASE, drag=0.34),
    "Hybrid, high drag": dict(BASE, drag=0.41),
    "Hybrid": BASE,
    "More doubles": dict(BASE, doubles=0.74),
    "Conservative running": RUNNING,
    "Pitcher contact": dict(RUNNING, pitcher_contact=1.0),
    "Stronger pitcher effects": dict(RUNNING, pitcher_contact=1.5),
    "Fewer fouls": dict(RUNNING, pitcher_contact=1.0, foul=-0.006),
    "Stronger effects and fewer fouls": dict(RUNNING, pitcher_contact=1.5, foul=-0.006),
    "Shorter counts": dict(BASE, swing=0.005, zone=0.991, doubles=0.74, advancement=0.90),
    "More range": dict(BASE, range=0.033, doubles=0.74),
}


def loss(actual, target):
    return np.mean([abs(actual[k] - target[k]) / s for k, s in SCALES.items()])


def pitch_brier(train, test):
    output = []
    for key, size in [("pool", 1), ("count", 12), ("band", 6), ("cell", 72)]:
        rates = fit_rates(train.assign(pool=0), key, size)
        pred = rates[test.assign(pool=0)[key].values]
        errors = []
        for i, (mask, col) in enumerate(
            [
                (test.swing | ~test.swing, "swing"),
                (test.swing, "miss"),
                (test.swing & ~test.miss, "foul"),
                (~test.swing, "called"),
            ]
        ):
            errors.append(np.mean((pred[mask, i] - test.loc[mask, col].to_numpy(dtype=float)) ** 2))
        output.append("| " + key + " | " + " | ".join(f"{v:.5f}" for v in errors) + " |")
    return output


def profiles(teams):
    bats, arms = [], []
    for team in teams:
        bats.extend(batting(b) for b in team["batters"] if b["pa"] >= 300)
        arms.extend(pitching(a) for a in team["pitchers"] if a["outs"] >= 150)
    return bats, arms


def observed(year):
    bats = [
        batting(convert(s["stat"], "hitting"))
        for s in splits(year, "players-hitting")
        if s["stat"]["plateAppearances"] >= 300
    ]
    arms = [
        pitching(convert(s["stat"], "pitching"))
        for s in splits(year, "players-pitching")
        if s["stat"]["outs"] >= 150
    ]
    return bats, arms


def evaluate():
    target, p = historical(2024)
    lines = [
        "# Calibration experiments",
        "",
        "2023 training and 2024 calibration. Lower scores are better.",
        "",
        f"Brier scores on {len(p):,} tracked pitches. Outcomes are conditional on reaching each decision.",
        "",
        "| Features | Swing | Miss | Foul | Called strike |",
        "|---|---:|---:|---:|---:|",
    ]
    lines += pitch_brier(pitches(2023), p)
    lines += [
        "",
        "Each row uses the same eight seeds (0–7), 19,440 scheduled games. Loss is the mean absolute discrepancy across 19 metrics divided by the scales in calibrate.py.",
        "",
        "| Revision | Loss | AVG | OPS | K/PA | BB/PA | HR/PA | BABIP | R/G | ERA | WHIP | Pitches |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]

    def row(label, m):
        return (
            "| "
            + label
            + " | "
            + " | ".join(
                f"{v:.4f}"
                for v in [
                    loss(m, target),
                    *[
                        m[k]
                        for k in [
                            "AVG",
                            "OPS",
                            "K",
                            "BB",
                            "HR",
                            "BABIP",
                            "runs",
                            "ERA",
                            "WHIP",
                            "pitches",
                        ]
                    ],
                ]
            )
            + " |"
        )

    lines.append(row("MLB 2024", target))
    candidates = {}
    for label, params in CANDIDATES.items():
        sample = simulate(params, range(8))
        m = results(sample)
        lines.append(row(label, m))
        candidates[label] = loss(m, target)
    ranking = sorted(candidates, key=candidates.get)
    lines += [
        "",
        "Recheck the three lowest losses on 16 fresh seeds (100–115) to measure Monte Carlo sensitivity.",
        "",
        "| Revision | Loss | Wins SD | Hitter OPS SD | Pitcher ERA SD |",
        "|---|---:|---:|---:|---:|",
    ]

    def spread(name, score, wins, players):
        return f"| {name} | {score:.4f} | {np.std(wins):.2f} | {np.std([b['OPS'] for b in players[0]]):.3f} | {np.std([a['ERA'] for a in players[1]]):.3f} |"

    lines.append(
        spread("MLB 2024", 0, [t["stat"]["wins"] for t in splits(2024, "pitching")], observed(2024))
    )
    for name in ranking[:3]:
        reports = simulate(CANDIDATES[name], range(100, 116))
        teams = [t for r in reports for t in r["teams"]]
        lines.append(
            spread(
                name, loss(results(reports), target), [t["wins"] for t in teams], profiles(teams)
            )
        )
    print("\n".join(lines))
    (CACHE.parent / "calibration.md").write_text("\n".join(lines) + "\n", encoding="utf8")


if __name__ == "__main__":
    evaluate()
