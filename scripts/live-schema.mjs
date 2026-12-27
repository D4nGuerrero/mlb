import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('./fixtures/mlb.json', import.meta.url);
const recorded = JSON.parse(readFileSync(file));
const get = async (path) => {
  const response = await fetch('https://statsapi.mlb.com/api/v1/' + path, { signal: AbortSignal.timeout(15000) });
  assert.ok(response.ok, path + ' HTTP ' + response.status);
  return response.json();
};
const year = new Date().getUTCFullYear();
const season = (await get('seasons/' + year + '?sportId=1')).seasons[0];
assert.equal(Number(season.seasonId), year);
assert.ok(Date.parse(season.regularSeasonStartDate) < Date.parse(season.regularSeasonEndDate));
const people = (await get('people/search?names=Soto&sportIds=1')).people;
assert.ok(people.some((person) => person.id === 665742));
const fields = 'stats,splits,stat,avg,obp,slg,ops,gamesPlayed,hits,atBats,homeRuns';
const playoffs = {};
for (const id of [665742, 121578]) {
  const data = await get('people/' + id + '/stats?stats=career&group=hitting&sportId=1&gameType=P&fields=' + fields);
  const stat = data.stats[0].splits[0].stat;
  assert.ok(stat.gamesPlayed > 0 && stat.atBats >= stat.hits);
  playoffs[id] = stat;
}
if (process.argv.includes('--record-playoffs')) {
  recorded.playoffs = playoffs;
  recorded.playoffsRecorded = new Date().toISOString().slice(0, 10);
  writeFileSync(file, JSON.stringify(recorded, null, 2) + '\n');
}
console.log('MLB season, search and playoff schemas verified for', year);
