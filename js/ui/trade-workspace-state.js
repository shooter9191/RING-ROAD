// 草稿只存在当前会话内：切到风向或回赛季不丢，下季、成交或切档不带走。
import { newMarketView } from './trade-market-view.js';
const drafts = new WeakMap();

export function tradeDraft(run, teamId) {
  const season = run.seasonNo || 1;
  let saved = drafts.get(run);
  if (!saved || saved.season !== season) {
    saved = {
      season, teamId, marketView: newMarketView(), outIds: [], inIds: [], outPickIds: [], inPickIds: [],
      compactSide: 'out', wideSides: { out: true, in: true }, assistantOpen: false,
    };
    drafts.set(run, saved);
  }
  return saved;
}

export function clearTradeDraft(run) { drafts.delete(run); }

export function selectTradeTeam(draft, id) {
  if (draft.teamId === id) return false;
  const cleared = Boolean(draft.inIds.length || draft.inPickIds.length);
  draft.teamId = id;
  draft.marketView = newMarketView();
  draft.inIds = [];
  draft.inPickIds = [];
  draft.compactSide = 'in';
  draft.wideSides.in = true;
  return cleared;
}

export function toggleTradeSide(draft, side, compact) {
  if (compact) draft.compactSide = draft.compactSide === side ? null : side;
  else draft.wideSides[side] = !draft.wideSides[side];
}

export function summarizeTradeSide(draft, side, playerName, pickName) {
  const players = draft[side + 'Ids'].map(playerName).filter(Boolean);
  const picks = draft[side + 'PickIds'].map(pickName).filter(Boolean);
  if (!players.length && !picks.length) return '尚未选择';
  return `${players.length} 人 · ${picks.length} 签｜${[players.join('、'), picks.join('、')].filter(Boolean).join('；')}`;
}
