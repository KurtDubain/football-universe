import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGameStore } from '../store/game-store';
import { describePendingTransferAutoResolve } from '../engine/transfers/transfer-window-summary';
import type { GameWorld } from '../engine/season/season-manager';

function confirmTransferAutoResolve(world: GameWorld | null, action: string): boolean {
  const warning = describePendingTransferAutoResolve(world, action);
  return !warning || window.confirm(warning);
}
import { formatMoney } from '../engine/economy/finance';
import { Icon } from '../components/Icon';
import { EmptyState, PageHeader } from '../components/ui';
import { POSITION_CHIP } from '../components/position-chip';
import { pickTransferReleaseCandidate } from '../engine/transfers/transfer-application';
import {
  counterAcceptanceProbability,
  estimateFreeAgentSigningCost,
  isKeySquadPlayer,
  sellerAcceptanceProbability,
  suggestCounterFee,
} from '../engine/transfers/transfer-decision';

/**
 * Phase 2 — Transfer Window page for favorite teams.
 *
 * Surface only when `world.transferWindow` is open. Shows:
 *   - Incoming offers (elite teams bidding for YOUR stars)
 *   - Outgoing targets (rumored players you could bid for)
 *   - Free agent pool (market-value-scaled signing premium)
 * Plus action buttons. Closing commits the staged decisions and returns to S2.
 *
 * With no open window the page explains itself instead of bouncing to /.
 */
const POS_LABEL: Record<string, string> = { GK: '门将', DF: '后卫', MF: '中场', FW: '前锋' };

/** 现金三档语义与 Dashboard 一致；呈现交给 index.css 的 .finance-* 工具类。 */
function financeTone(cash: number): string {
  if (cash < 0) return 'finance-negative';
  if (cash < 10) return 'finance-warning';
  return 'finance-positive';
}

