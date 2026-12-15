// Run with node --experimental-strip-types engine/tests/animation.mjs on Node 22.
import assert from 'node:assert/strict';
import { buildClub, deployment } from '../../src/features/simulation/roster.ts';
import { gearRoute, Preparation } from '../../src/features/simulation/onDeck.ts';
import './pitching.mjs';
import './seager.mjs';
import { checkClearance } from './gloves.mjs';
import { readFileSync } from 'node:fs';
import { armJoints, armLength, torsoRotation } from '../../src/features/simulation/athlete.ts';
import { v } from '../../src/features/simulation/diamond3d.ts';
import { watchPlay } from '../../src/features/simulation/plateUmpire.ts';
import { liveBall } from '../../src/features/simulation/fielding.ts';
import { returnFrame, trackFromPlate } from '../../src/features/simulation/between.ts';
import { program, openingProgram, walkTime } from '../../src/features/simulation/presentation.ts';
import { noDoubt, pocketTime, foulPoint } from '../../src/features/simulation/motion.ts';
import { throwGlove } from '../../src/features/simulation/gloveThrow.ts';
import { returnToBench, walkToPlate, leaveBox } from '../../src/features/simulation/walk.ts';
import { runningAnimations } from '../../src/features/simulation/baserunning.ts';
import { turf, dugoutPoint } from '../../src/features/simulation/dugout.ts';
import { Mesh, MeshBasicMaterial, Raycaster } from 'three';
import { soundCues } from '../../src/features/simulation/soundCues.ts';
import {
  examplePlay,
  playResult,
  previewMatchup,
  testPlays,
} from '../../src/features/simulation/preview.ts';
import {
  basePlan,
  runnerPose,
  progress,
  baseCaption,
  onBase,
} from '../../src/features/simulation/baserunning.ts';
import { firstBase, firstTouch, hitterMotion } from '../../src/features/simulation/runner.ts';
import {
  groundPlay,
  groundPoint,
  clipTiming,
  fieldCaption,
} from '../../src/features/simulation/infield.ts';
import { defenseFrame, stealFrame } from '../../src/features/simulation/defense.ts';
import {
  arrival,
  endTime,
  flightRate,
  flightDuration,
  driveReaction,
  fenceTime,
  seatsTime,
  flightTime,
  matchup,
  pitchPosition,
  release,
  target,
} from '../../src/features/simulation/motion.ts';
import { releasePoint } from '../../src/features/simulation/pitching.ts';
import {
  batterPose,
  battedPoint,
  delivery,
  pitchPoint,
  receive,
  rubber,
  startPoint,
  target3d,
} from '../../src/features/simulation/play3d.ts';

const bytes = readFileSync(new URL('../../src/features/simulation/diamond.wasm', import.meta.url));
const {
  instance: { exports: engine },
} = await WebAssembly.instantiate(bytes);
function run(request) {
  const input = new TextEncoder().encode(JSON.stringify(request));
  const ptr = engine.reserve(input.length);
  new Uint8Array(engine.memory.buffer, ptr, input.length).set(input);
  const length = engine.simulate();
  return JSON.parse(
    new TextDecoder().decode(new Uint8Array(engine.memory.buffer, engine.output(), length)),
  );
}
const teams = run({ mode: 'rosters' });
let fallback = 0;
for (const team of teams) {
  const club = buildClub(team, 42);
  const again = buildClub(team, 42);
  const known = new Set([...club.members.values()].filter((p) => !p.assigned).map((p) => p.number));
  for (const person of club.members.values()) {
    assert.match(person.number, /^\d{1,2}$/);
    assert.equal(person.number, again.members.get(person.id).number);
    if (person.assigned) {
      assert(!known.has(person.number));
      known.add(person.number);
      fallback++;
    }
  }
  assert(club.call && club.answer && club.manager && club.bases.every(Boolean));
  if (team.id === 140) assert.equal(club.members.get(608369).number, '5');
  if (team.id === 147) assert.equal(club.members.get(592450).number, '99');
  for (const [i, pitcher] of club.arms.entries()) {
    const order = club.defaultOrder.slice();
    if (i > 8) order[0] = i;
    const side = { order, pitchers: club.arms.map((_, j) => ({ pitches: j < i ? 5 : 0 })) };
    for (const batting of [false, true]) {
      const active = [order[0], order[8], order[7]].map((k) => club.bats[k].id);
      const a = deployment(club, side, batting, pitcher, active, order[1]);
      if (!batting) assert.equal(a.field.size, 9);
      else assert.equal(a.preparing.id, club.bats[order[1]].id);
      const ids = [
        ...a.field,
        ...[...a.bench, ...a.rail, ...a.pen, club.call, club.answer, ...club.receivers].map(
          (p) => p.id,
        ),
      ];
      assert.equal(ids.length, new Set(ids).size, team.code + ' duplicated a person');
      assert.deepEqual(new Set(ids), new Set(club.members.keys()));
      assert(!a.pen.includes(pitcher));
    }
  }
}
for (const d of [-1, 1])
  for (const i of [0, 6, 12]) {
    const route = gearRoute(i, d, 1234 + i);
    const prep = new Preparation(route, 13);
    assert(!prep.advance(13.25));
    const old = prep.distance;
    prep.advance(13.25);
    assert.equal(prep.distance, old);
    assert(!route.sample(route.pickup).wearing);
    assert(route.sample(route.carry).wearing);
    assert(route.route(route.stairs).y < 0);
    assert(Math.abs(route.route(route.outside).y) < 0.01);
    for (let x = 0; x < route.length; x += 0.1) {
      const frame = route.sample(x);
      assert(Number.isFinite(frame.pose.hip.length() + frame.hat.length() + frame.held.length()));
    }
    assert(prep.advance(45));
    assert(route.route(prep.distance).distanceTo(route.circle) < 0.01);
  }
