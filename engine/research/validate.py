"""Frozen model evaluation on held-out 2025. Never writes training coefficients."""

import json
from collections import Counter
from time import perf_counter
import numpy as np
from calibrate import profiles, observed
from train import CACHE, FAMILIES
from metrics import simulate, results, historical, DATA, batting, pitching, splits, games, convert

SEEDS = range(5000, 5050)
LABELS = dict(
    K="K/PA",
    BB="BB/PA",
    HR="HR/PA",
    runs="Runs",
    pitches="Pitches",
    SB="SB success",
    attempts="SB attempts",
    errors="Errors",
    TP="Triple plays / 1,000",
    EV="Exit mph",
    LA="Launch °",
    home="Home win fraction",
    shutout="Shutout fraction",
    tail="10+ run fraction",
    scoreless_hits="Hitless / 1,000",
)


def frequencies(values):
    arr = np.array(values, dtype=float)
    return arr / arr.sum()


def distributions(reports, p):
    teams = [t for r in reports for t in r["teams"]]
    sb, sa = profiles(teams)
    hb, ha = observed(2025)
    sims = [
        dict(
            **batting(t["batting"]),
            **pitching(t["pitching"]),
            wins=t["wins"],
            runs=t["batting"]["r"] / t["games"],
            errors=t["errors"],
            dp=t["dp"],
        )
        for t in teams
    ]
    hit, arm, field = [
        {s["team"]["id"]: s["stat"] for s in splits(2025, k)}
        for k in ["hitting", "pitching", "fielding"]
    ]
    actual = [
        dict(
            **batting(convert(hit[i], "hitting")),
            **pitching(convert(arm[i], "pitching")),
            wins=arm[i]["wins"],
            runs=hit[i]["runs"] / hit[i]["gamesPlayed"],
            errors=field[i]["errors"],
            dp=field[i]["doublePlays"],
        )
        for i in hit
    ]
    lines = [
        "## Season distributions",
        "",
        "Each cell gives the 10th, 50th and 90th percentiles. SD is the population standard deviation. "
        "The simulated pool includes repeated seasons of the same roster. Qualification uses 300 PA or 50 IP.",
        "",
        "| Group | Metric | Sim percentiles | MLB percentiles | Sim SD | MLB SD |",
        "|---|---|---|---|---:|---:|",
    ]
    for group, sim, obs in [("Clubs", sims, actual), ("Hitters", sb, hb), ("Pitchers", sa, ha)]:
        for metric in sim[0]:
            x, y = ([v[metric] for v in frame] for frame in (sim, obs))

            def pct(z):
                return " / ".join(f"{v:.3f}" for v in np.percentile(z, [10, 50, 90]))

            lines.append(
                f"| {group} | {metric} | {pct(x)} | {pct(y)} | {np.std(x):.3f} | {np.std(y):.3f} |"
            )
    lines += [
        "",
        f"Sample sizes in simulated and MLB seasons are {len(sims):,} and {len(actual)} club seasons, "
        f"{len(sb):,} and {len(hb)} hitter seasons, and {len(sa):,} and {len(ha)} pitcher seasons.",
        "",
        "### Matched identities",
        "",
        "Errors compare each player’s pooled simulated rate across seasons with their 2025 rate. "
        "Both sides must meet the qualification threshold on average. Players who left the league and new players drop out. "
        "Club wins use all 30 IDs. Changes in team composition are part of this error.",
        "",
        "| Metric | IDs | Mean absolute error | Pearson r |",
        "|---|---:|---:|---:|",
    ]
    for kind, group, metric, cutoff, key, fn in [
        ("hitting", "bats", "OPS", 300, "pa", batting),
        ("pitching", "arms", "ERA", 150, "outs", pitching),
    ]:
        samples = {}
        for r in reports:
            for club, meta in zip(r["teams"], DATA["teams"]):
                for stat, player in zip(
                    club["batters" if kind == "hitting" else "pitchers"], meta[group]
                ):
                    samples.setdefault(player["id"], Counter()).update(stat)
        pairs = []
        for s in splits(2025, "players-" + kind):
            real = convert(s["stat"], kind)
            pred = samples.get(s["player"]["id"], Counter())
            if real[key] >= cutoff and pred[key] >= cutoff * len(reports):
                pairs.append((fn(pred)[metric], fn(real)[metric]))
        x, y = np.array(pairs).T
        lines.append(
            f"| {metric} | {len(x)} | {np.mean(abs(x - y)):.3f} | {np.corrcoef(x, y)[0, 1]:.3f} |"
        )
    x = np.mean(np.array([t["wins"] for t in teams]).reshape(-1, 30), axis=0)
    y = np.array([arm[t["id"]]["wins"] for t in DATA["teams"]])
    lines.append(f"| Wins | 30 | {np.mean(abs(x - y)):.2f} | {np.corrcoef(x, y)[0, 1]:.3f} |")
    lines += [
        "",
        "## Distribution checks",
        "",
        "Total variation is half the absolute difference summed across normalized bins. "
        "Bin labels are lower edges, with underflow added to the first bin and overflow to the last. "
        "Pitch counts use both sides of each sampled game with both halves represented. Speed and contact include all eligible pitches.",
        "",
        "| Measure | Bin starts | TV | Simulated % | MLB % |",
        "|---|---|---:|---|---|",
    ]
    balls = p[p.type.eq("X")].dropna(subset=["launch_angle", "launch_speed"])
    counts = p.groupby(["game_pk", "inning_topbot"]).size().unstack().dropna().values.flatten()
    runs = [
        s[side]["score"] for s in games(2025) for side in ["away", "home"] if "score" in s[side]
    ]
    for name, column, start, step, nbins in [
        ("mix", p.family, 0, 1, 8),
        ("speed", p.release_speed, 70, 4, 10),
        ("ev", balls.launch_speed, 50, 7, 10),
        ("angle", balls.launch_angle, -30, 10, 10),
        ("pitch_counts", counts, 80, 10, 16),
        ("runs", runs, 0, 1, 21),
    ]:
        bins = np.arange(nbins) * step + start
        x = frequencies(np.sum([r.get(name, r["hist"].get(name)) for r in reports], axis=0))
        y = frequencies(np.histogram(column, [-np.inf, *bins[1:], np.inf])[0])
        labels = FAMILIES if name == "mix" else map(str, bins)

        def values(arr):
            return ", ".join(f"{100 * v:.2f}" for v in arr)

        lines.append(
            f"| {name} | {', '.join(labels)} | {sum(abs(x - y)) / 2:.4f} | {values(x)} | {values(y)} |"
        )
    return lines


