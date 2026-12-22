// 只数当前届尚在手里的资产。开奖结果与未来顺位不参与，只排除已经完成的公开选人。
export function unusedSummerPicks(run) {
  const off = run?.offseason, draft = off?.draft;
  if (!off) return 0;
  const legacy = () => Math.max(0, Number.isInteger(off.picksLeft) ? off.picksLeft : 0);
  if (!draft) return legacy();
  const year = (run.seasonNo || 1) + 1;
  if (draft.year !== year || draft.complete) return 0;
  if (!Array.isArray(run.league?.picks)) return legacy();
  const used = new Set((draft.log || []).map(p => p.round + ':' + p.orig));
  // 极少数旧档给走过的签留下了资产；只读游标之前的历史，不看尚未选到的棋盘。
  for (let i = 0; i < (draft.next || 0); i++) {
    const past = draft.slots?.[i];
    if (!past) break;
    used.add(past.round + ':' + past.orig);
  }
  const owned = run.league.picks.filter(p => p.year === year && p.owner === 'me' && (p.round === 1 || p.round === 2))
    .map(p => p.round + ':' + p.orig).filter(key => !used.has(key));
  return new Set(owned).size;
}