console.log(
  'Verified 30 club rosters, unique assignments, gear pickup, stairs and ' +
    fallback +
    ' fallback numbers.',
);
const hands = new Set();
const calls = new Set();
let count = 0,
  flights = 0;
const finite = (vector) => assert(vector.toArray().every(Number.isFinite));
const zones = new Set();
let playsAtFirst = 0;
function checkInfield(event) {
  const plan = groundPlay(event);
  if (!plan) {
    assert.notEqual(event.result, 'Groundout');
    return;
  }
  const { pitch, pickup, transfer, release: throwAt, caught, safe, call, finish, solo } = plan;
  const frame = (t) => defenseFrame(plan, t);
  playsAtFirst++;
  zones.add(plan.zone);
  assert.equal(safe, event.result === 'Single');
  assert.equal(caught > firstTouch, safe);
  assert.equal(clipTiming(event).reveal, arrival(pitch) + call);
  assert(clipTiming(event).end > arrival(pitch) + Math.max(caught, firstTouch) + 0.5);
  assert(fieldCaption(plan, call).startsWith(safe ? 'SAFE' : 'OUT'));
  assert(groundPoint(plan, 0).distanceTo(target3d(pitch)) < 1e-6);
  const field = frame(pickup);
  assert(field.fielder.hands[1].distanceTo(groundPoint(plan, pickup)) < 0.001, 'missed pickup');
  checkClearance(field.fielder);
  assert.equal(field.fielder.gloveClose, 0);
  assert.equal(frame(pickup + 0.1).fielder.gloveClose, 1);
  assert.equal(frame(throwAt).fielder.gloveClose, solo ? 1 : 0);
  if (!solo) {
    assert.equal(frame(caught).first.gloveClose, 0);
    assert.equal(frame(caught + 0.1).first.gloveClose, 1);
  }
  const atFirst = frame(caught);
  const defender = atFirst.first ?? atFirst.fielder;
  assert(atFirst.ball.distanceTo(defender.hands[1]) < 0.001);
  assert(
    defender.feet[0].distanceTo(firstBase) < 0.78 && defender.feet[0].y >= 0.37,
    'first baseman off bag',
  );
  if (!solo) {
    const start = frame(throwAt);
    assert(start.ball.distanceTo(start.fielder.hands[0]) < 0.001);
    assert(
      frame((throwAt + caught) / 2).ball.y > 0.5 * (start.ball.y + atFirst.ball.y),
      'flat throw',
    );
  }
  const { umpire } = frame(call + 0.48);
  assert.deepEqual(umpire.feet, frame(call - 0.2).umpire.feet, 'umpire feet slide on call');
  checkSignal(umpire, safe);
  for (const instant of [pickup, transfer, throwAt, caught]) {
    const before = frame(instant - 1e-5).ball;
    const after = frame(instant + 1e-5).ball;
    assert(before.distanceTo(after) < 0.01, 'discontinuous possession at ' + instant);
  }
  for (const left of [false, true]) {
    const runner = (t) => hitterMotion(pitch, arrival(pitch) + t, left, false).pose;
    assert(
      runner(firstTouch).feet.some((f) => f.distanceTo(firstBase) < 0.7 && f.y > 0.36),
      'missed first',
    );
    assert(runner(finish).hip.x > firstBase.x + 9, 'runner did not run through');
  }
  if (event.scenario) {
    // Jump backwards and forwards, as the review page and replay do.
    const before = frame(caught - 0.05);
    frame(pickup);
    frame(finish);
    assert.deepEqual(frame(caught - 0.05), before, 'seeking changed the play');
    let previous;
    for (let t = 0; t <= finish; t += 0.005) {
      const state = frame(t);
      finite(state.ball);
      assert(state.ball.y >= 0.1);
      if (previous) assert(state.ball.distanceTo(previous) < 1.6, 'ball jumped at ' + t);
      previous = state.ball;
      for (const player of [state.fielder, state.first, state.umpire].filter(Boolean)) {
        for (const { shoulder, elbow, hand } of armJoints(player)) {
          finite(elbow);
          assert(shoulder.distanceTo(hand) <= 2 * armLength);
        }
      }
    }
  }
}

