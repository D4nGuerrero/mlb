import test from 'node:test';
import { rigValues } from '../../src/features/simulation/rigData.mjs';
import assert from 'node:assert/strict';
import {
  trackRows,
  TRACKS,
  copyMotion,
  keyIndex,
  upsertKey,
  deleteKey,
  validateMotion,
  sourceText,
  displayValue,
  rawValue,
  mirroredYawDelta,
  mirroredPositionDelta,
} from './swingStudioData.mjs';
const fixture = () => {
  const m = { name: 'Corey Seager', hand: 'L', height: 6.3, rearToe: 3.4 };
  for (const name of Object.keys(TRACKS))
    m[name] = [[-0.5, ...TRACKS[name].fields.map(([, , lo, hi]) => (lo + hi) / 2)]];
  m.gather = [
    [-0.5, -2, 4, 2],
    [-0.15, -2, 4, 2],
  ];
  m.launch = [[-0.1, -2, 4, 1]];
  m.follow = [[0.1, -2, 4, 1]];
  m.leadPivot = [[0, 0, 0, 0]];
  m.leadFoot = [
    [-0.5, -3, 0.2, 1],
    [-0.1, -3, 0.2, -1],
  ];
  m.barrel = [
    [-0.5, 180, 45, 0],
    [0, 0, 0, 0],
  ];
  return m;
};
test('upsert preserves ordering and replaces matching timestamps', () => {
  const m = fixture();
  upsertKey(m, 'turns', -0.6, [1, 2, 0.1]);
  upsertKey(m, 'turns', -0.6, [2, 3, 0.2]);
  assert.equal(m.turns.length, 2);
  assert.deepEqual(m.turns[0], [-0.6, 2, 3, 0.2]);
  assert.equal(keyIndex(m.turns, -0.6), 0);
  assert.equal(deleteKey(m, 'turns', -0.6), true);
  assert.equal(deleteKey(m, 'turns', -0.5), false);
});
test('old drafts gain a neutral front leg, and swivel keys can be edited after plant', () => {
  const old = fixture();
  delete old.leadLeg;
  const m = validateMotion(old);
  assert.deepEqual(m.leadLeg, [[0, 0, 0, 0]]);
  upsertKey(m, 'leadLeg', 0.12, [0.4, 0, 0]);
  assert.equal(validateMotion(m).leadLeg[1][1], 0.4);
  assert.throws(() => upsertKey(m, 'leadFoot', 0.12, [1, 1, 1]));
});
test('phase boundaries and contact are protected', () => {
  const m = fixture();
  assert.throws(() => upsertKey(m, 'launch', 0, [1, 2, 3]));
  assert.throws(() => upsertKey(m, 'barrel', 0, [1, 2, 0]));
  assert.equal(deleteKey(m, 'gather', -0.15), false);
  assert.equal(deleteKey(m, 'leadFoot', -0.1), false);
});
test('unit conversions and left-handed mirror', () => {
  assert.ok(Math.abs(rawValue(displayValue(1.97, 'rad'), 'rad') - 1.97) < 1e-12);
  assert.equal(rawValue(35, 'fraction'), 0.35);
  assert.deepEqual(mirroredPositionDelta([1, 2, 3]), [-1, 2, 3]);
  assert.equal(mirroredYawDelta(1), -1);
});
test('validated source round trips, drafts are isolated, malformed input rejected', () => {
  const m = fixture();
  assert.deepEqual(validateMotion(m), m);
  assert.notEqual(copyMotion(m).hips, m.hips);
  assert.ok(sourceText(m).includes('export const seager: BattingMotion'));
  m.hips.push(m.hips[0]);
  assert.throws(() => validateMotion(m));
});

test('anatomical keys survive save and can be deleted', () => {
  const m = fixture();
  upsertKey(m, 'rightWrist:rotate', -0.1, [10, 25, -5]);
  m.rigLocks = { hands: true, ikTargets: true };
  const saved = validateMotion(m);
  assert.deepEqual(saved.rig['rightWrist:rotate'], [[-0.1, 10, 25, -5]]);
  assert.ok(sourceText(saved).includes('rightWrist:rotate'));
  assert.equal(saved.rigLocks.ikTargets, true);
  assert.equal(deleteKey(saved, 'rightWrist:rotate', -0.1), true);
  assert.equal(trackRows(saved, 'rightWrist:rotate').length, 0);
});
test('sparse correction returns smoothly to baseline', () => {
  const rows = [[0, 10, 20, 30]];
  assert.deepEqual(rigValues(rows, 0), [10, 20, 30]);
  assert.deepEqual(rigValues(rows, -0.09), [0, 0, 0]);
  assert.ok(Math.abs(rigValues(rows, 0.04)[0] - 5) < 1e-10);
  assert.deepEqual(rigValues(rows, 0.09), [0, 0, 0]);
});
test('invalid anatomical track, lock and key are rejected', () => {
  const m = fixture();
  m.rig = { 'not-a-joint': [[0, 0, 0, 0]] };
  assert.throws(() => validateMotion(m));
  m.rig = { 'head:rotate': [[0, 0, 0, 200]] };
  assert.throws(() => validateMotion(m));
  m.rig = {};
  m.rigLocks = { bad: true };
  assert.throws(() => validateMotion(m));
});
