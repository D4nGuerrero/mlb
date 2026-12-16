use crate::{
    physics,
    pitch::{Delivery, Matchup},
    League, Rng, Settings, Team,
};
use serde::Serialize;

#[derive(Clone, Copy, Default, Serialize, Debug, PartialEq)]
pub struct Bat {
    pub pa: u32,
    pub ab: u32,
    pub r: u32,
    pub h: u32,
    pub tb: u32,
    pub hr: u32,
    pub rbi: u32,
    pub bb: u32,
    pub k: u32,
    pub hbp: u32,
    pub sf: u32,
    pub sb: u32,
    pub cs: u32,
    pub doubles: u32,
    pub triples: u32,
    pub sh: u32,
    pub interference: u32,
}
#[derive(Clone, Copy, Default, Serialize, Debug, PartialEq)]
pub struct Arm {
    pub outs: u32,
    pub bf: u32,
    pub pitches: u32,
    pub h: u32,
    pub r: u32,
    pub er: u32,
    pub bb: u32,
    pub k: u32,
    pub hr: u32,
}
#[derive(Default, Clone, Serialize)]
pub struct TeamBox {
    pub score: u32,
    pub hits: u32,
    pub errors: u32,
    pub dp: u32,
    pub tp: u32,
    pub slams: u32,
    pub order: [usize; 9],
    pub batters: [Bat; 13],
    pub pitchers: [Arm; 13],
    pub innings: Vec<u32>,
    pub current: usize,
    pub pitcher: usize,
    entered: u32,
}

#[derive(Default, Clone, Serialize)]
pub struct Hist {
    pub mix: [u32; 8],
    pub speed: [u32; 10],
    pub ev: [u32; 10],
    pub angle: [u32; 10],
    pub batted: u32,
    pub ev_sum: f64,
    pub angle_sum: f64,
}

impl Hist {
    fn observe(&mut self, d: &Delivery) {
        self.mix[d.family] += 1;
        self.speed[(((d.mph - 70.) / 4.) as usize).min(9)] += 1;
        if let Some(f) = &d.flight {
            self.batted += 1;
            self.ev_sum += f.ev;
            self.angle_sum += f.angle;
            self.ev[(((f.ev - 50.) / 7.) as usize).min(9)] += 1;
            self.angle[(((f.angle + 30.) / 10.) as usize).min(9)] += 1;
        }
    }
}
#[derive(Clone, Copy, Serialize)]
pub struct Runner {
    pub id: usize,
    pub arm: usize,
    pub earned: bool,
}

// Trace only. Zero is the batter's box, four is home plate. Record the
// destination before an inning change clears the bases or adds a ghost runner.
#[derive(Serialize)]
pub struct BasePath {
    pub id: usize,
    pub from: usize,
    pub to: usize,
    pub out: bool,
    pub speed: f64,
}

#[derive(Serialize)]
pub struct Pickoff {
    base: usize,
    zone: usize,
    attempt: u32,
    lead: f64,
    turn: f64,
    release: f64,
    caught: f64,
    reaction: f64,
    back: f64,
    tag: f64,
    error: bool,
    chase: f64,
}

#[derive(Serialize)]
pub struct Event {
    pub inning: u32,
    pub side: usize,
    pub batter: usize,
    pub pitcher: usize,
    pub balls: u32,
    pub strikes: u32,
    pub outs: u32,
    pub runs: u32,
    pub pitch: Option<Delivery>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pickoff: Option<Pickoff>,
    pub result: &'static str,
    pub running: &'static str,
    pub changed: bool,
    pub paths: Vec<BasePath>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fielding: Option<crate::fielding::Play>,
}

#[derive(Default, Serialize)]
pub struct Game {
    pub sides: [TeamBox; 2],
    pub inning: u32,
    pub side: usize,
    pub outs: u32,
    pub balls: u32,
    pub strikes: u32,
    pub bases: [Option<Runner>; 3],
    pub done: bool,
    pub events: Vec<Event>,
    pub hist: Hist,
    pub steps: u32,
    pub pa: u32,
    pub disengagements: u32,
    virtual_outs: u32,
    start_half: bool,
    start: [usize; 2],
    bullpen: [usize; 2],
}

