import { useState } from 'react';
import { SlidersHorizontal, X } from 'lucide-react';
import type { Agent, Traits } from './world';

const sliders = [
  ['energy', 'Energy'],
  ['urgency', 'Urgency'],
  ['confidence', 'Confidence'],
  ['composure', 'Composure'],
  ['celebration', 'Celebration'],
  ['reaction', 'Reaction delay'],
  ['stride', 'Stride length'],
] as const;

export default function PlayerBehavior({ agent }: { agent: Agent }) {
  const [open, setOpen] = useState(false);
  const [traits, setTraits] = useState(() => ({ ...agent.traits }));
  function update(change: Partial<Traits>) {
    Object.assign(agent.traits, change);
    setTraits({ ...agent.traits });
  }
  return (
    <>
      <button
        type="button"
        aria-label="Player behavior"
        title="Player behavior"
        aria-expanded={open}
        className="grid size-8 place-items-center rounded-md bg-slate-950/90 text-emerald-300 hover:bg-slate-700 aria-expanded:bg-teal-800"
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal size={16} />
      </button>
      {open && (
        <section
          aria-label="Behavior settings"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
          className="absolute left-2 top-full z-20 max-h-[min(40dvh,19rem)] w-72 max-w-[92%] space-y-2.5 overflow-auto overscroll-contain rounded-lg border border-slate-600 bg-slate-950/95 p-3 text-xs text-white shadow-xl sm:left-3"
        >
          <div className="flex items-center justify-between">
            <strong className="text-sm">{agent.person.name}</strong>
            <button
              type="button"
              aria-label="Close behavior settings"
              onClick={() => setOpen(false)}
              className="p-1"
            >
              <X size={16} />
            </button>
          </div>
          <p className="text-slate-300">
            Fictional traits for this game. Changes affect movement and gestures only.
          </p>
          <label className="flex items-center justify-between">
            Idle routine
            <select
              className="rounded bg-slate-700 px-2 py-1.5 capitalize"
              value={traits.routine}
              onChange={(e) => update({ routine: e.target.value as Traits['routine'] })}
            >
              {['stretch', 'adjust cap', 'watch', 'talk'].map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          {sliders.map(([k, title]) => (
            <label key={k} className="grid grid-cols-[6.4rem_1fr_1.6rem] items-center gap-2">
              {title}
              <input
                aria-label={title}
                type="range"
                min={0}
                max={100}
                value={Math.round(traits[k] * 100)}
                className="w-full accent-emerald-400"
                onChange={(e) => update({ [k]: Number(e.target.value) / 100 })}
              />
              <span className="text-right tabular-nums text-emerald-300">
                {Math.round(traits[k] * 100)}
              </span>
            </label>
          ))}
          <button
            type="button"
            className="font-semibold text-emerald-300"
            onClick={() => update(agent.defaults)}
          >
            Reset traits
          </button>
        </section>
      )}
    </>
  );
}
