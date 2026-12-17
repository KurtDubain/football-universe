// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeGameWorld, type GameWorld } from '../engine/season/season-manager';
import { useGameStore } from '../store/game-store';
import type { PlayerSeasonStats } from '../types/player';
import League from './League';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
let originalMatchMedia: typeof window.matchMedia;
let originalInnerWidth: PropertyDescriptor | undefined;

function stubViewport(width: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  window.matchMedia = ((query: string) => {
    const max = /\(max-width:\s*(\d+)px\)/.exec(query);
    const min = /\(min-width:\s*(\d+)px\)/.exec(query);
    const matches = max
      ? width <= Number(max[1])
      : min
        ? width >= Number(min[1])
        : false;
    return {
      matches,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    };
  }) as typeof window.matchMedia;
}

function buildWorld(): GameWorld {
  const world = initializeGameWorld(20260813);
  const standings = world.league1Standings;
  const [first, second] = standings;
  const firstTeamId = first.teamId;
  const player = world.squads[firstTeamId][0];

  world.league1Standings = [
    {
      ...first,
      played: 10,
      won: 8,
      drawn: 1,
      lost: 1,
      goalsFor: 25,
      goalsAgainst: 8,
      goalDifference: 17,
      points: 25,
      form: ['W', 'W', 'D', 'L', 'W'],
      previousPosition: 2,
    },
    {
      ...second,
      played: 10,
      won: 7,
      drawn: 2,
      lost: 1,
      goalsFor: 20,
      goalsAgainst: 9,
      goalDifference: 11,
      points: 23,
      form: ['W', 'D', 'W', 'W', 'L'],
      previousPosition: 1,
    },
    ...standings.slice(2),
  ];

  const stat: PlayerSeasonStats = {
    playerId: player.uuid,
    teamId: firstTeamId,
    goals: 5,
    leagueGoals: 4,
    assists: 2,
    yellowCards: 0,
    redCards: 0,
    appearances: 10,
    cleanSheets: 0,
    saves: 0,
    keyBlocks: 0,
    bigChances: 6,
    keyPasses: 3,
  };
  world.playerStats = { ...world.playerStats, [player.uuid]: stat };
  world.playerStatSegments = { [player.uuid]: stat };
  return world;
}

function renderLeague(world: GameWorld, level = 1) {
  useGameStore.setState({ world });
  act(() => {
    root.render(
      <MemoryRouter initialEntries={[`/league/${level}`]}>
        <Routes>
          <Route path="/league/:level" element={<League />} />
        </Routes>
      </MemoryRouter>,
    );
  });
}

