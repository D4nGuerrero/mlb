//! Bat-ball contact for a controlled pitch. World units: feet, seconds, +Y up,
//! +Z toward the catcher. The renderer supplies the same rigid bat motion it
//! displays, sampled at intervals of at most one millisecond of swing time.
use crate::{physics, pitch::Delivery, Settings, Team};
use serde::{Deserialize, Serialize};

type V = [f64; 3];
const BALL: f64 = 0.121;
const MPH: f64 = 5280. / 3600.;
const DT: f64 = 0.001;

// Batting assistance is a property of one player input, never a league setting.
// Keep these presets in sync with the swing clock and mesh in difficulty.ts.
#[derive(Clone, Copy, Default, Deserialize, Serialize)]
pub enum Difficulty {
    #[default]
    Realistic,
    Easy,
    Arcade,
}
impl Difficulty {
    pub fn is_realistic(&self) -> bool {
        matches!(self, Self::Realistic)
    }
    fn scale(self) -> f64 {
        match self {
            Self::Realistic => 1.,
            Self::Easy => 1.5,
            Self::Arcade => 2.,
        }
    }
}

#[derive(Deserialize)]
pub struct Command {
    pub lab: Option<ContactPreview>,
    pub step: u32,
    #[serde(default)]
    pub probe: bool,
    #[serde(default)]
    pub difficulty: Difficulty,
    pub family: Option<usize>,
    #[serde(default)]
    pub pad: bool,
    pub swing: Option<Sweep>,
}

#[derive(Deserialize)]
pub struct ContactPreview {
    pub rpm: Option<f64>,
    pub altitude: Option<f64>,
    pub height: Option<f64>,
    pub side: usize,
    pub ev: f64,
    pub angle: f64,
    pub spray: f64,
}

#[cfg(test)]
mod tests {
    use super::*;
    // A synthetic level crossing isolates the collision from pose fitting.
    fn fixture(height: f64, speed: f64) -> (Delivery, Sweep) {
        let dt = 54.5 / (90. * 1.46667 * 0.95);
        let d = Delivery {
            mph: 90.,
            z: 2.5,
            dz: 16.087 * dt * dt,
            ..Delivery::default()
        };
        let swing = Sweep {
            aim: Aim {
                x: 0.,
                y: height,
                offset: 0.,
                tempo: None,
                rate: 1.,
                track: None,
                checked: false,
            },
            release: [0., 2.5, -54.5],
            frames: (-40..=40)
                .map(|i| {
                    let z = -speed * i as f64 * DT;
                    [[-2.05, height, z], [0.42, height, z]]
                })
                .collect(),
        };
        (d, swing)
    }
    #[test]
    fn rebound_matches_moving_surface_impulse() {
        let (pitch, s) = fixture(2.5, 100.);
        let hit = collide(&pitch, &s).unwrap();
        let incoming = 90. * 1.46667 * 0.95;
        let expected = incoming - 1.49 * (incoming + 100.) / (1. + 0.145 / 0.69);
        assert!((hit.velocity[2] - expected).abs() < 1e-6);
        assert!(hit.time < 0. && (hit.point[2] + 100. * hit.time + BALL + bat_radius(2.05, 1.)).abs() < 0.00001);
        assert!(hit.spray.abs() < 1e-6 && hit.angle.abs() < 1e-6);
        let (_, slower) = fixture(2.5, 70.);
        assert!(hit.ev > collide(&pitch, &slower).unwrap().ev);
    }
    #[test]
    fn hard_contact_loses_energy_consistently() {
        let (pitch, swing) = fixture(2.5, 172.);
        let hit = collide(&pitch, &swing).unwrap();
        assert!(hit.ev > 112. && hit.ev <= 122.9);
        assert!((hit.ev - len(hit.velocity) / MPH).abs() < 1e-8);
    }
    #[test]
    fn pitch_rotation_changes_surface_slip_and_carry() {
        let (mut pitch, s) = fixture(2.45, 100.);
        let steady = collide(&pitch, &s).unwrap();
        pitch.spin = 2400.;
        let hit = collide(&pitch, &s).unwrap();
        assert!((steady.angle - hit.angle).abs() > 0.1);
        assert!((steady.rpm[0] - hit.rpm[0]).abs() > 100.);
        let mut other = hit.clone();
        other.rpm = [0.; 3];
        let park = &crate::league().teams[0];
        let carry = |p| physics::from_contact(p, park, &Settings::default()).distance;
        assert!((carry(&hit) - carry(&other)).abs() > 0.1);
    }
    #[test]
    fn grazing_collision_between_frames_and_clear_miss() {
        let (pitch, mut s) = fixture(2.5 + BALL + bat_radius(2.05, 1.) - 0.001, 100.);
        for row in &mut s.frames {
            for point in row {
                point[2] += 0.11;
            }
        }
        assert!(s.frames.iter().enumerate().all(|(i, [a, b])| {
            gap(incoming(&pitch, s.release, (i as f64 - 40.) * DT), *a, *b, 1.).0 > 0.
        }));
        assert!(collide(&pitch, &s).unwrap().angle < 0.);
        let (_, miss) = fixture(2.5 + BALL + bat_radius(2.05, 1.) + 0.001, 100.);
        assert!(collide(&pitch, &miss).is_none());
    }

