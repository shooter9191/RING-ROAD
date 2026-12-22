// 常规赛同一场只有一组随机开局；沿用原有快模/赛前侦察规则。季后赛另算。
export function regularGameSeed(run, gameIndex = run.season?.idx ?? 0) {
  return (run.seed + gameIndex * 31) >>> 0;
}