function detailItem(details: HTMLElement, label: string): HTMLElement {
  const dt = [...details.querySelectorAll('dt')].find(node => node.textContent === label);
  expect(dt, `找不到展开项 ${label}`).toBeTruthy();
  return dt!.parentElement as HTMLElement;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  originalMatchMedia = window.matchMedia;
  originalInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  useGameStore.setState({
    world: null,
    favoriteTeamId: null,
    favoriteTeamIds: [],
    favoritePlayerIds: [],
    starredFixtureIds: [],
    narrativeMemory: [],
    isAdvancing: false,
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.matchMedia = originalMatchMedia;
  if (originalInnerWidth) {
    Object.defineProperty(window, 'innerWidth', originalInnerWidth);
  }
});

describe('League standings mobile expansion', () => {
  it('expands the five hidden fields under the tapped row and toggles from one row at a time', () => {
    stubViewport(390);
    const world = buildWorld();
    renderLeague(world);

    const rows = [...container.querySelectorAll<HTMLTableRowElement>('[data-testid="league-standing-row"]')];
    const toggles = [...container.querySelectorAll<HTMLButtonElement>('[data-testid="league-standing-toggle"]')];
    expect(rows).toHaveLength(world.league1Standings.length);
    expect(toggles).toHaveLength(rows.length);
    expect(container.querySelectorAll('[data-testid="league-standing-details"]')).toHaveLength(0);
    for (const toggle of toggles) {
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.getAttribute('aria-controls')).toBeTruthy();
      expect(toggle.disabled).toBe(false);
    }

    // 整行可点：第一行展开
    act(() => rows[0].click());
    const firstToggle = toggles[0];
    const detailsId = firstToggle.getAttribute('aria-controls')!;
    let details = container.querySelector<HTMLTableRowElement>('[data-testid="league-standing-details"]');
    expect(details).not.toBeNull();
    expect(details!.id).toBe(detailsId);
    expect(firstToggle.getAttribute('aria-expanded')).toBe('true');
    expect(rows[0].nextElementSibling).toBe(details);
    expect(details!.querySelector('td')?.colSpan).toBe(8);

    // 复用隐藏列的渲染：进 / 失 / 射手 / 形势 / 近况
    expect(detailItem(details!, '进').querySelector('dd')?.textContent).toBe('25');
    expect(detailItem(details!, '失').querySelector('dd')?.textContent).toBe('8');
    const scorerLink = detailItem(details!, '全赛事队内射手').querySelector<HTMLAnchorElement>('a');
    expect(scorerLink).not.toBeNull();
    expect(scorerLink!.getAttribute('href')).toBe(`/player/${world.squads[world.league1Standings[0].teamId][0].uuid}`);
    expect(scorerLink!.textContent).toContain('5球');
    expect(detailItem(details!, '形势').textContent).toContain('领先 2 分');
    expect(detailItem(details!, '近况').querySelectorAll('dd span')).toHaveLength(5);
    expect(detailItem(details!, '近况').querySelector('dd')?.textContent).toBe('胜胜平负胜');

    // 再点同一行收起
    act(() => rows[0].click());
    expect(container.querySelector('[data-testid="league-standing-details"]')).toBeNull();
    expect(firstToggle.getAttribute('aria-expanded')).toBe('false');

    // 切换控件本身可展开，且不会因为冒泡到行上被二次切换
    act(() => toggles[0].click());
    expect(container.querySelectorAll('[data-testid="league-standing-details"]')).toHaveLength(1);
    expect(firstToggle.getAttribute('aria-expanded')).toBe('true');

    // 点另一行：前一行收起，只保留新展开的一行
    act(() => rows[1].click());
    details = container.querySelector<HTMLTableRowElement>('[data-testid="league-standing-details"]');
    expect(container.querySelectorAll('[data-testid="league-standing-details"]')).toHaveLength(1);
    expect(details!.id).toBe(toggles[1].getAttribute('aria-controls'));
    expect(toggles[0].getAttribute('aria-expanded')).toBe('false');
    expect(toggles[1].getAttribute('aria-expanded')).toBe('true');
    expect(rows[1].nextElementSibling).toBe(details);
  });

  it('keeps a native focusable button as the keyboard toggle with focus-visible ring', () => {
    stubViewport(390);
    renderLeague(buildWorld());

    const toggle = container.querySelector<HTMLButtonElement>('[data-testid="league-standing-toggle"]')!;
    expect(toggle.tagName).toBe('BUTTON');
    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBeTruthy();
    expect(toggle.className).toContain('focus-visible:outline-[var(--focus-ring)]');
    expect(toggle.className).toContain('min-h-11');
    expect(toggle.className).toContain('min-w-11');

    act(() => toggle.focus());
    expect(document.activeElement).toBe(toggle);
  });

  it('gives the mobile team link a 44px hit area without fattening the desktop link', () => {
    stubViewport(390);
    renderLeague(buildWorld());

    const link = container.querySelector<HTMLAnchorElement>('[data-testid="league-standing-row"] a[href^="/team/"]')!;
    expect(link.className).toContain('min-h-11');
    expect(link.className).toContain('min-w-11');
    expect(link.className).toContain('sm:min-h-0');
    expect(link.className).toContain('sm:min-w-0');
  });

  it('does not render toggle or expansion rows on desktop and leaves all 13 columns intact', () => {
    stubViewport(1280);
    const world = buildWorld();
    renderLeague(world);

    const rows = [...container.querySelectorAll<HTMLTableRowElement>('[data-testid="league-standing-row"]')];
    expect(rows).toHaveLength(world.league1Standings.length);
    expect(rows[0].querySelectorAll('td')).toHaveLength(13);
    expect(container.querySelectorAll('thead th')).toHaveLength(13);
    expect(container.querySelectorAll('[data-testid="league-standing-toggle"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid="league-standing-details"]')).toHaveLength(0);
    expect(rows[0].querySelector('button')).toBeNull();

    act(() => rows[0].click());
    expect(container.querySelectorAll('[data-testid="league-standing-details"]')).toHaveLength(0);
  });
});