const settings = Object.freeze({ teams: [18, 3], seed: 37 });
const live = run({ mode: 'game', settings, steps: 2 });
const saved = JSON.stringify(live);
function checkSignal(umpire, safe) {
  assert.equal(umpire.signal.safe, safe);
  assert.equal(umpire.signal.amount, 1);
  const forward = v(Math.sin(umpire.yaw), 0, Math.cos(umpire.yaw));
  const right = umpire.hands[0].clone().sub(umpire.shoulders);
  if (safe) {
    assert(umpire.hands[0].distanceTo(umpire.hands[1]) > 5, 'safe signal');
    assert(Math.abs(right.y) < 0.1);
  } else {
    assert(right.dot(forward) > 1.4 && right.y > 0.3 && right.y < 0.8, 'out fist in front of face');
  }
}

for (const result of testPlays) {
  const sample = examplePlay(settings, result, (config) => run({ mode: 'game', settings: config }));
  const event = previewMatchup(live, sample);
  if (result === 'Stolen base' || result === 'Caught stealing')
    assert.equal(event.running, result === 'Stolen base' ? 'Stole second' : result);
  else assert.equal(event.result, playResult(result));
  const focus = basePlan(event)?.focus;
  if (result === 'Tag up') {
    assert.equal(focus.from, 3);
    assert.equal(focus.start, flightDuration(event.pitch));
    assert.equal(progress(focus, focus.start - 0.01).d, 270);
    assert(progress(focus, focus.start + 0.5).d > 270);
    assert(baseCaption(focus, focus.start - 0.01).startsWith('Tagging up'));
  }
  if (result === 'First to third') assert.deepEqual([focus.from, focus.to], [1, 3]);
  if (result === 'Caught stealing') assert(baseCaption(focus, focus.touch + 0.1).startsWith('OUT'));
  if (result === 'Stolen base') assert(baseCaption(focus, focus.touch + 0.1).startsWith('SAFE'));
  if (result === 'Home run') assert.equal(progress(focus, basePlan(event).end).d, 366);
  if (focus) {
    const at = arrival(event.pitch);
    for (let i = 0; i < basePlan(event).end; i += 0.05) {
      const pose =
        focus.from === 0
          ? onBase(hitterMotion(event.pitch, at + i, false, false).pose, focus, i)
          : runnerPose(focus, i);
      for (const point of [pose.hip, pose.shoulders, ...pose.feet, ...pose.hands, ...pose.elbows])
        finite(point);
    }
  }
  assert.equal(event.scenario, result);
  checkInfield(event);
  if (['6–3 groundout', 'Infield single', 'Close out'].includes(result)) {
    assert.equal(groundPlay(event).zone, 1);
    if (result !== '6–3 groundout') {
      const margin = result === 'Close out' ? -0.075 : 0.09;
      assert(Math.abs(groundPlay(event).caught - firstTouch - margin) < 1e-6);
    }
  }
  assert.equal(event.side, live.side);
  assert.equal(event.batter, live.sides[live.side].order[live.sides[live.side].current]);
  const pitch = event.pitch;
  if (result === 'Out at home' || result === 'Tag up') {
    const field = event.fielding;
    for (const left of [false, true]) {
      const poseAt = (age) => {
        const t = (field?.call ?? focus.touch) + 0.14 + age;
        const ump = receive(pitch, arrival(pitch) + t, left, true, false);
        watchPlay(
          ump,
          left,
          t,
          field ? liveBall(field, t) : battedPoint(pitch, pitch.flight.hang),
          basePlan(event).routes,
          field?.throws,
          field?.call,
        );
        return ump;
      };
      assert(!poseAt(-0.01).signal);
      checkSignal(poseAt(0.5), result === 'Tag up');
      if (result === 'Tag up') {
        const front = poseAt(0.19);
        assert(front.hands[0].distanceTo(front.hands[1]) < 1);
        assert(front.hands.every((hand) => hand.z < front.shoulders.z - 1.7));
      }
      assert(!poseAt(1.04).signal);
    }
  }
  if (result === 'Out at home') {
    const field = event.fielding;
    const home = field.throws.find((leg) => leg.bag === 4);
    assert(home);
    for (const left of [false, true]) {
      const frame = (t) => {
        const ump = receive(pitch, arrival(pitch) + t, left, true, false);
        const ball = liveBall(field, t);
        const { eye, aim, fov } = watchPlay(
          ump,
          left,
          t,
          ball,
          basePlan(event).routes,
          field.throws,
        );
        const gaze = aim.sub(eye);
        const angle = (point) => gaze.angleTo(point.clone().sub(eye));
        return { gaze, angle, ball, half: (fov * Math.PI) / 360 };
      };
      const tag = frame(home.caught + 0.16);
      assert(tag.angle(v()) < tag.half && tag.angle(tag.ball) < tag.half);
      const outfield = frame(1);
      assert(outfield.angle(outfield.ball) < 1e-6);
      assert.deepEqual(frame(home.caught + 0.16).gaze, tag.gaze);
    }
  }
  if (result === 'Home run') {
    const at = fenceTime(pitch);
    const seats = seatsTime(pitch);
    assert.equal(driveReaction(pitch, arrival(pitch) - 0.01), 0);
    assert.equal(driveReaction(pitch, arrival(pitch) + 0.4), 1);
    assert.equal(driveReaction(pitch, arrival(pitch) + 2), 0);
    assert.equal(driveReaction({ ...pitch, flight: null }, arrival(pitch) + 0.4), 0);
    const home = previewMatchup(live, sample, 1);
    const away = previewMatchup(live, sample, 0);
    assert.equal(home.batter, live.sides[1].order[live.sides[1].current]);
    assert.equal(away.pitcher, live.sides[1].pitcher);
    const cues = soundCues(home);
    assert.deepEqual(
      cues.map((c) => c.name),
      [cues[0].name, 'clutchHR', 'clutchSustain'],
    );
    assert.deepEqual(soundCues(away), [cues[0]]);
    assert.equal(cues[0].time, arrival(pitch));
    assert(cues[1].time > cues[0].time && cues[1].time < seats);
    assert.equal(cues[2].time, seats);
    const touch = cues[2].until - arrival(pitch);
    assert(progress(focus, touch - 0.01).d < 360 && progress(focus, touch + 0.01).d >= 360);
    const sounds = (p) => soundCues({ ...home, pitch: p });
    const early = sounds({ ...pitch, impact: { time: -0.04, ev: 48 } });
    assert.equal(early[0].time, arrival(pitch) - 0.04);
    assert(early[0].gain < cues[0].gain);
    const miss = { ...pitch, flight: null, call: 'Swinging strike' };
    const strike = {
      ...home,
      paths: [],
      pitch: miss,
      outs: 1,
      runs: 0,
      running: '',
      result: 'Strikeout',
      changed: true,
    };
    const introduction = openingProgram(strike);
    assert.equal(introduction.frame(-walkTime, true).shot, 'phone');
    assert.equal(introduction.frame(-2.5, true).shot, 'bullpen');
    assert(introduction.frame(-2.5, true).approach > 0.5);
    assert.equal(introduction.frame(-1.5, true).shot, 'walkup');
    assert.equal(openingProgram({ ...strike, changed: false }).frame(-5, true).shot, 'walkup');
    assert.equal(introduction.frame(-0.01, true).approach, 1);
    assert.equal(introduction.frame(0, true).shot, 'live');
    assert.equal(introduction.toss, undefined);
    const dirt = { ...miss, impact: { point: [0, 2, 0], velocity: [40, -40, 10] } };
    assert(foulPoint(dirt, 0.1, false)[1] > foulPoint(dirt, 0.05, false)[1]);
    assert(foulPoint(dirt, 1, true)[0] < 40);
    const around = program(strike);
    assert.equal(around.frame(-4, true).shot, 'phone');
    assert.equal(around.frame(-2, true).shot, 'bullpen');
    assert.equal(around.frame(arrival(miss) + 0.8, true).shot, 'toss');
    assert.equal(around.toss.legs.length, 5);
    const plate = arrival(miss);
    const legs = around.toss.legs;
    const during = (i) => plate + (legs[i].release + legs[i].caught) / 2;
    assert(around.announce < plate + legs[0].caught);
    assert.equal(around.frame(during(0), true).shot, 'toss');
    assert.equal(around.frame(during(2), true).shot, 'walkup');
    assert.equal(around.frame(during(4), true).shot, 'receive');
    assert(around.end >= plate + around.toss.end);
    assert(around.end < plate + around.toss.end + 1);
    assert.equal(around.frame(around.end, true).approach, 1);
    let lastApproach = 0;
    for (const i of legs.keys()) {
      const time = during(i);
      const picture = around.frame(time, true);
      assert.equal(picture.picture, time);
      assert.equal(picture.approach, around.frame(time, false).approach);
      assert(picture.approach > lastApproach);
      assert(returnFrame(around.toss, miss, time - plate, false, false).air);
      lastApproach = picture.approach;
    }
    const award = program({
      ...strike,
      result: 'Walk',
      pitch: { ...miss, call: 'Ball' },
      paths: [{ id: 0, from: 0, to: 1, out: false, speed: 27 }],
    });
    assert(award.frame(plate + 1.5, true).approach > 0);
    assert(award.announce < plate + award.toss.end);
    assert(award.end < plate + 8);
    const thirdOut = program({ ...strike, outs: 3 });
    assert.equal(thirdOut.frame(thirdOut.end, true).approach, -1);
    assert.equal(
      program({ ...strike, paths: [{ id: 2, from: 1, to: 1, out: false, speed: 28 }] }).toss.legs
        .length,
      1,
    );
    assert.equal(program({ ...strike, result: 'Ball' }).toss.legs.length, 1);
    assert.equal(program({ ...strike, outs: 3 }).toss, undefined);
    assert.equal(program({ ...strike, running: 'Wild pitch' }).toss, undefined);
    for (const left of [false, true]) {
      const catcher = receive(miss, arrival(miss), left, false, false);
      trackFromPlate(catcher, 2, v(30, 3, -70));
      assert(catcher.hip.y > 2.5 && catcher.hip.x < -1.9);
      const retired = batterPose(miss, arrival(miss) + 1, left, false);
      leaveBox(retired, 6, left, 1);
      assert(retired.pose.hip.x > 10);
      assert(Math.abs(retired.axis.length() - 1) < 1e-5);
      const frame = (t) => returnFrame(around.toss, miss, t, !left, left);
      const reset = frame(around.end - plate);
      assert(reset.catcher.hip.y < 1.3);
      assert(reset.ball.distanceTo(reset.pitcher.hands[left ? 0 : 1].clone().add(rubber)) < 0.001);
      const called = { ...miss, call: 'Called strike' };
      const armAt = (t) => receive(called, plate + t, left, true, false).hands[0].y;
      assert(armAt(0.55) > armAt(2) + 1.8);
      for (const leg of around.toss.legs) {
        for (const time of [leg.release, leg.caught])
          assert(frame(time - 0.0001).ball.distanceTo(frame(time + 0.0001).ball) < 0.055);
        assert(frame((leg.release + leg.caught) / 2).air);
        assert.equal(frame(leg.caught).spin, frame(leg.caught + 0.1).spin);
      }
    }
    const routine = {
      ...strike,
      pitch: { ...pitch, flight: { ...pitch.flight, homer: false } },
      result: 'Flyout',
      fielding: { style: 'catch', pickup: 2, call: 2, throws: [], air: true },
    };
    const replay = (e) => program(e).frame(clipTiming(e).end + 0.3, true).shot;
    assert.notEqual(replay(routine), 'defense');
    const dive = { ...routine, fielding: { ...routine.fielding, style: 'dive' } };
    assert.equal(replay(dive), 'defense');
    const highlight = program(dive);
    const backLive = clipTiming(dive).end + 3.25;
    assert(highlight.frame(backLive, true).approach > 0.5);
    assert.equal(
      highlight.frame(backLive, true).approach,
      highlight.frame(backLive, false).approach,
    );
    assert.notEqual(replay({ ...dive, fielding: { ...dive.fielding, bobble: true } }), 'defense');
    assert.deepEqual(
      sounds(miss).map((c) => c.name),
      ['mitt'],
    );
    assert.equal(sounds(miss)[0].time, arrival(miss) + pocketTime(miss));
    assert.deepEqual(soundCues({ ...home, pitch: miss, running: 'Wild pitch' }), []);
    assert.deepEqual(sounds({ ...miss, call: 'Hit by pitch' }), []);
    assert.equal(
      program({ ...home, pitch: miss, paths: [], result: 'Swinging strike', runs: 0 }).announce,
      Infinity,
    );
    assert.equal(
      noDoubt({ ...pitch, flight: { ...pitch.flight, distance: pitch.flight.fence + 39 } }),
      false,
    );
    assert.equal(
      noDoubt({ ...pitch, flight: { ...pitch.flight, distance: pitch.flight.fence + 40 } }),
      true,
    );
    assert.equal(
      noDoubt({ ...pitch, flight: { ...pitch.flight, homer: false, distance: 500 } }),
      false,
    );
    for (const left of [false, true]) {
      const poseAt = (t) => {
        const pose = delivery(arrival(pitch) + t, left);
        throwGlove(pose, t, left);
        return pose;
      };
      assert(!poseAt(0.499).thrownGlove);
      assert(poseAt(0.5).thrownGlove.position.distanceTo(poseAt(0.5).hands[left ? 0 : 1]) < 0.13);
      assert(poseAt(0.72).thrownGlove.position.y < 0);
      assert(poseAt(1.5).thrownGlove.position.distanceTo(poseAt(6).thrownGlove.position) < 0.01);
    }
    const show = program(home);
    assert(show.duration >= 22 && show.duration <= 26);
    assert(Math.abs(show.home - arrival(pitch) - show.duration) < 1e-6);
    assert(Math.abs(progress(focus, show.runnerTime(focus, show.home)).d - 360) < 0.001);
    assert.equal(show.frame(show.home, true).shot, 'home');
    assert.equal(show.frame(show.home + 1, true).shot, 'return');
    assert.equal(show.frame(show.announce, true).shot, 'return');
    assert(show.frame(show.home + 2, true).approach > 0);
    assert.equal(show.frame(show.home + 5, true).shot, 'walkup');
    assert(show.frame(show.home + 5, true).approach > 0.65);
    assert(show.end < show.home + 7.5);
    for (const side of [0, 1])
      for (const left of [true, false]) {
        const spot = v(side ? 42 : -42, 0, 8);
        for (let t = 1; t < 4.4; t += 0.08) {
          const u = show.frame(show.home + t, true).approach;
          const next = walkToPlate(spot, u, left, 608369);
          assert(
            next.pose.hip.distanceTo(returnToBench(t, side).hip) > 2,
            'scorer ran into next hitter',
          );
        }
      }
    assert.equal(show.frame(at + 8.8, true).shot === 'live', false);
    assert.equal(show.frame(arrival(pitch) + 14, true).shot, 'swing');
    assert.equal(show.frame(arrival(pitch) + 14, false).shot, 'live');
    assert.equal(program(home, true).announce, Infinity);
    assert.equal(program({ ...home, outs: 3 }).announce, Infinity);
    assert.deepEqual(
      sounds({ ...miss, call: 'Foul' }).map((c) => c.name),
      ['contact'],
    );
    assert.equal(sounds({ ...miss, impact: { barrel: 2.05, ev: 100 } })[0].name, 'barrel');
    assert.equal(
      sounds({ ...pitch, flight: { ...pitch.flight, distance: pitch.flight.fence + 50 } })[0].name,
      'barrel',
    );
    assert.equal(sounds({ ...pitch, flight: { ...pitch.flight, homer: false } }).length, 1);
    assert(seats >= at && seats <= arrival(pitch) + Math.min(3.6, pitch.flight.hang) + 1e-6);
    assert.equal(seatsTime({ ...pitch, flight: { ...pitch.flight, homer: false } }), Infinity);
    assert(at > arrival(pitch) && endTime(pitch) - at > 1.5);
    const ball = battedPoint(pitch, (at - arrival(pitch)) * flightRate(pitch));
    assert(Math.abs(Math.hypot(ball.x - pitch.x, ball.z) - pitch.flight.fence) < 0.01);
  }
  for (const left of [false, true]) {
    const frame = (t) => hitterMotion(pitch, arrival(pitch) + t, left, false);
    const start = frame(0);
    const last = frame(2);
    if (!pitch.flight) {
      assert.equal(last.running, 0);
      continue;
    }
    assert(last.pose.hip.x > start.pose.hip.x + 5 && last.pose.hip.z < start.pose.hip.z - 5);
    assert(last.grip.y < 0.2 && last.grip.distanceTo(last.pose.hands[0]) > 5);
    for (let ms = 0; ms <= 2200; ms += 10) {
      const { pose, grip, axis, running } = frame(ms / 1000);
      [pose.hip, grip, axis, ...pose.feet, ...pose.hands].forEach(finite);
      assert(grip.y + axis.y * 2.47 >= 0);
      if (running > 0.35)
        for (const [i, foot] of pose.feet.entries()) {
          const d = i === 0 ? -1 : 1;
          const socket = pose.hip
            .clone()
            .add(
              v(
                d * 0.294 * Math.cos(pose.pelvisYaw),
                -0.119,
                -d * 0.294 * Math.sin(pose.pelvisYaw),
              ),
            );
          assert(foot.distanceTo(socket) < 2.94, 'running leg stretched');
        }
    }
  }
}
assert.equal(JSON.stringify(live), saved);
assert.deepEqual(run({ mode: 'game', settings, steps: 2 }), live);
// These are the three extra seeded groundouts used in infield.html.
for (const [seed, notation] of [
  [37, '4–3'],
  [39, '5–3'],
  [40, '3U'],
]) {
  const sample = examplePlay({ ...settings, seed }, 'Groundout', (config) =>
    run({ mode: 'game', settings: config }),
  );
  assert.equal(groundPlay(sample).notation, notation);
}
console.log(
  'Verified ' + testPlays.length + ' previews, game isolation, running and home run timing.',
);