export default function Market() {
  const world = useGameStore((s) => s.world);
  const favoriteTeamIds = useGameStore((s) => s.favoriteTeamIds);
  const acceptIncomingOffer = useGameStore((s) => s.acceptIncomingOffer);
  const rejectIncomingOffer = useGameStore((s) => s.rejectIncomingOffer);
  const counterIncomingOffer = useGameStore((s) => s.counterIncomingOffer);
  const bidForOutgoingTarget = useGameStore((s) => s.bidForOutgoingTarget);
  const signFromFreeAgentPool = useGameStore((s) => s.signFromFreeAgentPool);
  const closeTransferWindow = useGameStore((s) => s.closeTransferWindow);
  const isAdvancing = useGameStore((s) => s.isAdvancing);
  const navigate = useNavigate();
  const [bidValues, setBidValues] = useState<Record<string, number>>({});
  const [freeAgentTeamId, setFreeAgentTeamId] = useState(favoriteTeamIds[0] ?? '');

  if (!world) return null;

  // 窗口关闭后不能先渲染一帧空白再把玩家弹走：说明发生了什么，让他自己选去处。
  if (!world.transferWindow) {
    return (
      <div className="max-w-3xl mx-auto space-y-5">
        <EmptyState
          icon={<Icon name="cart" size={28} />}
          title="本赛季转会窗口已结束"
          description="窗口关闭后不再受理新的报价与签约。本赛季已完成的转会与荣誉仍记录在编年史和历史页中。"
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <button
                onClick={() => navigate('/')}
                className="text-xs px-4 py-2.5 min-h-[40px] bg-[var(--action)] hover:bg-[var(--action-hover)] rounded text-white font-semibold"
              >返回主页</button>
              <button
                onClick={() => navigate('/history')}
                className="text-xs px-4 py-2.5 min-h-[40px] bg-slate-700 hover:bg-slate-600 rounded text-slate-200"
              >查看历史荣誉</button>
            </div>
          }
        />
      </div>
    );
  }

  const tw = world.transferWindow;
  const selectedFreeAgentTeamId = favoriteTeamIds.includes(freeAgentTeamId)
    ? freeAgentTeamId
    : favoriteTeamIds[0] ?? '';
  const favTeamFinances = favoriteTeamIds.length === 1 ? world.teamFinances[favoriteTeamIds[0]] : undefined;
  const pendingOffers = tw.incomingOffers.filter(o => o.resolution === 'pending');
  const resolvedOffers = tw.incomingOffers.filter(o => o.resolution !== 'pending');
  const pendingTargets = tw.outgoingTargets.filter(t => t.resolution === 'pending');
  const resolvedTargets = tw.outgoingTargets.filter(t => t.resolution !== 'pending');
  const poolPlayers = (world.freeAgentPool ?? []).filter(p =>
    tw.freeAgentUuids.includes(p.uuid) && !tw.signedFromPool.includes(p.uuid)
  );

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {/* Header */}
      <PageHeader
        title={`转会窗口 S${tw.season}`}
        icon={<Icon name="stadium" size={26} accent="var(--competition-gold)" />}
        description="仅你的关注球队需要决策，其他球队已自动处理"
        actions={favTeamFinances && (
          <div className="text-right">
            <div className={`text-2xl font-bold ${financeTone(favTeamFinances.cash)}`}>{formatMoney(favTeamFinances.cash)}</div>
            <div className="text-[10px] text-slate-500">现金</div>
          </div>
        )}
      />

      {isAdvancing && (
        <p role="status" className="rounded-lg border border-amber-700/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
          正在推进，转会决策暂时锁定；推进结束后可继续处理。
        </p>
      )}

      {/* Incoming offers */}
      <Section title={<><Icon name="inbox" size={14} className="inline-block mr-1" /> 收到的报价 ({pendingOffers.length})</>} emptyMessage={tw.incomingOffers.length === 0 ? '本赛季无人向你的球队报价' : undefined}>
        {pendingOffers.map(o => (
          <div key={o.id} className="bg-slate-800 rounded-lg border border-slate-700/60 p-3">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <span className={`text-[10px] px-1.5 py-0.5 rounded ${POSITION_CHIP[o.playerPosition] ?? ''}`}>{POS_LABEL[o.playerPosition]}</span>
              <span className="text-sm font-semibold text-slate-100">{o.playerName}</span>
              <span className="text-[10px] text-slate-500">能力 {o.playerRating}</span>
              {o.playerAge !== undefined && <span className="text-[10px] text-slate-500">{o.playerAge}岁</span>}
              {o.marketValue !== undefined && <span className="text-[10px] text-slate-500">身价 {formatMoney(o.marketValue)}</span>}
              <span className="text-[10px] text-slate-500">从 {o.ownerTeamName}</span>
              <span className="text-amber-300 font-bold ml-auto">{formatMoney(o.fee)}</span>
            </div>
            <div className="text-xs text-slate-400 mb-2">
              <span className="font-medium text-slate-300">{o.buyerName}</span> 出价求购{o.interestReason ? ` · ${o.interestReason}` : ''}
              <span className="block text-[10px] text-slate-500 mt-1">成交后 {o.ownerTeamName} 阵容剩余 {Math.max(0, (world.squads[o.ownerTeamId]?.length ?? 1) - 1)} 人</span>
            </div>
            <div className="flex gap-2 flex-wrap">
              <button disabled={isAdvancing} onClick={() => acceptIncomingOffer(o.id)} className="text-xs px-3 py-2 sm:py-1.5 min-h-[36px] bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-700 disabled:text-slate-500 rounded text-white inline-flex items-center gap-1"><Icon name="check" size={12} /> 接受 {formatMoney(o.fee)}</button>
              {(() => {
                const counterFee = suggestCounterFee(o);
                const probability = counterAcceptanceProbability({
                  counterFee,
                  buyerValuation: o.buyerValuation ?? Math.max(o.fee * 1.2, (o.marketValue ?? o.fee) * 1.05),
                  buyerCash: world.teamFinances[o.buyerId]?.cash,
                  needScore: o.needScore,
                });
                return <button disabled={isAdvancing} onClick={() => counterIncomingOffer(o.id)} className="text-xs px-3 py-2 sm:py-1.5 min-h-[36px] bg-amber-700 hover:bg-amber-600 disabled:bg-slate-700 disabled:text-slate-500 rounded text-white inline-flex items-center gap-1"><Icon name="speech" size={12} /> 还价 {formatMoney(counterFee)} · {Math.round(probability * 100)}%</button>;
              })()}
              <button disabled={isAdvancing} onClick={() => rejectIncomingOffer(o.id)} className="text-xs px-3 py-2 sm:py-1.5 min-h-[36px] bg-red-800 hover:bg-red-700 disabled:bg-slate-700 disabled:text-slate-500 rounded text-white inline-flex items-center gap-1"><Icon name="x" size={12} /> 拒绝</button>
            </div>
          </div>
        ))}
        {resolvedOffers.length > 0 && (
          <div className="mt-2 space-y-1">
            <div className="text-[10px] text-slate-500">已处理 {resolvedOffers.length}:</div>
            {resolvedOffers.map(o => (
              <div key={o.id} className="text-xs text-slate-500 flex items-center gap-2">
                <span>{o.playerName}</span>
                <span className="text-slate-600">{o.buyerName} {formatMoney(o.counterFee ?? o.fee)}</span>
                <span className="ml-auto">{resolutionLabel(o.resolution)}</span>
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* Outgoing targets */}
      <Section title={<><Icon name="target" size={14} className="inline-block mr-1" /> 你的目标 ({pendingTargets.length})</>} emptyMessage={tw.outgoingTargets.length === 0 ? '无可用候选(本赛季没有合适的明星)' : undefined}>
        {pendingTargets.map(t => {
          const currentBid = bidValues[t.id] ?? t.suggestedFee;
          const targetFinance = world.teamFinances[t.toTeamId];
          const canAfford = !!targetFinance && targetFinance.cash >= currentBid;
          const sellerSquad = world.squads[t.fromTeamId] ?? [];
          const targetPlayer = sellerSquad.find(player => player.uuid === t.playerId);
          const buyerSquad = world.squads[t.toTeamId] ?? [];
          const releaseCandidate = targetPlayer
            ? pickTransferReleaseCandidate(buyerSquad, targetPlayer)
            : undefined;
          const acceptanceProbability = sellerAcceptanceProbability({
            bid: currentBid,
            askingValue: t.suggestedFee,
            sellerCash: world.teamFinances[t.fromTeamId]?.cash,
            keyPlayer: targetPlayer ? isKeySquadPlayer(sellerSquad, targetPlayer) : false,
          });
          return (
            <div key={t.id} className="bg-slate-800 rounded-lg border border-slate-700/60 p-3">
              <div className="flex items-center gap-2 mb-2 flex-wrap">
                <span className={`text-[10px] px-1.5 py-0.5 rounded ${POSITION_CHIP[t.playerPosition] ?? ''}`}>{POS_LABEL[t.playerPosition]}</span>
                <span className="text-sm font-semibold text-slate-100">{t.playerName}</span>
                <span className="text-[10px] text-slate-500">能力 {t.playerRating}</span>
                {t.playerAge !== undefined && <span className="text-[10px] text-slate-500">{t.playerAge}岁</span>}
                {t.marketValue !== undefined && <span className="text-[10px] text-slate-500">身价 {formatMoney(t.marketValue)}</span>}
                <span className="text-[10px] text-slate-500">来自 {t.fromTeamName}</span>
                <span className="text-slate-300 ml-auto">建议 {formatMoney(t.suggestedFee)}</span>
              </div>
              <div className="text-[10px] text-slate-500 mb-2">
                {world.teamBases[t.toTeamId]?.name ?? t.toTeamId} · {t.interestReason ?? '阵容补强'} · 可用 {formatMoney(targetFinance?.cash ?? 0)}
                {releaseCandidate ? ` · 腾位 ${releaseCandidate.name}` : ''}
              </div>
              <div className="flex gap-2 flex-wrap items-center">
                <div className="flex items-center gap-1 flex-1 min-w-0 sm:flex-none">
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-label={`为 ${t.playerName} 报价`}
                    value={currentBid}
                    onChange={e => setBidValues({ ...bidValues, [t.id]: Math.max(1, parseInt(e.target.value) || 1) })}
                    className="text-sm sm:text-xs px-2 py-2 sm:py-1 w-full sm:w-24 min-w-0 bg-slate-900 border border-slate-700 rounded text-slate-200"
                  />
                  <span className="text-[10px] text-slate-500 shrink-0">M €</span>
                </div>
                <button
                  onClick={() => bidForOutgoingTarget(t.id, currentBid)}
                  disabled={!canAfford || isAdvancing}
                  className="text-xs px-3 py-2 sm:py-1.5 min-h-[36px] bg-blue-700 hover:bg-blue-600 disabled:bg-slate-700 disabled:text-slate-500 rounded text-white"
                >
                  <Icon name="outbox" size={12} className="inline-block mr-1" /> 报价
                </button>
                <span className="text-[10px] text-slate-500 sm:ml-auto basis-full sm:basis-auto">预计接受概率 {Math.round(acceptanceProbability * 100)}%</span>
              </div>
              {!canAfford && (
                <div className="text-[10px] text-red-400 mt-1">💸 现金不足</div>
              )}
            </div>
          );
        })}
        {resolvedTargets.length > 0 && (
          <div className="mt-2 space-y-1">
            <div className="text-[10px] text-slate-500">已处理 {resolvedTargets.length}:</div>
            {resolvedTargets.map(t => (
              <div key={t.id} className="text-xs text-slate-500 flex items-center gap-2">
                <span>{t.playerName}</span>
                <span className="text-slate-600">{t.fromTeamName} → 你 {t.bidFee ? formatMoney(t.bidFee) : ''}</span>
                <span className="ml-auto">{resolutionLabel(t.resolution)}</span>
              </div>
            ))}
          </div>
        )}
      </Section>

      {/* Free agent pool */}
      <Section title={<><Icon name="cart" size={14} className="inline-block mr-1" /> 自由市场 ({poolPlayers.length})</>} emptyMessage={poolPlayers.length === 0 ? '当前自由市场为空' : undefined}>
        {favoriteTeamIds.length > 1 && poolPlayers.length > 0 && (
          <select
            value={selectedFreeAgentTeamId}
            onChange={(event) => setFreeAgentTeamId(event.target.value)}
            className="w-full sm:w-auto text-xs px-2 py-2 bg-slate-900 border border-slate-700 rounded text-slate-200"
            aria-label="自由球员签约球队"
          >
            {favoriteTeamIds.map(teamId => (
              <option key={teamId} value={teamId}>{world.teamBases[teamId]?.name ?? teamId} · {formatMoney(world.teamFinances[teamId]?.cash ?? 0)}</option>
            ))}
          </select>
        )}
        {poolPlayers.map(p => {
          const signingTeamId = selectedFreeAgentTeamId;
          const signingCost = estimateFreeAgentSigningCost(p);
          const canAfford = !!signingTeamId && (world.teamFinances[signingTeamId]?.cash ?? 0) >= signingCost;
          return (
            <div key={p.uuid} className="flex items-center gap-2 p-2 bg-slate-800 rounded text-xs flex-wrap">
              <span className={`text-[10px] px-1.5 py-0.5 rounded ${POSITION_CHIP[p.position] ?? ''}`}>{POS_LABEL[p.position]}</span>
              <span className="text-slate-100 font-medium">{p.name ?? `${p.number}号`}</span>
              <span className="text-[10px] text-slate-500">能力 {p.rating} · {p.age ?? '?'}岁</span>
              <span className="text-amber-300 ml-auto">签字费 {formatMoney(signingCost)}</span>
              <button
                onClick={() => signFromFreeAgentPool(p.uuid, signingTeamId)}
                disabled={!canAfford || isAdvancing}
                className="text-[11px] px-3 py-1.5 min-h-[32px] bg-cyan-700 hover:bg-cyan-600 disabled:bg-slate-700 disabled:text-slate-500 rounded text-white"
              >签下</button>
            </div>
          );
        })}
      </Section>

      {/* Action footer */}
      <div data-testid="market-action-footer" data-floating-advance-obstacle className="sticky bottom-0 bg-slate-900/95 backdrop-blur border-t border-slate-700/50 -mx-3 px-3 py-3 flex items-center justify-between flex-wrap gap-2 z-50">
        <div className="text-xs text-slate-500 basis-full sm:basis-auto">
          {pendingOffers.length + pendingTargets.length > 0
            ? `还有 ${pendingOffers.length} 个待定报价 + ${pendingTargets.length} 个候选未操作`
            : '所有决策已完成'}
        </div>
        <div className="flex gap-2 w-full sm:w-auto">
          {(pendingOffers.length + pendingTargets.length > 0) && (
            <button
              disabled={isAdvancing}
              onClick={() => {
                if (!confirmTransferAutoResolve(world, '全自动剩余')) return;
                closeTransferWindow(true);
                navigate('/', { state: { transferWindowClosed: 'auto' } });
              }}
              className="text-xs px-3 py-2.5 min-h-[40px] bg-slate-700 hover:bg-slate-600 disabled:opacity-50 disabled:cursor-not-allowed rounded text-slate-200 flex-1 sm:flex-none inline-flex items-center justify-center gap-1"
            ><Icon name="bolt" size={12} /> 全自动剩余</button>
          )}
          <button
            onClick={() => { closeTransferWindow(false); navigate('/', { state: { transferWindowClosed: 'manual' } }); }}
            disabled={isAdvancing || pendingOffers.length + pendingTargets.length > 0}
            title={pendingOffers.length + pendingTargets.length > 0 ? '先逐项处理，或使用全自动剩余' : '按当前决定完成转会窗口'}
            className="text-xs px-4 py-2.5 min-h-[40px] bg-emerald-700 hover:bg-emerald-600 disabled:bg-slate-700 disabled:text-slate-500 disabled:cursor-not-allowed rounded text-white font-semibold flex-1 sm:flex-none inline-flex items-center justify-center gap-1"
          ><Icon name="check" size={12} /> 按当前决定完成</button>
        </div>
      </div>
    </div>
  );
}

function Section({ title, emptyMessage, children }: { title: React.ReactNode; emptyMessage?: string; children: React.ReactNode }) {
  return (
    <div className="bg-slate-900/40 rounded-xl border border-slate-700/60 p-4 space-y-2">
      <h2 className="text-sm font-semibold text-slate-300">{title}</h2>
      {emptyMessage ? (
        <p className="text-xs text-slate-500">{emptyMessage}</p>
      ) : children}
    </div>
  );
}

function resolutionLabel(r: string): React.ReactNode {
  const wrap = (icon: React.ReactNode, txt: string) => (
    <span className="inline-flex items-center gap-1">{icon}{txt}</span>
  );
  switch (r) {
    case 'accepted': return wrap(<Icon name="check" size={11} />, '接受');
    case 'rejected': return wrap(<Icon name="x" size={11} />, '拒绝');
    case 'countered_accepted': return wrap(<Icon name="speech" size={11} />, '还价成功');
    case 'countered_rejected': return wrap(<Icon name="speech" size={11} />, '还价被拒');
    case 'withdrawn': return '报价失效';
    case 'bid_accepted': return wrap(<Icon name="outbox" size={11} />, '报价被接受');
    case 'bid_rejected': return wrap(<Icon name="outbox" size={11} />, '报价被拒');
    case 'skipped': return '— 跳过';
    default: return r;
  }
}
