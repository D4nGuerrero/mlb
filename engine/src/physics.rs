use crate::{League, Rng, Settings, Team};
use serde::Serialize;

#[derive(Clone, Default, Serialize, Debug)]
pub struct Flight {
    pub ev: f64,
    pub angle: f64,
    pub spray: f64,
    pub distance: f64,
    pub hang: f64,
    pub fence: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wall_height: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub crossing_height: Option<f64>,
    pub homer: bool,
    pub path: Vec<[f64; 2]>,
}

fn interpolate(values: &[f64; 5], spray: f64) -> f64 {
    let t = (spray + 45.) / 22.5;
    let i = (t as usize).min(3);
    values[i] + (values[i + 1] - values[i]) * (t - i as f64)
}

// Intersect the spray ray with the straight panel between adjacent perimeter
// vertices in stadiumMap.ts. Each 22.5-degree sector has six panels.
fn generic_fence(park: &[f64; 5], spray: f64) -> f64 {
    const STEP: f64 = 90. / 24.;
    let start = -45. + ((spray + 45.) / STEP).floor().clamp(0., 23.) * STEP;
    let a = interpolate(park, start);
    let b = interpolate(park, start + STEP);
    let angle = (spray - start).to_radians();
    let span = STEP.to_radians();
    a * b * span.sin() / (a * angle.sin() + b * (span - angle).sin())
}

// SI units internally. Integrate a vertical plane through the spray direction.
// Wind is positive toward center. Cd and effective backspin lift are approximations.
pub fn flight(ev: f64, angle: f64, spray: f64, park: &Team, cfg: &Settings, trace: bool) -> Flight {
    integrate(ev, angle, spray, park, cfg, trace, None, None)
}

pub fn preview(hit: &crate::contact::ContactPreview, park: &Team, cfg: &Settings) -> Flight {
    integrate(hit.ev, hit.angle, hit.spray, park, cfg, true, None, Some(hit))
}

pub fn from_contact(hit: &crate::contact::Impact, park: &Team, cfg: &Settings) -> Flight {
    integrate(hit.ev, hit.angle, hit.spray, park, cfg, true, Some(hit), None)
}

fn integrate(
    ev: f64,
    angle: f64,
    spray: f64,
    park: &Team,
    cfg: &Settings,
    trace: bool,
    contact: Option<&crate::contact::Impact>,
    lab: Option<&crate::contact::ContactPreview>,
) -> Flight {
    let point = contact.map(|hit| hit.point);
    let direction = spray.to_radians();
    let offset = point.map_or(0., |p| p[0] * direction.sin() - p[2] * direction.cos());
    let (radius, height) = if cfg.generic_stadium {
        (generic_fence(&park.park, spray), 10.)
    } else {
        (interpolate(&park.park, spray), interpolate(&park.wall, spray))
    };
    let fence = radius - offset;
    let mut f = Flight {
        ev,
        angle,
        spray,
        fence,
        wall_height: trace.then_some(height),
        ..Default::default()
    };
    let theta = angle.to_radians();
    let wind = cfg.wind * 0.44704 * spray.to_radians().cos();
    let density = 1.204
        * (293.15 / (273.15 + (cfg.temperature - 32.) / 1.8))
        * (-lab.and_then(|h| h.altitude).unwrap_or(park.elevation) / 28000.).exp();
    let k = 0.5 * density * 0.0042 / 0.145;
    // Signed backspin projected perpendicular to this flight plane.
    let rpm = contact.map(|hit| hit.rpm[0] * direction.cos() + hit.rpm[2] * direction.sin())
        .or_else(|| lab.and_then(|hit| hit.rpm));
    let surface_speed = rpm.map(|v| v * std::f64::consts::PI / 30. * 0.03688);
    let empirical_lift = (0.12 + angle * 0.0017).clamp(0., 0.22);
    let start = lab.and_then(|hit| hit.height).map_or(0.9, |ft| ft * 0.3048);
    let (mut x, mut y) = (0., point.map_or(start, |p| p[1].max(0.121) * 0.3048));
    let mut vx = ev * 0.44704 * theta.cos();
    let mut vy = ev * 0.44704 * theta.sin();
    if trace {
        f.path.push([0., y / 0.3048]);
    }
    for step in 1..=300 {
        let dt = 0.04;
        let u = vx - wind;
        let airspeed = (u * u + vy * vy).sqrt();
        let scale = k * airspeed;
        let lift = surface_speed.map_or(empirical_lift, |surface| {
            (0.75 * surface / airspeed.max(1.)).clamp(-0.28, 0.28)
        });
        let ax = -scale * (cfg.tuning.drag * u + lift * vy);
        let ay = scale * (lift * u - cfg.tuning.drag * vy) - 9.80665;
        let dx = (vx + ax * dt / 2.) * dt;
        let dy = (vy + ay * dt / 2.) * dt;
        if x < fence * 0.3048 && x + dx >= fence * 0.3048 {
            let crossing = y + dy * (fence * 0.3048 - x) / dx;
            if trace && crossing >= 0. {
                f.crossing_height = Some(crossing / 0.3048);
            }
            f.homer = crossing > height * 0.3048;
        }
        let fraction = if y + dy < 0. { y / (-dy) } else { 1. };
        x += dx * fraction;
        y += dy * fraction;
        f.hang += dt * fraction;
        vx += ax * dt;
        vy += ay * dt;
        if trace && (step % 4 == 0 || fraction < 1.) {
            f.path.push([x / 0.3048, y / 0.3048]);
        }
        if fraction < 1. {
            break;
        }
    }
    f.distance = x / 0.3048;
    f
}