// Sample more frequently than the displayed replay so even a one-frame elbow
// inversion or a bat that pauses at the plate fails the test.
function checkSwing(x, z, call, bunt = false) {
  const pitch = { x, z, mph: 92, call };
  const frame = (time, left = false) =>
    batterPose({ ...pitch, x: left ? -x : x }, arrival(pitch) + time, left, bunt);
  const barrel = (time) => {
    const { grip, axis } = frame(time);
    return grip.clone().addScaledVector(axis, 2.05);
  };
  let previous;
  for (let ms = -700; ms <= 720; ms += 2) {
    const t = ms / 1000;
    const { pose, axis, grip } = frame(t);
    const mirror = frame(t, true);
    const joints = armJoints(pose);
    const reflected = armJoints(mirror.pose);
    const spine = pose.shoulders.clone().sub(pose.hip).normalize();
    const head = pose.shoulders
      .clone()
      .addScaledVector(spine, 0.36)
      .add(v(0, 0.34, 0));
    const batPoint = grip
      .clone()
      .addScaledVector(axis, Math.max(-0.4, Math.min(2.47, head.clone().sub(grip).dot(axis))));
    assert(batPoint.distanceTo(head) > 0.49, 'bat crossed helmet at ' + ms);
    const inverse = torsoRotation(pose).invert();
    for (const [i, { shoulder, elbow, hand }] of joints.entries()) {
      assert(Math.abs(shoulder.distanceTo(elbow) - armLength) < 1e-6, 'upper arm stretched');
      assert(Math.abs(elbow.distanceTo(hand) - armLength) < 1e-6, 'forearm stretched');
      assert(
        elbow
          .clone()
          .multiply(v(-1, 1, 1))
          .distanceTo(reflected[1 - i].elbow) < 1e-6,
        'asymmetric elbow',
      );
      assert(hand.clone().sub(grip).cross(axis).length() < 1e-6, 'hand off handle');
      const local = hand.clone().sub(pose.hip).applyQuaternion(inverse);
      if (local.y > 0.1 && local.y < 1.8)
        assert(Math.hypot(local.x / 0.7, local.z / 0.47) > 1, 'hand inside torso');
      if (previous)
        assert(elbow.distanceTo(previous[i].elbow) < 0.16, 'abrupt elbow change at ' + ms);
    }
    previous = joints;
  }
  const contact = target3d(pitch);
  if (call === 'In play' || call === 'Foul') {
    assert(barrel(0).distanceTo(contact) < 0.12, 'contact misses pitch');
    if (!bunt) {
      assert(barrel(-0.002).z > 0 && barrel(0.002).z < 0);
      assert(barrel(-0.002).distanceTo(barrel(0.002)) > 0.2, 'bat stalls at impact');
      assert(frame(0.07).grip.z < frame(0).grip.z, 'no extension');
      assert(frame(0.34).grip.y > frame(0.34).pose.shoulders.y, 'low finish');
    }
  } else assert(barrel(0).distanceTo(contact) > 0.26, 'unexpected contact');
}
checkSwing(0, 2.5, 'In play');
checkSwing(0.75, 1.55, 'In play');
checkSwing(-0.75, 3.45, 'Foul');
checkSwing(0.7, 1.6, 'In play', true);
checkSwing(-0.4, 2.7, 'Swinging strike');
checkSwing(0.3, 2.3, 'Called strike');
checkSwing(1.45, 3.6, 'Ball');
checkSwing(-1.85, 2.55, 'Hit by pitch');

