import { Vector3 as V } from 'three';
import type { Agent, StadiumWorld } from './world.ts';
import type { Game } from './types';
import { PracticeBall, local, toward, type Exchange, type Purpose } from './practiceBall.ts';
import { defenseSpots, deckSpot, direction, perimeter } from './stadiumMap.ts';
import { umpireDepth } from './homePlate.ts';
import { clamp } from './motion.ts';

type Group = {
  members: Agent[];
  ball: PracticeBall;
  reserve?: Agent;
  center: number;
  turn: number;
  next: number;
  stop: number;
  done: boolean;
  widening: number;
};
const settled = (a: Agent, point: V) => !a.job && a.position.distanceTo(point) < 0.15;
const second = new V(0, 0, -127.28);
const plate = defenseSpots[7];

function turn(a: Agent, point: V) {
  if (a.job) return;
  const d = toward(a.position, point);
  const angle = Math.atan2(d.x, d.z),
    old = Math.atan2(a.facing.x, a.facing.z);
  a.face(old + clamp(Math.atan2(Math.sin(angle - old), Math.cos(angle - old)), -0.136, 0.136));
}

// Concurrent drills share players, not a timeline. No task issues a Rust command.
// All times here are seconds since the dead ball on the world's fixed clock.
export class InningBreak {
  readonly world: StadiumWorld;
  readonly card: Agent[];
  readonly leadoff: Agent;
  readonly next: Agent;
  readonly left: boolean;
  readonly southpaw: boolean;
  readonly balls: PracticeBall[] = [];
  readonly groups: Group[] = [];
  readonly battery: PracticeBall;
  readonly infield: PracticeBall;
  readonly spare?: PracticeBall;
  readonly old?: PracticeBall;
  readonly backup?: Agent;
  readonly cover: Agent;
  readonly helper: Agent;
  readonly receiver: Agent;
  readonly layout: number;
  readonly rounds: number[] = [];
  readonly pitchTypes: string[] = [];
  readonly working = new Map<Agent, V>();
  readonly atStation = new Map<Agent, number>();
  readonly pitcher: Agent;
  readonly plateUmp: Agent;
  readonly id: string;
  private seed: number;
  private nextPitch = 0;
  private nextGround = 0;
  private rotation: number[] = [];
  private releasedReserve = false;
  private staging = false;
  private cleanup = false;
  private endField = false;
  private baseCovered = false;
  private approach = false;
  private brushed = false;
  private catcherSteps = 0;
  private backupCF = false;
  private timerStart?: number;
  private timerWait?: Agent;
  private usingReserve = false;
  private lastArm = -10;
  now = 0;
  remaining = 120;
  signal?: number;
  finalRelease?: number;
  tag?: number;
  returned = false;
  finished = false;
  pitchingTo?: Agent;
  get benchReady() {
    return this.approach;
  }
  get status() {
    if (this.timerStart === undefined) return 'Waiting for catcher';
    if (this.remaining < 1) return 'Ready for play';
    if (this.returned) return 'Batter approaching';
    if (this.tag !== undefined) return 'Return to mound';
    if (this.battery.flight?.kind === 'throw down') return 'Throw to second';
    if (this.signal !== undefined) return 'One more pitch';
    if (this.pitchTypes.length)
      return 'Warm-up ' + this.pitchTypes.length + ' · ' + this.pitchTypes.at(-1);
    return 'Taking the field';
  }
  get caption() {
    const t = Math.ceil(this.remaining);
    return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0') + ' · ' + this.status;
  }
  private draw() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  private ball(purpose: Purpose) {
    const b = new PracticeBall(this.id + ':' + this.balls.length, purpose);
    this.balls.push(b);
    return b;
  }
  constructor(
    w: StadiumWorld,
    card: Agent[],
    leadoff: Agent,
    next: Agent,
    left: boolean,
    delayed: boolean,
    game: Game,
    owner?: Agent,
  ) {
    this.world = w;
    this.card = card;
    this.leadoff = leadoff;
    this.left = left;
    this.next = next;
    const side = card[8].side,
      club = w.clubs[side],
      d = direction(side);
    this.id = [game.inning, game.side, game.steps].join('-');
    this.seed =
      Math.imul(club.team.id, 0x51f15e5) ^
      Math.imul(club.team.uniformSeed ?? 0, 0x45d9f3b) ^
      Math.imul(game.inning * 2 + game.side, 0x9e3779b9) ^
      game.steps;
    this.pitcher = card[8];
    this.receiver = card[7];
    this.southpaw = club.team.arms[game.sides[side].pitcher].hand === 'L';
    this.helper = w.attendants[1];
    this.plateUmp = w.officials[0];
    this.cover = card[this.draw() < 0.55 ? 1 : 2];
    this.backupCF = this.draw() < 0.56;
    this.battery = this.ball('game');
    this.battery.left = this.southpaw;
    this.infield = this.ball('infield');
    if (owner && w.traveling.has(owner) && owner !== this.pitcher) {
      this.old = this.ball('spare');
      this.old.take(owner, 0);
    }
    if (w.supplier) this.spare = this.ball('spare');
    const bench = club.bats
      .map((m) => w.agents.get(m)!)
      .filter((a) => !w.traveling.has(a) && a.position.y < 0);
    if (delayed) {
      this.timerWait = card[7];
      const backup = bench.find((a) => a.person.position === 'C');
      if (backup) {
        this.backup = backup;
        this.usingReserve = true;
        bench.splice(bench.indexOf(backup), 1);
        this.deploy(backup, plate, true);
        this.redirect(card[7], new V(d * 8, 0, 10));
      }
    } else this.timerStart = 0;
    const reserve = bench.find((a) => a.person.position !== 'C');
    this.layout = reserve ? Math.floor(this.draw() * 3) : 0;
    const [lf, cf, rf] = card.slice(4, 7);
    const group = (members: Agent[], center: number, partner?: Agent) => {
      const g = {
        members,
        center,
        ball: this.ball('outfield'),
        reserve: partner,
        turn: 0,
        next: 0,
        stop: 68 + this.draw() * 9,
        widening: 0,
        done: false,
      };
      this.groups.push(g);
      members.forEach((a, i) => {
        const point = this.station(g, i);
        if (a === partner) this.deploy(a, point, false);
        else this.redirect(a, point);
      });
    };
    if (this.layout === 0) group([lf, cf, rf], 0);
    else {
      const s = this.layout === 1 ? 1 : -1;
      group([s === 1 ? lf : rf, cf], -s * 68);
      group([s === 1 ? rf : lf, reserve!], s * 174, reserve);
    }
    // Keep the automatic runner away from the throw-down until the bag clears.
    for (const a of w.traveling) if (a.target === 'Running') this.redirect(a, new V(-47, 0, -103));
    for (const [i, a] of w.officials.entries()) {
      w.traveling.add(a);
      if (i === 0) a.move(new V(1.52, 0, 9), 6);
      else {
        a.wait(1.5 + this.draw() * 4);
        a.move(a.home.clone().add(new V(i === 1 ? 9 : -9, 0, -5)), 6);
      }
    }
    // Periodic drag work from the two tunnel/stair lanes, never through a live exchange.
    if (game.side === 0 && game.inning % 3 === 1) {
      for (const a of w.crew) {
        const station = a.side ? new V(2.9, 0, 1.3) : new V(-1.7, 0, -60.5);
        this.working.set(a, station);
        w.traveling.add(a);
        a.stairs(true);
        a.move(station, 14);
      }
    }
  }
  private deploy(a: Agent, point: V, catcher: boolean) {
    this.world.traveling.add(a);
    a.target = catcher ? 'Catching' : 'Warming up';
    a.wait(0.38 + a.traits.reaction);
    a.equip('glove');
    a.stairs(true);
    a.move(point, 17);
  }
  private redirect(a: Agent, point: V) {
    const last = a.jobs.at(-1);
    if (last?.kind === 'move') last.goal.copy(point);
    else a.move(point);
  }
  private retire(a: Agent) {
    a.target = a.homeRole;
    a.goHome();
  }
  private station(g: Group, i: number) {
    const width = 26 + g.widening * 14;
    const sign = g.members.length === 3 ? i - 1 : (i - 0.5) * (g.reserve ? Math.sign(g.center) : 1);
    return new V(
      g.center + sign * width,
      0,
      g.reserve ? -207 + (i ? 19 : -14) : -250 - (i === 1 ? 20 : 0) - g.widening * 5,
    );
  }
  private fieldThrow(b: PracticeBall, a: Agent, kind: 'long toss' | 'grounder' | 'relay') {
    const holder = b.holder!;
    const risk = 1.3 - holder.traits.composure * 0.6;
    const error = (this.draw() - 0.5) * (this.draw() < 0.34 ? 6 : 1.22) * risk;
    return b.send(this.now, kind, a, {
      speed: (kind === 'grounder' ? 44 : 76) + holder.traits.energy * 12 + this.draw() * 9,
      error,
      miss: this.draw() < 0.045 * risk,
    });
  }
  private outfield(g: Group) {
    if (g.done) return;
    const { ball: b, members, reserve } = g;
    if (!b.active) {
      if (b.state === 'seats' || (reserve && g.turn > 0)) {
        g.done = true;
        members.forEach((a) => {
          if (a !== reserve) a.move(defenseSpots[this.card.indexOf(a)], 16);
        });
        return;
      }
      const carrier = reserve ?? members[0];
      if (carrier.gear === 'glove') b.take(carrier, this.now);
      return;
    }
    if (b.flight || !b.holder) return;
    if (this.now >= g.stop) {
      if (members.some((a) => a.job)) return;
      if (reserve) {
        if (b.holder !== reserve) b.send(this.now, 'relay', reserve, { speed: 88 });
        else if (!this.releasedReserve) {
          this.releasedReserve = true;
          this.retire(reserve);
          members[0].move(defenseSpots[this.card.indexOf(members[0])], 15);
        } else if (!reserve.job) {
          b.store();
          g.done = true;
        }
      } else {
        const wall = perimeter(this.world.park);
        const corner = b.holder.position.x > 0 ? 28 : 4;
        const point = wall[corner].clone().lerp(wall[corner + (corner === 4 ? 1 : -1)], 0.28);
        const gap = b.holder.position.distanceTo(point);
        if (gap > 116) {
          const receiver = members.reduce((best, a) =>
            a.position.distanceTo(point) < best.position.distanceTo(point) ? a : best,
          );
          if (receiver !== b.holder) {
            b.send(this.now, 'relay', receiver, { speed: 96 });
            return;
          }
          b.holder.move(point.clone().lerp(b.holder.position, 80 / gap), 17);
          return;
        }
        const target = point.clone().addScaledVector(toward(b.holder.position, point), 8).setY(17);
        b.send(this.now, 'souvenir', target, { speed: 47 });
      }
      return;
    }
    if (members.some((a) => a.job) || this.now < g.next) return;
    if (g.turn && g.widening < Math.min(3, Math.floor(g.turn / 3))) {
      g.widening++;
      members.forEach((a, i) => a.move(this.station(g, i), 9));
      return;
    }
    const j = members.indexOf(b.holder);
    const receiver = members[(j + 1) % members.length];
    this.fieldThrow(b, receiver, 'long toss');
  }
  private dirt() {
    if (this.endField) return;
    const b = this.infield,
      first = this.card[3],
      helper = this.helper;
    if (!b.active) {
      if (first.gear === 'glove') b.take(first, this.now);
      return;
    }
    if (b.flight || !b.holder || b.holder.job || this.now < this.nextGround) return;
    if (b.holder === helper) {
      if (helper.position.distanceTo(helper.home) > 0.2) helper.move(helper.home, 14);
      else {
        b.store();
        this.endField = true;
      }
      return;
    }
    if (b.holder !== first) {
      if (!first.job) this.fieldThrow(b, first, 'relay');
      return;
    }
    if (this.remaining <= 44) {
      if (helper.job) return;
      const spot = new V(87, 0, -47);
      if (!settled(helper, spot)) {
        this.world.traveling.add(helper);
        helper.move(spot, 13);
        return;
      }
      b.send(this.now, 'handoff', helper, { speed: 48 });
      return;
    }
    if (this.card.slice(0, 3).some((a) => a.job)) return;
    if (!this.rotation.length) {
      const i = Math.floor(this.draw() * 3);
      this.rotation =
        this.draw() < 0.5 ? [i, (i + 1) % 3, (i + 2) % 3] : [i, (i + 2) % 3, (i + 1) % 3];
    }
    const zone = this.rotation.shift()!;
    this.rounds.push(zone);
    this.fieldThrow(b, this.card[zone], 'grounder');
  }

