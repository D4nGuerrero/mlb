use crate::{
    game::{play, Arm, Bat, Game, Hist},
    League, Rng, Settings,
};
#[cfg(not(target_arch = "wasm32"))]
use rayon::prelude::*;
use serde::Serialize;

macro_rules! sum_fields {
    ($kind:ty, $($field:ident),*) => {
        impl std::ops::AddAssign<&Self> for $kind {
            fn add_assign(&mut self, rhs:&Self) {$(self.$field+=rhs.$field;)*}
        }
    }
}
sum_fields!(
    Bat,
    pa,
    ab,
    r,
    h,
    tb,
    hr,
    rbi,
    bb,
    k,
    hbp,
    sf,
    sb,
    cs,
    doubles,
    triples,
    sh,
    interference
);
sum_fields!(Arm, outs, bf, pitches, h, r, er, bb, k, hr);

#[derive(Default, Serialize)]
struct Club {
    games: u32,
    wins: u32,
    errors: u32,
    dp: u32,
    tp: u32,
    no_hit: u32,
    slams: u32,
    batting: Bat,
    pitching: Arm,
    batters: [Bat; 13],
    pitchers: [Arm; 13],
}
#[derive(Serialize)]
pub struct Report {
    teams: Vec<Club>,
    hist: Hist,
    runs: [u32; 21],
    pitch_counts: [u32; 16],
    games: u32,
    extras: u32,
    home_wins: u32,
}

impl Report {
    fn observe(&mut self, clubs: [usize; 2], game: Game) {
        self.games += 1;
        self.extras += (game.inning > 9) as u32;
        self.home_wins += (game.sides[1].score > game.sides[0].score) as u32;
        self.hist.batted += game.hist.batted;
        self.hist.ev_sum += game.hist.ev_sum;
        self.hist.angle_sum += game.hist.angle_sum;
        for i in 0..8 {
            self.hist.mix[i] += game.hist.mix[i];
        }
        for i in 0..10 {
            self.hist.ev[i] += game.hist.ev[i];
            self.hist.angle[i] += game.hist.angle[i];
            self.hist.speed[i] += game.hist.speed[i];
        }
        for (i, &idx) in clubs.iter().enumerate() {
            let side = &game.sides[i];
            let t = &mut self.teams[idx];
            t.games += 1;
            t.wins += (side.score > game.sides[1 - i].score) as u32;
            t.dp += side.dp;
            t.tp += side.tp;
            t.errors += side.errors;
            t.no_hit += (side.hits == 0) as u32;
            t.slams += side.slams;
            self.runs[side.score.min(20) as usize] += 1;
            let pitches: u32 = side.pitchers.iter().map(|a| a.pitches).sum();
            self.pitch_counts[(pitches.saturating_sub(80) / 10).min(15) as usize] += 1;
            for k in 0..13 {
                t.batters[k] += &side.batters[k];
                t.batting += &side.batters[k];
                t.pitchers[k] += &side.pitchers[k];
                t.pitching += &side.pitchers[k];
            }
        }
    }
}

pub fn batch(league: &League, cfg: &Settings, games: u32, season: bool, offset: u32) -> Report {
    let mut report = Report {
        teams: (0..league.teams.len()).map(|_| Club::default()).collect(),
        hist: Hist::default(),
        games: 0,
        extras: 0,
        home_wins: 0,
        runs: [0; 21],
        pitch_counts: [0; 16],
    };
    let mut rotation = vec![0; league.teams.len()];
    for start in (0..games).step_by(512) {
        let jobs: Vec<_> = (start..(start + 512).min(games))
            .map(|n| {
                let mut options = cfg.clone();
                if season {
                    options.teams = league.schedule[n as usize % league.schedule.len()];
                    for (i, &team) in options.teams.iter().enumerate() {
                        options.starters[i] = rotation[team] % 5;
                        rotation[team] += 1;
                    }
                }
                let seed = Rng(((cfg.seed as u64) << 32) | (n + offset) as u64).next_u64();
                (options, seed)
            })
            .collect();
        #[cfg(not(target_arch = "wasm32"))]
        let iter = jobs.par_iter();
        #[cfg(target_arch = "wasm32")]
        let iter = jobs.iter();
        let results: Vec<_> = iter
            .map(|(options, seed)| {
                play(
                    league,
                    options,
                    *seed,
                    season,
                    false,
                    (u32::MAX, u32::MAX),
                    &[],
                )
            })
            .collect();
        for ((options, _), game) in jobs.into_iter().zip(results) {
            report.observe(options.teams, game);
        }
    }
    if season {
        report.teams.truncate(league.schedule.iter().flatten().max().map_or(0, |i| i + 1));
    }
    report
}