impl Game {
    fn new(settings: &Settings, clubs: [&Team; 2], rng: &mut Rng, season: bool) -> Self {
        let mut game = Game {
            inning: 1,
            start: settings.starters,
            ..Default::default()
        };
        for (i, side) in game.sides.iter_mut().enumerate() {
            side.order = std::array::from_fn(|k| k);
            if season {
                for reserve in 9..13 {
                    let slot = rng.index(9);
                    let regular = clubs[i].bats[side.order[slot]].usage;
                    let backup = clubs[i].bats[reserve].usage;
                    if rng.chance((backup / (regular + backup)) * 1.45) {
                        side.order[slot] = reserve;
                    }
                }
            } else {
                let first = settings.leadoff[i];
                if first < 9 {
                    side.order.swap(0, first);
                } else {
                    side.order[0] = first;
                }
            }
            side.pitcher = settings.starters[i];
            side.entered = 1;
            game.bullpen[i] = rng.index(8);
        }
        game.sides[0].innings.push(0);
        game
    }
    fn ahead(&self) -> bool {
        self.inning >= 9 && self.side == 1 && self.sides[1].score > self.sides[0].score
    }
    fn score(&mut self, runner: Runner, rbi: bool, all: bool) {
        if !all && self.ahead() {
            return;
        }
        let off = &mut self.sides[self.side];
        off.score += 1;
        *off.innings.last_mut().unwrap() += 1;
        off.batters[runner.id].r += 1;
        if rbi {
            off.batters[off.order[off.current]].rbi += 1;
        }
        let arm = &mut self.sides[1 - self.side].pitchers[runner.arm];
        arm.r += 1;
        if runner.earned && self.virtual_outs < 3 {
            arm.er += 1;
        }
    }
    fn out(&mut self) {
        self.outs += 1;
        self.virtual_outs += 1;
        let def = &mut self.sides[1 - self.side];
        def.pitchers[def.pitcher].outs += 1;
    }
    fn force(&mut self, mut runner: Runner, rbi: bool) {
        for base in &mut self.bases {
            match base.replace(runner) {
                Some(next) => runner = next,
                None => return,
            }
        }
        self.score(runner, rbi, false);
    }
    fn advance(
        &mut self,
        bases: usize,
        runner: Runner,
        team: &Team,
        cfg: &Settings,
        rng: &mut Rng,
        play: Option<&crate::fielding::Play>,
    ) -> usize {
        let mut credited = bases;
        for i in (0..3).rev() {
            if let Some(r) = self.bases[i].take() {
                let mut next = i + bases;
                let speed = team.bats[r.id].speed;
                let extra = match (i, bases) {
                    (0, 1) => 0.29,
                    (1, 1) => 0.59,
                    (0, 2) => 0.45,
                    _ => 0.,
                };
                if next < 3
                    && extra > 0.
                    && (next == 2 || self.bases[next + 1].is_none())
                    && play.map_or_else(
                        || {
                            rng.chance(
                                (extra
                                    + 0.045 * (speed - 27.)
                                    + 0.16 * (self.outs == 2) as u8 as f64)
                                    * cfg.tuning.advancement,
                            )
                        },
                        |field| field.extra[i],
                    )
                {
                    next += 1;
                }
                if next >= 3 {
                    self.score(r, true, bases == 4);
                    if self.ahead() && bases < 4 {
                        credited = credited.min(3 - i);
                        break;
                    }
                } else {
                    self.bases[next] = Some(r);
                }
            }
        }
        if bases == 4 {
            self.score(runner, true, true);
        } else if !self.ahead() {
            self.bases[bases - 1] = Some(runner);
        }
        credited
    }
    fn end_half(&mut self) {
        self.balls = 0;
        self.strikes = 0;
        self.bases = [None; 3];
        if self.inning >= 9
            && (self.sides[1].score > self.sides[0].score
                || (self.side == 1 && self.sides[0].score > self.sides[1].score))
        {
            self.done = true;
            return;
        }
        if self.side == 1 {
            self.inning += 1;
        }
        self.side = 1 - self.side;
        self.start_half = true;
        self.sides[self.side].innings.push(0);
        self.outs = 0;
        self.virtual_outs = 0;
    }
    fn change_pitcher(&mut self, cfg: &Settings) -> bool {
        let def = &mut self.sides[1 - self.side];
        let arm = def.pitchers[def.pitcher];
        // An inning boundary can release a pitcher before his third batter.
        let between_innings = self.outs == 0 && def.entered < self.inning;
        if self.balls + self.strikes > 0 || arm.bf == 0 || (arm.bf < 3 && !between_innings) {
            return false;
        }
        let threshold = if def.pitcher == self.start[1 - self.side] {
            cfg.hook.saturating_sub(arm.r.saturating_sub(3) * 7)
        } else {
            20
        };
        if arm.pitches < threshold && !(between_innings && arm.pitches + 9 >= threshold) {
            return false;
        }
        for _ in 0..8 {
            let ptr = &mut self.bullpen[1 - self.side];
            let candidate = 5 + *ptr;
            *ptr = (*ptr + 1) % 8;
            if def.pitchers[candidate].bf == 0
                && def.pitchers[candidate].pitches == 0
                && candidate != def.pitcher
            {
                def.pitcher = candidate;
                def.entered = self.inning;
                return true;
            }
        }
        false
    }

