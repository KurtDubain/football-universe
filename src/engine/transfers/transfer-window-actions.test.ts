import { describe, expect, it } from 'vitest';
import {
  applyOfferTransfer,
  applyOutgoingBid,
  autoResolveRemaining,
  countPendingTransferDecisions,
  signFreeAgent,
} from './transfer-window-actions';
import { buildTransferWindowHandoffSummary, describePendingTransferAutoResolve } from './transfer-window-summary';
import type { GameWorld } from '../season/season-manager';
import type { Player, PlayerSeasonStats } from '../../types/player';
import type { FinanceState, TeamBase } from '../../types/team';
import type { IncomingOffer, OutgoingTarget } from '../../types/transfer';

function makeTeam(id: string, overall: number): TeamBase {
  return {
    id,
    name: id,
    shortName: id.slice(0, 3),
    color: '#000',
    tier: overall >= 82 ? 'elite' : 'mid',
    overall,
    attack: overall,
    midfield: overall,
    defense: overall,
    stability: overall,
    depth: overall,
    reputation: overall,
    initialLeagueLevel: 1,
    expectation: 3,
    region: '大陆+测试',
  };
}

function makePlayer(uuid: string, teamId: string, number: number, rating: number): Player {
  return {
    uuid,
    teamId,
    name: uuid,
    number,
    position: 'FW',
    rating,
    goalScoring: 70,
    marketValue: 10,
    age: 25,
    peakRating: rating,
    peakAge: 27,
  };
}

function makeStat(uuid: string, teamId: string): PlayerSeasonStats {
  return {
    playerId: uuid,
    teamId,
    goals: 8,
    assists: 2,
    yellowCards: 0,
    redCards: 0,
    appearances: 20,
    cleanSheets: 0,
    saves: 0,
    keyBlocks: 0,
    bigChances: 8,
    keyPasses: 2,
  };
}

function makeFinance(cash = 100): FinanceState {
  return {
    cash,
    totalIncome: 0,
    totalExpense: 0,
    history: [{
      season: 3,
      startCash: cash,
      endCash: cash,
      prizeMoney: 0,
      tvSponsor: 0,
      transferIncome: 0,
      salaries: 0,
      transferExpense: 0,
    }],
  };
}

function buildWorld(): GameWorld {
  const seller = makeTeam('seller', 70);
  const buyer = makeTeam('buyer', 90);
  const sellingPlayer = makePlayer('p-sell', 'seller', 9, 84);
  const sellerOther = makePlayer('p-seller-other', 'seller', 10, 68);
  const buyerRelease = makePlayer('p-release', 'buyer', 17, 60);
  const buyerKeep = makePlayer('p-buyer-keep', 'buyer', 11, 88);

  return {
    seasonState: {
      seasonNumber: 4,
      currentWindowIndex: 0,
      calendar: [],
      completed: false,
      isWorldCupYear: false,
    },
    teamBases: { seller, buyer },
    teamStates: {} as never,
    coachBases: {},
    coachStates: {},
    coachCareers: {},
    league1Standings: [],
    league2Standings: [],
    league3Standings: [],
    leagueCup: undefined as never,
    superCup: undefined as never,
    worldCup: null,
    honorHistory: [],
    teamTrophies: {},
    coachTrophies: {},
    teamSeasonRecords: {},
    coachChangesThisSeason: [],
    squads: {
      seller: [sellingPlayer, sellerOther],
      buyer: [buyerRelease, buyerKeep],
    },
    playerStats: {
      'p-sell': makeStat('p-sell', 'seller'),
      'p-release': makeStat('p-release', 'buyer'),
    },
    nextPlayerUuidCounter: 10,
    retirementHistory: [],
    freeAgentPool: [],
    transferRumors: [],
    playerStatsHistory: {},
    transferWindow: {
      season: 3,
      status: 'open',
      incomingOffers: [],
      outgoingTargets: [],
      freeAgentUuids: [],
      signedFromPool: [],
    },
    coachCandidatePool: [],
    coachRetirementHistory: [],
    nextCoachIdCounter: 0,
    activeEvents: [],
    achievements: [],
    newsLog: [],
    seed: 1,
    rngState: 123,
    seasonStartLevels: {},
    seasonBuffs: [],
    prediction: undefined,
    godHandUsed: false,
    coins: 0,
    bets: [],
    matchHistory: [],
    seasonBuffsHistory: [],
    playerAwardsHistory: [],
    transferHistory: [],
    memorableMatches: [],
    gameMode: 'free',
    totalElapsedWindows: 0,
    teamFinances: {
      seller: makeFinance(100),
      buyer: makeFinance(100),
    },
    continentalCups: { mainland_cup: null, southern_cup: null, eastern_cup: null },
  };
}

