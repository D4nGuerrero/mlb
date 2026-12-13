"""Cache official, regular-season observations. Safe to resume after interruption."""

from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from pathlib import Path
from time import sleep
import io
import requests
import pandas as pd

CACHE = Path(__file__).parent / "cache"
API = "https://statsapi.mlb.com/api/v1/"
SAVANT = "https://baseballsavant.mlb.com/"
FIELDS = """pitch_type game_date release_speed batter pitcher events description
stand p_throws home_team away_team type balls strikes pfx_x pfx_z plate_x plate_z
inning inning_topbot hc_x hc_y launch_speed launch_angle release_spin_rate game_pk
at_bat_number pitch_number hit_distance_sc game_type""".split()


def fetch(task):
    file, url = task
    if file.exists():
        return
    for attempt in range(5):
        try:
            response = requests.get(url, timeout=105)
            response.raise_for_status()
            tmp = file.with_suffix(".part")
            if file.suffix == ".parquet":
                pitches = pd.read_csv(io.BytesIO(response.content), usecols=FIELDS)
                assert 0 < len(pitches) < 25000 and set(pitches.game_type) == {"R"}
                pitches.to_parquet(tmp, index=False)
            else:
                if file.suffix == ".json":
                    response.json()
                tmp.write_bytes(response.content)
            tmp.replace(file)
            print(file.name, flush=True)
            return
        except Exception as error:
            print(file.name, error, flush=True)
            sleep(2**attempt)
    raise RuntimeError(file.name)


def tasks():
    yield CACHE / "parks.json", API + "teams?sportId=1&season=2023&hydrate=venue(fieldInfo)"
    yield (
        CACHE / "speed.csv",
        SAVANT + "leaderboard/sprint_speed?year=2023&position=&team=&min=10&csv=true",
    )
    for year in [2023, 2024, 2025]:
        if year != 2023:
            yield (
                CACHE / f"{year}-hits.json",
                API
                + f"schedule?sportId=1&gameType=R&season={year}&hydrate=linescore&fields=dates,games,gamePk,linescore,teams,home,away,hits,runs,status,abstractGameState",
            )
        for group in ["hitting", "pitching", "fielding"]:
            query = f"stats=season&group={group}&season={year}&sportIds=1&gameType=R"
            yield CACHE / f"{year}-{group}.json", API + "teams/stats?" + query
            if group != "fielding":
                yield (
                    CACHE / f"{year}-players-{group}.json",
                    API + "stats?" + query + "&playerPool=ALL&limit=2500",
                )
        yield (
            CACHE / f"{year}-schedule.json",
            API
            + f"schedule?sportId=1&gameType=R&season={year}&fields=dates,games,gamePk,teams,home,away,team,id,score,status,abstractGameState",
        )
    # Systematic sampling with weekday rotation. Leave out the All-Star break.
    for year in [2023, 2024, 2025]:
        for day in range(0, 177, 9 if year == 2023 else 23):
            start = date(year, 4, 1) + timedelta(days=day)
            if start.month == 7 and 4 <= start.day <= 18:
                start = date(year, 7, 19)
            end = start + timedelta(days=4)
            query = f"all=true&type=details&game_date_gt={start}&game_date_lt={end}&hfGT=R%7C"
            yield CACHE / f"{start}.parquet", SAVANT + "statcast_search/csv?" + query


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(fetch, dict(tasks()).items()))
