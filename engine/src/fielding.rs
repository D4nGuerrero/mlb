//! Live games. Feet and seconds from plate crossing, +X toward first, -Z toward center.
//! Keep all decisions here so skipping or replaying a frame cannot change a call.
use crate::{pitch::Delivery, Rng, Settings, Team};
use serde::Serialize;

type Point = [f64; 2];
const D: f64 = 90. * std::f64::consts::FRAC_1_SQRT_2;
const BAGS: [Point; 5] = [[0., 0.], [D, -D], [0., -2. * D], [-D, -D], [0., 0.]];
// 3B, SS, 2B, 1B, LF, CF, RF, C, P. Position profiles, not measured player ratings.
const ALIGNMENT: [(f64, f64, f64); 9] = [
    (-36., 103., 26.),
    (-13., 131., 28.),
    (13., 131., 27.),
    (36., 103., 25.),
    (-28., 289., 28.),
    (0., 321., 29.),
    (28., 289., 28.),
    (0., -4.6, 23.),
    (0., 54., 23.),
];
fn distance(a: Point, b: Point) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}
fn along(a: Point, b: Point, u: f64) -> Point {
    [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])]
}

#[derive(Serialize, Clone, Debug)]
pub struct Throw {
    pub zone: usize,
    pub bag: usize, // 0 = cutoff
    pub spot: Point,
    pub release: f64,
    pub caught: f64,
}

#[derive(Serialize, Debug)]
pub struct Play {
    pub starts: [Point; 9],
    pub zone: usize,
    pub reaction: f64,
    pub set: f64,
    pub pickup: f64,
    pub style: &'static str,
    pub air: bool,
    pub path: Vec<[f64; 4]>, // t,x,y,z, through first possession
    pub throws: Vec<Throw>,
    pub solo: bool,
    // Seconds from plate crossing to the pitcher's foot on first.
    pub cover_first: Option<f64>,
    pub call: f64,
    pub first: f64,
    pub bobble: bool,
    #[serde(skip)]
    exchange: f64,
    #[serde(skip)]
    arm: f64,
    #[serde(skip)]
    pub extra: [bool; 3],
}

impl Play {
    fn spot(&self) -> Point {
        let [_, x, _, z] = *self.path.last().unwrap();
        [x, z]
    }
    // Arm speed is effective across the throw. The receiving infielder
    // needs time to cover the bag, even on a very hard one-hopper.
    fn send(&mut self, zone: usize, bag: usize, spot: Point) -> f64 {
        let (from, ready) =
            self.throws
                .last()
                .map_or((self.spot(), self.pickup + self.exchange), |prev| {
                    (
                        prev.spot,
                        prev.caught + if prev.bag == 2 { 0.48 } else { 0.62 },
                    )
                });
        let range = distance(from, spot);
        let flip = zone == 8 && range < 42.;
        let ready = if flip && self.throws.is_empty() {
            // A short underhand feed omits the full throwing-arm windup.
            ready - 0.16
        } else {
            ready
        };
        let arm = if flip { 54. } else { self.arm };
        let flight = (range / (arm - (range - 110.).max(0.) * 0.09)).max(0.19);
        let cover = if zone == 8 {
            self.cover_first.expect("pitcher is covering first")
        } else if zone == 7 {
            0.
        } else {
            0.71 + distance(self.starts[zone], spot) / 26.
        };
        let caught = (ready + flight).max(cover);
        self.throws.push(Throw {
            zone,
            bag,
            spot,
            release: caught - flight,
            caught,
        });
        caught
    }
    fn relay(&mut self, bag: usize) -> f64 {
        self.throws.clear();
        let target = BAGS[bag];
        let zone = match bag {
            2 => {
                if self.zone == 4 {
                    2
                } else {
                    1
                }
            }
            3 => 0,
            _ => 7,
        };
        let range = distance(self.spot(), target);
        if range > 195. {
            let cut = if zone == 1 || (zone != 2 && self.spot()[0] > 0.) {
                2
            } else {
                1
            };
            let spot = along(target, self.spot(), (0.44 * range).clamp(76., 155.) / range);
            self.send(cut, 0, spot);
        }
        self.send(zone, bag, target)
    }
}

