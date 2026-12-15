// node --experimental-strip-types engine/tests/world.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liveFrame, backupFirst } from '../../src/features/simulation/fielding.ts';
import { program } from '../../src/features/simulation/presentation.ts';
import { clipTiming } from '../../src/features/simulation/infield.ts';
import { looseFoul } from '../../src/features/simulation/motion.ts';
import { returnFrame } from '../../src/features/simulation/between.ts';
import { StadiumWorld } from '../../src/features/simulation/world.ts';
import { defenseCard } from '../../src/features/simulation/roster.ts';
import {
  defenseSpots,
  spectatorSeat,
  managerEye,
  deckSpot,
} from '../../src/features/simulation/stadiumMap.ts';
import { findPreview } from '../../src/features/simulation/preview.ts';
import { Vector3 } from 'three';
const {
  instance: { exports: wasm },
} = await WebAssembly.instantiate(
  readFileSync(new URL('../../src/features/simulation/diamond.wasm', import.meta.url)),
);
function run(req) {
  const bytes = new TextEncoder().encode(JSON.stringify(req));
  const ptr = wasm.reserve(bytes.length);
  new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes);
  const n = wasm.simulate();
  return JSON.parse(new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, wasm.output(), n)));
}
const teams = run({ mode: 'rosters' });
function fixture(i, offense, dh = false, risp = true) {
  const pair = [i, (i + 1) % teams.length];
  const game = run({ mode: 'game', settings: { teams: pair, seed: 42 }, steps: 0 });
  const w = new StadiumWorld(pair.map((k) => ({ ...teams[k], uniformSeed: 992 })));
  w.advance(0);
  const defense = 1 - offense;
  const club = w.clubs[offense];
  const card = defenseCard(club, game.sides[offense].order, club.arms[game.sides[offense].pitcher]);
  const batter = dh
    ? game.sides[offense].order.find((id) => !card.includes(club.bats[id]))
    : club.bats.indexOf(card[1]);
  const striker = club.bats[batter];
  const runner = club.bats.find((p) => p !== striker);
  w.observe(striker, new Vector3(2.7, 0, 0), 0, 'At bat', 'bat');
  w.observe(runner, new Vector3(0, 0, -127), 0, 'Running', 'helmet');
  const old = w.clubs[defense],
    arm = old.arms[game.sides[defense].pitcher];
  const leaving = [...defenseCard(old, game.sides[defense].order, arm), arm];
  leaving.forEach((p, zone) => w.observe(p, defenseSpots[zone], 0, 'Fielding', 'glove'));
  const event = {
    batter,
    side: offense,
    outs: 3,
    result: 'Strikeout',
    paths: [{ id: club.bats.indexOf(runner), from: risp ? 2 : 1, to: 2 }],
    running: '',
    runs: 0,
  };
  game.side = defense;
  const saved = JSON.stringify(game);
  w.react(event, game);
  return { w, game, event, saved, card, hero: w.agents.get(striker), leaving };
}
let changes = 0;
const layouts = new Set();
let misses = 0;
function checkBreak(w) {
  const b = w.break;
  assert(b.signal >= 95 && b.finalRelease > b.signal && b.finalRelease < b.signal + 5);
  assert(b.pitchTypes.length >= 4 && b.tag > b.finalRelease && b.returned);
  assert.equal(b.remaining, 0);
  assert.equal(new Set(b.balls.map((ball) => ball.id)).size, b.balls.length);
  assert.deepEqual(
    b.balls.filter((ball) => ball.active).map((ball) => ball.holder.key),
    [b.pitcher.key],
  );
  assert(b.balls.every((ball) => !ball.flight));
  assert.equal(new Set(b.rounds).size, 3);
  assert(b.groups.every((g) => g.turn > 0 && g.done));
  assert(b.groups.some((g) => g.ball.state === 'seats'));
  assert(w.attendants.every((a) => !a.job && a.position.distanceTo(a.home) < 0.01));
  for (const a of [...w.crew, b.backup, ...b.groups.map((g) => g.reserve)])
    if (a) assert(a.position.distanceTo(a.home) < 0.01);
  layouts.add(b.layout);
  for (const ball of b.balls) misses += ball.misses;
}
for (let i = 0; i < teams.length; i++) {
  const { w, game, event, saved, hero, card, leaving } = fixture(i, i % 2);
  const original = w.helmet;
  assert.equal(w.featured, hero);
  assert.equal(hero.job.kind, 'slam');
  assert.equal([...w.traveling].filter((a) => a.carryingKit).length, 1);
  assert(leaving.every((p) => w.traveling.has(w.agents.get(p))));
  assert(w.traveling.size >= 18);
  w.advance(0.7);
  assert.equal(hero.gear, 'bare');
  w.react(event, game);
  assert.equal(w.helmet, original);
  assert.equal(w.helmet.picked, false);
  let met = false;
  for (let frame = 22; frame <= 4800 && !w.ready; frame++) {
    const before = [...w.traveling].map((a) => [a, a.position.clone()]);
    w.advance(frame / 30);
    const balls = w.break.balls;
    const held = balls.map((b) => b.holder).filter(Boolean);
    assert.equal(new Set(held).size, held.length);
    for (const b of balls) {
      assert(
        b.position.toArray().every(Number.isFinite) && b.velocity.toArray().every(Number.isFinite),
      );
      if (b.flight?.kind === 'pitch') assert(!b.receiver.job);
    }
    for (const [a, point] of before) {
      assert(a.position.distanceTo(point) < 0.8, 'continuous motion');
      if (a.job?.kind === 'meet' && a.job.partner.job?.kind === 'meet') met = true;
    }
  }
  assert(
    w.ready && met && w.helmet.picked,
    JSON.stringify([
      i,
      met,
      w.ready,
      w.helmet.picked,
      [...w.traveling]
        .filter((a) => a.job)
        .map((a) => [a.person.name, a.label, a.age, a.position, a.destination]),
    ]),
  );
  checkBreak(w);
  assert.equal(hero.gear, 'glove');
  assert(w.helmet.helper.position.distanceTo(w.helmet.helper.home) < 0.001);
  card.forEach((p, k) => assert(w.agents.get(p).position.distanceTo(defenseSpots[k]) < 0.001));
  const order = game.sides[game.side].order;
  assert(
    w.agents.get(w.clubs[game.side].bats[order[1]]).position.distanceTo(deckSpot(game.side)) <
      0.001,
  );
  assert.equal(JSON.stringify(game), saved);
  w.release();
  assert(!w.changing && !w.traveling.size && !w.helmet);
  changes++;
  for (let bucket = 0; bucket < 6; bucket++) {
    const values = [(bucket + 0.1) / 6, 0.5, 0.7, 0.5, 0.5];
    const s = spectatorSeat(teams[i], () => values.shift());
    assert(s.every(Number.isFinite) && s[1] > 10);
    if (bucket >= 3) assert(s[2] < -150);
  }
}
assert.equal(layouts.size, 3);
assert(misses > 0);
console.log('Warm-up layouts', layouts, 'recovered drops', misses);
const dh = fixture(0, 0, true);
dh.w.advance(170);
assert(dh.w.ready && dh.w.helmet.picked);
assert.equal(dh.hero.activity, 'Bench');
assert(dh.hero.home.distanceTo(dh.hero.position) < 0.001);
const ordinary = fixture(1, 1, false, false);
assert(!ordinary.w.helmet);
ordinary.w.release(true);
assert(!ordinary.w.traveling.size);
const fast = fixture(0, 0),
  slow = fixture(0, 0);
