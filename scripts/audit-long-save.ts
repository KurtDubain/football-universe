import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { chromium, type Page } from 'playwright';
import { executeCurrentWindow, getCurrentWindow, initializeGameWorld, type GameWorld } from '../src/engine/season/season-manager';
import { validateWorldData } from '../src/engine/validation/world-data';
import { LONG_SAVE_TARGET_BYTES, LONG_SAVE_TARGET_SEASON } from '../src/store/save-budget';
import { archiveCompletedMatchDetails, boundWorldStorageMetadata } from '../src/store/save-compaction';
import { createPersistedSaveEnvelope, measureWorldSaveSize, type SaveSizeReport } from '../src/store/save-size';
import { backfillCoachRecords } from '../src/engine/honors/backfill-coach-records';
import { repairLeagueHonors } from '../src/engine/honors/repair-league-honors';
import { SAVE_STORAGE_KEY } from '../src/store/save-constants';
import {
  MATCH_HISTORY_SEASONS,
  PLAYER_AWARDS_SEASONS,
  PLAYER_STATS_HISTORY_SEASONS,
  TEAM_SEASON_RECORDS_PER_TEAM,
  TRANSFER_HISTORY_SEASONS,
} from '../src/engine/season/storage-limits';
import {
  MAX_ACTIVE_STORYLINES,
  MAX_STORYLINE_COOLDOWNS,
  MAX_STORYLINE_HISTORY,
  MAX_STORYLINES_PER_SEASON,
} from '../src/engine/season/storylines';
import {
  appendObserverSeasonTrajectory,
  buildObserverSeasonTrajectory,
  OBSERVER_SEASON_TRAJECTORY_LIMIT,
} from '../src/engine/observation/season-trajectory';
import { buildObservationTheme } from '../src/engine/observation/observation-theme';

const baseUrl = (process.env.LONG_SAVE_URL ?? 'http://127.0.0.1:4173').replace(/\/$/, '');
const reportPath = process.env.LONG_SAVE_REPORT ?? '/tmp/football-long-save-audit.json';
const seed = Number(process.env.LONG_SAVE_SEED ?? 20260716);
const checkpointSeasons = [1, 50, 100, LONG_SAVE_TARGET_SEASON];
const require = createRequire(import.meta.url);
const { compressToUTF16 } = require('lz-string') as { compressToUTF16: (value: string) => string };

interface Checkpoint {
  season: number;
  save: string;
  report: SaveSizeReport;
}

interface BrowserCheckpointResult {
  season: number;
  actualStorageBytes: number;
  loadPerformance: {
    storageReadMs: number;
    decompressionMs: number;
    parseMs: number;
    validationMs: number;
    totalMs: number;
    recovered: boolean;
  } | null;
  reloadDigestMatches: boolean;
  advanceDigestMatches: boolean;
  errors: number;
  warnings: number;
  warningCodes: string[];
}

interface CleanupEvidence {
  archivedResults: number;
  removedEvents: number;
  removedMatchdaySnapshots: number;
  rawBytesBefore: number;
  rawBytesAfter: number;
  compressedBytesBefore: number;
  compressedBytesAfter: number;
}

function digestWorld(world: GameWorld): string {
  return createHash('sha256').update(JSON.stringify(world)).digest('hex');
}

function parseWorld(save: string): GameWorld {
  return JSON.parse(save).state.world as GameWorld;
}

/**
 * The expected world for a checkpoint has to be what a loaded save actually
 * is. Reading a save runs the one-time legacy repairs at the end of
 * `src/store/save-schema.ts` (`repairLeagueHonors`, then
 * `backfillCoachRecords`: coach tenure numbering and season-end coach changes
 * in `honorHistory`), so the world a browser holds after importing and
 * reloading a checkpoint has been through them while a world advanced in Node
 * has not. Comparing against the raw envelope made every checkpoint that still
 * had something to repair fail its digest even though the page's save was
 * intact.
 *
 * This mirrors that read path instead of importing `parseCurrentSave`:
 * `save-schema` reaches `lz-string` through `compressed-storage`, and this
 * script runs as ESM, where that CommonJS package exposes no named exports —
 * the same reason `compressToUTF16` is required below. The read path's private
 * `normalizeLegacyTeamPresentation` is not applied: it only rewrites legacy
 * short names and a world this script simulates has none. If that ever stops
 * being true, the digests below diverge and the gate says so.
 */
