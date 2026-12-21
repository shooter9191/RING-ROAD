// 换季赛程只读上一季的实际记录，不跟踪新状态，也不改选秀结果。
import { draftIntel } from './draft-intel.js';

export function scheduleRotationContext(run) {
  const season = run.seasonNo || 1;
  const previous = (run.season?.games || []).map(({ oppId }) => oppId);
  const priorities = new Map();
  const boost = (id) => {
    if (id && id !== 'me') priorities.set(id, (priorities.get(id) || 0) + 1);
  };
  const tradeTeams = new Set();
  for (const record of run.trades?.history || []) {
    if (record.seasonNo !== season) continue;
    const allPicks = [...(record.inPickIds || []), ...(record.outPickIds || [])];
    if (allPicks.some((id) => {
      const match = /^(\d+)-R1-.+$/.exec(id);
      return match && Number(match[1]) > season;
    })) tradeTeams.add(record.teamId);
  }
  tradeTeams.forEach(boost);

  const draft = run.offseason?.draft;
  const locked = run.draftClasses?.[season + 1];
  if (draft?.year === season + 1 && Array.isArray(locked)) {
    // 只用开选前公开风向，而不是读取隐藏潜力，或假定玩家点过某张卡。
    const publicClass = draftIntel({ ...run, phase: 'season', offseason: null })
      .find(({ year }) => year === draft.year);
    const ids = new Set();
    for (const { name, age } of publicClass?.prospects || []) {
      const matches = locked.filter((p) => p.cn === name && p.age === age);
      if (matches.length === 1) ids.add(matches[0].id);
    }
    const draftTeams = new Set((draft.log || []).filter((p) => ids.has(p.playerId)).map((p) => p.owner));
    draftTeams.forEach(boost);
  }
  return { previous, priorities };
}

// seededTeams 已经打散。先锁定上季没打的队，重点球队只竞争其余席位。
export function rotateOpponents(seededTeams, { previous = [], priorities = new Map() } = {}) {
  if (seededTeams.length !== 15) return seededTeams.slice(0, 10);
  const played = new Set(previous);
  const missed = seededTeams.filter((team) => !played.has(team.id));
  if (missed.length !== 5) return seededTeams.slice(0, 10);
  const repeat = seededTeams.filter((team) => played.has(team.id));
  repeat.sort((a, b) => (priorities.get(b.id) || 0) - (priorities.get(a.id) || 0));
  const included = new Set([...missed, ...repeat.slice(0, 5)].map((team) => team.id));
  return seededTeams.filter((team) => included.has(team.id));
}