fast.w.pace = 8;
fast.w.advance(1);
for (let i = 1; i <= 480; i++) slow.w.advance(i / 60);
for (const [key, a] of fast.w.byKey) {
  const b = slow.w.byKey.get(key);
  assert.deepEqual(a.position, b.position);
  assert.equal(a.job?.kind, b.job?.kind);
}
assert.equal(managerEye(0)[0], -managerEye(1)[0]);
for (const situation of ['Third out · Strikeout with RISP', 'Third out · Fielding play']) {
  const sample = findPreview({ teams: [18, 3], seed: 88 }, { situation }, (settings) =>
    run({ mode: 'game', settings: { ...settings, live_defense: true } }),
  );
  assert.equal(sample.outs, 3);
}
// The everyday handoff should run concurrently with returns to the bench.
// Use a real worker trace with an infield throw and inspect ownership during flight.
const settings = { teams: [18, 3], seed: 66, live_defense: true };
const game = run({ mode: 'game', settings });
// Keep the same population across successive ends, including delayed receivers.
// A real result is never changed by the substitution in the visual fixture.
const population = new StadiumWorld(
  settings.teams.map((k) => ({ ...teams[k], uniformSeed: settings.seed })),
);
let wall = 0,
  innings = 0,
  reservePitches = 0,
  crewSeen = false;
