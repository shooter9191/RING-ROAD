// 小票只抄签字时已经公开的材料；未核实的真假、对照用的烟雾弹球员、未签手牌不进小票。
import { DIM_CN } from './ratings.js';
import { ALL_PLAYERS, playerName } from '../data/player-editions.js';

const string = v => typeof v === 'string' && v.length ? v : null;
const number = v => Number.isFinite(v) ? v : null;

function scoutReport(s) {
  return s && Object.hasOwn(DIM_CN, s.dim) && Number.isFinite(s.lo) && Number.isFinite(s.hi)
    ? { dim: s.dim, lo: s.lo, hi: s.hi } : null;
}

function publicClue(card) {
  const verified = typeof card.clueVerified === 'boolean' ? card.clueVerified : null;
  const result = verified && ['true', 'fake'].includes(card.clueResult) ? card.clueResult : null;
  return {
    source: string(card.clueSource), trust: string(card.clueTrust), verified, result,
    // 新档在第一次核实时留原件；旧档的纠假会改写 clue，不能拿纠正后的话冒充原话。
    original: string(card.clueBeforeCheck) ?? (verified !== false && result !== 'true' ? null : string(card.clue)),
    atSigning: string(verified === true ? card.clueTruth || card.clue : card.clue),
  };
}

export function captureSigning(card, player, round, capAfter) {
  return { pid: player.id, round, name: playerName(player), price: number(card.price),
    capAfter: number(capAfter), scout: scoutReport(card.scout), ...publicClue(card) };
}

export function signedReceipts(run) {
  if (run.mode === 'free' || ['team', 'system', 'draft'].includes(run.phase) || !(run.revealDone || run.draft?.revealed)) return [];
  // 旧档按已签签序和确切 ID 对应。历史预算没存就空着，不用今天的工资帽倒推。
  return (run.draft?.used || []).flatMap((card, i) => {
    if (!card?.pid) return [];
    if (card.receipt?.pid === card.pid && card.receipt.round === i + 1) return [card.receipt];
    const player = (run.roster || []).find(p => p.id === card.pid) || ALL_PLAYERS.find(p => p.id === card.pid);
    return [{ pid: card.pid, round: i + 1, name: player ? playerName(player) : null, price: number(card.price),
      capAfter: null, scout: scoutReport(card.scout), ...publicClue(card) }];
  });
}