function parseExpectedWorld(save: string): GameWorld {
  return backfillCoachRecords(repairLeagueHonors(parseWorld(save)));
}

const favoriteTeamId = Object.keys(initializeGameWorld(seed).teamBases)[0];

function advanceLikeStore(source: GameWorld): GameWorld {
  const window = getCurrentWindow(source);
  const observationTheme = window?.type === 'season_end'
    ? buildObservationTheme(source, favoriteTeamId, 'auto')
    : null;
  const trajectory = window?.type === 'season_end'
    ? buildObserverSeasonTrajectory(source, favoriteTeamId, observationTheme)
    : null;
  const result = executeCurrentWindow(source, { favoriteTeamIds: [favoriteTeamId] });
  return boundWorldStorageMetadata(appendObserverSeasonTrajectory(result.world, trajectory));
}

function createObservedSaveEnvelope(source: GameWorld) {
  const envelope = createPersistedSaveEnvelope(source);
  return {
    ...envelope,
    state: {
      ...envelope.state,
      favoriteTeamId,
      favoriteTeamIds: [favoriteTeamId],
      observationThemePreference: 'auto',
    },
  };
}

function assertHistoryCaps(world: GameWorld): string[] {
  const failures: string[] = [];
  const matchSeasons = new Set((world.matchHistory ?? []).map((entry) => entry.season)).size;
  const transferSeasons = new Set((world.transferHistory ?? []).map((entry) => entry.season)).size;
  const awardSeasons = new Set((world.playerAwardsHistory ?? []).map((entry) => entry.season)).size;
  const maxPlayerSeasons = Math.max(0, ...Object.values(world.playerStatsHistory ?? {})
    .map((rows) => new Set(rows.map((row) => row.season)).size));
  const maxTeamRecords = Math.max(0, ...Object.values(world.teamSeasonRecords ?? {}).map((rows) => rows.length));
  if (matchSeasons > MATCH_HISTORY_SEASONS) failures.push(`match history seasons ${matchSeasons}`);
  if (transferSeasons > TRANSFER_HISTORY_SEASONS) failures.push(`transfer history seasons ${transferSeasons}`);
  if (awardSeasons > PLAYER_AWARDS_SEASONS) failures.push(`award seasons ${awardSeasons}`);
  if (maxPlayerSeasons > PLAYER_STATS_HISTORY_SEASONS) failures.push(`player history seasons ${maxPlayerSeasons}`);
  if (maxTeamRecords > TEAM_SEASON_RECORDS_PER_TEAM) failures.push(`team records ${maxTeamRecords}`);
  if ((world.activeStorylines?.length ?? 0) > MAX_ACTIVE_STORYLINES) {
    failures.push(`active storylines ${world.activeStorylines?.length}`);
  }
  if ((world.storylineHistory?.length ?? 0) > MAX_STORYLINE_HISTORY) {
    failures.push(`storyline history ${world.storylineHistory?.length}`);
  }
  if ((world.storylineCooldowns?.length ?? 0) > MAX_STORYLINE_COOLDOWNS) {
    failures.push(`storyline cooldowns ${world.storylineCooldowns?.length}`);
  }
  if ((world.observerSeasonTrajectories?.length ?? 0) > OBSERVER_SEASON_TRAJECTORY_LIMIT) {
    failures.push(`observer trajectories ${world.observerSeasonTrajectories?.length}`);
  }
  const storylineSeasonCounts = [...(world.activeStorylines ?? []), ...(world.storylineHistory ?? [])]
    .reduce<Record<number, number>>((counts, storyline) => ({
      ...counts,
      [storyline.seasonNumber]: (counts[storyline.seasonNumber] ?? 0) + 1,
    }), {});
  const maxSeasonStorylines = Math.max(0, ...Object.values(storylineSeasonCounts));
  if (maxSeasonStorylines > MAX_STORYLINES_PER_SEASON) {
    failures.push(`storylines per season ${maxSeasonStorylines}`);
  }
  return failures;
}

