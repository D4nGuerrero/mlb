use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub struct League {
    pub teams: Vec<Team>,
    pub schedule: Vec<[usize; 2]>,
    // Count x pitch family and platoon, then individual location templates.
    pub mix: Vec<[f64; 8]>,
    pub locations: Vec<Vec<[f64; 2]>>,
    pub rates: Vec<[f64; 4]>,
    pub contact: Vec<Vec<[f64; 3]>>,
    pub field: Vec<f64>,
}

#[derive(Deserialize)]
pub struct Team {
    pub id: u32,
    pub name: String,
    pub venue: String,
    pub code: String,
    pub park: [f64; 5],
    pub wall: [f64; 5],
    pub elevation: f64,
    pub defense: f64,
    pub errors: f64,
    pub bats: Vec<Batter>,
    pub arms: Vec<Pitcher>,
}

#[derive(Deserialize)]
pub struct Batter {
    pub id: u32,
    pub name: String,
    pub hand: String,
    pub speed: f64,
    pub steal: f64,
    pub swing: [f64; 2],
    pub miss: f64,
    pub power: f64,
    pub loft: f64,
    pub pull: f64,
    pub usage: f64,
}

#[derive(Deserialize)]
pub struct Pitcher {
    pub id: u32,
    pub name: String,
    pub left: bool,
    pub miss: f64,
    pub command: f64,
    pub allowed: f64,
    pub angle: f64,
    pub arsenal: Vec<Pitch>,
}

#[derive(Deserialize)]
pub struct Pitch {
    pub family: usize,
    pub weight: f64,
    pub speed: f64,
    pub spin: f64,
    pub dx: f64,
    pub dz: f64,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct Settings {
    pub seed: u32,
    pub teams: [usize; 2],
    /// A fixed venue for the entire request. None follows each home team.
    pub park: Option<usize>,
    #[serde(rename = "genericStadium")]
    pub generic_stadium: bool,
    pub leadoff: [usize; 2],
    pub starters: [usize; 2],
    pub temperature: f64,
    pub wind: f64,
    pub aggression: f64,
    pub hook: u32,
    pub extras_runner: bool,
    pub shift: f64,
    pub live_defense: bool,
    pub tuning: Tuning,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct Tuning {
    pub empirical: f64,
    pub drag: f64,
    pub swing: f64,
    pub miss: f64,
    pub zone: f64,
    pub range: f64,
    pub doubles: f64,
    pub steals: f64,
    pub advancement: f64,
    pub pitcher_contact: f64,
    pub foul: f64,
}

impl Default for Tuning {
    fn default() -> Self {
        Self {
            empirical: 0.85,
            drag: 0.388,
            swing: 0.,
            miss: -0.003,
            zone: 0.985,
            range: 0.028,
            doubles: 0.74,
            steals: 1.25,
            advancement: 0.90,
            pitcher_contact: 1.,
            foul: 0.,
        }
    }
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            seed: 42,
            teams: [0, 1],
            park: None,
            generic_stadium: false,
            leadoff: [0; 2],
            starters: [0; 2],
            temperature: 72.,
            wind: 0.,
            aggression: 1.,
            hook: 92,
            extras_runner: true,
            shift: 0.,
            live_defense: false,
            tuning: Tuning::default(),
        }
    }
}

// SplitMix64. Derive streams from game indices, never thread IDs.
pub struct Rng(pub u64);
impl Rng {
    pub fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut n = self.0;
        n = (n ^ (n >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        n = (n ^ (n >> 27)).wrapping_mul(0x94d049bb133111eb);
        n ^ (n >> 31)
    }
    pub fn unit(&mut self) -> f64 {
        (self.next_u64() >> 11) as f64 / 9007199254740992.
    }
    pub fn chance(&mut self, p: f64) -> bool {
        self.unit() < p
    }
    pub fn index(&mut self, len: usize) -> usize {
        (self.unit() * len as f64) as usize
    }
    pub fn normal(&mut self) -> f64 {
        (-2. * (1. - self.unit()).ln()).sqrt() * (std::f64::consts::TAU * self.unit()).cos()
    }
}
