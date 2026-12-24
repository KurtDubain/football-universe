const KiB = 1024;

export const PRODUCTION_PERFORMANCE_BUDGETS = {
  entryJs: {
    bytes: 210_000,
    gzipBytes: 66_000,
  },
  initialJs: {
    // 160,000 → 176,000 gzip and 480,000 → 515,000 raw for v4.81.0. The tag
    // system is the whole of it: src/engine/players/tags.ts carries fourteen
    // personality weights, nine style tags with their per-position knob maps
    // and the mutual-exclusion table, and the match simulator reads it on
    // every fixture — so it is reachable from game-store and therefore from
    // the initial graph, and there is no lazy boundary to put it behind. It
    // lands as the shared chunk player-observation-*.js at 33,358 bytes /
    // 11,034 gzipped, and award-scoring (985 gzipped) and
    // player-marginal-impact (1,636 gzipped) are hoisted with it because they
    // were previously reachable only from lazy route chunks and are now
    // shared with the tag chunk. Measured against the v4.80.0 baseline built
    // from 2caa997: initial JS goes 469,408 → just over 509,000 raw and
    // 159,604 → just over 173,000 gzipped, and entry JS stays around 61,400
    // against 66,000, so the first script the browser parses does not move.
    // This is one round of structural growth rather than drift — v4.80.0 had
    // 396 bytes of headroom left. The exact byte counts live in README.md and
    // docs/current-status.md rather than here: this comment ships inside the
    // bundle it describes, so pinning a gzip figure in it oscillates.
    // Splitting the tag tables out would mean the simulator awaiting an
    // import mid-match, which buys back 11 KB at the cost of an engine change
    // and a fetch before the first advance.
    //
    // 515,000 → 517,000 raw for v4.90.0, gzip cap unchanged. The old-save
    // coach-record backfill (src/engine/honors/backfill-coach-records.ts) runs
    // inside validateCurrentWorld, which zustand persist calls synchronously
    // while rehydrating, so it has no lazy boundary to sit behind any more
    // than repairLeagueHonors does — it lands in the game-store chunk.
    // Measured on the audit build: game-store 65,052 → 66,606 bytes (gzip
    // 19,925 → 20,465) and initial JS 513,990 → 515,544 raw / 174,260 →
    // 174,802 gzipped, against a cap that had 1,010 bytes of headroom left.
    // Entry JS does not move (194,443 raw / 61,434 gzipped) and the gzip cap
    // still clears by 1,198, so the first script the browser parses is
    // unchanged. Running the backfill after hydration instead would show one
    // frame of un-repaired tenures and honour records on every load, which is
    // a worse trade than 544 bytes.
    //
    // 517,000 → 517,500 raw for v4.95.0, gzip cap unchanged. The data-closure
    // round adds the caretaker neutral profile (src/engine/coaches/
    // coach-hiring.ts) and registers it on the manual firing path in
    // game-store, which is an initial dependency — a profile the store needs
    // synchronously has no lazy boundary to sit behind. The legacy contract
    // backfill was moved out to src/engine/coaches/coach-contract-backfill.ts
    // precisely to keep it out of this graph, since only the lazy season-end
    // pass calls it; that took 266 bytes back. Measured on the personal build
    // against the v4.94.0 baseline: coach-hiring 30,301 → 30,569 bytes, initial
    // JS 516,957 → 517,375 raw (the old cap had 43 bytes left) and entry JS
    // unchanged at 194,319 raw. The gzip readings move by a byte or two with the
    // embedded commit id (initial 175,399 → ~175,600, entry ~61.3 KB), so the
    // gzip cap still clears by roughly 400 bytes.
    //
    // 517,500 → 520,000 raw and 176,000 → 177,000 gzip for v4.99.1/v4.99.2.
    // Both rounds sit in the initial graph with no lazy boundary behind them:
    // save-schema keeps the diagnostic read and the write gate (initial through
    // game-store) and the welcome page carries the recovery panel (initial
    // through App), while the pending-decision counter and the confirm copy
    // land in transfer-window-summary, which game-store already imports for
    // the handoff summary. Measured on the audit build on macOS: initial JS
    // 519,552 raw / 176,368 gzipped, entry JS 195,651 / 61,839 and the precache
    // set at 96 entries. Those gzip figures
    // move by a byte or two when a lazy chunk's hashed filename changes and an
    // initial chunk names it: AppErrorBoundary carries the settings route's
    // filename and the entry imports AppErrorBoundary, so editing changelog copy
    // alone moved entry gzip 61,841 → 61,838 at a fixed 195,651 raw. Raising the
    // cap instead of deferring src/i18n.ts (46,615 bytes) was the maintainer's
    // call: main.tsx imports it for its side effect, so both locale files and
    // the i18next init sit in the initial graph while only the settings page
    // reads a translated string.
    //
    // 177,000 → 178,000 gzip for v4.99.3, raw cap unchanged. Every gzip figure
    // here is whatever zlib the machine running the check links: the same bytes
    // — identical raw sizes and identical chunk filenames — read 176,094
    // gzipped for the personal build on macOS and 177,163 on the Linux CI
    // runner (both at v4.99.2), so a cap sized on a laptop failed CI by 163
    // bytes while the raw cap cleared by 1,045. The gzip cap is now sized
    // against the CI runner: on macOS the audit build reads 176,368 and contest
    // 175,210, and neither was reached on CI (the step stops at the first
    // violation), so their CI figures are estimates until a run gets past the
    // personal build.
    //
    // 520,000 → 523,000 raw and 178,000 → 180,000 gzip for v4.99.5. The
    // cross-tab save ownership, the storage retry timer and the update-blocker
    // registry all sit in the initial graph: compressed-storage and
    // save-schema are reached synchronously from game-store, and the two
    // reload banners are rendered by Layout. Measured on the audit build on
    // macOS: initial JS 521,435 raw / 177,118 gzipped (the old raw cap was
    // short by 1,435), entry JS 195,653 / 61,838, CSS back at 203,973 — the
    // banners reuse utility classes the sheet already had — and the precache
    // set at 96 entries. The set holds at 96 because pwa/events is now inlined
    // into the game-store chunk while version.ts became a one-module chunk of
    // its own (version-*.js); importing pwa/events straight from the two route
    // components instead would have split the shared chunk in two and made a
    // 97th entry. The gzip cap is sized against the CI runner as in v4.99.3:
    // the same bytes read about 1.1 KB higher there, so a local 177,118 is
    // roughly 178,200 on CI. Deferring src/i18n.ts would still buy back 46,615
    // bytes of this graph in one line and remains the largest lever left; it
    // was the maintainer's call not to take it in v4.99.2, and it stays theirs.
    bytes: 523_000,
    gzipBytes: 180_000,
  },
  css: {
    // 190 KiB → 191.4 KiB for v4.69.0. The ceremony pages ship their own
    // stylesheet with the lazy overlay chunk (src/components/ceremony/
    // ceremony.css, 6.2 KB). It is fetched only when a season opens or
    // closes, a cup final is decided, or a World Cup begins or ends, so it
    // costs nothing on the first paint — but the check sums every deployed
    // stylesheet, lazy ones included. Measured total is 195,941 against this
    // cap, and gzip stays at roughly 30.1 KB against 30 KiB, so the initial
    // critical path is unchanged. Inlining the sheet into index.css would
    // move the same bytes onto the critical path rather than remove them.
    //
    // 197,000 → 199,500 for v4.76.0, and the gzip cap 30 KiB → 31 KiB with it.
    // The interaction round adds tokens and utilities rather than components:
    // three text-colour tokens (--gold-text / --success-text / --danger-text)
    // that replace eight scattered hex values, --text-micro as the 11 px floor
    // for the 8–11 px helper classes, --radius-chip, --pitch-chrome-budget, the
    // three .finance-* utilities and the seven [data-tone]::before glyphs that
    // give every status colour a shape as well as a hue. Measured total is
    // 198,273 bytes / 30,577 gzipped, so the raw cap clears it by 1.2 KB and
    // the gzip cap by 1.1 KB. The gzip figure is the one to watch: it had 143
    // bytes of headroom left, which is not a margin, so the next round that
    // adds a stylesheet rule should expect to trim rather than to raise again.
    //
    // 199,500 → 204,000 for v4.81.0. The season closing grew from one page to
    // three, and the honour list, the podium points and the folio indicator
    // each brought rules with them. The sheet still ships with the lazy
    // overlay chunk and still costs nothing on the first paint, but the check
    // sums every deployed stylesheet, lazy ones included. Measured total is
    // 201,970 bytes / 30,994 gzipped, so the raw cap clears it by 2.0 KB and
    // gzip stays under the 31 KiB cap, which does not move.
    bytes: 204_000,
    gzipBytes: 31 * KiB,
  },
  images: {
    appBytes: 1_050_000,
    deployedBytes: 2_400_000,
    singleAppAssetBytes: 160 * KiB,
  },
  pwaPrecache: {
    // 86 → 87 for v4.62.0. The Ballon d'Or module needs the canonical
    // sortStandings, which made src/engine/standings a chunk shared by
    // season-awards, season-manager and storage-limits instead of being
    // inlined into one of them. Bytes stayed under the cap; only the entry
    // count moved. Pushing the ranking out to season-end.ts would remove the
    // edge, at the cost of widening computeSeasonAwards and
    // buildBallonDorContextResolver and rewriting ~22 call sites across two
    // verified award test files — not worth it for one precache entry.
    //
    // 87 → 88 for v4.63.0. The award rework put the seven scoring formulas in
    // src/engine/awards/award-scoring, which five non-test modules now import:
    // season-end, season-awards, ballon-dor, award-buzz and the player stat
    // selectors behind the player centre. That fan-out is the point — one
    // formula per award, applied exactly once — so it became a shared chunk
    // rather than being inlined into season-manager. Measured precache bytes
    // are 1,957,575 against the 2,150,000 cap, so only the entry count moved.
    //
    // 88 → 89 for the club doctrine system (B2). src/engine/clubs/doctrine is
    // imported from both sides of the route boundary: the engine graph
    // (season-end, season-manager, transfer-decision) and the TeamDetail route
    // chunk that renders the badge row. Rolldown extracts a module reachable
    // from two chunk graphs as a shared chunk rather than inlining it twice, so
    // this is doctrine-Tep_-RRg.js at 2,001 bytes / 1,028 gzipped. Inlining it
    // into one side would mean either the engine importing a UI module or the
    // team page re-deriving the axes with its own copy of the thresholds — the
    // second is how a badge ends up disagreeing with the simulation. Measured
    // precache bytes are 1,995,795 against the 2,150,000 cap and initial JS
    // gzip is 158,464 against 160,000, so only the entry count moved.
    //
    // 89 → 90 for v4.69.0. The ceremony overlay is the first React.lazy
    // boundary in the product, and that boundary is what moves React out of
    // the chunks it used to be inlined into: Rolldown now emits react-*.js
    // as a chunk shared by the entry graph and the overlay. The overlay chunk
    // and its stylesheet are both excluded in pwa-precache-policy; this
    // shared React shard cannot be, because it is also an initial dependency
    // and omitting it would fail the initial-precache assertion. Measured
    // precache bytes are 1,976,573 against the 2,150,000 cap.
    //
    // 90 → 92 for v4.76.0, and both new entries are the same phenomenon as
    // the four moves above: a module reachable from several route chunks is
    // extracted as a shared chunk instead of being inlined into each of them.
    // use-focus-trap-DadOs6Jq.js (1,339 bytes) is imported by MobileDrawer,
    // MatchDetailModal and MatchLive; position-chip-vFrpiTJP.js (235 bytes) by
    // Transfers, TeamDetail, Players and PlayerDetail. Inlining either one
    // would put a second copy of the focus-trap logic or of the position
    // palette in four different route chunks, which is exactly the drift this
    // round was written to remove. Measured precache bytes are 2,068,231
    // against the 2,150,000 cap, so only the entry count moved.
    //
    // 92 → 94 for v4.81.0, the same shared-chunk extraction as every move
    // above. award-scoring and player-marginal-impact were previously
    // reachable only from lazy route chunks; the tag chunk now imports both,
    // and the tag chunk is initial, so both are hoisted into the initial
    // precache set. Measured precache bytes are just over 2,088,000 against the
    // 2,150,000 cap, so only the entry count moved.
    //
    // 94 → 96 for v4.89.0, the same shared-chunk extraction as every move
    // above. InfoHint-*.js (5,407 bytes) carries the new ? explainer and the
    // club trophy chip, which the team, player and coach pages all render, and
    // retirement-archive-*.js (1,227 bytes) follows them into those three route
    // chunks because the club-honours derivation reads RECENT_RETIREMENT_LIMIT
    // from it for the tooltip copy. Measured on the audit build: precache bytes
    // 2,126,571 against the 2,150,000 cap, CSS 203,973 against 204,000 and
    // initial JS 513,990 / 174,260 gzipped against 515,000 / 176,000, so only
    // the entry count moved.
    //
    // 96 stays 96 for v4.95.0, but the set moved twice in opposite directions.
    // The trimming hints took InfoHint from one importer chunk (PlayerDetail)
    // to four (Compare, History and Transfers added), so rolldown split it out
    // of the chunk it used to share with club-honors — one entry gained.
    // club-honors-*.js is then excluded in pwa-precache-policy, because its
    // only importers are PlayerDetail and TeamDetail and both of those route
    // chunks are already deferred, so a precached copy cannot be used before
    // one of them has been fetched over the network — one entry back. Measured
    // precache bytes are 2,130,016 against the 2,150,000 cap.
    //
    // 96 stays 96 for v4.97.0, and the set moves once. The club hall of fame
    // stopped rendering trophy chips, which left ClubTrophyChip imported only
    // by PlayerDetail and CoachDetail while InfoHint still has non-deferred
    // importers — so rolldown split ClubTrophyChip out of the InfoHint chunk
    // and it would have become a 97th entry. It is excluded in
    // pwa-precache-policy on the same reasoning as club-honors. The split also
    // adds its filename to the dependency map every initial chunk carries:
    // initial JS 517,395 -> 517,437 against the 517,500 cap, which leaves 63
    // bytes. Measured precache bytes are 2,129,713.
    entries: 96,
    bytes: 2_150_000,
  },
} as const;