    #[test]
    fn assistance_widens_barrel_but_keeps_handle_and_length() {
        let a = [0., 0., 0.];
        let b = [2.47, 0., 0.];
        for scale in [1., 1.5, 2.] {
            assert_eq!(bat_radius(0.2, scale), bat_radius(0.2, 1.));
            assert!((bat_radius(2.05, scale) - bat_radius(2.05, 1.) * scale).abs() < 1e-9);
            assert_eq!(bat_radius(2.47, scale), 0.112 * scale);
            assert!(gap([2.582 + BALL + 0.001, 0., 0.], a, b, scale).0 > 0.);
            assert!(gap([2.582 + BALL - 0.001, 0., 0.], a, b, scale).0 < 0.);
        }
    }
}
#[derive(Deserialize, Serialize, Clone)]
pub struct Aim {
    x: f64,
    y: f64,
    offset: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    tempo: Option<f64>,
    #[serde(default = "normal_speed")]
    rate: f64,
    // Seconds from plate crossing on the swing clock, pose time, PCI x/y, tilt.
    #[serde(skip_serializing_if = "Option::is_none")]
    track: Option<Vec<[f64; 5]>>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    checked: bool,
}
fn normal_speed() -> f64 {
    1.
}
#[derive(Deserialize)]
pub struct Sweep {
    aim: Aim,
    release: V,
    // Grip and cap centers from -40 through +40 ms on the pitch clock.
    frames: Vec<[V; 2]>,
}
impl Command {
    pub fn valid(&self) -> bool {
        self.step > 0
            && self.lab.as_ref().is_none_or(|hit| {
                self.step == 1 && hit.side <= 1 && self.family == Some(0)
                    && (15.0..=122.0).contains(&hit.ev)
                    && (-88.0..=88.0).contains(&hit.angle)
                    && (-45.0..=45.0).contains(&hit.spray)
                    && hit.rpm.is_none_or(|v| v.abs() <= 6000.)
                    && hit.altitude.is_none_or(|v| (-500.0..=10000.).contains(&v))
                    && hit.height.is_none_or(|v| (0.5..=6.).contains(&v))
            })
            && self.family.is_none_or(|n| n < crate::pitch::NAMES.len())
            && self.swing.as_ref().is_none_or(|s| {
                (0.2..=1.).contains(&s.aim.rate)
                    && s.aim.track.as_ref().is_none_or(|track| {
                        !track.is_empty()
                            && track.len() <= 2048
                            && track.windows(2).all(|w| w[1][0] > w[0][0])
                            && track.iter().flatten().all(|v| v.abs() < 12.)
                    })
                    && s.frames.len() == 1 + 2 * (40. * self.difficulty.scale() / s.aim.rate).ceil() as usize
                    && s.release.iter().all(|a| a.abs() < 100.)
                    && s.aim.x.abs() <= 2.
                    && (0.4..=4.6).contains(&s.aim.y)
                    && s.aim.offset.abs() <= 7.
                    && s.aim.tempo.is_none_or(|t| (0.8..=1.25).contains(&t))
                    && s.frames.iter().all(|[a, b]| {
                        a.iter().chain(b).all(|n| n.abs() < 15.)
                            && (2.45..2.49).contains(&len(sub(*b, *a)))
                    })
                    && s.frames
                        .windows(2)
                        // Cap travel can exceed 0.25 ft per ms at the extremes
                        // of the follow-through, away from the contact point.
                        .all(|w| (0..2).all(|i| len(sub(w[1][i], w[0][i])) < 0.35))
            })
    }
}
#[derive(Serialize, Clone, Debug)]
pub struct Impact {
    pub time: f64,
    pub point: V,
    // The actual interpolated bat segment at first touch, including stick
    // timing, joint limits and pitch speed. Persist it for feedback/replays.
    pub grip: V,
    pub cap: V,
    pub velocity: V,
    pub barrel: f64,
    pub bat_mph: f64,
    pub ev: f64,
    pub angle: f64,
    pub spray: f64,
    pub rpm: V,
}
fn add(a: V, b: V) -> V {
    std::array::from_fn(|i| a[i] + b[i])
}
fn sub(a: V, b: V) -> V {
    std::array::from_fn(|i| a[i] - b[i])
}
fn scale(a: V, v: f64) -> V {
    a.map(|x| x * v)
}
fn dot(a: V, b: V) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V, b: V) -> V {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn len(a: V) -> f64 {
    dot(a, a).sqrt()
}
fn lerp(a: V, b: V, u: f64) -> V {
    add(a, scale(sub(b, a), u))
}

fn incoming(d: &Delivery, release: V, t: f64) -> V {
    let duration = 54.5 / (d.mph.max(40.) * 1.46667 * 0.95);
    let u = 1. + t / duration;
    let bend = u * (1. - u);
    let mut p = lerp(release, [d.x, d.z.max(0.12), 0.], u);
    p[0] -= d.dx * bend;
    p[1] += (16.087 * duration * duration - d.dz) * bend;
    p
}

// Simple Bat cross sections in feet from the grip. The final 0.112 ft
// remains a rounded collision cap. See batProfile.ts for the rendered rim.
fn bat_radius(d: f64, factor: f64) -> f64 {
    let mut prev = (-0.00331, 0.04180);
    for (y, r) in [
        (0.59407, 0.03797), (0.61293, 0.03866), (0.85696, 0.04252),
        (1.06208, 0.05324), (1.17388, 0.05996), (1.84249, 0.10107),
        (2.33376, 0.112),
    ] {
        let taper = ((y - 0.59407_f64) / (1.84249 - 0.59407)).clamp(0., 1.);
        let next = (y, r * (1. + (factor - 1.) * taper));
        if d <= next.0 {
            return prev.1 + (next.1 - prev.1) * ((d - prev.0) / (next.0 - prev.0));
        }
        prev = next;
    }
    0.112 * factor
}

fn gap(p: V, a: V, b: V, factor: f64) -> (f64, V, f64) {
    let axis = sub(b, a);
    let u = (dot(sub(p, a), axis) / dot(axis, axis)).clamp(0., 1.);
    let delta = sub(p, lerp(a, b, u));
    let radius = bat_radius(u * 2.47, factor);
    if factor > 1. && u == 1. {
        // Flatten the rounded cap along the axis so a fat barrel cannot reach
        // through a pitch past the tip. Use the ellipsoid gradient for rebound.
        let axial = scale(axis, dot(delta, axis) / dot(axis, axis));
        let k = (BALL + radius) / (BALL + 0.112);
        let distance = len(add(delta, scale(axial, k - 1.)));
        return (distance - BALL - radius, add(delta, scale(axial, k * k - 1.)), u);
    }
    (len(delta) - BALL - radius, delta, u)
}

fn collide(d: &Delivery, s: &Sweep) -> Option<Impact> {
    // The ball traverses the zone more slowly in assisted play. Search in
    // pitch time, but take bat velocity from the full-speed swing clock.
    let half = (s.frames.len() - 1) / 2;
    let pitch_dt = 0.04 / half as f64;
    let factor = d.difficulty.scale();
    let zone_rate = s.aim.rate / factor;
    let swing_dt = pitch_dt / zone_rate;
    for (i, w) in s.frames.windows(2).enumerate() {
        let start = (i as f64 - half as f64) * pitch_dt;
        let phase = start / zone_rate - s.aim.offset;
        if let Some(track) = &s.aim.track {
            if start / zone_rate >= track.last()?[0] {
                break;
            }
        } else if phase > 0.21 || phase + swing_dt < -0.132 {
            continue;
        }
        let [a, b] = w[0];
        let [c, e] = w[1];
        let sample = |u: f64| {
            let p = incoming(d, s.release, start + u * pitch_dt);
            gap(p, lerp(a, c, u), lerp(b, e, u), factor)
        };
        // Bound relative travel before solving the closest approach. Both
        // endpoints can be clear on a grazing hit between two frames.
        let travel = 0.21 + len(sub(c, a)).max(len(sub(e, b)));
        if sample(0.).0 > travel {
            continue;
        }
        let (mut lo, mut hi) = (0., 1.);
        for _ in 0..16 {
            let l = (2. * lo + hi) / 3.;
            let r = (lo + 2. * hi) / 3.;
            if sample(l).0 < sample(r).0 {
                hi = r
            } else {
                lo = l
            }
        }
        hi = (hi + lo) / 2.;
        if sample(hi).0 > 0. {
            continue;
        }
        lo = 0.;
        for _ in 0..18 {
            let m = (lo + hi) / 2.;
            if sample(m).0 > 0. {
                lo = m
            } else {
                hi = m
            }
        }
        let time = start + hi * pitch_dt;
        let (_, delta, u) = sample(hi);
        let n = scale(delta, 1. / len(delta).max(1e-9));
        let ball = scale(
            sub(
                incoming(d, s.release, time + DT),
                incoming(d, s.release, time - DT),
            ),
            0.5 / DT,
        );
        let bat = scale(lerp(sub(c, a), sub(e, b), u), 1. / swing_dt);
        let relative = sub(ball, bat);
        let vn = dot(relative, n);
        if vn >= 0. {
            continue;
        }
        // Impulse with an effective mass at the point of impact. A handle
        // hit loses more energy. Bound tangential transfer by Coulomb friction.
        let barrel = u * 2.47;
        // Narrow the high-restitution region. Only impacts near the
        // center of percussion receive the full barrel response.
        let quality = (-((barrel - 2.05) / 0.44).powi(2)).exp();
        let effective_mass = 0.46 + 0.23 * quality;
        let restitution = 0.25 + 0.24 * quality;
        let normal = -(1. + restitution) * vn / (1. + 0.145 / effective_mass);
        // Infer the transverse spin axis from induced break (+Z incoming).
        // Include surface slip and angular impulse for a solid sphere I=2mr²/5.
        let axis = [-d.dz, d.dx, 0.];
        let omega = scale(
            axis,
            d.spin * std::f64::consts::PI / 30. / len(axis).max(1e-9),
        );
        let radius = scale(n, -BALL);
        let tangent = add(sub(relative, scale(n, vn)), cross(omega, radius));
        let friction = (0.23 * normal / len(tangent).max(1e-9)).min(0.16);
        let velocity = sub(add(ball, scale(n, normal)), scale(tangent, friction));
        // High deformation dissipates energy on extreme impacts. Smoothly
        // compress the upper tail instead of clipping only the displayed EV.
        // Keep direction and feed the same velocity to flight and replay.
        let raw = len(velocity) / MPH;
        let velocity = if raw > 106. {
            let speed = 106. + 16.9 * ((raw - 106.) / 16.9).tanh();
            scale(velocity, speed / raw)
        } else {
            velocity
        };
        let angular = add(
            omega,
            scale(cross(radius, tangent), -friction / (0.4 * BALL * BALL)),
        );
        let rpm = scale(angular, 30. / std::f64::consts::PI);
        let ev = len(velocity) / MPH;
        let angle = velocity[1]
            .atan2(velocity[0].hypot(velocity[2]))
            .to_degrees();
        let spray = velocity[0].atan2(-velocity[2]).to_degrees();
        return Some(Impact {
            time,
            point: incoming(d, s.release, time),
            grip: lerp(a, c, hi),
            cap: lerp(b, e, hi),
            velocity,
            barrel,
            bat_mph: len(bat) / MPH,
            ev,
            angle,
            spray,
            rpm,
        });
    }
    None
}

pub fn control(d: &mut Delivery, cmd: &Command, park: &Team, cfg: &Settings) {
    d.controlled = true;
    if cmd.probe {
        d.call = "In flight";
        return;
    }
    d.difficulty = cmd.difficulty;
    d.pad = cmd.pad;
    d.call = if d.x.abs() <= 0.85 && (1.5..=3.5).contains(&d.z) {
        "Called strike"
    } else {
        "Ball"
    };
    let Some(s) = &cmd.swing else { return };
    d.aim = Some(s.aim.clone());
    let Some(hit) = collide(d, s) else {
        if !s.aim.checked {
            d.call = "Swinging strike";
        }
        return;
    };
    if hit.spray.abs() > 45. {
        d.call = "Foul";
    } else {
        d.call = "In play";
        d.flight = Some(physics::from_contact(&hit, park, cfg));
    }
    d.impact = Some(hit);
}
