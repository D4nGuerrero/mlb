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
