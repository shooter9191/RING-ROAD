// 给社媒的公开风向：只返回姓名、年龄、位置、风格和届次综述。
// 不返回原卡，不看成长、天选或球探标记，不预测顺位。
import { isRankedRun } from '../data/challenges.js';
import { DYNASTY_MAX_SEASONS } from '../dynasty.js';
import { POS_CN, posLabel } from './ratings.js';

const GROUPS = [
  { label: '后卫', positions: ['PG', 'SG'] },
  { label: '锋线', positions: ['SF', 'PF'] },
  { label: '中锋', positions: ['C'] },
];
const CUE = {
  PG: '可留意持球组织和发起进攻',
  SG: '可留意外线得分和无球跑动',
  SF: '可留意侧翼轮换和多位置搭配',
  PF: '可留意内线协防和篮板分工',
  C: '可留意禁区防守和篮板',
};
function classFocus(pool) {
  const ranked = GROUPS.map(({ label, positions }) => {
    const players = pool.filter((p) => positions.includes(p.pos));
    return { label, depth: players.length ? players.reduce((s, p) => s + p.overall, 0) / players.length : -Infinity };
  }).sort((a, b) => b.depth - a.depth);
  if (!Number.isFinite(ranked[0].depth)) return [];
  return ranked.filter((g) => g.depth >= ranked[0].depth - 2.5).slice(0, 2).map((g) => g.label);
}

function watchProspects(pool, far) {
  const seen = new Set();
  const names = [];
  // 真人新秀优先露面（只公开身份，不看能力或隐藏数据），其余按姓名取不同位置样本。
  const ordered = pool.slice().sort((a, b) => Number(!!b.realRookie) - Number(!!a.realRookie)
    || a.cn.localeCompare(b.cn, 'zh'));
  for (const p of ordered) {
    if (seen.has(p.pos) && !p.realRookie) continue;
    seen.add(p.pos);
    names.push({
      playerId: p.id,
      name: p.cn,
      age: p.age,
      position: posLabel(p).split('/').map((pos) => POS_CN[pos] || pos).join(' / '),
      cue: CUE[p.pos] || '可留意轮换位置',
      real: !!p.realRookie,
    });
    if (names.length >= (far ? 1 : 3)) break;
  }
  return names;
}

export function draftIntelWithIds(run) {
  const current = run?.seasonNo || 1;
  if (!run || !isRankedRun(run) || run.phase === 'legacy' || run.dynastyEnded
    || current >= DYNASTY_MAX_SEASONS) return [];
  const forecast = [];
  for (const [key, locked] of Object.entries(run.draftClasses || {}).sort(([a], [b]) => a - b)) {
    const year = Number(key);
    if (year <= current || year > DYNASTY_MAX_SEASONS || !Array.isArray(locked)) continue;
    const currentDraft = run.offseason?.draft?.year === year ? run.offseason.draft : null;
    // 建棋盘时 AI 签已在后台推进。到真正进入选秀前，社媒仍只看锁定整届；
    // 未揭晓、只揭部分顺位，甚至已抽完尚未进入选秀，都不是公开选人结果。
    const picksPublic = currentDraft && (!currentDraft.lotteryNight || currentDraft.lotteryNight.viewed);
    if (picksPublic && currentDraft.complete) continue;
    const pool = picksPublic ? (run.offseason.rookies || []) : locked;
    const far = year > current + 1;
    forecast.push({
      year, focus: classFocus(pool),
      prospects: watchProspects(pool, far),
      status: picksPublic ? 'drafting' : far ? 'far' : 'near',
    });
    if (forecast.length === 2) break;
  }
  return forecast;
}

/** 社媒展示用公开投影；内部身份只用于逐人匹配后续，不改变公开风向。 */
export function draftIntel(run) {
  return draftIntelWithIds(run).map(({ prospects, ...forecast }) => ({
    ...forecast, prospects: prospects.map(({ playerId, ...publicFields }) => publicFields),
  }));
}