    // The live defense has already selected a target and timed each force.
    // Do not reroll a double play or sacrifice at the scoring stage.
    fn field_out(&mut self, call: &str, runner: Runner) {
        self.out();
        if call == "Out at home" {
            self.bases[2] = None;
            self.out();
            self.sides[1 - self.side].dp += 1;
        } else if call == "Sacrifice fly" {
            let tag = self.bases[2].take().unwrap();
            self.score(tag, true, false);
        } else if matches!(call, "Double play" | "Fielder’s choice") {
            self.bases[0] = None;
            if call == "Double play" {
                self.out();
                self.sides[1 - self.side].dp += 1;
            } else {
                self.bases[0] = Some(runner);
            }
            if self.outs < 3 {
                if let Some(r) = self.bases[2].take() {
                    self.score(r, false, false);
                }
                self.bases[2] = self.bases[1].take();
            }
        } else if self.outs < 3 && matches!(call, "Groundout" | "Sacrifice bunt") {
            // A throw to first leaves runners free to advance on the ground.
            self.move_one();
        }
    }

    fn on_out(
        &mut self,
        call: &'static str,
        runner: Runner,
        team: &Team,
        rng: &mut Rng,
        depth: f64,
    ) -> &'static str {
        let speed = team.bats[runner.id].speed;
        let mut result = call;
        if self.outs < 2 && self.bases[0].is_some() && call == "Groundout" {
            if self.outs == 0 && self.bases[1].is_some() && rng.chance(0.002) {
                self.out();
                self.out();
                self.out();
                self.sides[1 - self.side].tp += 1;
                return "Triple play";
            }
            if rng.chance(0.52 - (speed - 27.) * 0.032) {
                self.bases[0] = None;
                self.out();
                self.out();
                self.sides[1 - self.side].dp += 1;
                if self.outs < 3 {
                    if let Some(r) = self.bases[2].take() {
                        self.score(r, false, false);
                    }
                    self.bases[2] = self.bases[1].take();
                }
                return "Double play";
            }
            if rng.chance(0.53) {
                let forced = if self.bases[1].is_none() {
                    0
                } else if self.bases[2].is_none() {
                    1
                } else {
                    2
                };
                self.bases[forced] = None;
                self.force(runner, false);
                self.out();
                return "Fielder’s choice";
            }
        }
        self.out();
        if self.outs == 3 {
            return call;
        }
        if call == "Groundout" || call == "Sacrifice bunt" {
            for i in (0..3).rev() {
                if self.bases[i].is_none() {
                    continue;
                }
                if i == 2 {
                    if rng.chance(if call == "Sacrifice bunt" { 0.8 } else { 0.39 }) {
                        let r = self.bases[2].take().unwrap();
                        self.score(r, true, false);
                    }
                } else if self.bases[i + 1].is_none()
                    && (call == "Sacrifice bunt" || rng.chance(0.63))
                {
                    self.bases[i + 1] = self.bases[i].take();
                }
            }
        } else if call == "Flyout" || call == "Lineout" {
            if let Some(r) = self.bases[2] {
                let chance = (depth - 170.) / 145. + (team.bats[r.id].speed - 27.) * 0.045;
                if rng.chance(chance) {
                    self.bases[2] = None;
                    self.score(r, true, false);
                    result = "Sacrifice fly";
                }
            }
            if self.bases[2].is_none() && depth > 270. && rng.chance(0.25) {
                self.bases[2] = self.bases[1].take();
            }
        }
        result
    }

    fn count_pitch(&mut self, call: &'static str) -> (&'static str, bool) {
        match call {
            "Ball" | "Automatic ball" => {
                self.balls += 1;
                if self.balls == 4 {
                    return ("Walk", true);
                }
            }
            "Foul" => self.strikes = (self.strikes + 1).min(2),
            "Called strike" | "Swinging strike" | "Automatic strike" => {
                self.strikes += 1;
                if self.strikes == 3 {
                    return ("Strikeout", true);
                }
            }
            "Hit by pitch" | "Catcher interference" => return (call, true),
            _ => unreachable!(),
        }
        (call, false)
    }

    fn base_paths(
        &self,
        before: [Option<Runner>; 3],
        team: &Team,
        batter: usize,
        result: &str,
        running: &str,
        live: bool,
    ) -> Vec<BasePath> {
        let mut paths = Vec::new();
        let mut add = |id: usize, from, to, out| {
            paths.push(BasePath {
                id,
                from,
                to,
                out,
                speed: team.bats[id].speed,
            })
        };
        for (i, entry) in before.into_iter().enumerate() {
            let Some(r) = entry else { continue };
            let from = i + 1;
            let base = self
                .bases
                .iter()
                .position(|b| b.is_some_and(|b| b.id == r.id));
            let out = (result == "Triple play" && from <= 2)
                || (result == "Out at home" && from == 3)
                || (from == 1 && result == "Double play")
                || (result == "Pickoff" && base.is_none())
                || (from == 1 && running == "Caught stealing")
                || (result == "Fielder’s choice" && if live { from == 1 } else { base.is_none() });
            let to = if out {
                if result == "Pickoff" {
                    from
                } else {
                    from + 1
                }
            } else {
                base.map_or(4, |i| i + 1)
            };
            add(r.id, from, to, out);
        }
        let to = match result {
            "Single"
            | "Walk"
            | "Intentional walk"
            | "Hit by pitch"
            | "Reached on error"
            | "Catcher interference"
            | "Fielder’s choice" => 1,
            "Double" => 2,
            "Triple" => 3,
            "Home run" => 4,
            _ if running == "Uncaught third strike" => 1,
            _ => 0,
        };
        if to > 0 {
            add(batter, 0, to, false);
        }
        paths
    }

    fn check_runner(
        &self, offense: &Team, defense: &Team, arm: &crate::Pitcher, rng: &mut Rng,
    ) -> Option<Pickoff> {
        // One decision per pre-pitch set. A third throw risks a balk.
        if self.disengagements >= 3 || self.bases.iter().all(Option::is_none) { return None; }
        let mut target = None;
        let mut risk = rng.unit();
        for (i, runner) in self.bases.iter().enumerate() {
            let Some(r) = runner else { continue };
            let bat = &offense.bats[r.id];
            let threat = (bat.speed / 27. + 4. * bat.steal).clamp(0.7, 1.8);
            risk -= [0.029, 0.012, 0.003][i] * threat * [1., 0.54, 0.045][self.disengagements.min(2) as usize];
            if risk < 0. {
                target = Some((i, bat));
                break;
            }
        }
        let (i, bat) = target?;
        let lead = [9., 11., 6.][i] + 2.4 * rng.unit() + 0.15 * (bat.speed - 27.);
        let turn = 1.55 + 1.35 * rng.unit();
        let facing = (i == 0 && arm.left) || (i == 2 && !arm.left);
        let release = turn + if facing { 0.39 } else { 0.48 } + 0.17 * rng.unit();
        let mph = (arm.arsenal.iter().map(|p| p.speed).fold(0., f64::max) - 18. + 10. * rng.unit()).clamp(65., 94.);
        let distance = if i == 1 { 90. * 2_f64.sqrt() - 60.5 } else { (90. / 2_f64.sqrt()).hypot(90. / 2_f64.sqrt() - 60.5) };
        let caught = release + (distance - 3.) / (mph * 22. / 15.);
        let error = rng.chance(0.014 * defense.errors);
        // A runner breaking early can get trapped between the bag and the covering infielder.
        let trapped = i < 2 && self.bases[i + 1].is_none() && !error && rng.chance(0.022);
        let reaction = turn + 0.17 + 0.23 * rng.unit() + if facing { 0.07 } else { 0. };
        let speed = bat.speed.clamp(21., 31.);
        let back = reaction + (lead - 2.4) / (speed * 0.62) + 0.27 + if trapped { 1.8 } else { 0. };
        let mut tag = caught + 0.11 + 0.15 * rng.unit();
        let mut chase = 0.;
        if trapped {
            // Solve the meeting point after the runner checks up and reverses direction.
            let turn_at = caught + 0.62;
            let defender = 16. + 4. * rng.unit();
            let gap = lead + 12. - defender * (turn_at - tag);
            tag = turn_at + gap / (defender + speed * 0.66);
            chase = lead + 12. - speed * 0.66 * (tag - turn_at);
        }
        Some(Pickoff { base: i + 1, zone: [3, 1, 0][i], attempt: self.disengagements + 1,
            lead, turn, release, caught, reaction, back, tag, error, chase })
    }

    fn step(
        &mut self,
        league: &League,
        clubs: [&Team; 2],
        cfg: &Settings,
        rng: &mut Rng,
        trace: bool,
        input: Option<&crate::contact::Command>,
    ) {
        let i = self.side;
        let j = 1 - i;
        let team = clubs[i];
        let changed = self.change_pitcher(cfg);
        if changed && self.start_half {
            if let Some(r) = &mut self.bases[1] {
                r.arm = self.sides[j].pitcher;
            }
        }
        self.start_half = false;
        let a = self.sides[j].pitcher;
        let b = self.sides[i].order[self.sides[i].current];
        let bat = &team.bats[b];
        let arm = &clubs[j].arms[a];
        let before = self.sides[i].score;
        let bases_before = self.bases;
        let runner = Runner {
            id: b,
            arm: a,
            earned: true,
        };
        let load = self.sides[j].pitchers[a].pitches as f64;
        let threshold = if a == self.start[j] { 70. } else { 14. };
        let fatigue = ((load - threshold) / 30.).clamp(0., 2.);
        let fresh = self.balls + self.strikes == 0;
        let close = before.abs_diff(self.sides[j].score) <= 2;
        let open = self.bases[0].is_none();
        let risp = self.bases[1].is_some() || self.bases[2].is_some();
        let intentional = fresh
            && close
            && open
            && risp
            && self.outs < 3
            && rng.chance(
                0.012 + 0.012 * bat.power.max(0.) + if self.inning >= 9 { 0.14 } else { 0. },
            );
        let mut pitch = None;
        let mut fielding = None;
        let mut pickoff = None;
        let result;
        let mut running = "";
        let single_pa;
        let eligible_on_drop = open || self.outs == 2;
        // Exclude announced walks from the 2023 automatic-ball count.
        let clock = rng.unit() * 375309.;
        if intentional {
            result = "Intentional walk";
            single_pa = true;
        } else if clock < 1170. {
            let call = if clock < 1007. {
                "Automatic ball"
            } else {
                "Automatic strike"
            };
            (result, single_pa) = self.count_pitch(call);
            if single_pa {
                running = call;
            }
        } else if let Some(check) = self.check_runner(team, clubs[j], arm, rng) {
            self.disengagements += 1;
            if check.error {
                self.sides[j].errors += 1;
                for r in self.bases.iter_mut().flatten() {
                    r.earned = false;
                }
                self.move_one();
                result = "Pickoff error";
            } else if check.tag < check.back {
                self.bases[check.base - 1] = None;
                self.out();
                result = "Pickoff";
            } else if self.disengagements > 2 {
                self.move_one();
                result = "Balk";
            } else {
                result = "Pickoff safe";
            }
            pickoff = Some(check);
            single_pa = false;
        } else if (!open || risp) && rng.chance(0.00066) {
            result = "Balk";
            single_pa = false;
            self.move_one();
        } else {
            let bunt = self.outs == 0
                && (!open || risp)
                && self.bases[2].is_none()
                && close
                && self.inning >= 6
                && self.strikes < 2
                && rng.chance(if self.inning >= 10 { 0.42 } else { 0.13 });
            let bunt = bunt && input.is_none();
            let park = &league.teams[cfg.park.unwrap_or(cfg.teams[1])];
            let mut d = Matchup {
                league,
                cfg,
                arm,
                bat,
                park,
                count: (self.balls * 3 + self.strikes) as usize,
                fatigue,
                home: i == 1,
            }
            .pitch(rng, trace || cfg.live_defense, input);
            // A live pitch stops here. The follow-up request replays the same
            // random stream through release with a committed swing (or take).
            if input.is_some_and(|cmd| cmd.probe) {
                self.events.push(Event {
                    inning: self.inning,
                    side: i,
                    batter: b,
                    pitcher: a,
                    changed,
                    balls: self.balls,
                    strikes: self.strikes,
                    outs: self.outs,
                    runs: 0,
                    pitch: Some(d),
                    pickoff: None,
                    result: "In flight",
                    running: "",
                    paths: Vec::new(),
                    fielding: None,
                });
                self.steps += 1;
                return;
            }
            if bunt && d.call == "In play" {
                d.flight = Some(physics::flight(
                    32. + rng.unit() * 22.,
                    -12. + rng.unit() * 18.,
                    rng.unit() * 84. - 42.,
                    park,
                    cfg,
                    trace || cfg.live_defense,
                ));
            }
            if input.is_none() && rng.chance(96. / 717945.) {
                d.call = "Catcher interference";
                d.flight = None;
            }
            self.sides[j].pitchers[a].pitches += 1;
            self.hist.observe(&d);
            match d.call {
                "In play" => {
                    single_pa = true;
                    let f = d.flight.as_ref().unwrap();
                    let infield_fly = !bunt
                        && self.outs < 2
                        && !open
                        && self.bases[1].is_some()
                        && f.angle > 35.
                        && f.distance < 150.;
                    let (call, bases) = if cfg.live_defense && !f.homer {
                        let speeds = bases_before.map(|r| r.map(|v| team.bats[v.id].speed));
                        let (call, bases, mut play) = crate::fielding::resolve(
                            &d, clubs[j], cfg, bat.speed, speeds, self.outs, rng,
                        );
                        if infield_fly {
                            play.throws.clear();
                            play.solo = false;
                            play.call = play.pickup;
                        }
                        fielding = Some(play);
                        (
                            if infield_fly {
                                "Infield fly"
                            } else if bunt && call == "Groundout" {
                                "Sacrifice bunt"
                            } else {
                                call
                            },
                            if infield_fly { 0 } else { bases },
                        )
                    } else if infield_fly {
                        ("Infield fly", 0)
                    } else if bunt && rng.chance(0.78) {
                        ("Sacrifice bunt", 0)
                    } else {
                        physics::resolve(f, league, clubs[j], cfg, bat.speed, rng)
                    };
                    if bases > 0 {
                        if bases == 4 && self.bases.iter().all(Option::is_some) {
                            self.sides[i].slams += 1;
                        }
                        let total = self.advance(bases, runner, team, cfg, rng, fielding.as_ref());
                        result = ["", "Single", "Double", "Triple", "Home run"][total];
                        let line = &mut self.sides[i].batters[b];
                        line.h += 1;
                        line.tb += total as u32;
                        line.hr += (total == 4) as u32;
                        line.triples += (total == 3) as u32;
                        line.doubles += (total == 2) as u32;
                        self.sides[i].hits += 1;
                        self.sides[j].pitchers[a].h += 1;
                        self.sides[j].pitchers[a].hr += (total == 4) as u32;
                    } else if call == "Reached on error" {
                        self.sides[j].errors += 1;
                        self.virtual_outs += 1;
                        self.force(
                            Runner {
                                earned: false,
                                ..runner
                            },
                            false,
                        );
                        result = call;
                    } else {
                        if fielding.is_some() {
                            self.field_out(call, runner);
                            result = call;
                        } else {
                            result = self.on_out(call, runner, team, rng, f.distance);
                        }
                    }
                }
                call => (result, single_pa) = self.count_pitch(call),
            }
            if !single_pa
                && d.call == "Ball"
                && d.z < 1.0
                && self.bases.iter().any(Option::is_some)
                && rng.chance(0.12)
            {
                self.move_one();
                running = "Wild pitch";
            } else if (!single_pa || result == "Strikeout")
                && d.call != "Foul"
                && self.bases[1].is_none()
                && !(result == "Strikeout" && self.outs == 2)
            {
                if let Some(r) = self.bases[0] {
                    let base_runner = &team.bats[r.id];
                    let attempt = base_runner.steal * 1.8 * cfg.aggression * cfg.tuning.steals;
                    if rng.chance(attempt) {
                        self.bases[0] = None;
                        if rng.chance(
                            (0.76 + 0.052 * (base_runner.speed - 27.)
                                - 0.045 * (arm.left as u8 as f64))
                                .clamp(0.4, 0.95),
                        ) {
                            self.bases[1] = Some(r);
                            self.sides[i].batters[r.id].sb += 1;
                            running = "Stole second";
                        } else {
                            self.sides[i].batters[r.id].cs += 1;
                            self.out();
                            if result == "Strikeout" {
                                self.sides[j].dp += 1;
                            }
                            running = "Caught stealing";
                        }
                    }
                }
            }
            pitch = Some(d);
        }
        if single_pa {
            self.pa += 1;
            self.sides[i].batters[b].pa += 1;
            self.sides[j].pitchers[a].bf += 1;
            match result {
                "Walk" | "Intentional walk" => {
                    self.sides[i].batters[b].bb += 1;
                    self.sides[j].pitchers[a].bb += 1;
                    self.force(runner, true);
                }
                "Hit by pitch" => {
                    self.sides[i].batters[b].hbp += 1;
                    self.force(runner, true);
                }
                "Sacrifice fly" => self.sides[i].batters[b].sf += 1,
                "Catcher interference" => {
                    self.sides[i].batters[b].interference += 1;
                    self.sides[j].errors += 1;
                    self.force(
                        Runner {
                            earned: false,
                            ..runner
                        },
                        true,
                    );
                }
                "Sacrifice bunt" => self.sides[i].batters[b].sh += 1,
                _ => {
                    self.sides[i].batters[b].ab += 1;
                    if result == "Strikeout" {
                        self.sides[i].batters[b].k += 1;
                        self.sides[j].pitchers[a].k += 1;
                        if eligible_on_drop
                            && pitch
                                .as_ref()
                                .is_some_and(|p| p.z < 1.2 && p.call == "Swinging strike")
                            && rng.chance(0.065)
                        {
                            self.force(runner, false);
                            running = "Uncaught third strike";
                        } else {
                            self.out();
                        }
                    }
                }
            }
            self.sides[i].current = (self.sides[i].current + 1) % 9;
        }
        if single_pa || self.outs == 3 || self.sides[i].score > before ||
            bases_before.iter().enumerate().any(|(i, r)| r.is_some_and(|old|
                self.bases.iter().skip(i + 1).flatten().any(|new| old.id == new.id))) {
            self.disengagements = 0;
        }
        self.steps += 1;
        if trace {
            let mut paths =
                self.base_paths(bases_before, team, b, result, running, fielding.is_some());
            if fielding.as_ref().is_some_and(|play| !play.air)
                && matches!(result, "Groundout" | "Double play" | "Sacrifice bunt")
            {
                paths.push(BasePath {
                    id: b,
                    from: 0,
                    to: 1,
                    out: true,
                    speed: bat.speed,
                });
            }
            self.events.push(Event {
                inning: self.inning,
                side: i,
                batter: b,
                pitcher: a,
                balls: self.balls,
                strikes: self.strikes,
                outs: self.outs,
                runs: self.sides[i].score - before,
                pitch,
                pickoff,
                result,
                running,
                changed,
                paths,
                fielding,
            });
        }
        if single_pa {
            self.balls = 0;
            self.strikes = 0;
        }
        if self.ahead() {
            self.done = true;
        } else if self.outs == 3 {
            self.end_half();
            if !self.done && self.inning >= 10 && cfg.extras_runner {
                let off = &self.sides[self.side];
                self.bases[1] = Some(Runner {
                    id: off.order[(off.current + 8) % 9],
                    arm: self.sides[1 - self.side].pitcher,
                    earned: false,
                });
            }
        }
    }

    fn move_one(&mut self) {
        if let Some(r) = self.bases[2].take() {
            self.score(r, false, false);
        }
        self.bases[2] = self.bases[1].take();
        self.bases[1] = self.bases[0].take();
    }
}

