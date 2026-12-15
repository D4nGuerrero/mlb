import { arrival } from './motion';
import { soundCues, type SoundCue } from './soundCues';
import type { Play } from './types';
import type { Program } from './presentation';
import { assetUrl } from '../../utils/baseUrl.js';
import mitt from './audio/mitt.mp3';
import barrel from './audio/barrel.wav';
import contact from './audio/contact.wav';
import clutchHR from './audio/clutch-hr.mp3';
import clutchSustain from './audio/clutch-hr-sustain.mp3';
import stands from './audio/postseason-stands.mp3';

const files = { mitt, barrel, contact, clutchHR, clutchSustain, stands };
type Fade = (duration?: number) => void;
type Sound = keyof typeof files;

// One mixer per game page. Game and Hitter share the crowd and its mute state.
export class StadiumSound {
  private context?: AudioContext;
  private buffers = new Map<Sound, AudioBuffer>();
  private pa = new Map<number, AudioBuffer>();
  private ambience?: () => void;
  private effects = new Set<Fade>();
  private sustain?: Fade;
  private roarStarted?: number;
  private tails = new Set<Fade>();
  private active = false;
  private play?: object;
  private cues: SoundCue[] = [];
  private previous = -Infinity;
  private arrivalId?: number;
  private called = false;

  // The leadoff hitter may be on a long route from the outfield. Preload
  // the call on the side change and announce him as he exits the dugout.
  private announceArrival(id: number, outside: boolean) {
    if (this.arrivalId !== id) {
      this.arrivalId = id;
      this.loadCall(id);
    }
    if (!outside || this.called) return;
    this.called = true;
    if (this.active && !document.hidden && this.context?.state === 'running')
      this.start(id, 0.58);
  }

  // Called directly from a user gesture so mobile browsers can unlock playback.
  unlock = () => {
    if (!window.AudioContext || document.hidden) return;
    if (!this.context) {
      const context = new AudioContext();
      this.context = context;
      for (const name of Object.keys(files) as Sound[]) {
        fetch(files[name])
          .then((response) => {
            if (!response.ok) throw new Error(response.statusText);
            return response.arrayBuffer();
          })
          .then((data) => context.decodeAudioData(data))
          .then((buffer) => {
            if (this.context !== context) return;
            this.buffers.set(name, buffer);
            if (name === 'stands') this.startCrowd();
          })
          .catch((err) => console.warn('Stadium audio unavailable', name, err));
      }
    }
    if (this.context.state !== 'running')
      void this.context.resume().catch(() => {});
  };

  private startCrowd() {
    if (!this.ambience && this.active && !document.hidden)
      this.ambience = this.start('stands', 0.065);
  }

  private start(name: Sound | number, volume: number) {
    const context = this.context;
    const buffer =
      typeof name === 'number' ? this.pa.get(name) : this.buffers.get(name);
    if (!context || !buffer) return;
    const node = context.createBufferSource();
    const gain = context.createGain();
    node.buffer = buffer;
    node.loop = name === 'stands' || name === 'clutchSustain';
    const level = gain.gain;
    level.value = volume;
    if (node.loop) {
      level.setValueAtTime(0, context.currentTime);
      level.linearRampToValueAtTime(volume, context.currentTime + 0.4);
    }
    node.connect(gain).connect(context.destination);
    const fadeOut = (duration = 0.045) => {
      const now = context.currentTime;
      const current = level.value;
      level.cancelScheduledValues(now);
      level.setValueAtTime(current, now);
      level.linearRampToValueAtTime(0, now + duration);
      node.stop(now + duration + 0.005);
    };
    if (!node.loop) this.effects.add(fadeOut);
    node.onended = () => {
      this.effects.delete(fadeOut);
      this.tails.delete(fadeOut);
      node.disconnect();
      gain.disconnect();
    };
    node.start();
    return fadeOut;
  }

  private stopEffects() {
    this.roarStarted = undefined;
    this.sustain?.();
    this.sustain = undefined;
    for (const fadeOut of this.effects) fadeOut();
    this.effects.clear();
  }

  setActive(active: boolean) {
    this.active = active;
    this.visibility();
  }

  visibility = () => {
    if (this.active && !document.hidden) this.startCrowd();
    else {
      this.stopEffects();
      for (const fade of this.tails) fade();
      this.tails.clear();
      this.ambience?.();
      this.ambience = undefined;
    }
  };

  private loadCall(id: number) {
    const context = this.context;
    if (!context || this.pa.has(id)) return;
    fetch(assetUrl('pa/' + id + '.mp3'))
      .then((response) => {
        if (!response.ok) throw Error('Missing PA recording');
        return response.arrayBuffer();
      })
      .then((data) => context.decodeAudioData(data))
      .then((buffer) => {
        if (context !== this.context) return;
        if (this.pa.size >= 32) this.pa.delete(this.pa.keys().next().value!);
        this.pa.set(id, buffer);
      })
      .catch(() => {}); // The on-screen introduction works without audio.
  }

  frame(
    play?: object,
    event?: Play,
    time = 0,
    paused = false,
    show?: Program,
    next?: number,
    leadoff?: { id: number; outside: boolean },
  ) {
    if (this.play !== play) {
      this.stopEffects();
      this.play = play;
      this.arrivalId = undefined;
      this.called = false;
      this.cues = event ? soundCues(event) : [];
      if (show?.toss && event?.pitch) {
        const at = arrival(event.pitch);
        for (const leg of show.toss.legs)
          this.cues.push({ name: 'mitt', time: at + leg.caught, gain: 0.28 });
      }
      if (show && next && Number.isFinite(show.announce)) this.loadCall(next);
      if (show?.homer)
        for (const cue of this.cues)
          if (cue.until !== undefined) {
            cue.until = show.home;
            cue.time = show.landing;
          }
      this.previous = -Infinity;
    }
    if (paused || time < this.previous) this.stopEffects();
    else if (
      this.active &&
      !document.hidden &&
      this.context?.state === 'running'
    ) {
      if (
        show &&
        next &&
        this.previous < show.announce &&
        time >= show.announce &&
        time - show.announce < 0.5
      )
        this.start(next, 0.58);
      for (const cue of this.cues) {
        if (cue.until !== undefined) {
          // Follow the runner clock even during half-speed playback and seeks.
          // Slow motion can keep the ball airborne longer than the initial recording.
          const bridge =
            this.roarStarted !== undefined &&
            this.context.currentTime - this.roarStarted >= 3.5;
          if ((time >= cue.time || bridge) && time < cue.until && !this.sustain)
            this.sustain = this.start(cue.name, cue.gain);
          if (time >= cue.until && this.sustain) {
            // Let the tail outlive the clip, but still respect mute and visibility.
            this.tails.add(this.sustain);
            this.sustain(3.2);
            this.sustain = undefined;
          }
        } else if (
          this.previous < cue.time &&
          time >= cue.time &&
          time - cue.time < 0.25
        ) {
          if (cue.name === 'clutchHR')
            this.roarStarted = this.context.currentTime;
          this.start(cue.name, cue.gain);
        }
      }
    }
    this.previous = time;
    if (!paused && leadoff) this.announceArrival(leadoff.id, leadoff.outside);
  }

  dispose() {
    this.setActive(false);
    this.frame();
    this.buffers.clear();
    this.pa.clear();
    void this.context?.close();
    this.context = undefined;
  }
}