pub fn resolve(
    f: &Flight,
    league: &League,
    defense: &Team,
    cfg: &Settings,
    speed: f64,
    rng: &mut Rng,
) -> (&'static str, usize) {
    if f.homer {
        return ("Home run", 4);
    }
    let ground = f.angle < 9.;
    let radius = if ground { 112. } else { f.distance };
    let spots: &[(f64, f64)] = if ground {
        &[(-36., 103.), (-13., 131.), (13., 131.), (36., 103.)]
    } else {
        &[
            (-36., 103.),
            (-13., 131.),
            (13., 131.),
            (36., 103.),
            (-28., 289.),
            (0., 321.),
            (28., 289.),
        ]
    };
    let gap = spots
        .iter()
        .map(|&(bearing, depth)| {
            let delta = (f.spray - bearing - cfg.shift).to_radians();
            (radius * radius + depth * depth - 2. * radius * depth * delta.cos())
                .max(0.)
                .sqrt()
        })
        .fold(f64::INFINITY, f64::min);
    let time = if ground {
        112. / (f.ev.max(30.) * 1.15)
    } else {
        f.hang
    };
    let reaction = if ground { 0.32 } else { 0.65 };
    let reach = (time - reaction).max(0.) * if ground { 18. } else { 23. } + 6.;
    let margin = gap - reach;
    let geometry = 1. / (1. + (-margin / 10.).exp());
    let i = ((f.ev / 5.).floor().clamp(10., 23.) - 10.) as usize;
    let j = ((f.angle / 5.).floor().clamp(-5., 10.) + 5.) as usize;
    let k = (((f.spray + 45.) / 10.) as usize).min(8);
    let empirical = league.field[(i * 16 + j) * 9 + k];
    let weight = cfg.tuning.empirical;
    let infield = if ground { (speed - 27.) * 0.015 } else { 0. };
    let hit = empirical * weight + geometry * (1. - weight) + infield
        - defense.defense
        - cfg.tuning.range;
    if rng.chance(hit.clamp(0.001, 0.995)) || f.distance > f.fence {
        let extra = if ground {
            0.035 + 0.18 * (f.spray.abs() / 45.).powi(10)
        } else {
            ((f.distance - 175.) / 235. + margin / 500.).clamp(0.02, 0.93)
        };
        if f.distance > f.fence || rng.chance(extra * cfg.tuning.doubles) {
            if rng.chance((speed - 23.).max(0.) * 0.018 * (if f.spray > 0. { 1.5 } else { 0.7 })) {
                ("Triple", 3)
            } else {
                ("Double", 2)
            }
        } else {
            ("Single", 1)
        }
    } else if rng.chance(defense.errors * if ground { 0.054 } else { 0.011 }) {
        ("Reached on error", 0)
    } else if ground {
        ("Groundout", 0)
    } else if f.angle < 22. {
        ("Lineout", 0)
    } else {
        ("Flyout", 0)
    }
}