async function waitForAudit(page: Page): Promise<void> {
  await page.waitForFunction(() => Boolean((window as typeof window & {
    __gameStore?: unknown;
    __gameAudit?: unknown;
  }).__gameStore && (window as typeof window & { __gameAudit?: unknown }).__gameAudit));
}

async function verifyCheckpointInBrowser(page: Page, checkpoint: Checkpoint): Promise<BrowserCheckpointResult> {
  const actualStorageBytes = await page.evaluate(({ save, key }) => {
    const audit = (window as typeof window & {
      __gameAudit?: { importSave: (text: string) => void };
    }).__gameAudit;
    if (!audit) throw new Error('Audit bridge unavailable');
    audit.importSave(save);
    return (localStorage.getItem(key)?.length ?? 0) * 2;
  }, { save: checkpoint.save, key: SAVE_STORAGE_KEY });

  await page.reload({ waitUntil: 'networkidle' });
  await waitForAudit(page);
  const loadPerformance = await page.evaluate(() => {
    const audit = (window as typeof window & {
      __gameAudit?: { getSaveLoadPerformance: () => BrowserCheckpointResult['loadPerformance'] };
    }).__gameAudit;
    if (!audit) throw new Error('Audit bridge unavailable');
    return audit.getSaveLoadPerformance();
  });
  const reloadedSave = await page.evaluate(() => {
    const audit = (window as typeof window & {
      __gameAudit?: { exportSave: () => string };
    }).__gameAudit;
    if (!audit) throw new Error('Audit bridge unavailable');
    return audit.exportSave();
  });
  const reloadedWorld = parseWorld(reloadedSave);
  const validation = validateWorldData(reloadedWorld);
  const originalWorld = parseExpectedWorld(checkpoint.save);
  const reloadDigestMatches = digestWorld(reloadedWorld) === digestWorld(originalWorld);
  const expectedAfterAdvance = advanceLikeStore(originalWorld);

  await page.evaluate(async () => {
    const store = (window as typeof window & {
      __gameStore?: { getState: () => { advanceWindow: () => Promise<void> } };
    }).__gameStore;
    if (!store) throw new Error('Audit store unavailable');
    await store.getState().advanceWindow();
  });
  const advancedSave = await page.evaluate(() => {
    const audit = (window as typeof window & {
      __gameAudit?: { exportSave: () => string };
    }).__gameAudit;
    if (!audit) throw new Error('Audit bridge unavailable');
    return audit.exportSave();
  });
  const advancedWorld = parseWorld(advancedSave);

  return {
    season: checkpoint.season,
    actualStorageBytes,
    loadPerformance,
    reloadDigestMatches,
    advanceDigestMatches: digestWorld(advancedWorld) === digestWorld(expectedAfterAdvance),
    errors: validation.errors.length,
    warnings: validation.warnings.length,
    warningCodes: [...new Set(validation.warnings.map((issue) => issue.code))],
  };
}

let world = initializeGameWorld(seed);
let advances = 0;
let rolloverErrors = 0;
let rolloverWarnings = 0;
const checkpoints: Checkpoint[] = [];

