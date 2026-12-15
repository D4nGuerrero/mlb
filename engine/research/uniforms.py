"""Match the simulation's 2023 squads to MLB club-season numbers and staff."""
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from time import sleep
from urllib.request import urlopen

root = Path(__file__).absolute().parents[2]
cache = root / 'engine/research/cache'
cache.mkdir(exist_ok=True)
teams = json.loads((root/'engine/league.json').read_text(encoding='utf8'))['teams']


def read(club, kind):
    path = cache / f'2023-{club}-{kind}.json'
    if not path.exists():
        url = f'https://statsapi.mlb.com/api/v1/teams/{club}/{kind}?season=2023'
        if kind == 'roster':
            url += '&rosterType=fullSeason'
        for attempt in range(4):
            try:
                with urlopen(url, timeout=18) as response:
                    data = json.load(response)['roster']
                break
            except OSError:
                if attempt == 3:
                    raise
                sleep(2**attempt)
        path.write_text(json.dumps(data), encoding='utf8')
    return json.loads(path.read_text(encoding='utf8'))


def box_numbers(club):
    """Use in-game uniforms where a transaction overwrote a roster entry."""
    path = cache / f'2023-{club}-numbers.json'
    if not path.exists():
        url = f'https://statsapi.mlb.com/api/v1/schedule?sportId=1&teamId={club}&startDate=2023-09-08&endDate=2023-09-14'
        with urlopen(url, timeout=20) as response:
            game = json.load(response)['dates'][0]['games'][0]['gamePk']
        with urlopen(f'https://statsapi.mlb.com/api/v1/game/{game}/boxscore', timeout=20) as response:
            boxes = json.load(response)['teams']
        box = next(box for box in boxes.values() if box['team']['id'] == club)
        numbers = {k: v.get('jerseyNumber', '') for k,v in box['players'].items()}
        path.write_text(json.dumps(numbers), encoding='utf8')
    return json.loads(path.read_text(encoding='utf8'))


# The API drops some uniforms on reassignment. Verified in the 2023
# Baseball Almanac uniform lists (BAL, CHA, HOA, NYN, OAK, TOR).
missing = {680694: '39', 657053: '47', 664285: '59', 641360: '50', 686610: '64', 579328: '16'}


def squad(team):
    club = team['id']
    roster = {p['person']['id']: p for p in read(club, 'roster')}
    staff = read(club, 'coaches')
    players = {}
    numbers = box_numbers(club)
    for p in team['bats'] + team['arms']:
        record = roster.get(p['id'], {})
        number = record.get('jerseyNumber', '')
        live = numbers.get('ID' + str(p['id']))
        if live and live != number:
            print('Box score', club, p['name'], number, '->', live)
        number = live or number or missing.get(p['id'], '')
        players[p['id']] = [number, record.get('position', {}).get('abbreviation', 'P')]
    coaches = [[c['person']['id'], c['person']['fullName'], c.get('jerseyNumber', ''), c['jobId'], c['job']] for c in staff]
    unique = {}
    for coach in coaches:
        unique.setdefault(coach[0], coach)
    return club, dict(players=players, staff=list(unique.values()))


with ThreadPoolExecutor(max_workers=5) as pool:
    data = dict(pool.map(squad, teams))
print('People', sum(len(t['players']) for t in data.values()), 'coaches', sum(len(t['staff']) for t in data.values()))
print(sorted(set(c[3] for t in data.values() for c in t['staff'])))
target = root / 'src/features/simulation/uniforms.json'
target.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf8')
