/**
 * 发布包浏览器验证：把已经构建好的生产包（默认 dist/personal）当黑盒跑一遍。
 *
 *   pnpm build:personal
 *   pnpm preview:personal --host 127.0.0.1 --port 4186 --strictPort
 *   VERIFY_URL=http://127.0.0.1:4186 pnpm verify:release
 *
 * 不接入 CI：它需要先起一个预览服务，且深档推进要跑几千个窗口，默认留给发布前手动执行。
 *
 * 三段：
 *   1) 全新存档：欢迎页版本号 / ICP 页脚 / 无横向溢出 / 零控制台错误，开局后刷新仍回到仪表盘。
 *   2) 深档注入：用引擎在 Node 里推进到「赛季数达标、当前赛季杯赛里出现加时场、且在册教练里有人带着
 *      生效的性格标签」，压缩后换进应用自己的存档信封，验证加时徽标是「加时 x-y」新口径、常规时间比分
 *      上屏、刷新后仍在、真实写盘后字段不丢，并顺带核对赛历胜负着色、教练性格标签面板与设置页存档构成。
 *   3) 路由巡检：桌面 + 手机两个视口走完全部路由，零控制台错误、无横向溢出。
 *
 * 版本号读 package.json，ICP 断言读 /build-manifest.json，都不写死。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium, type ConsoleMessage, type Page } from 'playwright';
import LZString from 'lz-string';
import { executeCurrentWindow, initializeGameWorld, type GameWorld } from '../src/engine/season/season-manager';
import { describeCoachTagEffects } from '../src/engine/coaches/coach-tag-effects';
import {
  CLUB_MERIT_TITLE_LABELS,
  clubMeritCoaches,
  clubMeritPlayers,
} from '../src/engine/honors/club-honors';
import { MATCH_HISTORY_SEASONS } from '../src/engine/season/storage-limits';
import type { MatchResult } from '../src/types/match';

const packageJson = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };

const base = (process.env.VERIFY_URL ?? 'http://127.0.0.1:4186').replace(/\/$/, '');
const outDir = process.env.VERIFY_OUTPUT_DIR ?? 'output/playwright/release-package';
const SAVE_KEY = 'football-universe-save';
const seed = Number(process.env.VERIFY_SEED ?? 20261221);
const minSeasons = Number(process.env.MIN_SEASONS ?? 6);
const maxTurns = Number(process.env.MAX_TURNS ?? 40000);

mkdirSync(outDir, { recursive: true });

const failures: string[] = [];
const notes: string[] = [];
const report: Record<string, unknown> = {
  base,
  version: packageJson.version,
  seed,
  minSeasons,
  startedAt: new Date().toISOString(),
};

function check(condition: unknown, message: string): boolean {
  if (!condition) failures.push(message);
  return Boolean(condition);
}

type Save = { version: number; state: Record<string, unknown> & { world: GameWorld } };

async function readSave(page: Page): Promise<Save | null> {
  const raw = await page.evaluate(key => localStorage.getItem(key), SAVE_KEY);
  if (!raw) return null;
  const text = raw.startsWith('{') ? raw : (LZString.decompressFromUTF16(raw) ?? raw);
  try {
    return JSON.parse(text) as Save;
  } catch {
    return null;
  }
}

interface BuildManifest {
  enableIcpFiling?: boolean;
}

async function readBuildManifest(page: Page): Promise<BuildManifest | null> {
  return page.evaluate(async () => {
    try {
      const response = await fetch('/build-manifest.json', { cache: 'no-store' });
      if (!response.ok) return null;
      return await response.json() as BuildManifest;
    } catch {
      return null;
    }
  });
}

interface ExtraTimeFixture {
  type: string;
  fixtureId: string;
  home: number;
  away: number;
  regHome: number;
  regAway: number;
}

function cupFixtures(cup: unknown): Array<{ id: string; result?: Record<string, unknown> }> {
  if (!cup || typeof cup !== 'object') return [];
  const record = cup as { rounds?: unknown[]; knockoutRounds?: unknown[]; groups?: unknown[] };
  const rounds = [...(record.rounds ?? []), ...(record.knockoutRounds ?? [])] as Array<{ fixtures?: unknown[] }>;
  const groups = (record.groups ?? []) as Array<{ fixtures?: unknown[] }>;
  return [...rounds, ...groups].flatMap(round => (round.fixtures ?? []) as Array<{ id: string; result?: Record<string, unknown> }>);
}

function findExtraTimeFixture(world: GameWorld): ExtraTimeFixture | null {
  const cups: Array<[string, unknown]> = [
    ['league_cup', world.leagueCup],
    ['super_cup', world.superCup],
    ['world_cup', world.worldCup],
    ['mainland_cup', world.continentalCups?.mainland_cup],
    ['southern_cup', world.continentalCups?.southern_cup],
    ['eastern_cup', world.continentalCups?.eastern_cup],
  ];
  for (const [type, cup] of cups) {
    for (const fixture of cupFixtures(cup)) {
      const result = fixture.result;
      if (
        result?.extraTime === true
        && typeof result.regHome === 'number'
        && typeof result.regAway === 'number'
        && ((result.home as number) - (result.regHome as number) + (result.away as number) - (result.regAway as number)) > 0
      ) {
        return {
          type,
          fixtureId: fixture.id,
          home: result.home as number,
          away: result.away as number,
          regHome: result.regHome as number,
          regAway: result.regAway as number,
        };
      }
    }
  }
  return null;
}

interface DecidedExtraTimeResult {
  windowId: number;
  result: MatchResult;
}

/**
 * A completed calendar row that was level after 90 minutes and decided in extra
 * time — the exact shape that used to be coloured as a draw on the calendar.
 */