population.advance(0);
for (const [i, event] of game.events.entries()) {
  if (event.outs < 3) continue;
  const after = run({ mode: 'game', settings, steps: i + 1 });
  if (after.done) break;
  const snapshot = JSON.stringify(after);
  const club = population.clubs[event.side];
  const side = after.sides[event.side];
  const catcher = defenseCard(club, side.order, club.arms[side.pitcher])[7];
  population.observe(catcher, new Vector3(0, 0, -127), 0, 'Running', 'helmet');
  population.ballsUsed = 2;
  population.track(event, after, 25);
  population.react(event, after);
  const b = population.break;
  assert(b);
  population.pace = [1, 2, 4, 8][innings % 4];
  let reserveCaught = false;
  for (let j = 0; j < 1500 && !population.ready; j++) {
    wall += 0.125;
    population.advance(wall);
    if (b.backup && b.battery.holder === b.backup) reserveCaught = true;
    if (population.crew.some((a) => a.routine === 'Raking dirt')) crewSeen = true;
  }
  assert(
    population.ready,
    JSON.stringify([
      i,
      b.caption,
      b.balls.map((x) => [x.id, x.state, x.holder?.label, x.flight?.kind]),
    ]),
  );
  if (b.backup) {
    assert(reserveCaught);
    reservePitches++;
  }
  checkBreak(population);
  assert.equal(b.battery.holder, b.pitcher);
  assert(b.signal > 95);
  assert.equal(JSON.stringify(after), snapshot);
  population.release();
  assert.equal([...population.agents.values()].filter((a) => a.possession).length, 1);
  innings++;
}
assert(innings >= 16 && reservePitches && crewSeen);
console.log('Continuous game breaks', innings, 'with reserve catcher', reservePitches);
const ground = game.events.find(
  (e) => e.outs < 3 && e.result === 'Groundout' && e.fielding?.throws.at(-1)?.zone === 3,
);
assert(ground);
const frameGame = run({ mode: 'game', settings, steps: game.events.indexOf(ground) + 1 });
const snapshot = JSON.stringify(frameGame);
const live = new StadiumWorld(settings.teams.map((k) => teams[k]));
const d = 1 - ground.side;
const field = live.clubs[d];
const pitcher = field.arms[ground.pitcher];
const hitter = live.clubs[ground.side].bats[ground.batter];
const card = defenseCard(field, frameGame.sides[d].order, pitcher);
live.advance(0);
card.forEach((p, i) => live.observe(p, defenseSpots[i], 0, 'Fielding', 'glove'));
live.observe(card[3], new Vector3(63, 0, -63), 0, 'Fielding', 'glove');
live.observe(hitter, new Vector3(73, 0, -73), 0, 'Running', 'helmet');
const owner = () => [...live.agents.values()].filter((a) => a.possession).map((a) => a.person);
const leg = ground.fielding.throws.at(-1);
live.track(ground, frameGame, -1, 8);
assert.deepEqual(owner(), [pitcher]);
live.track(ground, frameGame, (leg.release + leg.caught) / 2);
assert.deepEqual(owner(), []);
live.track(ground, frameGame, leg.caught + 0.1);
assert.deepEqual(owner(), [card[3]]);
live.react(ground, frameGame);
const pass = live.returnThrow;
assert(pass);
live.advance((pass.release + pass.catchAt) / 2);
assert.deepEqual(owner(), []);
live.advance(pass.catchAt + 0.1);
assert.deepEqual(owner(), [pitcher]);
assert(live.traveling.has(live.agents.get(hitter)));
live.release();
live.advance(40);
assert.equal(live.traveling.size, 0);
assert.equal(live.agents.get(hitter).activity, 'Bench');
assert.equal(JSON.stringify(frameGame), snapshot);
console.log('Verified live groundout, concurrent bench return and single-owner ball transfer.');
console.log(
  'Verified ' +
    changes +
    ' changeovers, continuous travel, DH, helmet recovery, equipment exchange, replay-safe events, pace and seating sections.',
);

// Queue multiple calls for one attendant. The game ball never becomes a
// collectible and repeated render frames never create duplicate equipment.
const staff = live.attendants[ground.side];
const bat = { grip: new Vector3(2, 0.13, 0), axis: new Vector3(1, 0, 0) };
const foul = { ...ground, result: 'Foul', pitch: { ...ground.pitch, call: 'Foul', flight: null } };
const foulPos = new Vector3(ground.side ? 19 : -19, 0.121, 21);
for (let n = 0; n < 2; n++) {
  live.service(ground, bat);
  live.service(foul, undefined, foulPos);
}
assert.equal(live.looseGear.size, 2);
assert.equal(live.ballsUsed, 1);
const seen = new Set();
live.pace = 8;
for (let i = 1; i <= 180; i++) {
  live.advance(40 + i / 60);
  live.release();
  for (const item of live.looseGear) if (item.picked) seen.add(item.kind);
  assert.deepEqual(owner(), [pitcher]);
}
assert.deepEqual([...seen], ['bat', 'ball']);
assert.equal(live.looseGear.size, 0);
assert(staff.home.distanceTo(staff.position) < 1e-6);
assert(!looseFoul({ impact: { time: 0, point: [0, 3, 0], velocity: [0, 30, 100] } }, false));
assert(looseFoul({ impact: { time: 0, point: [0, 3, 0], velocity: [10, -10, 20] } }, false));
const change = { ...ground, outs: 3 };
live.react(change, { ...frameGame, side: 1 - ground.side, bases: [null, null, null] });
assert(live.supplier.jobs.some((job) => job.kind === 'refill'));
live.advance(210);
assert.equal(live.ballsUsed, 0);
assert(live.ready);
live.release();

