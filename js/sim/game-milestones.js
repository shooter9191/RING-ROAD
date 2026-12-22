import { buzzerEvidence } from './score-evidence.js';
import { boxRows } from './engine.js';
import { boxFive, isTripleDouble, isFiveByFive } from './box-feats.js';

// 按投篮方视角判断。严禁把追分球、罚球后的上一球或加时前的出手说成绝杀。
export function shotLabel(shot, score) {
  const own = shot.side === 'us';
  const atShot = shot.score || score;
  const lead = (atShot.us - atShot.them) * (own ? 1 : -1);
  const scoredLater = atShot.us !== score.us || atShot.them !== score.them;
  if (shot.kind === 'make') {
    if (lead === 0) return '追平比分';
    if (lead > 0 && lead <= shot.pts && !shot.andOne && !scoredLater) {
      if (shot.clock <= 1) return own ? '绝杀' : '被绝杀';
      return own ? '制胜一球' : '对手制胜球';
    }
    return lead < 0 ? '追分命中' : '终场前命中';
  }
  if (lead < 0 && -lead <= shot.attempt) return -lead === shot.attempt ? '追平未果' : '反超未果';
  return '最后一投';
}

export function gameMilestones(g) {
  const out = [];
  if (!g?.rosters || !g.box) return out;
  for (const side of ['us', 'them']) {
    for (const { p, b } of boxRows(g, side)) {
      if (!b) continue;
      const line = boxFive(b), reb = line.reb;
      const who = side === 'us' ? p.cn : `${p.cn}（对手）`;
      if (isTripleDouble(line)) out.push({ id: 'triple-double', side, text: `${who} 三双` });
      else if (b.pts >= 20 && reb >= 20) out.push({ id: 'twenty-twenty', side, text: `${who} 20+20` });
      if (b.pts >= 50) out.push({ id: 'fifty', side, text: `${who} 50+` });
      else if (b.pts >= 40) out.push({ id: 'forty', side, text: `${who} 40+` });
      if (isFiveByFive(line)) out.push({ id: 'five-by-five', side, text: `${who} 5x5` });
    }
  }
  const shot = g.lastAttempt;
  if (shot && shot.kind === 'make' && shot.side === 'us' && buzzerEvidence(g, g.score, 1)?.decisive) {
    out.push({ id: 'buzzer', side: 'us', text: '压哨绝杀' });
  }
  return out;
}