export interface LiveFrameBudget {
  cpuRate: number;
  averageRenderMs: number;
  p95RenderMs: number;
  maxRenderMs: number;
  averageFrameIntervalMs: number;
  p95FrameIntervalMs: number;
  maxConsecutiveSlowFrames: number;
  maxLongTaskMs: number;
}

const NORMAL_LIVE_FRAME_BUDGET: LiveFrameBudget = {
  cpuRate: 1,
  averageRenderMs: 3,
  p95RenderMs: 5,
  maxRenderMs: 12,
  averageFrameIntervalMs: 33,
  p95FrameIntervalMs: 34,
  maxConsecutiveSlowFrames: 4,
  maxLongTaskMs: 120,
};

const THROTTLED_LIVE_FRAME_BUDGET: LiveFrameBudget = {
  cpuRate: 4,
  averageRenderMs: 6,
  p95RenderMs: 12,
  maxRenderMs: 32,
  averageFrameIntervalMs: 33,
  p95FrameIntervalMs: 34,
  maxConsecutiveSlowFrames: 4,
  maxLongTaskMs: 250,
};

export function liveFrameBudgetForCpuRate(cpuRate: number): LiveFrameBudget {
  return cpuRate >= THROTTLED_LIVE_FRAME_BUDGET.cpuRate
    ? THROTTLED_LIVE_FRAME_BUDGET
    : NORMAL_LIVE_FRAME_BUDGET;
}