for (const left of [false, true]) {
  const releaseHand = delivery(release, left).hands[left ? 1 : 0].add(rubber);
  assert(releaseHand.distanceTo(startPoint(left)) < 1e-8);
  for (let frame = 0; frame < 170; frame++) {
    const pose = delivery(frame / 60, left);
    [pose.hip, pose.shoulders, ...pose.hands, ...pose.feet].forEach(finite);
  }
}
for (let i = 0; i < teams.length; i += 2) {
  const game = run({ mode: 'game', settings: { seed: i + 37, teams: [i, i + 1] } });
  const clubs = teams.slice(i, i + 2);
  for (const event of game.events) {
    const paths = basePlan(event);
    assert.equal(
      event.paths.filter((r) => r.to === 4 && !r.out).length,
      event.runs,
      JSON.stringify(event.paths),
    );
    assert.equal(new Set(event.paths.map((r) => r.id)).size, event.paths.length);
    const at = event.pitch ? arrival(event.pitch) : 0;
    for (const r of paths?.routes ?? []) {
      assert.ok(r.from >= 0 && r.from <= 3 && r.to >= r.from && r.to <= 4);
      if (!r.moving) continue;
      assert.ok(
        clipTiming(event).end >= at + (r.homer ? 4 + (r.touch - 4) / 1.75 : r.touch) - 0.01 ||
          groundPlay(event),
      );
      const bags = [
        v(),
        firstBase,
        v(0, 0, -2 * firstBase.x),
        v(-firstBase.x, 0, -firstBase.x),
        v(),
      ];
      if (r.steal) {
        const frame = (t) => stealFrame(r, event.pitch, false, t);
        const { release, caught, tag } = frame(0);
        assert.equal(tag < r.touch, r.out);
        assert(release > 0.5 && release < caught && caught < tag);
        assert(frame(release).catcher.hands[0].distanceTo(frame(release).ball) < 0.001);
        assert(frame(caught).fielder.hands[1].distanceTo(frame(caught - 0.00001).ball) < 0.01);
        assert.equal(frame(caught).fielder.gloveClose, 0);
        assert.equal(frame(tag).fielder.gloveClose, 1);
        checkClearance(frame(tag).fielder);
        const separation = frame(tag).fielder.hands[1].distanceTo(runnerPose(r, tag).feet[0]);
        assert(separation < 0.88, 'tag misses by ' + separation);
      }
      if (r.slide) {
        const final = runnerPose(r, r.touch);
        assert(final.hip.y < 0.6);
        assert(runnerPose(r, r.finish + 1.1).hip.y > 2.4);
        assert(final.feet[0].distanceTo(bags[r.to]) < 0.7);
      }
      if (r.through) assert(progress(r, r.finish).d > 90);
      for (let b = r.from + 1; b < r.to; b++) {
        let lo = 0,
          hi = paths.end;
        for (let j = 0; j < 22; j++) {
          const mid = (lo + hi) / 2;
          if (progress(r, mid).d < b * 90) lo = mid;
          else hi = mid;
        }
        assert(progress(r, hi).center.distanceTo(bags[b]) < 0.001);
        assert(
          runnerPose(r, hi).feet.some((p) => p.distanceTo(bags[b]) < 0.75),
          'missed a bag on the turn',
        );
        assert(progress(r, hi - 0.005).forward.dot(progress(r, hi + 0.005).forward) > 0.99);
      }
    }
    const p = event.pitch;
    if (!p) continue;
    count++;
    checkInfield(event);
    calls.add(p.call);
    const { side, pitcher, batter, southpaw, batsLeft, onDeck } = matchup(clubs, game, event);
    const order = game.sides[side].order;
    assert.equal(onDeck, order[(order.indexOf(event.batter) + 1) % order.length]);
    assert.equal(pitcher, clubs[1 - event.side].arms[event.pitcher]);
    assert.equal(batter, clubs[event.side].bats[event.batter]);
    assert.equal(side, event.side);
    hands.add(String(southpaw) + String(batsLeft));
    if (batter.hand === 'S') assert.notEqual(southpaw, batsLeft);
    assert(arrival(p) > release && endTime(p) > arrival(p));
    assert(flightTime(p) > flightTime({ ...p, mph: p.mph + 10 }));
    const start = startPoint(southpaw);
    const end = target3d(p);
    assert(pitchPoint(p, southpaw, 0).distanceTo(start) < 1e-8);
    assert(pitchPoint(p, southpaw, 1).distanceTo(end) < 1e-8);
    const middle = pitchPoint(p, southpaw, 0.5);
    assert(Math.abs(middle.x - (start.x + end.x) / 2 + p.dx * 0.25) < 1e-8);
    const flat = pitchPosition(p, releasePoint(southpaw), 1);
    assert(Math.hypot(...flat.map((n, j) => n - target(p)[j])) < 1e-8);
    const catcher = receive(p, arrival(p), batsLeft, false, false);
    catcher.hands.forEach(finite);
    const bat = batterPose(p, arrival(p), batsLeft, event.result === 'Sacrifice bunt');
    finite(bat.grip);
    assert(Math.abs(bat.axis.length() - 1) < 1e-6);
    if (p.flight) {
      flights++;
      assert(battedPoint(p, 0).distanceTo(end) < 1e-8);
      const land = battedPoint(p, p.flight.hang);
      // The engine permits a negative range for a pop-up that drifts behind home.
      const theta = (p.flight.spray * Math.PI) / 180;
      assert(Math.abs(land.x - p.x - p.flight.distance * Math.sin(theta)) < 1e-5);
      assert(Math.abs(land.z + p.flight.distance * Math.cos(theta)) < 1e-5);
      for (let n = 0; n <= 12; n++) finite(battedPoint(p, (p.flight.hang * n) / 12));
      if (Math.abs(p.x) < 0.7 && p.z > 1.5 && p.z < 3.5) {
        const barrel = bat.grip.clone().addScaledVector(bat.axis, 2.05);
        assert(barrel.distanceTo(end) < 0.1);
      }
    }
  }
}
assert.equal(hands.size, 4);
assert.equal(zones.size, 4);
console.log('Verified ' + playsAtFirst + ' plays at first across all four infield positions.');
for (const call of ['In play', 'Ball', 'Called strike', 'Swinging strike', 'Hit by pitch', 'Foul'])
  assert(calls.has(call));
