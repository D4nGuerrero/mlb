import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react';
import { SegmentedControl } from '../../../components/ui';
import { playerHeadshotUrl } from '../../../utils/mlbHelpers';
import { useLongPress } from '../../../hooks/useLongPress';
import {
  formatUpdatedScore,
  getSummaryPlayIconKind,
} from '../../../utils/gamePlaySummary';
import {
  copyHighlightLink,
  getHighlightShareUrl,
  getHighlightVideoUrl,
  shareHighlightVideo,
} from '../../../utils/gameContent';

function getFullscreenElement() {
  if (typeof document === 'undefined') return null;
  return (
    document.fullscreenElement ||
    document.webkitFullscreenElement ||
    document.msFullscreenElement ||
    null
  );
}

async function requestElementFullscreen(el) {
  if (!el) return false;
  const req =
    el.requestFullscreen?.bind(el) ||
    el.webkitRequestFullscreen?.bind(el) ||
    el.msRequestFullscreen?.bind(el);
  if (!req) return false;
  try {
    await req();
    return true;
  } catch {
    return false;
  }
}

async function exitDocumentFullscreen() {
  if (typeof document === 'undefined' || !getFullscreenElement()) return;
  const exit =
    document.exitFullscreen?.bind(document) ||
    document.webkitExitFullscreen?.bind(document) ||
    document.msExitFullscreen?.bind(document);
  try {
    await exit?.();
  } catch {
    // ignore
  }
}

function currentScrollY() {
  if (typeof window === 'undefined') return 0;
  return window.scrollY || document.documentElement?.scrollTop || document.body?.scrollTop || 0;
}

function restoreScrollY(y) {
  if (typeof window === 'undefined') return;
  const top = Math.max(0, Number(y) || 0);
  const restore = () => window.scrollTo({ top, left: 0, behavior: 'auto' });
  restore();
  window.requestAnimationFrame(() => {
    restore();
    window.requestAnimationFrame(restore);
  });
  window.setTimeout(restore, 80);
}

/** Phones and tablets: a tap shows or hides controls. A mouse click plays and pauses. */
function isCoarsePointer() {
  if (typeof window === 'undefined') return false;
  try {
    return window.matchMedia('(hover: none) and (pointer: coarse)').matches;
  } catch {
    return false;
  }
}

/** Prefer landscape lock only on phone-sized / coarse-pointer viewports. */
function shouldLockLandscapeOnFullscreen() {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.matchMedia('(max-width: 900px)').matches ||
      window.matchMedia('(pointer: coarse) and (max-width: 1200px)').matches
    );
  } catch {
    return false;
  }
}

async function lockLandscapeOrientation() {
  if (typeof screen === 'undefined') return false;

  try {
    const orientation = screen.orientation;
    if (orientation?.lock) {
      await orientation.lock('landscape');
      return true;
    }
  } catch {
    // Not allowed outside fullscreen / unsupported type / user gesture expired.
  }

  // Legacy prefixes (older Android WebViews).
  try {
    const legacy =
      screen.lockOrientation?.bind(screen) ||
      screen.mozLockOrientation?.bind(screen) ||
      screen.msLockOrientation?.bind(screen);
    if (legacy) return Boolean(legacy('landscape'));
  } catch {
    // ignore
  }

  return false;
}

function unlockOrientation() {
  if (typeof screen === 'undefined') return;

  try {
    screen.orientation?.unlock?.();
  } catch {
    // ignore
  }

  try {
    screen.unlockOrientation?.();
    screen.mozUnlockOrientation?.();
    screen.msUnlockOrientation?.();
  } catch {
    // ignore
  }
}

function SummaryPlayerHeadshot({ batterId, sizeClass, onPlayerClick, onPlayerAbsClick }) {
  const longPress = useLongPress({
    enabled: Boolean(batterId && onPlayerAbsClick),
    onClick: onPlayerClick,
    onLongPress: () => onPlayerAbsClick?.(batterId),
  });

  return (
    <button
      type="button"
      title="Tap for player page. Hold for today's at-bats."
      className="flex-shrink-0 mt-0.5"
      {...longPress}
    >
      <img src={playerHeadshotUrl(batterId, 2)} className={`${sizeClass} object-cover`} alt="" />
    </button>
  );
}

function SummaryPlayAvatar({ item, onPlayerClick, onPlayerAbsClick }) {
  const iconKind = getSummaryPlayIconKind(item);
  const sizeClass = 'w-16 h-16';
  const iconSize = 'text-xl';
  const iconShellClass = `${sizeClass} rounded-full bg-slate-800/80 border-2 border-slate-600 flex items-center justify-center flex-shrink-0`;
  const advisoryIcons = {
    field_delay: 'fa-person-digging',
    weather_delay: 'fa-cloud-showers-heavy',
    postponed: 'fa-ban',
    medical: 'fa-kit-medical',
    warning: 'fa-triangle-exclamation',
    delay: 'fa-clock',
    advisory: 'fa-circle-info',
  };
  const advisoryColors = {
    field_delay: 'text-lime-300',
    weather_delay: 'text-amber-400',
    postponed: 'text-red-400',
    medical: 'text-rose-300',
    warning: 'text-yellow-300',
    delay: 'text-orange-300',
    advisory: 'text-sky-300',
  };

  if (iconKind === 'baseball') {
    return (
      <div
        className={iconShellClass}
        aria-hidden
      >
        <i className={`fa-solid fa-baseball ${iconSize} text-orange-400`} />
      </div>
    );
  }

  if (advisoryIcons[iconKind]) {
    return (
      <div
        className={iconShellClass}
        aria-hidden
      >
        <i className={`fa-solid ${advisoryIcons[iconKind]} ${iconSize} ${advisoryColors[iconKind]}`} />
      </div>
    );
  }

  if (iconKind === 'pitching_sub') {
    return (
      <div
        className={iconShellClass}
        aria-hidden
      >
        <i className={`fa-solid fa-right-left ${iconSize} text-sky-400`} />
      </div>
    );
  }

  if (iconKind === 'runner_placed') {
    return (
      <div
        className={iconShellClass}
        aria-hidden
      >
        <i className={`fa-solid fa-diamond ${iconSize} text-blue-300`} />
      </div>
    );
  }

  if (iconKind === 'shoe') {
    return (
      <div
        className={iconShellClass}
        aria-hidden
      >
        <i className={`fa-solid fa-shoe-prints ${iconSize} text-blue-400 -rotate-12`} />
      </div>
    );
  }

  if (iconKind === 'pitch') {
    return (
      <div
        className={iconShellClass}
        aria-hidden
      >
        <i className={`fa-solid fa-baseball ${iconSize} text-orange-400`} />
      </div>
    );
  }

  if (iconKind === 'ejection') {
    return (
      <div
        className={iconShellClass}
        aria-hidden
      >
        <i className={`fa-solid fa-user-slash ${iconSize} text-red-400`} />
      </div>
    );
  }

  if (!item.batterId) {
    return (
      <div
        className={`${sizeClass} rounded-full bg-slate-800/80 border-2 border-slate-600 flex-shrink-0`}
        aria-hidden
      />
    );
  }

  return (
    <SummaryPlayerHeadshot
      batterId={item.batterId}
      sizeClass={sizeClass}
      onPlayerClick={onPlayerClick}
      onPlayerAbsClick={onPlayerAbsClick}
    />
  );
}