  private mound() {
    const b = this.battery,
      p = this.pitcher,
      c = this.receiver,
      t = this.now;
    if (!b.active && p.gear === 'glove') b.take(p, t);
    if (this.usingReserve && !c.job && !b.flight && b.holder === p && this.pitchTypes.length > 0) {
      this.retire(this.backup!);
      this.usingReserve = false;
      c.wait(0.85);
      c.move(plate, 8);
    }
    const receiving = this.usingReserve ? this.backup! : c;
    this.pitchingTo = receiving;
    if (this.remaining <= 31 && !this.baseCovered && this.endField && !this.cover.job) {
      this.baseCovered = true;
      this.cover.move(second.clone().add(new V(1.1, 0, -0.85)), 13);
      if (this.backupCF) this.card[5].move(new V(4, 0, -214), 18);
    }
    if (this.remaining <= 25 && this.signal === undefined) this.signal = t;
    if (this.returned || b.flight || !b.holder || b.holder.job) return;
    if (b.holder === p) {
      const last = this.signal !== undefined;
      if (
        this.finalRelease !== undefined ||
        !settled(receiving, plate) ||
        !this.brushed ||
        this.working.size > 0 ||
        t - (this.atStation.get(p) ?? t) < 3.4 ||
        t - (this.atStation.get(receiving) ?? t) < 0.96 ||
        (last ? t < this.signal! + 0.65 : t < this.nextPitch || this.remaining < 32)
      )
        return;
      const repertoire =
        this.world.clubs[p.side].team.arms.find((a) => a.id === p.person.id)?.pitches ?? [];
      const count = this.pitchTypes.length;
      const index =
        last || !count ? 0 : (count + Math.floor(this.draw() * 2)) % Math.max(1, repertoire.length);
      const spec = repertoire[index];
      const effort = last ? 0.97 : 0.73 + Math.min(0.16, count * 0.04) + 0.07 * this.draw();
      const x = b.send(t, 'pitch', receiving, {
        left: this.southpaw,
        pitch: spec?.kind ?? 'Fastball',
        speed: Math.max(62, spec?.mph ?? 90) * 1.395 * effort,
        error: this.draw() - 0.5,
        bend: clamp((spec?.dx ?? 0) * 0.21, -2, 2),
        drop: clamp((spec?.dz ?? 0) * 0.17, -2, 2),
      });
      if (x) {
        this.pitchTypes.push(x.pitch!);
        this.lastArm = t;
        if (last) this.finalRelease = x.release;
      }
    } else if (b.holder === this.cover) {
      const u = clamp((t - b.caught) / 1.05);
      const sweep = Math.sin(Math.PI * u);
      b.position.lerp(local(this.cover, 1.4 - 2.8 * u, 0.53, 1.32), sweep);
      if (t - b.caught > 1.09) b.send(t, 'relay', p, { speed: 81 });
    } else if (t - b.caught > 0.17) {
      if (this.finalRelease === undefined) b.send(t, 'return', p, { speed: 65 + this.draw() * 12 });
      else if (this.baseCovered && !this.cover.job)
        b.send(t, 'throw down', this.cover, { speed: 119 });
    }
  }
  private caught(b: PracticeBall, x: Exchange) {
    const t = this.now;
    if (b === this.battery) {
      if (x.kind === 'return') {
        this.nextPitch = t + 4.6 + 3.5 * this.draw() + (1 - this.pitcher.traits.urgency) * 1.6;
        if (this.draw() < 0.45) this.catcherSteps = t;
      }
      if (x.kind === 'throw down') this.tag = t;
      if (x.kind === 'relay') {
        this.returned = true;
        this.cover.move(defenseSpots[this.card.indexOf(this.cover)]);
        if (this.backupCF) this.card[5].move(defenseSpots[5], 17);
        for (const a of this.world.traveling) if (a.target === 'Running') a.move(second, 13);
      }
    } else if (b === this.infield) {
      this.nextGround =
        t + (x.to === this.card[3] ? 1.1 + this.draw() * 1.8 : 0.35 + this.draw() * 0.62);
      if (x.from !== this.card[3] && x.from !== this.helper && !x.from.job)
        x.from.move(defenseSpots[this.card.indexOf(x.from)], 10);
      if (x.to === this.helper) {
        this.nextGround = t + 0.55;
        this.card[3].move(defenseSpots[3], 10);
      }
    } else {
      const g = this.groups.find((g) => g.ball === b);
      if (g) {
        g.turn++;
        g.next = t + 0.94 + this.draw() * 2;
      }
    }
  }
  private staff() {
    const w = this.world,
      u = this.plateUmp,
      t = this.now;
    if (this.old?.holder && this.old.holder.position.y < -1) this.old.store();
    if (w.supplier && this.spare) {
      if (w.ballsUsed && !this.spare.active && w.supplier.jobs[1]?.kind === 'refill')
        this.spare.take(w.supplier, t);
      if (w.supplier.job?.kind === 'refill' && this.spare.active) {
        this.spare.position.lerp(new V(2.68, 3.76, 8.7), clamp(w.supplier.age / 0.5));
      }
      if (!w.ballsUsed && this.spare.active) this.spare.store();
    }
    for (const [a, point] of this.working) {
      if (a.job) continue;
      if (!settled(a, point)) {
        this.working.delete(a);
        continue;
      }
      const since = this.atStation.get(a) ?? t;
      if (t - since > 3.2) {
        this.retire(a);
        this.working.delete(a);
      }
    }
    if (!this.brushed && !u.job && !w.ballsUsed) {
      if (!this.staging) {
        this.staging = true;
        u.move(new V(0, 0, 1.76), 7);
      } else if (u.position.z < 3 && t - (this.atStation.get(u) ?? t) > 2.1) {
        u.move(new V(-5.8, 0, 6.8), 7);
        this.brushed = true;
      }
    }
    if (!this.cleanup && this.remaining <= 18) {
      this.cleanup = true;
      w.officials.forEach((a, i) =>
        a.move(i ? a.home : new V(this.left ? 1.04 : -1.04, 0, umpireDepth), 6),
      );
    }
    if (!u.job) turn(u, u.position.z < 3 ? new V(0, 0, 0) : this.pitcher.position);
    for (const a of w.officials.slice(1)) turn(a, this.battery.position);
  }
  private offense() {
    if (!this.approach && this.returned && !this.leadoff.job) {
      this.approach = true;
      this.leadoff.move(new V(this.left ? 2.7 : -2.7, 0, 0.8), 7);
      this.next.wait(0.98);
      this.next.move(deckSpot(this.next.side), 8);
    }
    for (const a of [this.leadoff, this.next]) turn(a, this.pitcher.position);
  }
  routine(a: Agent) {
    const age = this.now - (this.atStation.get(a) ?? this.now);
    if (this.working.has(a) && !a.job) return 'Raking dirt';
    if (a === this.plateUmp) {
      if (!this.brushed && this.staging && !a.job) return 'Brushing home plate';
      if (this.signal !== undefined && this.now - this.signal < 2.3) return 'One more pitch';
      return a.job ? 'Positioning' : 'Watching the clock';
    }
    if (a === this.pitcher && !a.job && age < 3.2)
      return age < 1.65 ? 'Working the rubber' : 'Rubbing baseball';
    if (a === this.cover && this.tag !== undefined && this.now - this.tag < 1.05)
      return 'Sweeping tag';
    for (const b of this.balls) {
      const x = b.flight;
      if (x?.to === a)
        return b.state === 'loose'
          ? 'Retrieving loose ball'
          : x.kind === 'grounder'
            ? 'Fielding grounder'
            : 'Receiving';
      if (b.holder === a) {
        if (x)
          return (
            x.pitch ??
            (x.kind === 'grounder'
              ? 'Rolling grounder'
              : x.kind === 'throw down'
                ? 'Throwing to second'
                : x.kind === 'souvenir'
                  ? 'Toss to fan'
                  : 'Throwing')
          );
        if (a === this.pitcher && !a.job) return this.returned ? 'Set' : 'Rubbing baseball';
        if (!a.job) return 'Ball in hand';
      }
    }
    if (a.job) return '';
    if (a === this.pitchingTo && a.target === 'Catching') {
      if (this.catcherSteps && this.now - this.catcherSteps < 2.12) return 'Adjusting mask';
      return 'Presenting target';
    }
    if (a === this.leadoff || a === this.next) {
      if (a === this.leadoff && this.approach) return age < 2.4 ? 'Digging in' : 'At bat';
      if (a === this.leadoff && this.remaining <= 20) return 'Removing bat weight';
      return age < 2 ? 'Adjusting batting gloves' : 'Practice swings';
    }
    if (a === this.cover && this.baseCovered && !this.returned) return 'Covering second';
    if (a.homeRole === 'Umpiring') return this.cleanup ? 'Watching play' : 'Relaxing';
    if (a.target === 'Fielding' || a.target === 'Warming up') {
      const phase = (age + a.traits.energy * 14) % (11 + a.traits.composure * 7);
      if (phase < 1.62)
        return a.traits.routine === 'stretch' || a.traits.energy > 0.6
          ? 'Stretching'
          : 'Adjusting cap';
      return 'Watching the ball';
    }
    return '';
  }
  step(now: number) {
    this.now = now;
    if (
      this.timerStart === undefined &&
      (!this.timerWait || this.timerWait.position.y < -0.1 || !this.timerWait.job)
    )
      this.timerStart = now;
    this.remaining = Math.max(0, 120 - (now - (this.timerStart ?? now)));
    for (const a of this.world.traveling) {
      if (a.job) this.atStation.delete(a);
      else if (!this.atStation.has(a)) this.atStation.set(a, now);
    }
    for (const b of this.balls) {
      const caught = b.tick(now);
      if (caught) this.caught(b, caught);
    }
    this.staff();
    this.dirt();
    for (const g of this.groups) this.outfield(g);
    this.mound();
    this.offense();
    for (const a of this.world.traveling) {
      if (a.job || a.homeRole === 'Umpiring') continue;
      if (a.target === a.homeRole)
        turn(a, a.position.clone().add(new V(-direction(a.side), 0, -1)));
      else if ((this.remaining <= 13 && a.target === 'Fielding') || a.target === 'Coaching')
        turn(a, plate);
    }
    if (!this.pitcher.job && now - this.lastArm > 2.6) turn(this.pitcher, plate);
    if (this.pitchingTo) turn(this.pitchingTo, this.pitcher.position);
    if (this.baseCovered && !this.returned) turn(this.cover, plate);

    for (const b of this.balls) {
      const x = b.flight;
      if (!x) continue;
      if (now < x.release + 0.25) turn(x.from, x.end);
      if (x.to) turn(x.to, b.state === 'loose' ? b.position : x.start);
    }
    for (const a of this.world.traveling) a.routine = this.routine(a);
    if (
      this.remaining === 0 &&
      this.returned &&
      this.endField &&
      this.groups.every((g) => g.done) &&
      this.balls.every((b) => !b.active || b === this.battery)
    )
      this.finished = true;
  }
  close(skip: boolean) {
    if (skip) {
      this.card.forEach((a, i) => {
        a.jobs = [];
        a.position.copy(defenseSpots[i]);
        a.gear = 'glove';
        a.activity = a.target;
      });
      this.leadoff.jobs = [];
      this.leadoff.position.set(this.left ? 2.7 : -2.7, 0, 0.8);
      this.next.jobs = [];
      this.next.position.copy(deckSpot(this.next.side));
      for (const a of [this.leadoff, this.next]) {
        a.gear = 'bat';
        a.activity = a.target;
      }
      for (const a of [
        this.backup,
        ...this.groups.map((g) => g.reserve),
        ...this.world.crew,
        ...this.world.officials,
        ...this.world.attendants,
      ]) {
        if (a) {
          a.jobs = [];
          a.position.copy(a.home);
          a.activity = a.target = a.homeRole;
          a.gear = 'cap';
        }
      }
      for (const a of this.world.traveling)
        if (a.target === 'Running') {
          a.jobs = [];
          a.position.copy(second);
          a.activity = a.target;
        }
    }
    for (const b of this.balls) if (b.active) b.store();
  }
}
