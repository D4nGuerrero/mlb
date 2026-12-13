"""Fit joint samples and partial-pooling tables on 2023 only."""

import json
import numpy as np
import pandas as pd
from download import CACHE

MODEL = CACHE.parent.parent / "league.json"
FAMILIES = ["FF", "SI", "FC", "SL", "ST", "CU", "CH", "FS"]
ALIAS = dict(FA="FF", KC="CU", CS="CU", SV="SL", FO="FS", SC="CH")


def splits(year, group):
    data = json.loads((CACHE / f"{year}-{group}.json").read_bytes())["stats"][0]
    assert len(data["splits"]) == data["totalSplits"]
    return data["splits"]


def games(year):
    schedule = json.loads((CACHE / f"{year}-schedule.json").read_bytes())
    return {
        g["gamePk"]: g["teams"]
        for d in schedule["dates"]
        for g in d["games"]
        if g["status"]["abstractGameState"] == "Final"
    }.values()


def pitches(year):
    files = sorted(CACHE.glob(f"{year}-*.parquet"))
    data = pd.concat([pd.read_parquet(f) for f in files], ignore_index=True)
    data = data.drop_duplicates(["game_pk", "at_bat_number", "pitch_number"])
    data["family"] = data.pitch_type.replace(ALIAS).map(dict(zip(FAMILIES, range(8))))
    data = data.dropna(subset=["plate_x", "plate_z", "family", "release_speed"]).copy()
    data.family = data.family.astype(int)
    data["count"] = data.balls * 3 + data.strikes
    data["same"] = (data.stand == data.p_throws).astype(int)
    data["context"] = data["count"] * 2 + data.same
    data["x"] = data.plate_x * np.where(data.p_throws == "L", -1, 1)
    data["z"] = data.plate_z - 2.5
    data["zone"] = np.maximum(data.x.abs() / 0.85, data.z.abs())
    data["band"] = np.searchsorted([0.65, 0.9, 1.05, 1.25, 1.55], data.zone)
    data["cell"] = data["count"] * 6 + data.band
    data["swing"] = data.description.str.contains("swinging|foul|bunt|hit_into_play")
    data["miss"] = data.description.str.contains("swinging|tip|missed")
    data["foul"] = data.description.str.startswith("foul")
    data["called"] = data.description == "called_strike"
    data["group"] = (data.zone > 1.05).astype(int) * 2 + (data.z > 0).astype(int)
    return data


def fit_rates(p, key, size):
    result = []
    for frame, outcome in [
        (p, "swing"),
        (p[p.swing], "miss"),
        (p[p.swing & ~p.miss], "foul"),
        (p[~p.swing], "called"),
    ]:
        stats = frame.groupby(key)[outcome].agg(["sum", "size"]).reindex(range(size), fill_value=0)
        prior = frame[outcome].mean()
        result.append((stats["sum"] + 8 * prior) / (stats["size"] + 8))
    return np.array(result).T


def sample_table(p, key, size, columns, limit, seed):
    # Retain the joint distribution, including correlations between coordinates.
    grouped = dict(tuple(p.groupby(key)))
    return [
        grouped[i][columns]
        .sample(min(len(grouped[i]), limit), random_state=seed + i)
        .round(3)
        .values.tolist()
        for i in range(size)
    ]


def batted(p):
    b = p[p.type.eq("X")].dropna(subset=["launch_speed", "launch_angle", "hc_x", "hc_y"]).copy()
    b["angle"] = np.degrees(np.arctan2(b.hc_x - 125.42, 198.27 - b.hc_y)).clip(-45, 45)
    b["spray"] = b.angle * np.where(b.stand == "L", -1, 1)
    b["hit"] = b.events.isin(["single", "double", "triple"])
    return b


