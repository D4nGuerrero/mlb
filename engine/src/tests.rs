use super::*;
use game::{play, Game};
use serde_json::{json, Value};

fn request(input: Value) -> Value {
    serde_json::from_slice(&run(input.to_string().as_bytes()).unwrap()).unwrap()
}
fn assert_consistent(g: &Game) {
    assert!(g.done);
    assert_ne!(g.sides[0].score, g.sides[1].score);
    for i in 0..2 {
        let off = &g.sides[i];
        let def = &g.sides[1 - i];
        assert_eq!(off.score, off.innings.iter().sum::<u32>());
        assert_eq!(off.score, off.batters.iter().map(|b| b.r).sum::<u32>());
        assert_eq!(off.score, def.pitchers.iter().map(|p| p.r).sum::<u32>());
        assert_eq!(off.hits, def.pitchers.iter().map(|p| p.h).sum::<u32>());
        assert_eq!(off.hits, off.batters.iter().map(|b| b.h).sum::<u32>());
        assert_eq!(
            off.batters.iter().map(|b| b.pa).sum::<u32>(),
            def.pitchers.iter().map(|p| p.bf).sum::<u32>()
        );
        for b in &off.batters {
            assert_eq!(b.pa, b.ab + b.bb + b.hbp + b.sf + b.sh + b.interference);
            assert_eq!(b.tb, b.h + b.doubles + 2 * b.triples + 3 * b.hr);
        }
        for pitcher in &def.pitchers {
            assert!(pitcher.er <= pitcher.r);
        }
        let outs: u32 = def.pitchers.iter().map(|p| p.outs).sum();
        let max = off.innings.len() as u32 * 3;
        if i == 0 || off.score < def.score {
            assert_eq!(outs, max);
        } else {
            assert!(outs <= max && outs + 3 >= max);
        }
    }
}

#[test]
fn game_invariants_over_many_seeds() {
    let mut cfg = Settings::default();
    let mut extras = 0;
    for seed in 0..1500 {
        cfg.teams = league().schedule[seed];
        cfg.extras_runner = seed % 2 == 0;
        let g = play(
            league(),
            &cfg,
            seed as u64,
            false,
            false,
            (u32::MAX, u32::MAX),
            &[],
        );
        if g.inning > 9 {
            extras += 1;
        }
        assert_consistent(&g);
    }
    assert!(extras > 10);
}

#[test]
fn live_defense_game_invariants() {
    for seed in 0..200 {
        let cfg = Settings {
            teams: league().schedule[seed],
            live_defense: true,
            ..Default::default()
        };
        let g = play(
            league(),
            &cfg,
            seed as u64,
            true,
            false,
            (u32::MAX, u32::MAX),
            &[],
        );
        assert_consistent(&g);
    }
}

#[test]
fn prefix_and_replay() {
    let input = json!({"mode":"game","settings":{"seed":2026,"leadoff":[12,11],"starters":[2,3]}});
    let full = request(input.clone());
    assert_eq!(request(input.clone()), full);
    let mut step = input.clone();
    step["steps"] = json!(1);
    let first = request(step);
    assert_eq!(first["events"][0]["pitcher"], 3);
    assert_eq!(first["events"][0]["batter"], 12);
    assert_eq!(first["events"][0], full["events"][0]);
    let mut pa = input;
    pa["pa"] = json!(1);
    let pa = request(pa);
    assert_eq!(pa["pa"], 1);
    assert_eq!(
        pa["events"].as_array().unwrap(),
        &full["events"].as_array().unwrap()[..pa["steps"].as_u64().unwrap() as usize]
    );
}

#[test]
fn valid_rosters_and_calendar() {
    let model = league();
    assert_eq!(model.teams.len(), 31);
    assert_eq!(model.teams[30].code, "VIK");
    assert_eq!(model.schedule.len(), 2430);
    for (idx, t) in model.teams.iter().enumerate() {
        assert_eq!(
            model.schedule.iter().filter(|g| g.contains(&idx)).count(),
            if t.code == "VIK" { 0 } else { 162 }
        );
        assert_eq!(t.bats.len(), 13);
        assert_eq!(t.arms.len(), 13);
        assert!(t.arms.iter().all(|a| !a.arsenal.is_empty()));
    }
    assert!(model.locations.iter().all(|x| !x.is_empty()));
}
#[test]
fn full_season_balance() {
    let season = request(json!({"mode":"season"}));
    let teams = season["teams"].as_array().unwrap();
    assert!(teams.iter().all(|t| t["games"] == 162));
    assert_eq!(
        teams
            .iter()
            .map(|t| t["wins"].as_u64().unwrap())
            .sum::<u64>(),
        2430
    );
    assert_eq!(
        season["runs"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r.as_u64().unwrap())
            .sum::<u64>(),
        4860
    );
}
#[test]
fn schedule_independent_parallel_replay() {
    let simulate = |threads| {
        rayon::ThreadPoolBuilder::new()
            .num_threads(threads)
            .build()
            .unwrap()
            .install(|| run(br#"{"mode":"benchmark","games":555}"#).unwrap())
    };
    assert_eq!(simulate(1), simulate(4));
}
#[test]
fn ballistics_and_park() {
    let park = &league().teams[0];
    let simulate = |wind| {
        physics::flight(
            110.,
            28.,
            0.,
            park,
            &Settings {
                wind,
                ..Default::default()
            },
            true,
        )
    };
    let calm = simulate(0.);
    assert!(calm.homer && calm.distance > 400.);
    assert!(simulate(12.).distance > calm.distance && calm.distance > simulate(-12.).distance);
    assert!(calm.path.last().unwrap()[1].abs() < 0.001);
    assert!(!physics::flight(80., -10., 0., park, &Settings::default(), false).homer);
}
#[test]
fn venue_changes_carry_and_fence_without_changing_the_matchup() {
    let teams = &league().teams;
    let coors = teams.iter().position(|team| team.code == "COL").unwrap();
    let mut input = json!({"mode":"game","settings":{"seed":42,"teams":[18,3]}});
    let home = request(input.clone());
    input["settings"]["park"] = json!(3);
    assert_eq!(request(input.clone()), home);
    input["settings"]["park"] = json!(coors);
    let neutral = request(input);
    let first_contact = |game: &Value| {
        game["events"]
            .as_array()
            .unwrap()
            .iter()
            .find(|event| event["pitch"]["flight"].is_object())
            .unwrap()
            .clone()
    };
    let original = first_contact(&home);
    let moved = first_contact(&neutral);
    assert_eq!(original["batter"], moved["batter"]);
    assert_eq!(original["pitcher"], moved["pitcher"]);
    let a = &original["pitch"]["flight"];
    let b = &moved["pitch"]["flight"];
    assert_eq!(a["ev"], b["ev"]);
    assert_eq!(a["spray"], b["spray"]);
    assert_ne!(a["fence"], b["fence"]);
    assert_ne!(a["distance"], b["distance"]);
}

#[test]
fn invalid_inputs() {
    for input in [
        json!({"mode":"game","settings":{"teams":[0,0]}}),
        json!({"mode":"game","settings":{"park":31}}),
        json!({"mode":"game","settings":{"starters":[13,2]}}),
        json!({"mode":"benchmark","games":0}),
        json!({"mode":"game","settings":{"wind":80}}),
    ] {
        assert!(run(input.to_string().as_bytes()).is_err());
    }
}