function SummaryFirstPitchRow({ item }) {
  return (
    <div className="flex items-start gap-2.5 p-2">
      <SummaryPlayAvatar item={item} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="font-semibold text-slate-100 text-base">{item.title}</div>
        <div className="text-slate-400 font-mono text-sm">{item.timeLine}</div>
        <div className="text-slate-500 text-sm">{item.venueLine}</div>
      </div>
    </div>
  );
}

function SummaryStatusChangeRow({ item, badge }) {
  return (
    <div className="flex items-start gap-2.5 p-2">
      <SummaryPlayAvatar item={item} />
      <div className="min-w-0 flex-1">
        <span className={`inline-block text-[14px] px-2 py-0.5 rounded-full border font-semibold mb-1 ${badge.cls}`}>
          {badge.label}
        </span>
        <p className="text-md text-slate-200 leading-snug">{item.description}</p>
        {item.timeLine && (
          <p className="text-slate-500 font-mono mt-0.5 text-xs">{item.timeLine}</p>
        )}
      </div>
    </div>
  );
}

function SummarySubstitutionRow({ item, badge }) {
  return (
    <div className="flex items-start gap-2.5 p-2">
      <SummaryPlayAvatar item={item} />
      <div className="min-w-0 flex-1">
        <span className={`inline-block text-[14px] px-2 py-0.5 rounded-full border font-semibold mb-1 ${badge.cls}`}>
          {badge.label}
        </span>
        <p className="text-md text-slate-200 leading-snug">{item.description}</p>
      </div>
    </div>
  );
}

function formatVideoTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const VIDEO_CONTROLS_AUTO_HIDE_MS = 2500;

function VideoSheetMenu({ buttonClassName, rows }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const close = () => setOpen(false);
  const sheetRoot = typeof document === 'undefined'
    ? null
    : (document.fullscreenElement
      || buttonRef.current?.closest('.gameday-highlight-fs-shell, .gameday-highlight-player')
      || document.body);
  const sheet = open && sheetRoot
    ? createPortal(
      <div className="gameday-highlight-sheet" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="gameday-highlight-sheet-backdrop" aria-label="Close video options" onClick={close} />
        <div className="gameday-highlight-sheet-panel" role="menu">
          <div className="gameday-highlight-sheet-grabber" aria-hidden />
          {rows(close)}
        </div>
      </div>,
      sheetRoot,
    )
    : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={buttonClassName}
        aria-label="Video options"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <i className="fa-solid fa-ellipsis text-base" aria-hidden />
      </button>
      {sheet}
    </>
  );
}

function CastIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 shrink-0">
      <path fill="currentColor" d="M1 18v3h3c0-1.66-1.34-3-3-3zm0-4v2c2.76 0 5 2.24 5 5h2c0-3.87-3.13-7-7-7zm0-4v2c4.97 0 9 4.03 9 9h2c0-6.08-4.93-11-11-11z" />
      <path fill="currentColor" d="M21 3H3c-1.1 0-2 .9-2 2v3h2V5h18v14h-7v2h7c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z" />
    </svg>
  );
}

function promptVideoCast(videoEl) {
  if (!videoEl) return;
  const remote = videoEl.remote;
  if (!remote?.prompt) {
    videoEl.webkitShowPlaybackTargetPicker?.();
    return;
  }
  // Remote playback stays disabled so Chrome doesn't paint its own cast button
  // over the video; the menu's Cast row is the only entry point.
  const hideNativeCast = () => {
    videoEl.disableRemotePlayback = true;
  };
  videoEl.disableRemotePlayback = false;
  remote.prompt().then(() => {
    if (remote.state === 'connected') {
      remote.addEventListener('disconnect', hideNativeCast, { once: true });
      return;
    }
    hideNativeCast();
  }).catch(() => {
    hideNativeCast();
    videoEl.webkitShowPlaybackTargetPicker?.();
  });
}

