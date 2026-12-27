# MLB Live application audit

**26 December 2026 · Production build · Commit `82410a330382df1559e9a514d2d4eeb5f877589f`**

## Executive summary

A user can select **Regular Season** and see Spring Training numbers, select **Minors** and see MLB splits, or return to October Facts and find no World Series participants in 123 years. These are the first product defects to fix. They produce plausible-looking answers under the wrong heading. The default development command also enables network access on a Vite version covered by a critical advisory.

The app already has effective route splitting, useful mobile box scores, reusable controls and fast repeat navigation. Keep them. The biggest delays come from **how much data each interaction requests** and **how many rows are rebuilt at once**. The clearest separation of costs was All-Time Complete Leaders, which spent 18.00 seconds fetching sequential pages, versus clearing a draft search, which took 811 ms with zero data requests. These need different fixes.

- **Find a player.** “Soto” returned names in 106 ms. Finishing previews took 2,221 ms, 51 API calls and 92 image requests. The first two players switched places while the results were actionable. Back lost the query.
- **Read a statistic.** Selected player totals mostly matched the MLB source. Failures clustered around changing scope, partial data, fielding positions and rounding. The app needs explicit season, level and game-type boundaries before wider caching.
- **Use it on the road.** On a 390 px phone the offline notice covered all six bottom navigation targets. At 768 px the More menu was entirely outside the visible navigation strip. In Complete Leaders the selected statistic can be offscreen even though rank and name are pinned.
- **Ship safely.** Build and four existing tests passed. ESLint reported 57 errors and 2 warnings. The test suite and deploy workflow do not protect the workflows that failed here.

**Recommendation** — keep the React/Vite static app. Fix the demonstrated correctness and access failures, then reduce requests and bound rendering. No evidence here justifies a rewrite, database, global state framework or new runtime dependency. No application fixes were made.

