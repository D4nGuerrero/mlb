mod model;
pub use model::*;
mod batch;
mod contact;
mod fielding;
mod game;
mod physics;
mod pitch;
#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests;
use serde::Deserialize;
use std::sync::OnceLock;

pub fn league() -> &'static League {
    static DATA: OnceLock<League> = OnceLock::new();
    DATA.get_or_init(|| {
        let mut model: League =
            serde_json::from_str(include_str!("../league.json")).expect("Invalid league model");
        // Append exhibition clubs to preserve schedule indices and saved matchups.
        model.teams.push(
            serde_json::from_str(include_str!("../vikings.json")).expect("Invalid Vikings roster"),
        );
        model
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    mode: String,
    #[serde(default)]
    settings: Settings,
    games: Option<u32>,
    offset: Option<u32>,
    steps: Option<u32>,
    pa: Option<u32>,
    #[serde(default)]
    inputs: Vec<contact::Command>,
}

fn roster(team: &Team) -> serde_json::Value {
    let bats: Vec<_> = team
        .bats
        .iter()
        .map(|b| {
            serde_json::json!({
                "name":b.name,"hand":b.hand,"id":b.id,"power":b.power,"miss":b.miss,
                "swing":b.swing,"loft":b.loft,"pull":b.pull
            })
        })
        .collect();
    let arms: Vec<_> = team
        .arms
        .iter()
        .map(|a| {
            let pitches: Vec<_> = pitch::NAMES.iter().enumerate().map(|(family,kind)|{
                let (p,native)=pitch::offering(a,family);
                serde_json::json!({"kind":kind,"mph":p.speed,"spin":p.spin,"dx":p.dx,"dz":p.dz,"native":native})
            }).collect();
            serde_json::json!({
                "name":a.name,"hand":if a.left {"L"} else {"R"},"id":a.id,"pitches":pitches
            })
        })
        .collect();
    serde_json::json!({
        "code":team.code,"name":team.name,"id":team.id,"park":team.park,
        "venue":team.venue,"bats":bats,"arms":arms,"wall":team.wall,"elevation":team.elevation
    })
}

pub fn run(input: &[u8]) -> Result<Vec<u8>, String> {
    let request: Request = serde_json::from_slice(input).map_err(|e| e.to_string())?;
    let mut cfg = request.settings;
    let league = league();
    if cfg.park.is_some_and(|index| index >= league.teams.len()) {
        return Err("Invalid ballpark".into());
    }
    if cfg.teams[0] == cfg.teams[1]
        || cfg.teams.iter().any(|&i| i >= league.teams.len())
        || cfg.leadoff.iter().chain(&cfg.starters).any(|&i| i >= 13)
        || !(-50.0..=140.).contains(&cfg.temperature)
        || cfg.wind.abs() > 60.
        || !(0.0..=5.).contains(&cfg.aggression)
        || !(20..=160).contains(&cfg.hook)
        || cfg.shift.abs() > 15.
        || !(0.2..=0.6).contains(&cfg.tuning.drag)
        || cfg.tuning.swing.abs() > 0.15
        || cfg.tuning.miss.abs() > 0.15
        || !(0.8..=1.2).contains(&cfg.tuning.zone)
        || !(0.0..=1.).contains(&cfg.tuning.empirical)
        || cfg.tuning.range.abs() > 0.15
        || cfg.tuning.foul.abs() > 0.10
        || !(0.0..=3.).contains(&cfg.tuning.pitcher_contact)
        || [
            cfg.tuning.steals,
            cfg.tuning.doubles,
            cfg.tuning.advancement,
        ]
        .iter()
        .any(|v| !(0.0..=4.).contains(v))
    {
        return Err("Invalid teams, players or simulation parameters".into());
    }
    if request.inputs.iter().any(|c| {
        (c.probe || c.lab.is_some()) && (request.mode != "game" || Some(c.step) != request.steps || c.swing.is_some())
    }) || !request.inputs.iter().all(contact::Command::valid)
        || request.inputs.windows(2).any(|w| w[0].step >= w[1].step)
    {
        return Err("Invalid batting input or step order".into());
    }
    let venue = &league.teams[cfg.park.unwrap_or(cfg.teams[1])].venue;
    cfg.generic_stadium = request.mode == "game"
        && (cfg.generic_stadium || venue != "Globe Life Field");
    let result = match request.mode.as_str() {
        "rosters" => serde_json::to_vec(&league.teams.iter().map(roster).collect::<Vec<_>>()),
        "game" => serde_json::to_vec(&game::play(
            league,
            &cfg,
            cfg.seed as u64,
            false,
            true,
            (
                request.steps.unwrap_or(u32::MAX),
                request.pa.unwrap_or(u32::MAX),
            ),
            &request.inputs,
        )),
        "season" | "benchmark" => {
            let season = request.mode == "season";
            let games = if season {
                league.schedule.len() as u32
            } else {
                request.games.unwrap_or(1000)
            };
            let offset = request.offset.unwrap_or(0);
            if !(1..=100000).contains(&games) || offset.checked_add(games).is_none() {
                return Err("Invalid batch size or offset".into());
            }
            serde_json::to_vec(&batch::batch(league, &cfg, games, season, offset))
        }
        _ => return Err("Expected game, season or benchmark".into()),
    };
    result.map_err(|e| e.to_string())
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use std::cell::RefCell;
    thread_local! { static BUFFER:RefCell<Vec<u8>>=const {RefCell::new(Vec::new())}; }
    #[no_mangle]
    pub extern "C" fn reserve(len: usize) -> *mut u8 {
        BUFFER.with_borrow_mut(|v| {
            v.resize(len, 0);
            v.as_mut_ptr()
        })
    }
    #[no_mangle]
    pub extern "C" fn simulate() -> usize {
        BUFFER.with_borrow_mut(|v| {
            *v = super::run(v).unwrap_or_else(|message| {
                serde_json::to_vec(&serde_json::json!({"error":message})).unwrap()
            });
            v.len()
        })
    }
    #[no_mangle]
    pub extern "C" fn output() -> *const u8 {
        BUFFER.with_borrow(|v| v.as_ptr())
    }
}