// Same acceleration, lead, run-through and slide as baserunning.ts.
fn touch(speed: f64, from: usize, to: usize) -> f64 {
    let lead = if from == 0 {
        0.
    } else if from == 3 {
        6.
    } else {
        8.
    };
    let start = if from == 0 { 0.275 + 0.68 } else { 0.14 + 0.47 };
    let speed = speed.clamp(21., 31.);
    let brake = match to {
        2 | 3 => 0.24,
        4 => 0.41 + 6. / speed - (12. * 0.82 / speed).sqrt(),
        _ => 0.,
    };
    start + (90. * (to - from) as f64 - lead) / speed + brake
}

fn intercept(d: &Delivery, def: &Team, cfg: &Settings, rng: &mut Rng) -> Play {
    let f = d.flight.as_ref().unwrap();
    let [x0, y0, z0] = d
        .impact
        .as_ref()
        .map_or([d.x, d.z.max(0.12), 0.], |impact| impact.point);
    let offset = d.impact.as_ref().map_or(0., |hit| hit.time);
    let (sin, cos) = f.spray.to_radians().sin_cos();
    let starts = ALIGNMENT.map(|(angle, depth, _)| {
        let a = (angle + if depth > 60. { cfg.shift } else { 0. }).to_radians();
        [a.sin() * depth, -a.cos() * depth]
    });
    let reads = ALIGNMENT.map(|(_, depth, speed)| {
        let reaction = if depth < 60. {
            0.69
        } else if depth > 200. {
            0.55
        } else {
            0.24
        };
        (
            reaction + 0.16 * rng.unit(),
            speed * (0.85 + 0.13 * rng.unit() + def.defense * 1.6),
        )
    });
    let mut path = vec![[offset, x0, y0, z0]];
    // First bounce loses horizontal energy with incidence angle. Rolling
    // resistance eventually stops a dribbler. A carom is always a live hit.
    let theta = f.angle.to_radians();
    let roll = (f.ev * 1.46667 * theta.cos()).max(0.) * (0.72 - 0.56 * theta.sin().abs());
    let mut wall = None;
    let mut next = 0.04;
    let mut bobble = None;
    loop {
        // Do not step across the last playable instant on a descending ball.
        let t = if next >= f.hang && next - 0.04 < f.hang - 0.002 {
            f.hang - 0.002
        } else {
            next
        };
        next += 0.04;
        let airborne = t < f.hang;
        let (mut r, mut y) = if airborne {
            let i = ((t / 0.16) as usize).min(f.path.len() - 2);
            let start = i as f64 * 0.16;
            let u = (t - start) / (f.hang - start).min(0.16).max(1e-8);
            let [r, y] = along(f.path[i], f.path[i + 1], u);
            (r, y + (y0 - f.path[0][1]) * (1. - t / f.hang))
        } else {
            let s = t - f.hang;
            let run = s.min(roll / 11.);
            let hop = (s * 9.6).sin().abs() * (-1.9 * s).exp();
            (
                f.distance + run * (roll - 5.5 * run),
                0.12 + hop * (1.1 + 2.4 * theta.sin().abs()),
            )
        };
        if r >= f.fence || wall.is_some() {
            let (when, height) = *wall.get_or_insert((t, y));
            let s = t - when;
            r = f.fence - 0.3 - 32. * (1. - (-1.4 * s).exp());
            y = (height - 16.087 * s * s).max(0.12);
        }
        let spot = [x0 + r * sin, z0 - r * cos];
        let air = airborne && wall.is_none();
        let sample = [t + offset, spot[0], y.max(0.12), spot[1]];
        if t + offset - path.last().unwrap()[0] >= 0.079 {
            path.push(sample);
        }
        if y > 9.2 || t < 0.22 || bobble.is_some_and(|until| t < until) {
            continue;
        }
        let mut best = None;
        for (zone, &(read, speed)) in reads.iter().enumerate() {
            // Even a ball straight at the glove needs a first move. A
            // full lateral extension takes longer than a standing stop.
            if t < read + 0.11 {
                continue;
            }
            let time = t - read;
            let ramp: f64 = if (4..7).contains(&zone) { 1.18 } else { 0.96 };
            let run = speed
                * if time < ramp {
                    time * time / (2. * ramp)
                } else {
                    time - ramp / 2.
                };
            let gap = distance(starts[zone], spot);
            let wall_catch = air && f.fence - r < 11. && y > 4.;
            let reach = if y > 7. {
                if wall_catch {
                    1.6
                } else {
                    1.1
                }
            } else if y > 3.5 {
                2.2
            } else {
                4.8
            };
            let margin = gap - run;
            if margin > 2.15 && time < 0.26 {
                continue;
            }
            if margin > reach || (y > 8.4 && !wall_catch) {
                continue;
            }
            // Prefer an upright pickup if the ball will still be reachable
            // a step later. Reserve the extra reach for a passing ball.
            if margin > 2.15 && !air {
                let ahead = if wall.is_some() {
                    0.
                } else {
                    (roll - 11. * (t - f.hang)).max(0.) * 0.14
                };
                let future = [spot[0] + ahead * sin, spot[1] - ahead * cos];
                if distance(starts[zone], future) <= run + speed * 0.14 + 2.15 {
                    continue;
                }
            }
            // Once multiple players can settle under a fly, prefer the
            // shortest route. Otherwise a fast infielder can claim a routine
            // outfield popup simply because it stays up a long time.
            let settled = air && margin < -12.;
            let priority = (!settled, if settled { gap } else { margin });
            if best.is_none_or(|(_, _, _, cost)| priority < cost) {
                best = Some((zone, margin, wall_catch, priority));
            }
        }
        let Some((zone, margin, wall_catch, _)) = best else {
            continue;
        };
        // Select the best route before waiting for a high fly to drop.
        // Otherwise a late infielder can steal the play from a set outfielder.
        if air && y > 5.6 && f.hang > 3. && margin < -9. && f.fence - r > 14. {
            continue;
        }
        let stretch = margin > 2.15;
        if bobble.is_none()
            && !(air && margin < -12.)
            && rng.chance(
                def.errors
                    * if stretch {
                        0.068
                    } else if air {
                        0.007
                    } else {
                        0.024
                    },
            )
        {
            bobble = Some(t + 0.7);
            continue;
        }
        let style = if wall_catch {
            "wall"
        } else if stretch && air {
            "dive"
        } else if stretch {
            "slide"
        } else if air {
            "catch"
        } else {
            "scoop"
        };
        if path.last().unwrap()[0] != sample[0] {
            path.push(sample);
        }
        let pickup = t + offset;
        let (read, speed) = reads[zone];
        let set = if air && !stretch {
            // Run the route first and wait under a long fly. Do not spread a
            // short jog over the entire hang time.
            (offset + read + 0.77 + distance(starts[zone], spot) / speed).min(pickup)
        } else {
            pickup
        };
        return Play {
            starts,
            zone,
            reaction: reads[zone].0 + offset,
            set,
            pickup,
            style,
            air,
            path,
            throws: vec![],
            solo: false,
            cover_first: None,
            call: pickup,
            first: 0.,
            extra: [false; 3],
            bobble: bobble.is_some(),
            exchange: (if (4..7).contains(&zone) { 0.86 } else { 0.66 })
                + 0.26 * rng.unit()
                + if bobble.is_some() { 0.5 } else { 0. }
                + if wall.is_some() { 0.38 } else { 0. }
                + match style {
                    "dive" => 1.12,
                    "slide" => 0.74,
                    "wall" => 0.4,
                    _ => 0.,
                },
            arm: 111. + 18. * rng.unit(),
        };
    }
}