[Performance benchmarks](#performance-benchmarks) · [Search evaluation](#search-evaluation) · [Data checks](#data-integrity-cross-checks) · [Detailed findings](#detailed-findings) · [Roadmap](#prioritized-implementation-roadmap) · [Coverage and limits](#coverage-and-limits) · [Measurement data](audit-evidence/measurements.json)

**44 findings** across five areas, with 1 Critical, 19 High, 23 Medium and 1 Low. The Critical rating applies to the development configuration.

[Security and reliability](#security-availability-and-trust) · [Baseball data](#baseball-data-and-calculations) · [Search and performance](#search-retrieval-and-rendering) · [Interface and accessibility](#interface-simplification-and-accessibility) · [Engineering and delivery](#code-quality-architecture-and-delivery)

## Application scorecard

Judgment on the tested build. A 5 indicates usable core workflows with material recurring friction. An 8 would require dependable behavior under the tested edge cases. These ratings are independent of Lighthouse.

| Category | /10 | Basis |
|---|---:|---|
| Performance | 6 | Warm navigation is quick. Initial media, full-table work and serial career retrieval dominate the slow paths. |
| Search responsiveness | 6 | Early names, working Enter submission and effective HTTP cache. Slow broad previews, unstable ordering and blocked resubmission. |
| UI design | 7 | Distinct scoreboard, bracket and box score. Muted labels, inconsistent light surfaces and repeated control panels dilute hierarchy. |
| User experience | 5 | Profiles and game details link well. Back loses searches, partial failures look empty and the selected context can be misleading. |
| Mobile responsiveness | 5 | Useful adapted game views and horizontally scrollable tables. Hidden navigation and obscured actions impede completion. |
| Accessibility | 4 | Some good native links, dialogs and keyboard controls. Core sorts are click-only, multiple controls lack names and text contrast repeatedly fails. |
| Code quality | 5 | Helpful pure baseball helpers alongside duplicated rules, unguarded effects, unused code and a hook-order violation. |
| Architecture | 6 | Appropriate static SPA with route chunks and shared UI. Data access, cache ownership and player scope are fragmented. |
| Maintainability | 4 | Four screens exceed 2,800 lines. High change cost, very limited regression tests and no lint/test deployment gate. |
| Data integrity | 4 | Numerous source matches, including a traded season. Wrong-level rows, stale responses and partial postseason facts undermine trust. |
| Reliability | 5 | Score retry and schedule caching work. Storage exceptions can blank the app, watch edits can reverse, and several partial failures are silent. |

## Performance benchmarks

### Method

Built a clean Git archive of the commit in a temporary directory, using the workspace's installed modules. This isolated the prebuild rankings write and existing `dist`. The real `npm run build` fetched all 31 Pipeline selections, then built 2,388 modules in 4.01 s of Vite time. Served with Vite preview on loopback under `/mlb/`. Windows, Node 26.15.1, React 19.2.7, Vite 8.0.16, Playwright 1.66.1, headless Chromium 161.0.8219.4, America/Chicago. The deploy workflow uses Node 22 and GitHub Pages. Local preview has proxy routes Pages does not supply.

Times below are lab observations. Real MLB requests, normal network and CPU unless specified. No CDN purge, so “cold” means empty browser state. Each of three fresh desktop contexts per route was followed by a same-context navigation after service worker readiness. Warm includes browser and service worker caches, with a fresh document. These runs are too few to infer p95, field INP or a service SLA.

**Ready** is the next animation frame after matching route content in rendered body text. Markers were the no-games message, Player Search, Ohtani's 2018 row and P. Crow-Armstrong. Scores mounts adjacent days too, so this is a first empty-slide marker. Timings do not guarantee the launch animation has cleared or images have decoded. The [raw samples](audit-evidence/measurements.json) include paint timings, long tasks, request start, completion, cache hints and statuses. The request field `ms` comes from Playwright response timing. Offsets `at` and `end` come from driver events and can differ due to event delivery. Fetch counts are browser calls. Cached/coalesced responses can share a transfer. Summed body bytes include only positive reported sizes, exclude headers and can undercount. No negative cache-size artifacts were counted.

| Direct navigation | Cold ready median (range), ms | Warm ready median (range), ms | FCP cold / warm, ms | LCP cold / warm, ms | Fetches per load |
|---|---:|---:|---:|---:|---:|
| Scores, Dec 26 | 1,469 (879–1,741) | 425 (397–434) | 376 / 56 | 376 / 56 | 5 |
| Stats, empty watchlist | 790 (609–961) | 464 (442–546) | 392 / 48 | 392 / 48 | 0 |
| Player 660271 | 1,147 (1,065–1,361) | 431 (430–567) | 284 / 84 | 1,188 / 460 | 4 |
| Leaders, quick HR | 1,041 (1,026–1,137) | 487 (452–537) | 308 / 52 | 308 / 52 | 1 |

Local Largest Contentful Paint often tracked the initial shell. The worst recorded layout-shift sum for these loads was 0.013. A separate Prospects visit reached 0.079. Low aggregate shift does not guarantee a stable search target.

**Lighthouse 13.9.1** — one mobile simulation per route, 150 ms RTT, 1,638.4 Kbps, 4× CPU slowdown. Separate test conditions. Best Practices scored 100 on all three. Accessibility scores cover only the states Lighthouse saw.

| Route | Performance / accessibility | FCP | LCP | Total blocking time | Transfer |
|---|---:|---:|---:|---:|---:|
| Scores | 83 / 98 | 2.42 s | 4.06 s | 64 ms | 1.24 MB |
| Stats | 84 / 98 | 2.42 s | 4.06 s | 52 ms | 1.19 MB |
| Player 660271 | 74 / 95 | 2.34 s | 6.38 s | 102 ms | 1.45 MB |

### Interaction and network costs

Unless noted, these are individual production traces. Table timings start at the click or input event and end after the DOM condition and two animation frames. Timings include rendering and frame scheduling. Long tasks are main-thread tasks of at least 50 ms. They do not identify the precise function responsible.

| Workflow | Measured cost | Interpretation |
|---|---|---|
| Stats → Leaders → first profile → Stats | First cycle 128 / 383 / 45 ms. Next five medians 45 / 51 / 45 ms | Same-document navigation with loaded chunks and browser caches, separate React observation run. |
| Scores, July 4 2025 | Selected schedule 534 ms, 23,219 B. Five dates 110,411 B combined. Next day 1 new fetch, back 0 | Adjacent dates improve day switching. Off-season speculative requests have less value. |
| Ohtani, one cold run | Bio 252 ms, then regular 87 ms and postseason 77 ms. Two regular calls. | External latency plus a frontend dependency and duplicate work. One regular response had no distinct positive transfer. |
| Quick → Complete batting | 868 ms, 255,975 B, 751 unique players, 250 rows initially, 135 ms task | API plus building the table. |
| HR descending → ascending | 767 ms, 255,780 B, longest task 198 ms | Same pool downloaded again. |
| AVG descending → ascending | 571 / 370 ms, 51,834 / 52,139 B, 135 qualifiers | The first switch changes eligibility. Reversing the same column repeated the request. |
| AL → NL, qualified AVG | 72 / 102 ms, 67 / 68 rows, 0 fetches | Local filtering. Catcher and Dominican Republic filters also reused the available pool. |
| NL AVG, 2026 → 2024 | 447 ms, 49,773 B, 69 displayed | New season warrants new data. |
| Show more | 250 → 500 rows in 249 ms, then 750 in 383 ms. 12,175 → 18,175 page elements, 0 fetches | Frontend work increases with retained rows. |
| All-Time Complete batting | 23 successful pages, offsets 0–22,000. 8,344,259 B. First request start to last finish 17,997 ms. Then 98 and 134 ms tasks. | Sequential external round trips dominate. First rows verified as Bonds 762, Aaron 755, Ruth 714. |
| Team Leaders | 30 successful fetches, only 24,588 B combined | Request count and all-or-nothing failure behavior outweigh body size. |
| Draft 2025 | One 396 ms, 245,247 B response. 615 picks, 19,420 elements. Eli → Willits 235 ms. Clear 811 ms with a 581 ms task, 0 fetches. | Strong local rendering bottleneck. Changing to 2024 took 1,452 ms with 346 and 486 ms tasks. |
| Player tabs | Logs 1 call, Splits 5, Awards 22, Minors career 20, Transactions 3 including a 671,372 B historical archive | The cost depends heavily on the selected panel. |
| Texas Roster Impact | Exodus 53 fetches, Acquisitions 19. League run reached 32 calls at its first team before cancellation. | Repeated individual enrichment. No total extrapolated for the full league. |
| Prospects, Texas | 43 fetches, 482,829 B. With proxy 404, one fallback JSON transferred 1,421,236 B and expanded to 5,409,553 B. | Preview can mask the static-host cost. |
| Game 775296 | 7 fetches in the initial survey, 209,128 B. Feed 269 ms, 151,819 B. Content URL requested three times. | Shared content and live update scheduling merit separate treatment. |

**Memory and rendering.** A separate run without a React hook forced two garbage collections per checkpoint. Stats → Leaders → player → Stats loops 1, 4, 8 and 12 ended at 5.12, 5.89, 6.20 and 6.40 MB JS heap. After 7.5 s idle it was 6.40 MB. DOM counters stayed at 176 nodes, 191 listeners and one document at those checkpoints. A 250-row leaderboard reached 10.46 MB and returned to 6.56 MB on Stats. This does not establish a leak. Long-lived maps still have no eviction guarantees. These figures omit GPU memory, image decoding and browser process overhead.

**Attribution.** The tracked app is a client SPA, public assets and build scripts. There is no owned API server, SQL/ORM layer, database query or index to profile. Observed MLB times combine network, edge cache and upstream processing. Separate service-internal timings are unavailable. The client controls sequencing, duplication, parsing, rendering and fallback semantics. No estimates below are measured post-fix savings.

## Search evaluation

Search is explicitly submitted. Sequential key entry used approximately 30 ms per character followed by an intentional 200 ms pause before Enter. Zero requests began before submission. A debounce for the current form would add delay. If suggestions are added, give them separate cancellation and timing. First and settled times are animation-frame observations from submit to a name or terminal message and to disappearance of the preview progress state. Settled excludes outstanding image loads. The last-input column includes the test pause and driver overhead.

| Query | Results | Last input → first, ms | Submit → first / settled, ms | API / image calls |
|---|---:|---:|---:|---:|
| Shohei Ohtani, fresh query | 1 | 621 | 360 / 434 | 2 / 2 |
| Same immediately repeated | 1 | 276 | 22 / 22 | 2 / 0 |
| Ohta | 2 | 496 | 204 / 468 | 3 / 3 |
| Ohtnai | 0 | 689 | 280 / 280 | 1 / 0 |
| Tyler O’Neill | 1 | 675 | 342 / 644 | 2 / 2 |
| Tyler O'Neill | 1 | 323 | 72 / 89 | 2 / 0 |
| Aaron Judge | 1 | 532 | 263 / 613 | 2 / 2 |
| Mike Trout | 1 | 651 | 411 / 779 | 2 / 2 |
| Judge | 6 | 509 | 115 / 328 | 7 / 13 |
| José Ramírez | 14 | 384 | 129 / 694 | 15 / 29 |
| Jose Ramirez, after accented query | 14 | 1,052 | 339 / 354 | 15 / 0 |
| Soto | 50 | 384 | 106 / 2,221 | 51 / 92 |

Ohtani values are medians of three pairs, two desktop contexts and one mobile. The route was already ready. Other rows are single observations with varied prior cache state. Both Ramírez spellings yielded the same 14 distinct IDs and Cleveland first. Both apostrophes resolved the same Orioles player. Ohta placed Shohei first. A misspelling and a nonsense string reached the empty state. A separate search-only Smith probe returned 50 unique IDs. A 50-person response does not prove the complete population was returned. No duplicate IDs were established in these samples.

A lightweight React DevTools commit hook in a separate production run counted 15 commits containing all 14 Ramírez rows with React's performed-work flag, or 210 row appearances. Editing the query once more marked all 14 again. These flags indicate component work. They do not quantify CPU time per component. The script did not run during search timing. A direct four-ID MLB people request returned the corresponding season HR values 30, 18, 27 and 22 for Ohtani, Judge, Soto and Trout. This supports a bounded batch experiment. It does not prove every active, retired, minor or two-way record has equivalent hydration.

## Data integrity cross-checks

Compared actual rendered tables with separate `/api/v1/people/{id}/stats?stats=career,yearByYear&group=…&sportId=1&gameType=R` and `P` responses. Recorded URLs, rows and selected fields are in `dataChecks` and `directProbes` in the evidence. The comparison uses a separate aggregate from the same publisher. Independent scorekeeping was outside scope. Results describe the audit snapshot.

| Player or game | Check | Result |
|---|---|---|
| Shohei Ohtani 660271 | 2024 regular 159 G / 54 HR, playoffs 16 G / 3 HR. Career 310 regular / 12 playoff HR. | Matched in stable Career view. Game Logs merged 175 games. |
| Juan Soto 665742 | 2022 WSH 101 G / 21 HR + SD 52 / 6 = 153 / 27. Regular career 271 HR. | Correct total and no double count. Postseason rate discrepancy below. |
| Clayton Kershaw 477132 | Regular 2,855.1 IP / 2.53 ERA / 1.02 WHIP. Playoffs 196.2 / 4.62 / 1.14. | Matched. Preserve outs-based innings arithmetic. |
| Babe Ruth 121578 | 714 HR / .342 AVG / 1.164 OPS regular, 15 playoff HR. | Matched those fields. Historical missing denominators need care. |
| Aaron Judge 592450 | 386 HR / 1.020 OPS regular and 17 / .822 postseason. | Matched. |
| Mookie Betts 605141 | Source has three 2024 fielding positions. | UI omits position and totals appearances. See D05. |
| 2024 World Series | Bracket LAD 4–1, Game 5 LAD 7–6 NYY, game ID 775296. | Bracket, series and box score agree. |

## Detailed findings

**Evidence key** — Observed = reproduced in production browser or API. Injected = controlled delay, failure, clock or fixture in an isolated browser. Source = confirmed code or configuration with unmeasured runtime impact. Risk = a possible consequence that remains unverified. Severity reflects user impact and exposure. Effort is a planning estimate including focused tests for one engineer. **S** ≤ 1 day, **M** 2–4 days, **L** 5–10 days. Shared work overlaps. Each entry names the principal regression to test.

### Security, availability and trust

#### R01 · Critical · The default development command enables network access on a vulnerable Vite version

- **Source and advisory.** `package.json` uses `vite --host`. The lockfile and installation use Vite 8.0.16. The [reviewed Vite advisory](https://github.com/advisories/GHSA-p4f5-76q4-ffq7) describes remote code execution on network-exposed development servers in this range and identifies 8.1.7 as a patched release on this line. Network reachability and exploitation were not tested. This does not establish a compromise or an equivalent vulnerability in static Pages files.
- **Cause and action.** The normal dev command binds beyond localhost. Default to loopback, explicitly opt into trusted LAN testing, and upgrade to a compatible patched version after lockfile and production smoke tests. The lock audit counted 23 affected package entries including 2 critical, 9 high, 11 moderate and 1 low. The second critical entry was [cross-spawn 7.0.6](https://github.com/advisories/GHSA-ghv9-86vm-4v8m). The runtime-only audit had 1 high and 1 moderate entry in React Router and its DOM wrapper. Review the full advisory set, including [link handling](https://github.com/advisories/GHSA-wrjc-x8rr-h8h6), against this client-only router. No exploit was attempted.
- **Benefit and risk · S for containment, M for upgrades.** Removes default development exposure and reduces known dependency risk. Check LAN device access, Node 22 builds, PWA generation and nested links. No obvious embedded API credentials surfaced in tracked runtime, build scripts or workflow review. Git history and host secrets were outside scope.

#### R02 · High · Invalid saved data or a failed write can blank the application

- **Injected.** In a disposable origin set `mlbWatchlist` to the valid JSON object `{}`, visit Stats and submit a player. Rendering failed with `.some is not a function`. Throwing `QuotaExceededError` only for that key blanked Stats on mount. Both lost the shell. See the [blank result after invalid storage](audit-evidence/watch-invalid.png).
- **Cause and action.** `StatsApp.jsx:860–902,1348–1356` accepts parsed data without an array check and writes without a guard. `App.jsx` has Suspense but no route error boundary. Validate IDs and shape on read, keep an in-memory fallback on failed persistence and offer a targeted reset. Use the existing storage helper with a validated parser. Keep route-level recovery inside navigation.
- **Benefit and risk · M.** A single damaged preference cannot lock out search. Preserve valid legacy entries and never silently overwrite an unreadable list. Check other direct writes in Scores and Leaders.

#### R03 · High · A refresh reverses deliberate watchlist changes

- **Injected.** Watch Mike Trout, reload Stats, delay the individual refresh 1.9 s, click Unwatch. [Empty list](audit-evidence/watch-removed.png) became [saved again](audit-evidence/watch-restored.png) when the response completed.
- **Cause and action.** `StatsApp.jsx:899–930` replaces current state with an earlier snapshot. Stats owns a second persistence path alongside `useWatchlist.js`. Merge refreshed details by numeric ID into **current** membership, guard stale refreshes and use one writer. Only refresh entries that need it.
- **Benefit and risk · M.** Preserves additions, removals and ordering. Test Clear all, changes from profiles and prospects, multiple tabs and offline edits. Do not strip metadata from differently shaped entries.

#### R04 · High · Failures can look like legitimate empty statistics

- **Injected.** A JSON 503 on regular year-by-year requests produced [0 seasons and no career stats](audit-evidence/failed-season.png) while playoffs were populated. A 503 in Hot & Cold showed “No qualified” for both lists. A preview 429 silently left [all dashes](audit-evidence/preview-failure.png). A search 429 showed only `HTTP 429`, a Leaders 503 only `HTTP 503` and offline search [Failed to fetch](audit-evidence/offline.png). A bio failure did retry once. The visible Scores Retry recovered on restored connectivity.
- **Cause and action.** `PlayerPage.jsx:1315–1332,3857–3903` reads non-OK JSON as data. The primary effect lacks a rejection handler. `StatsApp.jsx:965–1003,1025–1057` discards rejected preview results and logs feed errors. `client.js:35–96` has no timeout and no 429 policy. Use a consistent status check, deadline and typed outcomes for empty, partial, aborted, stale and failed loads. Show last good data only with correct scope and timestamp. Offer scoped Retry and honor Retry-After on rate limits with a bounded backoff.
- **Benefit and risk · M.** Distinguishes missing stats from service outages and limits indefinite waits. Never automatically retry cancellations or turn a broad search into a retry storm.

### Baseball data and calculations

#### D01 · High · Late responses overwrite the selected competition

- **Injected with real data.** Ohtani → Career → Spring Training → Regular Season. Delayed `gameType=S` by 2.6 s. Regular completed at trace +2,164 ms and Spring at +4,744 ms. The regular label remained, but 2026 changed from **139 G / 523 AB** to **6 G / 13 AB** and the 2024 HR column fell from 54 to 2. [Before](audit-evidence/season-correct.png) · [After](audit-evidence/season-stale.png)
- **Cause and action.** The two effects in `PlayerPage.jsx:3857–3874` unconditionally publish responses. Key results by player, level, game type and requested groups. Only commit the current key, including errors. Clear mismatched rows or show a pending state while switching. Cancel obsolete unshared fetches. Apply the same rule to postseason level changes.
- **Benefit and risk · M.** Prevents the most damaging silent error. Test reordered success and failure, rapid MLB/Minors changes, profile navigation and Back. Preserve a separately scoped regular-season summary where intentional.

#### D02 · High · Minors splits display major-league data

- **Observed.** On 660271 → Splits → 2026, switch [MLB](audit-evidence/mlb-splits.png) to [Minors](audit-evidence/minor-splits.png). The breakdown and monthly values were identical, including 179 AB vs left and 344 vs right. The Minors monthly response identified **sport 1 in all seven rows**.
- **Cause and action.** `utils/playerSplits.js:154–204` omits the sport filter for Minors and trusts the first block. `PlayerPage.jsx:190–201` also includes winter, independent, NPB, KBO and international sports under Minors. Define which competitions the control covers, explicitly request and validate each supported sport, filter returned splits and label mixed competitions. Return an honest empty state when unsupported.
- **Benefit and risk · M.** Prevents MLB results masquerading as minor-league records. Preserve access to international history. Combine counts and denominators correctly across levels and stints, avoiding duplicate totals.

#### D03 · High · Historical splits mix current and selected years

- **Observed and clock-controlled.** Selecting 2024 requested monthly 2024 figures and three windows ending Dec 26, 2026. With the browser clock set to July 4, 2026 and real API responses, the [same 2024 panel](audit-evidence/mixed-years.png) included “Last 7 Days” with 30 AB from June 27–July 4, 2026. `StatsApp.jsx:1031–1041` also used UTC dates Dec 17–27 for “Last 10 Days” on local Dec 26.
- **Cause and action.** `playerSplits.js:163–176` constructs rolling windows from today independently of season. Hot & Cold subtracts N days then serializes to UTC. Define the baseball date and inclusive endpoints once. Suppress rolling windows on historical views or anchor them to an explicitly dated endpoint in that season. Label the date range. Test whether both endpoints are counted before changing window length.
- **Benefit and risk · S–M.** Comparable rows, fewer irrelevant fetches. Test midnight, DST, postseason, off-days and dates near Opening Day. Rolling-calendar days and last N games differ.

#### D04 · Medium · Game logs combine phases without identifying them

- **Observed.** [Ohtani 2024 Game Logs](audit-evidence/playoff-log.png) opened on October 30 with .230 AVG. The response held 159 regular, 5 Division Series, 6 Championship Series and 5 World Series games. Career lists 159 regular games at .310 and 16 playoff games at .230.
- **Cause and action.** `PlayerPage.jsx:2437–2469,4186–4206` requests `R,P`, drops game type and hides the period selector. Preserve the field, mark the postseason boundary and offer Regular / Postseason / Both. Distinguish game counts from cumulative rates and their reset.
- **Benefit and risk · S–M.** Readers can reconcile the log with season totals. Preserve doubleheaders, game links, sort order and playoff-only years.

#### D05 · Medium · Fielding hides position and sums position appearances as games

- **Observed.** [Betts fielding](audit-evidence/fielding.png) shows repeated years without a position. In 2024 the source returned 2B 18 G, SS 65 and RF 43. The footer says 1,728 G across positions versus 1,654 career hitting games. These are different measures. The comparison alone cannot establish the number of distinct defensive games.
- **Cause and action.** `PlayerPage.jsx` fieldCols and `buildPlayerCareerRows` omit the split position. `careerTotals.js` sums games over every team row. Show position on each row, provide by-position totals and label combined counts as appearances. Use an authoritative distinct-game total if available.
- **Benefit and risk · M.** Prevents identical-looking seasons and overinterpretation of G. Preserve multi-position games, DH, multi-team years, and avoid adding overlapping outfield aggregates.

#### D06 · Medium · Locally calculated rates and missing denominators can mislead

- **Observed and source.** Soto's postseason footer is .537 SLG / .926 OPS. MLB career P returns .538 / .927. His 45 H, 8 doubles, 0 triples and 11 HR give 86 total bases in 160 AB. `(86/160).toFixed(3)` produces `0.537`. Ruth's playoff career response omitted OBP and OPS, while the UI derived .463 and 1.207. Those two historical rates could not be verified.
- **Cause and action.** `careerTotals.js:25–124` rounds via binary floats, sums rounded rates for OPS, treats missing counts as zero, returns zero ERA/WHIP without outs and excludes teamless rows even when no stint exists. Prefer official matching aggregates where available. For derived totals, use exact integer counts, documented rounding, explicit denominator checks and per-season fallback to a lone total. Mark estimated or incomplete rates.
- **Benefit and risk · M.** Restores agreement at rounding boundaries. Keep the verified 2022 Soto stints and Kershaw outs intact. Do not sum a season total and its component rows. A live player with only a teamless season was not confirmed.

#### D07 · High · Career numbers can be labeled as current season in search

- **Injected.** An active test batter with a career block and no season block rendered [2026, 250 HR and 850 RBI](audit-evidence/preview-career.png). These values were deliberately synthetic. Prevalence in live records is unknown.
- **Cause and action.** `StatsApp.jsx:210–245` determines the label before the fallback. Pitcher fallback can also retain pitching labels over a hitting block. Return a matched tuple of scope, season, stat group and values. Use Career explicitly, or report no season line. Reuse that mapping in stored previews.
- **Benefit and risk · S.** Prevents an inflated stat from being read as a current result. Check prospects, inactive players, injured players and two-way roles.

#### D08 · High · October Facts can cache an incomplete history for six hours

- **Observed twice.** Open 2024 → Facts, return to Bracket as the first rankings appear, then reopen Facts. [27 Yankees titles appeared beside “No World Series teams in this window”](audit-evidence/facts-incomplete.png). No new fetch occurred on return. Delaying World Series calls reproduced it with the same 64 cumulative fetches before and after.
- **Cause and action.** `usePostseasonFacts.js:75–166` marks the first pass fresh and loading complete. Cleanup stops the second pass. The next visit accepts that partial cache. Individual failures can also become null facts. Track completed sections, expose pending counts, resume missing keys, and only apply a full freshness timestamp to a complete snapshot.
- **Benefit and risk · M.** Eliminates false historical claims. The full path schedules 1 awards + 30 general + 120 round + 1 current bracket requests before retries. Load sections on demand or precompute closed years if profiling still warrants it. Preserve live corrections, historical formats and franchise mappings.

#### D09 · Medium · Impact cards show contradictory signed changes

- **Observed.** [Texas acquisitions](audit-evidence/delta.png) displayed Cal Quantrill's ERA change from 6.04 to 2.86 as `+-3.18` and WHIP as `+-0.41`.
- **Cause and action.** `StatsApp.jsx:770–835` prefixes a plus for improvement while subtracting the raw metric. Missing values enter comparisons as zero. Format the signed difference once, independently of whether lower is better. Treat missing inputs as unavailable.
- **Benefit and risk · S.** Keeps magnitude, sign, arrow and color consistent. Test lower-is-better pitching, positive batting, ties, nulls and genuine zeros.

#### D10 · Medium · Matchup context can drift across games and opponents

- **Observed request, display risk.** The completed 2024 World Series game requested `vsPlayerTotal` for IDs 657077 and 621111 with `season=2026`. An incorrect on-screen matchup was not established.
- **Cause and action.** `features/gameday/hooks/useVsStats.js:3–44` uses the system year, caches by player pair only, and falls back to the last pair's result when a lookup is missing or null. Pass the intended game season or explicitly label a present-day comparison. Bind the UI to one complete key and skip unused requests. In `PlayerPage.jsx:2761–2797` guard opponent **search** separately from matchup selection.
- **Benefit and risk · S–M.** Avoids previous-player flashes and off-season mismatches. Test a mid-inning substitution, no prior matchup, historical game and career/season switching. No live substitution race was observed.

#### D11 · High · Missing ERA ties for first place with a real zero

- **Reproduced in the production source functions using synthetic rows.** Run `rankTeams` and `rankRowsByStat` from `StatLeaders.jsx:462–543` with three entries, each 200.0 innings, ordered by ERA ascending, season 2026. For inputs `[null, "0.00", "1.30"]` both returned ranks **1, 1, 3**, keeping the missing result ahead of the real zero. This proves the comparator behavior. The frequency of such inputs in live qualified pools is unknown.
- **Cause and action.** `parseSortValue` turns absent, blank and unparseable rates into zero. The passing missing-stat test targets `utils/appData.js`, a different helper. Keep missing rates distinct, sort them last in both directions and exclude them from ranked ties. Check the similar fallback in `PlayerPage.jsx:977–996`. Document the eligibility rule for each scope. The player table additionally uses fixed season thresholds of 502 PA, 486 outs or 100 chances even for partial seasons.
- **Benefit and risk · S–M.** Avoids awarding a rank to an unreported stat. Preserve real zeros, ties, ordinal gaps, innings in outs and valid negative values. Include early-season, shortened-season and historical fixtures before altering eligibility.

### Search, retrieval and rendering

#### P01 · High · Broad searches load full histories and rebuild the list for each response

- **Observed.** [Soto](audit-evidence/search-results.png) had a 66 ms search request but 2,221 ms to finish. 86,621 reported API body bytes, 38 writes to an empty watchlist, 50 results and 50 detail calls. [Ramírez](audit-evidence/search-accent.png) generated 15 calls. The React commit sample above confirms repeated row work.
- **Cause and action.** `StatsApp.jsx:932–999,1340–1360` awaits groups of six, hydrating both disciplines, season, career, year-by-year and roster entries for every match. Each result maps and sorts the list and creates another watchlist array. Preserve instant identity results, batch visible IDs with `/people?personIds=…`, request only fields needed for those rows, and load further previews on demand. Publish one keyed update per batch, skip unchanged storage, preserve unchanged row references. Measure before adding row memoization.
- **Benefit and risk · M.** Fewer requests, parses and commits. A proposed 10-ID batch would need at most five detail requests for 50 rows if equivalent hydration is proven. This is a target. Match by ID, tolerate out-of-order and absent people, preserve retired-team context, two-way roles and partial success.

#### P02 · High · An editable query can disagree with results and actionable rows move

- **Observed and injected.** During a 2.2 s delayed Ohtani search, entering Mike Trout and pressing Enter produced [Trout in the field with Ohtani below](audit-evidence/search-mismatch.png). The submit control was disabled. During preview enrichment, Judge → Trout correctly ended on Trout but all six prior detail calls continued, nine total calls. For Soto the first two IDs changed from 642397 / 665742 at 106 ms to the reverse at 646 ms.
- **Cause and action.** `StatsApp.jsx:180–208,932–1001,1296–1327` advances the sequence only on submission. The form blocks replacement while searching, never aborts the fetch, and re-ranks on games played after every preview. Separate submitted and edited terms. Allow a different query to supersede the pending one, abort obsolete work, invalidate on clear and display “Results for …”. Rank exact name, current MLB status and stable tie-breaks once. Avoid moving a hovered or focused row. The current “active players first” wording does not match MLB-first sorting.
- **Benefit and risk · M.** Reduces wasted traffic and wrong-player clicks. Preserve keyboard focus by player ID and retain sequence checks even when cancellation fails.

#### P03 · Medium · Search loses context on Back and makes recovery harder

- **Observed.** Enter left focus on BODY. Tab reached Submit before results. Links were usable with Tab and Enter. No arrow-key result picker or count announcement. [Back after opening Soto](audit-evidence/search-lost.png) returned to [an empty form](audit-evidence/stats-empty.png). Misspelling Ohtnai used the same red error treatment as outages.
- **Cause and action.** `StatsApp.jsx:402–419,1208–1247,1296–1357` blurs unconditionally. The saved return state covers analysis views but omits term, results and search scroll. Preserve submitted query in URL/history and reuse a short-lived keyed result snapshot on Back. Restore focus and scroll after rows exist. Add a visible label and polite final count, a distinct empty state with partial-name guidance and a path to retry. Keep native result links. Add combobox keys only with real suggestions.
- **Benefit and risk · S–M.** Faster repeat exploration without a new search index. Prefer a small cache of recent IDs and names. A full local roster index risks missing historical and minor players. Test stale data, blank queries, native Back and mobile keyboard behavior.

#### P04 · High · All-Time Leaders blocks every result behind the full history

- **Observed.** [All Time](audit-evidence/all-time.png) made 23 serial 1,000-row page requests. No published result until all completed. `StatLeaders.jsx:713–754,842–863` combines all pages before ranking. A later page error discards the display. Sort state is in the request key even though the career URL ignores sort.
- **Action.** Reuse one completed career pool per sport and group across sorts. Show page progress and a cancel action immediately. Retain completed pages for retry. For the first visible result evaluate a server-ranked short list only when it exactly matches the selected eligibility, league, position and country. Otherwise display explicit progress until global ranking is valid. After reading totalSplits, test modest parallel paging only if order is stable and rate limits permit.
- **Benefit and risk · L.** Reuse avoids repeated transfers. Progress improves perceived latency only. Test paging boundaries, duplicates, ties, missing pages and changing filters. Never present a partially loaded local top 250 as final.

#### P05 · High · Complete Leaders refetches equivalent pools and grows the DOM

- **Observed.** Same-season HR reversal downloaded another 255,780 B. AVG reversal fetched the same qualified cohort again. Show more grew to 18,175 page elements at 750 rows. The first 751-player MLB response equaled totalSplits. `StatLeaders.jsx:714–741,835–863,1073–1098,1420–1500` also breaks after one non-career page regardless of total.
- **Cause and action.** Separate data keys from view state. Sort the complete pool locally when identity, group, year, qualification and scope are unchanged. Check reported totals and page incomplete responses. Use bounded pages or round-sized windows with Previous/Next, sticky identity, count and saved position. Avoid clearing the entire table on local sorts. Current URL state is worth retaining.
- **Benefit and risk · M.** Avoids redundant downloads and caps layout work. Changing from all to qualified is a real data change. Verify full cohort equality, stable ranks, ties, missing values, keyboard focus and deep Back navigation. Non-MLB truncation remains an unverified risk.

#### P06 · Medium · Team rankings depend on 30 separate successful responses

- **Observed.** `StatLeaders.jsx:297–314,690–712` issues all 30 MLB club fetches together with `Promise.all`. A direct `/api/v1/teams/stats?stats=season&group=hitting&season=2026&sportIds=1&gameType=R&limit=100` probe returned 30 distinct clubs in one response.
- **Action.** Compare every field and team ID for the supported scopes before using the bulk endpoint. Handle partial results explicitly. Retain per-club fallback for unsupported cohorts with limited concurrency. Resolve league membership for the requested season. The current AL ID set is applied across years.
- **Benefit and risk · M.** Possible reduction from 30 calls to one on verified scopes. Check historical relocations, league changes, all-time mode, team totals versus player totals and partial failures. Bulk parity beyond row identity remains unverified.

#### P07 · High · Draft filtering rebuilds hundreds of richly formatted cards

- **Observed.** [2025 draft](audit-evidence/draft.png) has 615 picks, 19,420 page elements, 79 image requests at capture and a 140 ms initial task. Clearing a single-match filter cost 811 ms, including a 581 ms task.
- **Cause and action.** `DraftTracker.jsx` maps every group and pick even though photos are already lazy. Preserve full-data filtering, render a bounded number of rounds, provide round jumps and an accessible way to reveal further picks. Reuse normalized search strings and formatters where the CPU trace supports it. Keep input responsive while the list updates.
- **Benefit and risk · M.** Less synchronous DOM creation and fewer offscreen cards. Test supplemental and compensation rounds, pick order, “showing” counts, browser find, print and scroll restoration. The 28 displayed groups are not necessarily 28 numbered rounds. Label them “rounds and supplemental groups” if retaining that count.

#### P08 · Medium · Player and game screens repeat fetches and preload secondary data

- **Observed.** Regular year-by-year was requested twice per default Ohtani load. Game content was requested three times on completed game 775296. Both traces showed just one distinct positive body size for the duplicated URL. Minors fetched 10 sports × 2 game types. Awards started 22 calls. Transactions fetched overlapping five- and 50-year windows and the 9.36 MB decoded historical file for Ohtani.
- **Cause and action.** `PlayerPage.jsx:2024–2104,3269–3336,3441–3460,3804–3903` maintains separate career, options and postseason arrays. `useGameContent.js:7–39` triggers on mount and scoring-count initialization. Share a keyed regular result across summary, table and year options. Start independent bio and likely MLB stats together only where the level is known. Fetch newly opened award details and older trade history on demand. Skip the pre-2009 file only when eligibility is known. Initialize a scoring baseline before requesting changed highlights.
- **Benefit and risk · M.** Fewer frontend parses, less critical-path work and fewer overlapping requests. Do not assume duplicate calls doubled network bytes. Preserve draft/relative links, historical trades, postseason visibility, current highlights and level selection.

#### P09 · Medium · Prospects pays a large startup cost and can silently fall back to a snapshot

- **Observed and injected.** Texas overview made two distinct GraphQL selections, affiliate queries, a people batch and 11 team lookups. Blocking the proxy with 404 still rendered via a 5.41 MB decoded snapshot. [Prospect preview](audit-evidence/prospect.png) and Rankings can be visited separately.
- **Cause and action.** `ProspectWatch.jsx:786–921,993–1025,2290–2370` starts multiple data paths, retains a module promise, and requires the calendar year's snapshot. `vite.config.js` supplies a local proxy. The Pages workflow deploys static files. `fetch-pipeline-rankings.mjs` fails the build on zero successful selections and can publish partial selections. Split the snapshot by selection or defer unneeded bios. Expose source, updatedAt and missing selections, validate completeness, and explicitly configure proxy availability. Keep a dated last-known-good fallback with the correct season label.
- **Benefit and risk · M.** Smaller startup on static hosts and visible provenance. Do not replace one snapshot with dozens of simultaneous downloads. Preserve top-100 joins, doubleheaders and off-days. A separate deployed edge proxy and January rollover were not verified.

#### P10 · Medium · Roster Impact scales by player and stops between batches

- **Observed and source.** Texas required 53 and 19 fetches for the two analyses. Cancel returned the league job to “0 of 30” with Retry missing teams. `StatsApp.jsx:1104–1185` loops clubs serially. `playerDeltaScore.js:257–310` loads two seasons of advanced metrics per mover, plus two hitting requests. Child fetches lack the signal and turn errors into null.
- **Action.** Reuse metrics by player, group, season and type. Verify batch hydration before replacing individual calls. Pass cancellation through active requests, separate unavailable inputs from measured zero and mark reduced-confidence comparisons. Keep progress, per-team retry and a bounded pool.
- **Benefit and risk · M–L.** Reduces redundant lookups, work after Cancel and silent changes to score inputs. Do not parallelize 30 teams indiscriminately. Regression-test identical inputs, two-way players, role weights and partially missing metrics.

#### P11 · Medium · Expiration controls reuse but does not bound retained data

- **Source and measured limit.** `lib/mlb/client.js:1–113` keeps expired responses until overwritten or cleared, and races caller abort against a fetch without passing its signal to the transport. `PlayerPage.jsx` has an unbounded history-key map. `StatLeaders.jsx:842–863` caches completed queries without an age while mounted. `historicalTrades.js` retains a rejected promise. The loop test found no sustained DOM/listener growth. An indefinite leak is unproven.
- **Action.** Evict expired entries at read/write, cap by recency and weight for large tables, clear failed promises and keep current-game TTLs separate from finalized seasons. Remove settled abort listeners. Cancel shared work only after the last consumer leaves. Add timestamps and revalidate on resume where data changes. Respect observed upstream max-age values of 20 s for today's schedule and 300 s on sampled people/stats.
- **Benefit and risk · M.** Bounded memory and recoverable transient errors. Verify cache keys include all filters, storage changes propagate, one caller cannot cancel another, and recent corrections remain visible.

#### P12 · Medium · Live polling overlaps the socket and failed score prefetch repeats

- **Injected and source.** With a completed feed marked Live, a mock open socket, local feed responses and 204 diffs, the trace recorded 5 full reads and 4 diffs by +13.44 s, then zero new feed calls over 4.3 s after leaving. In an unrelated schedule 503 test, five dates generated 11 attempts before a manual retry. Reconnection recovered the visible slide.
- **Cause and action.** `GameDayPage.jsx:3077–3116` schedules 2.5 s diffs and 4 s full reads during Live, independent of socket progress. `Scores.jsx:524–591,735–764,814–819` caches success, fans out around the date and immediately forgets failures. Coordinate one reconciler with last successful timecode, in-flight guards, visibility state, bounded backoff and a slower safety refresh. Retry the selected day before adjacent failures.
- **Benefit and risk · M.** Potential reduction in background traffic, battery and wasted failures. Actual live bandwidth remains unmeasured. Preserve timecode checks, scoring corrections, socket reconnect, missed pitches and resume behavior. Require a replay test before slowing polling.

#### P13 · Medium · Startup and PWA installation pay for unused assets

- **Observed.** Lighthouse transferred 337,092 B each for the preload/splash and nav logo. `public/logo.png` and `icons/icon-512.png` have identical SHA-256 and 336,823 B bodies. Font Awesome's solid font transferred about 157 KB. The profile used a 2,208-wide hero of 192,632 B. Vite reported 77 precache manifest entries, 6,608.69 KiB. Cache Storage held 67 distinct entries totaling 6,767,299 decoded bytes including a 1,865,327 B trophy.
- **Cause and action.** `index.html:15,73–89`, `App.jsx` BrandMark and broad Workbox globs in `vite.config.js` combine two URLs for identical bytes with installation of optional content. Reuse the icon URL or serve a properly sized optimized mark. Size the hero to the viewport. Precache the shell and primary routes, and cache selected heavy optional assets on first use with explicit offline behavior. Keep required installation icons.
- **Benefit and risk · M.** Less cold transfer and first-install work. Precache bytes are not equivalent to blocking page transfer. Verify installed launch, Android maskable artwork, updates, offline deep links and reduced motion.

#### P14 · Medium · Shared CSS and the game visualization exceed the needs of the initial view

- **Observed.** Main JS 438.52 KB minified / 140.77 KB gzip. CSS 751.47 / 76.76 KB. Lighthouse flagged 98.36% of main CSS unused on Scores, 98.50% on Stats and 97.56% on the player load. LiveAtBatVisual 636.66 / 164.50 KB loaded on the final box score. Opening play detail fetched the 3,192,420 B GLB. Route chunks for Stats and Player were only 13.44 and 28.81 KB gzip.
- **Cause and action.** `tailwind.config.js` has broad color, opacity and state safelists. `GameDayPage.jsx:37–38` statically imports the canvas and live visualization. Inventory runtime classes across themes and open states, narrow proven excess and lazy-load the entire 3D path behind an actual live view or play detail. Preserve a stable panel size while it loads.
- **Benefit and risk · M.** Less parsing and fewer resources on simpler views. Per-page coverage is not a global deletion list. Verify all accents, generated classes, light mode, live pitch onset, GLB fallback and SW precache policy.

#### P15 · Medium · Many portraits are the same placeholder and logos outweigh search JSON

- **Observed.** Soto loaded 1,685,033 B of positive image bodies versus 86,621 B API. Team 685's SVG alone reported 1,011,720 B. Direct `midfield…/silo/240` requests for Ohtani, Judge, Soto and Trout returned HTTP 200 with identical 7,352 B hashes. The alternate headshot route also showed the same motif. Some other players had real photos.
- **Cause and action.** `mlbHelpers.js:205–284` and `StatsApp.jsx:402–466` render image-heavy rows offscreen. HTTP 200 placeholders bypass error fallback. Defer below-fold media, reserve dimensions, use smaller verified variants, avoid a large watermark where the team chip suffices, and give same-name players reliable textual distinctions. Check upstream availability before changing providers.
- **Benefit and risk · S–M.** Less data and clearer identity on poor connections. Preserve league-specific marks, layout stability and contrast. Placeholder availability may vary by season or CDN. Do not pin one placeholder hash as an enduring rule.

### Interface, simplification and accessibility

#### U01 · High · An informational notice blocks every bottom navigation target

- **Observed.** In a fresh production context at 390 × 844, choose Settings → Bottom bar while [Offline ready](audit-evidence/toast.png) is present. Hit tests at the centers of **all six** destinations landed outside their controls. [The same bar after dismissal](audit-evidence/mobile-menu.png) is usable.
- **Cause and action.** `components/PwaUpdateToast.jsx:4–17` fixes the notice 16 px from the bottom at z-index 90 above `App.jsx` navigation. It stays until dismissed. Place messages above the actual bar and safe-area inset. Announce offline readiness briefly without requiring a touch. Keep Update ready actionable, with its own dismissal state.
- **Benefit and risk · S.** Restores navigation on first installation and removes a routine dismissal. Check both bar positions, enlarged text, landscape, software keyboard and a later update after an earlier offline message.

#### U02 · High · Navigation hides important destinations without an overflow cue

- **Observed.** In [tablet Settings](audit-evidence/tablet-menu.png) at 768 px the strip needed 663 px inside 567 px. Its viewport ended at x=743, while More occupied x=751–839. Reaching Games, Postseason, Draft, Docs or Settings depends on discovering horizontal scroll. At 390 px the top bar is icon-only. At 320 px even the bottom Prospects label truncates. Player tabs cut off partway into the next label, and team tabs put later actions beyond the fixed season control.
- **Cause and action.** `App.jsx:227–256` and `components/ui/TabBar.jsx:10–68` hide horizontal scrollbars inside constrained containers. Keep More outside the scrolling group, reduce the brand lockup before hiding actions and offer the labeled bar for narrow screens. Show an edge cue or overflow list for Awards, batter vs pitcher, Injuries, Moves and prospect Favorites. Scroll the active and focused item fully into view. The static LIVE DATA badge also appears [offline](audit-evidence/offline.png). Reserve live status for actual feeds and use that space for navigation.
- **Benefit and risk · S–M.** Fewer invisible destinations, clearer freshness and no extra menu layer on roomy screens. Retain active states, direct links, existing bar preference, touch scrolling and keyboard access at zoom.

#### U03 · Medium · The leaderboard hides the number explaining the rank

- **Observed.** On [Complete Leaders](audit-evidence/leaders-mobile.png), seven stacked control groups and repeated league, season and batting labels push the first row to about y=735. Rank and name stick, but POS, GP and AB appear before the selected HR metric, which is offscreen. [Quick Leaders](audit-evidence/quick-leaders.png) gives HR useful prominence but fits only two full results initially. [Statcast](audit-evidence/savant.png) also clips the metrics horizontally.
- **Cause and action.** `StatLeaders.jsx:1108–1258,1423–1499,1570–1578` uses fixed column order and full filter panels independent of viewport. Show identity, rank and the active value together. Keep season, discipline and metric one tap away. Put infrequently changed filters behind a labeled summary with active values, count and reset. Use one heading with qualification criteria. The Complete footer also cites `/v1/stats/leaders` while that table uses `/v1/stats`. Derive the source label from the active mode. Use a visible horizontal scroll cue in wide tables.
- **Benefit and risk · M.** Faster visual comparisons and less scrolling, without losing advanced controls. Preserve sort direction, qualifiers, ties, filter URLs, table semantics, team mode and user scroll position. Avoid pinning so much that other columns become unusable.

#### U04 · Medium · Player and team screens separate the most useful context from the data

- **Observed.** [Ohtani on mobile](audit-evidence/player-mobile.png) shows a useful AB, AVG, HR, RBI and OPS strip. Artwork, a full bio and status then separate it from the first career row near y=810. The strip stays on batting when the two-way player's Career table switches to pitching. [Team Stats](audit-evidence/team-light.png) offers overlapping season contexts. [2024 Dodgers roster](audit-evidence/team-roster.png) leads with birth countries for 60 “active” players before listing the first player. The response was requested by year without an as-of date.
- **Cause and action.** `PlayerPage.jsx:3972–4156` selects a primary summary separately from the table. Label its scope explicitly, offer batting and pitching lines for two-way players and place table controls directly below a compact identity and summary. Keep the bio expandable. In `TeamPage.jsx:2098–2140` label historical rosters by season unless an actual as-of date is known, and collapse the country breakdown. Use one year control where it drives the same scope, preserving All for career history. In [Stats Center](audit-evidence/stats-empty.png), replace the stacked Player Stats, Stats Center and Player Search introductions with a clear search heading and existing tabs. Use saved players if present.
- **Benefit and risk · M.** More useful rows above the fold and less ambiguity about what a number describes. Preserve favorites, profile identity, biographical details, historical filters, two-way records and independent scopes that genuinely differ.

#### U05 · High · Low contrast affects both small stat labels and primary light-mode text

- **Observed.** axe-core 4.14.1 scanned 14 states using WCAG A/AA tags. Counts are affected elements, often the same style repeated. Contrast flags included 1,264 on Draft, 66 on Leaders, 46 on Game, 39 on Player, 31 on July Scores, 8 in Settings and 7 in Standings. The 10 px AB label was `#64748b` on `#101729`, 3.75∶1. [Light Docs](audit-evidence/docs-light.png) had 197 contrast flags, including its 14 px title at 1.07∶1, `#0f172a` on `#1a1e2e`. Inspect [light player headings](audit-evidence/player-light.png) and [team record over artwork](audit-evidence/team-light.png) too.
- **Cause and action.** `index.css:240 onward` remaps individual utility colors while some dark headers, images and overlays keep independent backgrounds. `APIDocs.jsx:315` also draws white hamburger bars on a remapped surface. Define a short list of matched text/surface pairs for muted stats, headers, controls and media overlays. Use at least 4.5∶1 for small text. Try 11–12 px labels with less tracking, tabular figures and consistent vertical padding before widening tables. Keep the useful scoreboard and bracket hierarchy.
- **Benefit and risk · M.** Improves legibility in both themes. Test every supported accent, disabled and selected states, sticky cells and artwork overlays. A blanket slate replacement can repair one surface while breaking another. Automated counts are neither unique defects nor a conformance assessment.

#### U06 · High · Several core actions have no equivalent keyboard or accessible control

- **Observed and source.** Player and Leaders sortable headers are click handlers on `th` without focusable sort controls or `aria-sort` (`PlayerPage.jsx:1555`, `StatLeaders.jsx:1355,1440`). Scores grid games use clickable containers (`Scores.jsx:1210`) while the list and compact versions support keyboard use. axe found six nested interactive controls and six small targets in Prospects, six unnamed carousel options and six unnamed linked images on Team, five small targets on Game and an unnamed [Docs drawer](audit-evidence/docs-drawer.png) button. The Docs configuration Copy control depends on hover.
- **Cause and action.** Use the native sort buttons already demonstrated by Standings, with direction on the sorted header. Use an actual game link. Separate the prospect row action and favorite button (`ProspectWatch.jsx:1075,1106`), increase the 23 × 23 px targets and combine the team portrait and adjacent player name into one link. Name carousel controls and the Docs toggle. Show Copy on focus and touch. Restore a clear focus-visible ring where `TabBar.jsx` suppresses the outline.
- **Benefit and risk · M.** Sorting, following a game and opening details become operable without a pointer, with fewer duplicate tab stops. Verify Enter/Space behavior, link modifiers, focus return after sheets, favorite clicks without navigation, and swipe/drag interactions.

#### U07 · Medium · Loading feedback gives little indication of which data is ready

- **Observed and source.** All-Time Complete hid results for the full retrieval with a small inline spinner (`StatLeaders.jsx:1258–1266,1423`). In `PlayerPage.jsx:3840–3903,4013–4017` bio completion ends page loading before year tables finish. Empty-looking intermediate tables are possible. The persistent false empty state on error was reproduced separately in R04.
- **Cause and action.** Tie status to each dataset. Keep the existing page shell, reserve the final row geometry and show scoped placeholders only for pending sections. For long retrievals show pages or rows received, cancellation and a retry point. Announce completion once. Distinguish no games, no qualifying rows, incomplete results and stale cached data.
- **Benefit and risk · S–M.** This improves perceived responsiveness. P04 addresses elapsed time. Avoid a guessed percent complete, animation flashes on warm loads or keeping old data under a new label. Honor reduced motion.

### Code quality, architecture and delivery

The source scan covered 117 JS/JSX modules under `src`, about 47,829 lines counting blanks and terminal newlines. The import graph followed relative static imports, re-exports and literal dynamic imports. It found **no cycles**. Counts of syntax patterns were 325 state calls, 161 effects, 87 memos, 49 direct `fetch(` occurrences and 42 `fetchStatsApiJson(` or `fetchJson(` occurrences. These counts include definitions. Runtime request and render measurements appear separately above. No measured case supports adding a global store or replacing React Router. Existing UI controls, baseball helpers and route boundaries are useful starting points.

| Module | Lines | State / effects | First boundary to isolate when fixing it |
|---|---:|---:|---|
| `features/gameday/page/GameDayPage.jsx` | 4,540 | 39 / 19 | One live-feed timeline and transport owner, independent of video and visualization controls |
| `pages/PlayerPage.jsx` | 4,281 | 50 / 12 | Player and scope requests separate from per-tab calculation and presentation |
| `pages/TeamPage.jsx` | 3,630 | 55 / 18 | Roster, schedule and move panels with explicit season inputs |
| `pages/ProspectWatch.jsx` | 2,830 | 18 / 4 | Snapshot selection and validation separate from affiliate schedules and ranking views |
| `pages/StatsApp.jsx` | 1,704 | 28 / 5 | Submitted search and watchlist ownership separate from roster analysis |

#### C01 · Medium · Competing request and state owners make fixes easy to miss

- **Source and reproduced consequences.** The modules above mix transport, cache, routing, browser storage and rendering. A guarded bio request coexists with two unguarded stats effects in the same component. Separate watchlist writers and repeated year arrays led to R03, D01 and P08. Score and Prospect paths also differ in cancellation and error handling.
- **Cause and action.** With each related fix, keep URL/shareable filters in routing, preferences in one validated storage owner, and request results under the key that produced them. Extend the existing `lib/mlb/client.js` for common HTTP behavior. Let sport-specific code decide freshness, retry and aggregate validity. Extract a panel when it has independent loading or state transitions. Keep transient UI state local.
- **Benefit and risk · L incrementally.** Removes inconsistent race handling and limits the code touched by each change. Guard React state identity, browser Back, shared request cancellation, persisted keys and live update ordering. No measured prop-drilling cost warrants moving all state to context.

#### C02 · Medium · Derived arrays are rebuilt even for hidden panels

- **Source.** `PlayerPage.jsx:3931–4000` rebuilds honors, tables, totals, four award arrays and another primary award array on render, even away from Awards. `StatsTable:1411–1427` memoizes sorting and duplicate-season detection against those new references. `StatLeaders.jsx:1085–1098` re-sorts team rows for every category even when showing only the complete table. ESLint also flags unstable `effectiveSort` in `ProspectWatch.jsx:1348`.
- **Cause and action.** Derive each requested dataset once from stable input rows and selected scope. Reuse the calculated primary group. Compute card rankings only when visible. Profile before adding memoization beyond those boundaries. Prioritize the measured repeated search commits in P01 over the small 30-team sorts.
- **Benefit and risk · S–M.** Reduces avoidable recomputation and simplifies dependencies. Per-function time was not isolated. Check that changing a group, team stint, honors or game type still invalidates the result.

#### C03 · Medium · Shared baseball rules are copied or tied to a calendar year

- **Source.** `components/ScoresListGameRow.jsx:17` and `pages/Scores.jsx:124` share a contiguous block of final/pending rooting logic. `StatsApp.jsx:29` and `StatLeaders.jsx:153` repeat the same 15 AL IDs. `StatsApp.jsx:734–763,1079–1080` calls rolling data `teams2025` and `teams2026`. Both producer and consumer currently agree. `playerDeltaScore.js:59–67` assumes March 27 to September 28 for every projection year. `raceWithAbort` is also duplicated in `hooks/useStorageState.js:109` and `lib/mlb/client.js:8`.
- **Cause and action.** Share the exact status and cancellation predicates. Rename rolling fields to previous/current and pair each with its year. Use season-specific league mappings and schedule boundaries when historical filtering or projections need them. Keep deliberate postseason and draft calendar rules separate and documented.
- **Benefit and risk · M.** One tested rule per shared behavior, fewer rollover surprises. Preserve suspended games, offseason projections, franchise changes and saved impact data. The field names alone do not prove an incorrect current value.

#### C04 · Medium · Lint exposes a concrete hook-order defect and fragile effects

- **Measured.** Ran the repository lint command with JSON output (`eslint . -f json`). Across 123 files there were **57 errors and 2 warnings**. `APIDocs.jsx:402–403` calls `useState` inside `CONFIG_ENDPOINTS.map`. There were 21 set-state-in-effect, 8 ref, 2 static-component, 6 Fast Refresh export and 2 exhaustive-dependency reports. The remaining results cover unused declarations, an unused assignment and a `Buffer` fallback. [Per-line diagnostics](audit-evidence/measurements.json) are under `lint`.
- **Cause and action.** Move each endpoint into a keyed row component or keep one copied-path state. Only report success after the clipboard promise resolves. Handle unavailable clipboard access. Review actual effect synchronization one at a time, starting with the game feed dependencies at `GameDayPage.jsx:3205`. Remove derived-state effects where synchronous derivation suffices.
- **Benefit and risk · M.** Keeps hook order stable as the catalog changes and improves change safety. The current constant list rendered. Lint counts do not establish 59 runtime failures. Avoid auto-adding dependencies that restart live subscriptions or changing controlled reset behavior.

#### C05 · Low · Leftover code, dependencies and build steps obscure the active implementation

- **Source.** `src/theme/tw.js` was unreachable from `src/main.jsx`. `src/assets/hero.png` and `src/assets/vite.svg` had no identified consumers. No direct runtime imports of `embla-carousel-auto-height` or `date-fns` were found. The date picker uses date-fns transitively. Examples among 17 unused declarations include `BaseballSvg`, `GameChatInlineLinks`, `renderHitDataPanel`, the Player `Modal` import and Team `compactPlayerName`. `vite.config.js:9–18,70–77,147` registers two index-to-404 copies, one hardcoded to dist. The README mentions React Compiler, absent from this build configuration, and omits routes such as Draft, Prospects and Settings.
- **Cause and action.** Verify dynamic asset references and dependency ownership, remove proven leftovers, keep the output-directory-aware fallback, and update route/build instructions. Retain the intentional redirects for old game addresses.
- **Benefit and risk · S.** A smaller maintenance surface. Installed dependency reduction need not shrink shipped JS. Verify date selection, carousel sizing, delinked assets, old bookmarks and a cold deep link on a static host.

#### C06 · High · The deploy path does not exercise critical workflows

- **Measured and source.** `npm run test:app` passed **4/4** tests. `scripts/appData.test.mjs` covers affiliate doubleheaders/off-days, missing hits, perfect-game watch and zero vs missing rates in discovery. It does not exercise the failing Leader function in D11. `.github/workflows/deploy.yml` runs install, build, upload and deploy without a test or lint step. No project type-check script/config was present. A separate exploratory JS check reported **393 diagnostics** with TypeScript 5.9.3, including inferred required optional props.
- **Cause and action.** Add deterministic fixtures alongside the relevant fixes and run them before deploy. Start with the existing Node test runner. Add headless checks for browser-only races, keyboard and persistence. Track the existing lint baseline and fail new regressions, then require a clean run. Use JSDoc for the most error-prone response and scope shapes before considering any broader type change.
- **Benefit and risk · M initially, L for wider browser coverage.** Catches silent wrong numbers before release. Keep live upstream calls out of deterministic gates. The exploratory type output reflects unconfigured JS inference as well as possible problems. Use the results to guide triage.

#### C07 · Medium · Local media behavior is an unreliable deployment check

- **Source, deployment risk.** `utils/sportyClips.js:65–92` puts same-origin clip routes first. `vite.config.js:25–52,150–153` supplies proxies in development and preview. The checked Pages workflow uploads static files. Local preview can therefore satisfy a request that the artifact alone cannot. Direct fallbacks exist. No published playback failure was established.
- **Cause and action.** Test the built artifact without preview middleware. Use supported media links available to that deployment, skip unavailable proxy candidates and preserve an explicit fallback to an official highlight or unavailable state. Keep credentials out of client configuration. The clip-format constants shipped with the client should be treated as public.
- **Benefit and risk · S–M.** Avoids environment-specific false positives and unnecessary attempts. Validate a missing clip, a network failure, both broadcast selections and permitted playback before removing any working path.

## Prioritized implementation roadmap

Order reflects harm first, then number of users affected and work saved per change. IDs refer to the findings above. Write the regression for each change when that work begins. All targets below are proposed acceptance criteria. There are no post-fix measurements.

### Phase 1 — Critical issues and quick wins

1. **Contain development exposure and review the dependency lock** (R01). Independent of feature work. Verify the default server binds only locally, repeat the audit, build with the CI Node version and smoke-test deep links. Track any remaining advisories by actual deployment exposure.
2. **Stop silent scope changes** (D01–D03, D07–D08, D11, R04). First make the selected key and completion state authoritative. Hide unsupported data until its scope can be verified. Re-run the delayed Spring response, seven monthly sport IDs, 2024 date windows, incomplete October return, missing-season preview and null ranking fixture. No incorrect scope should survive, even briefly.
3. **Preserve user actions and access** (R02–R03, P02, U01–U02). Validate storage, keep active membership authoritative, permit replacement searches, move the notice and pin More. The app shell must survive both storage faults. All six bottom actions and the More menu must be reachable at tested widths.
4. **Ship isolated small corrections** (D09, D10, C04 hook order). Test signed values, explicit matchup season and copying a configuration endpoint. These can run independently once basic smoke checks exist.

### Phase 2 — Performance and data retrieval improvements

1. **Consolidate reads after Phase 1 defines their keys** (P01, P08, P11, P15). Compare preview batches with single-person results field by field, including two-way and retired players. Target at most six logical API requests for a fully hydrated 50-match search if batching is equivalent, one regular-history request per default profile, no unchanged watchlist writes and no regression in first-name latency.
2. **Correct calculations before reusing pools** (D05–D06, D11, P04–P06). Prove parity for qualified versus all, missing rates, ties, stints and fielding positions. Target zero new requests on a same-cohort sort, a bounded displayed row count, recoverable partial paging and no partial global ranks. Only adopt the team bulk endpoint after validating all displayed fields.
3. **Address local blocking independently** (P07, P13–P14). Bound Draft rendering first. Target under 200 ms to restore the first useful results after Clear and no task over 100 ms on that interaction on this rig. Eliminate the duplicate brand transfer. Recheck Lighthouse over several alternating runs and the offline install before changing precache policy.
4. **Reduce secondary work in measured order** (P09–P10, P12). Validate static-host snapshots, pause needless roster enrichment and replay live corrections before adjusting refresh intervals. Compare events and data freshness as well as byte totals. Reduced polling is conditional on replay parity.

### Phase 3 — UI/UX improvements and simplification

1. Restore query, focus and scroll after Back (P03), then finish keyboard parity, visible focus, target size and theme contrast (U05–U06). Start the independent accessibility fixes sooner if capacity allows. Test navigation, menus, sheets, sorting and player selection without a pointer.
2. Make the selected number, season, competition and position readable together (D04–D05, U03–U04). This depends on the Phase 1 scope model and Phase 2 ranking rules. At 390 px a user should see identity, rank and the sorted value together. Preserve full tables, filters, year history and deep links.
3. Apply the same pending, partial, stale, failed and empty states to each panel (U07, R04, D08). Depend on real request outcomes. Check slow responses, no qualifying players, 429 and a mid-page failure. Progress indicators address perceived speed only.

### Phase 4 — Code cleanup and architectural improvements

1. Consolidate the repeated score decisions, cancellation behavior and season-aware mappings (C03). Keep fixtures for historic years and postponed games. Move one tested responsibility at a time from the largest modules (C01). Complete the remaining effect review (C04).
2. Measure hidden work after request consolidation, then remove redundant derivations where still useful (C02). Clean unused declarations, packages, old assets, duplicate 404 output and stale documentation with separate build checks (C05). Validate static-host media fallbacks (C07) and retain compatibility links.

### Phase 5 — Testing and long-term reliability

1. Make the focused tests from earlier phases a release gate (C06). Run the Node suite, new lint checks and a built-artifact headless smoke test on CI. Include browser Back, malformed storage, cancellation, stale responses, service-worker updates, offline reload, 320/390/768 px navigation and a keyboard-only game-to-player path. Use recorded fixtures with deterministic clocks. Run live schema/availability checks separately.
2. Track cold and warm route readiness, search first and settled times, request count, bytes, long tasks, retained heap and correct totals under the same conditions. For changes, alternate baseline and candidate, use at least ten repetitions per path and publish raw samples and medians. Separate simulated mobile, normal local and field data. Treat large variance as a reason to investigate.
3. Recheck at season rollover, after dependency updates and after upstream changes. Preserve a compact corpus of known IDs and source responses with collection dates. Include the traded, historical, postseason, two-way, missing-stat and same-name cases above. Validate the deployed host separately from preview.

## Coverage and limits

### Screen and interaction inventory

All 14 distinct application screens below were opened on a built artifact. Each base view was inspected at 1440 × 900, 768 × 1024 and 390 × 844 by resizing Chromium. Separate touch-emulated contexts exercised selected mobile interactions, with additional 320 × 700 checks. The counts are **one desktop survey** in a shared context, before resizing. Use them to assess scale. Cold timings appear in Performance benchmarks. Fetches include non-API resources fetched in JS, exclude ordinary images and can include cached responses. Counts vary with selected date and service availability.

| Screen and route under `/mlb/` | Page elements / fetch calls | States and interactions covered |
|---|---:|---|
| [Scores](audit-evidence/scores.png) `/` | 869 / 5 off-season, 2,530 / 5 in July | Empty state and July 4, 2025 loaded through the selected-date session key. Date and league controls, adjacent days, three layout modes, More, failure and recovery. |
| Stats `/stats` | 102 / 0 | Queries in the search table, Enter, Tab, Back, watch changes, rapid replacement, Hot & Cold day/team/league controls, simulated July date, Texas Exodus and Acquisitions, league progress and cancellation. |
| Player `/player/660271` | 596 / 4 | Bio, Career, batting/pitching/fielding, game type, Minors, Game Logs, year selection, Splits, Transactions, batter vs Gerrit Cole, Awards, profiles and aggregate checks above. |
| Leaders `/leaders` | 463 / 1 | Quick and Complete, player and team, sorted HR and AVG, AL/NL, position, country, season, Show more, All Time. |
| Standings `/standings` | 865 / 1 | Standings, Wild Card, Expanded, Vs Division, Overall, wins sort, league picker, column controls, timeline and slider. |
| Team `/team/119` | 889 / 3 | Dodgers favorite, stats, year change to 2024, schedule calendar/list and Matchups, Roster, Depth, Splits, Injuries and Moves. |
| Prospects `/prospects` | 392 / 43 | Texas overview, AAA, previous date, Rankings, table, Favorites, Sebastian Walcott detail sheet and blocked proxy fallback. |
| Draft `/draft/2025` | 19,420 / 1 | Name filtering and clearing, round selection, team dropdown and previous year. |
| [Postseason](audit-evidence/postseason.png) `/postseason/2024` | 392 / 1 | Bracket, rounds, league and club controls, Facts interruption/reopen and World Series detail including mobile. |
| [GameDay](audit-evidence/gameday.png) `/game/775296` | 2,577 / 7 | Final game, box score, summary, scoring filter, at-bats, play sheet, pitch and situation breakdown, video list, Savant, synthetic live update and leaving the route. |
| Games `/games` | 211 / 0 | Directory layout and launch links. Legacy `/simulator` and `/underground-baseball` redirects reviewed in source only. |
| Settings `/settings` | 168 / 0 | Dark and light appearance, Rose accent, top and bottom bars, navigation overlay, offline-ready notice and developer entry. |
| API Docs `/docs` | 1,511 / 0 | Reference content, mobile drawer, Config Endpoints navigation, light and dark themes. Copy implementation reviewed without using the system clipboard. |
| Debug `/debug` | 363 / 1 | Pitch lab, Curveball selection and Reset AB. Its 3,192,420 B model is separate from the default route. |

### How to read and repeat the evidence

- The [measurements file](audit-evidence/measurements.json) contains 24 route observations, individual searches, request samples, React observations, long tasks, memory checkpoints, tables, forced failures, reference fields, the sort fixture, axe examples, navigation measurements, dependency counts, selected advisories and lint locations. The 39 linked PNGs are selected screenshots from those sessions. The JSON is a condensed evidence file. It omits full response bodies, browser profiles, full Lighthouse reports and raw recordings.
- Reproduce in a disposable checkout of the recorded commit because the normal prebuild refreshes rankings. Record dependency versions, run `npm run build` and `npm run preview -- --host 127.0.0.1 --port 43819`, and open the base path in fresh headless contexts. For each route, wait for the marker in Method, then revisit after service-worker readiness. For July Scores set `sessionStorage.mlbScoresSelectedDate` to `2025-07-04T05:00:00.000Z` before loading Scores. For failure paths intercept only the specified requests and block the service worker in the isolated test context where needed.
- For the engineering checks use `npm run test:app`, `npm run lint -- -f json`, `npm audit --json` and `npm audit --omit=dev --json`. The exploratory check used the available compiler with `tsc --allowJs --checkJs --noEmit --skipLibCheck --moduleResolution bundler --module esnext --target es2022 --jsx react-jsx src/main.jsx`. Browser profiling, Lighthouse and axe were run outside project dependencies. No audit tooling was added to the app.

### What remains unverified

- Every base screen was visited. The inventory is representative of its substates. It does not certify every possible modal, menu item, combination of league, year, accent or device, every expanded card, or every WBC, winter, affiliate and historical competition. Default-year aliases share route components. Browser resizing and touch simulation do not reproduce physical phone keyboards or safe areas. No Firefox, WebKit, screen reader, physical device, headed session or installed OS PWA test was performed.
- It was the MLB offseason. Actual live socket traffic, sustained game-long memory, delayed scoring corrections, live standings transitions, every video stream, external games and a real version-to-version PWA update were not verified. The league-wide roster analysis was deliberately canceled after measuring its first team. No full league completion time is asserted.
- The API comparisons test agreement with sampled records from the same publisher. They cannot certify official scoring or every missing historical field. Injected delays, HTTP failures, storage faults, synthetic player rows and clock changes test failure handling. They do not estimate how often those conditions occur. No field telemetry, production CDN logs, upstream service internals, host configuration outside the repository or production exploit testing was used.
- The production build used the existing installed dependencies in a temporary archive. The committed rankings snapshot and a clean CI install can differ from this run. Production Pages fallback headers, proxy availability, CDN cache behavior and revalidation after an actual deployment remain to be checked.

**Decision requested** — approve Phase 1 before implementation. This audit adds documentation and evidence only.