function findDecidedExtraTimeResult(world: GameWorld): DecidedExtraTimeResult | null {
  for (const window of world.seasonState.calendar) {
    if (!window.completed) continue;
    for (const result of window.results ?? []) {
      const etHome = result.etHomeGoals ?? 0;
      const etAway = result.etAwayGoals ?? 0;
      if (etHome === etAway) continue;
      if (result.homeGoals !== result.awayGoals) continue;
      return { windowId: window.id, result };
    }
  }
  return null;
}

/**
 * A coach whose tags actually move a decision, so the tag panel has copy to
 * show. Inherited-but-inert tags (iron, glass, clutch …) would render the
 * panel with no direction line at all, which proves nothing.
 */
function findEffectiveTagCoachId(world: GameWorld): string | null {
  for (const [id, coach] of Object.entries(world.coachBases)) {
    if (describeCoachTagEffects(coach).tags.some(tag => tag.lines.length > 0)) return id;
  }
  return null;
}

function buildDeepWorld(): {
  world: GameWorld;
  found: ExtraTimeFixture;
  turns: number;
  taggedCoachId: string | null;
} {
  let world: GameWorld = initializeGameWorld(seed, { gameMode: 'observation' as never });
  let turns = 0;
  let found = findExtraTimeFixture(world);
  let taggedCoachId = findEffectiveTagCoachId(world);
  while (turns < maxTurns && (world.seasonState.seasonNumber < minSeasons || !found || !taggedCoachId)) {
    world = executeCurrentWindow(world, { favoriteTeamIds: [], favoritePlayerIds: [] }).world;
    turns += 1;
    found = findExtraTimeFixture(world);
    taggedCoachId = findEffectiveTagCoachId(world);
  }
  if (!found) throw new Error(`种子 ${seed} 推进 ${turns} 个窗口后当前赛季仍没有加时杯赛`);
  return { world, found, turns, taggedCoachId };
}

async function noOverflow(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
}

/** 名人堂挑两支球队核对：奖杯最多的一支，和一支一冠未得的（没有就只核对前者）。 */
function pickHallTeams(world: GameWorld) {
  const byTrophies = Object.keys(world.teamBases).sort((a, b) =>
    (world.teamTrophies[b]?.length ?? 0) - (world.teamTrophies[a]?.length ?? 0));
  const picks = [{ teamId: byTrophies[0], label: 'dynasty' }];
  const noTrophy = byTrophies.find(id => (world.teamTrophies[id]?.length ?? 0) === 0);
  if (noTrophy) picks.push({ teamId: noTrophy, label: 'no-trophy' });
  return picks.map(pick => ({
    ...pick,
    trophies: world.teamTrophies[pick.teamId]?.length ?? 0,
    players: clubMeritPlayers(world, pick.teamId),
    coaches: clubMeritCoaches(world, pick.teamId),
  }));
}