while (world.seasonState.seasonNumber <= LONG_SAVE_TARGET_SEASON && advances < 10_000) {
  const season = world.seasonState.seasonNumber;
  const window = getCurrentWindow(world);
  if (!window) throw new Error(`No current window at season ${season}`);
  if (window.type === 'season_end' && checkpointSeasons.includes(season)) {
    checkpoints.push({
      season,
      save: JSON.stringify(createObservedSaveEnvelope(world)),
      report: measureWorldSaveSize(world, 'season-end', compressToUTF16),
    });
  }
  world = advanceLikeStore(world);
  advances++;
  if (world.seasonState.seasonNumber !== season) {
    const validation = validateWorldData(world);
    rolloverErrors += validation.errors.length;
    rolloverWarnings += validation.warnings.length;
  }
}

if (checkpoints.length !== checkpointSeasons.length) {
  throw new Error(`Expected ${checkpointSeasons.length} checkpoints, found ${checkpoints.length}`);
}

const capFailures = assertHistoryCaps(world);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const browserErrors: string[] = [];
page.on('pageerror', (error) => browserErrors.push(error.message));
page.on('console', (message) => {
  if (message.type() === 'error') browserErrors.push(message.text());
});

let browserCheckpoints: BrowserCheckpointResult[] = [];
try {
  await page.goto(`${baseUrl}/?audit=1`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => Boolean((window as typeof window & { __gameAudit?: unknown }).__gameAudit));
  browserCheckpoints = [];
  for (const checkpoint of checkpoints) {
    browserCheckpoints.push(await verifyCheckpointInBrowser(page, checkpoint));
  }
} finally {
  await browser.close();
}

const target = checkpoints.find((checkpoint) => checkpoint.season === LONG_SAVE_TARGET_SEASON)!;
const targetWorld = parseWorld(target.save);
const cleanup = archiveCompletedMatchDetails(targetWorld);
const cleanupBefore = measureWorldSaveSize(targetWorld, 'cleanup-before', compressToUTF16);
const cleanupAfter = measureWorldSaveSize(cleanup.world, 'cleanup-after', compressToUTF16);
const cleanupEvidence: CleanupEvidence = {
  archivedResults: cleanup.archivedResults,
  removedEvents: cleanup.removedEvents,
  removedMatchdaySnapshots: cleanup.removedMatchdaySnapshots,
  rawBytesBefore: cleanupBefore.total.rawBytes,
  rawBytesAfter: cleanupAfter.total.rawBytes,
  compressedBytesBefore: cleanupBefore.total.compressedBytes,
  compressedBytesAfter: cleanupAfter.total.compressedBytes,
};
const passed = rolloverErrors === 0
  && rolloverWarnings === 0
  && capFailures.length === 0
  && target.report.total.compressedBytes < LONG_SAVE_TARGET_BYTES
  && cleanupEvidence.archivedResults > 0
  && cleanupEvidence.rawBytesAfter < cleanupEvidence.rawBytesBefore
  && cleanupEvidence.compressedBytesAfter < cleanupEvidence.compressedBytesBefore
  && browserErrors.length === 0
  && browserCheckpoints.every((checkpoint) => (
    checkpoint.actualStorageBytes < LONG_SAVE_TARGET_BYTES
    && checkpoint.loadPerformance !== null
    && checkpoint.loadPerformance.totalMs < 1_000
    && !checkpoint.loadPerformance.recovered
    && checkpoint.reloadDigestMatches
    && checkpoint.advanceDigestMatches
    && checkpoint.errors === 0
    && checkpoint.warnings === 0
  ));

const output = {
  passed,
  seed,
  favoriteTeamId,
  advances,
  completedSeasons: world.seasonState.seasonNumber - 1,
  rolloverErrors,
  rolloverWarnings,
  capFailures,
  budgetBytes: LONG_SAVE_TARGET_BYTES,
  checkpoints: checkpoints.map(({ season, report }) => ({ season, report })),
  cleanupEvidence,
  browserCheckpoints,
  browserErrors,
};
writeFileSync(reportPath, `${JSON.stringify(output, null, 2)}\n`);
console.log(JSON.stringify(output, null, 2));
if (!passed) process.exitCode = 1;
