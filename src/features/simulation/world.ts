import { umpiresSpot } from './infield.ts';
import { InningBreak } from './warmups.ts';
import { Vector3 as V } from 'three';
import { buildClub, defenseCard, type Member } from './roster.ts';
import { depth, dugoutPoint, yaw } from './dugout.ts';
import { deckSpot, baseCoachSpot, defenseSpots, direction, railSpot } from './stadiumMap.ts';
import { seatX, type Preparation } from './onDeck.ts';
import type { Game, Play, Team } from './types';

// These fictional characteristics use a separate stream from Rust and uniforms.
// No player's behavior is inferred from his real name, jersey or motion capture.
export interface Traits {
  energy: number;
  urgency: number;
  confidence: number;
  composure: number;
  celebration: number;
  reaction: number;
  stride: number;
  routine: 'stretch' | 'adjust cap' | 'watch' | 'talk';
}
function fraction(seed: number) {
  let h = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function character(seed: number): Traits {
  const n = () => fraction(++seed);
  return {
    energy: n(),
    urgency: n(),
    confidence: n(),
    composure: n(),
    celebration: n(),
    reaction: n(),
    stride: n(),
    routine: (['stretch', 'adjust cap', 'watch', 'talk'] as const)[Math.floor(n() * 4)],
  };
}
type Activity =
  | 'Bench'
  | 'Rail'
  | 'Bullpen'
  | 'Warming up'
  | 'On deck'
  | 'At bat'
  | 'Fielding'
  | 'Coaching'
  | 'Running'
  | 'Pitching'
  | 'Catching'
  | 'Attendant'
  | 'Grounds crew'
  | 'Umpiring'
  | 'Getting ready';
type Gear = 'cap' | 'glove' | 'helmet' | 'bat' | 'bare';
export type LooseGear = {
  kind: 'bat' | 'ball';
  spot: V;
  axis: V;
  helper: Agent;
  picked: boolean;
  roll?: { from: V; start: number };
};
type Intent =
  | { kind: 'move'; goal: V; speed: number }
  | { kind: 'wait' | 'slam' | 'refill'; duration: number }
  | { kind: 'pickup'; duration: number; item?: LooseGear }
  | { kind: 'stow'; item: LooseGear }
  | { kind: 'meet'; partner: Agent }
  | { kind: 'equip'; gear: Gear };
export class Agent {
  readonly person: Member;
  readonly side: number;
  readonly key: string;
  readonly traits: Traits;
  readonly defaults: Traits;
  readonly position = new V();
  readonly home = new V();
  readonly facing = new V(0, 0, 1);
  readonly homeRole: Activity;
  activity: Activity;
  target: Activity;
  gear: Gear = 'cap';
  jobs: Intent[] = [];
  age = 0;
  distance = 0;
  gait = 0;
  since = 0;
  possession = false;
  velocity = 0;
  fatigue = 0;
  emotion: 'neutral' | 'pleased' | 'frustrated' = 'neutral';
  lastEvent = '';
  moodUntil = 0;
  carryingKit = false;
  preparation?: Preparation;
  prepared = false;
  constructor(
    person: Member,
    side: number,
    home: V,
    role: Activity,
    seed: number,
    overrides?: Partial<Traits>,
  ) {
    this.person = person;
    this.side = side;
    this.key = side + ':' + person.id;
    this.home.copy(home);
    this.position.copy(home);
    this.homeRole = this.activity = this.target = role;
    this.defaults = character(seed ^ Math.imul(person.id, 31337));
    this.traits = { ...this.defaults, ...overrides };
  }
  // A practice swing is an optional routine while waiting, never a pitch input.
  warmup(clock: number) {
    if (this.activity !== 'On deck' || this.job) return;
    const duration = 2.6 - 0.55 * this.traits.energy;
    const rest = 6.2 + this.traits.composure * 5;
    const t = ((clock - this.since) % (duration + rest)) - rest;
    if (t < 0) return;
    return t / duration;
  }
  get job() {
    return this.jobs[0] as Intent | undefined;
  }
  get destination() {
    const task = this.job;
    return task?.kind === 'move' ? task.goal : undefined;
  }
  routine = '';
  get label() {
    if (this.routine) return this.routine;
    switch (this.job?.kind) {
      case 'slam':
        return 'Helmet slam';
      case 'meet':
        return 'Exchanging gear';
      case 'refill':
        return 'Resupplying umpire';
      case 'pickup':
        return 'Collecting ' + (this.job.item?.kind ?? 'helmet');
      case 'move':
        if (this.homeRole === 'Attendant') {
          const next = this.jobs[1];
          if (next?.kind === 'refill') return 'Bringing fresh balls';
          if (next?.kind === 'pickup') return 'Fetching ' + (next.item?.kind ?? 'helmet');
          if (next?.kind === 'stow') return 'Returning ' + next.item.kind;
        }
        return this.target === this.homeRole
          ? 'Returning to dugout'
          : 'Heading to ' + this.target.toLowerCase();
      default:
        return this.possession ? this.activity + ' · Ball in hand' : this.activity;
    }
  }
  move(goal: V, speed = 14) {
    this.jobs.push({
      kind: 'move',
      goal: goal.clone(),
      speed: speed * (0.86 + this.traits.energy * 0.18 + this.traits.urgency * 0.16),
    });
  }
  equip(gear: Gear) {
    this.jobs.push({ kind: 'equip', gear });
  }
  wait(duration: number) {
    this.jobs.push({ kind: 'wait', duration });
  }
  finish(orient = true) {
    this.jobs.shift();
    this.age = 0;
    if (!this.jobs.length) {
      this.activity = this.target;
      this.velocity = 0;
      if (orient)
        this.face(
          this.target === this.homeRole
            ? yaw(direction(this.side))
            : this.target === 'Catching'
              ? Math.PI
              : Math.atan2(-this.position.x, -this.position.z),
        );
    }
  }
  face(angle: number) {
    this.facing.set(Math.sin(angle), 0, Math.cos(angle));
  }
  // Separate lanes at the actual stairs. A player never cuts through the rail.
  stairs(out: boolean, entry?: number) {
    const d = direction(this.side);
    const x = (this.position.x * d - 78 - this.position.z - 12) / -Math.SQRT2;
    const lane = entry ?? (x > 0 ? 28 : -28);
    const gate = lane + (out ? 0.86 : -0.86);
    const points = [dugoutPoint(d, gate * d, -depth, -1), dugoutPoint(d, gate * d, 0, 7)];
    if (out && entry === undefined)
      this.move(dugoutPoint(d, Math.max(-28, Math.min(28, x)) * d, -depth, -1), 6);
    else points.reverse();
    if (!out) {
      const distance = this.position.distanceTo(points[0]);
      this.move(points[0], distance > 175 ? 18 : 13);
      this.move(points[1], 7);
    } else for (const point of points) this.move(point, 8.5);
    return lane;
  }
  goHome() {
    const d = direction(this.side);
    if (this.position.y > -0.1) this.stairs(false);
    const x = this.home
      .clone()
      .sub(new V(d * 78, 0, -12))
      .applyAxisAngle(new V(0, 1, 0), -yaw(d)).x;
    this.move(dugoutPoint(d, x, -depth, -1), 8);
    this.move(this.home, 5);
    this.equip('cap');
  }
}

interface ReturnPass {
  from: Agent;
  to: Agent;
  start: V;
  end: V;
  release: number;
  catchAt: number;
  next?: ReturnPass;
}

const dt = 1 / 30;
export class StadiumWorld {
  readonly clubs;
  readonly agents = new Map<Member, Agent>();
  readonly byKey = new Map<string, Agent>();
  readonly traveling = new Set<Agent>();
  readonly attendants: Agent[] = [];
  readonly officials: Agent[] = [];
  readonly crew: Agent[] = [];
  break?: InningBreak;
  park: number[];
  readonly looseGear = new Set<LooseGear>();
  private serviced = new WeakSet<Play>();
  ballsUsed = 0;
  supplier?: Agent;

  // A replacement ball and a dead foul are separate objects. Only the live
  // ball ever participates in track() or changes defensive possession.
  service(event: Play, bat?: { grip: V; axis: V }, foul?: V, rollFrom?: V) {
    if (this.serviced.has(event)) return;
    this.serviced.add(event);
    if (event.pitch?.call === 'Foul') this.ballsUsed++;
    if (!bat && !foul) return;
    const spot = bat ? bat.grip.clone() : foul!.clone();
    const helper = this.attendants[bat ? event.side : Number(spot.x > 0)];
    const item: LooseGear = {
      kind: bat ? 'bat' : 'ball',
      spot,
      helper,
      picked: false,
      roll: rollFrom && { from: rollFrom.clone(), start: this.clock },
      axis: bat?.axis.clone() ?? new V(),
    };
    this.looseGear.add(item);
    this.dispatch(helper);
    helper.move(
      spot
        .clone()
        .setY(0)
        .add(new V(direction(helper.side) * 0.84, 0, 0.52)),
      18,
    );
    helper.jobs.push({ kind: 'pickup', duration: 1.05, item });
    helper.move(helper.home, 16);
    helper.jobs.push({ kind: 'stow', item });
  }
  private dispatch(a: Agent) {
    // Append jobs, including helmet duty, without interrupting a trip.
    this.traveling.add(a);
    if (!a.job) a.wait(0.41);
  }
  clock = 0;
  private tick = 0;
  private previous?: number;
  private elapsed = 0;
  pace = 1;
  private handled?: Play;
  private owner?: Agent;
  private live?: Play;
  private defenders: Agent[] = [];
  returnThrow?: ReturnPass;
  private giveBall(a?: Agent) {
    if (this.owner) this.owner.possession = false;
    this.owner = a;
    if (a) a.possession = true;
  }
  // Receivers come from the recorded play. Only agents get possession flags.
  track(event: Play, game: Game, seconds: number, returnZone?: number) {
    if (this.handled === event && (returnZone === undefined || this.changing)) return;
    if (this.live !== event) {
      this.live = event;
      const i = 1 - event.side,
        c = this.clubs[i],
        p = c.arms[event.pitcher];
      this.defenders = [...defenseCard(c, game.sides[i].order, p), p].map(
        (person) => this.agents.get(person)!,
      );
      // A new live assignment takes priority over a remaining walk back.
      const f = event.fielding;
      if (f && !this.changing) {
        for (const zone of [f.zone, ...f.throws.map((leg) => leg.zone)]) {
          const a = this.defenders[zone];
          if (a.target === 'Fielding' && this.traveling.delete(a)) a.jobs = [];
        }
      }
    }
    const f = event.fielding;
    const check = event.pickoff;
    if (check) {
      const owner = seconds < check.release || seconds >= check.tag + 1.95 ? 8 :
        !check.error && seconds >= check.caught && seconds < check.tag + 1.05 ? check.zone : -1;
      this.giveBall(this.defenders[owner]);
    } else if (returnZone !== undefined) this.giveBall(this.defenders[returnZone]);
    else if (seconds < 0) this.giveBall(undefined);
    else if (f) {
      let receiver = seconds >= f.pickup ? f.zone : -1;
      for (const leg of f.throws) {
        if (seconds < leg.release) break;
        receiver = seconds < leg.caught ? -1 : leg.zone;
      }
      this.giveBall(this.defenders[receiver]);
    } else
      this.giveBall(
        !event.pitch?.flight && event.pitch?.call !== 'Foul' && seconds > 0.04
          ? this.defenders[7]
          : undefined,
      );
  }
  changing = false;
  changedAt = 0;
  ready = false;
  featured?: Agent;
  leadoff?: Agent;
  helmet?: { owner: Agent; helper: Agent; spot: V; origin: V; launched: number; picked: boolean };
  constructor(teams: Team[], overrides: Record<string, Partial<Traits>> = {}) {
    this.park = teams[1].park;
    this.clubs = teams.map((team) => buildClub(team, team.uniformSeed));
    for (const [side, c] of this.clubs.entries()) {
      const d = direction(side);
      const staff = [
        c.manager,
        ...c.rail.filter((p) => p !== c.manager),
        ...c.starters,
        ...c.relief,
      ];
      const add = (p: Member, home: V, role: Activity) => {
        const a = new Agent(
          p,
          side,
          home,
          role,
          c.team.uniformSeed ?? 0,
          overrides[side + ':' + p.id],
        );
        this.agents.set(p, a);
        this.byKey.set(a.key, a);
        return a;
      };
      for (const p of c.members.values()) {
        const i = c.bats.indexOf(p),
          rail = railSpot(Math.max(0, staff.indexOf(p)), d).position;
        const home =
          i >= 0
            ? dugoutPoint(d, seatX(i, d), -depth, -3.2)
            : dugoutPoint(d, rail.x, rail.y - depth, rail.z);
        add(p, home, i >= 0 ? 'Bench' : 'Rail');
      }
      const attendant = {
        id: -1,
        name: 'Bat attendant',
        back: 'STAFF',
        position: 'STAFF',
        title: 'Bat attendant',
        number: '',
        assigned: false,
      };
      const helper = add(attendant, dugoutPoint(d, 34 * d, 0, 7.5), 'Attendant');
      helper.face(yaw(d));
      this.attendants.push(helper);
      const addStaff = (id: number, name: string, spot: V, role: Activity) => {
        const a = add({ ...attendant, id, name, title: name, back: '' }, spot, role);
        this.agents.delete(a.person);
        return a;
      };
      if (!side)
        for (const [i, spot] of [
          new V(1, 0, 9),
          umpiresSpot,
          new V(-10, 0, -151),
          new V(-83, 0, -70),
        ].entries()) {
          this.officials.push(
            addStaff(
              -2 - i,
              ['Plate', 'First base', 'Second base', 'Third base'][i] + ' umpire',
              spot,
              'Umpiring',
            ),
          );
        }
      this.crew.push(
        addStaff(-6, 'Grounds crew', dugoutPoint(d, -28 * d, -depth, -5.4), 'Grounds crew'),
      );
    }
  }
  // Wall time is an input, never a source of random choices. A hidden tab may
  // catch up by minutes. Only active tasks need individual steps.
  advance(now: number) {
    this.previous ??= now;
    this.elapsed += Math.max(0, now - this.previous) * this.pace;
    this.previous = Math.max(this.previous, now);
    const goal = Math.max(this.tick, Math.floor(this.elapsed * 30 + 1e-6));
    while (this.tick < goal && this.traveling.size && !this.complete()) {
      this.tick++;
      this.clock = this.tick * dt;
      for (const a of this.traveling) this.step(a);
      this.break?.step(this.clock - this.changedAt);
      if (this.changing && this.complete()) this.ready = true;
      if (this.ready) break;
    }
    if (this.returnThrow?.next && goal * dt >= this.returnThrow.catchAt) {
      this.returnThrow = this.returnThrow.next;
      const { from, end } = this.returnThrow;
      from.facing.copy(end).sub(from.position).setY(0).normalize();
    }
    if (this.returnThrow) {
      const { from, to, release, catchAt } = this.returnThrow;
      this.giveBall(goal * dt < release ? from : goal * dt < catchAt ? undefined : to);
    }
    const rest = (goal - this.tick) * dt;
    this.tick = goal;
    this.clock = goal * dt;
    for (const a of this.agents.values()) {
      if (this.clock > a.moodUntil) a.emotion = 'neutral';
      if (rest) a.fatigue = Math.max(0, a.fatigue - rest * 0.0002);
    }
  }
  private complete() {
    if (this.break && !this.break.finished) return false;
    for (const a of this.traveling) if (a.job) return false;
    return true;
  }
  private step(a: Agent) {
    const job = a.job;
    if (!job) return;
    a.age += dt;
    if (job.kind === 'move') {
      const delta = job.goal.clone().sub(a.position);
      const gap = delta.length();
      a.velocity = Math.min(
        job.speed * (1 - a.fatigue * 0.14),
        a.velocity + dt * 27,
        Math.sqrt(2 * 32 * gap),
      );
      // Yield in a shared aisle, and steer past approaching traffic on the grass.
      // The last few feet are reserved for the precise catch, stair or seat anchor.
      if (this.changing && gap > 2.4 && Math.abs(delta.y) < 1) {
        let detour = 0;
        for (const b of this.traveling) {
          if (a === b || Math.abs(b.position.y - a.position.y) > 1.4) continue;
          const dx = b.position.x - a.position.x,
            dz = b.position.z - a.position.z;
          if (dx * dx + dz * dz > 16) continue;
          const ahead = (dx * delta.x + dz * delta.z) / gap;
          const across = (dx * delta.z - dz * delta.x) / gap;
          if (ahead <= 0 || Math.abs(across) > 1.8) continue;
          if (a.position.y < -0.1) {
            if (b.velocity > 0 && a.facing.dot(b.facing) > 0.7)
              a.velocity = Math.min(a.velocity, Math.max(2, b.velocity + 3 * (ahead - 2.2)));
          } else {
            detour += (across > 0 ? -1 : 1) * (1 - Math.abs(across) / 1.8) * (1 - ahead / 4);
          }
        }
        if (detour) {
          const amount = Math.max(-0.82, Math.min(0.82, detour));
          const x = delta.x;
          delta.x += delta.z * amount;
          delta.z -= x * amount;
          delta.setLength(gap);
        }
      }
      const distance = Math.min(gap, dt * a.velocity);
      a.distance += distance;
      a.gait += distance / (5.25 + a.traits.stride * 1.1 + Math.min(2, a.velocity * 0.12));
      a.fatigue = Math.min(1, a.fatigue + distance * 0.00017);
      if (gap > 0.001) {
        a.position.addScaledVector(delta, distance / gap);
        delta.y = 0;
        if (delta.lengthSq() > 0.001) {
          const bearing = Math.atan2(a.facing.x, a.facing.z);
          const turn = Math.atan2(delta.x, delta.z) - bearing;
          a.face(
            bearing + Math.max(-0.21, Math.min(0.21, Math.atan2(Math.sin(turn), Math.cos(turn)))),
          );
        }
        if (
          this.changing &&
          a.position.y >= 0 &&
          (job.goal.y === 0.84 || (job.goal.y === 0 && a.position.y > 0 && gap > 10))
        ) {
          // Stay on the turf until the runner reaches the actual mound slope.
          const r = Math.hypot(a.position.x, a.position.z + 60.5);
          if (job.goal.y === 0.84 || a.position.y > 0)
            a.position.y = Math.max(0, Math.min(0.84, (9 - r) * 0.12));
        }
      }
      if (gap > distance + 0.001) return;
      a.position.copy(job.goal);
    } else if (job.kind === 'stow') {
      this.looseGear.delete(job.item);
    } else if (job.kind === 'equip') {
      a.gear = job.gear;
    } else if (job.kind === 'meet') {
      const other = job.partner;
      a.velocity = 0;
      a.facing.copy(other.position).sub(a.position).setY(0).normalize();
      if (
        other.job?.kind !== 'meet' ||
        other.job.partner !== a ||
        Math.min(other.age, a.age) < 0.73
      )
        return;
      a.gear = other.gear = 'glove';
      a.carryingKit = other.carryingKit = false;
      other.finish(false);
    } else {
      a.velocity = 0;
      if (job.kind === 'slam' && a.age > 0.54) a.gear = 'bare';
      if (job.kind === 'pickup' && a.age >= job.duration / 2) {
        if (job.item) job.item.picked = true;
        else if (this.helmet) this.helmet.picked = true;
      }
      if (job.kind === 'refill' && a.age >= 0.53) this.ballsUsed = 0;
      if (a.age < job.duration) return;
    }
    a.finish(!this.changing);
    // Hold the replacement until the clip releases its old roles.
    if (!a.job && !this.changing && this.handled === undefined) this.traveling.delete(a);
  }
  private task(a: Agent, target: Activity) {
    this.traveling.add(a);
    a.jobs = [];
    a.target = target;
    a.age = 0;
    a.velocity = 0;
    a.carryingKit = false;
    a.wait(0.08 + a.traits.reaction * 0.65);
  }
  // Specialized live motion writers may lend a player a pose. During a task
  // only the world owns that person's root. Mesh visibility is never identity.
  observe(p: Member, position: V, angle: number, activity: Activity, gear: Gear) {
    const a = this.agents.get(p);
    if (!a || this.traveling.has(a)) return;
    a.position.copy(position);
    a.face(angle);
    if (activity !== a.activity) a.since = this.clock;
    a.activity = activity;
    a.target = activity;
    a.gear = gear;
    if (activity === 'At bat' && p.id > 0 && gear === 'bat') {
      a.prepared = false;
      a.preparation = undefined;
    }
  }
  react(event: Play, game: Game) {
    if (this.handled === event) return;
    this.handled = event;
    const batting = event.side,
      c = this.clubs[batting],
      def = this.clubs[1 - batting];
    const retired = c.bats[event.batter];
    const win =
      event.runs || event.paths.some((r) => r.from === 0 && !r.out) ? batting : 1 - batting;
    const significant =
      event.runs > 0 || event.result === 'Strikeout' || !!event.pitch?.flight || !!event.running;
    for (const a of this.agents.values()) {
      a.lastEvent = event.result;
      if (!significant) continue;
      a.emotion = a.side === win ? 'pleased' : 'frustrated';
      a.moodUntil =
        this.clock + 1.5 + 4 * (a.side === win ? a.traits.celebration : 1 - a.traits.composure);
    }
    if (event.outs >= 3 && !game.done && game.side !== batting) {
      this.change(event, game);
      this.giveBall();
      return;
    }
    if (game.done) return;
    const outs = new Set(event.paths.filter((r) => r.out || r.to === 4).map((r) => c.bats[r.id]));
    if (
      (event.pitch?.flight && !event.paths.some((r) => !r.from)) ||
      (event.result === 'Strikeout' && event.running !== 'Uncaught third strike')
    )
      outs.add(retired);
    for (const member of outs) {
      const a = this.agents.get(member)!;
      this.task(a, a.homeRole);
      a.goHome();
    }
    const steal = event.running === 'Stole second' || event.running === 'Caught stealing';
    if (event.pitch?.flight || steal) {
      const s = game.sides[1 - batting];
      const card = defenseCard(def, s.order, def.arms[s.pitcher]);
      const zone = steal ? 2 : (event.fielding?.throws.at(-1)?.zone ?? event.fielding?.zone);
      const to = this.agents.get(def.arms[s.pitcher])!;
      const from = zone === 8 ? to : zone === undefined ? undefined : this.agents.get(card[zone]);
      if (zone === 8 || event.fielding?.zone === 8) {
        this.task(to, 'Pitching');
        to.move(defenseSpots[8], 16);
      }
      if (from && from !== to && !event.pitch?.flight?.homer) {
        // A deep fly needs a cutoff. The two passes are visual only, after
        // Rust has resolved every scoring decision on the live play.
        const mound = defenseSpots[8];
        const cutoff =
          zone !== undefined && zone >= 4 && zone <= 6 && from.position.distanceTo(mound) > 145
            ? this.agents.get(card[from.position.x > 0 ? 2 : 1])
            : undefined;
        const pass = (sender: Agent, receiver: Agent, release: number): ReturnPass => {
          const target = receiver === to ? mound : receiver.position;
          const dir = target.clone().sub(sender.position).setY(0).normalize();
          const start = sender.position
            .clone()
            .addScaledVector(dir, 1.52)
            .add(new V(0, 4.35, 0));
          const end = target.clone().add(new V(0, 3.8, 0));
          if (receiver === to) end.z += 1.2;
          else end.addScaledVector(dir, -1.25);
          const gap = start.distanceTo(end);
          const catchAt = release + Math.max(0.38, gap / (gap > 125 ? 111 : 74));
          return { from: sender, to: receiver, start, end, release, catchAt };
        };
        const delay = this.traveling.has(to)
          ? Math.max(0.58, to.position.distanceTo(mound) / 13)
          : 0.58;
        const first = pass(from, cutoff ?? to, this.clock + delay);
        from.facing.copy(first.end).sub(from.position).setY(0).normalize();
        if (cutoff) {
          cutoff.facing.copy(from.position).sub(cutoff.position).setY(0).normalize();
          first.next = pass(cutoff, to, first.catchAt + 0.61);
        }
        this.giveBall(from);
        this.returnThrow = first;
      }
      card.forEach((p, i) => {
        const a = this.agents.get(p)!;
        const first = this.returnThrow;
        const pass = first?.from === a ? first : first?.next?.from === a ? first.next : undefined;
        if (!pass && a.position.distanceTo(defenseSpots[i]) < 2) return;
        this.task(a, i === 7 ? 'Catching' : 'Fielding');
        if (pass) a.jobs = [{ kind: 'wait', duration: pass.release - this.clock + 0.32 }];
        a.move(defenseSpots[i], 14);
      });
    }
  }
  private change(event: Play, game: Game) {
    this.changedAt = this.clock;
    if (this.ballsUsed) {
      const helper = this.attendants[game.side];
      this.supplier = helper;
      this.dispatch(helper);
      helper.move(new V(3.8, 0, 9.15), 16);
      helper.jobs.push({ kind: 'refill', duration: 1.14 });
      helper.move(helper.home, 15);
    }
    this.changing = true;
    this.ready = false;
    const batting = game.side,
      fielding = 1 - batting,
      off = this.clubs[batting],
      def = this.clubs[fielding];
    const defense = game.sides[fielding],
      lineup = game.sides[batting];
    const pitcher = def.arms[defense.pitcher];
    const card = [...defenseCard(def, defense.order, pitcher), pitcher];
    const hitter = off.bats[lineup.order[lineup.current]],
      next = off.bats[lineup.order[(lineup.current + 1) % lineup.order.length]];
    const striker = this.agents.get(def.bats[event.batter])!;
    const slam =
      event.result === 'Strikeout' &&
      event.running !== 'Uncaught third strike' &&
      event.paths.some((r) => r.from >= 2);
    const backstop = this.agents.get(card[7])!;
    const delayed = backstop.position.y >= -0.1 || backstop === striker;
    const buddy =
      slam && card.includes(striker.person) && striker !== backstop
        ? card.find(
            (p) =>
              p !== striker.person && p !== card[7] && this.agents.get(p)!.activity === 'Bench',
          )
        : undefined;
    const meeting = new V(0, 0, -18).lerp(
      defenseSpots[Math.max(0, card.indexOf(striker.person))],
      0.24,
    );
    this.featured = slam ? striker : undefined;
    this.leadoff = this.agents.get(hitter);
    const left =
      hitter &&
      (off.team.bats[lineup.order[lineup.current]].hand === 'L' ||
        (off.team.bats[lineup.order[lineup.current]].hand === 'S' &&
          def.team.arms[defense.pitcher].hand !== 'L'));
    for (const a of this.agents.values()) {
      if (a.homeRole === 'Attendant') continue;
      const p = a.person;
      const zone = card.indexOf(p),
        coach = off.bases.indexOf(p);
      const bag = game.bases.findIndex((r) => r && off.bats[r.id] === p);
      const target: Activity =
        zone >= 0
          ? zone === 7
            ? 'Catching'
            : zone === 8
              ? 'Pitching'
              : 'Fielding'
          : coach >= 0
            ? 'Coaching'
            : p === hitter
              ? 'At bat'
              : p === next
                ? 'On deck'
                : bag >= 0
                  ? 'Running'
                  : a.homeRole;
      if (
        target === a.homeRole &&
        !this.traveling.has(a) &&
        ['Bench', 'Rail', 'Bullpen', 'Warming up'].includes(a.activity)
      )
        continue;
      const inside = a.position.y < -0.1;
      this.task(a, target);
      a.preparation = undefined;
      a.prepared = false;
      if (slam && a === striker) {
        a.jobs = [];
        a.jobs.push({ kind: 'slam', duration: 1.25 });
        const helper = this.attendants[fielding];
        const spot = a.position
          .clone()
          .add(new V(direction(fielding) * 2.2, 0, 1.3))
          .setY(0.29);
        this.helmet = {
          owner: a,
          helper,
          spot,
          origin: a.position.clone().addScaledVector(a.facing, 1.15).setY(0.29),
          launched: this.clock + 0.54,
          picked: false,
        };
        this.dispatch(helper);
        helper.move(
          spot
            .clone()
            .add(new V(direction(fielding) * 0.7, 0, 0.42))
            .setY(0),
          16,
        );
        helper.jobs.push({ kind: 'pickup', duration: 1.05 });
        helper.move(helper.home, 14);
      }
      if (target === a.homeRole) {
        a.goHome();
        continue;
      }
      if (zone >= 0) {
        const direct = buddy && a === striker;
        if (!direct) {
          const lane = inside ? undefined : a.stairs(false);
          if (!inside) {
            a.equip('cap');
            a.wait(1.6 + 2 * a.traits.composure);
          }
          a.wait((zone === 7 ? (delayed ? 10 : 4) : 0.6) + a.traits.reaction * 1.8);
          a.equip('glove');
          a.stairs(true, lane);
        }
        if (buddy && (p === buddy || a === striker)) {
          const other = a === striker ? this.agents.get(buddy)! : striker;
          a.carryingKit = p === buddy;
          a.move(
            meeting.clone().add(new V((p === buddy ? 1 : -1) * direction(fielding) * 1.05, 0, 0)),
          );
          a.jobs.push({ kind: 'meet', partner: other });
        }
        a.move(defenseSpots[zone], zone >= 4 && zone <= 6 ? 18 : 14);
      } else {
        // Incoming hitters retrieve gear at the rack before crossing the field.
        if (!inside) a.stairs(false);
        if (coach < 0) {
          a.move(dugoutPoint(direction(batting), 23.2 * direction(batting), -depth, -1), 9);
          a.wait(0.65);
          a.equip(bag >= 0 ? 'helmet' : 'bat');
        }
        const d = direction(batting);
        a.move(dugoutPoint(d, 28 * d + 0.8, -depth, -1), 8);
        a.move(dugoutPoint(d, 28 * d + 0.8, 0, 7), 7);
        if (coach >= 0) a.move(baseCoachSpot(coach));
        else if (bag >= 0) a.move(new V(0, 0, -127.28));
        else {
          a.move(p === hitter ? deckSpot(batting) : deckSpot(batting).add(new V(d * 8, 0, 5)), 11);
          if (p !== hitter) a.prepared = true;
        }
      }
    }
    this.break = new InningBreak(
      this,
      card.map((p) => this.agents.get(p)!),
      this.agents.get(hitter)!,
      this.agents.get(next)!,
      left,
      delayed,
      game,
      this.owner,
    );
  }
  // Skip is a deliberate reconciliation to the next official roster. Ordinary
  // returns can cross a pitch boundary without holding up the next delivery.
  release(skip = false) {
    this.break?.close(skip);
    this.break = undefined;
    for (const a of this.traveling) {
      a.routine = '';
      if (!skip && !this.changing && a.job && (a.target === a.homeRole || a.target === 'Fielding'))
        continue;
      if (skip && a.job) {
        for (const job of a.jobs) if (job.kind === 'move') a.position.copy(job.goal);
        a.jobs = [];
        a.activity = a.target;
        a.carryingKit = false;
      }
      this.traveling.delete(a);
    }
    if (this.returnThrow) this.giveBall((this.returnThrow.next ?? this.returnThrow).to);
    if (this.changing)
      this.giveBall([...this.agents.values()].find((a) => a.activity === 'Pitching'));
    this.returnThrow = undefined;
    this.handled = undefined;
    this.changing = false;
    this.ready = false;
    if (skip) {
      this.looseGear.clear();
      this.ballsUsed = 0;
    }
    this.supplier = undefined;
    this.helmet = undefined;
    this.featured = undefined;
    this.leadoff = undefined;
  }
}