console.log(
  `Verified ${count} deliveries and ${flights} fair trajectories in 15 games across all 30 clubs.`,
);
assert.equal(runningAnimations['original funny'], runnerPose);
const field = new Mesh(turf(), new MeshBasicMaterial());
field.rotation.x = -Math.PI / 2;
field.position.z = -170;
field.updateMatrixWorld();
const surfaceAt = (p) => new Raycaster(p, v(0, -1, 0)).intersectObject(field);
assert(surfaceAt(v(1, 10, -40)).length);
for (const d of [-1, 1]) {
  assert(!surfaceAt(dugoutPoint(d, 0, 10, 0)).length);
  assert(surfaceAt(dugoutPoint(d, 0, 10, 8)).length);
  const p = returnToBench(6, d === 1 ? 1 : 0);
  assert(p.hip.y < 0);
  assert(p.hip.distanceTo(dugoutPoint(d, 28 * d, -0.78, -1.5)) < 0.2);
  for (const u of [0, 0.1, 0.5, 0.97, 1]) {
    const walk = walkToPlate(v(42 * d, 0, 8), u, d === 1, 608369);
    assert(Number.isFinite(walk.pose.hip.length()));
    assert(Math.abs(walk.axis.length() - 1) < 0.001);
  }
}
console.log('Verified broadcast clock, glove throw, PA, catcher pop and dugout access.');
