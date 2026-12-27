# ⚾️ MLB Live

**The underground MLB stats command center.**

Live scores. Deep analytics. Real-time everything. All in one sleek React dashboard for the true baseball sicko.

> "Because box scores are for tourists."

[![Live Data](https://img.shields.io/badge/LIVE%20DATA-%E2%9C%85-brightgreen?style=for-the-badge)](https://github.com/D4nGuerrero/mlb-stat-underground)

---

## ✨ What It Does

MLB Live is a full-featured, production-ready web app that turns the official MLB Stats API into something actually *fun* and *useful*:

- **Real-time scores** with live WebSocket updates
- **Deep player & team profiles** with advanced metrics
- **Stat leaders & standings** that update on the fly
- **Postseason brackets** for every October since 1903 — pick a series, then open any game in Gameday
- **Built-in API explorer** so you know exactly where the numbers come from

Private repo. Public ambition.

---

## 🗺️ Pages & Routes

| Page            | Route                  | What You Get                                      |
|-----------------|------------------------|---------------------------------------------------|
| **Scores**      | `/`                    | Live & recent games feed. Click any game for details |
| **GameDay**     | `/game/:gamePk`        | Full box score, play-by-play, lineups, live updates |
| **Stats**       | `/stats`               | Advanced query engine (date ranges, filters, splits) |
| **Leaders**     | `/leaders`             | Top performers across every meaningful category   |
| **Standings**   | `/standings`           | Division + Wild Card races with magic numbers     |
| **Postseason**  | `/postseason/:year`    | Historical October brackets, series, and Gameday  |
| **Baseball Sim** | [dannyg.dev/baseball-sim](https://dannyg.dev/baseball-sim/) | Play at the plate, watch the defense or fast-forward a game. Moved to its own repo; the old game addresses now redirect there |
| **API Docs**    | `/docs`                | Exhaustive MLB Stats API reference + examples     |
| **Player**      | `/player/:playerId`    | Bio, career splits, xStats, recent form, charts   |
| **Team**        | `/team/:teamId`        | Roster, standings context, key contributors       |
| **Draft** | `/draft/:year` | Draft rounds, teams and player search |
| **Prospects** | `/prospects` | Affiliate games and Pipeline rankings |
| **Settings** | `/settings` | Appearance and mobile navigation |

Routes use the `/mlb/` base path. Static hosting serves the app shell from `404.html` for direct links.

---

## 🚀 Tech Stack

- **React 19** + **Vite**
- **Tailwind CSS** + **Lucide icons**
- **React Router v7**
- **react-datepicker**
- Custom `useMLBWebSocket` hook for real-time magic
- Theme context + clean component architecture

Built for speed, built to last.

---

## 🔧 Getting Started

```bash
# Clone the beast
git clone https://github.com/D4nGuerrero/mlb-stat-underground.git
cd mlb-stat-underground

# Install dependencies
npm install

# Start locally
npm run dev  # local access only
# For a trusted LAN, explicitly use npm run dev:lan

# Build for production
npm run build
```

Then open `http://127.0.0.1:5173/mlb/` and start digging.

---

## 🎯 Data Sources

- Official **MLB Stats API** (`statsapi.mlb.com`)
- WebSocket feeds for live game events
- Bundled Gameday data assets (see `mlb-atbat-data/`)

No scraping. No bullshit. Just clean, official data.

---

## 🔄 Roadmap (vibes only)

- [ ] Darker dark mode
- [ ] Custom stat dashboards
- [ ] Historical deep dives (Statcast-era)
- [ ] Mobile PWA perfection
- [ ] Public demo deployment (maybe)

---

## 🤔 Why "Underground"?

Because the surface-level MLB site is fine for casuals.
This one is for the people who actually care about **xERA**, **wOBA**, and why your favorite team is 3.2 wins behind Pythagorean expectation.

---

## ⚙️ License

Private. Touch at your own risk. Or fork it and make it weirder.

---

**Built with ❤️ and way too much baseball data.**

*Last updated: May 2026*  
*Repo size: ~5MB of pure stats juice*

---

> Questions? Bugs? Existential baseball crises?
> Open an issue. Or just stare at the live data until it makes sense.

On static hosts the video player skips development proxy URLs. Use `VITE_MEDIA_PROXY=true` only with a configured media proxy.

## Pipeline rankings

Production builds serve dated rankings by organization from the static site. The prebuild keeps the last complete snapshot for the same season if the refresh fails. A new season requires a complete refresh. Set `VITE_PIPELINE_PROXY=true` only when the host provides the same-origin `/mlb-data-graph` proxy. Local development uses the Vite proxy.

## Release checks

Use Node 22 and run the following from the repository root.

```sh
npm ci
npx playwright install chromium
npm run lint:gate
npm run test:app
npm run build
npm run test:smoke
```

The Pages workflow runs these checks before upload. The lint gate compares each diagnostic with its file, rule, source line and permitted count in `scripts/lint-baseline.json`. Run `npm run lint` for the full list. Remove baseline entries as the corresponding issues are fixed. The gate never rewrites its baseline.

The smoke test starts a loopback static server for `dist` and uses headless Chromium. It checks navigation, browser Back, an interrupted search, malformed storage, ranking retries, game-to-player navigation, an updated service worker and an offline reload. The recorded MLB responses in `scripts/fixtures/mlb.json` are trimmed to the fields needed for testing. The search fixture represents 50 matching names. The final-game fixture retains the 2024 World Series decisions and selected box score players. Career fixtures include Soto's 2022 trade, Ohtani's 2024 season and missing historical rates for Ruth.

Run `npm run test:live` separately after a season rollover, a dependency update or an upstream API change. It checks the current schedule boundaries, player search and career playoff data. Keep the recorded cases stable unless intentionally reviewing new source data. The production build still refreshes Pipeline data and falls back to a complete same-season snapshot. To build locally from the checked-in snapshot without that fetch, run `npx vite build`.

### Performance checks

Use `node scripts/benchmark.mjs path/to/baseline/dist` after building the candidate. With no comparison directory, the script runs only the current build. It writes raw samples and medians to `benchmark.json`. The [Phase 5 comparison](audit-evidence/phase5-search.json) used the original checkout at `e1fc7d2` and the application at `13b6052`, ten runs per build in alternating order.

The search benchmark measures a fresh browser context and a second visit in the same tab at 390 × 844. Readiness ends when the search field is visible. Search starts at Enter and ends when the first link appears or the preview indicator disappears. The harness records static response bytes, logical API calls, longest reported task and JavaScript heap after garbage collection. External media is blocked and MLB data is replayed locally. These samples include automation overhead. They do not predict live API latency, device performance or installation speed. Inspect individual samples before interpreting small median differences.

After deployment, check a direct player link, the offline shell, a current ranking selection and both video feeds on the published host. Local static tests cannot confirm host redirects, CDN authorization or live game availability.
