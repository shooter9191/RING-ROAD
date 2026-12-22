// 一份正在履行的承诺 + 已盖章的原件，全跟存档走。绝不接入评分、属性、成就或联网。
import { isRankedRun } from '../data/challenges.js';
import { playerName } from '../data/player-editions.js';
import { gameRecapOf } from './game-recaps.js';

export const PLEDGES = {
  founder: { title: '和元老一起夺冠', span: 3, rule: '让一位建队元老留在队里，一起捧杯。' },
  rookie: { title: '把新秀练成得分手', span: 2, rule: '自己选来的新秀，至少一季本队常规赛总得分排进前三。并列算，须实际得分。' },
};

const yearOf = run => run.seasonNo || 1;
export const activePledge = run => (run.pledges || []).find(p => p.status === 'active');
export const signingWindow = run => isRankedRun(run) && run.phase === 'season' && !run.offseason
  && !run.dynastyEnded && run.season?.idx === 0 && !run.season.games?.some(g => g.result);
export const pledgeDeadline = (year, type, lastYear) => Math.min(lastYear, year + PLEDGES[type].span - 1);

// 只认本队实际使用的签，不以年龄、新秀卡外观、FA 身份或同名判断。兼容仍保有选秀日志的旧档。
export function rememberRookieClass(run) {
  if (!isRankedRun(run)) return;
  const ids = new Set((run.offseason?.draft?.log || []).filter(row => row.owner === 'me').map(row => row.playerId));
  for (const p of run.roster || []) if (ids.has(p.id)) p.ownDraftSeason = yearOf(run) + 1;
}

export function pledgeCandidates(run, type) {
  if (!Object.hasOwn(PLEDGES, type) || !signingWindow(run) || activePledge(run)) return [];
  const founders = new Set((run.draft?.used || []).map(c => c?.pid));
  return (run.roster || []).filter(p => {
    if (!p.id || (run.pledges || []).some(a => a.type === type && a.pid === p.id)) return false;
    if (type === 'rookie') return p.ownDraftSeason === yearOf(run);
    return founders.has(p.id) || (Number.isInteger(p.slotIndex) && p.slotIndex >= 0 && p.slotIndex < 8 && p.pickRound === p.slotIndex + 1);
  });
}

export function signPledge(run, type, pid, lastYear) {
  const player = pledgeCandidates(run, type).find(p => p.id === pid);
  if (!player || !Number.isInteger(lastYear) || lastYear < yearOf(run)) return null;
  const start = yearOf(run);
  const pledge = { type, pid, name: playerName(player), start, due: pledgeDeadline(start, type, lastYear), status: 'active' };
  (run.pledges ||= []).push(pledge);
  return pledge;
}

function close(run, pledge, status, reason) {
  if (!pledge || pledge.status !== 'active') return false;
  Object.assign(pledge, { status, reason, end: yearOf(run) });
  return true;
}

export function pledgeDeparture(run, pid, retired = false) {
  const p = activePledge(run);
  return p?.pid === pid && close(run, p, 'missed', retired ? '球员退役' : '球员离队');
}

function regularTotals(run, partial = false) {
  const n = run.season?.idx, fixtures = run.season?.games;
  if (!(n > 0) || !Array.isArray(fixtures) || n > fixtures.length || (!partial && n !== fixtures.length)) return null;
  const played = fixtures.slice(0, n);
  if (!played.every(g => Number.isFinite(g.result?.us))) return null;
  // 先用赛程核对总分：即使存档缺一行，也不会把队友漏算、把自己的名次猜高。
  const expected = played.reduce((a, g) => a + g.result.us, 0);
  if (run.stats?.team?.games === n) {
    const rows = Object.entries(run.stats.players || {});
    if (rows.length && rows.every(([, r]) => Number.isFinite(r?.pts) && r.pts >= 0)
        && rows.reduce((s, [, r]) => s + r.pts, 0) === expected) {
      return Object.fromEntries(rows.map(([id, r]) => [id, r.pts]));
    }
  }
  // 读到已开始季后赛的旧档时，只从逐场完整的本队常规赛战报还原；缺数据不造名次。
  const totals = Object.create(null);
  for (let i = 1; i <= n; i++) {
    const r = gameRecapOf(run, `s${yearOf(run)}-r${i}`);
    const rows = r?.players?.us;
    if (r?.seasonNo !== yearOf(run) || r.playoff !== false || !rows?.length
        || !rows.every(p => p.id && Number.isFinite(p.pts) && p.pts >= 0)
        || rows.reduce((s, p) => s + p.pts, 0) !== fixtures[i - 1].result.us) return null;
    for (const p of rows) totals[p.id] = (totals[p.id] || 0) + p.pts;
  }
  return totals;
}

function standing(totals, pid) {
  const pts = totals[pid] || 0;
  return { pts, rank: pts > 0 ? 1 + Object.values(totals).filter(x => x > pts).length : null };
}

// 供教练调整轮换：进行中的真实得分只作进度，不提前兑现。
export function livePledgeStanding(run) {
  const p = activePledge(run);
  if (p?.type !== 'rookie' || run.phase !== 'season' || run.offseason || !(run.season.idx < run.season.games.length)) return null;
  const totals = regularTotals(run, true);
  return totals ? standing(totals, p.pid) : null;
}

export function freezePledgeRegular(run) {
  const p = activePledge(run), year = yearOf(run);
  if (p?.type !== 'rookie' || year < p.start || year > p.due || p.regular?.some(row => row.year === year)) return false;
  const totals = regularTotals(run);
  if (!totals) return false;
  const { pts, rank } = standing(totals, p.pid);
  (p.regular ||= []).push({ year, pts, rank });
  if (!run.roster?.some(x => x.id === p.pid)) pledgeDeparture(run, p.pid);
  else if (rank && rank <= 3) close(run, p, 'kept', '常规赛总得分进入队内前三');
  else if (year === p.due) close(run, p, 'missed', '截止季常规赛未进前三');
  return true;
}

// 在结果已确定、老化和退役之前调用：同季夺冠后退役仍是兑现。不能用王朝的历史总冠军数。
export function settlePledgeSeason(run) {
  let p = activePledge(run);
  if (!p) return false;
  if (!run.roster?.some(x => x.id === p.pid)) return pledgeDeparture(run, p.pid, (run.retiredIds || []).includes(p.pid));
  const year = yearOf(run);
  if (p.type === 'founder' && year >= p.start && year <= p.due && run.champion === true) return close(run, p, 'kept', '在队随队夺冠');
  const changed = freezePledgeRegular(run);
  p = activePledge(run);
  if (p && year >= p.due) return close(run, p, 'missed', p.type === 'founder' ? '截止季仍未夺冠' : '到期时没有完整的常规赛记录可确认前三');
  return changed;
}

export function endPledges(run) {
  const p = activePledge(run);
  if (p) close(run, p, 'missed', '王朝收官，承诺未完成');
}