// Test both sides of the plate and both throwing hands. A handoff or
// launch should never move the ball discontinuously across the diamond.
for (const left of [true, false])
  for (const batsLeft of [true, false]) {
    const exchange = program(foul).toss;
    assert(exchange.fresh);
    const frame = (t) => returnFrame(exchange, foul.pitch, t, batsLeft, left);
    const meet = frame(1.66);
    assert(meet.ball.y > meet.catcher.hands[0].y + 0.15);
    assert(meet.umpire.hands[0].distanceTo(meet.catcher.hands[0]) < 0.01);
    for (const t of [1.66, exchange.legs[0].release, exchange.legs[0].caught]) {
      assert(frame(t - 0.0001).ball.distanceTo(frame(t + 0.0001).ball) < 0.05);
    }
    assert(frame(exchange.end).catcher.hip.y < 1.3);
  }

for (const situation of ['3U groundout', '3–1 groundout', '3–6–1 double play']) {
  const event = findPreview(settings, { situation }, (cfg) => run({ mode: 'game', settings: cfg }));
  assert(event?.fielding);
  assert.equal(event.fielding.solo, situation === '3U groundout');
  assert.equal(
    event.fielding.throws.length,
    situation === '3U groundout' ? 0 : situation === '3–1 groundout' ? 1 : 2,
  );
}

// Deep catches use an infielder as a cutoff before the next pitch.
const relay = new StadiumWorld(settings.teams.map((k) => teams[k]));
const defense = relay.clubs[d],
  arm = defense.arms[ground.pitcher];
const spots = defenseCard(defense, frameGame.sides[d].order, arm);
relay.advance(0);
spots.forEach((p, i) => relay.observe(p, defenseSpots[i], 0, 'Fielding', 'glove'));
relay.react(
  { ...ground, result: 'Flyout', fielding: { ...ground.fielding, zone: 5, throws: [] } },
  frameGame,
);
const firstPass = relay.returnThrow;
assert(firstPass.next && firstPass.next.from === firstPass.to);
relay.advance(firstPass.catchAt + 0.1);
assert(firstPass.to.possession && relay.returnThrow === firstPass.next);
relay.advance(firstPass.next.catchAt + 0.1);
assert(relay.agents.get(arm).possession && !firstPass.to.possession);

const counts = { feeds: 0, solo: 0, backup: 0, replay: 0, turns: 0 };
for (let seed = 1; seed <= 30; seed++) {
  for (const event of run({ mode: 'game', settings: { ...settings, seed } }).events) {
    const f = event.fielding;
    if (!f) continue;
    if (event.outs < 3 && event.result === 'Double') {
      const show = program(event);
      const at = clipTiming(event).end + 1.3;
      if (show.frame(at, true).shot === 'swing') {
        assert.equal(show.frame(at, true).approach, -1);
        assert(show.frame(at, false).approach >= 0);
        counts.replay++;
      }
    }
    if (!f.cover_first) continue;
    if (f.solo) counts.solo++;
    const last = f.throws.at(-1);
    if (last?.zone !== 8) {
      const pose = backupFirst(f, 1);
      assert(pose.pose.hip.x > 0);
      counts.backup++;
      continue;
    }
    counts.feeds++;
    if (f.throws.length === 2) counts.turns++;
    assert.equal(f.zone, 3);
    assert.equal(last.bag, 1);
    assert(last.caught >= f.cover_first);
    assert.equal(last.caught, f.call);
    const atBag = liveFrame(f, last.caught);
    const p = atBag.players.at(-1).pose;
    assert(p.feet[0].distanceTo(new Vector3(last.spot[0], 0.375, last.spot[1])) < 0.01);
    assert(p.hands[1].distanceTo(atBag.ball) < 0.01);
    assert(liveFrame(f, 1).players.at(-1).pose.hip.x > 3);
    assert.equal(
      event.result === 'Groundout' ||
        event.result === 'Double play' ||
        event.result === 'Sacrifice bunt',
      f.call < f.first,
    );
  }
}
assert(
  Object.values(counts).every((n) => n > 0),
  JSON.stringify(counts),
);
console.log('Verified foul exchange, attendant queue, refill and 30 seeded games', counts);