function VideoShareMenu({ video, className = 'relative', buttonClassName, angles = null, sheet = false, mediaRef = null }) {
  const videoUrl = getHighlightVideoUrl(video);
  const pageUrl = getHighlightShareUrl(video);
  const canNativeShare = typeof navigator !== 'undefined' && Boolean(navigator.share);
  const downloadName = `${(video?.headline || video?.id || 'mlb-highlight')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'mlb-highlight'}.mp4`;

  const handleNativeShare = async (e, close) => {
    e.preventDefault();
    e.stopPropagation();
    close?.();
    await shareHighlightVideo(video);
  };

  const handleCopy = (e, close) => {
    e.preventDefault();
    e.stopPropagation();
    close?.();
    if (videoUrl) copyHighlightLink(video);
  };

  const handleDownload = async (e, close) => {
    e.preventDefault();
    e.stopPropagation();
    close?.();
    if (!videoUrl || typeof document === 'undefined') return;

    try {
      const res = await fetch(videoUrl);
      if (!res.ok) return;

      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = downloadName;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      // Cross-origin video hosts may block blob downloads. Don't open a new tab.
    }
  };

  if (!videoUrl && !pageUrl && !canNativeShare && !angles) return null;

  const btnClass =
    buttonClassName ||
    'gameday-highlight-ctrl-btn';

  const closeAnd = (close, action) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    close?.();
    action?.();
  };

  const menuRows = (close) => (
    <>
      {angles && (
        <>
          {[
            { value: null, label: 'Highlight' },
            ...(angles.compact ? [] : [
              { value: 'HOME', label: 'Home' },
              { value: 'AWAY', label: 'Away' },
            ]),
          ].map((option) => {
            const active = angles.active === option.value;
            const unavailable = option.value && angles.failed?.has(option.value);
            return (
              <button
                key={option.label}
                type="button"
                onClick={closeAnd(close, () => angles.onSelect(option.value))}
                className={`w-full text-left px-4 py-3 text-sm flex items-center gap-2 text-slate-200 ${unavailable && !active ? 'line-through opacity-60' : ''}`}
              >
                <i className={`fa-solid ${active ? 'fa-check' : 'fa-video'} text-xs w-4 text-center`} aria-hidden />
                {option.label}
              </button>
            );
          })}
          <div className="my-1 border-t border-slate-800" />
        </>
      )}
      <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); promptVideoCast(mediaRef?.current); close?.(); }} className="w-full text-left px-4 py-3 text-sm flex items-center gap-2 text-slate-200">
        <CastIcon />
        Cast
      </button>
      {canNativeShare && (
        <button type="button" onClick={closeAnd(close, () => shareHighlightVideo(video))} className="w-full text-left px-4 py-3 text-sm flex items-center gap-2 text-slate-200">
          <i className="fa-solid fa-share-nodes text-xs w-4 text-center" aria-hidden />
          Share...
        </button>
      )}
      {videoUrl && (
        <button type="button" onClick={closeAnd(close, () => copyHighlightLink(video))} className="w-full text-left px-4 py-3 text-sm flex items-center gap-2 text-slate-200">
          <i className="fa-solid fa-link text-xs w-4 text-center" aria-hidden />
          Copy link
        </button>
      )}
      {videoUrl && (
        <button type="button" onClick={(e) => handleDownload(e, close)} className="w-full text-left px-4 py-3 text-sm flex items-center gap-2 text-slate-200">
          <i className="fa-solid fa-download text-xs w-4 text-center" aria-hidden />
          Download video
        </button>
      )}
      {pageUrl && (
        <a href={pageUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="block px-4 py-3 text-sm flex items-center gap-2 text-slate-200">
          <i className="fa-solid fa-arrow-up-right-from-square text-xs w-4 text-center" aria-hidden />
          Open on {video?.provider || 'MLB.com'}
        </a>
      )}
    </>
  );

  if (sheet) {
    return <VideoSheetMenu buttonClassName={btnClass} rows={menuRows} />;
  }

  return (
    <Menu as="div" className={className}>
      <MenuButton
        type="button"
        onClick={(e) => e.stopPropagation()}
        className={btnClass}
        aria-label="Video options"
      >
        <i className="fa-solid fa-ellipsis-vertical text-sm" aria-hidden />
      </MenuButton>

      <MenuItems
        anchor="top end"
        transition
        className="z-[2147483646] mt-1 min-w-[10.5rem] rounded-xl bg-slate-900 border border-slate-700 py-1 shadow-xl focus:outline-none transition duration-100 ease-out data-[closed]:scale-95 data-[closed]:opacity-0"
      >
        {angles && (
          <>
            {[
              { value: null, label: 'Highlight' },
              ...(angles.compact ? [] : [
                { value: 'HOME', label: 'Home' },
                { value: 'AWAY', label: 'Away' },
              ]),
            ].map((option) => {
              const active = angles.active === option.value;
              const unavailable = option.value && angles.failed?.has(option.value);
              return (
                <MenuItem key={option.label}>
                  {({ focus, close }) => (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        close?.();
                        angles.onSelect(option.value);
                      }}
                      className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 ${focus ? 'bg-slate-800 text-white' : 'text-slate-300'} ${unavailable && !active ? 'line-through opacity-60' : ''}`}
                    >
                      <i
                        className={`fa-solid ${active ? 'fa-check' : 'fa-video'} text-xs w-4 text-center`}
                        aria-hidden
                      />
                      {option.label}
                    </button>
                  )}
                </MenuItem>
              );
            })}
            <div className="my-1 border-t border-slate-800" />
          </>
        )}
        <MenuItem>
          {({ focus, close }) => (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                promptVideoCast(mediaRef?.current);
                close?.();
              }}
              className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 ${focus ? 'bg-slate-800 text-white' : 'text-slate-300'}`}
            >
              <CastIcon />
              Cast
            </button>
          )}
        </MenuItem>
        {canNativeShare && (
          <MenuItem>
            {({ focus, close }) => (
              <button
                type="button"
                onClick={(e) => handleNativeShare(e, close)}
                className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 ${focus ? 'bg-slate-800 text-white' : 'text-slate-300'}`}
              >
                <i className="fa-solid fa-share-nodes text-xs w-4 text-center" aria-hidden />
                Share...
              </button>
            )}
          </MenuItem>
        )}
        {videoUrl && (
          <MenuItem>
            {({ focus, close }) => (
              <button
                type="button"
                onClick={(e) => handleCopy(e, close)}
                className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 ${focus ? 'bg-slate-800 text-white' : 'text-slate-300'}`}
              >
                <i className="fa-solid fa-link text-xs w-4 text-center" aria-hidden />
                Copy link
              </button>
            )}
          </MenuItem>
        )}
        {videoUrl && (
          <MenuItem>
            {({ focus, close }) => (
              <button
                type="button"
                onClick={(e) => handleDownload(e, close)}
                className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 ${focus ? 'bg-slate-800 text-white' : 'text-slate-300'}`}
              >
                <i className="fa-solid fa-download text-xs w-4 text-center" aria-hidden />
                Download video
              </button>
            )}
          </MenuItem>
        )}
        {pageUrl && (
          <MenuItem>
            {({ focus }) => (
              <a
                href={pageUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className={`block px-3 py-2 text-sm flex items-center gap-2 ${focus ? 'bg-slate-800 text-white' : 'text-slate-300'}`}
              >
                <i className="fa-solid fa-arrow-up-right-from-square text-xs w-4 text-center" aria-hidden />
                Open on {video?.provider || 'MLB.com'}
              </a>
            )}
          </MenuItem>
        )}
      </MenuItems>
    </Menu>
  );
}

function HighlightVideoControls({
  video,
  videoRef,
  mediaSrc,
  isFullscreen,
  onToggleFullscreen,
  forceVisible = false,
  angles = null,
  onVisibilityChange,
  controlsApiRef,
  broadcast = null,
}) {
  const [paused, setPaused] = useState(true);
  const [loading, setLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [hovering, setHovering] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [hasPlayed, setHasPlayed] = useState(false);
  const hasPlayedRef = useRef(false);
  const hideTimerRef = useRef(null);
  const coarsePointer = isCoarsePointer();

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return undefined;

    const sync = () => {
      setPaused(el.paused);
      setCurrentTime(el.currentTime || 0);
      setDuration(Number.isFinite(el.duration) ? el.duration : 0);
      setMuted(el.muted);
      setVolume(el.volume);
    };

    const onTime = () => setCurrentTime(el.currentTime || 0);
    const onMeta = () => {
      setDuration(Number.isFinite(el.duration) ? el.duration : 0);
      sync();
    };
    const onPlay = () => {
      sync();
      // Show the spinner only when the first frames aren't buffered yet.
      if (el.readyState < 3) setLoading(true);
    };
    const onPlaying = () => {
      sync();
      setLoading(false);
    };
    const onWaiting = () => {
      if (!el.paused) setLoading(true);
    };
    const onPause = () => {
      sync();
      setLoading(false);
    };
    const onEnded = () => {
      sync();
      setLoading(false);
    };
    const onError = () => setLoading(false);

    setLoading(false);
    sync();
    el.addEventListener('play', onPlay);
    el.addEventListener('playing', onPlaying);
    el.addEventListener('waiting', onWaiting);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onEnded);
    el.addEventListener('error', onError);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('durationchange', onMeta);
    el.addEventListener('volumechange', sync);
    return () => {
      el.removeEventListener('play', onPlay);
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('waiting', onWaiting);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('error', onError);
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('durationchange', onMeta);
      el.removeEventListener('volumechange', sync);
    };
  }, [videoRef, mediaSrc, isFullscreen]);

  useEffect(() => () => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
  }, []);

  useEffect(() => {
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (paused) {
      if (!hasPlayedRef.current) return undefined;
      setHovering(true);
      setRevealed(true);
      return undefined;
    }

    hasPlayedRef.current = true;
    setHasPlayed(true);
    setHovering(false);
    setRevealed(false);
    return undefined;
  }, [paused]);

  const toggleControls = useCallback(() => {
    setRevealed((open) => {
      const next = !open;
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      if (next && !paused) {
        hideTimerRef.current = window.setTimeout(
          () => setRevealed(false),
          VIDEO_CONTROLS_AUTO_HIDE_MS
        );
      }
      return next;
    });
  }, [paused]);

  useEffect(() => {
    if (!controlsApiRef) return undefined;
    controlsApiRef.current = { toggle: toggleControls };
    return () => {
      if (controlsApiRef.current?.toggle === toggleControls) {
        controlsApiRef.current = null;
      }
    };
  }, [controlsApiRef, toggleControls]);

  const bumpActivity = useCallback(() => {
    setHovering(true);
    setRevealed(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (paused) return;
    hideTimerRef.current = window.setTimeout(() => {
      setHovering(false);
      if (isCoarsePointer()) setRevealed(false);
    }, VIDEO_CONTROLS_AUTO_HIDE_MS);
  }, [paused]);

  const togglePlay = useCallback((e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
    bumpActivity();
  }, [videoRef, bumpActivity]);

  const toggleMute = useCallback((e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    if (!el.muted && el.volume === 0) el.volume = 0.6;
    bumpActivity();
  }, [videoRef, bumpActivity]);

  const onSeek = useCallback((e) => {
    const el = videoRef.current;
    if (!el) return;
    const next = Number(e.target.value);
    if (!Number.isFinite(next)) return;
    el.currentTime = next;
    setCurrentTime(next);
    bumpActivity();
  }, [videoRef, bumpActivity]);

  const onVolume = useCallback((e) => {
    const el = videoRef.current;
    if (!el) return;
    const next = Number(e.target.value);
    if (!Number.isFinite(next)) return;
    el.volume = next;
    el.muted = next === 0;
    setVolume(next);
    setMuted(next === 0);
    bumpActivity();
  }, [videoRef, bumpActivity]);

  const visible = forceVisible || loading || (coarsePointer ? revealed : (hovering || (paused && hasPlayed)));
  const progress = duration > 0 ? Math.min(currentTime, duration) : 0;

  useEffect(() => {
    onVisibilityChange?.(visible);
  }, [visible, onVisibilityChange]);

  const seek = (
    <input
      type="range"
      className="gameday-highlight-seek"
      min={0}
      max={duration > 0 ? duration : 0}
      step={0.05}
      value={progress}
      onChange={onSeek}
      aria-label="Seek"
    />
  );

  if (coarsePointer) {
    return (
      <div
        className="gameday-highlight-controls gameday-highlight-controls--mobile"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div className={`gameday-highlight-mobile-chrome ${visible ? 'is-visible' : ''}`}>
          <div className="gameday-highlight-mobile-top">
            <div className="is-interactive">
              {broadcast && (
                <BroadcastToggle
                  touch
                  value={broadcast.value}
                  failed={broadcast.failed}
                  onChange={broadcast.onChange}
                />
              )}
            </div>
            <div className="is-interactive">
              <VideoShareMenu
                video={video}
                mediaRef={videoRef}
                angles={angles ? { ...angles, compact: true } : null}
                buttonClassName="gameday-highlight-mobile-menu"
                sheet={isFullscreen}
              />
            </div>
          </div>
          <div className="gameday-highlight-mobile-center">
            <button
              type="button"
              className={`gameday-highlight-mobile-play is-interactive${loading ? ' is-loading' : ''}`}
              onClick={togglePlay}
              aria-label={loading ? 'Loading video' : paused ? 'Play' : 'Pause'}
              aria-busy={loading || undefined}
            >
              {loading ? (
                <span className="gameday-highlight-spinner" aria-hidden />
              ) : (
                <i className={`fa-solid ${paused ? 'fa-play' : 'fa-pause'}`} aria-hidden />
              )}
            </button>
          </div>
          <div className="gameday-highlight-mobile-bottom">
            <div className="gameday-highlight-mobile-meta is-interactive">
              <span className="gameday-highlight-time tabular-nums">
                {formatVideoTime(currentTime)}
                <span className="text-white/55"> / {formatVideoTime(duration)}</span>
              </span>
              <div className="gameday-highlight-mobile-bottom-actions">
                <button
                  type="button"
                  className="gameday-highlight-mobile-glyph is-interactive"
                  onClick={toggleMute}
                  aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
                >
                  <i className={`fa-solid ${muted || volume === 0 ? 'fa-volume-xmark' : 'fa-volume-high'}`} aria-hidden />
                </button>
                <button
                  type="button"
                  className="gameday-highlight-mobile-glyph is-interactive"
                  onClick={onToggleFullscreen}
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                >
                  <i className={`fa-solid ${isFullscreen ? 'fa-compress' : 'fa-expand'}`} aria-hidden />
                </button>
              </div>
            </div>
            <div className="gameday-highlight-mobile-seek is-interactive">
              {seek}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`gameday-highlight-controls ${visible ? 'is-visible' : ''}`}
      onMouseEnter={() => {
        setHovering(true);
        if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      }}
      onMouseLeave={() => {
        if (paused) return;
        hideTimerRef.current = window.setTimeout(
          () => setHovering(false),
          VIDEO_CONTROLS_AUTO_HIDE_MS
        );
      }}
      onMouseMove={bumpActivity}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {seek}
      <div className="gameday-highlight-controls-row">
        <button
          type="button"
          className={`gameday-highlight-ctrl-btn${loading ? ' is-loading' : ''}`}
          onClick={togglePlay}
          aria-label={loading ? 'Loading video' : paused ? 'Play' : 'Pause'}
          aria-busy={loading || undefined}
        >
          {loading ? (
            <span className="gameday-highlight-spinner" aria-hidden />
          ) : (
            <i className={`fa-solid ${paused ? 'fa-play' : 'fa-pause'}`} aria-hidden />
          )}
        </button>
        <span className="gameday-highlight-time tabular-nums">
          {formatVideoTime(currentTime)}
          <span className="text-white/45"> / {formatVideoTime(duration)}</span>
        </span>
        <div className="flex-1" />
        <button type="button" className="gameday-highlight-ctrl-btn" onClick={toggleMute} aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}>
          <i
            className={`fa-solid ${muted || volume === 0 ? 'fa-volume-xmark' : volume < 0.45 ? 'fa-volume-low' : 'fa-volume-high'}`}
            aria-hidden
          />
        </button>
        <input
          type="range"
          className="gameday-highlight-volume"
          min={0}
          max={1}
          step={0.05}
          value={muted ? 0 : volume}
          onChange={onVolume}
          aria-label="Volume"
        />
        <VideoShareMenu video={video} mediaRef={videoRef} angles={angles} />
        <button
          type="button"
          className="gameday-highlight-ctrl-btn"
          onClick={onToggleFullscreen}
          aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        >
          <i className={`fa-solid ${isFullscreen ? 'fa-compress' : 'fa-expand'}`} aria-hidden />
        </button>
      </div>
    </div>
  );
}

function SkipBackIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <polyline points="9.57 15.41 12.17 24.05 20.81 21.44" strokeLinecap="round" />
      <path d="M26.93,41.41V23a.09.09,0,0,0-.16-.07s-2.58,3.69-4.17,4.78" strokeLinecap="round" />
      <rect x="32.19" y="22.52" width="11.41" height="18.89" rx="5.7" />
      <path d="M12.14,23.94a21.91,21.91,0,1,1-.91,13.25" strokeLinecap="round" />
    </svg>
  );
}

function SkipForwardIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <path d="M23.93,41.41V23a.09.09,0,0,0-.16-.07s-2.58,3.69-4.17,4.78" strokeLinecap="round" />
      <rect x="29.19" y="22.52" width="11.41" height="18.89" rx="5.7" />
      <polyline points="54.43 15.41 51.83 24.05 43.19 21.44" strokeLinecap="round" />
      <path d="M51.86,23.94a21.91,21.91,0,1,0,.91,13.25" strokeLinecap="round" />
    </svg>
  );
}

function ClipStill({ src }) {
  return (
    <video
      key={src}
      src={src}
      muted
      playsInline
      disableRemotePlayback
      preload="metadata"
      tabIndex={-1}
      aria-hidden
      className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      onLoadedMetadata={(event) => {
        const el = event.currentTarget;
        if (el.currentTime < 0.4) {
          try {
            el.currentTime = 0.6;
          } catch {
            // Some browsers reject a seek until more of the file arrives.
          }
        }
      }}
    />
  );
}

function broadcastSources(broadcasts, type) {
  const value = broadcasts?.[type];
  if (Array.isArray(value)) return value.filter(Boolean);
  return value ? [value] : [];
}

function BroadcastToggle({ value, failed, onChange, touch = false }) {
  return (
    <div
      className={[
        'flex items-center gap-0.5 rounded-full p-0.5',
        touch ? 'bg-black/55 backdrop-blur' : 'border border-white/20 bg-black/60 backdrop-blur',
      ].join(' ')}
      onClick={(e) => e.stopPropagation()}
    >
      {[
        { value: 'HOME', label: 'Home' },
        { value: 'AWAY', label: 'Away' },
      ].map((option) => {
        const active = value === option.value;
        const unavailable = failed?.has(option.value);
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onChange(option.value);
            }}
            className={[
              touch
                ? 'gameday-highlight-mobile-angle rounded-full font-black uppercase'
                : 'rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.14em]',
              active ? 'bg-white text-slate-950' : 'text-white/80 hover:text-white',
              unavailable && !active ? 'line-through opacity-60' : '',
            ].join(' ')}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function VideoFallbackCard({ video, href, title, message, iconClass, corner = null }) {
  const body = (
    <>
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white shadow-lg shadow-red-950/40 transition-transform group-hover:scale-105">
        <i className={`${iconClass} text-2xl`} aria-hidden />
      </span>
      <span className="text-sm font-black uppercase tracking-[0.22em] text-red-100">
        {title}
      </span>
      <span className="max-w-xs text-xs leading-snug text-slate-300">
        {message}
      </span>
    </>
  );
  const className = 'group flex aspect-video flex-col items-center justify-center gap-3 bg-gradient-to-br from-slate-900 via-slate-950 to-red-950/50 px-5 text-center transition-colors hover:from-slate-800 hover:to-red-900/60';

  return (
    <div className="mt-3 max-w-md" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="relative rounded-xl overflow-hidden border border-slate-700/60 bg-slate-950">
        {corner}
        <div className="absolute top-2 right-2 z-20">
          <VideoShareMenu
            video={video}
            buttonClassName="w-8 h-8 rounded-full bg-black/55 hover:bg-black/70 backdrop-blur border border-white/20 flex items-center justify-center text-white transition-colors"
          />
        </div>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={className}
            aria-label={video?.headline || title}
          >
            {body}
          </a>
        ) : (
          <div className={className} role="status">
            {body}
          </div>
        )}
      </div>
    </div>
  );
}

export function ScoringPlayVideo({ video, isExpanded, onToggle }) {
  const videoRef = useRef(null);
  const overlayRootRef = useRef(null);
  const playOnExpandRef = useRef(false);
  const resumeRef = useRef(null);
  const clickTimerRef = useRef(null);
  const controlsApiRef = useRef(null);
  const lastTapRef = useRef(0);
  const skipCueTimerRef = useRef(null);
  const [skipCue, setSkipCue] = useState(null);
  const fullscreenScrollYRef = useRef(0);
  const wasOverlayFullscreenRef = useRef(false);
  const failedBroadcastsRef = useRef(new Set());
  const sourceIndexRef = useRef(0);
  const [overlayFs, setOverlayFs] = useState(false);
  const [broadcast, setBroadcast] = useState(video?.preferredBroadcast || 'HOME');
  const [sourceIndex, setSourceIndex] = useState(0);
  const [failedBroadcasts, setFailedBroadcasts] = useState(() => new Set());
  const [clipExhausted, setClipExhausted] = useState(false);
  const [menuAngle, setMenuAngle] = useState(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const angleMenu = Boolean(video?.angleMenu && video?.angles);
  const broadcasts = video?.broadcasts?.HOME || video?.broadcasts?.AWAY ? video.broadcasts : null;
  const activeBroadcast = broadcastSources(broadcasts, broadcast).length
    ? broadcast
    : (broadcastSources(broadcasts, 'HOME').length ? 'HOME' : 'AWAY');
  const activeSources = broadcastSources(broadcasts, activeBroadcast);
  const menuSources = menuAngle ? broadcastSources(video?.angles, menuAngle) : [];
  const usingMenuAngle = angleMenu && Boolean(menuAngle) && menuSources.length > 0;
  const src = usingMenuAngle
    ? (menuSources[sourceIndex] || menuSources[0])
    : (activeSources[sourceIndex] || activeSources[0] || (!broadcasts ? (video?.mp4Url || video?.hlsUrl) : null));
  const playbackVideo = (broadcasts || usingMenuAngle) ? { ...video, mp4Url: src } : video;
  const externalUrl = !src ? getHighlightShareUrl(video) : null;

  useEffect(() => {
    const initial = video?.preferredBroadcast || 'HOME';
    failedBroadcastsRef.current = new Set();
    sourceIndexRef.current = 0;
    setBroadcast(initial);
    setSourceIndex(0);
    setFailedBroadcasts(new Set());
    setClipExhausted(false);
    setMenuAngle(null);
  }, [video?.id, video?.preferredBroadcast]);

  const handleControlsVisibility = useCallback((next) => {
    setControlsVisible(next);
  }, []);

  const selectAngle = useCallback((next) => {
    if (next && !broadcastSources(video?.angles, next).length) return;
    if (next === menuAngle) return;
    const nextFailed = new Set(failedBroadcastsRef.current);
    if (next) nextFailed.delete(next);
    failedBroadcastsRef.current = nextFailed;
    setFailedBroadcasts(nextFailed);
    sourceIndexRef.current = 0;
    setSourceIndex(0);
    setMenuAngle(next);
    playOnExpandRef.current = true;
  }, [menuAngle, video?.angles]);

  const selectBroadcast = useCallback((next) => {
    if (!broadcastSources(broadcasts, next).length || next === activeBroadcast) return;
    const nextFailed = new Set(failedBroadcastsRef.current);
    nextFailed.delete(next);
    failedBroadcastsRef.current = nextFailed;
    sourceIndexRef.current = 0;
    setFailedBroadcasts(nextFailed);
    setSourceIndex(0);
    setClipExhausted(false);
    playOnExpandRef.current = true;
    setBroadcast(next);
  }, [activeBroadcast, broadcasts]);

  const handleSourceError = useCallback((event) => {
    if (event?.currentTarget && videoRef.current && event.currentTarget !== videoRef.current) return;
    if (usingMenuAngle) {
      const nextIndex = sourceIndexRef.current + 1;
      if (nextIndex < menuSources.length) {
        sourceIndexRef.current = nextIndex;
        playOnExpandRef.current = true;
        setSourceIndex(nextIndex);
        return;
      }
      const nextFailed = new Set(failedBroadcastsRef.current);
      nextFailed.add(menuAngle);
      failedBroadcastsRef.current = nextFailed;
      setFailedBroadcasts(nextFailed);
      sourceIndexRef.current = 0;
      setSourceIndex(0);
      setMenuAngle(null);
      playOnExpandRef.current = true;
      return;
    }
    if (!broadcasts) return;
    const sources = broadcastSources(broadcasts, activeBroadcast);
    const nextIndex = sourceIndexRef.current + 1;
    if (nextIndex < sources.length) {
      sourceIndexRef.current = nextIndex;
      playOnExpandRef.current = true;
      setSourceIndex(nextIndex);
      return;
    }
    const nextFailed = new Set(failedBroadcastsRef.current);
    nextFailed.add(activeBroadcast);
    failedBroadcastsRef.current = nextFailed;
    setFailedBroadcasts(nextFailed);
    const other = activeBroadcast === 'HOME' ? 'AWAY' : 'HOME';
    if (broadcastSources(broadcasts, other).length && !nextFailed.has(other)) {
      sourceIndexRef.current = 0;
      playOnExpandRef.current = true;
      setSourceIndex(0);
      setBroadcast(other);
      return;
    }
    setClipExhausted(true);
  }, [activeBroadcast, broadcasts, usingMenuAngle, menuAngle, menuSources.length]);

  const capturePlayback = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    resumeRef.current = {
      time: el.currentTime || 0,
      paused: el.paused,
      rate: el.playbackRate || 1,
      muted: el.muted,
      volume: el.volume,
    };
  }, []);

  const restorePlayback = useCallback(() => {
    const el = videoRef.current;
    const resume = resumeRef.current;
    if (!el || !resume) return;
    try {
      if (Math.abs((el.currentTime || 0) - resume.time) > 0.15) {
        el.currentTime = resume.time;
      }
      el.playbackRate = resume.rate || 1;
      if (typeof resume.volume === 'number') el.volume = resume.volume;
      if (typeof resume.muted === 'boolean') el.muted = resume.muted;
    } catch {
      // ignore seek errors
    }
    if (!resume.paused) el.play().catch(() => {});
  }, []);

  useEffect(() => {
    const el = videoRef.current;
    if (isExpanded && playOnExpandRef.current && el) {
      el.play().catch(() => {});
      playOnExpandRef.current = false;
    }
  }, [isExpanded, activeBroadcast, src]);

  // If the scoring-play row collapses, drop fullscreen state (render-time adjust).
  if (!isExpanded && overlayFs) {
    setOverlayFs(false);
  }

  const showOverlayFs = Boolean(isExpanded && overlayFs);

  /**
   * Highlight videos live inside Gameday's nested overflow/scroll layout.
   * Custom controls + a body portal shell avoid native <video> fullscreen bugs
   * (especially from a half-snapped desktop window).
   * On mobile, lock landscape while fullscreen and unlock on exit.
   */
  useLayoutEffect(() => {
    if (!showOverlayFs) return undefined;

    wasOverlayFullscreenRef.current = true;
    restorePlayback();

    const overlayRoot = overlayRootRef.current;
    let cancelled = false;
    let didLockOrientation = false;

    const applyMobileLandscape = async () => {
      if (cancelled || !shouldLockLandscapeOnFullscreen()) return;
      const locked = await lockLandscapeOrientation();
      if (cancelled) return;
      didLockOrientation = locked;
      // iOS / some mobile browsers refuse orientation.lock without native FS.
      // Force a CSS landscape layout so the video is still watchable sideways.
      if (!locked && overlayRoot) {
        overlayRoot.classList.add('is-forced-landscape');
      }
    };

    if (overlayRoot) {
      requestElementFullscreen(overlayRoot).then(async (ok) => {
        if (cancelled) return;
        // Orientation lock generally requires an active fullscreen element.
        await applyMobileLandscape();
        if (!ok) {
          // CSS fixed overlay still covers the viewport without the Fullscreen API.
        }
      });
    } else {
      applyMobileLandscape();
    }

    const onFsChange = () => {
      if (cancelled) return;
      // User left native fullscreen (Esc / browser UI) — tear down portal.
      if (!getFullscreenElement()) {
        capturePlayback();
        setOverlayFs(false);
      }
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        capturePlayback();
        setOverlayFs(false);
      }
    };

    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    document.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      cancelled = true;
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      overlayRoot?.classList.remove('is-forced-landscape');
      if (didLockOrientation || shouldLockLandscapeOnFullscreen()) {
        unlockOrientation();
      }
      if (getFullscreenElement()) exitDocumentFullscreen();
    };
  }, [showOverlayFs, restorePlayback, capturePlayback]);

  // After leaving overlay, restore time/play on the inline player.
  useLayoutEffect(() => {
    if (showOverlayFs || !isExpanded) return;
    restorePlayback();
    if (wasOverlayFullscreenRef.current) {
      wasOverlayFullscreenRef.current = false;
      restoreScrollY(fullscreenScrollYRef.current);
    }
  }, [showOverlayFs, isExpanded, restorePlayback]);

  const enterOverlayFullscreen = useCallback((e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    fullscreenScrollYRef.current = currentScrollY();
    capturePlayback();
    setOverlayFs(true);
  }, [capturePlayback]);

  const exitOverlayFullscreen = useCallback((e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    capturePlayback();
    setOverlayFs(false);
    restoreScrollY(fullscreenScrollYRef.current);
  }, [capturePlayback]);

  const toggleOverlayFullscreen = useCallback((e) => {
    if (showOverlayFs) exitOverlayFullscreen(e);
    else enterOverlayFullscreen(e);
  }, [showOverlayFs, enterOverlayFullscreen, exitOverlayFullscreen]);

  const handleExpand = () => {
    playOnExpandRef.current = true;
    onToggle();
  };

  const togglePlayFromVideo = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  }, []);

  const showSkipCue = useCallback((direction) => {
    setSkipCue(direction);
    if (skipCueTimerRef.current) window.clearTimeout(skipCueTimerRef.current);
    skipCueTimerRef.current = window.setTimeout(() => setSkipCue(null), 650);
  }, []);

  const skipPlayback = useCallback((delta) => {
    const el = videoRef.current;
    if (!el) return;
    const limit = Number.isFinite(el.duration) ? el.duration : Number.POSITIVE_INFINITY;
    el.currentTime = Math.min(Math.max(0, (el.currentTime || 0) + delta), limit);
  }, []);

  const handleVideoClick = useCallback((e) => {
    e?.stopPropagation?.();
    if (isCoarsePointer()) {
      const now = Date.now();
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX ?? 0;
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        const back = x < rect.left + rect.width / 2;
        skipPlayback(back ? -10 : 10);
        showSkipCue(back ? 'back' : 'forward');
        return;
      }
      lastTapRef.current = now;
      controlsApiRef.current?.toggle?.();
      return;
    }
    // Delay single-click play/pause so double-click can take fullscreen instead.
    if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      togglePlayFromVideo();
    }, 200);
  }, [togglePlayFromVideo, skipPlayback, showSkipCue]);

  const handleVideoDoubleClick = useCallback((e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (isCoarsePointer()) return;
    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    toggleOverlayFullscreen(e);
  }, [toggleOverlayFullscreen]);

  useEffect(() => () => {
    if (clickTimerRef.current) window.clearTimeout(clickTimerRef.current);
    if (skipCueTimerRef.current) window.clearTimeout(skipCueTimerRef.current);
  }, []);

  if (!video?.thumbnail && !src && !externalUrl && !video?.youtubeFallbackUrl) return null;

  const angleControl = angleMenu ? {
    active: menuAngle,
    failed: failedBroadcasts,
    onSelect: selectAngle,
  } : null;

  const hasHomeBroadcast = broadcastSources(broadcasts, 'HOME').length > 0;
  const hasAwayBroadcast = broadcastSources(broadcasts, 'AWAY').length > 0;
  const canSwitchBroadcast = Boolean(broadcasts) && hasHomeBroadcast && hasAwayBroadcast;
  const renderBroadcastToggle = (fade) => (
    canSwitchBroadcast && !angleMenu ? (
      <div className={`${fade ? 'gameday-highlight-broadcast ' : ''}absolute top-2 left-2 z-20`}>
        <BroadcastToggle
          value={activeBroadcast}
          failed={failedBroadcasts}
          onChange={selectBroadcast}
        />
      </div>
    ) : null
  );

  if (clipExhausted && broadcasts) {
    return (
      <VideoFallbackCard
        video={playbackVideo}
        href={video.youtubeFallbackUrl || null}
        title={video.youtubeFallbackUrl ? 'YouTube fallback' : 'Clip unavailable'}
        message={
          video.youtubeFallbackUrl
            ? 'Home and away broadcasts were unavailable. Search YouTube for this scoring play.'
            : 'Home and away broadcasts were not available for this play.'
        }
        iconClass={video.youtubeFallbackUrl ? 'fa-brands fa-youtube' : 'fa-solid fa-film'}
        corner={renderBroadcastToggle(false)}
      />
    );
  }

  if (externalUrl) {
    return (
      <VideoFallbackCard
        video={video}
        href={externalUrl}
        title="YouTube fallback"
        message="MLB archive video was not available. Search YouTube for this scoring play."
        iconClass="fa-brands fa-youtube"
      />
    );
  }

  const playerShell = (
    <div
      ref={showOverlayFs ? overlayRootRef : undefined}
      className={[
        showOverlayFs
          ? 'gameday-highlight-fs-shell'
          : 'gameday-highlight-player relative w-full overflow-hidden rounded-xl bg-black',
        controlsVisible ? 'is-controls-visible' : '',
      ].join(' ')}
    >
      {!isCoarsePointer() && renderBroadcastToggle(true)}
      <video
        key={`${video.id ?? src}-${activeBroadcast}-${sourceIndex}-${menuAngle ?? 'highlight'}`}
        ref={videoRef}
        playsInline
        disableRemotePlayback
        poster={video.thumbnail}
        className={
          showOverlayFs
            ? 'gameday-highlight-video gameday-highlight-video--overlay'
            : 'gameday-highlight-video w-full aspect-video bg-black'
        }
        src={src}
        onError={handleSourceError}
        onClick={handleVideoClick}
        onDoubleClick={handleVideoDoubleClick}
      >
        <track kind="captions" />
      </video>
      {skipCue && (
        <span className={`gameday-highlight-skip-cue is-${skipCue}`} aria-hidden>
          {skipCue === 'back' ? <SkipBackIcon /> : <SkipForwardIcon />}
        </span>
      )}
      <HighlightVideoControls
        video={playbackVideo}
        videoRef={videoRef}
        mediaSrc={src}
        isFullscreen={showOverlayFs}
        onToggleFullscreen={toggleOverlayFullscreen}
        forceVisible={false}
        angles={angleControl}
        onVisibilityChange={handleControlsVisibility}
        controlsApiRef={controlsApiRef}
        broadcast={
          !angleMenu && canSwitchBroadcast
            ? { value: activeBroadcast, failed: failedBroadcasts, onChange: selectBroadcast }
            : angleMenu
              ? { value: menuAngle, failed: failedBroadcasts, onChange: selectAngle }
              : null
        }
      />
    </div>
  );

  const overlayPortal =
    showOverlayFs &&
    typeof document !== 'undefined' &&
    createPortal(
      <div
        className="gameday-highlight-fs-portal"
        role="dialog"
        aria-modal="true"
        aria-label={video.headline || 'Highlight video fullscreen'}
      >
        {playerShell}
      </div>,
      document.body
    );

  return (
    <div className="mt-3 max-w-md" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {isExpanded && src ? (
        <div className="relative rounded-xl border border-slate-700/60 bg-black">
          <div className="gameday-highlight-home-slot relative">
            {showOverlayFs ? (
              <div className="aspect-video w-full rounded-xl bg-black" aria-hidden />
            ) : (
              playerShell
            )}
          </div>
          {/* {video.headline && !showOverlayFs && (
            <div className="px-3 py-2 text-xs text-slate-400 border-t border-slate-800 rounded-b-xl">
              {video.headline}
            </div>
          )} */}
        </div>
      ) : (
        <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-slate-700/60">
          <button
            type="button"
            onClick={handleExpand}
            className="relative w-full h-full group"
            aria-label={video.headline ? `Play video: ${video.headline}` : 'Play highlight video'}
          >
            {video.thumbnail ? (
              <img src={video.thumbnail} alt="" className="w-full h-full object-cover" />
            ) : src ? (
              <ClipStill src={src} />
            ) : null}
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="gameday-highlight-mobile-play">
                <i className="fa-solid fa-play" aria-hidden />
              </span>
            </div>
          </button>
        </div>
      )}
      {overlayPortal}
    </div>
  );
}

function SummaryPlayItemRow({
  awayAbbr,
  expandedVideoKey,
  getPlayBadge,
  highlightByItemKey,
  homeAbbr,
  item,
  onOpenPlay,
  onPlayerClick,
  onPlayerAbsClick,
  onToggleVideo,
  pinnedVideo,
  statusChangeBadge,
}) {
  if (item.kind === 'status_change') {
    return <SummaryStatusChangeRow item={item} badge={statusChangeBadge} />;
  }

  if (
    item.kind === 'pitching_change' ||
    item.kind === 'offensive_substitution' ||
    item.kind === 'defensive_substitution'
  ) {
    return <SummarySubstitutionRow item={item} badge={getPlayBadge(item.eventType, item)} />;
  }

  const badge = getPlayBadge(item.eventType, item);
  const scoreLine = item.isScoring
    ? formatUpdatedScore(awayAbbr, homeAbbr, item.awayScore, item.homeScore)
    : null;
  const video =
    expandedVideoKey === item.key && pinnedVideo
      ? pinnedVideo
      : highlightByItemKey[item.key];

  return (
    <div
      onClick={() => item.play && onOpenPlay(item.play)}
      className={`flex items-start gap-2.5 p-2 transition-all ${item.play ? 'cursor-pointer hover:bg-slate-800/50' : ''}`}
    >
      <SummaryPlayAvatar item={item} onPlayerClick={onPlayerClick} onPlayerAbsClick={onPlayerAbsClick} />
      <div className="min-w-0 flex-1">
        <span className={`inline-block text-[14px] px-2 py-0.5 rounded-full border font-semibold mb-1 ${badge.cls}`}>
          {badge.label}
        </span>
        <p className="text-md text-slate-200 leading-snug">
          {item.description}
          {item.outsLabel && (
            <>
              {' '}
              <span className="whitespace-nowrap font-bold text-slate-100">{item.outsLabel}</span>
            </>
          )}
        </p>
        {scoreLine && (
          <p className="text-xl text-white-500 mt-1 font-bold">{scoreLine}</p>
        )}
        {video && (
          <ScoringPlayVideo
            video={video}
            isExpanded={expandedVideoKey === item.key}
            onToggle={() => onToggleVideo(item.key, video)}
          />
        )}
      </div>
    </div>
  );
}

export default function SummarySection({
  awayAbbr,
  expandedVideoKey,
  getPlayBadge,
  highlightByItemKey,
  homeAbbr,
  onOpenPlay,
  onPlayerClick,
  onPlayerAbsClick,
  onToggleVideo,
  pinnedVideo,
  statusChangeBadge,
  summaryFilter,
  summaryItemGroups,
  summaryLeadIn,
  onSummaryFilterChange,
  showFilterControls = true,
}) {
  return (
    <div className="bg-slate-900 border-slate-700/60 p-3 sm:p-5 lg:rounded-xl">
      {showFilterControls && (
        <SegmentedControl
          value={summaryFilter}
          onChange={onSummaryFilterChange}
          variant="pill"
          size="sm"
          className="mb-4"
          options={[
            { value: 'all', label: 'All Plays' },
            { value: 'scoring', label: 'Scoring Only' },
          ]}
        />
      )}

      <div className="space-y-5">
        {summaryFilter === 'all' && (
          <div className="pb-2 border-b border-slate-800/60">
            <SummaryFirstPitchRow item={summaryLeadIn} />
          </div>
        )}
        {summaryItemGroups.map(({ key, items: groupItems }) => (
          <div key={key}>
            <div className="text-2xl font-bold text-slate-300 mb-2">{key}</div>
            <div className="space-y-1.5">
              {groupItems.map((item) => (
                <div key={item.key}>
                  <SummaryPlayItemRow
                    item={item}
                    awayAbbr={awayAbbr}
                    homeAbbr={homeAbbr}
                    getPlayBadge={getPlayBadge}
                    highlightByItemKey={highlightByItemKey}
                    expandedVideoKey={expandedVideoKey}
                    pinnedVideo={pinnedVideo}
                    onPlayerClick={(e) => onPlayerClick(e, item.batterId)}
                    onPlayerAbsClick={() => onPlayerAbsClick?.(item.batterId)}
                    onOpenPlay={onOpenPlay}
                    onToggleVideo={onToggleVideo}
                    statusChangeBadge={statusChangeBadge}
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
        {summaryItemGroups.length === 0 && (
          <div className="text-xs text-slate-600 italic text-center pt-4">No plays yet</div>
        )}
      </div>
    </div>
  );
}
