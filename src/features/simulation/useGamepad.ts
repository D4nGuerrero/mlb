import { useEffect, useRef, useState } from 'react';

// Browsers can withhold devices until the first button press. Read fresh
// snapshots on RAF and require a new button edge after a device change.
export function useGamepad(onAction: () => void) {
  const [name, setName] = useState('');
  const [enabled, enable] = useState(true);
  const device = useRef<Gamepad | null>(null);
  const action = useRef(onAction);
  action.current = onAction;
  useEffect(() => {
    let id = 0,
      down = false,
      previous: Gamepad | null = null;
    function poll() {
      let pad: Gamepad | null = null;
      try {
        const pads = Array.from(navigator.getGamepads?.() ?? []);
        const compatible = pads.filter((p): p is Gamepad => !!p?.connected && p.axes.length >= 4);
        pad =
          compatible.find((p) => p.buttons[0]?.pressed) ??
          compatible.find((p) => p.index === previous?.index) ??
          compatible[0] ??
          null;
      } catch {
        /* Embedded pages can disable gamepad access. */
      }
      device.current = pad;
      const pressed = !!pad?.buttons[0]?.pressed;
      const changed = pad?.index !== previous?.index || pad?.id !== previous?.id;
      if (changed) setName(pad ? pad.id || 'Gamepad' : '');
      if (!changed && pressed && !down && document.hasFocus()) action.current();
      down = pressed;
      previous = pad;
      id = requestAnimationFrame(poll);
    }
    poll();
    return () => cancelAnimationFrame(id);
  }, []);
  return { device, name, enabled, enable, active: enabled && !!name };
}