def main():
    start = perf_counter()
    reports = simulate({}, SEEDS)
    elapsed = perf_counter() - start
    actual, p = historical(2025)
    hits = json.loads((CACHE / "2025-hits.json").read_bytes())
    completed = {
        g["gamePk"]: g["linescore"]["teams"]
        for d in hits["dates"]
        for g in d["games"]
        if g["status"]["abstractGameState"] == "Final" and "linescore" in g
    }
    linescores = [g[side]["hits"] for g in completed.values() for side in ["away", "home"]]
    assert len(linescores) == 4860
    actual["scoreless_hits"] = 1000 * linescores.count(0) / len(linescores)
    sim = results(reports)
    n = sum(r["games"] for r in reports)
    print(
        f"{n:,} games, including CLI serialization in {elapsed:.2f} s ({n / elapsed:.0f} games/s)"
    )
    lines = [
        "# Statistical accuracy on the 2025 holdout",
        "",
        f"{len(reports)} independent season seeds (5000–5049), {n:,} games and "
        f"{sum(sum(r['hist']['mix']) for r in reports):,} simulated pitches. "
        f"MLB references use full regular season totals and {len(p):,} classified, located Statcast pitches "
        f"across {p.game_pk.nunique()} games. Simulation uses frozen 2023 personnel and schedule.",
        "",
        "See the [research log](log.md) for experiment selection, the repeated holdout and interpretation, "
        "and the [engine guide](../README.md) for reproduction and rule coverage.",
        "",
        "## League results",
        "",
        "Counts are per team-game unless labeled. Rate denominators follow the metric names. "
        "Intervals show the 2.5th and 97.5th percentiles across simulated seasons under identical assumptions. "
        "Hitless team games include shortened performances. The model treats errors and earned runs approximately.",
        "",
        "| Measure | Sim | MLB | Sim − MLB | Season interval |",
        "|---|---:|---:|---:|---|",
    ]
    season_stats = [results([r]) for r in reports]
    for k, v in sim.items():
        lo, hi = np.percentile([t[k] for t in season_stats], [2.5, 97.5])
        lines.append(
            f"| {LABELS.get(k, k)} | {v:.5f} | {actual[k]:.5f} | {v - actual[k]:+.5f} | {lo:.5f} – {hi:.5f} |"
        )
    lines += [""] + distributions(reports, p)
    (CACHE.parent / "accuracy.md").write_text("\n".join(lines) + "\n", encoding="utf8")
    reference = {k: round(float(v), 6) for k, v in actual.items()}
    dest = CACHE.parents[2] / "src/features/simulation/historical.json"
    dest.write_text(json.dumps(reference, indent=2) + "\n")
    print("Wrote accuracy.md and historical.json")


if __name__ == "__main__":
    main()