def field_rates(b):
    # Empirical non-HR hit surface. Smooth sparse direction bins towards speed/angle means.
    b = b[b.events != "home_run"].copy()
    b["grid"] = (
        ((b.launch_speed // 5).clip(10, 23) - 10) * 16 + (b.launch_angle // 5).clip(-5, 10) + 5
    )
    b["slice"] = b.grid * 9 + ((b.angle + 45) // 10).clip(0, 8)
    base = b.groupby("grid").hit.agg(["sum", "size"]).reindex(range(224), fill_value=0)
    prior = np.repeat(((base["sum"] + 2) / (base["size"] + 7)).values, 9)
    fine = b.groupby("slice").hit.agg(["sum", "size"]).reindex(range(2016), fill_value=0)
    return ((fine["sum"] + prior * 18) / (fine["size"] + 18)).round(5).tolist()


def profile_tables(p, b):
    speed = pd.read_csv(CACHE / "speed.csv").set_index("player_id").sprint_speed.to_dict()

    def effects(frame, key, col, prior):
        table = frame.groupby(key)[col].agg(["mean", "size"])
        return (
            (table["mean"] - frame[col].mean()) * table["size"] / (table["size"] + prior)
        ).to_dict()

    zone = p.zone <= 1.05
    swing = [effects(p[mask], "batter", "swing", 220) for mask in [zone, ~zone]]
    miss = {key: effects(p[p.swing], key, "miss", 200) for key in ["batter", "pitcher"]}
    command = effects(p.assign(inside=zone), "pitcher", "inside", 350)
    power, loft, pull = [
        effects(b, "batter", col, k)
        for col, k in [("launch_speed", 55), ("launch_angle", 80), ("spray", 120)]
    ]
    allowed = effects(b, "pitcher", "launch_speed", 95)
    angle = effects(b, "pitcher", "launch_angle", 105)
    left = p.assign(left=p.stand == "L").groupby("batter").left.mean().to_dict()
    pitchers = dict(tuple(p.groupby("pitcher")))

    def batter(row):
        i, stat = row["player"]["id"], row["stat"]
        hand = left.get(i, 0)
        return dict(
            id=i,
            name=row["player"]["fullName"],
            hand="L" if hand > 0.95 else "S" if hand > 0.05 else "R",
            speed=speed.get(i, 27),
            steal=(stat["stolenBases"] + stat["caughtStealing"] + 5)
            / (stat["plateAppearances"] + 300),
            swing=[v.get(i, 0) for v in swing],
            miss=miss["batter"].get(i, 0),
            power=power.get(i, 0),
            loft=loft.get(i, 0),
            pull=pull.get(i, 0),
            usage=stat["plateAppearances"],
        )

    def pitcher(row):
        i = row["player"]["id"]
        sample = pitchers[i]
        arsenal = []
        for family, group in sample.groupby("family"):
            if len(group) < max(3, 0.01 * len(sample)):
                continue
            arsenal.append(
                dict(
                    family=family,
                    weight=len(group) / len(sample),
                    speed=group.release_speed.mean(),
                    spin=group.release_spin_rate.fillna(2200).mean(),
                    dx=group.pfx_x.fillna(0).mean(),
                    dz=group.pfx_z.fillna(0).mean(),
                )
            )
        assert arsenal
        return dict(
            id=i,
            name=row["player"]["fullName"],
            left=sample.p_throws.mode().iloc[0] == "L",
            miss=miss["pitcher"].get(i, 0),
            command=command.get(i, 0),
            arsenal=arsenal,
            allowed=allowed.get(i, 0),
            angle=angle.get(i, 0),
        )

    return batter, pitcher, pitchers


def rosters(p, b):
    batter, pitcher, pitchers = profile_tables(p, b)
    parks = json.loads((CACHE / "parks.json").read_bytes())["teams"]
    field = {s["team"]["id"]: s["stat"] for s in splits(2023, "fielding")}
    teams = []
    for team in sorted(parks, key=lambda t: t["abbreviation"]):
        tid = team["id"]

        def pool(group):
            return [s for s in splits(2023, "players-" + group) if s["team"]["id"] == tid]

        bats = sorted(pool("hitting"), key=lambda s: -s["stat"]["plateAppearances"])[:13]
        arms = [s for s in pool("pitching") if s["player"]["id"] in pitchers]
        starters = sorted(arms, key=lambda s: -s["stat"]["gamesStarted"])[:5]
        pen = sorted(
            [s for s in arms if s not in starters], key=lambda s: -s["stat"]["gamesPlayed"]
        )[:8]
        park = team["venue"]["fieldInfo"]
        dimensions = [
            park.get(k) or default
            for k, default in zip(
                ["leftLine", "leftCenter", "center", "rightCenter", "rightLine"],
                [330, 375, 400, 375, 330],
            )
        ]
        wall = [37, 12, 8, 6, 5] if tid == 111 else [8] * 5
        teams.append(
            dict(
                code=team["abbreviation"],
                name=team["name"],
                id=tid,
                venue=team["venue"]["name"],
                park=dimensions,
                wall=wall,
                elevation=5200 if tid == 115 else 0,
                defense=(float(field[tid]["fielding"]) - 0.985) * 1.5,
                errors=field[tid]["errors"] / 90,
                bats=list(map(batter, bats)),
                arms=list(map(pitcher, starters + pen)),
            )
        )
    return teams


def train():
    p = pitches(2023)
    b = batted(p)
    print(
        "Training:", len(p), "pitches,", len(b), "tracked fair balls,", p.game_pk.nunique(), "games"
    )
    teams = rosters(p, b)
    indices = {team["id"]: i for i, team in enumerate(teams)}
    schedule = [[indices[g[side]["team"]["id"]] for side in ["away", "home"]] for g in games(2023)]
    assert len(schedule) == 2430 and np.all(np.bincount(np.ravel(schedule)) == 162)
    mix = (
        pd.crosstab(p.context, p.family, normalize="index")
        / p.family.value_counts(normalize=True).sort_index()
    )
    locations = sample_table(p, p.context * 8 + p.family, 192, ["x", "z"], 160, 101)
    contacts = sample_table(b, "group", 4, ["launch_speed", "launch_angle", "spray"], 2000, 451)
    model = dict(
        teams=teams,
        schedule=schedule,
        rates=fit_rates(p, "cell", 72).tolist(),
        mix=mix.values.tolist(),
        locations=locations,
        contact=contacts,
        field=field_rates(b),
    )

    def compact(obj):
        if isinstance(obj, float):
            return round(obj, 5)
        if isinstance(obj, list):
            return list(map(compact, obj))
        if isinstance(obj, dict):
            return {k: compact(v) for k, v in obj.items()}
        return obj

    MODEL.write_text(
        json.dumps(compact(model), separators=(",", ":"), allow_nan=False), encoding="utf8"
    )


if __name__ == "__main__":
    train()
