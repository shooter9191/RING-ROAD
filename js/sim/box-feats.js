// 篮球的五项基础统计；前场板和后场板合为一项，失误、犯规不属于三双/5×5。
const fields = [['pts', '分'], ['reb', '篮板'], ['ast', '助攻'], ['stl', '抢断'], ['blk', '盖帽']];
const count = n => Number.isFinite(n) && n >= 0 ? n : 0;
export function boxFive(b = {}) {
  const reb = b.orb != null || b.drb != null ? count(b.orb) + count(b.drb) : count(b.reb);
  return { pts: count(b.pts), reb, ast: count(b.ast), stl: count(b.stl), blk: count(b.blk) };
}
export const isTripleDouble = line => fields.filter(([key]) => line[key] >= 10).length >= 3;
export const isFiveByFive = line => fields.every(([key]) => line[key] >= 5);
export const tripleLine = line => fields.filter(([key]) => line?.[key] >= 10)
  .map(([key, label]) => `${line[key]} ${label}`).join(' ');
