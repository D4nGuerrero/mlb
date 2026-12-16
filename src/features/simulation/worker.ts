import wasmUrl from './diamond.wasm?url';
import type { Game, Request } from './types';
import { findPreview } from './preview';

interface Engine {
  memory: WebAssembly.Memory;
  reserve: (length: number) => number;
  simulate: () => number;
  output: () => number;
}

async function load() {
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error('Could not load the simulation engine.');
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer());
  return instance.exports as unknown as Engine;
}

function run(engine: Engine, data: Exclude<Request, { mode: 'preview' }>) {
  // Hitting, pitch-by-pitch play, previews and fast-forward use the same
  // possession solver. The season and benchmark tabs keep the calibrated model.
  const request =
    data.mode === 'game'
      ? {
          mode: data.mode,
          settings: { ...data.settings, live_defense: true },
          steps: data.steps,
          pa: data.pa,
          inputs: data.inputs,
        }
      : data;
  const bytes = new TextEncoder().encode(JSON.stringify(request));
  const start = engine.reserve(bytes.length);
  new Uint8Array(engine.memory.buffer, start, bytes.length).set(bytes);
  const startTime = performance.now();
  const size = engine.simulate();
  const elapsed = performance.now() - startTime;
  const output = new Uint8Array(engine.memory.buffer, engine.output(), size);
  const result = JSON.parse(new TextDecoder().decode(output));
  if (data.mode === 'season' || data.mode === 'benchmark') result.elapsed = elapsed;
  return result;
}

function throughHalf(engine: Engine, data: Extract<Request, { mode: 'game' }>, half: number): Game {
  const game: Game = run(engine, data);
  const steps = game.events.findIndex((e) => 2 * e.inning + e.side > half);
  return steps >= 0 ? run(engine, { ...data, steps }) : game;
}

let ready: Promise<Engine> | undefined;
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    const engine = await (ready ??= load());
    if (data.mode === 'preview' && data.query.lab) {
      const { temperature, wind, drag } = data.query.lab;
      const settings = { ...data.settings, temperature, wind, tuning: { drag } };
      const game: Game = run(engine, {
        mode: 'game', settings, steps: 1,
        inputs: [{ step: 1, family: 0, lab: data.query.lab }],
      });
      const event = game.events[0];
      if (!event?.pitch?.flight) throw new Error('Could not generate contact preview.');
      self.postMessage({ mode: 'preview', result: { ...event, scenario: data.query.situation } });
      return;
    }
    const result =
      data.mode === 'preview'
        ? findPreview(
            data.settings,
            data.query,
            (settings) => run(engine, { mode: 'game', settings }),
            data.previous,
          )
        : data.mode === 'game' && data.throughHalf !== undefined
          ? throughHalf(engine, data, data.throughHalf)
          : run(engine, data);
    self.postMessage({ mode: data.mode, result });
  } catch (error) {
    ready = undefined;
    self.postMessage({ error: String(error) });
  }
};
