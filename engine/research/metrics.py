"""Calculate league rates from pooled numerators and denominators."""

import json
import os
from subprocess import run
from collections import Counter
import numpy as np
from train import MODEL, splits, games, pitches

ENGINE = MODEL.parent / "target" / "release" / ("diamond.exe" if os.name == "nt" else "diamond")
DATA = json.loads(MODEL.read_bytes())


def simulate(tuning, seeds):
    requests = [dict(mode="season", settings=dict(seed=seed, tuning=tuning)) for seed in seeds]
    result = run(
        [str(ENGINE)],
        input="".join(json.dumps(r) + "\n" for r in requests),
        capture_output=True,
        text=True,
    )
    if result.returncode:
        raise RuntimeError(result.stderr)
    return [json.loads(line) for line in result.stdout.splitlines()]


def pooled(rows):
    result = Counter()
    for row in rows:
        result.update(row)
    return result


def batting(b):
    pa = max(1, b["pa"])
    avg = b["h"] / max(1, b["ab"])
    obp = (b["h"] + b["bb"] + b["hbp"]) / max(1, b["ab"] + b["bb"] + b["hbp"] + b["sf"])
    slg = b["tb"] / max(1, b["ab"])
    return dict(
        AVG=avg,
        OBP=obp,
        SLG=slg,
        OPS=obp + slg,
        K=b["k"] / pa,
        BB=b["bb"] / pa,
        HR=b["hr"] / pa,
        BABIP=(b["h"] - b["hr"]) / max(1, b["ab"] - b["k"] - b["hr"] + b["sf"]),
    )


def pitching(a):
    return dict(
        ERA=27 * a["er"] / max(1, a["outs"]), WHIP=3 * (a["h"] + a["bb"]) / max(1, a["outs"])
    )


def metrics(b, a, f, g):
    return dict(
        **batting(b),
        **pitching(a),
        runs=b["r"] / g,
        pitches=a["pitches"] / g,
        SB=b["sb"] / max(1, b["sb"] + b["cs"]),
        attempts=(b["sb"] + b["cs"]) / g,
        DP=f["dp"] / g,
        errors=f["errors"] / g,
        TP=f["tp"] * 1000 / g,
        doubles=b["doubles"] / g,
        triples=b["triples"] / g,
        HBP=b["hbp"] / g,
        SF=b["sf"] / g,
        SH=b["sh"] / g,
    )


def results(reports):
    teams = [team for r in reports for team in r["teams"]]
    g = sum(t["games"] for t in teams)
    b = pooled(t["batting"] for t in teams)
    a = pooled(t["pitching"] for t in teams)
    f = pooled({k: t[k] for k in ["errors", "dp", "tp"]} for t in teams)
    n = sum(r["hist"]["batted"] for r in reports)
    return dict(
        **metrics(b, a, f, g),
        EV=sum(r["hist"]["ev_sum"] for r in reports) / n,
        LA=sum(r["hist"]["angle_sum"] for r in reports) / n,
        home=2 * sum(r["home_wins"] for r in reports) / g,
        shutout=sum(r["runs"][0] for r in reports) / g,
        tail=sum(sum(r["runs"][10:]) for r in reports) / g,
        scoreless_hits=1000 * sum(t["no_hit"] for t in teams) / g,
    )


def convert(s, kind):
    columns = {
        "hitting": dict(
            pa="plateAppearances",
            ab="atBats",
            r="runs",
            h="hits",
            tb="totalBases",
            hr="homeRuns",
            bb="baseOnBalls",
            k="strikeOuts",
            hbp="hitByPitch",
            sf="sacFlies",
            sb="stolenBases",
            cs="caughtStealing",
            doubles="doubles",
            triples="triples",
            sh="sacBunts",
        ),
        "pitching": dict(
            outs="outs", pitches="numberOfPitches", er="earnedRuns", h="hits", bb="baseOnBalls"
        ),
        "fielding": dict(errors="errors", dp="doublePlays", tp="triplePlays"),
    }
    return {k: s[v] for k, v in columns[kind].items()}


def historical(year):
    b, a, f = [
        pooled(convert(s["stat"], kind) for s in splits(year, kind))
        for kind in ["hitting", "pitching", "fielding"]
    ]
    schedule = [s for s in games(year) if "score" in s["away"]]
    runs = [s[side]["score"] for s in schedule for side in ["away", "home"]]
    p = pitches(year)
    balls = p[p.type.eq("X")].dropna(subset=["launch_angle", "launch_speed"])
    return dict(
        **metrics(b, a, f, len(runs)),
        EV=balls.launch_speed.mean(),
        LA=balls.launch_angle.mean(),
        home=np.mean([s["home"]["score"] > s["away"]["score"] for s in schedule]),
        shutout=runs.count(0) / len(runs),
        tail=np.mean(np.array(runs) >= 10),
    ), p
