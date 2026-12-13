import wasmUrl from './diamond.wasm?url';
import type { Request } from './types';
import { examplePlay } from './preview';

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
  const bytes = new TextEncoder().encode(JSON.stringify(data));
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

let ready: Promise<Engine> | undefined;
self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    const engine = await (ready ??= load());
    const result =
      data.mode === 'preview'
        ? examplePlay(data.settings, data.result, (settings) =>
            run(engine, { mode: 'game', settings }),
          )
        : run(engine, data);
    self.postMessage({ mode: data.mode, result });
  } catch (error) {
    ready = undefined;
    self.postMessage({ error: String(error) });
  }
};
