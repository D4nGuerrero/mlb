import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useId,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Ellipsis, Maximize, Minimize, ChevronUp, type LucideIcon } from 'lucide-react';
import { cn } from './ui';
import './display.css';

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element;
  webkitExitFullscreen?: () => void;
};
type FullscreenRoot = HTMLElement & { webkitRequestFullscreen?: () => void };
const current = () =>
  document.fullscreenElement ?? (document as FullscreenDocument).webkitFullscreenElement;

// Expand the existing simulator in place. Remounting the canvas would lose
// the current pitch, WebGL context and replay camera. Keep the same layout
// if a phone or embedded browser disallows element fullscreen.
export function useSimulatorDisplay(view: string, setup: boolean) {
  const root = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);
  const previous = useRef(0);
  const trigger = useRef<HTMLButtonElement>(null);

  function close() {
    const doc = document as FullscreenDocument;
    if (current() === root.current) {
      const exit = doc.exitFullscreen ?? doc.webkitExitFullscreen;
      if (exit) {
        try {
          void Promise.resolve(exit.call(doc)).catch(() => setExpanded(false));
          return;
        } catch {
          /* Also allow leaving a denied fullscreen session. */
        }
      }
    }
    setExpanded(false);
  }
  function toggle() {
    const node = root.current as FullscreenRoot | null;
    if (!node) return;
    if (expanded) {
      close();
      return;
    }
    previous.current = window.scrollY;
    setExpanded(true);
    const request = node.requestFullscreen ?? node.webkitRequestFullscreen;
    if (request) {
      try {
        void Promise.resolve(request.call(node)).catch(() => {});
      } catch {
        /* The viewport layout remains active. */
      }
    }
  }
  useEffect(() => {
    const changed = () => setExpanded(current() === root.current);
    document.addEventListener('fullscreenchange', changed);
    document.addEventListener('webkitfullscreenchange', changed);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      document.removeEventListener('webkitfullscreenchange', changed);
    };
  }, []);
  useLayoutEffect(() => {
    if (!expanded) return;
    const doc = document.documentElement;
    const overflow = doc.style.overflow;
    doc.style.overflow = 'hidden';
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape' && !current() && !e.defaultPrevented) setExpanded(false);
    }
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      doc.style.overflow = overflow;
      window.scrollTo({ top: previous.current, behavior: 'instant' });
      trigger.current?.focus({ preventScroll: true });
    };
  }, [expanded]);
  useLayoutEffect(() => {
    if (expanded && root.current) root.current.scrollTop = 0;
    if (setup) root.current?.querySelector('.sim-setup')?.scrollIntoView({ block: 'start' });
    const item = root.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (item && item.parentElement) {
      const rail = item.parentElement;
      const a = item.getBoundingClientRect(),
        b = rail.getBoundingClientRect();
      if (a.right > b.right || a.left < b.left)
        rail.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
    }
  }, [expanded, view, setup]);
  const title = expanded ? 'Exit fullscreen' : 'Fullscreen';
  const button = (
    <button
      type="button"
      ref={trigger}
      onClick={toggle}
      aria-label={title}
      title={title}
      aria-pressed={expanded}
      className="grid size-10 shrink-0 place-items-center rounded-lg text-slate-600 hover:bg-slate-200 focus-visible:ring-2 focus-visible:ring-emerald-400 dark:text-slate-200 dark:hover:bg-slate-800"
    >
      {expanded ? <Minimize size={19} /> : <Maximize size={19} />}
    </button>
  );
  return { root, expanded, button };
}

// Each scene supplies its own controls to the shared landscape rail. Keep
// the handlers with the timeline, even when a paused replay changes size.
export const RailTarget = createContext<HTMLDivElement | null>(null);
export function RailControls({ children }: { children: ReactNode }) {
  const target = useContext(RailTarget);
  return target && createPortal(children, target);
}

export function RailButton({
  label,
  icon: Icon,
  onClick,
  disabled,
  pressed,
  primary,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'grid size-10 shrink-0 touch-manipulation place-items-center rounded-lg focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 disabled:opacity-35',
        primary
          ? 'bg-emerald-400 text-slate-950 active:bg-emerald-300'
          : 'hover:bg-slate-200 active:bg-slate-300 aria-pressed:bg-emerald-700 aria-pressed:text-white dark:hover:bg-slate-800 dark:active:bg-slate-700',
      )}
    >
      <Icon size={18} fill={primary ? 'currentColor' : 'none'} />
    </button>
  );
}

// A disclosure in the controls row keeps the playing surface clear on phones.
export function MobileTools({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (open) panel.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [open]);
  return (
    <>
      <button
        type="button"
        className={cn(
          'sim-tools-button grid size-10 shrink-0 place-items-center rounded-lg text-white',
          open ? 'bg-emerald-800' : 'bg-white/10',
        )}
        title={label}
        aria-label={label}
        aria-controls={id}
        aria-expanded={open}
        onClick={() => {
          if (open)
            panel.current
              ?.closest('.sim-player')
              ?.querySelector('.sim-viewport')
              ?.scrollIntoView({ block: 'nearest' });
          setOpen(!open);
        }}
      >
        {open ? <ChevronUp size={18} /> : <Ellipsis size={20} />}
      </button>
      <div
        ref={panel}
        id={id}
        hidden={!open}
        className="sim-tools-panel order-last basis-full border-t border-white/10 py-2 text-xs text-white"
      >
        {open && children}
      </div>
    </>
  );
}
