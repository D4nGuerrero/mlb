// node --experimental-strip-types engine/tests/pickoffs.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bases, basePlan, runnerPose, waiting } from '../../src/features/simulation/baserunning.ts';
import { leadPose, pickoffFrame } from '../../src/features/simulation/pickoff.ts';
import { clipTiming } from '../../src/features/simulation/infield.ts';

const bytes = readFileSync(new URL('../../src/features/simulation/diamond.wasm', import.meta.url));
const { instance } = await WebAssembly.instantiate(bytes);
const wasm = instance.exports;
const results = new Set();
const targets = new Set();
for (let seed = 0; seed < 100; seed++) {
  const data = Buffer.from(JSON.stringify({ mode: 'game', settings: { seed, teams: [18, 3] } }));
  const ptr = wasm.reserve(data.length);
  new Uint8Array(wasm.memory.buffer, ptr, data.length).set(data);
  const length = wasm.simulate();
  const game = JSON.parse(Buffer.from(wasm.memory.buffer, wasm.output(), length));
  for (const event of game.events) {
    const q = event.pickoff;
    if (!q) continue;
    targets.add(q.base);
    results.add(event.result);
    const route = basePlan(event).routes.find(r => r.from === q.base);
    assert.equal(event.pitch, null);
    assert.equal(route.out, !q.error && q.tag < q.back);
    if (q.attempt === 3 && !route.out && !q.error) assert.equal(event.result, 'Balk');
    for (const t of [0, q.turn, q.release, q.caught, q.tag, q.back, clipTiming(event).end]) {
      const frame = pickoffFrame(q, t, seed % 2 === 0, route.out);
      const pose = runnerPose(route, t);
      leadPose(pose, route, t, t, q, frame.ball);
      for (const point of [frame.ball, pose.hip, frame.pitcher.hip, frame.umpire.hip, frame.fielder.hip])
        assert.ok(Number.isFinite(point.length()));
      if (t === q.back && !q.chase)
        assert.ok(pose.hands[0].clone().setY(0).distanceTo(bases[q.base]) < 0.05);
    }
  }
}
assert.equal(targets.size, 3);
assert.ok(results.has('Pickoff') && results.has('Pickoff safe'));
for (const r of waiting([{ id: 0 }, { id: 1 }, { id: 2 }])) {
  function stance(time) {
    const pose = runnerPose(r, time - 1.85);
    leadPose(pose, r, time, time - 1.85);
    return pose.hip.clone().setY(0).distanceTo(bases[r.from]);
  }
  assert.ok(stance(0) < 0.01 && stance(1.4) > 5 && stance(1.95) > stance(1.4));
  assert.ok(stance(3.4) < 0.01);
}
console.log('Pickoff timing, tag decisions and lead returns passed.');