pub fn play(
    league: &League,
    cfg: &Settings,
    seed: u64,
    season: bool,
    trace: bool,
    (steps, pa): (u32, u32),
    inputs: &[crate::contact::Command],
) -> Game {
    let mut rng = Rng(seed);
    let clubs = cfg.teams.map(|idx| &league.teams[idx]);
    let mut game = Game::new(cfg, clubs, &mut rng, season);
    if inputs.first().and_then(|cmd| cmd.lab.as_ref()).is_some_and(|hit| hit.side == 1) {
        game.side = 1;
        game.sides[1].innings.push(0);
    }
    while !game.done && game.steps < steps && game.pa < pa {
        let input = inputs
            .binary_search_by_key(&(game.steps + 1), |cmd| cmd.step)
            .ok()
            .map(|i| &inputs[i]);
        game.step(league, clubs, cfg, &mut rng, trace, input);
    }
    game
}

#[cfg(test)]
mod rules {
    use super::*;
    fn bottom_ninth() -> Game {
        let mut g = Game {
            inning: 9,
            side: 1,
            ..Default::default()
        };
        g.sides[1].innings = vec![0; 9];
        g
    }
    fn runner(id: usize) -> Runner {
        Runner {
            id,
            arm: 0,
            earned: true,
        }
    }
    #[test]
    fn forced_walk_and_walkoff() {
        let mut g = bottom_ninth();
        g.bases = [None, Some(runner(3)), Some(runner(4))];
        g.force(runner(1), true);
        assert!(!g.ahead());
        g.force(runner(2), true);
        assert!(g.ahead());
        assert_eq!(g.sides[1].batters[4].r, 1);
        assert_eq!(g.bases[2].unwrap().id, 3);
    }
    #[test]
    fn walkoff_homer_counts_every_run() {
        let mut g = bottom_ninth();
        g.bases = [
            Some(runner(1)),
            Some(Runner {
                earned: false,
                ..runner(2)
            }),
            Some(runner(3)),
        ];
        g.advance(
            4,
            runner(0),
            &crate::league().teams[1],
            &Settings::default(),
            &mut Rng(3),
            None,
        );
        assert_eq!(g.sides[1].score, 4);
        assert_eq!(g.sides[0].pitchers[0].er, 3);
        assert_eq!(g.sides[1].batters[0].rbi, 4);
    }
    #[test]
    fn skip_last_half_and_continue_ties() {
        let mut g = bottom_ninth();
        g.side = 0;
        g.sides[1].score = 2;
        g.end_half();
        assert!(g.done);
        let mut tied = bottom_ninth();
        tied.end_half();
        assert!(!tied.done);
        assert_eq!((tied.inning, tied.side), (10, 0));
    }
    #[test]
    fn three_batter_minimum_and_end_of_inning_exception() {
        let mut g = bottom_ninth();
        g.sides[0].entered = 9;
        g.sides[0].pitchers[0].bf = 2;
        g.sides[0].pitchers[0].pitches = 99;
        g.outs = 1;
        assert!(!g.change_pitcher(&Settings::default()));
        g.outs = 0;
        assert!(!g.change_pitcher(&Settings::default()));
        g.inning = 10;
        assert!(g.change_pitcher(&Settings::default()));
    }
    #[test]
    fn two_strike_foul_and_clock_penalties() {
        let mut g = bottom_ninth();
        g.strikes = 2;
        assert_eq!(g.count_pitch("Foul"), ("Foul", false));
        assert_eq!(g.strikes, 2);
        assert_eq!(g.count_pitch("Automatic strike"), ("Strikeout", true));
        g.balls = 3;
        assert_eq!(g.count_pitch("Automatic ball"), ("Walk", true));
    }
}
