import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decideSwing } from '../../src/features/simulation/autoBat.ts';
const {
  instance: { exports: wasm },
} = await WebAssembly.instantiate(
  readFileSync(new URL('../../src/features/simulation/diamond.wasm', import.meta.url)),
);
function run(req) {
  const data = new TextEncoder().encode(JSON.stringify(req));
  const ptr = wasm.reserve(data.length);
  new Uint8Array(wasm.memory.buffer, ptr, data.length).set(data);
  const length = wasm.simulate();
  return JSON.parse(
    new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, wasm.output(), length)),
  );
}
const teams = run({ mode: 'rosters' });

const angles = Array(10).fill(0),
  carries = [];
const evs = [],
  fouls = new Set(),
  results = {};
let swings = 0,
  totals = 0;
const start = Number(process.argv[2] ?? 0),
  count = Number(process.argv[3] ?? 3);
for (let i = start; i < start + count; i++) {
  const settings = { seed: i + 117, teams: [(i * 7) % 30, (i * 7 + 2) % 30], live_defense: true };
  const clubs = settings.teams.map((t) => teams[t]);
  const inputs = [];
  const step = (steps, list = inputs) => run({ mode: 'game', settings, steps, inputs: list });
  let g = step(0);
  while (!g.done && g.steps < 600) {
    const n = g.steps + 1;
    const pending = step(n, [...inputs, { probe: true, step: n }]);
    assert(!pending.error, pending.error);
    const e = pending.events.at(-1);
    if (!e.pitch) {
      g = pending;
      continue;
    }
    assert.equal(e.result, 'In flight');
    assert(!e.pitch.impact && !e.pitch.flight && !e.fielding);
    assert.equal(pending.steps, n);
    assert.deepEqual(
      pending.sides.map((s) => s.score),
      g.sides.map((s) => s.score),
    );
    assert.equal(pending.balls, g.balls);
    assert.equal(pending.strikes, g.strikes);
    const input = decideSwing(clubs, g, e, settings.seed);
    assert.deepEqual(input, decideSwing(clubs, g, e, settings.seed));
    inputs.push(input);
    if (input.swing) swings++;
    totals++;
    g = step(n);
    assert(!g.error, g.error);
    assert.equal(g.steps, n);
    const event = g.events.at(-1);
    const p = event.pitch;
    assert.equal(p.x, e.pitch.x);
    assert.equal(p.z, e.pitch.z);
    assert.equal(p.mph, e.pitch.mph);
    results[event.result] = (results[event.result] ?? 0) + 1;
    if (p.impact) {
      assert(p.impact.ev <= 122.9);
      assert(Math.abs(Math.hypot(...p.impact.velocity) / 1.46666666667 - p.impact.ev) < 0.001);
      if (p.flight) {
        evs.push(p.impact.ev);
        angles[Math.max(0, Math.min(9, Math.floor(p.impact.angle / 10) + 3))]++;
        if (p.impact.angle > 15 && p.impact.angle < 38 && p.impact.ev >= 96)
          carries.push(Math.round(p.flight.distance));
      } else fouls.add(Math.round(p.impact.spray));
    }
    if (p.call === 'Foul' || p.flight) assert(p.impact);
  }
  assert(g.done);
  assert.deepEqual(step(g.steps), g);
  console.log(
    g.steps,
    g.sides.map((s) => s.score),
  );
}
evs.sort((a, b) => a - b);
console.log({
  angles,
  carries,
  results,
  swings,
  totals,
  uniqueFoulAngles: fouls.size,
  avg: evs.reduce((a, b) => a + b, 0) / evs.length,
  p90: evs[Math.floor(evs.length * 0.9)],
  max: evs.at(-1),
});
assert(fouls.size > 10 && evs.length > 10);
assert(Object.keys(results).includes('Ball'));