// A candidate out must beat the runner to the same base. No clock is
// moved to fit an already selected result.
pub fn resolve(
    d: &Delivery,
    def: &Team,
    cfg: &Settings,
    speed: f64,
    runners: [Option<f64>; 3],
    outs: u32,
    rng: &mut Rng,
) -> (&'static str, usize, Play) {
    let mut p = intercept(d, def, cfg, rng);
    p.first = touch(speed, 0, 1);
    if p.air {
        let call = if d.flight.as_ref().unwrap().angle < 22. {
            "Lineout"
        } else {
            "Flyout"
        };
        if outs < 2 && (4..7).contains(&p.zone) {
            if let Some(s) = runners[2] {
                let tag = p.pickup + 0.71 + 90. / s.clamp(21., 31.);
                let home = p.relay(4) + 0.16;
                if home > tag - 0.13 {
                    p.call = home.max(tag);
                    return (
                        if home < tag {
                            "Out at home"
                        } else {
                            "Sacrifice fly"
                        },
                        0,
                        p,
                    );
                }
                p.throws.clear();
            }
        }
        return (call, 0, p);
    }
    // Read a right-side grounder out of the delivery. Allow for planting,
    // accelerating and bending the run up the line on the fair side.
    if p.zone != 8 && p.spot()[0] > 0. && (p.zone < 4 || p.zone == 7) {
        let turn = [D - 11., -D + 8.];
        let run = distance(p.starts[8], turn) + distance(turn, BAGS[1]);
        p.cover_first = Some(p.path[0][0] + 0.24 + 0.56 + run / ALIGNMENT[8].2);
    }
    if p.zone < 4 || p.zone >= 7 {
        if let Some(s) = runners[0].filter(|_| outs < 2) {
            let cover = if p.zone <= 1 { 2 } else { 1 };
            let force = p.send(cover, 2, BAGS[2]);
            if force < touch(s, 1, 2) {
                p.call = force;
                if p.zone != 3 || p.cover_first.is_some() {
                    let receiver = if p.zone == 3 { 8 } else { 3 };
                    p.call = p.send(receiver, 1, BAGS[1]);
                    if p.call < p.first {
                        return ("Double play", 0, p);
                    }
                }
                return ("Fielder’s choice", 0, p);
            }
            p.throws.clear();
        }
        if p.zone == 3 {
            let range = distance(p.spot(), BAGS[1]);
            // The first baseman must gather, reverse his momentum if
            // ranging away from first, and accelerate from the pickup.
            let away = (range - distance(p.starts[3], BAGS[1])).clamp(0., 12.);
            let speed = ALIGNMENT[3].2;
            let ramp = 0.96;
            let run = if range < 0.5 * speed * ramp {
                (2. * range * ramp / speed).sqrt()
            } else {
                0.5 * ramp + range / speed
            };
            let gather = if p.style == "slide" { 0.97 } else { 0.29 };
            let carry = p.pickup + gather + away * 0.022 + run;
            // Keep the sure unassisted out near the bag. A stretched or
            // ranging first baseman can feed the pitcher if that wins the race.
            let feed = if p.cover_first.is_some() && range > 8. {
                p.send(8, 1, BAGS[1])
            } else {
                f64::INFINITY
            };
            if carry <= feed + 0.08 {
                p.throws.clear();
                p.solo = true;
                p.call = carry;
            } else {
                p.call = feed;
            }
        } else {
            p.call = p.send(3, 1, BAGS[1]);
        }
        if p.call < p.first {
            return ("Groundout", 0, p);
        }
        return if p.bobble {
            ("Reached on error", 0, p)
        } else {
            ("Single", 1, p)
        };
    }
    // Evaluate the defense's return to each potential destination before
    // sending the batter or a lead runner. The cutoff can only make one play.
    let second = p.relay(2);
    let third = p.relay(3);
    let home = p.relay(4);
    let mut bases = 1;
    if touch(speed, 0, 2) + 0.43 < second {
        bases = 2;
    }
    if bases == 2 && touch(speed, 0, 3) + 0.20 < third {
        bases = 3;
    }
    let mut target = bases.max(2);
    let mut occupied = 5;
    for i in (0..3).rev() {
        if let Some(s) = runners[i] {
            let to = i + 1 + bases;
            if to < 4
                && to + 1 < occupied
                && touch(s, i + 1, to + 1) + 0.17 < if to == 3 { home } else { third }
            {
                p.extra[i] = true;
                target = to + 1;
            }
            occupied = if p.extra[i] { to + 1 } else { to };
        }
    }
    p.call = p.relay(target);
    (["", "Single", "Double", "Triple"][bases], bases, p)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{league, physics::Flight};

    #[test]
    fn left_fielder_sets_up_under_eight_second_fly() {
        // 50 intervals of 160 ms. Include a long run toward the line as
        // well as a ball almost directly over the starting position.
        for (spray, depth) in [(-28., 289.), (-40., 301.), (-22., 226.)] {
            let d = Delivery {
                z: 3.,
                flight: Some(Flight {
                    hang: 8.,
                    angle: 65.,
                    spray,
                    distance: depth,
                    fence: 360.,
                    path: (0..=50)
                        .map(|i| {
                            let u = i as f64 / 50.;
                            [depth * u, (3. + 760. * u) * (1. - u)]
                        })
                        .collect(),
                    ..Default::default()
                }),
                ..Default::default()
            };
            for seed in 1..=100 {
                let p = intercept(&d, &league().teams[0], &Settings::default(), &mut Rng(seed));
                assert_eq!(
                    p.zone, 4,
                    "spray {spray} depth {depth} seed {seed} at {}s",
                    p.pickup
                );
                assert!(p.air && !p.bobble && p.set < p.pickup - 1.);
                assert!(p.pickup < 8.);
            }
        }
    }
}