describe('transfer-window store actions', () => {
  it('summarizes automatic rejections and skipped targets without inventing activity', () => {
    const before = buildWorld();
    before.transferWindow!.incomingOffers = [{
      id: 'offer-auto',
      playerId: 'p-sell',
      playerName: 'p-sell',
      playerPosition: 'FW',
      playerRating: 84,
      ownerTeamId: 'seller',
      ownerTeamName: 'seller',
      buyerId: 'buyer',
      buyerName: 'buyer',
      fee: 40,
      resolution: 'pending',
    }];
    before.transferWindow!.outgoingTargets = [{
      id: 'target-auto',
      playerId: 'p-sell',
      playerName: 'p-sell',
      playerPosition: 'FW',
      playerRating: 84,
      fromTeamId: 'seller',
      fromTeamName: 'seller',
      toTeamId: 'buyer',
      suggestedFee: 40,
      resolution: 'pending',
    }];

    const resolved = autoResolveRemaining(before);
    const summary = buildTransferWindowHandoffSummary(before, resolved, ['buyer'], 'auto');

    expect(summary).toMatchObject({
      mode: 'auto',
      autoRejectedOffers: 1,
      autoSkippedTargets: 1,
      acceptedOffers: 0,
      rejectedOffers: 1,
      completedTargets: 0,
      uncompletedTargets: 1,
      signedPlayerNames: [],
      cashChanges: [{ teamId: 'buyer', delta: 0 }],
    });
    expect(resolved.rngState).toBe(before.rngState);
  });

  it('counts only the undecided items of an open window', () => {
    const world = buildWorld();
    const offer = (id: string, resolution: IncomingOffer['resolution']): IncomingOffer => ({
      id,
      playerId: 'p-sell',
      playerName: 'p-sell',
      playerPosition: 'FW',
      playerRating: 84,
      ownerTeamId: 'seller',
      ownerTeamName: 'seller',
      buyerId: 'buyer',
      buyerName: 'buyer',
      fee: 40,
      resolution,
    });
    const target = (id: string, resolution: OutgoingTarget['resolution']): OutgoingTarget => ({
      id,
      playerId: 'p-sell',
      playerName: 'p-sell',
      playerPosition: 'FW',
      playerRating: 84,
      fromTeamId: 'seller',
      fromTeamName: 'seller',
      toTeamId: 'buyer',
      suggestedFee: 40,
      resolution,
    });

    expect(countPendingTransferDecisions(world)).toBe(0);

    world.transferWindow!.incomingOffers = [offer('offer-pending', 'pending'), offer('offer-done', 'rejected')];
    world.transferWindow!.outgoingTargets = [target('target-pending', 'pending'), target('target-done', 'skipped')];
    expect(countPendingTransferDecisions(world)).toBe(2);

    // 确认弹窗的文案与新闻共用这个计数，没有待定项时不给文案。
    expect(describePendingTransferAutoResolve(world, '推进')).toContain('2 项');
    expect(describePendingTransferAutoResolve(world, '推进')).toContain('无法撤销');
    expect(describePendingTransferAutoResolve(null, '推进')).toBeNull();
    expect(describePendingTransferAutoResolve(buildWorld(), '推进')).toBeNull();

    // 自动结算之后没有待定项，弹窗和新闻都不该再提数字。
    expect(countPendingTransferDecisions(autoResolveRemaining(world))).toBe(0);
    expect(describePendingTransferAutoResolve(autoResolveRemaining(world), '推进')).toBeNull();

    // 关掉的窗口和没有窗口都不算。
    world.transferWindow!.status = 'closed';
    expect(countPendingTransferDecisions(world)).toBe(0);
    world.transferWindow = null;
    expect(countPendingTransferDecisions(world)).toBe(0);
  });

  it('keeps a staged offer from overdrawing the buyer after finances changed', () => {
    const world = buildWorld();
    world.teamFinances.buyer = makeFinance(10);
    const offer: IncomingOffer = {
      id: 'offer-unfunded',
      playerId: 'p-sell',
      playerName: 'p-sell',
      playerPosition: 'FW',
      playerRating: 84,
      ownerTeamId: 'seller',
      ownerTeamName: 'seller',
      buyerId: 'buyer',
      buyerName: 'buyer',
      fee: 40,
      resolution: 'pending',
    };

    expect(applyOfferTransfer(world, offer, 40)).toBe(world);
  });

  it('protects a playable 18-player roster from another sale', () => {
    const world = buildWorld();
    world.squads.seller = [
      world.squads.seller[0],
      ...Array.from({ length: 17 }, (_, index) => makePlayer(`seller-depth-${index}`, 'seller', 20 + index, 60)),
    ];
    const offer: IncomingOffer = {
      id: 'offer-roster-floor',
      playerId: 'p-sell',
      playerName: 'p-sell',
      playerPosition: 'FW',
      playerRating: 84,
      ownerTeamId: 'seller',
      ownerTeamName: 'seller',
      buyerId: 'buyer',
      buyerName: 'buyer',
      fee: 40,
      resolution: 'pending',
    };

    expect(applyOfferTransfer(world, offer, 40)).toBe(world);
  });

  it('keeps the buyer capped, releases its fringe player, and attributes records to transferWindow.season', () => {
    const world = buildWorld();
    const offer: IncomingOffer = {
      id: 'offer-1',
      playerId: 'p-sell',
      playerName: 'p-sell',
      playerPosition: 'FW',
      playerRating: 84,
      ownerTeamId: 'seller',
      ownerTeamName: 'seller',
      buyerId: 'buyer',
      buyerName: 'buyer',
      fee: 40,
      resolution: 'pending',
    };

    const out = applyOfferTransfer(world, offer, 40);

    expect(out.squads.seller).toHaveLength(world.squads.seller.length - 1);
    expect(out.squads.buyer).toHaveLength(world.squads.buyer.length);
    expect(out.squads.buyer.find((p) => p.uuid === 'p-sell')?.teamId).toBe('buyer');
    expect(out.squads.seller.find((p) => p.uuid === 'p-release')).toBeUndefined();
    expect(out.freeAgentPool.some((p) => p.uuid === 'p-release')).toBe(true);
    expect(out.playerStats['p-sell'].teamId).toBe('buyer');
    expect(out.playerStats['p-release'].teamId).toBe('buyer');

    expect(out.transferHistory).toHaveLength(2);
    expect(out.transferHistory.every((t) => t.season === 3)).toBe(true);
    expect(out.transferHistory[0]).toMatchObject({
      playerId: 'p-sell',
      fromTeamId: 'seller',
      toTeamId: 'buyer',
      type: 'transfer',
      fee: 40,
      observerInitiated: true,
      observerImpact: {
        focusTeamId: 'seller',
        cashBefore: 100,
        cashAfter: 140,
        positionCountBefore: 2,
        positionCountAfter: 1,
      },
    });
    expect(out.transferHistory[1]).toMatchObject({
      playerId: 'p-release',
      fromTeamId: 'buyer',
      toTeamId: '__free_market__',
      type: 'free',
    });
    expect(out.newsLog).toHaveLength(2);
    expect(out.newsLog.every((n) => n.seasonNumber === 3)).toBe(true);
    expect(out.newsLog.every((n) => n.windowIndex === world.seasonState.currentWindowIndex)).toBe(true);
    expect(out.newsLog[0]).toMatchObject({
      id: 'manual-transfer:S3:W0:p-sell:buyer',
      type: 'trophy',
    });
    expect(out.newsLog[1]).toMatchObject({
      id: 'manual-transfer:S3:W0:p-release:__free_market__',
      type: 'trophy',
    });

    expect(out.teamFinances.seller.cash).toBe(140);
    expect(out.teamFinances.seller.totalIncome).toBe(0);
    expect(out.teamFinances.seller.totalExpense).toBe(0);
    expect(out.teamFinances.seller.history.at(-1)).toMatchObject({
      season: 3,
      endCash: 140,
      transferIncome: 40,
      transferExpense: 0,
    });
    expect(out.teamFinances.buyer.cash).toBe(60);
    expect(out.teamFinances.buyer.totalIncome).toBe(0);
    expect(out.teamFinances.buyer.totalExpense).toBe(0);
    expect(out.teamFinances.buyer.history.at(-1)).toMatchObject({
      season: 3,
      endCash: 60,
      transferIncome: 0,
      transferExpense: 40,
    });
  });

  it('captures replacement, depth, squad quality, and cash for an observer purchase', () => {
    const world = buildWorld();
    const target: OutgoingTarget = {
      id: 'target-1',
      playerId: 'p-sell',
      playerName: 'p-sell',
      playerPosition: 'FW',
      playerRating: 84,
      fromTeamId: 'seller',
      fromTeamName: 'seller',
      toTeamId: 'buyer',
      suggestedFee: 40,
      resolution: 'pending',
    };

    const out = applyOutgoingBid(world, target, 40);
    const record = out.transferHistory[0];

    expect(record.observerImpact).toMatchObject({
      focusTeamId: 'buyer',
      teamBaseOverall: 90,
      squadAverageBefore: 74,
      squadAverageAfter: 86,
      positionCountBefore: 2,
      positionCountAfter: 2,
      playerDepthRankAfter: 2,
      cashBefore: 100,
      cashAfter: 60,
      displacedPlayer: {
        playerId: 'p-release',
        playerName: 'p-release',
        rating: 60,
        position: 'FW',
      },
    });

    out.transferWindow!.outgoingTargets = [{ ...target, resolution: 'bid_accepted', bidFee: 40 }];
    const summary = buildTransferWindowHandoffSummary(world, out, ['buyer'], 'manual');
    expect(summary).toMatchObject({
      completedTargets: 1,
      signedPlayerNames: ['p-sell'],
      cashChanges: [{ teamId: 'buyer', delta: -40 }],
    });
  });

  it('attributes free-agent signings to transferWindow.season', () => {
    const world = {
      ...buildWorld(),
      freeAgentPool: [makePlayer('p-free', 'seller', 18, 66)],
      playerStats: {
        ...buildWorld().playerStats,
        'p-free': makeStat('p-free', 'seller'),
      },
    };

    const out = signFreeAgent(world, 'p-free', 'buyer');

    expect(out).not.toBeNull();
    expect(out!.freeAgentPool).toHaveLength(0);
    expect(out!.squads.buyer.find((p) => p.uuid === 'p-free')?.teamId).toBe('buyer');
    expect(out!.playerStats['p-free'].teamId).toBe('buyer');
    expect(out!.transferHistory.at(-1)).toMatchObject({
      season: 3,
      playerId: 'p-free',
      toTeamId: 'buyer',
      type: 'free_agent',
      observerInitiated: true,
      observerImpact: {
        focusTeamId: 'buyer',
        cashBefore: 100,
        cashAfter: 95,
        positionCountBefore: 2,
        positionCountAfter: 3,
      },
    });
    expect(out!.newsLog.at(-1)).toMatchObject({
      id: 'manual-transfer:S3:W0:p-free:buyer',
      seasonNumber: 3,
      windowIndex: world.seasonState.currentWindowIndex,
      type: 'trophy',
    });
    expect(out!.teamFinances.buyer.cash).toBe(95);
    expect(out!.teamFinances.buyer.totalExpense).toBe(0);
    expect(out!.teamFinances.buyer.history.at(-1)).toMatchObject({
      season: 3,
      endCash: 95,
      transferExpense: 5,
    });
  });
});