function attachErrorCollectors(page: Page, errors: string[]): void {
  page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message: ConsoleMessage) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(`${message.type()}: ${message.text()}`);
  });
}

async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() => document.body.innerText.trim().length > 0, undefined, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(500);
}

// 环境音乐在没有用户手势时会触发 Chromium 的自动播放告警；放开该策略后仍按严格口径收集 error/warning。
const browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
try {
  // ---------- 1) 全新存档 ----------
  for (const viewport of [{ name: 'desktop', width: 1280, height: 720 }, { name: 'mobile', width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    const page = await context.newPage();
    const errors: string[] = [];
    attachErrorCollectors(page, errors);

    await page.goto(base, { waitUntil: 'networkidle' });
    check(
      await page.getByLabel(`版本 ${packageJson.version}`).count() === 1,
      `${viewport.name}: 欢迎页版本号不是 ${packageJson.version}`,
    );
    const manifest = await readBuildManifest(page);
    if (viewport.name === 'desktop') report.buildManifest = manifest;
    if (manifest === null) {
      notes.push('读不到 /build-manifest.json，跳过 ICP 页脚断言');
    } else if (manifest.enableIcpFiling === true) {
      check(await page.getByTestId('icp-filing').count() === 1, `${viewport.name}: 欢迎页缺少 ICP 页脚`);
    } else {
      check(await page.getByTestId('icp-filing').count() === 0, `${viewport.name}: 构建关闭了 ICP 备案却仍然渲染页脚`);
    }
    check(await noOverflow(page), `${viewport.name}: 欢迎页横向溢出`);
    await page.screenshot({ path: `${outDir}/${viewport.name}-welcome.png` });

    await page.getByTestId('start-observation').click();
    await page.getByTestId('dashboard').waitFor({ timeout: 30000 });
    await page.waitForTimeout(800);
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('dashboard').waitFor({ timeout: 30000 });
    check(await noOverflow(page), `${viewport.name}: 仪表盘横向溢出`);
    check(errors.length === 0, `${viewport.name}: 全新存档流程出现控制台错误 ${JSON.stringify(errors)}`);
    await page.screenshot({ path: `${outDir}/${viewport.name}-dashboard.png` });
    await context.close();
  }

  // ---------- 2) 深档注入 ----------
  const deep = buildDeepWorld();
  const archived = (deep.world.matchHistory ?? []).filter(entry => entry.et);
  report.deep = {
    seed,
    turns: deep.turns,
    season: deep.world.seasonState.seasonNumber,
    fixture: deep.found,
    archivedExtraTimeRows: archived.length,
    archivedRowsWithRegulation: archived.filter(entry => entry.regHomeGoals !== undefined).length,
    freeAgents: deep.world.freeAgentPool?.length ?? 0,
    rawBytes: JSON.stringify(deep.world).length,
  };

  const desktop = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await desktop.newPage();
  const errors: string[] = [];
  attachErrorCollectors(page, errors);

  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByTestId('start-observation').click();
  await page.getByTestId('dashboard').waitFor({ timeout: 30000 });
  await page.waitForTimeout(800);

  const envelope = await readSave(page);
  if (!check(envelope, '开局后读不到存档信封')) throw new Error('没有可用的存档信封');
  const teamId = deep.world.league1Standings[0]?.teamId ?? Object.keys(deep.world.teamBases)[0];
  envelope!.state.world = deep.world;
  envelope!.state.favoriteTeamId = teamId;
  envelope!.state.favoriteTeamIds = [teamId];
  envelope!.state.favoritePlayerIds = [];
  envelope!.state.lastResults = [];
  envelope!.state.lastNews = [];
  const injected = LZString.compressToUTF16(JSON.stringify(envelope));
  await page.evaluate(([key, text]) => localStorage.setItem(key, text), [SAVE_KEY, injected] as const);
  await page.reload({ waitUntil: 'networkidle' });
  check(await page.getByTestId('dashboard').waitFor({ timeout: 30000 }).then(() => true, () => false), '注入深档后没有回到仪表盘');
  await settle(page);
  const hydrated = await readSave(page);
  check(
    (hydrated?.state.world.seasonState.seasonNumber ?? 0) >= minSeasons,
    `注入的深档被应用改写或隔离（存档赛季号 ${hydrated?.state.world.seasonState.seasonNumber}）`,
  );
  await page.screenshot({ path: `${outDir}/deep-dashboard.png` });

  const cupUrl = `${base}/cup/${deep.found.type}`;
  const etHome = deep.found.home - deep.found.regHome;
  const etAway = deep.found.away - deep.found.regAway;
  const annotation = `加时 ${etHome}-${etAway}`;
  const regulationScore = `${deep.found.regHome}-${deep.found.regAway}`;

  await page.goto(cupUrl, { waitUntil: 'networkidle' });
  await page.getByText(new RegExp(`加时 \\d+-\\d+`)).first().waitFor({ timeout: 60000 }).catch(() => {});
  const bracketText = await page.locator('body').innerText();
  check(new RegExp(`加时 \\d+-\\d+`).test(bracketText), `对阵图没有新口径加时标注（${cupUrl}）`);
  check(!bracketText.includes('含加时'), '对阵图出现旧档回退标注「含加时」');
  check(bracketText.includes(annotation), `对阵图没有显示本场加时标注 ${annotation}`);
  await page.screenshot({ path: `${outDir}/deep-cup-extra-time.png`, fullPage: true });

  // 列表视图里单场淘汰卡片带 data-tie-id，可以逐场核对行分与标注。
  await page.getByRole('tab', { name: '对阵列表' }).click();
  await page.waitForTimeout(400);
  const roundLabel = /R(\d+)/.exec(deep.found.fixtureId)?.[1];
  const roundTab = roundLabel ? page.getByRole('tab', { name: new RegExp(`^${roundLabel}强`) }) : null;
  if (roundTab && await roundTab.count() > 0) await roundTab.first().click();
  await page.waitForTimeout(400);
  const card = page.locator(`[data-tie-id="${deep.found.fixtureId}"]`).first();
  check(await card.count() > 0, `列表视图找不到本场卡片 ${deep.found.fixtureId}`);
  if (await card.count() > 0) {
    const cardText = await card.innerText();
    check(cardText.includes(annotation), `列表卡片没有加时标注 ${annotation}：${cardText.replace(/\s+/g, ' ')}`);
    check(cardText.includes(String(deep.found.regHome)) && cardText.includes(String(deep.found.regAway)), `列表卡片没有常规时间比分 ${regulationScore}：${cardText.replace(/\s+/g, ' ')}`);
  }
  await page.screenshot({ path: `${outDir}/deep-cup-list.png`, fullPage: true });
  report.cup = { url: cupUrl, annotation, regulationScore, fixtureId: deep.found.fixtureId };

  await page.goto(cupUrl, { waitUntil: 'networkidle' });
  // 刷新后「对阵列表」不会回到刷新前选中的那一轮（它会落到默认轮次），所以要重新定位到本场所在
  // 的轮次再断言；这里要验的是标注有没有被持久化，而不是页面默认显示哪一轮。
  await page.getByRole('tab', { name: '对阵列表' }).click().catch(() => {});
  await page.waitForTimeout(400);
  if (roundTab && await roundTab.count() > 0) await roundTab.first().click();
  await page.waitForTimeout(400);
  const reloadedCard = page.locator(`[data-tie-id="${deep.found.fixtureId}"]`).first();
  if (check(await reloadedCard.count() > 0, `刷新后列表视图找不到本场卡片 ${deep.found.fixtureId}`)) {
    const reloadedText = (await reloadedCard.innerText()).replace(/\s+/g, ' ');
    check(reloadedText.includes(annotation), `刷新后加时标注丢失：${annotation}（${reloadedText}）`);
  }
  const afterReload = await page.locator('body').innerText();
  check(!afterReload.includes('含加时'), '刷新后出现旧档回退标注「含加时」');

  // 赛历：常规时间打平、加时决出的场次必须按含加时的最终比分着色，而不是被染成平局。
  const decided = findDecidedExtraTimeResult(deep.world);
  if (decided) {
    const { windowId, result } = decided;
    const totalHome = result.homeGoals + (result.etHomeGoals ?? 0);
    const totalAway = result.awayGoals + (result.etAwayGoals ?? 0);
    const expectedClass = totalHome > totalAway ? 'text-green-400' : 'text-red-400';
    await page.goto(`${base}/calendar`, { waitUntil: 'networkidle' });
    await settle(page);
    const toggle = page.locator(`[aria-controls="calendar-window-${windowId}"]`).first();
    if (check(await toggle.count() > 0, `赛历找不到阶段 ${windowId} 的展开按钮`)) {
      await toggle.click();
      await page.waitForTimeout(300);
      const row = page.getByTestId(`calendar-result-${result.fixtureId}`).first();
      if (check(await row.count() > 0, `赛历找不到赛果行 ${result.fixtureId}`)) {
        const scoreClass = await row.locator('span.font-bold').first().getAttribute('class');
        check(
          (scoreClass ?? '').includes(expectedClass),
          `赛历胜负着色没有按含加时最终比分（${totalHome}:${totalAway}，期望 ${expectedClass}）：${scoreClass}`,
        );
        const rowText = (await row.innerText()).replace(/\s+/g, ' ');
        check(
          rowText.includes(`${result.homeGoals}:${result.awayGoals}`),
          `赛历没有显示常规时间比分 ${result.homeGoals}:${result.awayGoals}：${rowText}`,
        );
        check(
          rowText.includes(`加时 ${result.etHomeGoals ?? 0}:${result.etAwayGoals ?? 0}`),
          `赛历没有显示加时标注：${rowText}`,
        );
        report.calendar = {
          fixtureId: result.fixtureId,
          regulation: `${result.homeGoals}:${result.awayGoals}`,
          fullTime: `${totalHome}:${totalAway}`,
          expectedClass,
          actualClass: scoreClass,
        };
        await page.screenshot({ path: `${outDir}/deep-calendar-extra-time.png`, fullPage: true });
      }
    }
  } else {
    notes.push('深档赛历里没有「常规时间打平、加时决出」的场次，跳过赛历着色断言');
  }

  // 教练详情页：球员时代带下来的性格标签要能读到，并且文案必须与引擎推导的逐句一致。
  const taggedCoachId = deep.taggedCoachId;
  if (taggedCoachId) {
    await page.goto(`${base}/coach/${taggedCoachId}`, { waitUntil: 'networkidle' });
    await settle(page);
    const panel = page.getByTestId('coach-tag-effects').first();
    if (check(await panel.count() > 0, `带标签教练 ${taggedCoachId} 的详情页没有性格标签面板`)) {
      const panelText = (await panel.innerText()).replace(/\s+/g, ' ');
      check(panelText.includes('性格标签'), `性格标签面板缺少标题：${panelText}`);
      const expected = describeCoachTagEffects(deep.world.coachBases[taggedCoachId]);
      for (const tag of expected.tags) {
        check(panelText.includes(tag.label), `性格标签面板缺少标签「${tag.label}」：${panelText}`);
        if (tag.lines.length > 0) {
          for (const line of tag.lines) {
            check(panelText.includes(line), `性格标签面板缺少引擎推导的说明「${line}」：${panelText}`);
          }
        } else {
          check(panelText.includes('不产生效果'), `无效标签「${tag.label}」没有标成不产生效果：${panelText}`);
        }
      }
      report.coachTags = {
        coachId: taggedCoachId,
        tags: expected.tags.map(tag => ({ tag: tag.tag, lines: tag.lines })),
        text: panelText.slice(0, 400),
      };
      await page.screenshot({ path: `${outDir}/deep-coach-tags.png`, fullPage: true });
    }
  } else {
    notes.push('深档里没有带生效标签的教练，跳过教练详情页标签断言');
  }

  // 球队名人堂：名额制 + 本队贡献分。页面渲染的每一行都要和 Node 侧同一模块算出的结果逐条一致，
  // 并且不再逐座铺奖杯标签。
  const hallReports: unknown[] = [];
  for (const hall of pickHallTeams(deep.world)) {
    await page.goto(`${base}/team/${hall.teamId}`, { waitUntil: 'networkidle' });
    await settle(page);
    await page.getByRole('tab', { name: '名人堂' }).click().catch(() => undefined);
    await page.waitForTimeout(500);
    const playerSection = page.locator('section[aria-labelledby="club-hall-players"]');
    const coachSection = page.locator('section[aria-labelledby="club-hall-coaches"]');
    if (!check(await playerSection.count() > 0, `${hall.label}: 球队页没有功勋球员分区`)) continue;

    const renderedPlayers = await playerSection.locator('li').evaluateAll(nodes => nodes.map(node => ({
      name: node.querySelector('a')?.textContent?.trim() ?? '',
      text: (node.textContent ?? '').replace(/\s+/g, ' ').trim(),
    })));
    const renderedCoaches = await coachSection.locator('li').evaluateAll(nodes => nodes.map(node => ({
      name: node.querySelector('a')?.textContent?.trim() ?? '',
      text: (node.textContent ?? '').replace(/\s+/g, ' ').trim(),
    })));

    check(
      renderedPlayers.length === hall.players.length,
      `${hall.label}: 功勋球员渲染 ${renderedPlayers.length} 行，引擎算出 ${hall.players.length} 行`,
    );
    hall.players.forEach((player, index) => {
      const row = renderedPlayers[index];
      if (!check(Boolean(row), `${hall.label}: 球员第 ${index + 1} 行没有渲染`)) return;
      check(row.name === player.name, `${hall.label}: 球员第 ${index + 1} 行是「${row.name}」，引擎算出「${player.name}」`);
      check(row.text.includes(`效力 ${player.seasons.length} 季`), `${hall.label}: ${player.name} 的效力季数不对：${row.text}`);
      check(row.text.includes(`出场 ${player.appearances}`), `${hall.label}: ${player.name} 的出场数不对：${row.text}`);
      for (const title of player.titles) {
        const label = CLUB_MERIT_TITLE_LABELS[title];
        check(row.text.includes(label), `${hall.label}: ${player.name} 缺少称号「${label}」：${row.text}`);
      }
    });

    check(
      renderedCoaches.length === hall.coaches.length,
      `${hall.label}: 功勋教练渲染 ${renderedCoaches.length} 行，引擎算出 ${hall.coaches.length} 行`,
    );
    hall.coaches.forEach((coach, index) => {
      const row = renderedCoaches[index];
      if (!check(Boolean(row), `${hall.label}: 教练第 ${index + 1} 行没有渲染`)) return;
      check(row.name === coach.coachName, `${hall.label}: 教练第 ${index + 1} 行是「${row.name}」，引擎算出「${coach.coachName}」`);
      check(row.text.includes(`执教 ${coach.seasons} 季`), `${hall.label}: ${coach.coachName} 的执教季数不对：${row.text}`);
      for (const title of coach.titles) {
        const label = CLUB_MERIT_TITLE_LABELS[title];
        check(row.text.includes(label), `${hall.label}: ${coach.coachName} 缺少称号「${label}」：${row.text}`);
      }
    });

    const sectionText = `${await playerSection.innerText()}\n${await coachSection.innerText()}`;
    check(!/·\s*S\d+/.test(sectionText), `${hall.label}: 名人堂仍然逐座铺奖杯标签`);
    hallReports.push({
      label: hall.label,
      teamId: hall.teamId,
      teamName: deep.world.teamBases[hall.teamId]?.name,
      trophies: hall.trophies,
      players: hall.players.map(player => ({
        name: player.name,
        seasons: player.seasons.length,
        appearances: player.appearances,
        trophies: player.trophyCount,
        titles: player.titles,
      })),
      coaches: hall.coaches.map(coach => ({
        name: coach.coachName,
        seasons: coach.seasons,
        trophies: coach.trophyCount,
        titles: coach.titles,
      })),
    });
    await page.screenshot({ path: `${outDir}/deep-hall-${hall.label}.png`, fullPage: true });
  }
  if (hallReports.length > 0) report.hall = hallReports;
  else notes.push('深档里没有可核对的球队名人堂，跳过名人堂断言');

  // 关键节点时仪表盘没有「推进」按钮，所以用一次持久化设置变更（切换关注球队）触发真实存档写入，
  // 验证新字段能穿过 hydrate → 内存 → 再写盘。
  await page.goto(`${base}/settings`, { waitUntil: 'networkidle' });
  await settle(page);
  const favoriteSelect = page.locator('select[aria-label="添加或切换关注球队"]');
  if (check(await favoriteSelect.count() === 1, '设置页没有关注球队下拉框')) {
    const options = await favoriteSelect.locator('option').evaluateAll(nodes =>
      nodes.map(node => (node as HTMLOptionElement).value).filter(Boolean));
    const currentFavorites = (await readSave(page))?.state.favoriteTeamIds as string[] | undefined;
    const candidate = options.find(value => !(currentFavorites ?? []).includes(value)) ?? options[0];
    const rawBefore = await page.evaluate(key => localStorage.getItem(key), SAVE_KEY);
    await favoriteSelect.selectOption(candidate);
    const deadline = Date.now() + 30000;
    let rawAfter = rawBefore;
    while (Date.now() < deadline && rawAfter === rawBefore) {
      await page.waitForTimeout(500);
      rawAfter = await page.evaluate(key => localStorage.getItem(key), SAVE_KEY);
    }
    check(rawAfter !== rawBefore, '切换关注球队后存档没有写盘');
    notes.push(`触发存档写入的方式：设置页切换关注球队 → ${candidate}`);
  }

  // 设置页：存档构成要点开才算，分类、条目数与裁剪规则都要读得到。
  const compositionToggle = page.getByTestId('save-composition-toggle').first();
  if (check(await compositionToggle.count() > 0, '设置页没有存档构成入口')) {
    check(
      await page.getByTestId('save-composition-report').count() === 0,
      '存档构成在点开之前就已经算好了（应当懒计算）',
    );
    await compositionToggle.click();
    const compositionReport = page.getByTestId('save-composition-report').first();
    const appeared = await compositionReport.waitFor({ timeout: 120000 }).then(() => true, () => false);
    if (check(appeared, '点开存档构成后 120 秒内没有算出结果')) {
      const compositionText = (await compositionReport.innerText()).replace(/\s+/g, ' ');
      check(compositionText.includes('压缩后'), `存档构成没有总大小：${compositionText.slice(0, 200)}`);
      check(compositionText.includes('各类占用') && compositionText.includes('条目数'), `存档构成缺少分类或条目数：${compositionText.slice(0, 200)}`);
      check(
        compositionText.includes(`交手记录只保留最近 ${MATCH_HISTORY_SEASONS} 个赛季`),
        `存档构成的裁剪规则没有读引擎常量：${compositionText.slice(0, 400)}`,
      );
      report.saveComposition = { text: compositionText.slice(0, 600) };
      await page.screenshot({ path: `${outDir}/deep-settings-composition.png`, fullPage: true });
    }
  }

  await page.waitForTimeout(500);
  const afterSave = await readSave(page);
  const savedJson = JSON.stringify(afterSave);
  check(savedJson.includes('"regHome"'), '重新存档后杯赛 regHome 字段丢失');
  if (archived.length > 0) {
    check(savedJson.includes('"regHomeGoals"'), '重新存档后归档 regHomeGoals 字段丢失');
  } else {
    notes.push('深档归档里没有加时行，跳过 regHomeGoals 断言');
  }

  const freeAgent = deep.world.freeAgentPool?.[0];
  if (freeAgent) {
    await page.goto(`${base}/player/${freeAgent.uuid}`, { waitUntil: 'networkidle' });
    await settle(page);
    const body = await page.locator('body').innerText();
    check(body.includes('自由球员'), '自由球员详情页没有渲染自由球员视图');
    await page.screenshot({ path: `${outDir}/deep-free-agent.png` });
  } else {
    notes.push('深档里没有自由球员，跳过自由球员详情页');
  }

  await page.goto(`${base}/coaches`, { waitUntil: 'networkidle' });
  await page.getByRole('tab', { name: /已退役/ }).first().waitFor({ timeout: 30000 }).catch(() => {});
  check(await page.getByRole('tab', { name: /已退役/ }).count() >= 1, '教练页没有「已退役」筛选');
  await page.screenshot({ path: `${outDir}/deep-coaches.png`, fullPage: true });

  await page.goto(`${base}/transfers`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /数据说明/ }).first().waitFor({ timeout: 30000 }).catch(() => {});
  check(await page.getByRole('button', { name: /数据说明/ }).count() >= 1, '/transfers 没有裁剪口径说明');

  await page.goto(`${base}/history`, { waitUntil: 'networkidle' });
  await page.getByText('荣誉殿堂', { exact: true }).first().click();
  await page.getByRole('button', { name: /数据说明/ }).first().waitFor({ timeout: 30000 }).catch(() => {});
  check(await page.getByRole('button', { name: /数据说明/ }).count() >= 1, '/history 荣誉殿堂页签没有裁剪口径说明');

  await page.goto(`${base}/compare`, { waitUntil: 'networkidle' });
  await settle(page);
  const selects = page.locator('select');
  if (await selects.count() >= 2) {
    const options = await selects.nth(0).locator('option').evaluateAll(nodes => nodes.map(node => (node as HTMLOptionElement).value).filter(Boolean));
    const first = options[0];
    const second = options.find(value => value !== first) ?? first;
    await selects.nth(0).selectOption(first);
    await selects.nth(1).selectOption(second);
    await page.getByRole('button', { name: /数据说明/ }).first().waitFor({ timeout: 20000 }).catch(() => {});
    check(await page.getByRole('button', { name: /数据说明/ }).count() >= 1, '对比页选中两队后没有裁剪口径说明');
    await page.screenshot({ path: `${outDir}/deep-compare.png`, fullPage: true });
  } else {
    notes.push('对比页没有找到两个下拉框，跳过对比页说明校验');
  }

  await page.goto(`${base}/chronicle`, { waitUntil: 'networkidle' });
  await settle(page);
  const chronicleText = await page.locator('body').innerText();
  report.chronicle = { showsExtraTimeAnnotation: chronicleText.includes('加时') };
  if (!chronicleText.includes('加时')) notes.push('编年史页面本次没有出现加时标注（取决于难忘比赛抽样）');
  await page.screenshot({ path: `${outDir}/deep-chronicle.png`, fullPage: true });

  check(errors.length === 0, `深档流程出现控制台错误 ${JSON.stringify(errors.slice(0, 5))}`);
  await desktop.close();

  // ---------- 3) 路由巡检 ----------
  const world = deep.world;
  const playerId = Object.values(world.squads).flat()[0]?.uuid;
  const coachId = Object.keys(world.coachBases)[0];
  const routes = [...new Set([
    '/', '/calendar', '/league/1', '/league/2', '/league/3',
    '/cup/league_cup', '/cup/super_cup', '/cup/world_cup', '/cup/mainland_cup', '/cup/southern_cup', '/cup/eastern_cup',
    '/teams', '/coaches', '/players', '/history', '/chronicle', '/legends', '/transfers', '/market', '/memorable',
    '/search', '/compare', '/team-editor', '/settings',
    `/team/${teamId}`,
    ...(playerId ? [`/player/${playerId}`] : []),
    ...(coachId ? [`/coach/${coachId}`] : []),
    ...(taggedCoachId ? [`/coach/${taggedCoachId}`] : []),
  ])];

  for (const viewport of [{ name: 'desktop', width: 1280, height: 720 }, { name: 'mobile', width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } });
    await context.addInitScript(([key, text]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, text);
    }, [SAVE_KEY, injected] as const);
    const routePage = await context.newPage();
    const routeErrors: string[] = [];
    attachErrorCollectors(routePage, routeErrors);
    for (const route of routes) {
      await routePage.goto(`${base}${route}`, { waitUntil: 'networkidle' });
      await settle(routePage);
      const text = await routePage.locator('body').innerText();
      check(text.trim().length > 0, `${viewport.name} ${route}: 页面空白`);
      check(await noOverflow(routePage), `${viewport.name} ${route}: 横向溢出`);
    }
    check(routeErrors.length === 0, `${viewport.name} 路由巡检出现控制台错误 ${JSON.stringify(routeErrors.slice(0, 5))}`);
    await context.close();
  }
  report.routes = { count: routes.length, viewports: 2 };

  report.notes = notes;
  report.finishedAt = new Date().toISOString();
  report.failures = failures;
  report.passed = failures.length === 0;
  writeFileSync(`${outDir}/report.json`, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({
    passed: failures.length === 0,
    version: packageJson.version,
    failures,
    notes,
    deep: report.deep,
    cup: report.cup,
    calendar: report.calendar,
    coachTags: report.coachTags,
    hall: report.hall,
    saveComposition: report.saveComposition,
    chronicle: report.chronicle,
  }, null, 2));
  if (failures.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
}
