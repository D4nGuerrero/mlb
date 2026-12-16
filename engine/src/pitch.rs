use crate::physics::{flight, Flight};
use crate::{Batter, League, Pitch, Pitcher, Rng, Settings, Team};
use serde::Serialize;

pub const NAMES: [&str; 8] = [
    "Four-seam",
    "Sinker",
    "Cutter",
    "Slider",
    "Sweeper",
    "Curveball",
    "Changeup",
    "Splitter",
];

// Practice can request a pitch missing from the selected pitcher's sample.
// Use a same-handed mean from the bundled league without consuming game RNG.
pub fn offering(arm: &Pitcher, family: usize) -> (&Pitch, bool) {
    if let Some(p) = arm.arsenal.iter().find(|p| p.family == family) {
        return (p, true);
    }
    static MEANS: std::sync::OnceLock<[[Pitch; 8]; 2]> = std::sync::OnceLock::new();
    let means = MEANS.get_or_init(|| {
        std::array::from_fn(|left| {
            std::array::from_fn(|family| {
                let mut mean = Pitch {
                    family,
                    weight: 0.,
                    speed: 0.,
                    spin: 0.,
                    dx: 0.,
                    dz: 0.,
                };
                for p in crate::league()
                    .teams
                    .iter()
                    .filter(|team| team.code != "VIK")
                    .flat_map(|t| &t.arms)
                    .filter(|a| a.left as usize == left)
                    .flat_map(|a| &a.arsenal)
                    .filter(|p| p.family == family)
                {
                    mean.weight += 1.;
                    mean.speed += p.speed;
                    mean.spin += p.spin;
                    mean.dx += p.dx;
                    mean.dz += p.dz;
                }
                assert!(mean.weight > 0., "missing practice pitch family");
                mean.speed /= mean.weight;
                mean.spin /= mean.weight;
                mean.dx /= mean.weight;
                mean.dz /= mean.weight;
                mean
            })
        })
    });
    (&means[arm.left as usize][family], false)
}

#[derive(Clone, Default, Serialize)]
pub struct Delivery {
    pub kind: &'static str,
    pub family: usize,
    pub mph: f64,
    pub spin: f64,
    pub dx: f64,
    pub dz: f64,
    pub x: f64,
    pub z: f64,
    pub call: &'static str,
    pub flight: Option<Flight>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub controlled: bool,
    #[serde(skip_serializing_if = "crate::contact::Difficulty::is_realistic")]
    pub difficulty: crate::contact::Difficulty,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub pad: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub aim: Option<crate::contact::Aim>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub impact: Option<crate::contact::Impact>,
}

pub struct Matchup<'a> {
    pub league: &'a League,
    pub cfg: &'a Settings,
    pub park: &'a Team,
    pub arm: &'a Pitcher,
    pub bat: &'a Batter,
    pub count: usize,
    pub fatigue: f64,
    pub home: bool,
}

impl Matchup<'_> {
    pub fn pitch(
        &self,
        rng: &mut Rng,
        trace: bool,
        input: Option<&crate::contact::Command>,
    ) -> Delivery {
        let arm = self.arm;
        let bat = self.bat;
        let cfg = self.cfg;
        let left = bat.hand == "L" || (bat.hand == "S" && !arm.left);
        let same = left == arm.left;
        let context = self.count * 2 + same as usize;
        let weights = self.league.mix[context];
        let total: f64 = arm
            .arsenal
            .iter()
            .map(|p| p.weight * weights[p.family])
            .sum();
        let mut roll = rng.unit() * total;
        let p = arm
            .arsenal
            .iter()
            .find(|p| {
                roll -= p.weight * weights[p.family];
                roll <= 0.
            })
            .unwrap_or(&arm.arsenal[0]);
        let p = input
            .and_then(|cmd| cmd.family)
            .map_or(p, |family| offering(arm, family).0);
        let samples = &self.league.locations[context * 8 + p.family];
        let [mut x, mut z] = samples[rng.index(samples.len())];
        let scatter =
            (cfg.tuning.zone - 0.82 * arm.command + 0.032 * self.fatigue).clamp(0.84, 1.2);
        x = x * scatter * if arm.left { -1. } else { 1. };
        z *= scatter;
        let zone = (x.abs() / 0.85).max(z.abs());
        let band = [0.65, 0.9, 1.05, 1.25, 1.55].partition_point(|v| *v < zone);
        let [swing, miss, foul, called] = self.league.rates[self.count * 6 + band];
        let outside = (zone > 1.05) as usize;
        let spin = p.spin + 95. * rng.normal();
        let mph = p.speed + 1.45 * rng.normal() - 1.35 * self.fatigue;
        let dx = p.dx * spin / p.spin.max(500.) + 0.16 * rng.normal();
        let dz = p.dz * spin / p.spin.max(500.) + 0.15 * rng.normal();
        let mut d = Delivery {
            family: p.family,
            kind: NAMES[p.family],
            mph,
            spin,
            dx,
            dz,
            x,
            z: z + 2.5,
            ..Default::default()
        };
        if let Some(cmd) = input {
            if let Some(hit) = &cmd.lab {
                d.x = 0.;
                d.z = 2.5;
                d.mph = 95.;
                d.spin = p.spin;
                d.dx = p.dx;
                d.dz = p.dz;
                d.call = "In play";
                d.flight = Some(crate::physics::preview(hit, self.park, cfg));
                return d;
            }
            crate::contact::control(&mut d, cmd, self.park, cfg);
            return d;
        }
        let movement = ((dx - p.dx).abs() + (dz - p.dz).abs() - 0.25) * 0.04;
        let whiff = miss
            + cfg.tuning.miss
            + 0.88 * bat.miss
            + 0.84 * arm.miss
            + movement
            + 0.004 * (mph - p.speed)
            + if same { 0.011 } else { -0.011 };
        let inside = x * if left { 1. } else { -1. };
        d.call = if inside > 1.35 && z.abs() < 1.7 && rng.chance(0.116) {
            "Hit by pitch"
        } else if rng.chance(swing + bat.swing[outside] + cfg.tuning.swing) {
            if rng.chance(whiff.clamp(0.015, 0.98)) {
                "Swinging strike"
            } else if rng.chance(foul + cfg.tuning.foul) {
                "Foul"
            } else {
                let bank = &self.league.contact[outside * 2 + (z > 0.) as usize];
                let [ev, angle, spray] = bank[rng.index(bank.len())];
                let platoon = if same { -0.32 } else { 0.32 };
                let speed = (ev
                    + bat.power
                    + arm.allowed * cfg.tuning.pitcher_contact
                    + platoon
                    + 0.065 * (mph - 89.)
                    + 0.7 * self.fatigue
                    + if self.home { 0.0 } else { -0.48 })
                .clamp(15., 122.);
                let launch =
                    (angle + bat.loft + arm.angle * cfg.tuning.pitcher_contact).clamp(-88., 88.);
                let direction = (spray + bat.pull).clamp(-45., 45.) * if left { -1. } else { 1. };
                d.flight = Some(flight(speed, launch, direction, self.park, cfg, trace));
                "In play"
            }
        } else if rng.chance(called) {
            "Called strike"
        } else {
            "Ball"
        };
        d
    }
}
